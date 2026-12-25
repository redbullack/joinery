import { env } from "cloudflare:workers";
import { HttpError } from "./http-error";

const LIMITERS = { read: "READ_LIMIT", ai: "AI_LIMIT", run: "RUN_LIMIT", trial: "TRIAL_LIMIT", save: "SAVE_LIMIT", login: "LOGIN_LIMIT" } as const;

/** 방문자의 주소. 한 사람이 쓰는 IPv6 주소는 뒤쪽 절반을 마음대로 바꿀 수 있으므로 앞쪽 절반만 본다. */
export function networkOf(request: Request) {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  return ip.includes(":") ? [...ip.split("::")[0].split(":"), "0", "0", "0", "0"].slice(0, 4).join(":") : ip;
}

/** 1분 동안의 요청 수를 제한한다. 로그인했으면 사용자마다, 아니면 주소마다 센다. 횟수는 wrangler.jsonc에서 정한다. */
export async function limit(request: Request, name: keyof typeof LIMITERS, viewerId?: string) {
  const { success } = await env[LIMITERS[name]].limit({ key: viewerId ?? networkOf(request) });
  if (!success) throw new HttpError(429, "Too many requests. Please try again in a minute.");
}
