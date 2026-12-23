import { describe, expect, it } from "vitest";
import { compile } from "@/lib/compile";
import { assemble, draftByRules } from "@/lib/draft";
import type { Catalog } from "@/lib/spec";
import { shop } from "./fixtures";

const catalog: Catalog = structuredClone(shop);
catalog.tables.find((table) => table.name === "customers")!.columns.find((column) => column.name === "region")!.values = ["경기", "서울"];

const read = (message: string) => {
  const result = draftByRules(message, [catalog], "shop");
  return result && compile(assemble(result.draft, result.catalog), result.catalog);
};

describe("규칙 기반 문장 해석", () => {
  it("기간과 합계를 읽고 필요한 테이블을 잇는다", () => {
    const { sql } = read("월별 매출 보여줘")!;
    expect(sql).toContain(`TO_CHAR(t1."ordered_at", 'YYYY-MM')`);
    expect(sql).toContain('SUM(t2."amount")');
    expect(sql).toContain('JOIN "order_items" AS t2 ON t2."order_id" = t1."id"');
  });

  it("떨어진 테이블 사이에 중간 테이블을 넣는다", () => {
    const { sql } = read("지역별 매출 상위 5개")!;
    expect(sql).toMatch(/"customers"[\s\S]+"orders"[\s\S]+"order_items"/);
    expect(sql).toContain("ORDER BY c2 DESC");
    expect(sql).toContain("LIMIT 5");
  });

  it("연월과 값 조건을 읽는다", () => {
    const { sql, values } = read("2026년 2월 서울 고객 주문 수")!;
    expect(values).toEqual(["2026-02-01", "2026-03-01", "서울"]);
    expect(sql).toContain('COUNT(DISTINCT t1."id")');
  });

  it("이해하지 못한 문장은 억지로 만들지 않는다", () => {
    expect(read("안녕하세요")).toBeNull();
    expect(read("재고 회전율 알려줘")).toBeNull();
  });
});
