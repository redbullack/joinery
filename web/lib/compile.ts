import { aggregatesFor, isTime, operatorsFor, AGGREGATE_LABEL, BUCKET_LABEL } from "./spec";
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
  const postgres = engine === "PostgreSQL";
  const quote = (name: string) => (engine !== "MySQL" ? `"${name.replaceAll('"', '""')}"` : `\`${name.replaceAll("`", "``")}\``);
  const find = createFinder(spec, catalog);
  const sqlRef = (ref: ColumnRef) => (find(ref), `${ref.table}.${quote(ref.column)}`);

  if (spec.tables.length === 0) throw new SpecError("테이블을 먼저 추가해 주세요.");
  if (spec.columns.length === 0) throw new SpecError("테이블에서 보고 싶은 열을 골라 주세요.");
  for (const [what, ids] of [["테이블", spec.tables], ["열", spec.columns]] as const)
    if (new Set(ids.map((item) => item.id)).size !== ids.length) throw new SpecError(`${what} 구성이 겹칩니다.`);

  const values: string[] = [];
  const bind = (value: string) => (values.push(value), postgres ? `$${values.length}` : "?");

  const output: OutputColumn[] = [];
  const select: string[] = [];
  const groups: string[] = [];
  const hasAggregate = spec.columns.some((column) => column.aggregate);

  spec.columns.forEach((column, index) => {
    const info = find(column);
    const expression = columnSql(column, info, sqlRef(column), engine);
    if (hasAggregate && !column.aggregate) groups.push(expression);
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
  if (spec.sort) {
    const position = spec.columns.findIndex((column) => column.id === spec.sort!.column);
    if (position < 0) throw new SpecError("정렬할 열이 보여줄 열에 없습니다.");
    lines.push(` ORDER BY c${position + 1} ${spec.sort.direction === "desc" ? "DESC" : "ASC"}`);
  }
  lines.push(` LIMIT ${spec.limit}`);

  return { sql: lines.join("\n"), values, output, warnings: fanOutWarnings(spec, find) };
}

function createFinder(spec: QuerySpec, catalog: Catalog) {
  return (ref: ColumnRef): CatalogColumn => {
    const node = spec.tables.find((table) => table.id === ref.table);
    const column = catalog.tables.find((table) => table.name === node?.name)?.columns.find((item) => item.name === ref.column);
    if (!column) throw new SpecError(`찾을 수 없는 열입니다: ${ref.column}`);
    return column;
  };
}

export const outputLabel = (column: SpecColumn, info: CatalogColumn) =>
  column.aggregate ? `${info.label} ${AGGREGATE_LABEL[column.aggregate]}`
    : column.bucket ? `${info.label} ${BUCKET_LABEL[column.bucket]}` : info.label;

function columnSql(column: SpecColumn, info: CatalogColumn, ref: string, engine: Catalog["engine"]): string {
  if (column.aggregate) {
    if (!aggregatesFor(info.kind).includes(column.aggregate)) throw new SpecError(`${info.label}에는 쓸 수 없는 계산입니다.`);
    if (column.aggregate === "count_distinct") return `COUNT(DISTINCT ${ref})`;
    if (column.aggregate === "avg") return `ROUND(AVG(${ref}), 2)`;
    return `${column.aggregate.toUpperCase()}(${ref})`;
  }
  if (column.bucket) {
    if (!isTime(info.kind)) throw new SpecError(`${info.label}은(는) 날짜가 아니라 기간으로 묶을 수 없습니다.`);
    const format = { day: ["YYYY-MM-DD", "%Y-%m-%d"], month: ["YYYY-MM", "%Y-%m"], year: ["YYYY", "%Y"] }[column.bucket];
    if (engine === "PostgreSQL") return `TO_CHAR(${ref}, '${format[0]}')`;
    return engine === "MySQL" ? `DATE_FORMAT(${ref}, '${format[1]}')` : `STRFTIME('${format[1]}', ${ref})`;
  }
  return ref;
}

/** 첫 테이블에서 시작해 조인으로 이어진 테이블을 하나씩 붙인다. */
function fromSql(spec: QuerySpec, catalog: Catalog, quote: (name: string) => string, sqlRef: (ref: ColumnRef) => string) {
  const nameOf = (tableId: string) => {
    const name = spec.tables.find((table) => table.id === tableId)!.name;
    if (!catalog.tables.some((table) => table.name === name)) throw new SpecError(`찾을 수 없는 테이블입니다: ${name}`);
    return quote(name);
  };
  const [first, ...rest] = spec.tables.map((table) => table.id);
  const joined = new Set([first]);
  const waiting = new Set(rest);
  const lines = [`  FROM ${nameOf(first)} AS ${first}`];

  for (const join of spec.joins)
    if (join.from.table === join.to.table) throw new SpecError("같은 노드끼리는 연결할 수 없습니다.");

  while (waiting.size > 0) {
    const next = [...waiting].find((table) => spec.joins.some((join) => links(join, table, joined)));
    if (!next) {
      const labels = [...waiting].map((tableId) => {
        const name = spec.tables.find((table) => table.id === tableId)!.name;
        return catalog.tables.find((table) => table.name === name)?.label ?? name;
      });
      throw new SpecError(`연결되지 않은 테이블이 있습니다: ${labels.join(", ")}. 열과 열을 선으로 이어 주세요.`);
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
  const escape = engine === "SQLite" ? " ESCAPE '\\'" : ""; // 나머지 둘은 \가 기본값이다.
  if (!operatorsFor(info.kind).includes(op)) throw new SpecError(`${info.label}에는 쓸 수 없는 조건입니다.`);
  if (op === "is_null") return `${ref} IS NULL`;
  if (op === "not_null") return `${ref} IS NOT NULL`;

  const value = filter.value.trim();
  if (value === "") throw new SpecError(`${info.label} 조건의 값을 입력해 주세요.`);
  if (info.kind === "number" && !/^-?\d{1,15}(\.\d{1,6})?$/.test(value)) throw new SpecError(`${info.label} 조건에는 숫자를 입력해 주세요.`);
  if (isTime(info.kind)) return dateFilterSql(op, info, ref, value, bind);

  // 값에 %와 _를 직접 쓴다. 앞뒤 공백도 패턴이므로 다듬지 않는다.
  if (op === "like") {
    if (/(^|[^\\])(\\\\)*\\$/.test(filter.value)) throw new SpecError(`${info.label} 조건의 LIKE 값은 \\ 하나로 끝날 수 없습니다.`);
    return `${ref} LIKE ${bind(filter.value)}${escape}`;
  }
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
    throw new SpecError(`${info.label} 조건은 2026-01-31처럼 입력해 주세요.`);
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
    throw new SpecError("이 연결은 행이 곱으로 늘어나 공개 버전에서는 실행하지 않습니다. 번호 열끼리 이어 주세요.");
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
      const advice = column.aggregate === "count" ? " 개수가 궁금하다면 번호 열의 '종류 수'를 쓰세요." : "";
      return `${label} ${AGGREGATE_LABEL[column.aggregate!]}: 연결된 테이블에 행이 여러 개라 같은 값이 여러 번 계산될 수 있습니다.${advice}`;
    });
}

