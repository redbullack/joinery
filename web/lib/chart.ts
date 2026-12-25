import type { OutputColumn } from "./compile";
import { formatCell } from "./format";
import type { Cell } from "./source";
import type { ChartSettings, Merge } from "./spec";

const MAX_CATEGORIES = 30;
const MAX_SERIES = 5;

export type ChartColumn = OutputColumn & { index: number };
export type Axes = {
  x: ChartColumn; y: ChartColumn;
  /** 값을 늘어놓는 기준과 크기로 그리는 값. 어느 축에 놓였는지는 horizontal로 구분한다. */
  axis: ChartColumn; value: ChartColumn; horizontal: boolean;
  color: ChartColumn | null; colorOptions: ChartColumn[];
  mark: "line" | "bar"; merge: Merge;
};

/** 고른 설정을 결과에 맞춘다. 고르지 않았거나 지금 결과에 없는 열이면 결과의 모양을 보고 정한다. */
export function resolveAxes(columns: OutputColumn[], settings: ChartSettings = {}): Axes | null {
  const all = columns.map((column, index) => ({ ...column, index }));
  const measures = all.filter((column) => column.numeric);
  const groups = all.filter((column) => !column.numeric);
  const find = (id?: string) => all.find((column) => column.id === id);

  let [x, y] = [find(settings.x), find(settings.y)];
  if (!x || !y || x === y || (!x.numeric && !y.numeric)) {
    const axis = groups.find((column) => column.time) ?? groups[0] ?? measures[0];
    const value = measures.find((column) => column !== axis);
    if (!axis || !value) return null;
    // 이름은 길어질 수 있어 세로축에, 시간은 가로축에 놓는다.
    [x, y] = axis.time || axis.numeric ? [axis, value] : [value, axis];
  }

  const horizontal = !y.numeric;
  const [axis, value] = horizontal ? [y, x] : [x, y];
  const colorOptions = groups.filter((column) => column !== axis);
  // 시간은 값이 많아 색으로 나누면 대부분 잘린다. 직접 고를 때만 쓴다.
  const color = settings.color === "none" ? null : colorOptions.find((column) => column.id === settings.color) ?? colorOptions.find((column) => !column.time) ?? null;
  return { x, y, axis, value, horizontal, color, colorOptions, mark: horizontal ? "bar" : settings.mark ?? (axis.time ? "line" : "bar"), merge: settings.merge ?? "sum" };
}

/** 한 축을 바꾼다. 같은 열을 고르면 두 축을 맞바꾸고, 숫자 열이 사라지면 다른 축에 값을 놓는다. */
export function moveAxis(axes: Axes, side: "x" | "y", column: ChartColumn): { x: string; y: string } {
  const other = side === "x" ? axes.y : axes.x;
  const next = column.id === other.id ? axes[side] : !column.numeric && !other.numeric ? axes.value : other;
  return side === "x" ? { x: column.id, y: next.id } : { x: next.id, y: column.id };
}

export type Series = { name: string; points: Map<string, number> };
export type ChartData = { keys: string[]; totalKeys: number; series: Series[]; totalSeries: number; merged: boolean; valueLabel: string };

const MERGE: Record<Merge, (values: number[]) => number> = {
  sum: (values) => values.reduce((total, value) => total + value, 0),
  avg: (values) => values.reduce((total, value) => total + value, 0) / values.length,
  min: (values) => Math.min(...values),
  max: (values) => Math.max(...values),
  count: (values) => values.length,
};

/** 같은 자리에 여러 행이 겹치면 고른 방법으로 하나로 합친다. 겹쳤는지도 알려 화면에서 밝힐 수 있게 한다. */
export function chartData(rows: Cell[][], { axis, value, color, mark, merge }: Axes): ChartData {
  const keys = new Map<string, Cell>();
  const cells = new Map<string, Map<string, number[]>>();
  for (const row of rows) {
    if (row[axis.index] === null && axis.time) continue;
    const key = formatCell(row[axis.index]);
    keys.set(key, row[axis.index]);
    const name = color ? formatCell(row[color.index]) : value.label;
    const points = cells.get(name) ?? new Map<string, number[]>();
    cells.set(name, points);
    if (row[value.index] !== null) points.set(key, [...(points.get(key) ?? []), Number(row[value.index])]);
  }

  // 겹친 곳이 없으면 값을 그대로 그린다. 이때 개수를 세면 모두 1이 되어 값이 사라진다.
  const merged = [...cells.values()].some((points) => [...points.values()].some((values) => values.length > 1));
  const combine = merged ? MERGE[merge] : ([amount]: number[]) => amount;
  const valueLabel = merged && merge === "count" ? `Count of ${value.label}` : value.label;

  const ordered = [...keys];
  if (axis.time) ordered.sort(([a], [b]) => (a < b ? -1 : 1));
  else if (axis.numeric && mark === "line") ordered.sort(([, a], [, b]) => Number(a) - Number(b));
  const continuous = axis.time || (axis.numeric && mark === "line");
  const shown = ordered.slice(0, continuous ? undefined : MAX_CATEGORIES).map(([key]) => key);

  const series = [...cells].map(([name, points]) => ({ name: color ? name : valueLabel, points: new Map([...points].map(([key, values]) => [key, combine(values)])) }));
  const size = (item: Series) => [...item.points.values()].reduce((total, amount) => total + Math.abs(amount), 0);
  return {
    keys: shown, totalKeys: keys.size,
    series: series.sort((a, b) => size(b) - size(a)).slice(0, MAX_SERIES), totalSeries: series.length,
    merged, valueLabel,
  };
}
