import { z } from "zod";
import { AGGREGATES, BUCKETS, MAX_ROWS, OPERATORS, isTime, toList, type Catalog, type CatalogColumn, type CatalogTable, type QuerySpec, type SpecJoin } from "./spec";
import { SpecError } from "./compile";

/** 챗봇이 만드는 초안. 노드 번호와 조인은 없다. 조인은 외래 키를 따라 코드가 정한다. */
export const draftSchema = z.object({
  columns: z.array(z.object({
    table: z.string(), column: z.string(),
    aggregate: z.enum(AGGREGATES).nullish(), bucket: z.enum(BUCKETS).nullish(),
  })).min(1).max(12),
  filters: z.array(z.object({ table: z.string(), column: z.string(), op: z.enum(OPERATORS), value: z.coerce.string().max(200).nullish() })).max(8).default([]),
  sort: z.preprocess(toList, z.array(z.object({ index: z.number().int().min(0), direction: z.enum(["asc", "desc"]) })).max(12)),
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
    if (!catalog.tables.some((table) => table.name === name)) throw new SpecError(`There is no table named ${name}.`);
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
    sort: draft.sort.filter(({ index }, position) => columns[index] && draft.sort.findIndex((item) => item.index === index) === position)
      .map(({ index, direction }) => ({ column: columns[index].id, direction })),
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
  throw new SpecError(`There is no way to link ${target} to the other tables.`);
}

// 규칙 기반 해석 ------------------------------------------------------------

/** 한국어로 적어도 같은 규칙을 쓰도록 먼저 영어 표현으로 바꾼다. 긴 말이 앞에 있어야 한다. */
const KOREAN: [string, string][] = [
  ["배송팀", "Delivery team"], ["결제팀", "Payment team"], ["상품팀", "Product team"],
  ["상품 분류|상품군|카테고리|분류", "category"], ["주문 상품", "order item"], ["주문 경로|채널", "channel"], ["주문 상태|상태", "status"],
  ["문의 유형|유형", "topic"], ["답변 글자 ?수|답변 길이", "reply length"], ["처리 ?시간", "handling time"],
  ["매출|판매액|판매 금액|금액", "sales"], ["수량|판매량", "quantity"], ["가격", "price"], ["만족도", "satisfaction"],
  ["배송 완료", "Delivered"], ["준비 중", "Preparing"], ["취소", "Cancelled"], ["반품", "Returned"],
  ["모바일", "Mobile"], ["웹", "Web"], ["전화", "Phone"],
  ["서울", "Seoul"], ["경기", "Gyeonggi"], ["부산", "Busan"], ["대구", "Daegu"], ["충남", "Chungnam"], ["광주", "Gwangju"],
  ["문구", "Stationery"], ["생활가전", "Home appliances"], ["운동용품", "Sports"], ["식품", "Food"], ["의류", "Clothing"], ["도서", "Books"], ["반려동물", "Pets"], ["주방용품", "Kitchenware"],
  ["주문", "order"], ["고객", "customer"], ["상품|제품", "product"], ["지역", "region"], ["상담원", "agent"], ["팀", "team"], ["중요도", "priority"], ["문의", "ticket"], ["답변", "reply"],
  ["배송", "Delivery"], ["결제", "Payment"], ["교환", "Exchange"], ["계정", "Account"], ["긴급", "Urgent"], ["높음", "High"], ["보통", "Normal"], ["낮음", "Low"],
];

function fromKorean(message: string) {
  if (!/[가-힣]/.test(message)) return message;
  let text = message
    .replace(/(20\d{2})년 ?(\d{1,2})월/g, (_, year, month) => ` ${year}-${month.padStart(2, "0")} `).replace(/(20\d{2})년/g, " $1 ")
    .replace(/하위 ?(\d+) ?(?:개|명|건|위)?/g, " bottom $1 ").replace(/(?:상위 ?)?(\d+) ?(?:개|명|건|위)|상위 ?(\d+)/g, (_, a, b) => ` top ${a ?? b} `)
    .replace(/월별|매달|달마다|월 단위/g, " monthly ").replace(/일별|매일|날마다/g, " daily ").replace(/연도별|년도별|연별|매년|해마다/g, " yearly ");
  for (const [word, english] of KOREAN)
    text = text.replace(new RegExp(`(?:${word})별`, "g"), ` by ${english} `).replace(new RegExp(`(?:${word}) ?(?:수(?!량)|건수|개수)`, "g"), ` number of ${english} `);
  for (const [word, english] of KOREAN) text = text.replace(new RegExp(word, "g"), ` ${english} `);
  return text.replace(/평균/g, " average ").replace(/많은|높은|순위|상위/g, " highest ").replace(/적은|낮은|하위/g, " lowest ").replace(/[가-힣]+/g, " ");
}

const SYNONYMS: [RegExp, string][] = [
  [/\b(sales|revenue)\b/g, "amount"], [/\b(ratings?|scores?|csat)\b/g, "satisfaction"], [/\b(resolution|response) time\b/g, "handling time"],
  [/\b(by|per|each|every) month\b/g, "monthly"], [/\b(by|per|each|every) day\b/g, "daily"], [/\b(by|per|each|every) year\b|\bannual(ly)?\b/g, "yearly"],
  [/\border lines?\b/g, "order items"], [/\bcanceled\b/g, "cancelled"],
];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** 단수와 복수를 함께 찾는 정규식 조각. "category"는 categories도, "status"는 statuses도 맞는다. */
const plural = (word: string) => (word.endsWith("y") ? `${word.slice(0, -1)}(?:y|ies)` : `${word}(?:s|es)?`);
const singular = (label: string) => label.toLowerCase().replace(/ies$/, "y").replace(/s$/, "");
const has = (text: string, pattern: string) => new RegExp(`\\b(?:${pattern})\\b`).test(text);

/**
 * AI 없이 문장을 해석한다. "monthly sales", "top 5 regions by number of orders"처럼
 * 기준과 계산할 값이 드러난 문장만 다룬다. 이해하지 못하면 null을 돌려준다.
 */
export function draftByRules(message: string, catalog: Catalog): Draft | null {
  const lower = fromKorean(message).toLowerCase().replace(/\s+/g, " ").trim();
  const text = SYNONYMS.reduce((value, [pattern, word]) => value.replace(pattern, word), lower);
  const found = linkedGroups(catalog).map((tables) => interpret(text, tables, catalog)).filter((item) => item !== null);
  return found.sort((a, b) => b.score - a.score)[0]?.draft ?? null;
}

/** 외래 키로 이어진 테이블끼리 묶는다. 서로 떨어진 묶음은 한 쿼리에 함께 쓸 수 없다. */
function linkedGroups(catalog: Catalog): CatalogTable[][] {
  const groups: Set<string>[] = [];
  for (const { name } of catalog.tables) {
    if (groups.some((group) => group.has(name))) continue;
    const group = new Set([name]);
    for (const table of group)
      for (const { from, to } of foreignEdges(catalog)) {
        if (from.table === table) group.add(to.table);
        if (to.table === table) group.add(from.table);
      }
    groups.push(group);
  }
  return groups.map((group) => catalog.tables.filter((table) => group.has(table.name)));
}

function interpret(text: string, tables: CatalogTable[], catalog: Catalog): { draft: Draft; score: number } | null {
  const all: { table: CatalogTable; column: CatalogColumn }[] = tables.flatMap((table) => table.columns.map((column) => ({ table, column })));
  const columns: Draft["columns"] = [];
  const filters: Draft["filters"] = [];

  // 1) 기준: "by region and channel", "top 5 customers", "which team"
  const listed = [...text.matchAll(/\b(?:by|per|each|every|top \d+|bottom \d+|which|what|highest|lowest|best|worst) ([a-z ,&]+)/g)].flatMap(([, list]) => list.split(/,|&|\band\b|\b(?:by|per|each)\b/));
  for (const part of listed)
    for (const { table, column } of all)
      if (column.kind === "text" && new RegExp(`^ ?(?:the )?${plural(column.label.toLowerCase())}\\b`).test(part) && !columns.some((item) => item.table === table.name && item.column === column.name))
        columns.push({ table: table.name, column: column.name });

  // 2) 값: "amount", "average satisfaction", "number of orders"
  const average = has(text, "average|avg|mean");
  for (const { table, column } of all) {
    if (column.kind !== "number" || column.unique || column.references) continue;
    const label = column.label.toLowerCase().replace(/ \(.*\)/, "");
    const isRate = /satisfaction|time|price|length/.test(label); // 더하면 뜻이 없는 값은 평균으로 본다.
    if (has(text, plural(label))) columns.push({ table: table.name, column: column.name, aggregate: average || isRate ? "avg" : "sum" });
  }
  const byLength = [...tables].sort((a, b) => b.label.length - a.label.length);
  const noun = (table: CatalogTable) => plural(singular(table.label));
  const counted = byLength.find((table) => has(text, `(?:number of|count of|how many) (?:the )?${noun(table)}|${noun(table)} counts?`))
    // "orders by region"처럼 셀 것만 말한 경우. 기준으로 쓴 테이블은 뺀다.
    ?? (columns.some((column) => column.aggregate) ? undefined : byLength.find((table) => has(text, noun(table)) && !columns.some((column) => column.table === table.name && column.column === "name")));
  const key = counted?.columns.find((column) => column.unique);
  if (counted && key) columns.push({ table: counted.name, column: key.name, aggregate: "count_distinct" });
  const measure = columns.find((column) => column.aggregate);
  if (!measure) return null;
  let score = columns.length * 2;

  // 3) 기간: 값이 있는 테이블에서 가까운 날짜 열을 쓴다.
  const time = findTimeColumn(measure.table, catalog);
  const bucket = has(text, "monthly") ? "month" : has(text, "daily") ? "day" : has(text, "yearly") ? "year" : null;
  if (time && bucket) {
    columns.unshift({ ...time, bucket });
    score += 1;
  }
  const period = findPeriod(text);
  if (time && period) filters.push({ ...time, op: "gte", value: period.from }, { ...time, op: "lte", value: period.to });

  // 4) 조건: 값 목록에 있는 말이 그대로 나오면 그 값만 고른다. 긴 값부터 찾고, 찾은 말은 다시 쓰지 않는다.
  let rest = text;
  const values = all.flatMap(({ table, column }) => (column.values ?? []).map((value) => ({ table: table.name, column: column.name, value })));
  for (const { table, column, value } of values.sort((a, b) => b.value.length - a.value.length)) {
    const pattern = new RegExp(`(?<!\\b(?:by|per|each) )\\b${value.toLowerCase()}\\b`);
    if (!pattern.test(rest) || filters.some((filter) => filter.table === table && filter.column === column)) continue;
    rest = rest.replace(pattern, " ");
    filters.push({ table, column, op: "eq", value });
    score += 1;
  }

  const top = text.match(/\b(?:top|bottom|first) (\d+)\b/);
  const ascending = has(text, "bottom|least|lowest|fewest|smallest|worst");
  const ranked = ascending || top !== null || has(text, "top|most|highest|largest|biggest|best|busiest|ranking");
  return {
    score,
    draft: {
      columns, filters,
      sort: ranked ? [{ index: columns.findIndex((column) => column.aggregate), direction: ascending ? "asc" : "desc" }] : bucket ? [{ index: 0, direction: "asc" }] : [],
      limit: top ? Math.min(Math.max(Number(top[1]), 1), MAX_ROWS) : null,
    },
  };
}

/** "2026", "2026-02", "February 2026" */
function findPeriod(text: string): { from: string; to: string } | null {
  const named = text.match(new RegExp(`\\b(${MONTHS.join("|")})[a-z]* (20\\d{2})\\b`));
  const [, year, digits] = named ? [null, named[2], String(MONTHS.indexOf(named[1]) + 1)] : text.match(/\b(20\d{2})(?:-(\d{1,2}))?\b/) ?? [];
  const month = digits ? Number(digits) : null;
  if (!year || (month !== null && (month < 1 || month > 12))) return null;
  return { from: `${year}-${String(month ?? 1).padStart(2, "0")}-01`, to: new Date(Date.UTC(Number(year), month ?? 12, 0)).toISOString().slice(0, 10) };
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
