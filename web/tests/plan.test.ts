import { describe, expect, it } from "vitest";
import { findCandidates } from "@/lib/advice";
import { fromPostgres, fromSqlite, walk } from "@/lib/plan";
import { items, itemsToOrders, orders, postgres, spec } from "./fixtures";

const scan = { "Node Type": "Seq Scan", Alias: "t1", "Actual Rows": 10, "Plan Rows": 12, "Actual Loops": 3, "Actual Total Time": 20, "Rows Removed by Filter": 66000 };
const parallel = fromPostgres({ "Execution Time": 30, Plan: { "Node Type": "Gather", "Workers Launched": 2, "Actual Rows": 30, "Plan Rows": 30, "Actual Loops": 1, "Actual Total Time": 25, Plans: [scan] } });

describe("실행계획", () => {
  it("병렬로 나눠 읽은 행은 더하고 시간은 나눈다", () => {
    const [gather, child] = walk(parallel.root);
    expect(child).toMatchObject({ kind: "full_scan", rows: 30, removedRows: 198000 });
    expect(child.selfMs).toBeCloseTo(20);
    expect(gather.selfMs).toBeCloseTo(5);
  });
});

describe("인덱스 후보", () => {
  const status = { table: "t1", column: "status" };
  const filters = [
    { id: "f1", table: "t1", column: "ordered_at", op: "gte" as const, value: "2026-12-01" },
    { id: "f2", ...status, op: "eq" as const, value: "Cancelled" },
  ];
  it("같음 조건을 범위 조건보다 앞에 둔다", () => {
    expect(findCandidates(spec({ tables: [orders], columns: [{ id: "c1", ...status }], filters }), parallel, postgres)).toEqual([
      { table: "orders", columns: ["status", "ordered_at"], reason: "filter column" },
    ]);
  });
  it("이미 인덱스가 있으면 제안하지 않는다", () => {
    const byId = [{ id: "f1", table: "t1", column: "id", op: "eq" as const, value: "1" }];
    expect(findCandidates(spec({ tables: [orders], columns: [{ id: "c1", ...status }], filters: byId }), parallel, postgres)).toEqual([]);
  });
  it("SQLite는 번호로 하나씩 찾는 단계의 조건 열도 후보로 보고 먼저 시험한다", () => {
    const steps = ["SCAN t2", "SEARCH t1 USING INTEGER PRIMARY KEY (rowid=?)", "USE TEMP B-TREE FOR GROUP BY"].map((detail, index) => ({ id: index + 1, parent: 0, detail }));
    const plan = fromSqlite(steps, 3, () => 500000);
    expect(walk(plan.root).map((node) => node.kind)).toEqual(["other", "full_scan", "index_scan", "aggregate"]);
    const query = spec({ tables: [orders, items], joins: [itemsToOrders], columns: [{ id: "c1", ...status }], filters: [{ id: "f1", table: "t1", column: "customer_id", op: "eq", value: "10" }] });
    expect(findCandidates(query, plan, postgres).map(({ table, columns }) => [table, ...columns])).toEqual([["orders", "customer_id"], ["order_items", "order_id"]]);
  });
});
