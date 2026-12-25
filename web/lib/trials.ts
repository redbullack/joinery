import { describeIndex, findCandidates, findTips, isEffective, ms, summarize, type Advice, type Trial, type TrialIndex } from "./advice";
import type { Compiled } from "./compile";
import type { IndexSpec, Source } from "./sources/types";
import type { Catalog, QuerySpec } from "./spec";

const MAX_TRIALS = 3;

export type AdviceContext = { spec: QuerySpec; compiled: Compiled; catalog: Catalog; source: Pick<Source, "explain" | "tryIndexes">; onStep: (text: string) => void };

/** 실행계획을 읽고 인덱스를 시험할 준비를 한다. 서버와 브라우저(공개 버전)가 함께 쓴다. */
export async function startAnalysis({ spec, compiled, catalog, source, onStep }: AdviceContext) {
  onStep("쿼리를 실행하며 걸린 시간을 재고 있습니다");
  const plan = await source.explain(compiled.sql, compiled.values);
  const candidates = findCandidates(spec, plan, catalog);
  const tips = findTips(spec, plan, compiled);
  const trials: Trial[] = [];

  const tryIndexes = async (requested: IndexSpec[]): Promise<Trial | string> => {
    if (!source.tryIndexes) return "이 DB에서는 인덱스를 시험할 수 없습니다.";
    if (requested.length === 0 || requested.length > 3) return "인덱스는 한 번에 1~3개만 시험할 수 있습니다.";
    const indexes: TrialIndex[] = [];
    for (const { table: name, columns } of requested) {
      const table = catalog.tables.find((item) => item.name === name && spec.tables.some((entry) => entry.name === name));
      const infos = columns.map((column) => table?.columns.find((item) => item.name === column));
      if (!table || columns.length === 0 || columns.length > 3 || infos.some((info) => !info)) return "이 쿼리에 없는 테이블이나 열입니다.";
      indexes.push({ table: name, tableLabel: table.label, columns, columnLabels: infos.map((info) => info!.label), ddl: `CREATE INDEX ${catalog.engine === "SQLite" ? `idx_${name}_${columns.join("_")} ` : ""}ON ${name} (${columns.join(", ")});` });
    }
    const key = (list: TrialIndex[]) => list.map((index) => index.ddl).sort().join();
    const done = trials.find((trial) => key(trial.indexes) === key(indexes));
    if (done) return done;
    if (trials.length >= MAX_TRIALS) return "시험 횟수를 모두 썼습니다.";

    onStep(`${indexes.map(describeIndex).join(", ")} 인덱스를 시험하고 있습니다`);
    const measured = await source.tryIndexes(compiled.sql, compiled.values, indexes);
    const trial: Trial = { indexes, ...measured, effective: isEffective(measured) };
    trials.push(trial);
    onStep(`${ms(trial.beforeMs)}에서 ${ms(trial.afterMs)}${trial.effective ? "로 빨라졌습니다" : "로 큰 차이가 없습니다"}`);
    return trial;
  };

  const byRules = async (): Promise<Advice> => {
    if (source.tryIndexes) {
      // 하나씩 시험한 뒤, 후보가 둘 이상이면 함께 만들었을 때도 재 본다.
      const picked = candidates.slice(0, MAX_TRIALS - 1);
      for (const candidate of picked) await tryIndexes([candidate]);
      if (picked.length > 1) await tryIndexes(picked);
    }
    return { by: "rules", summary: summarize(trials, Boolean(source.tryIndexes), candidates, catalog), trials, tips };
  };

  return { plan, candidates, tips, trials, tryIndexes, byRules };
}
