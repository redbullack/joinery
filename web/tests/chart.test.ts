import { describe, expect, it } from "vitest";
import { chartData, moveAxis, resolveAxes } from "@/lib/chart";
import { removeColumn, resultKey } from "@/lib/edit";
import { orders, spec } from "./fixtures";

const month = { id: "c1", label: "월", numeric: false, time: true };
const region = { id: "c2", label: "지역", numeric: false, time: false };
const amount = { id: "c3", label: "금액", numeric: true, time: false };
const count = { id: "c4", label: "건수", numeric: true, time: false };

describe("차트 축", () => {
  it("고르지 않으면 시간은 가로축, 이름은 세로축에 놓는다", () => {
    expect(resolveAxes([month, region, amount])).toMatchObject({ x: month, y: amount, color: region, mark: "line", horizontal: false });
    expect(resolveAxes([region, amount])).toMatchObject({ x: amount, y: region, mark: "bar", horizontal: true });
    expect(resolveAxes([region])).toBeNull();
    expect(resolveAxes([amount])).toBeNull();
  });

  it("시간은 직접 고를 때만 색으로 나눈다", () => {
    expect(resolveAxes([month, region, amount], { x: "c2", y: "c3" })).toMatchObject({ color: null });
    expect(resolveAxes([month, region, amount], { x: "c2", y: "c3", color: "c1" })).toMatchObject({ color: month });
  });

  it("고른 축을 쓰고, 결과에 없는 열이면 다시 정한다", () => {
    expect(resolveAxes([region, amount, count], { x: "c2", y: "c4" })).toMatchObject({ x: region, y: count, horizontal: false });
    expect(resolveAxes([region, amount], { x: "c2", y: "c9" })).toMatchObject({ x: amount, y: region });
  });

  it("같은 열을 고르면 맞바꾸고, 숫자 열이 없어지면 값을 남긴다", () => {
    const axes = resolveAxes([month, region, amount], { x: "c3", y: "c2" })!;
    expect(moveAxis(axes, "x", axes.y)).toEqual({ x: "c2", y: "c3" });
    expect(moveAxis(axes, "x", { ...month, index: 0 })).toEqual({ x: "c1", y: "c3" });
  });

  it("같은 자리에 겹친 행을 고른 방법으로 합친다", () => {
    const rows = [["2026-02", "Seoul", 10], ["2026-01", "Seoul", 30], ["2026-01", "Busan", 50]];
    const data = (settings: object) => chartData(rows, resolveAxes([month, region, amount], settings)!);
    expect(data({})).toMatchObject({ keys: ["2026-01", "2026-02"], merged: false, totalSeries: 2 });
    expect(data({ color: "none" })).toMatchObject({ merged: true, series: [{ points: new Map([["2026-02", 10], ["2026-01", 80]]) }] });
    expect(data({ color: "none", merge: "avg" }).series[0].points.get("2026-01")).toBe(40);
  });

  it("개수를 고르면 겹친 행을 세고, 겹친 곳이 없으면 값을 그대로 둔다", () => {
    const rows = [["2026-02", "Seoul", 10], ["2026-01", "Seoul", 30], ["2026-01", "Busan", 50]];
    const data = (settings: object) => chartData(rows, resolveAxes([month, region, amount], settings)!);
    expect(data({ color: "none", merge: "count" })).toMatchObject({ valueLabel: "Count of 금액", series: [{ name: "Count of 금액", points: new Map([["2026-02", 1], ["2026-01", 2]]) }] });
    expect(data({ merge: "count" })).toMatchObject({ merged: false, valueLabel: "금액" });
    expect(data({ merge: "count" }).series.find((item) => item.name === "Busan")!.points.get("2026-01")).toBe(50);
  });
});

describe("차트 설정과 쿼리", () => {
  const base = spec({ tables: [orders], columns: [{ id: "c1", table: "t1", column: "status" }, { id: "c2", table: "t1", column: "id" }], chart: { x: "c1", y: "c2" } });
  it("차트만 바꾸면 다시 실행하지 않는다", () => expect(resultKey(base)).toBe(resultKey({ ...base, chart: undefined })));
  it("뺀 열은 축에서도 지운다", () => expect(removeColumn(base, "c2").chart).toEqual({ x: "c1", y: undefined, color: undefined }));
});
