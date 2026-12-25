import type { Database } from "@sqlite.org/sqlite-wasm";
import type { Advice } from "@/lib/advice";
import { compile } from "@/lib/compile";
import { fromSqlite, walk, type Plan, type SqliteStep } from "@/lib/plan";
import type { QueryResult } from "@/lib/saved";
import type { Analyzer, Cell } from "@/lib/source";
import { rowsIn, type QuerySpec } from "@/lib/spec";
import { postJson } from "@/lib/format";
import { analyze, type Decision } from "@/lib/trials";
import { CATALOGS } from "./sample";

/**
 * 방문자의 브라우저에서 도는 SQLite. D1에 넣은 것과 똑같은 예제 데이터를 내려받아 쓴다.
 * 인덱스를 만들어 시험하면 D1에서는 한 번에 2만 행을 써서 하루 한도를 금방 다 쓴다. 여기서는 한도도 없고 다른 사람에게 영향도 없다.
 */

const catalog = CATALOGS.d1;
let opened: Promise<Database> | undefined;

function open(): Promise<Database> {
  if (opened) return opened;
  opened = (async () => {
    const [{ default: init }, response] = await Promise.all([import("@sqlite.org/sqlite-wasm"), fetch("/sample.sqlite")]);
    if (!response.ok) throw new Error("The sample data could not be downloaded.");
    const [sqlite3, bytes] = await Promise.all([init(), response.arrayBuffer()]);
    const db = new sqlite3.oo1.DB(":memory:");
    const memory = sqlite3.wasm.allocFromTypedArray(bytes);
    const flags = sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
    db.checkRc(sqlite3.capi.sqlite3_deserialize(db.pointer!, "main", memory, bytes.byteLength, bytes.byteLength, flags));
    return db;
  })();
  opened.catch(() => { opened = undefined; }); // 실패하면 다음에 다시 받는다.
  return opened;
}

const read = (db: Database, sql: string, values: string[]) =>
  db.exec({ sql, bind: values.length > 0 ? values : undefined, rowMode: "array", returnValue: "resultRows" }) as unknown as Cell[][];
const steps = (db: Database, sql: string, values: string[]) =>
  read(db, `EXPLAIN QUERY PLAN ${sql}`, values).map(([id, parent, , detail]): SqliteStep => ({ id: Number(id), parent: Number(parent), detail: String(detail) }));

/** 브라우저의 시계는 0.1ms 단위로 끊긴다. 짧은 쿼리도 잴 수 있게 20ms가 찰 때까지 되풀이해 평균을 내고, 세 번 가운데 중간 값을 쓴다. */
function measure(db: Database, sql: string, values: string[]) {
  const times = [0, 1, 2].map(() => {
    const started = performance.now();
    let [count, elapsed] = [0, 0];
    do { read(db, sql, values); count++; elapsed = performance.now() - started; } while (elapsed < 20);
    return elapsed / count;
  });
  return times.sort((a, b) => a - b)[1];
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

function createAnalyzer(db: Database, spec: QuerySpec): Analyzer {
  const rowsOf = rowsIn(spec, catalog);
  return {
    async explain(sql, values) { return fromSqlite(steps(db, sql, values), measure(db, sql, values), rowsOf); },
    async tryIndexes(sql, values, indexes) {
      await new Promise((resolve) => setTimeout(resolve)); // 진행 상황이 화면에 먼저 나타나게 한다.
      const beforeMs = measure(db, sql, values);
      db.exec("BEGIN");
      try {
        for (const [number, { table, columns }] of indexes.entries())
          db.exec(`CREATE INDEX joinery_trial_${number} ON ${quote(table)} (${columns.map(quote).join(", ")})`);
        const afterMs = measure(db, sql, values);
        const plan = fromSqlite(steps(db, sql, values), afterMs, rowsOf);
        return { beforeMs, afterMs, used: walk(plan.root).some((node) => node.index?.startsWith("joinery_trial_")) };
      } finally {
        db.exec("ROLLBACK");
      }
    },
  };
}

export async function runInBrowser(spec: QuerySpec): Promise<QueryResult> {
  const { sql, values, output } = compile(spec, catalog);
  const db = await open();
  const started = performance.now();
  const rows = read(db, sql, values);
  return { columns: output, rows, ms: performance.now() - started, ranAt: new Date().toISOString(), local: true };
}

export async function explainInBrowser(spec: QuerySpec): Promise<Plan> {
  const { sql, values } = compile(spec, catalog);
  return { ...(await createAnalyzer(await open(), spec).explain(sql, values)), local: true };
}

/** 시험은 여기서 하고, 무엇을 시험할지와 결론은 서버를 통해 AI가 정한다. */
export async function adviseInBrowser(spec: QuerySpec, aiReady: boolean, onStep: (text: string) => void): Promise<Advice> {
  onStep("Preparing the test data");
  const analyzer = createAnalyzer(await open(), spec);
  return analyze({ spec, compiled: compile(spec, catalog), catalog, analyzer, onStep }, aiReady ? (trials) => postJson<Decision>("/api/advise/next", {
    spec,
    trials: trials.map(({ indexes, beforeMs, afterMs, used }) => ({ indexes: indexes.map(({ table, columns }) => ({ table, columns })), beforeMs, afterMs, used })),
  }) : null);
}
