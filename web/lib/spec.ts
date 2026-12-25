import { z } from "zod";

z.config({ jitless: true }); // zod는 빠르게 하려고 문자열을 코드로 실행해 본다. 보안 헤더(CSP)가 막는 일이므로 쓰지 않는다.

/** 화면의 노드 구성과 저장 형식이 함께 쓰는 쿼리 정의. SQL 문자열은 저장하지 않고 항상 여기서 만든다. */

export const SOURCE_IDS = ["d1", "neon"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

const id = z.string().regex(/^[a-z0-9]{1,12}$/);
const name = z.string().min(1).max(64);

const columnRef = z.object({ table: id, column: name });

export const AGGREGATES = ["count", "count_distinct", "sum", "avg", "min", "max"] as const;
export type Aggregate = (typeof AGGREGATES)[number];
export const BUCKETS = ["day", "month", "year"] as const;
export type Bucket = (typeof BUCKETS)[number];
export const OPERATORS = ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "like", "is_null", "not_null"] as const;
export type Operator = (typeof OPERATORS)[number];

export const MERGES = ["sum", "avg", "min", "max", "count"] as const;
export type Merge = (typeof MERGES)[number];

export const MAX_ROWS = 1000;

/** 차트를 어떻게 그릴지. 고르지 않은 것은 결과를 보고 정한다. color의 "none"은 색으로 나누지 않는다는 뜻이다. */
const chartSchema = z.object({ x: id, y: id, color: id, mark: z.enum(["line", "bar"]), merge: z.enum(MERGES) }).partial();
export type ChartSettings = z.infer<typeof chartSchema>;

/** 예전에는 정렬이 하나뿐이라 객체나 null로 저장했다. 그때 저장한 쿼리도 열리게 목록으로 바꾼다. */
export const toList = (value: unknown) => (value == null ? [] : Array.isArray(value) ? value : [value]);

export const querySpecSchema = z.object({
  source: z.enum(SOURCE_IDS),
  tables: z.array(z.object({ id, name, x: z.number(), y: z.number() })).max(8),
  joins: z.array(z.object({ id, from: columnRef, to: columnRef, type: z.enum(["inner", "left"]) })).max(12),
  columns: z.array(columnRef.extend({ id, aggregate: z.enum(AGGREGATES).optional(), bucket: z.enum(BUCKETS).optional() })).max(20),
  filters: z.array(columnRef.extend({ id, op: z.enum(OPERATORS), value: z.string().max(200) })).max(12),
  sort: z.preprocess(toList, z.array(z.object({ column: id, direction: z.enum(["asc", "desc"]) })).max(20)),
  grouped: z.boolean().optional(),
  limit: z.number().int().min(1).max(MAX_ROWS),
  chart: chartSchema.optional(),
});

export type QuerySpec = z.infer<typeof querySpecSchema>;
export type SpecTable = QuerySpec["tables"][number];
export type SpecJoin = QuerySpec["joins"][number];
export type SpecColumn = QuerySpec["columns"][number];
export type SpecFilter = QuerySpec["filters"][number];
export type SpecSort = QuerySpec["sort"][number];
export type ColumnRef = z.infer<typeof columnRef>;

export const emptySpec = (source: SourceId): QuerySpec =>
  ({ source, tables: [], joins: [], columns: [], filters: [], sort: [], limit: 100 });

export type ColumnKind = "number" | "text" | "date" | "datetime";
export type CatalogColumn = {
  name: string; label: string; kind: ColumnKind;
  unique: boolean; references: { table: string; column: string } | null;
  /** 값의 종류가 적은 글자 열이면 그 목록. 조건을 고를 때 쓴다. */
  values?: string[];
};
export type CatalogIndex = { name: string; columns: string[] };
export type CatalogTable = { name: string; label: string; rows: number; columns: CatalogColumn[]; indexes: CatalogIndex[] };
export type Catalog = { source: SourceId; title: string; engine: "PostgreSQL" | "SQLite"; tables: CatalogTable[];
  /** 읽은 행 수에 하루 한도가 있는 DB. 행이 곱절로 불어나는 연결을 막는다. */
  bounded?: boolean;
};

export const AGGREGATE_LABEL: Record<Aggregate, string> = {
  count: "Count", count_distinct: "Unique count", sum: "Sum", avg: "Average", min: "Minimum", max: "Maximum",
};
export const BUCKET_LABEL: Record<Bucket, string> = { day: "Day", month: "Month", year: "Year" };
export const OPERATOR_LABEL: Record<Operator, string> = {
  eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=",
  like: "LIKE", contains: "LIKE %…%", is_null: "IS NULL", not_null: "IS NOT NULL",
};

/** 화면에서 고르는 이름. SQL과 같게 적는다. */
export const AGGREGATE_SQL: Record<Aggregate, string> = {
  count: "COUNT", count_distinct: "COUNT DISTINCT", sum: "SUM", avg: "AVG", min: "MIN", max: "MAX",
};

/** 집계를 하나라도 쓰면 나머지 열로 묶어야 한다. 켜지 않았더라도 묶는 쿼리로 본다. */
export const isGrouped = (spec: QuerySpec) => Boolean(spec.grouped) || spec.columns.some((column) => column.aggregate);

export const isTime = (kind: ColumnKind) => kind === "date" || kind === "datetime";

/** 열 종류에 맞는 요약과 조건만 고를 수 있게 한다. */
export const aggregatesFor = (kind: ColumnKind): Aggregate[] =>
  kind === "number" ? [...AGGREGATES] : isTime(kind) ? ["count", "count_distinct", "min", "max"] : ["count", "count_distinct"];
export const operatorsFor = (kind: ColumnKind): Operator[] =>
  kind === "text" ? ["eq", "neq", "like", "contains", "is_null", "not_null"] : ["eq", "neq", "gt", "gte", "lt", "lte", "like", "is_null", "not_null"];

export const needsValue = (op: Operator) => op !== "is_null" && op !== "not_null";

/** 쿼리 안의 별칭으로 그 테이블의 크기를 찾는다. */
export const rowsIn = (spec: QuerySpec, catalog: Catalog) => (alias: string) =>
  catalog.tables.find((table) => table.name === spec.tables.find((item) => item.id === alias)?.name)?.rows ?? 0;
