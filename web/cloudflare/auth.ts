import "server-only";
import { env } from "cloudflare:workers";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import type { Viewer } from "@/lib/auth";

/** 공개 버전에서 lib/auth를 대신한다. 주소는 배포한 뒤에 정해지므로 요청이 온 주소를 그대로 쓴다. */

const toHex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const digest = async (text: string) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));

/**
 * 느린 해시는 브라우저가 이미 했다(lib/password.ts). 받은 값은 256비트라 추측할 수 없으므로 빠른 해시로도 안전하다.
 * DB가 새어 나가도 저장된 값으로는 로그인할 수 없고, 비밀번호를 알아내려면 추측할 때마다 느린 계산을 해야 한다.
 */
const password = {
  async hash(prepared: string) {
    if (!/^[0-9a-f]{64}$/.test(prepared)) throw new Error("브라우저에서 계산한 값이 아닙니다.");
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    return `${salt}:${await digest(salt + prepared)}`;
  },
  async verify({ hash, password: prepared }: { hash: string; password: string }) {
    const [salt, expected] = hash.split(":");
    const actual = await digest(salt + prepared);
    let difference = actual.length ^ expected.length;
    for (let index = 0; index < actual.length; index++) difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
    return difference === 0;
  },
};

const createAuth = (origin: string) => betterAuth({
  baseURL: origin,
  database: env.APP_DB as unknown as BetterAuthOptions["database"],
  emailAndPassword: { enabled: true, password },
  rateLimit: { enabled: false }, // Workers에서는 worker.ts의 LOGIN_LIMIT이 대신한다.
  advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
  telemetry: { enabled: false },
});

const instances = new Map<string, ReturnType<typeof createAuth>>();
export function auth(request: Request) {
  const { origin } = new URL(request.url);
  if (!instances.has(origin)) instances.set(origin, createAuth(origin));
  return instances.get(origin)!;
}

export async function getViewer(request: Request): Promise<Viewer | null> {
  if (!request.headers.get("cookie")?.includes("better-auth")) return null; // 로그인하지 않은 방문자는 DB를 읽지 않는다.
  const session = await auth(request).api.getSession({ headers: request.headers });
  return session ? { id: session.user.id, name: session.user.name } : null;
}
