import { describe, expect, it } from "vitest";
import { compile } from "@/lib/compile";
import { assemble, draftByRules } from "@/lib/draft";
import { postgres } from "./fixtures";

const read = (message: string) => {
  const draft = draftByRules(message, postgres);
  return draft && compile(assemble(draft, postgres), postgres);
};

describe("규칙 기반 문장 해석", () => {
  it("기간과 합계를 읽고 필요한 테이블을 잇는다", () => {
    const { sql } = read("Show me monthly sales")!;
    expect(sql).toContain(`TO_CHAR(t1."ordered_at", 'YYYY-MM')`);
    expect(sql).toContain('SUM(t2."amount")');
    expect(sql).toContain('JOIN "order_items" AS t2 ON t2."order_id" = t1."id"');
  });

  it("떨어진 테이블 사이에 중간 테이블을 넣는다", () => {
    const { sql } = read("Top 5 regions by revenue")!;
    expect(sql).toMatch(/"customers"[\s\S]+"orders"[\s\S]+"order_items"/);
    expect(sql).toContain("ORDER BY c2 DESC");
    expect(sql).toContain("LIMIT 5");
  });

  it("연월과 값 조건을 읽는다", () => {
    const { sql, values } = read("Number of orders in Seoul in February 2026")!;
    expect(values).toEqual(["2026-02-01", "2026-03-01", "Seoul"]);
    expect(sql).toContain('COUNT(DISTINCT t1."id")');
  });

  it("셀 것만 말해도 개수로 읽고, 긴 값을 먼저 찾는다", () => {
    expect(read("orders by region and channel")!.output.map((column) => column.label)).toEqual(["Region", "Channel", "Unique count of Order ID"]);
    expect(read("Delivery team average satisfaction")!.values).toEqual(["Delivery team"]);
    expect(read("lowest satisfaction by agent")!.sql).toContain("ORDER BY c2 ASC");
  });

  it.each([
    ["월별 매출", "monthly sales"],
    ["2026년 분류별 매출", "sales by category in 2026"],
    ["지역별 주문 수 상위 5개", "top 5 regions by number of orders"],
    ["팀별 평균 만족도", "average satisfaction by team"],
    ["문의 유형별 처리 시간", "handling time by topic"],
    ["2026년 2월 서울 고객 주문 수", "number of orders in Seoul in 2026-02"],
  ])("한국어로 적어도 같은 쿼리가 된다: %s", (korean, english) => {
    expect(read(korean)).toEqual(read(english));
    expect(read(korean)).not.toBeNull();
  });

  it("이해하지 못한 문장은 억지로 만들지 않는다", () => {
    for (const message of ["Hello there", "Inventory turnover", "안녕하세요", "재고 회전율 알려줘"]) expect(read(message)).toBeNull();
  });
});
