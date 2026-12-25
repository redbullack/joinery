"use client";

import "@xyflow/react/dist/base.css";
import {
  Background, BackgroundVariant, BaseEdge, ConnectionMode, Controls, EdgeLabelRenderer, Handle, Position, ReactFlow, ReactFlowProvider,
  getSmoothStepPath, useReactFlow, type Connection, type Edge, type EdgeProps, type Node, type NodeProps,
} from "@xyflow/react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { nextId, removeTable, toggleColumn } from "@/lib/edit";
import { tableColor } from "@/lib/format";
import { isTime, type Catalog, type CatalogTable, type ColumnKind, type QuerySpec, type SpecJoin } from "@/lib/spec";

type CanvasProps = {
  spec: QuerySpec; catalog: Catalog; readOnly?: boolean; fitKey: string;
  onChange?: (change: (spec: QuerySpec) => QuerySpec) => void;
};
type TableNodeData = { table: CatalogTable; chosen: string[] };
type TableNodeType = Node<TableNodeData, "table">;
type JoinEdgeType = Edge<{ join: SpecJoin; fromLabel: string }, "join">;

const CanvasContext = createContext<Pick<CanvasProps, "onChange" | "readOnly">>({});
const KIND_LABEL: Record<ColumnKind, string> = { number: "number", text: "text", date: "date", datetime: "time" };
const NODE_TYPES = { table: TableNode };
const EDGE_TYPES = { join: JoinEdge };

export function Canvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasContext value={{ onChange: props.onChange, readOnly: props.readOnly }}>
        <Flow {...props} />
      </CanvasContext>
    </ReactFlowProvider>
  );
}

function Flow({ spec, catalog, readOnly = false, fitKey, onChange }: CanvasProps) {
  const { fitView } = useReactFlow();
  // 끄는 동안의 위치는 화면에만 두고, 놓았을 때 한 번만 구성에 반영한다.
  const [dragged, setDragged] = useState<Record<string, { x: number; y: number }>>({});
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});

  const nodes = useMemo<TableNodeType[]>(() => spec.tables.flatMap(({ id, name, x, y }) => {
    const table = catalog.tables.find((item) => item.name === name);
    if (!table) return [];
    return [{
      id, type: "table" as const, position: dragged[id] ?? { x, y }, measured: sizes[id], draggable: !readOnly,
      data: { table, chosen: spec.columns.filter((column) => column.table === id).map((column) => column.column) },
    }];
  }), [spec.tables, spec.columns, catalog, dragged, sizes, readOnly]);

  const edges = useMemo<JoinEdgeType[]>(() => spec.joins.flatMap((join) => {
    const from = nodes.find((node) => node.id === join.from.table);
    const to = nodes.find((node) => node.id === join.to.table);
    if (!from || !to) return [];
    const forward = from.position.x <= to.position.x; // 선이 노드를 가로지르지 않도록 가까운 쪽을 고른다.
    return [{
      id: join.id, type: "join" as const, source: from.id, target: to.id,
      sourceHandle: `${join.from.column}:${forward ? "right" : "left"}`, targetHandle: `${join.to.column}:${forward ? "left" : "right"}`,
      data: { join, fromLabel: from.data.table.label },
    }];
  }), [spec.joins, nodes]);

  useEffect(() => {
    const timer = setTimeout(() => fitView({ padding: 28, maxZoom: 1, duration: 200 }), 60);
    return () => clearTimeout(timer);
  }, [fitKey, fitView]);

  const describe = (nodeId: string | null, handle: string | null | undefined) => {
    const column = handle?.split(":")[0];
    const info = nodes.find((node) => node.id === nodeId)?.data.table.columns.find((item) => item.name === column);
    return info && nodeId ? { table: nodeId, column: info.name, group: isTime(info.kind) ? "time" : info.kind } : null;
  };
  const isValid = ({ source, sourceHandle, target, targetHandle }: Connection | Edge) => {
    const [from, to] = [describe(source, sourceHandle), describe(target, targetHandle)];
    return Boolean(from && to && from.table !== to.table && from.group === to.group);
  };
  const connect = ({ source, sourceHandle, target, targetHandle }: Connection) => {
    const [from, to] = [describe(source, sourceHandle), describe(target, targetHandle)];
    if (!from || !to) return;
    onChange?.((current) => {
      const same = current.joins.some((join) => [join.from, join.to].every((end) => [from, to].some((item) => item.table === end.table && item.column === end.column)));
      return same ? current : {
        ...current,
        joins: [...current.joins, { id: nextId("j", current.joins), type: "inner", from: { table: from.table, column: from.column }, to: { table: to.table, column: to.column } }],
      };
    });
  };

  return (
    <ReactFlow<TableNodeType, JoinEdgeType>
      nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} edgeTypes={EDGE_TYPES}
      connectionMode={ConnectionMode.Loose} nodesConnectable={!readOnly} isValidConnection={isValid} onConnect={connect}
      deleteKeyCode={null} minZoom={0.3} maxZoom={1.5} fitView fitViewOptions={{ padding: 28, maxZoom: 1 }}
      zoomOnScroll={!readOnly} preventScrolling={!readOnly}
      onNodesChange={(changes) => {
        for (const change of changes) {
          if (change.type === "position" && change.position) setDragged((current) => ({ ...current, [change.id]: change.position! }));
          if (change.type === "dimensions" && change.dimensions) setSizes((current) => ({ ...current, [change.id]: change.dimensions! }));
        }
      }}
      onNodeDragStop={(_, node) => {
        onChange?.((current) => ({ ...current, tables: current.tables.map((table) => (table.id === node.id ? { ...table, x: node.position.x, y: node.position.y } : table)) }));
        setDragged({});
      }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

function TableNode({ id, data: { table, chosen } }: NodeProps<TableNodeType>) {
  const { onChange, readOnly } = useContext(CanvasContext);
  const color = tableColor(id);
  return (
    <div className="w-56 rounded-lg border-2 bg-page text-sm shadow-sm" style={{ borderColor: color }}>
      <div className="flex items-center gap-2 rounded-t-md py-2 pr-1 pl-3" style={{ background: `color-mix(in oklab, ${color} 18%, var(--page))` }}>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{table.label}</span>
          <span className="block truncate font-mono text-xs text-muted">{table.name}, {table.rows.toLocaleString("en-US")} rows</span>
        </span>
        {!readOnly && (
          <button type="button" aria-label={`Remove ${table.label}`} onClick={() => onChange?.((spec) => removeTable(spec, id))}
            className="nodrag size-8 cursor-pointer rounded text-lg leading-none text-muted hover:bg-page hover:text-ink">×</button>
        )}
      </div>
      <ul className="py-1">
        {table.columns.map((column) => (
          <li key={column.name} className="relative">
            <Handle type="source" position={Position.Left} id={`${column.name}:left`} isConnectable={!readOnly} aria-label={`Link ${column.label} from the left`} />
            <label className={`nodrag flex items-center gap-2 px-3 py-1.5 ${readOnly ? "" : "cursor-pointer hover:bg-panel"}`}>
              <input type="checkbox" className="size-4 shrink-0" style={{ accentColor: color }} disabled={readOnly}
                checked={chosen.includes(column.name)} onChange={() => onChange?.((spec) => toggleColumn(spec, id, column.name))} />
              <span className="min-w-0 flex-1 truncate" title={column.name}>{column.label}</span>
              <span className="text-xs text-muted">{column.unique ? "unique " : ""}{KIND_LABEL[column.kind]}</span>
            </label>
            <Handle type="source" position={Position.Right} id={`${column.name}:right`} isConnectable={!readOnly} aria-label={`Link ${column.label} from the right`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function JoinEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<JoinEdgeType>) {
  const { onChange, readOnly } = useContext(CanvasContext);
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 8 });
  const isLeft = data!.join.type === "left";
  const label = isLeft ? `All ${data!.fromLabel}` : "Matches only";
  const toggle = () => onChange?.((spec) => ({ ...spec, joins: spec.joins.map((join) => (join.id === id ? { ...join, type: isLeft ? "inner" : "left" } : join)) }));
  const remove = () => onChange?.((spec) => ({ ...spec, joins: spec.joins.filter((join) => join.id !== id) }));
  return (
    <>
      <BaseEdge id={id} path={path} />
      <EdgeLabelRenderer>
        <div className="nodrag nopan pointer-events-auto absolute flex items-center rounded-full border border-ink bg-page text-xs"
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, zIndex: 10 }}>
          {readOnly ? <span className="px-2.5 py-1">{label}</span> : (
            <>
              <button type="button" onClick={toggle} title="Click to change how the tables are joined" className="cursor-pointer rounded-l-full py-1 pr-1 pl-2.5 hover:text-accent">{label}</button>
              <button type="button" onClick={remove} aria-label="Remove link" className="cursor-pointer rounded-r-full py-1 pr-2 pl-1 text-muted hover:text-ink">×</button>
            </>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
