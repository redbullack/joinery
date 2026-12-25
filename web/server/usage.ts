import { env } from "cloudflare:workers";
import { HttpError } from "./http-error";

/**
 * 모든 방문자가 함께 쓰는 하루 몫.
 * - rows_read: D1 무료 한도 500만 행 가운데 조회에 쓸 몫. 나머지는 로그인과 보관함에 남긴다.
 * - index_trials: 인덱스 시험은 Neon에 가장 부담이 큰 일이라 횟수를 정해 둔다.
 */
const DAILY = { rows_read: 4_000_000, index_trials: 300 };
type Usage = keyof typeof DAILY;

const today = () => new Date().toISOString().slice(0, 10); // D1의 한도와 같이 UTC 0시에 새로 시작한다.

export async function checkUsage(name: Usage) {
  const row = await env.SYSTEM_DB.prepare("SELECT amount FROM daily_usage WHERE day = ? AND name = ?").bind(today(), name).first<{ amount: number }>();
  if ((row?.amount ?? 0) >= DAILY[name]) throw new HttpError(503, "Today's free quota is used up. It resets at 00:00 UTC.");
}

export const addUsage = (name: Usage, amount: number) =>
  env.SYSTEM_DB.prepare("INSERT INTO daily_usage VALUES (?1, ?2, ?3) ON CONFLICT (day, name) DO UPDATE SET amount = amount + ?3").bind(today(), name, amount).run();
