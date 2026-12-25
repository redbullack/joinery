import type { Cell } from "./sources/types";

const compact = new Intl.NumberFormat("ko-KR", { notation: "compact", maximumFractionDigits: 1 });

export const formatCell = (value: Cell) =>
  value === null ? "—" : typeof value === "number" ? value.toLocaleString("ko-KR") : typeof value === "boolean" ? (value ? "예" : "아니요") : value.replace(/ 00:00:00$/, "");
export const formatCompact = (value: number) => compact.format(value);

/** 테이블 노드의 번호로 색을 정한다. 다른 테이블을 지워도 남은 테이블의 색은 바뀌지 않는다. */
export const tableColor = (tableId: string) => `var(--c${((Number(tableId.slice(1)) - 1) % 8) + 1})`;

/** 상태 코드로 다르게 대응할 수 있게 함께 넘긴다. 연결하지 못했으면 0이다. */
export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function postJson<Result>(url: string, body: object, method = "POST"): Promise<Result> {
  const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new RequestError(0, "서버에 연결하지 못했습니다."); });
  const json = await response.json().catch(() => null) as (Result & { error?: string }) | null;
  if (!response.ok || !json) throw new RequestError(response.status, json?.error ?? "요청을 처리하지 못했습니다.");
  return json;
}
