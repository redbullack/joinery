import { env, waitUntil } from "cloudflare:workers";
import pg from "pg";
import { fromPostgres, walk } from "@/lib/plan";
import type { Analyzer, Cell, RunResult } from "@/lib/source";

/**
 * Neon의 PostgreSQL. 연결은 Hyperdrive가 모아 두고 다시 쓴다.
 * 조회는 읽기 전용 계정으로 하고, 인덱스 시험만 예제 테이블의 주인 계정으로 한다.
 */

const TIMEOUT_MS = 5000;
const { builtins } = pg.types;
const NUMERIC_TYPES: number[] = [builtins.INT8, builtins.NUMERIC];
const TIME_TYPES: number[] = [builtins.DATE, builtins.TIMESTAMP, builtins.TIMESTAMPTZ];

// 날짜는 시간대 변환 없이 DB가 준 글자 그대로 쓴다.
const types = {
  getTypeParser: (oid: number, format?: "text" | "binary") =>
    NUMERIC_TYPES.includes(oid) ? Number : TIME_TYPES.includes(oid) ? (value: string) => value : pg.types.getTypeParser(oid, format as "text"),
} as pg.CustomTypesConfig;

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

async function inTransaction<Result>(account: "NEON_READER" | "NEON_OWNER", begin: string, timeoutMs: number, work: (client: pg.Client) => Promise<Result>) {
  const client = new pg.Client({ connectionString: env[account].connectionString, connectionTimeoutMillis: 15_000 });
  let finished = false;
  client.on("error", (error) => { if (!finished) console.error("PostgreSQL 연결 오류", error); }); // 다 쓰고 닫을 때 나는 오류는 알릴 필요가 없다.
  await client.connect();
  try {
    await client.query(begin);
    await client.query(`SET LOCAL statement_timeout = ${timeoutMs}`);
    return await work(client);
  } finally {
    // 읽기만 하거나 인덱스를 시험할 뿐이라 언제나 되돌린다.
    await client.query("ROLLBACK").catch(() => {});
    finished = true;
    waitUntil(client.end().catch(() => {}));
  }
}

const explainWith = async (client: pg.Client, sql: string, values: string[]) => {
  const { rows } = await client.query<{ "QUERY PLAN": Parameters<typeof fromPostgres>[0][] }>(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, values);
  return fromPostgres(rows[0]["QUERY PLAN"][0]);
};

export const runPostgres = (sql: string, values: string[]): Promise<RunResult> =>
  inTransaction("NEON_READER", "BEGIN READ ONLY", TIMEOUT_MS, async (client) => {
    const started = Date.now();
    const { rows } = await client.query<Cell[]>({ text: sql, values, rowMode: "array", types });
    return { rows, ms: Date.now() - started };
  });

export const postgresAnalyzer: Analyzer = {
  explain: (sql, values) => inTransaction("NEON_READER", "BEGIN READ ONLY", TIMEOUT_MS, (client) => explainWith(client, sql, values)),

  // PostgreSQL은 CREATE INDEX도 트랜잭션 안에서 되돌릴 수 있다. 실제로 만들어 재 본 뒤 취소하면 흔적이 남지 않는다.
  tryIndexes: (sql, values, indexes) =>
    inTransaction("NEON_OWNER", "BEGIN", 10_000, async (client) => {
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
};
