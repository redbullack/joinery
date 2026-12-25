import type { AiLimit } from "./ai-limit";
import type { Compiled } from "./compile";
import { walk, type Plan } from "./plan";
import type { Catalog, CatalogTable, QuerySpec } from "./spec";

/** 실행계획에서 확인할 수 있는 사실만으로 개선 후보를 찾는다. AI가 없어도 동작한다. */

export type Candidate = { table: string; columns: string[]; reason: string };
export type TrialIndex = { table: string; tableLabel: string; columns: string[]; columnLabels: string[]; ddl: string };
export type Trial = { indexes: TrialIndex[]; beforeMs: number; afterMs: number; used: boolean; effective: boolean };
export type Advice = { by: "ai" | "rules"; summary: string; trials: Trial[]; tips: string[]; limit?: AiLimit };

const LARGE_ROWS = 5000;
const FILTER = "filter column";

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
    add(table, [...new Set([...equal, ...range.slice(0, 1)])], FILTER);

    for (const join of spec.joins)
      for (const end of [join.from, join.to])
        if (end.table === node.table) add(table, [end.column], "join column");
  }
  return candidates.sort((a, b) => Number(b.reason === FILTER) - Number(a.reason === FILTER)); // 조건 열이 행을 가장 많이 줄이므로 먼저 시험한다.
}

export function findTips(spec: QuerySpec, plan: Plan, compiled: Compiled, catalog: Catalog): string[] {
  const nodes = walk(plan.root);
  const tips: string[] = [];
  if (spec.filters.length === 0 && spec.columns.some((column) => column.aggregate) && nodes.some((node) => node.kind === "full_scan" && node.rows >= LARGE_ROWS))
    tips.push("There is no filter, so every row is read. Narrow the period, or keep a pre-aggregated table if you check this often.");
  if (nodes.some((node) => node.spilled))
    tips.push("The query ran out of memory and used the disk. Fewer columns or a shorter period may make it faster.");
  if (nodes.some((node) => node.kind === "full_scan" && Math.max(node.rows, 1) / Math.max(node.estimatedRows, 1) > 10))
    tips.push("The database misjudged the number of rows by more than 10×. Refreshing its statistics (ANALYZE) can lead to a better plan.");
  if (spec.filters.some((filter) => filter.op === "contains"))
    tips.push("“LIKE %…%” cannot use a regular index. If you know the exact value, use “=”.");
  const kindOf = ({ table, column }: { table: string; column: string }) =>
    catalog.tables.find((item) => item.name === spec.tables.find((entry) => entry.id === table)?.name)?.columns.find((item) => item.name === column)?.kind;
  if (spec.filters.some((filter) => filter.op === "like" && kindOf(filter) !== "text"))
    tips.push("LIKE on a number or date compares it as text, so a regular index does not help. A range such as >= and <= is faster.");
  if (spec.filters.some((filter) => filter.op === "like" && kindOf(filter) === "text" && /^[%_]/.test(filter.value)))
    tips.push("A LIKE pattern that starts with % or _ cannot use a regular index. If you know how the value begins, write it first, like “Cord%”.");
  if (compiled.warnings.length > 0) tips.push("Apart from speed, some values may be counted twice. Check the notice above the result first.");
  return tips;
}

export const isEffective = (trial: { beforeMs: number; afterMs: number; used: boolean }) =>
  trial.used && trial.afterMs < trial.beforeMs * 0.8;

export const describeIndex = (index: TrialIndex) => `${index.tableLabel} (${index.columnLabels.join(" + ")})`;

/** 가장 빨라진 시험을 고른다. 인덱스가 늘면 저장이 느려지므로, 더 많이 만드는 쪽은 30% 넘게 빠를 때만 택한다. */
export function pickBest(trials: Trial[]): Trial | null {
  const effective = trials.filter((trial) => trial.effective).sort((a, b) => a.indexes.length - b.indexes.length);
  return effective.reduce<Trial | null>((best, trial) => {
    if (!best) return trial;
    return trial.afterMs < best.afterMs * (trial.indexes.length > best.indexes.length ? 0.7 : 1) ? trial : best;
  }, null);
}

export const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`);

export function summarize(trials: Trial[]): string {
  const best = pickBest(trials);
  if (best)
    return `An index on ${best.indexes.map(describeIndex).join(" and ")} would cut the time from ${ms(best.beforeMs)} to ${ms(best.afterMs)}. Like the index of a book, it leads straight to the rows that are needed.`;
  if (trials.length > 0) return "Indexes were tried, but none made a clear difference. This query has to read many rows, so narrowing the range will help more than an index.";
  return "Nothing in this query stands out as slow.";
}
