import { describe, expect, it } from "vitest";
import { findCandidates } from "@/lib/advice";
import { fromMySql, fromPostgres, walk } from "@/lib/plan";
import { orders, shop, spec } from "./fixtures";

const scan = { "Node Type": "Seq Scan", Alias: "t1", "Actual Rows": 10, "Plan Rows": 12, "Actual Loops": 3, "Actual Total Time": 20, "Rows Removed by Filter": 66000 };
const parallel = fromPostgres({ "Execution Time": 30, Plan: { "Node Type": "Gather", "Workers Launched": 2, "Actual Rows": 30, "Plan Rows": 30, "Actual Loops": 1, "Actual Total Time": 25, Plans: [scan] } });

describe("실행계획", () => {
  it("병렬로 나눠 읽은 행은 더하고 시간은 나눈다", () => {
    const [gather, child] = walk(parallel.root);
    expect(child).toMatchObject({ kind: "full_scan", rows: 30, removedRows: 198000 });
    expect(child.selfMs).toBeCloseTo(20);
    expect(gather.selfMs).toBeCloseTo(5);
  });

  it("MySQL의 조건 단계를 읽기 단계에 합친다", () => {
    const { root } = fromMySql({ operation: "Filter", access_type: "filter", actual_rows: 40, actual_loops: 1, actual_last_row_ms: 12, inputs: [{ operation: "Table scan", access_type: "table", alias: "t1", actual_rows: 1000, actual_loops: 1, actual_last_row_ms: 10 }] });
    expect(root).toMatchObject({ kind: "full_scan", table: "t1", rows: 40, removedRows: 960, selfMs: 12, children: [] });
  });
});

describe("인덱스 후보", () => {
  const status = { table: "t1", column: "status" };
  const filters = [
    { id: "f1", table: "t1", column: "ordered_at", op: "gte" as const, value: "2026-12-01" },
    { id: "f2", ...status, op: "eq" as const, value: "취소" },
  ];
  it("같음 조건을 범위 조건보다 앞에 둔다", () => {
    expect(findCandidates(spec({ tables: [orders], columns: [{ id: "c1", ...status }], filters }), parallel, shop)).toEqual([
      { table: "orders", columns: ["status", "ordered_at"], reason: "조건으로 거르는 열" },
    ]);
  });
  it("이미 인덱스가 있으면 제안하지 않는다", () => {
    const byId = [{ id: "f1", table: "t1", column: "id", op: "eq" as const, value: "1" }];
    expect(findCandidates(spec({ tables: [orders], columns: [{ id: "c1", ...status }], filters: byId }), parallel, shop)).toEqual([]);
  });
});
