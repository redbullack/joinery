"use client";

import { useEffect, useRef, useState } from "react";
import type { OutputColumn } from "@/lib/compile";
import { formatCell, formatCompact } from "@/lib/format";
import type { Cell } from "@/lib/sources/types";

const MAX_BARS = 30;
const MAX_SERIES = 5;
const HEIGHT = 300;
const PAD = { top: 14, right: 16, bottom: 30, left: 60 };

type Props = { columns: OutputColumn[]; rows: Cell[][] };

/** 결과의 모양을 보고 차트를 고른다. 날짜가 있으면 선, 없으면 가로 막대로 그린다. */
export function ResultChart({ columns, rows }: Props) {
  const measures = columns.map((column, index) => ({ ...column, index })).filter((column) => column.numeric);
  const dimensions = columns.map((column, index) => ({ ...column, index })).filter((column) => !column.numeric);
  const [chosen, setChosen] = useState<string | null>(null);
  const measure = measures.find((column) => column.id === chosen) ?? measures[0];
  const time = dimensions.find((column) => column.time);
  const category = dimensions.find((column) => !column.time);

  if (!measure || dimensions.length === 0)
    return <p className="py-10 text-center text-muted">차트에는 기준이 되는 열과 숫자 열이 하나씩 필요합니다.</p>;

  return (
    <div>
      {measures.length > 1 && (
        <label className="mb-3 flex w-fit items-center gap-2 text-sm text-muted">
          값
          <select className="field w-auto text-ink" value={measure.id} onChange={(event) => setChosen(event.target.value)}>
            {measures.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}
          </select>
        </label>
      )}
      {time
        ? <Lines rows={rows} time={time.index} series={category?.index ?? null} value={measure.index} label={measure.label} />
        : <Bars rows={rows} labels={dimensions.map((column) => column.index)} value={measure.index} label={measure.label} />}
    </div>
  );
}

function Bars({ rows, labels, value, label }: { rows: Cell[][]; labels: number[]; value: number; label: string }) {
  const shown = rows.slice(0, MAX_BARS).map((row) => ({ name: labels.map((index) => formatCell(row[index])).join(", "), amount: Number(row[value] ?? 0) }));
  const limit = Math.max(...shown.map((bar) => Math.abs(bar.amount)), 0) || 1;
  return (
    <figure>
      <figcaption className="mb-3 text-sm text-muted">{label}{rows.length > MAX_BARS && `, ${rows.length.toLocaleString()}개 가운데 앞의 ${MAX_BARS}개`}</figcaption>
      <ul className="space-y-2 text-sm">
        {shown.map((bar, index) => (
          <li key={index} className="grid grid-cols-[minmax(4rem,9rem)_minmax(0,1fr)_auto] items-center gap-3">
            <span className="truncate" title={bar.name}>{bar.name}</span>
            <span className={`h-4 rounded-r ${bar.amount < 0 ? "opacity-50" : ""}`} style={{ width: `${(100 * Math.abs(bar.amount)) / limit}%`, background: "var(--c1)" }} />
            <span className="text-right tabular-nums">{bar.amount.toLocaleString("ko-KR")}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function Lines({ rows, time, series, value, label }: { rows: Cell[][]; time: number; series: number | null; value: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const times = [...new Set(rows.map((row) => String(row[time] ?? "")))].filter(Boolean).sort();
  const totals = new Map<string, number>();
  for (const row of rows) {
    const name = series === null ? label : formatCell(row[series]);
    totals.set(name, (totals.get(name) ?? 0) + Math.abs(Number(row[value] ?? 0)));
  }
  const names = [...totals].sort((a, b) => b[1] - a[1]).slice(0, MAX_SERIES).map(([name]) => name);
  const lines = names.map((name, index) => {
    const points = new Map<string, number>();
    for (const row of rows) if ((series === null || formatCell(row[series]) === name) && row[value] !== null) points.set(String(row[time]), Number(row[value]));
    return { name, color: `var(--c${index + 1})`, points };
  });

  const all = lines.flatMap((line) => [...line.points.values()]);
  const [low, high] = [Math.min(0, ...all), Math.max(0, ...all)];
  const step = niceStep((high - low || 1) / 4);
  const [bottom, top] = [Math.floor(low / step) * step, Math.max(Math.ceil(high / step) * step, step)];
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, index) => bottom + index * step);
  const x = (index: number) => PAD.left + (times.length < 2 ? 0.5 : index / (times.length - 1)) * (width - PAD.left - PAD.right);
  const y = (amount: number) => PAD.top + ((top - amount) / (top - bottom)) * (HEIGHT - PAD.top - PAD.bottom);
  const current = active ?? times.length - 1;
  const labelEvery = Math.max(Math.ceil(times.length / Math.max(Math.floor(width / 90), 2)), 1);

  const pick = (clientX: number) => {
    const ratio = (clientX - box.current!.getBoundingClientRect().left - PAD.left) / (width - PAD.left - PAD.right);
    setActive(Math.min(Math.max(Math.round(ratio * (times.length - 1)), 0), times.length - 1));
  };

  return (
    <figure>
      <figcaption className="mb-2 flex min-h-6 flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="text-muted">{times[current]}</span>
        {lines.map((line) => (
          <span key={line.name} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4" style={{ background: line.color }} />
            {line.name} <b className="tabular-nums">{line.points.get(times[current])?.toLocaleString("ko-KR") ?? "—"}</b>
          </span>
        ))}
        {totals.size > MAX_SERIES && <span className="text-muted">{totals.size}개 가운데 큰 {MAX_SERIES}개</span>}
      </figcaption>
      <div ref={box} onPointerMove={(event) => pick(event.clientX)} onPointerDown={(event) => pick(event.clientX)} onPointerLeave={() => setActive(null)}>
        <svg width={width} height={HEIGHT} role="img" aria-label={`${label} 추이`} className="block max-w-full text-[13px]">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--line)" />
              <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" fill="var(--muted)">{formatCompact(tick)}</text>
            </g>
          ))}
          {times.map((item, index) => index % labelEvery === 0 && (
            <text key={item} x={x(index)} y={HEIGHT - 8} textAnchor={index === 0 ? "start" : "middle"} fill="var(--muted)">{item.slice(0, 10)}</text>
          ))}
          {active !== null && <line x1={x(current)} x2={x(current)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--muted)" />}
          {lines.map((line) => {
            const points = times.flatMap((item, index) => (line.points.has(item) ? [[x(index), y(line.points.get(item)!)] as const] : []));
            const amount = line.points.get(times[current]);
            return (
              <g key={line.name}>
                <polyline points={points.map((point) => point.join()).join(" ")} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {amount !== undefined && <circle cx={x(current)} cy={y(amount)} r={5} fill={line.color} stroke="var(--page)" strokeWidth={2} />}
              </g>
            );
          })}
        </svg>
      </div>
    </figure>
  );
}

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((factor) => factor * power >= raw) ?? 10) * power;
}
