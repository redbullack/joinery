import type { Compiled } from "./compile";
import { walk, type Plan } from "./plan";
import type { Catalog, CatalogTable, QuerySpec } from "./spec";

/** 실행계획에서 확인할 수 있는 사실만으로 개선 후보를 찾는다. AI가 없어도 동작한다. */

export type Candidate = { table: string; columns: string[]; reason: string };
export type TrialIndex = { table: string; tableLabel: string; columns: string[]; columnLabels: string[]; ddl: string };
export type Trial = { indexes: TrialIndex[]; beforeMs: number; afterMs: number; used: boolean; effective: boolean };
export type Advice = { by: "ai" | "rules"; summary: string; trials: Trial[]; tips: string[] };

const LARGE_ROWS = 5000;

export function findCandidates(spec: QuerySpec, plan: Plan, catalog: Catalog): Candidate[] {
  const candidates: Candidate[] = [];
  const add = (table: CatalogTable, columns: string[], reason: string) => {
    const covered = table.indexes.some((index) => columns.every((column, position) => index.columns[position] === column));
    const repeated = candidates.some((item) => item.table === table.name && item.columns.join() === columns.join());
    if (columns.length > 0 && !covered && !repeated) candidates.push({ table: table.name, columns, reason });
  };

  for (const node of walk(plan.root)) {
    const table = catalog.tables.find((item) => item.name === spec.tables.find((entry) => entry.id === node.table)?.name);
    if (!table) continue;
    // SQLite는 읽은 행 수를 단계별로 알려 주지 않는다. 번호로 하나씩 찾는 단계도 수만 번 되풀이될 수 있어 큰 테이블이면 모두 후보로 본다.
    if (plan.untimed ? table.rows < LARGE_ROWS : node.kind !== "full_scan" || node.rows + node.removedRows < LARGE_ROWS) continue;

    // 같음 조건을 앞에, 범위 조건 하나를 뒤에 두어야 인덱스가 두 조건을 모두 좁힌다.
    const own = spec.filters.filter((filter) => filter.table === node.table);
    const equal = own.filter((filter) => filter.op === "eq").map((filter) => filter.column);
    const range = own.filter((filter) => ["gt", "gte", "lt", "lte"].includes(filter.op)).map((filter) => filter.column);
    add(table, [...new Set([...equal, ...range.slice(0, 1)])], "조건으로 거르는 열");

    for (const join of spec.joins)
      for (const end of [join.from, join.to])
        if (end.table === node.table) add(table, [end.column], "다른 테이블과 잇는 열");
  }
  return candidates;
}

export function findTips(spec: QuerySpec, plan: Plan, compiled: Compiled): string[] {
  const nodes = walk(plan.root);
  const tips: string[] = [];
  if (spec.filters.length === 0 && spec.columns.some((column) => column.aggregate) && nodes.some((node) => node.kind === "full_scan" && node.rows >= LARGE_ROWS))
    tips.push("조건이 없어 모든 행을 읽어 계산합니다. 기간을 좁히거나, 자주 보는 결과라면 미리 집계한 테이블을 두는 편이 좋습니다.");
  if (nodes.some((node) => node.spilled))
    tips.push("메모리가 모자라 디스크를 함께 썼습니다. 보여줄 열이나 기간을 줄이면 빨라질 수 있습니다.");
  if (nodes.some((node) => node.kind === "full_scan" && Math.max(node.rows, 1) / Math.max(node.estimatedRows, 1) > 10))
    tips.push("DB가 예상한 행 수와 실제가 10배 넘게 다릅니다. 통계를 새로 모으면(ANALYZE) 더 나은 방법을 고를 수 있습니다.");
  if (spec.filters.some((filter) => filter.op === "contains"))
    tips.push("'포함' 조건은 일반 인덱스를 쓰지 못합니다. 값이 정해져 있다면 '같음'으로 바꿔 보세요.");
  if (spec.filters.some((filter) => filter.op === "like" && /^[%_]/.test(filter.value)))
    tips.push("LIKE 값이 %나 _로 시작하면 일반 인덱스를 쓰지 못합니다. 앞부분을 알고 있다면 '김%'처럼 앞을 정해 주세요.");
  if (compiled.warnings.length > 0) tips.push("속도와 별개로 결과가 중복 계산될 수 있습니다. 결과 위의 안내를 먼저 확인하세요.");
  return tips;
}

export const isEffective = (trial: { beforeMs: number; afterMs: number; used: boolean }) =>
  trial.used && trial.afterMs < trial.beforeMs * 0.8;

export const describeIndex = (index: TrialIndex) => `${index.tableLabel}의 ${index.columnLabels.join("+")}`;

/** 가장 빨라진 시험을 고른다. 인덱스가 늘면 저장이 느려지므로, 더 많이 만드는 쪽은 30% 넘게 빠를 때만 택한다. */
export function pickBest(trials: Trial[]): Trial | null {
  const effective = trials.filter((trial) => trial.effective).sort((a, b) => a.indexes.length - b.indexes.length);
  return effective.reduce<Trial | null>((best, trial) => {
    if (!best) return trial;
    return trial.afterMs < best.afterMs * (trial.indexes.length > best.indexes.length ? 0.7 : 1) ? trial : best;
  }, null);
}

export const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(2)}초` : `${value < 10 ? value.toFixed(1) : Math.round(value)}ms`);

export function summarize(trials: Trial[], canTry: boolean, candidates: Candidate[], catalog: Catalog): string {
  const best = pickBest(trials);
  if (best)
    return `${best.indexes.map(describeIndex).join(", ")}에 인덱스를 만들면 ${ms(best.beforeMs)}에서 ${ms(best.afterMs)}로 줄어듭니다. 책의 찾아보기처럼 필요한 행만 바로 찾게 됩니다.`;
  if (trials.length > 0) return "인덱스를 만들어 시험했지만 뚜렷하게 빨라지지 않았습니다. 지금 쿼리는 많은 행을 읽어야 해서 인덱스보다 범위를 줄이는 편이 낫습니다.";
  if (candidates.length > 0 && !canTry) {
    const table = catalog.tables.find((item) => item.name === candidates[0].table)!;
    const labels = candidates[0].columns.map((name) => table.columns.find((column) => column.name === name)!.label);
    return `${table.label}의 ${labels.join(", ")}에 인덱스를 두면 빨라질 수 있습니다. ${catalog.engine}은 인덱스를 만든 뒤 되돌릴 수 없어 효과를 직접 재지는 않았습니다.`;
  }
  return "지금 구성에서 눈에 띄게 느린 부분을 찾지 못했습니다.";
}
