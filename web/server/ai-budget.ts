import { env } from "cloudflare:workers";
import { nextReset, pacificDay, type AiLimit } from "@/lib/ai-limit";
import { AiError, limitError } from "./ai";

/**
 * AI를 하루에 부를 수 있는 횟수. 한 사람이나 로그인하지 않은 방문자들이 무료 한도를 다 쓰지 못하게 나눈다. 값은 wrangler.jsonc의 AI_DAILY에서 정한다.
 * 인덱스 시험과 같은 daily_usage 테이블에 세되, 날짜는 Gemini의 한도와 같이 태평양 시간 자정에 바뀐다.
 */
/** 한 사람이 쓰는 IPv6 주소는 뒤쪽 절반이 자주 바뀌므로 앞쪽 절반만 본다. */
const network = (ip: string) => (ip.includes(":") ? [...ip.split("::")[0].split(":"), "0", "0", "0", "0"].slice(0, 4).join(":") : ip);

/** 누구인지는 몰라도 같은 사람인지는 알 수 있는 값. IP와 사용자 번호를 그대로 남기지 않는다. */
async function anonymize(id: string) {
  const encode = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey("raw", encode(env.BETTER_AUTH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encode(`ai-usage:${id}`)));
  return btoa(String.fromCharCode(...bytes.slice(0, 12)));
}

/** 관련된 몫을 모두 하나씩 쓴다. 하나라도 남지 않았으면 아무것도 줄이지 않는다. 한 문장이라 동시에 요청해도 넘지 않는다. */
const SPEND = `INSERT INTO daily_usage (day, name, amount)
  SELECT ?1, key, 1 FROM json_each(?2)
  WHERE NOT EXISTS (SELECT 1 FROM json_each(?2) AS quota JOIN daily_usage AS used ON used.day = ?1 AND used.name = quota.key WHERE used.amount >= quota.value)
  ON CONFLICT (day, name) DO UPDATE SET amount = amount + 1 RETURNING name`;
const EXHAUSTED = "SELECT quota.key AS name FROM json_each(?2) AS quota JOIN daily_usage AS used ON used.day = ?1 AND used.name = quota.key WHERE used.amount >= quota.value";

async function quotasFor(request: Request, viewerId?: string) {
  const { total, guests, member, guest } = env.AI_DAILY;
  const person = `ai:${await anonymize(viewerId ? `user ${viewerId}` : `ip ${network(request.headers.get("cf-connecting-ip") ?? "local")}`)}`;
  return JSON.stringify({ ai: total, ...(!viewerId && { "ai:guests": guests }), [person]: viewerId ? member : guest });
}

async function findExhausted(day: string, quotas: string, viewerId?: string): Promise<AiLimit | null> {
  const { results } = await env.SYSTEM_DB.prepare(EXHAUSTED).bind(day, quotas).all<{ name: string }>();
  if (results.length === 0) return null;
  const names = results.map(({ name }) => name);
  if (names.includes("ai")) return { reason: "site", resetsAt: nextReset() };
  return { reason: names.includes("ai:guests") ? "visitors" : "you", resetsAt: nextReset(), ...(!viewerId && { canSignIn: true }) };
}

/** 횟수를 쓰지 않고 지금 막혀 있는지만 본다. 화면을 열 때 미리 알리는 용도라, 확인하지 못하면 막히지 않은 것으로 본다. */
export async function checkAi(request: Request, viewerId?: string): Promise<AiLimit | null> {
  try {
    return await findExhausted(pacificDay(), await quotasFor(request, viewerId), viewerId);
  } catch (error) { console.error("AI 횟수 확인 실패", error); return null; }
}

export async function spendAi(request: Request, viewerId?: string) {
  let limit: AiLimit | null;
  try {
    const [day, quotas] = [pacificDay(), await quotasFor(request, viewerId)];
    const [, taken] = await env.SYSTEM_DB.batch([
      env.SYSTEM_DB.prepare("DELETE FROM daily_usage WHERE day < date('now', '-2 days')"),
      env.SYSTEM_DB.prepare(SPEND).bind(day, quotas),
    ]);
    if (taken.results.length > 0) return;
    limit = await findExhausted(day, quotas, viewerId);
  } catch (error) {
    console.error("AI 횟수 확인 실패", error);
    throw new AiError("AI usage could not be checked."); // 셀 수 없으면 부르지 않는다. 규칙이 대신한다.
  }
  throw limitError(limit ?? { reason: "site" });
}
