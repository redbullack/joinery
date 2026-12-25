import type { AiLimit } from "./ai-limit";
import { describeIndex, findCandidates, findTips, isEffective, ms, summarize, type Advice, type Trial, type TrialIndex } from "./advice";
import type { Compiled } from "./compile";
import type { Plan } from "./plan";
import type { Analyzer, IndexSpec } from "./source";
import type { Catalog, QuerySpec } from "./spec";

export const MAX_TRIALS = 4;

export type AdviceContext = { spec: QuerySpec; compiled: Compiled; catalog: Catalog; analyzer: Analyzer; onStep: (text: string) => void };

/** 시험할 인덱스가 이 쿼리의 테이블과 열로만 되어 있는지 확인한다. 아니면 이유를 돌려준다. */
export function resolveIndexes(requested: IndexSpec[], spec: QuerySpec, catalog: Catalog): TrialIndex[] | string {
  if (requested.length === 0 || requested.length > 3) return "Try 1 to 3 indexes at a time.";
  const indexes: TrialIndex[] = [];
  for (const { table: name, columns } of requested) {
    const table = catalog.tables.find((item) => item.name === name && spec.tables.some((entry) => entry.name === name));
    const infos = columns.map((column) => table?.columns.find((item) => item.name === column));
    if (!table || columns.length === 0 || columns.length > 3 || infos.some((info) => !info)) return "That table or column is not in this query.";
    indexes.push({ table: name, tableLabel: table.label, columns, columnLabels: infos.map((info) => info!.label), ddl: `CREATE INDEX idx_${name}_${columns.join("_")} ON ${name} (${columns.join(", ")});` });
  }
  return indexes;
}

/** 순서만 다른 같은 묶음을 이미 시험했으면 찾는다. */
export function findTrial<Item extends { indexes: TrialIndex[] }>(trials: Item[], indexes: TrialIndex[]) {
  const key = (list: TrialIndex[]) => list.map((index) => index.ddl).sort().join();
  return trials.find((trial) => key(trial.indexes) === key(indexes));
}

/** 실행계획을 읽고 인덱스를 시험할 준비를 한다. 서버(PostgreSQL)와 브라우저(SQLite)가 함께 쓴다. */
async function startAnalysis({ spec, compiled, catalog, analyzer, onStep }: AdviceContext) {
  onStep("Running the query and timing each step");
  const plan = await analyzer.explain(compiled.sql, compiled.values);
  const candidates = findCandidates(spec, plan, catalog);
  const tips = findTips(spec, plan, compiled, catalog);
  const trials: Trial[] = [];

  const tryIndexes = async (requested: IndexSpec[]): Promise<Trial | string> => {
    const indexes = resolveIndexes(requested, spec, catalog);
    if (typeof indexes === "string") return indexes;
    const done = findTrial(trials, indexes);
    if (done) return done;
    if (trials.length >= MAX_TRIALS) return "No trials left.";

    onStep(`Trying an index on ${indexes.map(describeIndex).join(" and ")}`);
    const measured = await analyzer.tryIndexes(compiled.sql, compiled.values, indexes);
    const trial: Trial = { indexes, ...measured, effective: isEffective(measured) };
    trials.push(trial);
    onStep(`${ms(trial.beforeMs)} → ${ms(trial.afterMs)}: ${trial.effective ? "faster" : "no clear difference"}`);
    return trial;
  };

  const byRules = async (): Promise<Advice> => {
    // 하나씩 시험한 뒤, 후보가 둘 이상이면 함께 만들었을 때도 재 본다.
    const picked = candidates.slice(0, MAX_TRIALS - 1);
    for (const candidate of picked) await tryIndexes([candidate]);
    if (picked.length > 1) await tryIndexes(picked);
    return { by: "rules", summary: summarize(trials), trials, tips };
  };

  return { plan, tips, trials, tryIndexes, byRules };
}

export type Decision = { indexes: IndexSpec[] } | { summary: string };

/** AI가 다음에 시험할 것을 정하고, 재 본 결과를 보고 다시 정한다. AI가 실패하면 남은 시험은 규칙이 이어받는다. */
export async function analyze(context: AdviceContext, decide: ((trials: Trial[], plan: Plan) => Promise<Decision>) | null): Promise<Advice> {
  const { plan, trials, tips, tryIndexes, byRules } = await startAnalysis(context);
  let limit: AiLimit | undefined;
  for (let turn = 0; decide && turn <= MAX_TRIALS; turn++) {
    context.onStep(turn === 0 ? "AI is reading the query plan" : "AI is reviewing the results");
    const decision = await decide(trials, plan).catch((error: Error & { limit?: AiLimit }) => {
      limit = error.limit;
      context.onStep(`${error.message} Continuing with built-in rules`);
    });
    if (!decision) break;
    if ("summary" in decision) return { by: "ai", summary: decision.summary, trials, tips };
    await tryIndexes(decision.indexes);
  }
  return { ...(await byRules()), limit };
}
