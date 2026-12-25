import "server-only";
import { env, waitUntil } from "cloudflare:workers";
import { HttpError } from "@/lib/http-error";
import type { Cell, RunResult } from "@/lib/sources/types";
import type { Catalog, SourceId } from "@/lib/spec";
import { SAMPLE_CATALOGS } from "./sample";

/** 공개 버전에서 lib/sources를 대신한다. 실행계획과 인덱스 시험은 브라우저가 하므로(sandbox.ts) 여기에는 조회만 있다. */

const CACHE_SLOTS = 1000;
const MAX_CACHED_CHARS = 100_000;
/** 무료 한도 500만 행 가운데 조회에 쓸 몫. 나머지는 로그인과 보관함에 남긴다. */
const DAILY_ROWS = 4_000_000;

async function cacheKey(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return { key: btoa(String.fromCharCode(...bytes)), slot: ((bytes[0] << 16) | (bytes[1] << 8) | bytes[2]) % CACHE_SLOTS };
}

async function run(source: SourceId, sql: string, values: string[]): Promise<RunResult> {
  const { key, slot } = await cacheKey(JSON.stringify([source, sql, values]));
  const day = new Date().toISOString().slice(0, 10); // 한도는 UTC 0시에 새로 시작한다.
  const [cache, usage] = await env.APP_DB.batch([
    env.APP_DB.prepare("SELECT result FROM result_cache WHERE slot = ? AND key = ?").bind(slot, key),
    env.APP_DB.prepare("SELECT rows_read FROM daily_usage WHERE day = ?").bind(day),
  ]);
  const saved = cache.results[0]?.result as string | undefined;
  if (saved) return { ...(JSON.parse(saved) as RunResult), cached: true };
  if (Number(usage.results[0]?.rows_read ?? 0) >= DAILY_ROWS) throw new HttpError(503, "오늘 조회할 수 있는 양을 모두 썼습니다. 한국 시간 오전 9시에 다시 열립니다.");

  const db = source === "shop" ? env.SHOP_DB : env.SUPPORT_DB;
  const { results, meta } = await db.prepare(sql).bind(...values).all<Record<string, Cell>>();
  const result: RunResult = { rows: results.map((row) => Object.values(row)), ms: meta.duration, rowsRead: meta.rows_read };

  const text = JSON.stringify(result);
  const writes = [env.APP_DB.prepare("INSERT INTO daily_usage VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET rows_read = rows_read + ?2").bind(day, meta.rows_read)];
  if (text.length <= MAX_CACHED_CHARS) writes.push(env.APP_DB.prepare("INSERT OR REPLACE INTO result_cache VALUES (?, ?, ?)").bind(slot, key, text));
  waitUntil(env.APP_DB.batch(writes).catch((error) => console.error("조회 기록 실패", error)));
  return result;
}

export const getSource = (id: SourceId) => ({ run: (sql: string, values: string[]) => run(id, sql, values) });
export const getCatalog = async (id: SourceId): Promise<Catalog> => SAMPLE_CATALOGS[id];
export const getCatalogs = async () => [SAMPLE_CATALOGS.shop, SAMPLE_CATALOGS.support];
