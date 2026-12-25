import { env } from "cloudflare:workers";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import type { Viewer } from "@/lib/saved";
import { PROVIDERS, type Provider } from "@/lib/session";

/**
 * Google과 GitHub으로만 로그인한다. 비밀번호를 보관하지 않는다.
 * - 이름과 이메일만 요청하고, 받은 접근 토큰과 사진은 저장하지 않는다.
 * - 계정은 이메일이 아니라 두 서비스가 준 고유 번호로 구분한다. 이메일이 같아도 자동으로 합치지 않는다.
 * - 쿠키는 HttpOnly이고, HTTPS에서는 Secure도 붙는다(better-auth 기본값. tests/auth.test.ts에서 확인한다).
 */

const credentials = {
  google: () => ({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }),
  github: () => ({ clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }),
};
export const availableProviders = (): Provider[] =>
  PROVIDERS.filter((provider) => Object.values(credentials[provider]()).every(Boolean));

const SCOPES: Record<Provider, string[]> = { google: ["openid", "email", "profile"], github: ["user:email"] };

const createAuth = (origin: string) => betterAuth({
  baseURL: origin,
  secret: env.BETTER_AUTH_SECRET,
  database: env.SYSTEM_DB as unknown as BetterAuthOptions["database"],
  socialProviders: Object.fromEntries(availableProviders().map((provider) =>
    [provider, { ...credentials[provider](), disableDefaultScope: true, scope: SCOPES[provider] }])),
  account: { accountLinking: { enabled: false }, updateAccountOnSignIn: false },
  databaseHooks: {
    user: { create: { before: async (user) => ({ data: { ...user, image: null } }) } },
    account: { create: { before: async (account) => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } }) } },
    session: {
      create: {
        before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }),
        after: async (session, context) => { await recordSignIn(String(context?.params?.id ?? "unknown"), session.userId, null); },
      },
    },
  },
  onAPIError: { errorURL: `${origin}/login` },
  rateLimit: { enabled: false }, // Workers에서는 worker.ts의 LOGIN_LIMIT이 대신한다.
  telemetry: { enabled: false },
});

const instances = new Map<string, ReturnType<typeof createAuth>>();
function auth(origin: string) {
  if (!instances.has(origin)) instances.set(origin, createAuth(origin)); // 주소는 배포한 뒤에 정해지므로 요청이 온 주소를 쓴다.
  return instances.get(origin)!;
}

/** 로그인 성공과 실패를 90일 동안 남긴다. IP와 이메일은 적지 않는다. 기록하지 못해도 로그인은 막지 않는다. */
async function recordSignIn(provider: string, userId: string | null, failure: string | null) {
  try {
    await env.SYSTEM_DB.batch([
      env.SYSTEM_DB.prepare("INSERT INTO sign_in_log (provider, user_id, failure) VALUES (?, ?, ?)").bind(provider, userId, failure),
      env.SYSTEM_DB.prepare("DELETE FROM sign_in_log WHERE at < datetime('now', '-90 days')"),
    ]);
  } catch (error) { console.error("로그인 기록 실패", error); }
}

export async function handleAuth(request: Request): Promise<Response> {
  const { origin, pathname } = new URL(request.url);
  const response = await auth(origin).handler(request);
  const provider = /\/callback\/(\w+)$/.exec(pathname)?.[1];
  if (provider) {
    const failure = new URL(response.headers.get("location") ?? "/?error=no_redirect", origin).searchParams.get("error");
    if (failure) await recordSignIn(provider, null, failure.slice(0, 60));
  }
  return response;
}

/**
 * 로그인한 사람을 찾는다. 요청마다 부르므로 better-auth 전체를 거치지 않고 쿠키의 서명과 세션만 확인해 CPU를 아낀다.
 * 쿠키 값은 "세션 토큰.서명"이고 서명은 HMAC-SHA256이다.
 */
export async function getViewer(request: Request): Promise<Viewer | null> {
  const name = new URL(request.url).protocol === "https:" ? "__Secure-better-auth.session_token" : "better-auth.session_token";
  const cookie = request.headers.get("cookie")?.split("; ").find((item) => item.startsWith(`${name}=`));
  if (!cookie) return null; // 로그인하지 않은 방문자는 DB를 읽지 않는다.
  const token = await readSigned(cookie.slice(name.length + 1));
  if (!token) return null;
  return env.SYSTEM_DB.prepare('SELECT u."id", u."name" FROM "session" s JOIN "user" u ON u."id" = s."userId" WHERE s."token" = ? AND s."expiresAt" > ?')
    .bind(token, new Date().toISOString()).first<Viewer>();
}

async function readSigned(raw: string): Promise<string | null> {
  try {
    const value = decodeURIComponent(raw);
    const split = value.lastIndexOf(".");
    const signature = Uint8Array.from(atob(value.slice(split + 1)), (char) => char.charCodeAt(0));
    const encode = (text: string) => new TextEncoder().encode(text);
    const key = await crypto.subtle.importKey("raw", encode(env.BETTER_AUTH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const token = value.slice(0, split);
    return (await crypto.subtle.verify("HMAC", key, signature, encode(token))) ? token : null;
  } catch { return null; } // 모양이 틀린 쿠키는 로그인하지 않은 것으로 본다.
}

/** 계정과 관련된 것을 모두 지운다. 로그인 기록에는 누구였는지를 남기지 않는다. */
export async function deleteAccount(userId: string) {
  await env.SYSTEM_DB.batch([
    env.SYSTEM_DB.prepare("UPDATE sign_in_log SET user_id = NULL WHERE user_id = ?").bind(userId),
    ...["saved_query WHERE owner_id", '"session" WHERE "userId"', '"account" WHERE "userId"', '"user" WHERE "id"']
      .map((target) => env.SYSTEM_DB.prepare(`DELETE FROM ${target} = ?`).bind(userId)),
  ]);
}
