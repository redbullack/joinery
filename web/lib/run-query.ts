import { postJson, RequestError } from "./format";
import type { QueryResult } from "./saved";
import type { QuerySpec } from "./spec";
import { CLOUDFLARE } from "./target";

/** 쿼리를 실행한다. 공개 버전은 하루 한도가 끝나면 브라우저에 있는 같은 데이터로 실행한다. */
export async function runQuery(spec: QuerySpec): Promise<QueryResult> {
  try {
    return await postJson<QueryResult>("/api/run", { spec });
  } catch (error) {
    const unavailable = error instanceof RequestError && (error.status === 0 || error.status >= 500);
    if (!CLOUDFLARE || !unavailable) throw error;
    const { runInBrowser } = await import("@/cloudflare/sandbox");
    return runInBrowser(spec);
  }
}
