/**
 * OpenAI 호환 채팅 API만 쓴다. 주소와 모델만 바꾸면 Gemini와 Groq의 무료 등급, 내 컴퓨터의 Ollama로 옮길 수 있다.
 * 설정이 없으면 이 파일의 함수는 호출되지 않고, 규칙 기반 기능이 대신 동작한다.
 */

import { describeLimit, nextReset, type AiLimit } from "@/lib/ai-limit";

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Message = { role: "system" | "user" | "assistant"; content: string };
export type Tool = { type: "function"; function: { name: string; description: string; parameters: object } };

export class AiError extends Error {
  constructor(message: string, readonly temporary = false, readonly limit?: AiLimit) { super(message); }
}

export const isAiReady = () => Boolean(process.env.AI_BASE_URL && process.env.AI_MODEL);

export type Chat = (messages: Message[], options?: ChatOptions) => Promise<ChatReply>;
type ChatOptions = { tools?: Tool[]; json?: boolean };
export type ChatReply = { content?: string | null; tool_calls?: ToolCall[] };

const TIMEOUT_MS = 30_000;
const ATTEMPTS = 2;

/**
 * 연결이 끊기거나 늦거나 서버가 잠시 멈춘 것은 한 번 더 해 본다. 키가 틀렸거나 한도를 넘은 것은 다시 해도 같으므로 바로 알린다.
 * spend는 보낼 때마다 부른다. AI 서비스도 다시 보낸 것까지 세기 때문이다. 오늘 몫이 없으면 AiError를 던져 보내지 않게 한다.
 */
export const createChat = (spend: () => Promise<void>): Chat => async (messages, options = {}) => {
  for (let attempt = 1; ; attempt++) {
    await spend();
    const started = Date.now();
    try {
      return await request(messages, options);
    } catch (error) {
      const temporary = !(error instanceof AiError) || error.temporary;
      const reason = error instanceof AiError ? error.message : String(error); // 시간 초과는 TimeoutError, 연결 오류는 그 이유가 적힌다.
      console.error(`AI 요청 실패 (${attempt}번째, ${Date.now() - started}ms): ${reason}`);
      if (temporary && attempt < ATTEMPTS) continue;
      throw error instanceof AiError ? error : new AiError("The AI service could not be reached.");
    }
  }
};

export const limitError = (limit: AiLimit) => new AiError(describeLimit(limit), false, limit);

/** Gemini는 어느 한도를 넘었는지 quotaId에 적는다(예: GenerateRequestsPerDayPerProjectPerModel-FreeTier). 다른 서비스는 알려 주지 않을 수 있다. */
const readLimit = (body: string): AiLimit =>
  /per[ _-]?day/i.test(body) ? { reason: "service", resetsAt: nextReset() } : /per[ _-]?minute/i.test(body) ? { reason: "busy" } : { reason: "service" };

async function request(messages: Message[], { tools, json }: ChatOptions): Promise<ChatReply> {
  const response = await fetch(`${process.env.AI_BASE_URL!.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.AI_API_KEY || "none"}` },
    body: JSON.stringify({ model: process.env.AI_MODEL, messages, ...(tools && { tools }), ...(json && { response_format: { type: "json_object" } }) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (response.status === 429) {
    console.error("AI 한도 초과", text.slice(0, 500));
    throw limitError(readLimit(text));
  }
  if (!response.ok) {
    console.error("AI 응답 오류", response.status, text.slice(0, 500));
    throw new AiError("The AI service returned an error.", response.status >= 500);
  }
  let message: ChatReply | undefined;
  try { message = (JSON.parse(text) as { choices?: { message?: ChatReply }[] }).choices?.[0]?.message; } catch { /* 아래에서 알린다. */ }
  if (!message) throw new AiError("The AI response could not be read.");
  return message;
}
