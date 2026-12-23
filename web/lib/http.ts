import "server-only";
import { z } from "zod";
import { compile, SpecError } from "./compile";
import { AiError } from "./ai";
import { getCatalog, getSource } from "./sources";
import type { QuerySpec } from "./spec";
import type { QueryResult } from "./saved";

const MAX_BODY_BYTES = 64_000;

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function readBody<Schema extends z.ZodType>(request: Request, schema: Schema): Promise<z.infer<Schema>> {
  // JSON만 받으면 다른 사이트의 폼으로는 이 API를 부를 수 없다.
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "JSON 요청만 받습니다.");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "요청이 너무 큽니다.");
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new HttpError(400, "요청을 읽지 못했습니다."); }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new HttpError(400, "요청 형식이 맞지 않습니다.");
  return parsed.data;
}

/** 사용자에게 보여줄 문장으로 바꾼다. DB 내부 오류는 기록만 하고 그대로 내보내지 않는다. */
export function describeError(error: unknown): { status: number; message: string } {
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof SpecError) return { status: 422, message: error.message };
  if (error instanceof AiError) return { status: 502, message: error.message };
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (["57014", "ER_QUERY_TIMEOUT", "PROTOCOL_SEQUENCE_TIMEOUT"].includes(code)) return { status: 422, message: "8초 안에 끝나지 않아 멈췄습니다. 조건을 추가해 범위를 줄여 주세요." };
  if (code === "55P03") return { status: 409, message: "다른 시험이 진행 중입니다. 잠시 뒤 다시 시도해 주세요." };
  if (["22003", "22P02"].includes(code)) return { status: 422, message: "조건의 값이 열에 맞지 않습니다." };
  console.error(error);
  return { status: 500, message: "DB에서 오류가 났습니다. 잠시 뒤 다시 시도해 주세요." };
}

export const handle = (work: (request: Request) => Promise<Response>) => async (request: Request) => {
  try {
    return await work(request);
  } catch (error) {
    const { status, message } = describeError(error);
    return Response.json({ error: message }, { status });
  }
};

const hits = new Map<string, number[]>();

/** 1분 동안의 요청 수를 제한한다. 무료 AI 한도와 DB를 한 사람이 다 쓰지 못하게 한다. 서버 한 대를 기준으로 한다. */
export function limit(request: Request, name: string, perMinute: number) {
  const key = `${name}:${request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local"}`;
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= perMinute) throw new HttpError(429, "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.");
  hits.set(key, [...recent, now]);
}

export async function runSpec(spec: QuerySpec): Promise<QueryResult> {
  const compiled = compile(spec, await getCatalog(spec.source));
  const started = performance.now();
  const rows = await getSource(spec.source).run(compiled.sql, compiled.values);
  return { columns: compiled.output, rows, ms: performance.now() - started, ranAt: new Date().toISOString() };
}
