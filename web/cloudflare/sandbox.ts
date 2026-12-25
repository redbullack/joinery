import type { Database } from "@sqlite.org/sqlite-wasm";
import type { Advice } from "@/lib/advice";
import { compile } from "@/lib/compile";
import { fromSqlite, walk, type Plan, type SqliteStep } from "@/lib/plan";
import type { QueryResult } from "@/lib/saved";
import type { Cell, IndexSpec } from "@/lib/sources/types";
import type { QuerySpec, SourceId } from "@/lib/spec";
import { startAnalysis } from "@/lib/trials";
import { SAMPLE_CATALOGS } from "./sample";

/**
 * 방문자의 브라우저에서 도는 SQLite. D1에 넣은 것과 똑같은 예제 데이터를 내려받아 쓴다.
 * 인덱스를 만들어 시험하면 D1에서는 한 번에 2만 행을 써서 하루 한도를 금방 다 쓴다. 여기서는 한도도 없고 다른 사람에게 영향도 없다.
 */

const databases = new Map<SourceId, Promise<Database>>();

function open(source: SourceId): Promise<Database> {
  const opened = databases.get(source);
  if (opened) return opened;
  const opening = (async () => {
    const [{ default: init }, response] = await Promise.all([import("@sqlite.org/sqlite-wasm"), fetch(`/sample/${source}.sqlite`)]);
    if (!response.ok) throw new Error("시험용 데이터를 내려받지 못했습니다.");
    const [sqlite3, bytes] = await Promise.all([init(), response.arrayBuffer()]);
    const db = new sqlite3.oo1.DB(":memory:");
    const memory = sqlite3.wasm.allocFromTypedArray(bytes);
    const flags = sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
    db.checkRc(sqlite3.capi.sqlite3_deserialize(db.pointer!, "main", memory, bytes.byteLength, bytes.byteLength, flags));
    return db;
  })();
  opening.catch(() => databases.delete(source)); // 실패하면 다음에 다시 받는다.
  databases.set(source, opening);
  return opening;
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

function createSource(db: Database, spec: QuerySpec) {
  const rowsOf = (alias: string) => SAMPLE_CATALOGS[spec.source].tables.find((table) => table.name === spec.tables.find((item) => item.id === alias)?.name)?.rows ?? 0;
  return {
    async explain(sql: string, values: string[]) { return fromSqlite(steps(db, sql, values), measure(db, sql, values), rowsOf); },
    async tryIndexes(sql: string, values: string[], indexes: IndexSpec[]) {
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
  const { sql, values, output } = compile(spec, SAMPLE_CATALOGS[spec.source]);
  const db = await open(spec.source);
  const started = performance.now();
  const rows = read(db, sql, values);
  return { columns: output, rows, ms: performance.now() - started, ranAt: new Date().toISOString(), local: true };
}

export async function explainInBrowser(spec: QuerySpec): Promise<Plan> {
  const { sql, values } = compile(spec, SAMPLE_CATALOGS[spec.source]);
  return createSource(await open(spec.source), spec).explain(sql, values);
}

export async function adviseInBrowser(spec: QuerySpec, onStep: (text: string) => void): Promise<Advice> {
  const catalog = SAMPLE_CATALOGS[spec.source];
  onStep("시험용 데이터를 준비하고 있습니다");
  const source = createSource(await open(spec.source), spec);
  const { byRules } = await startAnalysis({ spec, compiled: compile(spec, catalog), catalog, source, onStep });
  return byRules();
}
