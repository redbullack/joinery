/**
 * OpenAI 호환 채팅 API만 쓴다. 주소와 모델만 바꾸면 Gemini와 Groq의 무료 등급, 내 컴퓨터의 Ollama로 옮길 수 있다.
 * 설정이 없으면 이 파일의 함수는 호출되지 않고, 규칙 기반 기능이 대신 동작한다.
 */

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type Tool = { type: "function"; function: { name: string; description: string; parameters: object } };

export class AiError extends Error {}

export const isAiReady = () => Boolean(process.env.AI_BASE_URL && process.env.AI_MODEL);

export async function chat(messages: Message[], options: { tools?: Tool[]; json?: boolean } = {}) {
  let response: Response;
  try {
    response = await fetch(`${process.env.AI_BASE_URL!.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.AI_API_KEY || "none"}` },
      body: JSON.stringify({
        model: process.env.AI_MODEL,
        messages,
        ...(options.tools && { tools: options.tools }),
        ...(options.json && { response_format: { type: "json_object" } }),
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new AiError("The AI service could not be reached.");
  }
  if (response.status === 429) throw new AiError("The free AI quota is used up.");
  if (!response.ok) {
    console.error("AI 응답 오류", response.status, (await response.text()).slice(0, 500));
    throw new AiError("The AI service returned an error.");
  }
  const body = await response.json().catch(() => null) as { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[] } | null;
  const message = body?.choices?.[0]?.message;
  if (!message) throw new AiError("The AI response could not be read.");
  return message;
}
