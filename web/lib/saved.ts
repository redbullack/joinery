import type { OutputColumn } from "./compile";
import type { Cell } from "./source";
import type { QuerySpec } from "./spec";
import type { Visibility } from "./visibility";

export type Viewer = { id: string; name: string };
export type QueryResult = { columns: OutputColumn[]; rows: Cell[][]; ms: number; ranAt: string; rowsRead?: number; cached?: boolean; local?: boolean };
export type SavedSummary = { id: string; title: string; visibility: Visibility; source: QuerySpec["source"]; tables: number; rows: number; owner: string; mine: boolean; updatedAt: string };
export type SavedQuery = { id: string; title: string; visibility: Visibility; owner: string; mine: boolean; spec: QuerySpec; result: QueryResult; updatedAt: string };
