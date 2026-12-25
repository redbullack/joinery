import { foreignEdges } from "./draft";
import { isGrouped, type Catalog, type CatalogColumn, type QuerySpec, type SpecColumn, type SpecJoin } from "./spec";

/** 화면에서 노드를 바꾸는 동작. 관련된 항목을 함께 정리해 항상 앞뒤가 맞는 구성을 돌려준다. */

export function nextId(prefix: string, items: { id: string }[]) {
  const used = new Set(items.map((item) => item.id));
  for (let number = 1; ; number++) if (!used.has(`${prefix}${number}`)) return `${prefix}${number}`;
}

/** 테이블을 놓고, 외래 키로 이어지는 테이블이 이미 있으면 선까지 잇는다. */
export function addTable(spec: QuerySpec, name: string, catalog: Catalog, position?: { x: number; y: number }): QuerySpec {
  const id = nextId("t", spec.tables);
  const right = spec.tables.reduce((max, table) => Math.max(max, table.x), -360);
  const place = position ?? { x: right + 360, y: spec.tables.at(-1)?.y ?? 0 };
  const edge = foreignEdges(catalog).flatMap((item) => [item, { from: item.to, to: item.from }])
    .map((item) => ({ item, other: spec.tables.find((table) => table.name === item.to.table) }))
    .find(({ item, other }) => item.from.table === name && other && other.name !== name);
  const join: SpecJoin | null = edge
    ? { id: nextId("j", spec.joins), type: "inner", from: { table: id, column: edge.item.from.column }, to: { table: edge.other!.id, column: edge.item.to.column } }
    : null;
  return { ...spec, tables: [...spec.tables, { id, name, ...place }], joins: join ? [...spec.joins, join] : spec.joins };
}

export function removeTable(spec: QuerySpec, tableId: string): QuerySpec {
  const columns = spec.columns.filter((column) => column.table !== tableId);
  return {
    ...spec,
    tables: spec.tables.filter((table) => table.id !== tableId),
    joins: spec.joins.filter((join) => join.from.table !== tableId && join.to.table !== tableId),
    columns,
    filters: spec.filters.filter((filter) => filter.table !== tableId),
    sort: spec.sort.filter((item) => columns.some((column) => column.id === item.column)),
    chart: keepAxes(spec, columns),
  };
}

/** 더할 수 있는 숫자인지. 번호는 숫자여도 더할 뜻이 없다. */
const isAmount = (info: CatalogColumn) => info.kind === "number" && !info.unique && !info.references;

/** GROUP BY를 켜면 숫자 열은 합계로 시작한다. 숫자로 묶으면 행이 거의 줄지 않기 때문이다. 끄면 집계를 뺀다. */
export const setGrouped = (spec: QuerySpec, grouped: boolean, infoOf: (column: SpecColumn) => CatalogColumn | undefined): QuerySpec => ({
  ...spec, grouped,
  columns: spec.columns.map((column) => {
    if (!grouped) return { ...column, aggregate: undefined };
    const info = infoOf(column);
    return info && isAmount(info) && !column.aggregate ? { ...column, aggregate: "sum" } : column;
  }),
});

/** 이미 고른 열도 다른 방법으로 한 번 더 계산할 수 있게 새 열로 넣는다. */
export const addCalculation = (spec: QuerySpec, table: string, info: CatalogColumn): QuerySpec =>
  ({ ...spec, grouped: true, columns: [...spec.columns, { id: nextId("c", spec.columns), table, column: info.name, aggregate: isAmount(info) ? "sum" : "count" }] });

export const moveItem = <Item>(items: Item[], from: number, to: number) => items.toSpliced(from, 1).toSpliced(to, 0, items[from]);

export function toggleColumn(spec: QuerySpec, table: string, info: CatalogColumn): QuerySpec {
  const existing = spec.columns.filter((item) => item.table === table && item.column === info.name);
  if (existing.length === 0) return {
    ...spec, columns: [...spec.columns, { id: nextId("c", spec.columns), table, column: info.name, ...(isGrouped(spec) && isAmount(info) && { aggregate: "sum" as const }) }],
  };
  return existing.reduce((current, item) => removeColumn(current, item.id), spec);
}

export function removeColumn(spec: QuerySpec, id: string): QuerySpec {
  const columns = spec.columns.filter((column) => column.id !== id);
  return { ...spec, columns, sort: spec.sort.filter((item) => item.column !== id), chart: keepAxes(spec, columns) };
}

/** 뺀 열의 번호는 다음 열이 다시 쓴다. 차트에 그 번호가 남으면 엉뚱한 열이 축에 놓이므로 함께 지운다. */
function keepAxes({ chart }: QuerySpec, columns: SpecColumn[]): QuerySpec["chart"] {
  if (!chart) return undefined;
  const keep = (id?: string) => (id === "none" || columns.some((column) => column.id === id) ? id : undefined);
  return { ...chart, x: keep(chart.x), y: keep(chart.y), color: keep(chart.color) };
}

/** 결과에 영향을 주는 부분만 비교한다. 노드를 옮기거나 차트 모양을 바꾼 것만으로 다시 실행할 필요는 없다. */
export const resultKey = (spec: QuerySpec) => JSON.stringify({ ...spec, chart: undefined, tables: spec.tables.map(({ id, name }) => [id, name]) });
