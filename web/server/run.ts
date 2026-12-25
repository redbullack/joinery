import { env, waitUntil } from "cloudflare:workers";
import { compile } from "@/lib/compile";
import { CATALOGS } from "@/lib/sample";
import type { QueryResult } from "@/lib/saved";
import type { Cell, RunResult } from "@/lib/source";
import { fromSqlite, type Plan, type SqliteStep } from "@/lib/plan";
import { rowsIn, type QuerySpec } from "@/lib/spec";
import { runPostgres } from "./postgres";
import { addUsage, checkUsage } from "./usage";

const CACHE_SLOTS = 1000;
const MAX_CACHED_CHARS = 100_000;

async function cacheKey(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return { key: btoa(String.fromCharCode(...bytes)), slot: ((bytes[0] << 16) | (bytes[1] << 8) | bytes[2]) % CACHE_SLOTS };
}

async function runD1(sql: string, values: string[]): Promise<RunResult> {
  await checkUsage("rows_read");
  const { results, meta } = await env.SAMPLE_DB.prepare(sql).bind(...values).all<Record<string, Cell>>();
  waitUntil(addUsage("rows_read", meta.rows_read).catch((error) => console.error("사용량 기록 실패", error)));
  return { rows: results.map((row) => Object.values(row)), ms: meta.duration, rowsRead: meta.rows_read };
}

/** 예제 데이터는 바뀌지 않으므로 같은 쿼리는 저장해 둔 결과를 다시 쓴다. 저장소(D1)가 멈춰도 PostgreSQL 조회는 계속된다. */
export async function runSpec(spec: QuerySpec): Promise<QueryResult> {
  const { sql, values, output } = compile(spec, CATALOGS[spec.source]);
  const { key, slot } = await cacheKey(JSON.stringify([spec.source, sql, values]));
  const saved = await env.SYSTEM_DB.prepare("SELECT result FROM result_cache WHERE slot = ? AND key = ?").bind(slot, key).first<{ result: string }>().catch(() => null);
  const result = saved ? (JSON.parse(saved.result) as RunResult) : await (spec.source === "neon" ? runPostgres : runD1)(sql, values);
  if (!saved) {
    const text = JSON.stringify(result);
    if (text.length <= MAX_CACHED_CHARS)
      waitUntil(env.SYSTEM_DB.prepare("INSERT OR REPLACE INTO result_cache VALUES (?, ?, ?)").bind(slot, key, text).run().catch((error) => console.error("결과 저장 실패", error)));
  }
  return { ...result, columns: output, ranAt: new Date().toISOString(), ...(saved && { cached: true }) };
}

/** D1이 실제로 고른 실행계획. 계획만 묻는 것이라 읽기 한도를 쓰지 않는다. 시간은 모르므로 0으로 둔다. */
export async function explainD1(spec: QuerySpec): Promise<Plan> {
  const { sql, values } = compile(spec, CATALOGS.d1);
  const { results } = await env.SAMPLE_DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...values).all<SqliteStep>();
  return fromSqlite(results, 0, rowsIn(spec, CATALOGS.d1));
}
