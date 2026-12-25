"use client";

import { outputLabel } from "@/lib/compile";
import { addCalculation, moveItem, nextId, removeColumn, setGrouped } from "@/lib/edit";
import { tableColor } from "@/lib/format";
import {
  aggregatesFor, AGGREGATES, AGGREGATE_SQL, BUCKETS, BUCKET_LABEL, isGrouped, isTime, MAX_ROWS, needsValue, operatorsFor, OPERATOR_LABEL,
  type Catalog, type ColumnRef, type Operator, type QuerySpec, type SpecColumn, type SpecFilter, type SpecSort,
} from "@/lib/spec";
import { SortableList } from "./sortable-list";

const LIKE_EXAMPLE = { text: "e.g. Cord%", number: "e.g. 10%", time: "e.g. 2026-02%" };

type Props = { spec: QuerySpec; catalog: Catalog; onChange: (change: (spec: QuerySpec) => QuerySpec) => void };

export function Inspector({ spec, catalog, onChange }: Props) {
  const tableOf = (id: string) => catalog.tables.find((table) => table.name === spec.tables.find((item) => item.id === id)?.name);
  const infoOf = (ref: ColumnRef) => tableOf(ref.table)?.columns.find((column) => column.name === ref.column);

  const editFilter = (id: string, change: Partial<SpecFilter>) =>
    onChange((current) => ({ ...current, filters: current.filters.map((filter) => (filter.id === id ? { ...filter, ...change } : filter)) }));
  const editSort = (update: (sort: SpecSort[]) => SpecSort[]) => onChange((current) => ({ ...current, sort: update(current.sort) }));
  const grouped = isGrouped(spec);
  const named = (column: SpecColumn) => { const info = infoOf(column); return info ? outputLabel(column, info) : column.column; };
  const keys = spec.columns.filter((column) => !column.aggregate);
  const unsorted = spec.columns.filter((column) => !spec.sort.some((item) => item.column === column.id));
  const addSort = (id: string) => {
    const column = spec.columns.find((item) => item.id === id);
    if (column) editSort((sort) => [...sort, { column: id, direction: column.aggregate ? "desc" : "asc" }]); // 집계한 값은 큰 것부터 보는 일이 많다.
  };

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
        <h2 className="text-base font-semibold">Columns</h2>
        {spec.columns.length === 0 && <p className="mt-2 text-muted">Columns you check on a table node appear here.</p>}
        <label className="mt-2 flex cursor-pointer items-center gap-2.5 rounded-md bg-panel px-3 py-2.5">
          <input type="checkbox" role="switch" className="peer sr-only" checked={grouped} disabled={spec.columns.length === 0}
            onChange={(event) => { const on = event.target.checked; onChange((current) => setGrouped(current, on, infoOf)); }} />
          <span aria-hidden className="relative h-5 w-9 shrink-0 rounded-full bg-muted transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-page after:transition-transform peer-checked:bg-accent peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:opacity-45" />
          <span className="font-mono text-xs font-semibold">GROUP BY</span>
        </label>
        {spec.columns.length > 0 && (
          <p className="mt-2 text-xs text-muted">
            {!grouped ? "Turn on to use COUNT, SUM, AVG, MIN, and MAX."
              : keys.length === 0 ? "Every column is calculated, so the result is one row."
              : `One row for each ${keys.map(named).join(" + ")}.`}
          </p>
        )}
        <SortableList items={spec.columns} labelOf={named} onMove={(from, to) => onChange((current) => ({ ...current, columns: moveItem(current.columns, from, to) }))}>
          {(column, _, handle) => {
            const info = infoOf(column);
            if (!info) return null;
            const buckets = isTime(info.kind) ? BUCKETS : [];
            return (
              <>
                <div className="flex items-center gap-1.5">
                  {handle}
                  <span className="size-3 shrink-0 rounded-sm" style={{ background: tableColor(column.table) }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{info.label}</span>
                  <IconButton label={`Remove ${info.label}`} onClick={() => onChange((current) => removeColumn(current, column.id))}>×</IconButton>
                </div>
                {(grouped || buckets.length > 0) && (
                  <select aria-label={`How to show ${info.label}`} className="field mt-2" value={column.aggregate ?? column.bucket ?? ""}
                    onChange={(event) => {
                      const next = event.target.value;
                      const bucket = BUCKETS.find((item) => item === next);
                      // 집계를 모두 빼도 GROUP BY가 저절로 꺼지지 않게 함께 적는다.
                      onChange((current) => ({
                        ...current, grouped: isGrouped(current),
                        columns: current.columns.map((item) => (item.id === column.id ? { ...item, bucket, aggregate: AGGREGATES.find((aggregate) => aggregate === next) } : item)),
                      }));
                    }}>
                    <option value="">{grouped ? "GROUP BY" : "As is"}</option>
                    {buckets.map((bucket) => <option key={bucket} value={bucket}>{grouped ? `GROUP BY ${BUCKET_LABEL[bucket].toLowerCase()}` : BUCKET_LABEL[bucket]}</option>)}
                    {grouped && aggregatesFor(info.kind).map((aggregate) => <option key={aggregate} value={aggregate}>{AGGREGATE_SQL[aggregate]}</option>)}
                  </select>
                )}
              </>
            );
          }}
        </SortableList>
        {grouped && (
          <select aria-label="Add a calculation" className="field mt-2" value="" disabled={spec.columns.length >= 20}
            onChange={(event) => {
              const [table, column] = event.target.value.split(".");
              const info = infoOf({ table, column });
              if (info) onChange((current) => addCalculation(current, table, info));
            }}>
            <option value="">Add a calculation</option>
            <ColumnOptions spec={spec} catalog={catalog} />
          </select>
        )}
      </section>

      <section>
        <h2 className="text-base font-semibold">Sort</h2>
        {spec.sort.length > 1 && <p className="mt-1 text-xs text-muted">Sorted from the top down. Drag to change the priority.</p>}
        <SortableList items={spec.sort.map((item) => ({ ...item, id: item.column }))} labelOf={({ column }) => named(spec.columns.find((item) => item.id === column)!)} onMove={(from, to) => editSort((sort) => moveItem(sort, from, to))}>
          {({ column: id, direction }, index, handle) => {
            const label = named(spec.columns.find((item) => item.id === id)!);
            return (
              <div className="flex items-center gap-1.5">
                {handle}
                <span className="w-4 shrink-0 text-center font-semibold tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1 font-medium wrap-break-word">{label}</span>
                <button type="button" aria-label={`Sort ${label}: ${direction === "asc" ? "ascending" : "descending"}. Click to reverse`} className="h-7 shrink-0 cursor-pointer rounded border border-line px-2 font-mono text-xs hover:border-ink"
                  onClick={() => editSort((sort) => sort.map((item) => (item.column === id ? { ...item, direction: direction === "asc" ? "desc" : "asc" } : item)))}>{direction === "asc" ? "ASC ↑" : "DESC ↓"}</button>
                <IconButton label={`Stop sorting by ${label}`} onClick={() => editSort((sort) => sort.filter((item) => item.column !== id))}>×</IconButton>
              </div>
            );
          }}
        </SortableList>
        <select aria-label="Add a sort column" className="field mt-2" value="" disabled={unsorted.length === 0} onChange={(event) => addSort(event.target.value)}>
          <option value="">Add a sort column</option>
          {unsorted.map((column) => <option key={column.id} value={column.id}>{named(column)}</option>)}
        </select>
      </section>

      <section>
        <h2 className="text-base font-semibold">Filters</h2>
        <ul className="mt-2 space-y-2">
          {spec.filters.map((filter) => {
            const info = infoOf(filter);
            if (!info) return null;
            return (
              <li key={filter.id} className="rounded-md border border-line p-2">
                <div className="flex items-center gap-2">
                  <span className="size-3 shrink-0 rounded-sm" style={{ background: tableColor(filter.table) }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{info.label}</span>
                  <IconButton label={`Remove the ${info.label} filter`} onClick={() => onChange((current) => ({ ...current, filters: current.filters.filter((item) => item.id !== filter.id) }))}>×</IconButton>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <select aria-label={`${info.label} condition`} className="field" value={filter.op} onChange={(event) => editFilter(filter.id, { op: event.target.value as Operator })}>
                    {operatorsFor(info.kind).map((op) => <option key={op} value={op}>{OPERATOR_LABEL[op]}</option>)}
                  </select>
                  {needsValue(filter.op) && (info.values && filter.op !== "contains" && filter.op !== "like" ? (
                    <select aria-label={`${info.label} value`} className="field" value={filter.value} onChange={(event) => editFilter(filter.id, { value: event.target.value })}>
                      {!info.values.includes(filter.value) && <option value={filter.value}>{filter.value || "Choose"}</option>}
                      {info.values.map((value) => <option key={value}>{value}</option>)}
                    </select>
                  ) : (
                    <input aria-label={`${info.label} value`} className="field" type={isTime(info.kind) && filter.op !== "like" ? "date" : "text"} inputMode={info.kind === "number" && filter.op !== "like" ? "decimal" : undefined}
                      value={filter.value} maxLength={200} placeholder={filter.op === "like" ? LIKE_EXAMPLE[isTime(info.kind) ? "time" : info.kind === "number" ? "number" : "text"] : "Value"} onChange={(event) => editFilter(filter.id, { value: event.target.value })} />
                  ))}
                </div>
                {filter.op === "like" && <p className="mt-2 text-xs text-muted">% matches any characters, _ matches exactly one.</p>}
                {filter.op === "contains" && <p className="mt-2 text-xs text-muted">Finds the text anywhere in the value. No need to type %.</p>}
              </li>
            );
          })}
        </ul>
        <select aria-label="Add a filter" className="field mt-2" value="" disabled={spec.tables.length === 0 || spec.filters.length >= 12} onChange={(event) => addFilter(event.target.value)}>
          <option value="">Add a filter</option>
          <ColumnOptions spec={spec} catalog={catalog} />
        </select>
      </section>

      <section>
        <label className="flex items-center justify-between gap-3">
          <span className="text-base font-semibold">Row limit</span>
          <select className="field w-28" value={spec.limit} onChange={(event) => onChange((current) => ({ ...current, limit: Number(event.target.value) }))}>
            {[...new Set([5, 10, 20, 50, 100, 500, MAX_ROWS, spec.limit])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value.toLocaleString("en-US")}</option>)}
          </select>
        </label>
      </section>
    </div>
  );
}

/** 놓인 테이블의 열을 테이블별로 묶은 선택지. */
function ColumnOptions({ spec, catalog }: Pick<Props, "spec" | "catalog">) {
  return spec.tables.map((node) => {
    const table = catalog.tables.find((item) => item.name === node.name);
    return (
      <optgroup key={node.id} label={table?.label ?? node.name}>
        {table?.columns.map((column) => <option key={column.name} value={`${node.id}.${column.name}`}>{column.label}</option>)}
      </optgroup>
    );
  });
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return <button type="button" aria-label={label} onClick={onClick} className="size-7 shrink-0 cursor-pointer rounded text-muted hover:bg-panel hover:text-ink">{children}</button>;
}
