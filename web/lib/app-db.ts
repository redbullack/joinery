import "server-only";
import pg from "pg";

const store = globalThis as typeof globalThis & { joineryAppDb?: pg.Pool };

export function appDb() {
  if (!store.joineryAppDb) {
    store.joineryAppDb = new pg.Pool({ connectionString: process.env.APP_DB_URL, max: 6 });
    store.joineryAppDb.on("error", (error) => console.error("유휴 연결 오류", error));
  }
  return store.joineryAppDb;
}
