import { env } from "cloudflare:workers";
import { HttpError } from "./http-error";

const LIMITERS = { ai: "AI_LIMIT", run: "RUN_LIMIT", trial: "TRIAL_LIMIT", save: "SAVE_LIMIT", login: "LOGIN_LIMIT" } as const;

/** 1분 동안의 요청 수를 제한한다. 로그인했으면 사용자마다, 아니면 IP마다 센다. 횟수는 wrangler.jsonc에서 정한다. */
export async function limit(request: Request, name: keyof typeof LIMITERS, viewerId?: string) {
  const { success } = await env[LIMITERS[name]].limit({ key: viewerId ?? request.headers.get("cf-connecting-ip") ?? "local" });
  if (!success) throw new HttpError(429, "Too many requests. Please try again in a minute.");
}
