/** PostgreSQL과 SQLite의 실행계획을 화면과 분석에서 함께 쓰는 한 가지 형태로 바꾼다. */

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

/** untimed는 단계별 시간과 행 수를 모르고 순서만 아는 계획(SQLite)이다. rowsRead는 D1이 실제로 읽은 행 수, local은 브라우저의 사본에서 얻은 계획이라는 뜻이다. */
export type Plan = { totalMs: number; root: PlanNode; untimed?: boolean; rowsRead?: number; local?: boolean };

export const walk = (node: PlanNode): PlanNode[] => [node, ...node.children.flatMap(walk)];

type PgNode = {
  "Node Type": string; Alias?: string; "Index Name"?: string; "Actual Rows": number; "Plan Rows": number; "Actual Loops": number;
  "Actual Total Time": number; "Rows Removed by Filter"?: number; "Rows Removed by Join Filter"?: number;
  "Sort Space Type"?: string; "Hash Batches"?: number; "Workers Launched"?: number; Plans?: PgNode[];
};

const PG_TITLE: Record<string, [PlanKind, string]> = {
  "Seq Scan": ["full_scan", "Read the whole table"],
  "Index Scan": ["index_scan", "Find by index"],
  "Index Only Scan": ["index_scan", "Read the index only"],
  "Bitmap Heap Scan": ["index_scan", "Read rows found by index"],
  "Bitmap Index Scan": ["index_scan", "Search the index"],
  "Nested Loop": ["join", "Join row by row"],
  "Hash Join": ["join", "Join by hash"],
  "Merge Join": ["join", "Join sorted rows"],
  Sort: ["sort", "Sort"],
  "Incremental Sort": ["sort", "Partial sort"],
  Aggregate: ["aggregate", "Group and calculate"],
  Hash: ["other", "Prepare the join list"],
  Limit: ["other", "Keep the first rows"],
  Gather: ["other", "Combine parallel work"],
  "Gather Merge": ["other", "Combine parallel work in order"],
  Materialize: ["other", "Keep rows in memory"],
  Memoize: ["other", "Remember lookups"],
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

export type SqliteStep = { id: number; parent: number; detail: string };

/** SQLite의 EXPLAIN QUERY PLAN은 위에서 아래로 진행하는 단계 목록이고 시간이 없다. 전체 시간만 따로 재서 붙인다. */
export function fromSqlite(steps: SqliteStep[], totalMs: number, rowsOf: (alias: string) => number): Plan {
  const node = (kind: PlanKind, title: string, change: Partial<PlanNode> = {}): PlanNode =>
    ({ kind, title, table: null, index: null, rows: 0, estimatedRows: 0, removedRows: 0, loops: 1, selfMs: 0, spilled: false, children: [], ...change });

  const convert = ({ id, detail }: SqliteStep): PlanNode => {
    const children = steps.filter((step) => step.parent === id).map(convert);
    const [, verb, table] = /^(SCAN|SEARCH) (\w+)/.exec(detail) ?? [];
    const index = /INDEX (\w+)/.exec(detail)?.[1] ?? null;
    if (verb === "SCAN") return node("full_scan", index ? "Read the whole index" : "Read the whole table", { table, index, rows: rowsOf(table), estimatedRows: rowsOf(table), children });
    if (detail.includes("AUTOMATIC")) return node("full_scan", "Read everything into a temporary index", { table, rows: rowsOf(table), estimatedRows: rowsOf(table), children });
    if (verb === "SEARCH") return node("index_scan", detail.includes("PRIMARY KEY") ? "Find by ID" : "Find by index", { table, index, children });
    if (detail.includes("GROUP BY")) return node("aggregate", "Group and calculate", { children });
    if (detail.includes("ORDER BY")) return node("sort", "Sort", { children });
    if (detail.includes("DISTINCT")) return node("aggregate", "Remove duplicates", { children });
    if (detail.includes("BLOOM FILTER")) return node("other", "Skip values with no match", { children });
    return node("other", detail, { children });
  };
  return { totalMs, untimed: true, root: node("other", "Result", { children: steps.filter((step) => step.parent === 0).map(convert) }) };
}
