import { z } from "zod";
import { AGGREGATES, BUCKETS, MAX_ROWS, OPERATORS, isTime, type Catalog, type CatalogColumn, type CatalogTable, type QuerySpec, type SpecJoin } from "./spec";
import { SpecError } from "./compile";

/** 챗봇이 만드는 초안. 노드 번호와 조인은 없다. 조인은 외래 키를 따라 코드가 정한다. */
export const draftSchema = z.object({
  columns: z.array(z.object({
    table: z.string(), column: z.string(),
    aggregate: z.enum(AGGREGATES).nullish(), bucket: z.enum(BUCKETS).nullish(),
  })).min(1).max(12),
  filters: z.array(z.object({ table: z.string(), column: z.string(), op: z.enum(OPERATORS), value: z.coerce.string().max(200).nullish() })).max(8).default([]),
  sort: z.object({ index: z.number().int().min(0), direction: z.enum(["asc", "desc"]) }).nullish(),
  limit: z.number().int().min(1).max(MAX_ROWS).nullish(),
});
export type Draft = z.infer<typeof draftSchema>;

const COLUMN_GAP = 360;
const ROW_GAP = 330;

/** 왼쪽에서 오른쪽으로 놓다가 끝에 닿으면 아랫줄 가운데에서 되돌아온다. 이어진 테이블이 늘 옆 칸에 있어 선이 다른 노드 뒤로 숨지 않는다. */
const COLUMN_ORDER = [0, 1, 2, 1, 0];
const placeAt = (index: number) => {
  const lap = Math.floor(index / COLUMN_ORDER.length);
  const step = index % COLUMN_ORDER.length;
  return { x: COLUMN_ORDER[step] * COLUMN_GAP, y: (lap * 2 + (step > 2 ? 1 : 0)) * ROW_GAP };
};

/** 초안을 캔버스에 놓을 수 있는 완전한 구성으로 바꾼다. 떨어진 테이블 사이에는 필요한 중간 테이블을 넣는다. */
export function assemble(draft: Draft, catalog: Catalog): QuerySpec {
  const names: string[] = [];
  const joins: SpecJoin[] = [];
  const idOf = (name: string) => `t${names.indexOf(name) + 1}`;

  for (const name of [...draft.columns, ...draft.filters].map((item) => item.table)) {
    if (names.includes(name)) continue;
    if (!catalog.tables.some((table) => table.name === name)) throw new SpecError(`${name} 테이블이 없습니다.`);
    if (names.length === 0) { names.push(name); continue; }
    for (const step of findPath(names, name, catalog)) {
      names.push(step.added);
      joins.push({ id: `j${joins.length + 1}`, type: "inner", from: { table: idOf(step.from.table), column: step.from.column }, to: { table: idOf(step.to.table), column: step.to.column } });
    }
  }

  const columns = draft.columns.map((item, index) => ({
    id: `c${index + 1}`, table: idOf(item.table), column: item.column,
    ...(item.aggregate && { aggregate: item.aggregate }), ...(item.bucket && !item.aggregate && { bucket: item.bucket }),
  }));
  return {
    source: catalog.source,
    tables: names.map((name, index) => ({ id: idOf(name), name, ...placeAt(index) })),
    joins,
    columns,
    filters: draft.filters.map((item, index) => ({ id: `f${index + 1}`, table: idOf(item.table), column: item.column, op: item.op, value: item.value ?? "" })),
    sort: draft.sort && columns[draft.sort.index] ? { column: columns[draft.sort.index].id, direction: draft.sort.direction } : null,
    limit: draft.limit ?? 100,
  };
}

type Edge = { from: { table: string; column: string }; to: { table: string; column: string } };

export const foreignEdges = (catalog: Catalog): Edge[] =>
  catalog.tables.flatMap((table) => table.columns.filter((column) => column.references)
    .map((column) => ({ from: { table: table.name, column: column.name }, to: column.references! })));

/** 이미 놓인 테이블 가운데 하나에서 목표까지 가장 짧은 외래 키 경로를 찾는다. */
function findPath(placed: string[], target: string, catalog: Catalog): (Edge & { added: string })[] {
  const edges = foreignEdges(catalog);
  const queue: { table: string; path: (Edge & { added: string })[] }[] = placed.map((table) => ({ table, path: [] }));
  const seen = new Set(placed);
  while (queue.length > 0) {
    const { table, path } = queue.shift()!;
    if (table === target) return path;
    for (const edge of edges) {
      const added = edge.from.table === table ? edge.to.table : edge.to.table === table ? edge.from.table : null;
      if (!added || seen.has(added)) continue;
      seen.add(added);
      queue.push({ table: added, path: [...path, { ...edge, added }] });
    }
  }
  throw new SpecError(`${target} 테이블을 연결할 방법을 찾지 못했습니다.`);
}

// 규칙 기반 해석 ------------------------------------------------------------

type Found = { catalog: Catalog; table: CatalogTable; column: CatalogColumn };

const SYNONYMS: [RegExp, string][] = [
  [/매출|판매액|판매 금액/g, "금액"],
  [/카테고리|상품군/g, "분류"],
  [/채널/g, "주문 경로"],
  [/처리시간/g, "처리 시간"],
  [/제품/g, "상품"],
  [/매달|달마다|월 단위/g, "월별"],
  [/매일|날마다/g, "일별"],
  [/매년|해마다|년도별|연별/g, "연도별"],
];

/**
 * AI 없이 문장을 해석한다. "월별 매출", "분류별 주문 수 상위 5개"처럼
 * 'OO별'과 계산할 값이 드러난 문장만 다룬다. 이해하지 못하면 null을 돌려준다.
 */
export function draftByRules(message: string, catalogs: Catalog[], preferred: string): { draft: Draft; catalog: Catalog } | null {
  const text = SYNONYMS.reduce((value, [pattern, word]) => value.replace(pattern, word), message.replace(/\s+/g, " ").trim());
  const ordered = [...catalogs].sort((a, b) => Number(b.source === preferred) - Number(a.source === preferred));
  const attempts = ordered.map((catalog) => interpret(text, catalog)).filter((item) => item !== null);
  return attempts.sort((a, b) => b.score - a.score)[0] ?? null; // 점수가 같으면 지금 쓰는 DB가 앞선다.
}

function interpret(text: string, catalog: Catalog): { draft: Draft; catalog: Catalog; score: number } | null {
  const all: Found[] = catalog.tables.flatMap((table) => table.columns.map((column) => ({ catalog, table, column })));
  const columns: Draft["columns"] = [];
  const filters: Draft["filters"] = [];
  let score = 0;

  // 1) 기준: "지역별", "상담원별"
  for (const [, word] of text.matchAll(/([가-힣]+(?: [가-힣]+)?)별/g)) {
    if (/(^| )(월|일|연도)$/.test(word)) continue;
    const found = [word, word.split(" ").at(-1)!].map((name) => findDimension(name, all)).find(Boolean);
    if (!found) continue;
    columns.push({ table: found.table.name, column: found.column.name });
    score += 2;
  }

  // 2) 값: "금액 합계", "평균 만족도", "주문 수"
  const average = /평균/.test(text);
  for (const { table, column } of all) {
    if (column.kind !== "number" || column.unique || column.references) continue;
    const label = column.label.replace(/\(.*\)/, "");
    if (!text.includes(label)) continue;
    const isRate = /만족도|시간|가격/.test(label); // 더하면 뜻이 없는 값은 평균으로 본다.
    columns.push({ table: table.name, column: column.name, aggregate: average || isRate ? "avg" : "sum" });
    score += 2;
  }
  const counted = [...catalog.tables].sort((a, b) => b.label.length - a.label.length)
    .find((table) => new RegExp(`${table.label} ?(수(?!량)|건수|개수|몇)`).test(text));
  const key = counted?.columns.find((column) => column.unique);
  if (counted && key) {
    columns.push({ table: counted.name, column: key.name, aggregate: "count_distinct" });
    score += 2;
  }
  const measures = columns.filter((column) => column.aggregate);
  if (measures.length === 0) return null;

  // 3) 기간: 값이 있는 테이블에서 가까운 날짜 열을 쓴다.
  const time = findTimeColumn(measures[0].table, catalog);
  const bucket = /월별/.test(text) ? "month" : /일별/.test(text) ? "day" : /연도별/.test(text) ? "year" : null;
  if (time && bucket) {
    columns.unshift({ table: time.table, column: time.column, bucket });
    score += 1;
  }
  const period = text.match(/(20\d{2})년(?: ?(\d{1,2})월)?/);
  if (time && period) {
    const [year, month] = [Number(period[1]), period[2] ? Number(period[2]) : null];
    if (month === null || (month >= 1 && month <= 12)) {
      const last = new Date(Date.UTC(year, month ?? 12, 0)).toISOString().slice(0, 10);
      filters.push({ ...time, op: "gte", value: `${year}-${String(month ?? 1).padStart(2, "0")}-01` }, { ...time, op: "lte", value: last });
    }
  }

  // 4) 조건: 값 목록에 있는 말이 그대로 나오면 그 값만 고른다. 예: "서울", "취소"
  for (const { table, column } of all) {
    const value = [...(column.values ?? [])].sort((a, b) => b.length - a.length).find((item) => item.length >= 2 && new RegExp(`(^|[ ,])${item}($|[ ,의만]|인 )`).test(text));
    if (!value) continue;
    filters.push({ table: table.name, column: column.name, op: "eq", value });
    score += 1;
  }

  const top = text.match(/상위 ?(\d+)|(\d+) ?(?:개|명|건)/);
  const ranked = top !== null || /많은|높은|순위/.test(text);
  const ascending = /적은|낮은|하위/.test(text);
  return {
    catalog, score,
    draft: {
      columns, filters,
      sort: ranked || ascending ? { index: columns.findIndex((column) => column.aggregate), direction: ascending ? "asc" : "desc" } : bucket ? { index: 0, direction: "asc" } : null,
      limit: top ? Math.min(Math.max(Number(top[1] ?? top[2]), 1), MAX_ROWS) : null,
    },
  };
}

function findDimension(word: string, all: Found[]) {
  const text = all.filter(({ column }) => column.kind === "text");
  return text.find(({ column }) => column.label === word) ?? text.find(({ column }) => column.label === `${word} 이름`)
    ?? text.find(({ column }) => column.label.endsWith(` ${word}`));
}

function findTimeColumn(from: string, catalog: Catalog) {
  const edges = foreignEdges(catalog);
  const queue = [from];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const name = queue.shift()!;
    const column = catalog.tables.find((table) => table.name === name)?.columns.find((item) => isTime(item.kind));
    if (column) return { table: name, column: column.name };
    for (const edge of edges) if (edge.from.table === name && !seen.has(edge.to.table)) { seen.add(edge.to.table); queue.push(edge.to.table); }
  }
  return null;
}
