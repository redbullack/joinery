import type { OutputColumn } from "@/lib/compile";
import { formatCell } from "@/lib/format";
import type { Cell } from "@/lib/source";

export function ResultGrid({ columns, rows }: { columns: OutputColumn[]; rows: Cell[][] }) {
  if (rows.length === 0) return <p className="py-10 text-center text-muted">No rows match the filters.</p>;
  return (
    <div className="relative max-h-[420px] overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-page text-muted shadow-[0_1px_0_var(--ink)]">
          <tr>
            {columns.map((column) => <th key={column.id} scope="col" className={`px-3 py-2 font-medium whitespace-nowrap ${column.numeric ? "text-right" : ""}`}>{column.label}</th>)}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-line hover:bg-panel">
              {row.map((cell, position) => <td key={position} className={`px-3 py-2 whitespace-nowrap ${columns[position].numeric ? "text-right" : ""}`}>{formatCell(cell)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
