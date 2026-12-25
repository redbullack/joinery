import { aggregatesFor, isGrouped, isTime, operatorsFor, AGGREGATE_LABEL, BUCKET_LABEL } from "./spec";
import type { Catalog, CatalogColumn, ColumnRef, QuerySpec, SpecColumn, SpecFilter, SpecJoin } from "./spec";

/** 사용자에게 그대로 보여줄 수 있는 문제. */
export class SpecError extends Error {}

export type OutputColumn = { id: string; label: string; numeric: boolean; time: boolean };
export type Compiled = { sql: string; values: string[]; output: OutputColumn[]; warnings: string[] };

/**
 * 노드 구성을 SQL로 바꾼다.
 * 테이블과 열 이름은 카탈로그에 있는 것만 쓰고, 사용자가 입력한 값은 모두 바인드 변수로 넘긴다.
 */
export function compile(spec: QuerySpec, catalog: Catalog): Compiled {
  const { engine } = catalog;
  const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
  const find = createFinder(spec, catalog);
  const sqlRef = (ref: ColumnRef) => (find(ref), `${ref.table}.${quote(ref.column)}`);

  if (spec.tables.length === 0) throw new SpecError("Add a table first.");
  if (spec.columns.length === 0) throw new SpecError("Pick the columns you want to see.");
  for (const [what, ids] of [["tables", spec.tables], ["columns", spec.columns]] as const)
    if (new Set(ids.map((item) => item.id)).size !== ids.length) throw new SpecError(`Some ${what} share the same ID.`);

  const values: string[] = [];
  const bind = (value: string) => (values.push(value), engine === "PostgreSQL" ? `$${values.length}` : "?");

  const output: OutputColumn[] = [];
  const select: string[] = [];
  const groups: string[] = [];
  const grouped = isGrouped(spec);

  spec.columns.forEach((column, index) => {
    const info = find(column);
    const expression = columnSql(column, info, sqlRef(column), engine);
    if (grouped && !column.aggregate) groups.push(expression);
    select.push(`${expression} AS c${index + 1}`);
    output.push({
      id: column.id,
      label: outputLabel(column, info),
      numeric: column.aggregate === "min" || column.aggregate === "max" || !column.aggregate ? info.kind === "number" : true,
      time: isTime(info.kind) && (!column.aggregate || column.aggregate === "min" || column.aggregate === "max"),
    });
  });

  if (catalog.bounded) refuseGrowingJoins(spec, find);
  const lines = [`SELECT ${select.join(",\n       ")}`, ...fromSql(spec, catalog, quote, sqlRef)];
  const conditions = spec.filters.map((filter) => filterSql(filter, find(filter), sqlRef(filter), bind, engine));
  if (conditions.length > 0) lines.push(` WHERE ${conditions.join("\n   AND ")}`);
  if (groups.length > 0) lines.push(` GROUP BY ${groups.join(", ")}`);
  const order = spec.sort.map(({ column, direction }) => {
    const position = spec.columns.findIndex((item) => item.id === column);
    if (position < 0) throw new SpecError("The sort column is not in the result.");
    return `c${position + 1} ${direction === "desc" ? "DESC" : "ASC"}`;
  });
  if (new Set(spec.sort.map((item) => item.column)).size !== order.length) throw new SpecError("The same column is sorted twice.");
  if (order.length > 0) lines.push(` ORDER BY ${order.join(", ")}`);
  lines.push(` LIMIT ${spec.limit}`);

  return { sql: lines.join("\n"), values, output, warnings: fanOutWarnings(spec, find) };
}

function createFinder(spec: QuerySpec, catalog: Catalog) {
  return (ref: ColumnRef): CatalogColumn => {
    const node = spec.tables.find((table) => table.id === ref.table);
    const column = catalog.tables.find((table) => table.name === node?.name)?.columns.find((item) => item.name === ref.column);
    if (!column) throw new SpecError(`Unknown column: ${ref.column}`);
    return column;
  };
}

export const outputLabel = (column: SpecColumn, info: CatalogColumn) =>
  column.aggregate ? `${AGGREGATE_LABEL[column.aggregate]} of ${info.label}`
    : column.bucket ? `${info.label} (${BUCKET_LABEL[column.bucket].toLowerCase()})` : info.label;

function columnSql(column: SpecColumn, info: CatalogColumn, ref: string, engine: Catalog["engine"]): string {
  if (column.aggregate) {
    if (!aggregatesFor(info.kind).includes(column.aggregate)) throw new SpecError(`${info.label} cannot be summarized that way.`);
    if (column.aggregate === "count_distinct") return `COUNT(DISTINCT ${ref})`;
    if (column.aggregate === "avg") return `ROUND(AVG(${ref}), 2)`;
    return `${column.aggregate.toUpperCase()}(${ref})`;
  }
  if (column.bucket) {
    if (!isTime(info.kind)) throw new SpecError(`${info.label} is not a date, so it cannot be grouped by period.`);
    const format = { day: ["YYYY-MM-DD", "%Y-%m-%d"], month: ["YYYY-MM", "%Y-%m"], year: ["YYYY", "%Y"] }[column.bucket];
    return engine === "PostgreSQL" ? `TO_CHAR(${ref}, '${format[0]}')` : `STRFTIME('${format[1]}', ${ref})`;
  }
  return ref;
}

/** 첫 테이블에서 시작해 조인으로 이어진 테이블을 하나씩 붙인다. */
function fromSql(spec: QuerySpec, catalog: Catalog, quote: (name: string) => string, sqlRef: (ref: ColumnRef) => string) {
  const nameOf = (tableId: string) => {
    const name = spec.tables.find((table) => table.id === tableId)!.name;
    if (!catalog.tables.some((table) => table.name === name)) throw new SpecError(`Unknown table: ${name}`);
    return quote(name);
  };
  const [first, ...rest] = spec.tables.map((table) => table.id);
  const joined = new Set([first]);
  const waiting = new Set(rest);
  const lines = [`  FROM ${nameOf(first)} AS ${first}`];

  for (const join of spec.joins)
    if (join.from.table === join.to.table) throw new SpecError("A node cannot be linked to itself.");

  while (waiting.size > 0) {
    const next = [...waiting].find((table) => spec.joins.some((join) => links(join, table, joined)));
    if (!next) {
      const labels = [...waiting].map((tableId) => {
        const name = spec.tables.find((table) => table.id === tableId)!.name;
        return catalog.tables.find((table) => table.name === name)?.label ?? name;
      });
      throw new SpecError(`Not linked yet: ${labels.join(", ")}. Draw a line between two columns.`);
    }
    const joins = spec.joins.filter((join) => links(join, next, joined));
    // "left"는 화면에서 선이 시작된 쪽을 모두 남긴다는 뜻이다. 새로 붙는 쪽이 시작점이면 RIGHT JOIN이 된다.
    const keyword = joins[0].type === "inner" ? "JOIN" : joins[0].from.table === next ? "RIGHT JOIN" : "LEFT JOIN";
    const on = joins.map((join) => `${sqlRef(join.from)} = ${sqlRef(join.to)}`).join(" AND ");
    lines.push(`  ${keyword} ${nameOf(next)} AS ${next} ON ${on}`);
    joined.add(next);
    waiting.delete(next);
  }
  return lines;
}

const links = (join: SpecJoin, table: string, joined: Set<string>) =>
  (join.from.table === table && joined.has(join.to.table)) || (join.to.table === table && joined.has(join.from.table));

function filterSql(filter: SpecFilter, info: CatalogColumn, ref: string, bind: (value: string) => string, engine: Catalog["engine"]) {
  const { op } = filter;
  const escape = engine === "SQLite" ? " ESCAPE '\\'" : ""; // PostgreSQL은 \가 기본값이다.
  if (!operatorsFor(info.kind).includes(op)) throw new SpecError(`${info.label} does not support that condition.`);
  if (op === "is_null") return `${ref} IS NULL`;
  if (op === "not_null") return `${ref} IS NOT NULL`;

  const value = filter.value.trim();
  if (value === "") throw new SpecError(`Enter a value for the ${info.label} filter.`);
  // 값에 %와 _를 직접 쓴다. 앞뒤 공백도 패턴이므로 다듬지 않는다.
  if (op === "like") {
    if (/(^|[^\\])(\\\\)*\\$/.test(filter.value)) throw new SpecError(`The LIKE pattern for ${info.label} cannot end with a single \\.`);
    // 숫자와 날짜는 글자로 바꿔 비교한다. 날짜는 "2026-02%"처럼 쓸 수 있다.
    return `${info.kind === "text" ? ref : `CAST(${ref} AS TEXT)`} LIKE ${bind(filter.value)}${escape}`;
  }
  if (info.kind === "number" && !/^-?\d{1,15}(\.\d{1,6})?$/.test(value)) throw new SpecError(`The ${info.label} filter needs a number.`);
  if (isTime(info.kind)) return dateFilterSql(op, info, ref, value, bind);

  if (op === "contains") {
    const pattern = `%${value.replace(/[\\%_]/g, "\\$&")}%`;
    return engine === "PostgreSQL" ? `${ref} ILIKE ${bind(pattern)}` : `${ref} LIKE ${bind(pattern)}${escape}`;
  }
  return `${ref} ${{ eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[op]} ${bind(value)}`;
}

/** 시각이 있는 열을 날짜로 비교하면 그날 0시만 뜻하게 된다. "이하"는 그날 끝까지, "같음"은 하루 전체가 되도록 바꾼다. */
function dateFilterSql(op: SpecFilter["op"], info: CatalogColumn, ref: string, value: string, bind: (value: string) => string) {
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value))
    throw new SpecError(`Enter the ${info.label} filter like 2026-01-31.`);
  date.setUTCDate(date.getUTCDate() + 1);
  const nextDay = date.toISOString().slice(0, 10);
  switch (op) {
    case "eq": return `(${ref} >= ${bind(value)} AND ${ref} < ${bind(nextDay)})`;
    case "neq": return `(${ref} < ${bind(value)} OR ${ref} >= ${bind(nextDay)})`;
    case "gt": return `${ref} >= ${bind(nextDay)}`;
    case "lte": return `${ref} < ${bind(nextDay)}`;
    case "gte": return `${ref} >= ${bind(value)}`;
    default: return `${ref} < ${bind(value)}`;
  }
}

/**
 * 어느 한 테이블에서 출발해 모든 테이블을 "하나뿐인 값" 쪽으로만 따라갈 수 있으면, 결과는 그 테이블의 행 수를 넘지 않는다.
 * 그렇지 않은 연결은 행이 곱으로 늘어 한 번의 조회가 하루 읽기 한도를 다 쓸 수 있다.
 */
function refuseGrowingJoins(spec: QuerySpec, find: (ref: ColumnRef) => CatalogColumn) {
  const reachesAll = (start: string) => {
    const seen = new Set([start]);
    for (const table of seen)
      for (const join of spec.joins)
        for (const [here, there] of [[join.from, join.to], [join.to, join.from]])
          if (here.table === table && find(there).unique) seen.add(there.table); // 도는 동안 넣은 것도 이어서 돈다.
    return seen.size === spec.tables.length;
  };
  if (!spec.tables.some((table) => reachesAll(table.id)))
    throw new SpecError("This link would multiply rows and use up the free D1 quota. Link ID columns instead.");
}

/**
 * 한 행이 여러 번 더해지는 실수를 찾는다.
 * 주문 하나에 상품이 셋이면 주문 행도 세 번 나오므로, 주문 쪽의 합계와 개수는 실제보다 커진다.
 */
function fanOutWarnings(spec: QuerySpec, find: (ref: ColumnRef) => CatalogColumn) {
  const repeats = (start: string) => {
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length > 0) {
      const table = queue.shift()!;
      for (const join of spec.joins) {
        const [here, there] = join.from.table === table ? [join.from, join.to] : join.to.table === table ? [join.to, join.from] : [];
        if (!here || !there || seen.has(there.table)) continue;
        if (!find(there).unique) return true;
        seen.add(there.table);
        queue.push(there.table);
      }
    }
    return false;
  };
  return spec.columns
    .filter((column) => (column.aggregate === "sum" || column.aggregate === "avg" || column.aggregate === "count") && repeats(column.table))
    .map((column) => {
      const { label } = find(column);
      const advice = column.aggregate === "count" ? " To count items, use COUNT DISTINCT on the ID column." : "";
      return `${AGGREGATE_LABEL[column.aggregate!]} of ${label}: a linked table has several rows per item, so the same value may be counted more than once.${advice}`;
    });
}

