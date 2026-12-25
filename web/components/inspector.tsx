"use client";

import { nextId, removeColumn } from "@/lib/edit";
import { tableColor } from "@/lib/format";
import {
  aggregatesFor, AGGREGATE_LABEL, BUCKETS, BUCKET_LABEL, isTime, MAX_ROWS, needsValue, operatorsFor, OPERATOR_LABEL,
  type Aggregate, type Bucket, type Catalog, type ColumnRef, type Operator, type QuerySpec, type SpecColumn, type SpecFilter,
} from "@/lib/spec";

type Props = { spec: QuerySpec; catalog: Catalog; onChange: (change: (spec: QuerySpec) => QuerySpec) => void };

const SORT_LABEL = { time: { desc: "최신 순", asc: "오래된 순" }, value: { desc: "큰 순", asc: "작은 순" } };

export function Inspector({ spec, catalog, onChange }: Props) {
  const tableOf = (id: string) => catalog.tables.find((table) => table.name === spec.tables.find((item) => item.id === id)?.name);
  const infoOf = (ref: ColumnRef) => tableOf(ref.table)?.columns.find((column) => column.name === ref.column);

  const editColumn = (id: string, change: Partial<SpecColumn>) =>
    onChange((current) => ({ ...current, columns: current.columns.map((column) => (column.id === id ? { ...column, ...change } : column)) }));
  const editFilter = (id: string, change: Partial<SpecFilter>) =>
    onChange((current) => ({ ...current, filters: current.filters.map((filter) => (filter.id === id ? { ...filter, ...change } : filter)) }));
  const moveUp = (index: number) =>
    onChange((current) => ({ ...current, columns: current.columns.toSpliced(index - 1, 2, current.columns[index], current.columns[index - 1]) }));
  const cycleSort = (id: string) =>
    onChange((current) => ({
      ...current,
      sort: current.sort?.column !== id ? { column: id, direction: "desc" } : current.sort.direction === "desc" ? { column: id, direction: "asc" } : null,
    }));

  const addFilter = (value: string) => {
    const [table, column] = value.split(".");
    const info = infoOf({ table, column });
    if (!info) return;
    onChange((current) => ({
      ...current,
      filters: [...current.filters, { id: nextId("f", current.filters), table, column, op: isTime(info.kind) ? "gte" : "eq", value: info.values?.[0] ?? "" }],
    }));
  };

  return (
    <div className="space-y-7 text-sm">
      <section>
        <h2 className="text-base font-semibold">보여줄 열</h2>
        {spec.columns.length === 0 && <p className="mt-2 text-muted">테이블 노드에서 열을 체크하면 여기에 나타납니다.</p>}
        <ul className="mt-2 space-y-2">
          {spec.columns.map((column, index) => {
            const info = infoOf(column);
            if (!info) return null;
            const sort = spec.sort?.column === column.id ? spec.sort.direction : null;
            const value = column.aggregate ?? column.bucket ?? "";
            return (
              <li key={column.id} className="rounded-md border border-line p-2">
                <div className="flex items-center gap-2">
                  <span className="size-3 shrink-0 rounded-sm" style={{ background: tableColor(column.table) }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{info.label}</span>
                  {index > 0 && <IconButton label={`${info.label} 앞으로 옮기기`} onClick={() => moveUp(index)}>↑</IconButton>}
                  <IconButton label={`${info.label} 빼기`} onClick={() => onChange((current) => removeColumn(current, column.id))}>×</IconButton>
                </div>
                <div className="mt-2 flex gap-2">
                  <select aria-label={`${info.label} 계산 방법`} className="field" value={value}
                    onChange={(event) => {
                      const next = event.target.value;
                      const bucket = BUCKETS.find((item) => item === next) as Bucket | undefined;
                      editColumn(column.id, { bucket, aggregate: bucket || !next ? undefined : (next as Aggregate) });
                    }}>
                    <option value="">그대로</option>
                    {isTime(info.kind) && BUCKETS.map((bucket) => <option key={bucket} value={bucket}>{BUCKET_LABEL[bucket]}</option>)}
                    {aggregatesFor(info.kind).map((aggregate) => <option key={aggregate} value={aggregate}>{AGGREGATE_LABEL[aggregate]}</option>)}
                  </select>
                  <button type="button" onClick={() => cycleSort(column.id)} className={`button shrink-0 ${sort ? "border-ink" : "text-muted"}`}>
                    {sort ? SORT_LABEL[isTime(info.kind) ? "time" : "value"][sort] : "정렬"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="text-base font-semibold">조건</h2>
        <ul className="mt-2 space-y-2">
          {spec.filters.map((filter) => {
            const info = infoOf(filter);
            if (!info) return null;
            return (
              <li key={filter.id} className="rounded-md border border-line p-2">
                <div className="flex items-center gap-2">
                  <span className="size-3 shrink-0 rounded-sm" style={{ background: tableColor(filter.table) }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{info.label}</span>
                  <IconButton label={`${info.label} 조건 지우기`} onClick={() => onChange((current) => ({ ...current, filters: current.filters.filter((item) => item.id !== filter.id) }))}>×</IconButton>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <select aria-label={`${info.label} 비교 방법`} className="field" value={filter.op} onChange={(event) => editFilter(filter.id, { op: event.target.value as Operator })}>
                    {operatorsFor(info.kind).map((op) => <option key={op} value={op}>{OPERATOR_LABEL[op]}</option>)}
                  </select>
                  {needsValue(filter.op) && (info.values && filter.op !== "contains" && filter.op !== "like" ? (
                    <select aria-label={`${info.label} 값`} className="field" value={filter.value} onChange={(event) => editFilter(filter.id, { value: event.target.value })}>
                      {!info.values.includes(filter.value) && <option value={filter.value}>{filter.value || "고르기"}</option>}
                      {info.values.map((value) => <option key={value}>{value}</option>)}
                    </select>
                  ) : (
                    <input aria-label={`${info.label} 값`} className="field" type={isTime(info.kind) ? "date" : "text"} inputMode={info.kind === "number" ? "decimal" : undefined}
                      value={filter.value} maxLength={200} placeholder={filter.op === "like" ? "예: 김%" : "값"} onChange={(event) => editFilter(filter.id, { value: event.target.value })} />
                  ))}
                </div>
                {filter.op === "like" && <p className="mt-2 text-xs text-muted">%는 여러 글자, _는 한 글자를 대신합니다.</p>}
              </li>
            );
          })}
        </ul>
        <select aria-label="조건 추가" className="field mt-2" value="" disabled={spec.tables.length === 0 || spec.filters.length >= 12} onChange={(event) => addFilter(event.target.value)}>
          <option value="">조건 추가</option>
          {spec.tables.map((node) => (
            <optgroup key={node.id} label={tableOf(node.id)?.label ?? node.name}>
              {tableOf(node.id)?.columns.map((column) => <option key={column.name} value={`${node.id}.${column.name}`}>{column.label}</option>)}
            </optgroup>
          ))}
        </select>
      </section>

      <section>
        <label className="flex items-center justify-between gap-3">
          <span className="text-base font-semibold">최대 행 수</span>
          <select className="field w-28" value={spec.limit} onChange={(event) => onChange((current) => ({ ...current, limit: Number(event.target.value) }))}>
            {[...new Set([5, 10, 20, 50, 100, 500, MAX_ROWS, spec.limit])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value.toLocaleString()}</option>)}
          </select>
        </label>
      </section>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return <button type="button" aria-label={label} onClick={onClick} className="size-7 shrink-0 cursor-pointer rounded text-muted hover:bg-panel hover:text-ink">{children}</button>;
}
