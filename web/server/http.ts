import { z } from "zod";
import type { AiLimit } from "@/lib/ai-limit";
import { SpecError } from "@/lib/compile";
import { AiError } from "./ai";
import { HttpError } from "./http-error";

const MAX_BODY_BYTES = 64_000;

export async function readBody<Schema extends z.ZodType>(request: Request, schema: Schema): Promise<z.infer<Schema>> {
  // JSON만 받으면 다른 사이트의 폼으로는 이 API를 부를 수 없다.
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "Only JSON requests are accepted.");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "The request is too large.");
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new HttpError(400, "The request could not be read."); }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new HttpError(400, "The request is not in the expected format.");
  return parsed.data;
}

/** 사용자에게 보여줄 문장으로 바꾼다. DB 내부 오류는 기록만 하고 그대로 내보내지 않는다. */
export function describeError(error: unknown): { status: number; message: string; limit?: AiLimit } {
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof SpecError) return { status: 422, message: error.message };
  if (error instanceof AiError) return { status: 502, message: error.message, limit: error.limit };
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (code === "57014") return { status: 422, message: "The query was stopped because it took too long. Add a filter to narrow it down." };
  if (code === "55P03") return { status: 409, message: "Another index trial is running. Please try again shortly." };
  if (["22003", "22P02"].includes(code)) return { status: 422, message: "A filter value does not fit its column." };
  if (error instanceof Error && /free tier daily/.test(error.message)) return { status: 503, message: "Today's free D1 quota is used up. It resets at 00:00 UTC." };
  console.error(error);
  return { status: 500, message: "The database did not respond. Please try again shortly." };
}

/** 화면의 보안 헤더는 out/_headers에 있고 Worker의 응답에는 붙지 않는다. API의 답은 화면으로 열거나 저장해 둘 일이 없으므로 모두 막는다. */
function secure(response: Response) {
  const secured = new Response(response.body, response);
  secured.headers.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  secured.headers.set("x-content-type-options", "nosniff");
  secured.headers.set("cache-control", "no-store");
  return secured;
}

export const handle = <Rest extends unknown[]>(work: (request: Request, ...rest: Rest) => Promise<Response>) => async (request: Request, ...rest: Rest) => {
  try {
    return secure(await work(request, ...rest));
  } catch (error) {
    const { status, message, limit } = describeError(error);
    return secure(Response.json({ error: message, limit }, { status }));
  }
};
