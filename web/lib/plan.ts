/** PostgreSQL, MySQL, SQLite의 실행계획을 화면과 분석에서 함께 쓰는 한 가지 형태로 바꾼다. */

export type PlanKind = "full_scan" | "index_scan" | "join" | "sort" | "aggregate" | "other";

export type PlanNode = {
  kind: PlanKind;
  title: string;
  table: string | null; // 쿼리 안에서 쓰는 별칭
  index: string | null;
  rows: number; // 반복을 모두 더한 실제 행 수
  estimatedRows: number;
  removedRows: number; // 읽었지만 조건에 맞지 않아 버린 행 수
  loops: number;
  selfMs: number; // 자식 단계를 뺀 시간
  spilled: boolean; // 메모리가 모자라 디스크를 쓴 경우
  children: PlanNode[];
};

/** untimed는 단계별 시간과 행 수를 모르고 순서만 아는 계획(SQLite)이다. */
export type Plan = { totalMs: number; root: PlanNode; untimed?: boolean };

export const walk = (node: PlanNode): PlanNode[] => [node, ...node.children.flatMap(walk)];

type PgNode = {
  "Node Type": string; Alias?: string; "Index Name"?: string; "Actual Rows": number; "Plan Rows": number; "Actual Loops": number;
  "Actual Total Time": number; "Rows Removed by Filter"?: number; "Rows Removed by Join Filter"?: number;
  "Sort Space Type"?: string; "Hash Batches"?: number; "Workers Launched"?: number; Plans?: PgNode[];
};

const PG_TITLE: Record<string, [PlanKind, string]> = {
  "Seq Scan": ["full_scan", "테이블 전체 읽기"],
  "Index Scan": ["index_scan", "인덱스로 찾기"],
  "Index Only Scan": ["index_scan", "인덱스만 읽기"],
  "Bitmap Heap Scan": ["index_scan", "인덱스로 모아 읽기"],
  "Bitmap Index Scan": ["index_scan", "인덱스 검색"],
  "Nested Loop": ["join", "하나씩 찾아 연결"],
  "Hash Join": ["join", "묶음으로 연결"],
  "Merge Join": ["join", "정렬해서 연결"],
  Sort: ["sort", "정렬"],
  "Incremental Sort": ["sort", "부분 정렬"],
  Aggregate: ["aggregate", "묶어서 계산"],
  Hash: ["other", "연결할 목록 준비"],
  Limit: ["other", "앞에서부터 자르기"],
  Gather: ["other", "나눠 한 일 모으기"],
  "Gather Merge": ["other", "나눠 한 일 순서대로 모으기"],
  Memoize: ["other", "찾은 값 기억"],
};

export function fromPostgres(json: { Plan: PgNode; "Execution Time": number }): Plan {
  // 병렬 작업자가 있으면 loops가 작업자 수만큼 늘어난다. 시간은 나눠 일한 것이므로 작업자 수로 나눈다.
  const convert = (node: PgNode, workers: number): { node: PlanNode; totalMs: number } => {
    const below = workers * ((node["Workers Launched"] ?? 0) + 1);
    const children = (node.Plans ?? []).map((child) => convert(child, below));
    const loops = node["Actual Loops"];
    const totalMs = (node["Actual Total Time"] * loops) / workers;
    const [kind, title] = PG_TITLE[node["Node Type"]] ?? ["other", node["Node Type"]];
    return {
      totalMs,
      node: {
        kind, title, loops,
        table: node.Alias ?? null,
        index: node["Index Name"] ?? null,
        rows: Math.round(node["Actual Rows"] * loops),
        estimatedRows: node["Plan Rows"] * loops,
        removedRows: Math.round(((node["Rows Removed by Filter"] ?? 0) + (node["Rows Removed by Join Filter"] ?? 0)) * loops),
        selfMs: Math.max(totalMs - children.reduce((sum, child) => sum + child.totalMs, 0), 0),
        spilled: node["Sort Space Type"] === "Disk" || (node["Hash Batches"] ?? 1) > 1,
        children: children.map((child) => child.node),
      },
    };
  };
  return { totalMs: json["Execution Time"], root: convert(json.Plan, 1).node };
}

type MyNode = {
  operation: string; access_type?: string; alias?: string; table_name?: string; index_name?: string;
  actual_rows?: number; estimated_rows?: number; actual_loops?: number; actual_last_row_ms?: number; inputs?: MyNode[];
};

const MY_TITLE: Record<string, [PlanKind, string]> = {
  table: ["full_scan", "테이블 전체 읽기"],
  index: ["index_scan", "인덱스로 찾기"],
  join: ["join", "연결"],
  sort: ["sort", "정렬"],
  temp_table_aggregate: ["aggregate", "묶어서 계산"],
  aggregate: ["aggregate", "묶어서 계산"],
  limit: ["other", "앞에서부터 자르기"],
};

export function fromMySql(root: MyNode): Plan {
  const convert = (node: MyNode): { node: PlanNode; totalMs: number } => {
    // MySQL은 조건 검사를 별도 단계로 보여준다. 읽는 단계에 합쳐 PostgreSQL과 같은 모양으로 만든다.
    if (node.access_type === "filter" && node.inputs?.length === 1) {
      const inner = convert(node.inputs[0]);
      const kept = Math.round((node.actual_rows ?? 0) * (node.actual_loops ?? 1));
      const totalMs = (node.actual_last_row_ms ?? 0) * (node.actual_loops ?? 1);
      return {
        totalMs,
        node: {
          ...inner.node, rows: kept, removedRows: Math.max(inner.node.rows - kept, 0),
          estimatedRows: (node.estimated_rows ?? kept) * (node.actual_loops ?? 1),
          selfMs: inner.node.selfMs + Math.max(totalMs - inner.totalMs, 0),
        },
      };
    }
    const children = (node.inputs ?? []).map(convert);
    const loops = node.actual_loops ?? 1;
    const totalMs = (node.actual_last_row_ms ?? 0) * loops;
    const rows = Math.round((node.actual_rows ?? 0) * loops);
    const temporary = node.table_name?.startsWith("<");
    const [kind, title] = temporary ? (["other", "중간 결과 읽기"] as const) : MY_TITLE[node.access_type ?? ""] ?? ["other", node.operation];
    return {
      totalMs,
      node: {
        kind, title, loops, rows,
        table: temporary ? null : node.alias ?? null,
        index: node.index_name ?? null,
        estimatedRows: node.estimated_rows === undefined ? rows : node.estimated_rows * loops,
        removedRows: 0,
        selfMs: Math.max(totalMs - children.reduce((sum, child) => sum + child.totalMs, 0), 0),
        spilled: false,
        children: children.map((child) => child.node),
      },
    };
  };
  const { node, totalMs } = convert(root);
  return { totalMs, root: node };
}

export type SqliteStep = { id: number; parent: number; detail: string };

/** SQLite의 EXPLAIN QUERY PLAN은 위에서 아래로 진행하는 단계 목록이고 시간이 없다. 전체 시간만 따로 재서 붙인다. */
export function fromSqlite(steps: SqliteStep[], totalMs: number, rowsOf: (alias: string) => number): Plan {
  const node = (kind: PlanKind, title: string, change: Partial<PlanNode> = {}): PlanNode =>
    ({ kind, title, table: null, index: null, rows: 0, estimatedRows: 0, removedRows: 0, loops: 1, selfMs: 0, spilled: false, children: [], ...change });

  const convert = ({ id, detail }: SqliteStep): PlanNode => {
    const children = steps.filter((step) => step.parent === id).map(convert);
    const [, verb, table] = /^(SCAN|SEARCH) (\w+)/.exec(detail) ?? [];
    const index = /INDEX (\w+)/.exec(detail)?.[1] ?? null;
    if (verb === "SCAN") return node("full_scan", index ? "인덱스 전체 읽기" : "테이블 전체 읽기", { table, index, rows: rowsOf(table), estimatedRows: rowsOf(table), children });
    if (detail.includes("AUTOMATIC")) return node("full_scan", "전체를 읽어 임시 인덱스를 만들고 찾기", { table, rows: rowsOf(table), estimatedRows: rowsOf(table), children });
    if (verb === "SEARCH") return node("index_scan", detail.includes("PRIMARY KEY") ? "번호로 하나씩 찾기" : "인덱스로 찾기", { table, index, children });
    if (detail.includes("GROUP BY")) return node("aggregate", "묶어서 계산", { children });
    if (detail.includes("ORDER BY")) return node("sort", "정렬", { children });
    if (detail.includes("DISTINCT")) return node("aggregate", "겹치는 값 빼기", { children });
    if (detail.includes("BLOOM FILTER")) return node("other", "없는 값을 미리 거르기", { children });
    return node("other", detail, { children });
  };
  return { totalMs, untimed: true, root: node("other", "결과", { children: steps.filter((step) => step.parent === 0).map(convert) }) };
}
