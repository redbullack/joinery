import { describe, expect, it } from "vitest";
import { compile, SpecError } from "@/lib/compile";
import { items, itemsToOrders, orders, shop, spec } from "./fixtures";

const mysql = { ...shop, engine: "MySQL" as const };
const status = { id: "c1", table: "t1", column: "status" };

describe("SQL 만들기", () => {
  it("계산하지 않은 열로 자동으로 묶는다", () => {
    const { sql } = compile(spec({ tables: [orders], columns: [status, { id: "c2", table: "t1", column: "id", aggregate: "count" }], sort: { column: "c2", direction: "desc" } }), shop);
    expect(sql).toBe('SELECT t1."status" AS c1,\n       COUNT(t1."id") AS c2\n  FROM "orders" AS t1\n GROUP BY t1."status"\n ORDER BY c2 DESC\n LIMIT 100');
  });

  it("DB에 맞는 문법을 쓴다", () => {
    const month = spec({ tables: [orders], columns: [{ id: "c1", table: "t1", column: "ordered_at", bucket: "month" }], filters: [{ ...status, op: "contains", value: "완료" }] });
    expect(compile(month, shop).sql).toContain(`TO_CHAR(t1."ordered_at", 'YYYY-MM')`);
    expect(compile(month, shop).sql).toContain('ILIKE $1');
    expect(compile(month, mysql).sql).toContain("DATE_FORMAT(t1.`ordered_at`, '%Y-%m')");
    expect(compile(month, mysql).sql).toContain("LIKE ?");
  });

  it("LIKE는 입력한 패턴을 그대로 넘긴다", () => {
    const like = (value: string) => compile(spec({ tables: [orders], columns: [status], filters: [{ ...status, op: "like", value }] }), shop);
    expect(like("배송%")).toMatchObject({ values: ["배송%"], sql: expect.stringContaining('t1."status" LIKE $1') });
    expect(like("100\\%").values).toEqual(["100\\%"]);
    expect(() => like("배송\\")).toThrow(SpecError);
    expect(() => like(" ")).toThrow(SpecError);
  });

  it("공개 버전은 SQLite 문법을 쓴다", () => {
    const month = spec({ tables: [orders], columns: [{ id: "c1", table: "t1", column: "ordered_at", bucket: "month" }], filters: [{ ...status, op: "contains", value: "50%" }] });
    expect(compile(month, { ...shop, engine: "SQLite" })).toMatchObject({ values: ["%50\\%%"], sql: expect.stringContaining("LIKE ? ESCAPE '\\'") });
    expect(compile(month, { ...shop, engine: "SQLite" }).sql).toContain(`STRFTIME('%Y-%m', t1."ordered_at")`);
  });

  it("입력한 값은 SQL에 넣지 않고 따로 넘긴다", () => {
    const { sql, values } = compile(spec({ tables: [orders], columns: [status], filters: [{ ...status, op: "eq", value: "'; DROP TABLE orders; --" }] }), shop);
    expect(sql).not.toContain("DROP");
    expect(values).toEqual(["'; DROP TABLE orders; --"]);
  });

  it("카탈로그에 없는 이름은 거부한다", () => {
    expect(() => compile(spec({ tables: [orders], columns: [{ ...status, column: 'id" FROM pg_shadow --' }] }), shop)).toThrow(SpecError);
    expect(() => compile(spec({ tables: [{ ...orders, name: "pg_shadow" }], columns: [status] }), shop)).toThrow(SpecError);
  });

  it("날짜 조건은 하루 전체를 포함한다", () => {
    const dated = (op: "eq" | "lte" | "gt") => compile(spec({ tables: [orders], columns: [status], filters: [{ id: "f1", table: "t1", column: "ordered_at", op, value: "2026-12-31" }] }), shop);
    expect(dated("lte")).toMatchObject({ values: ["2027-01-01"], sql: expect.stringContaining('"ordered_at" < $1') });
    expect(dated("gt")).toMatchObject({ values: ["2027-01-01"], sql: expect.stringContaining('"ordered_at" >= $1') });
    expect(dated("eq").values).toEqual(["2026-12-31", "2027-01-01"]);
  });

  it("없는 날짜와 숫자가 아닌 값은 거부한다", () => {
    const filtered = (column: string, value: string) => () => compile(spec({ tables: [orders], columns: [status], filters: [{ id: "f1", table: "t1", column, op: "eq", value }] }), shop);
    expect(filtered("ordered_at", "2026-02-30")).toThrow(SpecError);
    expect(filtered("id", "1 OR 1=1")).toThrow(SpecError);
  });
});

describe("조인", () => {
  const columns = [status, { id: "c2", table: "t2", column: "amount", aggregate: "sum" as const }];

  it("선이 시작된 쪽을 모두 남긴다", () => {
    const left = { ...itemsToOrders, type: "left" as const };
    expect(compile(spec({ tables: [items, orders], joins: [left], columns }), shop).sql).toContain('LEFT JOIN "orders" AS t1');
    expect(compile(spec({ tables: [orders, items], joins: [left], columns }), shop).sql).toContain('RIGHT JOIN "order_items" AS t2');
  });

  it("이어지지 않은 테이블을 알려 준다", () => {
    expect(() => compile(spec({ tables: [orders, items], columns }), shop)).toThrow("연결되지 않은 테이블이 있습니다: 주문 상품");
  });

  it("읽기 한도가 있는 DB에서는 행이 곱으로 늘어나는 연결을 막는다", () => {
    const bounded = { ...shop, bounded: true };
    const byStatus = { id: "j1", type: "inner" as const, from: { table: "t1", column: "status" }, to: { table: "t3", column: "status" } };
    expect(() => compile(spec({ tables: [orders, items], joins: [itemsToOrders], columns }), bounded)).not.toThrow();
    expect(() => compile(spec({ tables: [orders, { ...orders, id: "t3" }], joins: [byStatus], columns: [status] }), bounded)).toThrow("곱으로");
    expect(() => compile(spec({ tables: [orders, { ...orders, id: "t3" }], joins: [byStatus], columns: [status] }), shop)).not.toThrow();
  });

  it("같은 값이 여러 번 더해질 때만 경고한다", () => {
    const joined = { tables: [orders, items], joins: [itemsToOrders] };
    expect(compile(spec({ ...joined, columns }), shop).warnings).toEqual([]);
    expect(compile(spec({ ...joined, columns: [{ id: "c1", table: "t1", column: "id", aggregate: "count" }] }), shop).warnings).toHaveLength(1);
    expect(compile(spec({ ...joined, columns: [{ id: "c1", table: "t1", column: "id", aggregate: "count_distinct" }] }), shop).warnings).toEqual([]);
  });
});
