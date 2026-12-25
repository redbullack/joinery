import { describe, expect, it } from "vitest";
import { compile, SpecError } from "@/lib/compile";
import { setGrouped } from "@/lib/edit";
import { querySpecSchema } from "@/lib/spec";
import { items, itemsToOrders, orders, postgres, spec, sqlite } from "./fixtures";

const status = { id: "c1", table: "t1", column: "status" };

describe("SQL 만들기", () => {
  it("계산하지 않은 열로 자동으로 묶는다", () => {
    const { sql } = compile(spec({ tables: [orders], columns: [status, { id: "c2", table: "t1", column: "id", aggregate: "count" }], sort: [{ column: "c2", direction: "desc" }] }), postgres);
    expect(sql).toBe('SELECT t1."status" AS c1,\n       COUNT(t1."id") AS c2\n  FROM "orders" AS t1\n GROUP BY t1."status"\n ORDER BY c2 DESC\n LIMIT 100');
  });

  it("정렬을 적은 순서대로 쓴다. 정렬이 하나뿐이던 때 저장한 쿼리도 읽는다", () => {
    const columns = [status, { id: "c2", table: "t1", column: "customer_id" }];
    const both = spec({ tables: [orders], columns, sort: [{ column: "c2", direction: "desc" }, { column: "c1", direction: "asc" }] });
    expect(compile(both, postgres).sql).toContain("ORDER BY c2 DESC, c1 ASC");
    expect(() => compile({ ...both, sort: [both.sort[0], both.sort[0]] }, postgres)).toThrow(SpecError);
    const old = (sort: unknown) => querySpecSchema.parse({ ...both, sort }).sort;
    expect(old({ column: "c1", direction: "asc" })).toEqual([{ column: "c1", direction: "asc" }]);
    expect(old(null)).toEqual([]);
  });

  it("GROUP BY를 켜면 집계가 없어도 묶고, 숫자는 합계로 시작한다. 끄면 집계를 뺀다", () => {
    const plain = spec({ tables: [items], columns: [{ id: "c1", table: "t2", column: "order_id" }, { id: "c2", table: "t2", column: "amount" }] });
    const infoOf = (ref: { column: string }) => postgres.tables.find((table) => table.name === "order_items")!.columns.find((column) => column.name === ref.column);
    expect(compile(plain, postgres).sql).not.toContain("GROUP BY");
    const grouped = setGrouped(plain, true, infoOf);
    expect(compile(grouped, postgres).sql).toContain('SUM(t2."amount") AS c2');
    expect(compile(grouped, postgres).sql).toContain('GROUP BY t2."order_id"');
    expect(compile({ ...plain, grouped: true }, postgres).sql).toContain('GROUP BY t2."order_id", t2."amount"');
    expect(compile(setGrouped(grouped, false, infoOf), postgres).sql).toBe(compile(plain, postgres).sql);
  });

  it("DB에 맞는 문법을 쓴다", () => {
    const month = spec({ tables: [orders], columns: [{ id: "c1", table: "t1", column: "ordered_at", bucket: "month" }], filters: [{ ...status, op: "contains", value: "50%" }] });
    expect(compile(month, postgres).sql).toContain(`TO_CHAR(t1."ordered_at", 'YYYY-MM')`);
    expect(compile(month, postgres).sql).toContain('ILIKE $1');
    expect(compile(month, sqlite)).toMatchObject({ values: ["%50\\%%"], sql: expect.stringContaining("LIKE ? ESCAPE '\\'") });
    expect(compile(month, sqlite).sql).toContain(`STRFTIME('%Y-%m', t1."ordered_at")`);
  });

  it("LIKE는 입력한 패턴을 그대로 넘긴다", () => {
    const like = (value: string) => compile(spec({ tables: [orders], columns: [status], filters: [{ ...status, op: "like", value }] }), postgres);
    expect(like("Deliv%")).toMatchObject({ values: ["Deliv%"], sql: expect.stringContaining('t1."status" LIKE $1') });
    expect(like("100\\%").values).toEqual(["100\\%"]);
    expect(() => like("Deliv\\")).toThrow(SpecError);
    expect(() => like(" ")).toThrow(SpecError);
  });

  it("숫자와 날짜의 LIKE는 글자로 바꿔 비교한다", () => {
    const like = (column: string, value: string) => compile(spec({ tables: [orders], columns: [status], filters: [{ id: "f1", table: "t1", column, op: "like", value }] }), postgres);
    expect(like("ordered_at", "2026-02%")).toMatchObject({ values: ["2026-02%"], sql: expect.stringContaining('CAST(t1."ordered_at" AS TEXT) LIKE $1') });
    expect(like("id", "10%").sql).toContain('CAST(t1."id" AS TEXT) LIKE $1');
  });

  it("입력한 값은 SQL에 넣지 않고 따로 넘긴다", () => {
    const { sql, values } = compile(spec({ tables: [orders], columns: [status], filters: [{ ...status, op: "eq", value: "'; DROP TABLE orders; --" }] }), postgres);
    expect(sql).not.toContain("DROP");
    expect(values).toEqual(["'; DROP TABLE orders; --"]);
  });

  it("카탈로그에 없는 이름은 거부한다", () => {
    expect(() => compile(spec({ tables: [orders], columns: [{ ...status, column: 'id" FROM pg_shadow --' }] }), postgres)).toThrow(SpecError);
    expect(() => compile(spec({ tables: [{ ...orders, name: "pg_shadow" }], columns: [status] }), postgres)).toThrow(SpecError);
  });

  it("날짜 조건은 하루 전체를 포함한다", () => {
    const dated = (op: "eq" | "lte" | "gt") => compile(spec({ tables: [orders], columns: [status], filters: [{ id: "f1", table: "t1", column: "ordered_at", op, value: "2026-12-31" }] }), postgres);
    expect(dated("lte")).toMatchObject({ values: ["2027-01-01"], sql: expect.stringContaining('"ordered_at" < $1') });
    expect(dated("gt")).toMatchObject({ values: ["2027-01-01"], sql: expect.stringContaining('"ordered_at" >= $1') });
    expect(dated("eq").values).toEqual(["2026-12-31", "2027-01-01"]);
  });

  it("없는 날짜와 숫자가 아닌 값은 거부한다", () => {
    const filtered = (column: string, value: string) => () => compile(spec({ tables: [orders], columns: [status], filters: [{ id: "f1", table: "t1", column, op: "eq", value }] }), postgres);
    expect(filtered("ordered_at", "2026-02-30")).toThrow(SpecError);
    expect(filtered("id", "1 OR 1=1")).toThrow(SpecError);
  });
});

describe("조인", () => {
  const columns = [status, { id: "c2", table: "t2", column: "amount", aggregate: "sum" as const }];

  it("선이 시작된 쪽을 모두 남긴다", () => {
    const left = { ...itemsToOrders, type: "left" as const };
    expect(compile(spec({ tables: [items, orders], joins: [left], columns }), postgres).sql).toContain('LEFT JOIN "orders" AS t1');
    expect(compile(spec({ tables: [orders, items], joins: [left], columns }), postgres).sql).toContain('RIGHT JOIN "order_items" AS t2');
  });

  it("이어지지 않은 테이블을 알려 준다", () => {
    expect(() => compile(spec({ tables: [orders, items], columns }), postgres)).toThrow("Not linked yet: Order items");
  });

  it("읽기 한도가 있는 DB에서는 행이 곱으로 늘어나는 연결을 막는다", () => {
    const byStatus = { id: "j1", type: "inner" as const, from: { table: "t1", column: "status" }, to: { table: "t3", column: "status" } };
    expect(() => compile(spec({ tables: [orders, items], joins: [itemsToOrders], columns }), sqlite)).not.toThrow();
    expect(() => compile(spec({ tables: [orders, { ...orders, id: "t3" }], joins: [byStatus], columns: [status] }), sqlite)).toThrow("multiply rows");
    expect(() => compile(spec({ tables: [orders, { ...orders, id: "t3" }], joins: [byStatus], columns: [status] }), postgres)).not.toThrow();
  });

  it("같은 값이 여러 번 더해질 때만 경고한다", () => {
    const joined = { tables: [orders, items], joins: [itemsToOrders] };
    expect(compile(spec({ ...joined, columns }), postgres).warnings).toEqual([]);
    expect(compile(spec({ ...joined, columns: [{ id: "c1", table: "t1", column: "id", aggregate: "count" }] }), postgres).warnings).toHaveLength(1);
    expect(compile(spec({ ...joined, columns: [{ id: "c1", table: "t1", column: "id", aggregate: "count_distinct" }] }), postgres).warnings).toEqual([]);
  });
});
