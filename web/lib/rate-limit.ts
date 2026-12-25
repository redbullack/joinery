import "server-only";
import { HttpError } from "./http-error";

export type LimitName = "ai" | "run" | "save";

const hits = new Map<string, number[]>();

/** 1분 동안의 요청 수를 제한한다. 무료 AI 한도와 DB를 한 사람이 다 쓰지 못하게 한다. 서버 한 대를 기준으로 한다. */
export async function limit(request: Request, name: LimitName, perMinute: number) {
  const key = `${name}:${request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local"}`;
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= perMinute) throw new HttpError(429, "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.");
  hits.set(key, [...recent, now]);
}
