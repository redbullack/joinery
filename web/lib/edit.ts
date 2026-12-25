import { foreignEdges } from "./draft";
import type { Catalog, QuerySpec, SpecColumn, SpecJoin } from "./spec";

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
    sort: spec.sort && columns.some((column) => column.id === spec.sort!.column) ? spec.sort : null,
    chart: keepAxes(spec, columns),
  };
}

export function toggleColumn(spec: QuerySpec, table: string, column: string): QuerySpec {
  const existing = spec.columns.filter((item) => item.table === table && item.column === column);
  if (existing.length === 0) return { ...spec, columns: [...spec.columns, { id: nextId("c", spec.columns), table, column }] };
  return existing.reduce((current, item) => removeColumn(current, item.id), spec);
}

export function removeColumn(spec: QuerySpec, id: string): QuerySpec {
  const columns = spec.columns.filter((column) => column.id !== id);
  return { ...spec, columns, sort: spec.sort?.column === id ? null : spec.sort, chart: keepAxes(spec, columns) };
}

/** 뺀 열의 번호는 다음 열이 다시 쓴다. 차트에 그 번호가 남으면 엉뚱한 열이 축에 놓이므로 함께 지운다. */
function keepAxes({ chart }: QuerySpec, columns: SpecColumn[]): QuerySpec["chart"] {
  if (!chart) return undefined;
  const keep = (id?: string) => (id === "none" || columns.some((column) => column.id === id) ? id : undefined);
  return { ...chart, x: keep(chart.x), y: keep(chart.y), color: keep(chart.color) };
}

/** 결과에 영향을 주는 부분만 비교한다. 노드를 옮기거나 차트 모양을 바꾼 것만으로 다시 실행할 필요는 없다. */
export const resultKey = (spec: QuerySpec) => JSON.stringify({ ...spec, chart: undefined, tables: spec.tables.map(({ id, name }) => [id, name]) });
