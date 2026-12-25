import { postJson, RequestError } from "./format";
import type { QueryResult } from "./saved";
import type { QuerySpec } from "./spec";

/** 쿼리를 실행한다. D1의 하루 한도가 끝나면 브라우저에 있는 같은 데이터로 실행한다. */
export async function runQuery(spec: QuerySpec): Promise<QueryResult> {
  try {
    return await postJson<QueryResult>("/api/run", { spec });
  } catch (error) {
    const unavailable = error instanceof RequestError && (error.status === 0 || error.status >= 500);
    if (spec.source !== "d1" || !unavailable) throw error;
    const { runInBrowser } = await import("./sandbox");
    return runInBrowser(spec);
  }
}
