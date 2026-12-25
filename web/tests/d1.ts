import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/** 테스트용 D1. 앱과 better-auth가 쓰는 만큼만 node:sqlite로 흉내 낸다. */
export function fakeD1(schema: string) {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  const statement = (sql: string, values: SQLInputValue[] = []) => {
    const all = async () => {
      const prepared = db.prepare(sql);
      const results = prepared.columns().length > 0 ? prepared.all(...values) : (prepared.run(...values), []);
      return { success: true, results, meta: { changes: Number(db.prepare("SELECT changes() AS n").get()!.n), last_row_id: 0, duration: 0, rows_read: 0, rows_written: 0 } };
    };
    return { bind: (...next: SQLInputValue[]) => statement(sql, next), all, run: all, first: async () => (await all()).results[0] ?? null };
  };
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: ReturnType<typeof statement>[]) => { const done = []; for (const item of statements) done.push(await item.all()); return done; },
    exec: async (sql: string) => db.exec(sql),
    rows: (sql: string) => db.prepare(sql).all() as Record<string, unknown>[],
  };
}
