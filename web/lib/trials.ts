import { describeIndex, findCandidates, findTips, isEffective, ms, summarize, type Advice, type Trial, type TrialIndex } from "./advice";
import type { Compiled } from "./compile";
import type { Analyzer, IndexSpec } from "./source";
import type { Catalog, QuerySpec } from "./spec";

const MAX_TRIALS = 4;

export type AdviceContext = { spec: QuerySpec; compiled: Compiled; catalog: Catalog; analyzer: Analyzer; onStep: (text: string) => void };

/** 실행계획을 읽고 인덱스를 시험할 준비를 한다. 서버(PostgreSQL)와 브라우저(SQLite)가 함께 쓴다. */
export async function startAnalysis({ spec, compiled, catalog, analyzer, onStep }: AdviceContext) {
  onStep("Running the query and timing each step");
  const plan = await analyzer.explain(compiled.sql, compiled.values);
  const candidates = findCandidates(spec, plan, catalog);
  const tips = findTips(spec, plan, compiled);
  const trials: Trial[] = [];

  const tryIndexes = async (requested: IndexSpec[]): Promise<Trial | string> => {
    if (requested.length === 0 || requested.length > 3) return "Try 1 to 3 indexes at a time.";
    const indexes: TrialIndex[] = [];
    for (const { table: name, columns } of requested) {
      const table = catalog.tables.find((item) => item.name === name && spec.tables.some((entry) => entry.name === name));
      const infos = columns.map((column) => table?.columns.find((item) => item.name === column));
      if (!table || columns.length === 0 || columns.length > 3 || infos.some((info) => !info)) return "That table or column is not in this query.";
      indexes.push({ table: name, tableLabel: table.label, columns, columnLabels: infos.map((info) => info!.label), ddl: `CREATE INDEX idx_${name}_${columns.join("_")} ON ${name} (${columns.join(", ")});` });
    }
    const key = (list: TrialIndex[]) => list.map((index) => index.ddl).sort().join();
    const done = trials.find((trial) => key(trial.indexes) === key(indexes));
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

  return { plan, candidates, tips, trials, tryIndexes, byRules };
}
