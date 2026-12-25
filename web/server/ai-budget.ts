import { env } from "cloudflare:workers";
import { AiError } from "./ai";

/**
 * AI를 하루에 부를 수 있는 횟수. 한 사람이나 로그인하지 않은 방문자들이 무료 한도를 다 쓰지 못하게 나눈다. 값은 wrangler.jsonc의 AI_DAILY에서 정한다.
 * 인덱스 시험과 같은 daily_usage 테이블에 세되, 날짜는 Gemini의 한도와 같이 태평양 시간 자정에 바뀐다.
 */
const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });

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

export async function spendAi(request: Request, viewerId?: string) {
  const { total, guests, member, guest } = env.AI_DAILY;
  let spent: boolean, exhausted: string[];
  try {
    const person = `ai:${await anonymize(viewerId ? `user ${viewerId}` : `ip ${network(request.headers.get("cf-connecting-ip") ?? "local")}`)}`;
    const quotas = JSON.stringify({ ai: total, ...(!viewerId && { "ai:guests": guests }), [person]: viewerId ? member : guest });
    const day = pacificDay.format(new Date());
    const [, taken] = await env.SYSTEM_DB.batch([
      env.SYSTEM_DB.prepare("DELETE FROM daily_usage WHERE day < date('now', '-2 days')"),
      env.SYSTEM_DB.prepare(SPEND).bind(day, quotas),
    ]);
    spent = taken.results.length > 0;
    exhausted = spent ? [] : (await env.SYSTEM_DB.prepare(EXHAUSTED).bind(day, quotas).all<{ name: string }>()).results.map(({ name }) => name);
  } catch (error) {
    console.error("AI 횟수 확인 실패", error);
    throw new AiError("AI usage could not be checked."); // 셀 수 없으면 부르지 않는다. 규칙이 대신한다.
  }
  if (spent) return;
  if (exhausted.includes("ai")) throw new AiError("This site has reached its daily AI limit. It resets at midnight Pacific time.");
  if (exhausted.includes("ai:guests")) throw new AiError("Visitors have reached the daily AI limit. Sign in to keep using AI.");
  throw new AiError(`You have reached your daily AI limit. ${viewerId ? "It resets at midnight Pacific time." : "Sign in for more."}`);
}
