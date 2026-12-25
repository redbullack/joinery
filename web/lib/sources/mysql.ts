import "server-only";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { fromMySql } from "../plan";
import type { CatalogTable, ColumnKind } from "../spec";
import { listValues } from "./postgres";
import { MAX_LISTED_VALUES, TIMEOUT_MS, type Cell, type Source } from "./types";

const quote = (name: string) => `\`${name.replaceAll("`", "``")}\``;
const kindOf = (type: string): ColumnKind =>
  /int|decimal|double|float/.test(type) ? "number" : type === "date" ? "date" : /datetime|timestamp/.test(type) ? "datetime" : "text";

export function createMySqlSource(title: string, url: string): Source {
  const pool = mysql.createPool({ uri: url, connectionLimit: 6, dateStrings: true, decimalNumbers: true, charset: "utf8mb4" });

  const withConnection = async <Result>(work: (connection: mysql.PoolConnection) => Promise<Result>) => {
    const connection = await pool.getConnection();
    try {
      await connection.query(`SET SESSION max_execution_time = ${TIMEOUT_MS}, explain_json_format_version = 2`);
      await connection.query("START TRANSACTION READ ONLY");
      const result = await work(connection);
      await connection.query("ROLLBACK");
      connection.release();
      return result;
    } catch (error) {
      connection.destroy(); // 상태를 알 수 없는 연결은 다시 쓰지 않는다.
      throw error;
    }
  };

  const run = (sql: string, values: string[]) =>
    withConnection(async (connection) => {
      const [rows] = await connection.execute({ sql, rowsAsArray: true, timeout: TIMEOUT_MS + 2000 }, values);
      return { rows: rows as unknown as Cell[][] };
    });

  return {
    run,

    explain: (sql, values) =>
      withConnection(async (connection) => {
        const [rows] = await connection.query<RowDataPacket[]>({ sql: `EXPLAIN ANALYZE FORMAT=JSON ${sql}`, timeout: TIMEOUT_MS + 2000 }, values);
        const plan = rows[0].EXPLAIN as unknown;
        return fromMySql(typeof plan === "string" ? JSON.parse(plan) : plan as Parameters<typeof fromMySql>[0]);
      }),

    async catalog() {
      const [rows] = await pool.query<RowDataPacket[]>(`
        SELECT t.table_name AS tableName, t.table_comment AS tableLabel, t.table_rows AS tableRows,
               c.column_name AS columnName, c.column_comment AS label, c.data_type AS type
          FROM information_schema.tables t
          JOIN information_schema.columns c ON c.table_schema = t.table_schema AND c.table_name = t.table_name
         WHERE t.table_schema = DATABASE()
         ORDER BY t.create_time, t.table_name, c.ordinal_position`);
      const [indexes] = await pool.query<RowDataPacket[]>(`
        SELECT table_name AS tableName, index_name AS name, MAX(non_unique) AS nonUnique,
               GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columnNames
          FROM information_schema.statistics WHERE table_schema = DATABASE()
         GROUP BY table_name, index_name`);
      const [foreignKeys] = await pool.query<RowDataPacket[]>(`
        SELECT table_name AS tableName, column_name AS columnName, referenced_table_name AS toTable, referenced_column_name AS toColumn
          FROM information_schema.key_column_usage
         WHERE table_schema = DATABASE() AND referenced_table_name IS NOT NULL`);

      const tables = new Map<string, CatalogTable>();
      for (const row of rows) {
        const own = indexes
          .filter((index) => index.tableName === row.tableName)
          .map((index) => ({ name: index.name as string, columns: (index.columnNames as string).split(","), unique: Number(index.nonUnique) === 0 }));
        let table = tables.get(row.tableName);
        if (!table) tables.set(row.tableName, (table = { name: row.tableName, label: row.tableLabel || row.tableName, rows: Number(row.tableRows), columns: [], indexes: own.map(({ name, columns }) => ({ name, columns })) }));
        const key = foreignKeys.find((item) => item.tableName === row.tableName && item.columnName === row.columnName);
        table.columns.push({
          name: row.columnName, label: row.label || row.columnName, kind: kindOf(row.type),
          unique: own.some((index) => index.unique && index.columns.length === 1 && index.columns[0] === row.columnName),
          references: key ? { table: key.toTable, column: key.toColumn } : null,
        });
      }
      await listValues([...tables.values()], (table, column) => run(`SELECT DISTINCT ${quote(column)} FROM ${quote(table)} LIMIT ${MAX_LISTED_VALUES + 1}`, []).then((result) => result.rows));
      return { source: "support", title, engine: "MySQL", tables: [...tables.values()] };
    },
  };
}
