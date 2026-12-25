import "server-only";
import pg from "pg";
import { fromPostgres, walk } from "../plan";
import type { CatalogColumn, CatalogTable, ColumnKind } from "../spec";
import { MAX_LISTED_VALUES, TIMEOUT_MS, type Cell, type Source } from "./types";

const { builtins } = pg.types;
const NUMERIC_TYPES: number[] = [builtins.INT8, builtins.NUMERIC];
const TIME_TYPES: number[] = [builtins.DATE, builtins.TIMESTAMP, builtins.TIMESTAMPTZ];

// 날짜는 시간대 변환 없이 DB가 준 글자 그대로 쓴다.
const types = {
  getTypeParser: (oid: number, format?: "text" | "binary") =>
    NUMERIC_TYPES.includes(oid) ? Number : TIME_TYPES.includes(oid) ? (value: string) => value : pg.types.getTypeParser(oid, format as "text"),
} as pg.CustomTypesConfig;

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const kindOf = (type: string): ColumnKind =>
  /int|numeric|double|real/.test(type) ? "number" : type === "date" ? "date" : type.startsWith("timestamp") ? "datetime" : "text";

export function createPostgresSource(title: string, readerUrl: string, ownerUrl: string): Source {
  const reader = new pg.Pool({ connectionString: readerUrl, max: 6 });
  const owner = new pg.Pool({ connectionString: ownerUrl, max: 2 });
  for (const pool of [reader, owner]) pool.on("error", (error) => console.error("유휴 연결 오류", error));

  const inTransaction = async <Result>(pool: pg.Pool, begin: string, timeoutMs: number, work: (client: pg.PoolClient) => Promise<Result>) => {
    const client = await pool.connect();
    let broken: Error | undefined;
    try {
      await client.query(begin);
      await client.query(`SET LOCAL statement_timeout = ${timeoutMs}`);
      return await work(client);
    } finally {
      // 읽기만 하거나 인덱스를 시험할 뿐이라 언제나 되돌린다.
      await client.query("ROLLBACK").catch((error: Error) => { broken = error; });
      client.release(broken);
    }
  };

  const explainWith = async (client: pg.PoolClient, sql: string, values: string[]) => {
    const { rows } = await client.query<{ "QUERY PLAN": Parameters<typeof fromPostgres>[0][] }>(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, values);
    return fromPostgres(rows[0]["QUERY PLAN"][0]);
  };

  const run = (sql: string, values: string[]) =>
    inTransaction(reader, "BEGIN READ ONLY", TIMEOUT_MS, async (client) =>
      ({ rows: (await client.query<Cell[]>({ text: sql, values, rowMode: "array", types })).rows }));

  return {
    run,

    explain: (sql, values) => inTransaction(reader, "BEGIN READ ONLY", TIMEOUT_MS, (client) => explainWith(client, sql, values)),

    // PostgreSQL은 CREATE INDEX도 트랜잭션 안에서 되돌릴 수 있다. 실제로 만들어 재 본 뒤 취소하면 흔적이 남지 않는다.
    tryIndexes: (sql, values, indexes) =>
      inTransaction(owner, "BEGIN", 20_000, async (client) => {
        await client.query("SET LOCAL lock_timeout = '3s'");
        await client.query("SELECT pg_advisory_xact_lock(7401)"); // 여러 사람이 동시에 시험하면 시간이 섞이므로 한 번에 하나만 한다.
        const measure = async () => {
          const plans = [];
          for (let round = 0; round < 3; round++) plans.push(await explainWith(client, sql, values));
          return plans.sort((a, b) => a.totalMs - b.totalMs)[1]; // 세 번 중 가운데 값
        };
        const before = await measure();
        for (const [number, { table, columns }] of indexes.entries())
          await client.query(`CREATE INDEX joinery_trial_${number} ON ${quote(table)} (${columns.map(quote).join(", ")})`);
        const after = await measure();
        return { beforeMs: before.totalMs, afterMs: after.totalMs, used: walk(after.root).some((node) => node.index?.startsWith("joinery_trial_")) };
      }),

    async catalog() {
      const { rows } = await reader.query<{ table: string; tableLabel: string | null; rows: number; column: string; label: string | null; type: string }>(`
        SELECT c.relname AS "table", obj_description(c.oid) AS "tableLabel", greatest(c.reltuples, 0)::float8 AS rows,
               a.attname AS "column", col_description(c.oid, a.attnum) AS label, format_type(a.atttypid, NULL) AS type
          FROM pg_class c
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
         ORDER BY c.oid, a.attnum`);
      const { rows: indexes } = await reader.query<{ table: string; name: string; unique: boolean; columns: string[] }>(`
        SELECT t.relname AS "table", i.relname AS name, x.indisunique AS unique,
               array_agg(a.attname::text ORDER BY k.position) AS columns
          FROM pg_index x
          JOIN pg_class t ON t.oid = x.indrelid AND t.relnamespace = 'public'::regnamespace
          JOIN pg_class i ON i.oid = x.indexrelid
         CROSS JOIN LATERAL unnest(x.indkey::int2[]) WITH ORDINALITY AS k(number, position)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.number
         GROUP BY t.relname, i.relname, x.indisunique`);
      const { rows: foreignKeys } = await reader.query<{ table: string; column: string; toTable: string; toColumn: string }>(`
        SELECT t.relname AS "table", a.attname AS "column", r.relname AS "toTable", b.attname AS "toColumn"
          FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN pg_class r ON r.oid = c.confrelid
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
          JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = c.confkey[1]
         WHERE c.contype = 'f' AND cardinality(c.conkey) = 1`);

      const tables = new Map<string, CatalogTable>();
      for (const row of rows) {
        const own = indexes.filter((index) => index.table === row.table);
        let table = tables.get(row.table);
        if (!table) tables.set(row.table, (table = { name: row.table, label: row.tableLabel ?? row.table, rows: row.rows, columns: [], indexes: own.map(({ name, columns }) => ({ name, columns })) }));
        const key = foreignKeys.find((item) => item.table === row.table && item.column === row.column);
        table.columns.push({
          name: row.column, label: row.label ?? row.column, kind: kindOf(row.type),
          unique: own.some((index) => index.unique && index.columns.length === 1 && index.columns[0] === row.column),
          references: key ? { table: key.toTable, column: key.toColumn } : null,
        });
      }
      await listValues([...tables.values()], (table, column) => run(`SELECT DISTINCT ${quote(column)} FROM ${quote(table)} LIMIT ${MAX_LISTED_VALUES + 1}`, []).then((result) => result.rows));
      return { source: "shop", title, engine: "PostgreSQL", tables: [...tables.values()] };
    },
  };
}

/** 글자 열마다 값의 종류를 확인해, 적으면 목록을 붙인다. */
export async function listValues(tables: CatalogTable[], read: (table: string, column: string) => Promise<Cell[][]>) {
  const targets = tables.flatMap((table) => table.columns.filter((column) => column.kind === "text").map((column) => [table, column] as [CatalogTable, CatalogColumn]));
  await Promise.all(targets.map(async ([table, column]) => {
    const found = await read(table.name, column.name);
    if (found.length <= MAX_LISTED_VALUES) column.values = found.map(([value]) => String(value)).sort((a, b) => a.localeCompare(b, "ko"));
  }));
}
