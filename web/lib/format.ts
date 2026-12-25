import type { AiLimit } from "./ai-limit";
import type { Cell } from "./source";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export const formatCell = (value: Cell) =>
  value === null ? "—" : typeof value === "number" ? value.toLocaleString("en-US") : typeof value === "boolean" ? (value ? "Yes" : "No") : value.replace(/ 00:00:00$/, "");
export const formatCompact = (value: number) => compact.format(value);

/** 테이블 노드의 번호로 색을 정한다. 다른 테이블을 지워도 남은 테이블의 색은 바뀌지 않는다. */
export const tableColor = (tableId: string) => `var(--c${((Number(tableId.slice(1)) - 1) % 8) + 1})`;

/** 상태 코드로 다르게 대응할 수 있게 함께 넘긴다. 연결하지 못했으면 0이다. */
export class RequestError extends Error {
  constructor(readonly status: number, message: string, readonly limit?: AiLimit) { super(message); }
}

/** 요청이 틀린 것이 아니라 서버나 DB를 잠시 쓸 수 없는 경우. */
export const isUnavailable = (error: unknown) => error instanceof RequestError && (error.status === 0 || error.status >= 500);

export async function postJson<Result>(url: string, body: object, method = "POST"): Promise<Result> {
  const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new RequestError(0, "Could not reach the server."); });
  const json = await response.json().catch(() => null) as (Result & { error?: string; limit?: AiLimit }) | null;
  if (!response.ok || !json) throw new RequestError(response.status, json?.error ?? "The request could not be completed.", json?.limit);
  return json;
}
