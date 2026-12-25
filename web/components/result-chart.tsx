"use client";

import { useEffect, useRef, useState } from "react";
import { chartData, moveAxis, resolveAxes, type Axes, type ChartColumn, type ChartData } from "@/lib/chart";
import type { OutputColumn } from "@/lib/compile";
import { formatCompact } from "@/lib/format";
import type { Cell } from "@/lib/source";
import { MERGES, type ChartSettings, type Merge } from "@/lib/spec";

const HEIGHT = 320;
const MERGE_LABEL: Record<Merge, string> = { sum: "Sum", avg: "Average", min: "Minimum", max: "Maximum", count: "Count" };
const colorOf = (index: number) => `var(--c${index + 1})`;

type Props = { columns: OutputColumn[]; rows: Cell[][]; settings?: ChartSettings; onChange?: (settings: ChartSettings) => void };

/** 축에 놓을 열을 고르는 차트. onChange가 없으면(공유 화면) 보는 동안만 바뀐다. */
export function ResultChart({ columns, rows, settings, onChange }: Props) {
  const [local, setLocal] = useState(settings);
  const chosen = onChange ? settings : local;
  const axes = resolveAxes(columns, chosen);
  if (!axes) return <p className="py-10 text-center text-muted">A chart needs one number column and one other column to group by.</p>;

  const data = chartData(rows, axes);
  const update = (change: ChartSettings) => (onChange ?? setLocal)({ ...chosen, ...change });
  const options = columns.map((column, index): ChartColumn => ({ ...column, index }));
  const pickAxis = (side: "x" | "y") => (id: string) => update(moveAxis(axes, side, options.find((column) => column.id === id)!));
  const asOptions = (items: ChartColumn[]) => items.map((column) => [column.id, column.label] as const);

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-x-4 gap-y-2">
        <Choice label="X axis" value={axes.x.id} options={asOptions(options)} onChange={pickAxis("x")} />
        <Choice label="Y axis" value={axes.y.id} options={asOptions(options)} onChange={pickAxis("y")} />
        {axes.colorOptions.length > 0 && (
          <Choice label="Color" value={axes.color?.id ?? "none"} options={[["none", "None"], ...asOptions(axes.colorOptions)]} onChange={(color) => update({ color })} />
        )}
        {!axes.horizontal && (
          <Choice label="Shape" value={axes.mark} options={[["line", "Line"], ["bar", "Bar"]]} onChange={(mark) => update({ mark: mark as "line" | "bar" })} />
        )}
        {data.merged && (
          <Choice label="Overlapping values" value={axes.merge} options={MERGES.map((merge) => [merge, MERGE_LABEL[merge]] as const)} onChange={(merge) => update({ merge: merge as Merge })} />
        )}
      </div>
      {axes.horizontal ? <Bars axes={axes} data={data} /> : <Plot axes={axes} data={data} />}
      <p className="mt-3 text-sm text-muted empty:hidden">
        {[
          data.keys.length < data.totalKeys && `${axes.axis.label}: showing the first ${data.keys.length} of ${data.totalKeys.toLocaleString("en-US")}.`,
          data.series.length < data.totalSeries && `${axes.color?.label}: showing the ${data.series.length} largest of ${data.totalSeries.toLocaleString("en-US")}.`,
          data.merged && `Several rows share the same spot, so they are combined (${MERGE_LABEL[axes.merge].toLowerCase()}).`,
        ].filter(Boolean).join(" ")}
      </p>
    </div>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: (readonly [string, string])[]; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      {label}
      <select className="field w-auto max-w-48 text-ink" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

/** 이름이 세로축에 놓인 가로 막대. */
function Bars({ axes, data }: { axes: Axes; data: ChartData }) {
  const limit = Math.max(...data.series.flatMap((item) => data.keys.map((key) => Math.abs(item.points.get(key) ?? 0))), 0) || 1;
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {axes.color ? data.series.map((item, index) => <Legend key={item.name} color={colorOf(index)}>{item.name}</Legend>) : <span className="text-muted">{data.valueLabel}</span>}
      </figcaption>
      <ul className={`text-sm ${axes.color ? "space-y-4" : "space-y-2"}`}>
        {data.keys.map((key) => (
          <li key={key} className="grid grid-cols-[minmax(4rem,9rem)_minmax(0,1fr)] items-center gap-3">
            <span className="truncate" title={key}>{key}</span>
            <div className="space-y-1">
              {data.series.map((item, index) => {
                const amount = item.points.get(key);
                return amount === undefined ? null : (
                  <div key={item.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                    <span className={`h-4 rounded-r ${amount < 0 ? "opacity-50" : ""}`} style={{ width: `${(100 * Math.abs(amount)) / limit}%`, background: colorOf(index) }} />
                    <span className="min-w-28 text-right tabular-nums">{amount.toLocaleString("en-US")}</span>
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** 값이 세로축에 놓인 선 또는 세로 막대. */
function Plot({ axes, data: { keys, series, valueLabel } }: { axes: Axes; data: ChartData }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const bar = axes.mark === "bar";
  const inner = width - 60 - 16;
  const names = keys.map((key) => (axes.axis.time ? key.slice(0, 10) : key.length > 9 ? `${key.slice(0, 8)}…` : key));
  // 이름이 서로 닿으면 기울이고, 시간과 숫자는 띄엄띄엄 적는다.
  const spaced = axes.axis.time || axes.axis.numeric;
  const tilted = !spaced && Math.max(...names.map((name) => name.length), 0) * 13 > inner / keys.length;
  const labelEvery = spaced ? Math.max(Math.ceil(keys.length / Math.max(Math.floor(width / 90), 2)), 1) : 1;
  const pad = { top: 14, right: 16, bottom: tilted ? 84 : 30, left: 60 };

  const all = series.flatMap((item) => keys.flatMap((key) => item.points.get(key) ?? []));
  const [low, high] = [Math.min(0, ...all), Math.max(0, ...all)];
  const step = niceStep((high - low || 1) / 4);
  const [bottom, top] = [Math.floor(low / step) * step, Math.max(Math.ceil(high / step) * step, step)];
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, index) => bottom + index * step);
  const band = inner / Math.max(keys.length, 1);
  const x = (index: number) => pad.left + (bar ? (index + 0.5) * band : (keys.length < 2 ? 0.5 : index / (keys.length - 1)) * inner);
  const y = (amount: number) => pad.top + ((top - amount) / (top - bottom)) * (HEIGHT - pad.top - pad.bottom);
  const barWidth = Math.min((band * 0.75) / series.length, 48);
  const shown = active !== null && active < keys.length ? active : null;
  const current = shown ?? (bar ? null : keys.length - 1);

  const pick = (clientX: number) => {
    const offset = clientX - box.current!.getBoundingClientRect().left - pad.left;
    const index = bar ? Math.floor(offset / band) : Math.round((offset / inner) * (keys.length - 1));
    setActive(Math.min(Math.max(index, 0), keys.length - 1));
  };

  return (
    <figure>
      <figcaption className="mb-2 flex min-h-6 flex-wrap gap-x-5 gap-y-1 text-sm">
        {current !== null && <span className="text-muted">{keys[current]}</span>}
        {series.map((item, index) => (
          <Legend key={item.name} color={colorOf(index)}>
            {item.name} {current !== null && <b className="tabular-nums">{item.points.get(keys[current])?.toLocaleString("en-US") ?? "—"}</b>}
          </Legend>
        ))}
      </figcaption>
      <div ref={box} onPointerMove={(event) => pick(event.clientX)} onPointerDown={(event) => pick(event.clientX)} onPointerLeave={() => setActive(null)}>
        <svg width={width} height={HEIGHT} role="img" aria-label={`${valueLabel} by ${axes.axis.label}`} className="block max-w-full text-[13px]">
          {bar && shown !== null && <rect x={x(shown) - band / 2} y={pad.top} width={band} height={HEIGHT - pad.top - pad.bottom} fill="var(--panel)" />}
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="var(--line)" />
              <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fill="var(--muted)">{formatCompact(tick)}</text>
            </g>
          ))}
          {names.map((name, index) => index % labelEvery === 0 && (tilted
            ? <text key={keys[index]} transform={`translate(${x(index) + 4} ${HEIGHT - pad.bottom + 16}) rotate(-40)`} textAnchor="end" fill="var(--muted)">{name}</text>
            : <text key={keys[index]} x={x(index)} y={HEIGHT - 8} textAnchor={index === 0 && !bar ? "start" : "middle"} fill="var(--muted)">{name}</text>
          ))}
          {!bar && shown !== null && <line x1={x(shown)} x2={x(shown)} y1={pad.top} y2={HEIGHT - pad.bottom} stroke="var(--muted)" />}
          {series.map((item, order) => {
            const points = keys.flatMap((key, index) => (item.points.has(key) ? [{ index, amount: item.points.get(key)! }] : []));
            if (bar) return points.map(({ index, amount }) => (
              <rect key={`${item.name}:${index}`} x={x(index) + (order - series.length / 2) * barWidth} y={Math.min(y(amount), y(0))}
                width={Math.max(barWidth - (barWidth > 4 ? 1 : 0), 0.5)} height={Math.abs(y(amount) - y(0))} fill={colorOf(order)} />
            ));
            const amount = current === null ? undefined : item.points.get(keys[current]);
            return (
              <g key={item.name}>
                <polyline points={points.map((point) => `${x(point.index)},${y(point.amount)}`).join(" ")} fill="none" stroke={colorOf(order)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {amount !== undefined && <circle cx={x(current!)} cy={y(amount)} r={5} fill={colorOf(order)} stroke="var(--page)" strokeWidth={2} />}
              </g>
            );
          })}
        </svg>
      </div>
    </figure>
  );
}

function Legend({ color, children }: { color: string; children: React.ReactNode }) {
  return <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: color }} />{children}</span>;
}

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((factor) => factor * power >= raw) ?? 10) * power;
}
