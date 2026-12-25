import "server-only";
import { env } from "cloudflare:workers";
import { HttpError } from "@/lib/http-error";
import type { LimitName } from "@/lib/rate-limit";

const LIMITERS = { ai: "AI_LIMIT", run: "RUN_LIMIT", save: "SAVE_LIMIT", login: "LOGIN_LIMIT" } as const;

/** 공개 버전에서 lib/rate-limit을 대신한다. Workers는 서버가 여러 곳에 있어 메모리로는 셀 수 없다. 횟수는 wrangler.jsonc에서 정한다. */
export async function limit(request: Request, name: LimitName | "login") {
  const { success } = await env[LIMITERS[name]].limit({ key: request.headers.get("cf-connecting-ip") ?? "local" });
  if (!success) throw new HttpError(429, "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.");
}
