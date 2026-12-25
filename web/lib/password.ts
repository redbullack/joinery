import { CLOUDFLARE } from "./target";

const ROUNDS = 600_000;

/**
 * 비밀번호를 일부러 느린 계산으로 늘린다. 공개 버전의 서버는 요청 하나에 CPU를 10ms만 쓸 수 있어 이 계산을 브라우저가 맡는다.
 * 서버에는 비밀번호 대신 결과만 가고, 서버는 그것을 한 번 더 해시해 저장한다(cloudflare/auth.ts).
 */
export async function preparePassword(email: string, password: string): Promise<string> {
  if (!CLOUDFLARE) return password;
  const encode = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey("raw", encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = encode(`joinery:${email.trim().toLowerCase()}`);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, key, 256);
  return [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
