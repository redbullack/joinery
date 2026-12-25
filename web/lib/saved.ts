import "server-only";
import { appDb } from "./app-db";
import type { OutputColumn } from "./compile";
import type { Cell } from "./sources/types";
import type { QuerySpec } from "./spec";
import type { Visibility } from "./visibility";

export type QueryResult = { columns: OutputColumn[]; rows: Cell[][]; ms: number; ranAt: string; rowsRead?: number; cached?: boolean; local?: boolean };
export type SavedSummary = { id: string; title: string; visibility: Visibility; source: QuerySpec["source"]; tables: number; rows: number; owner: string; mine: boolean; updatedAt: string };
export type SavedQuery = { id: string; title: string; visibility: Visibility; owner: string; mine: boolean; spec: QuerySpec; result: QueryResult; updatedAt: string };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const SUMMARY = `
  SELECT q.id, q.title, q.visibility, q.spec->>'source' AS source, jsonb_array_length(q.spec->'tables') AS tables,
         jsonb_array_length(q.result->'rows') AS rows, u.name AS owner, q.owner_id IS NOT DISTINCT FROM $1 AS mine,
         to_char(q.updated_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') AS "updatedAt"
    FROM saved_query q JOIN "user" u ON u.id = q.owner_id`;

export const listMine = async (viewerId: string) =>
  (await appDb().query<SavedSummary>(`${SUMMARY} WHERE q.owner_id = $1 ORDER BY q.updated_at DESC LIMIT 100`, [viewerId])).rows;

export const listPublic = async (viewerId: string | null) =>
  (await appDb().query<SavedSummary>(`${SUMMARY} WHERE q.visibility = 'public' ORDER BY q.updated_at DESC LIMIT 100`, [viewerId])).rows;

/** 볼 수 있는 사람만 읽는다. 권한이 없을 때와 없는 글일 때를 구분하지 않아 존재 여부를 알 수 없다. */
export async function getSaved(id: string, viewerId: string | null): Promise<SavedQuery | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await appDb().query<SavedQuery>(
    `SELECT q.id, q.title, q.visibility, q.spec, q.result, u.name AS owner, q.owner_id IS NOT DISTINCT FROM $2 AS mine,
            to_char(q.updated_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') AS "updatedAt"
       FROM saved_query q JOIN "user" u ON u.id = q.owner_id
      WHERE q.id = $1 AND (q.visibility <> 'private' OR q.owner_id = $2)`,
    [id, viewerId],
  );
  return rows[0] ?? null;
}

export async function createSaved(ownerId: string, title: string, visibility: Visibility, spec: QuerySpec, result: QueryResult) {
  const { rows } = await appDb().query<{ id: string }>(
    "INSERT INTO saved_query (owner_id, title, visibility, spec, result) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [ownerId, title, visibility, JSON.stringify(spec), JSON.stringify(result)],
  );
  return rows[0].id;
}

/** 소유자의 글만 바뀐다. 바뀐 글이 없으면 false다. */
export async function updateSaved(id: string, ownerId: string, change: { title?: string; visibility?: Visibility; spec?: QuerySpec; result?: QueryResult }) {
  if (!UUID.test(id)) return false;
  const { rowCount } = await appDb().query(
    `UPDATE saved_query
        SET title = coalesce($3, title), visibility = coalesce($4, visibility),
            spec = coalesce($5, spec), result = coalesce($6, result), updated_at = now()
      WHERE id = $1 AND owner_id = $2`,
    [id, ownerId, change.title ?? null, change.visibility ?? null, change.spec ? JSON.stringify(change.spec) : null, change.result ? JSON.stringify(change.result) : null],
  );
  return rowCount === 1;
}

export async function deleteSaved(id: string, ownerId: string) {
  if (!UUID.test(id)) return false;
  return (await appDb().query("DELETE FROM saved_query WHERE id = $1 AND owner_id = $2", [id, ownerId])).rowCount === 1;
}
