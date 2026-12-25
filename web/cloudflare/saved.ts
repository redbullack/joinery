import "server-only";
import { env } from "cloudflare:workers";
import { HttpError } from "@/lib/http-error";
import type { QueryResult, SavedQuery, SavedSummary } from "@/lib/saved";
import type { QuerySpec } from "@/lib/spec";
import type { Visibility } from "@/lib/visibility";

/** 공개 버전에서 lib/saved를 대신한다. 권한 규칙은 같고 SQL만 SQLite 문법이다. */

const MAX_SAVED = 100;
const UPDATED_AT = `strftime('%Y-%m-%d %H:%M', q.updated_at, '+9 hours') AS "updatedAt"`;

const SUMMARY = `
  SELECT q.id, q.title, q.visibility, q.spec->>'source' AS source, json_array_length(q.spec, '$.tables') AS tables,
         json_array_length(q.result, '$.rows') AS rows, u.name AS owner, q.owner_id IS ?1 AS mine, ${UPDATED_AT}
    FROM saved_query q JOIN "user" u ON u.id = q.owner_id`;

const list = async (where: string, viewerId: string | null) => {
  const { results } = await env.APP_DB.prepare(`${SUMMARY} WHERE ${where} ORDER BY q.updated_at DESC LIMIT 100`).bind(viewerId).all<Omit<SavedSummary, "mine"> & { mine: number }>();
  return results.map((row): SavedSummary => ({ ...row, mine: row.mine === 1 }));
};
export const listMine = (viewerId: string) => list("q.owner_id = ?1", viewerId);
export const listPublic = (viewerId: string | null) => list("q.visibility = 'public'", viewerId);

/** 볼 수 있는 사람만 읽는다. 권한이 없을 때와 없는 글일 때를 구분하지 않아 존재 여부를 알 수 없다. */
export async function getSaved(id: string, viewerId: string | null): Promise<SavedQuery | null> {
  const row = await env.APP_DB.prepare(`
    SELECT q.id, q.title, q.visibility, q.spec, q.result, u.name AS owner, q.owner_id IS ?2 AS mine, ${UPDATED_AT}
      FROM saved_query q JOIN "user" u ON u.id = q.owner_id
     WHERE q.id = ?1 AND (q.visibility <> 'private' OR q.owner_id = ?2)`,
  ).bind(id, viewerId).first<Omit<SavedQuery, "spec" | "result" | "mine"> & { spec: string; result: string; mine: number }>();
  return row && { ...row, mine: row.mine === 1, spec: JSON.parse(row.spec) as QuerySpec, result: JSON.parse(row.result) as QueryResult };
}

export async function createSaved(ownerId: string, title: string, visibility: Visibility, spec: QuerySpec, result: QueryResult) {
  const id = crypto.randomUUID();
  const { meta } = await env.APP_DB.prepare(`
    INSERT INTO saved_query (id, owner_id, title, visibility, spec, result)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT count(*) FROM saved_query WHERE owner_id = ?2) < ${MAX_SAVED}`,
  ).bind(id, ownerId, title, visibility, JSON.stringify(spec), JSON.stringify(result)).run();
  if (meta.changes === 0) throw new HttpError(409, `쿼리는 ${MAX_SAVED}개까지 저장할 수 있습니다. 쓰지 않는 쿼리를 지워 주세요.`);
  return id;
}

/** 소유자의 글만 바뀐다. 바뀐 글이 없으면 false다. */
export async function updateSaved(id: string, ownerId: string, change: { title?: string; visibility?: Visibility; spec?: QuerySpec; result?: QueryResult }) {
  const { meta } = await env.APP_DB.prepare(`
    UPDATE saved_query
       SET title = coalesce(?3, title), visibility = coalesce(?4, visibility),
           spec = coalesce(?5, spec), result = coalesce(?6, result), updated_at = CURRENT_TIMESTAMP
     WHERE id = ?1 AND owner_id = ?2`,
  ).bind(id, ownerId, change.title ?? null, change.visibility ?? null, change.spec ? JSON.stringify(change.spec) : null, change.result ? JSON.stringify(change.result) : null).run();
  return meta.changes > 0;
}

export const deleteSaved = async (id: string, ownerId: string) =>
  (await env.APP_DB.prepare("DELETE FROM saved_query WHERE id = ? AND owner_id = ?").bind(id, ownerId).run()).meta.changes > 0;
