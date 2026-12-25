import { readFileSync } from "node:fs";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "@/server/worker";
import { fakeD1 } from "./d1";

/** 실제 서버 코드로 로그인한다. Google과 GitHub의 응답만 흉내 낸다. */

const ORIGIN = "https://joinery.example.workers.dev";
const allow = { limit: async () => ({ success: true }) };
const db = fakeD1(readFileSync(new URL("../server/schema.sql", import.meta.url), "utf8")); // 서버가 처음 받은 DB를 계속 쓰므로 하나만 만들고 비운다.
let person: { id: number; email: string };

const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const github = (async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("/login/oauth/access_token")) return reply({ access_token: "secret-token", token_type: "bearer", scope: "user:email" });
  if (url.endsWith("/user/emails")) return reply([{ email: person.email, primary: true, verified: true }]);
  if (url.endsWith("/user")) return reply({ id: person.id, login: "tester", name: "Tester", email: person.email, avatar_url: "https://example.com/a.png" });
  throw new Error(`예상하지 못한 요청: ${url}`);
}) as typeof fetch;

const call = (path: string, init: RequestInit & { cookie?: string } = {}) =>
  worker.fetch(new Request(ORIGIN + path, { ...init, headers: { "content-type": "application/json", origin: ORIGIN, ...(init.cookie && { cookie: init.cookie }) } }));
const cookiesOf = (response: Response) => response.headers.getSetCookie();
const asHeader = (cookies: string[]) => cookies.map((cookie) => cookie.split(";")[0]).join("; ");

const start = (provider: string) => call("/api/auth/sign-in/social", { method: "POST", body: JSON.stringify({ provider, callbackURL: "/", errorCallbackURL: "/login" }) });
async function signIn() {
  const started = await start("github");
  const state = new URL((await started.json()).url).searchParams.get("state");
  return call(`/api/auth/callback/github?code=code&state=${state}`, { cookie: asHeader(cookiesOf(started)) });
}
const viewerOf = async (cookie: string) => (await (await call("/api/session", { cookie })).json()).viewer;

beforeEach(async () => {
  await db.exec('DELETE FROM saved_query; DELETE FROM "session"; DELETE FROM "account"; DELETE FROM "user"; DELETE FROM sign_in_log; DELETE FROM daily_usage');
  person = { id: 1001, email: "tester@example.com" };
  Object.assign(env, {
    SYSTEM_DB: db, LOGIN_LIMIT: allow, SAVE_LIMIT: allow, READ_LIMIT: allow, BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1",
    GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret", GITHUB_CLIENT_ID: "github-id", GITHUB_CLIENT_SECRET: "github-secret",
  });
  vi.stubGlobal("fetch", vi.fn(github));
});
afterEach(() => vi.unstubAllGlobals());

describe("로그인", () => {
  it("이름과 이메일에 필요한 권한만 요청한다", async () => {
    const scopes = async (provider: string) => new URL((await (await start(provider)).json()).url).searchParams.get("scope")!.split(" ").sort();
    expect(await scopes("github")).toEqual(["user:email"]);
    expect(await scopes("google")).toEqual(["email", "openid", "profile"]);
  });

  it("쿠키는 자바스크립트로 읽을 수 없고 HTTPS로만 보낸다", async () => {
    const session = cookiesOf(await signIn()).find((cookie) => cookie.includes("session_token"))!;
    expect(session).toMatch(/^__Secure-/);
    for (const attribute of [/; HttpOnly/i, /; Secure/i, /; SameSite=Lax/i]) expect(session).toMatch(attribute);
  });

  it("로그인한 사람을 알아보고, 고친 쿠키는 받지 않는다", async () => {
    const cookie = asHeader(cookiesOf(await signIn()));
    expect(await viewerOf(cookie)).toMatchObject({ name: "Tester" });
    expect(await viewerOf(cookie.replace("session_token=", "session_token=x"))).toBeNull();
    expect(await viewerOf("__Secure-better-auth.session_token=broken")).toBeNull();
  });

  it("접근 토큰, 사진, IP는 저장하지 않는다", async () => {
    await signIn();
    expect(db.rows('SELECT "accountId", "accessToken", "refreshToken", "idToken" FROM "account"')).toEqual([{ accountId: "1001", accessToken: null, refreshToken: null, idToken: null }]);
    expect(db.rows('SELECT "image" FROM "user"')).toEqual([{ image: null }]);
    expect(db.rows('SELECT "ipAddress", "userAgent" FROM "session"')).toEqual([{ ipAddress: null, userAgent: null }]);
  });

  it("이메일이 같아도 다른 계정을 합치지 않고, 실패를 기록한다", async () => {
    await signIn();
    person.id = 2002;
    const refused = await signIn();
    expect(refused.headers.get("location")).toContain("/login?error=account_not_linked");
    expect(cookiesOf(refused).some((cookie) => /session_token=[^;]/.test(cookie))).toBe(false);
    expect(db.rows('SELECT count(*) AS n FROM "account"')).toEqual([{ n: 1 }]);
    expect(db.rows("SELECT provider, user_id IS NOT NULL AS known, failure FROM sign_in_log")).toEqual([
      { provider: "github", known: 1, failure: null }, { provider: "github", known: 0, failure: "account_not_linked" },
    ]);
  });

  it("같은 계정이면 이메일이 바뀌어도 같은 사람이다", async () => {
    const first = await viewerOf(asHeader(cookiesOf(await signIn())));
    person.email = "new@example.com";
    expect(await viewerOf(asHeader(cookiesOf(await signIn())))).toEqual(first);
  });

  it("계정을 지우면 관련된 것이 모두 사라진다", async () => {
    const cookie = asHeader(cookiesOf(await signIn()));
    expect((await call("/api/account", { method: "DELETE", body: "{}" })).status).toBe(401);
    expect((await call("/api/account", { method: "DELETE", body: "{}", cookie })).status).toBe(200);
    for (const table of ["user", "session", "account", "saved_query"]) expect(db.rows(`SELECT count(*) AS n FROM "${table}"`)).toEqual([{ n: 0 }]);
    expect(db.rows("SELECT user_id FROM sign_in_log")).toEqual([{ user_id: null }]);
    expect(await viewerOf(cookie)).toBeNull();
  });

  it("쓰지 않는 로그인 기능은 열지 않는다", async () => {
    for (const path of ["sign-up/email", "sign-in/email", "link-social", "update-user"])
      expect((await call(`/api/auth/${path}`, { method: "POST", body: "{}" })).status).toBe(404);
  });
});

describe("API 보호", () => {
  it("답에 보안 헤더를 붙이고, 로그인 쿠키는 그대로 둔다", async () => {
    const signedIn = await signIn();
    for (const response of [signedIn, await call("/api/session"), await call("/api/nothing")]) {
      expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(cookiesOf(signedIn).length).toBeGreaterThan(1);
  });

  it("읽기와 삭제도 횟수를 넘으면 막는다", async () => {
    const cookie = asHeader(cookiesOf(await signIn()));
    const deny = { limit: async () => ({ success: false }) };
    Object.assign(env, { READ_LIMIT: deny, SAVE_LIMIT: deny });
    const id = crypto.randomUUID();
    for (const path of ["/api/session", "/api/queries", `/api/queries/${id}`]) expect((await call(path)).status).toBe(429);
    for (const path of [`/api/queries/${id}`, "/api/account"]) expect((await call(path, { method: "DELETE", body: "{}", cookie })).status).toBe(429);
    expect(db.rows('SELECT count(*) AS n FROM "user"')).toEqual([{ n: 1 }]);
  });

  it("IPv6 주소의 뒤쪽을 바꿔도 같은 방문자로 센다", async () => {
    const keys: string[] = [];
    Object.assign(env, { READ_LIMIT: { limit: async ({ key }: { key: string }) => { keys.push(key); return { success: true }; } } });
    for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:3::1", "203.0.113.7"])
      await worker.fetch(new Request(`${ORIGIN}/api/session`, { headers: { "cf-connecting-ip": ip } }));
    expect(keys).toEqual(["2001:db8:1:2", "2001:db8:1:2", "2001:db8:1:3", "203.0.113.7"]);
  });
});

describe("인덱스 시험", () => {
  const orders = { source: "neon", tables: [{ id: "t1", name: "orders", x: 0, y: 0 }], joins: [], columns: [{ id: "c1", table: "t1", column: "status" }], filters: [], sort: null, limit: 10 };
  const advise = () => call("/api/advise", { method: "POST", body: JSON.stringify({ spec: orders, token: "token" }) });

  it("사람인지 확인하지 못하면 DB에 닿기 전에 막는다", async () => {
    Object.assign(env, { TRIAL_LIMIT: allow, TURNSTILE_SECRET_KEY: undefined });
    expect((await advise()).status).toBe(503);
    Object.assign(env, { TURNSTILE_SECRET_KEY: "secret" });
    vi.stubGlobal("fetch", vi.fn(async () => reply({ success: false })));
    expect((await advise()).status).toBe(403);
  });

  it("횟수를 넘으면 막는다", async () => {
    Object.assign(env, { TRIAL_LIMIT: { limit: async () => ({ success: false }) } });
    expect((await advise()).status).toBe(429);
    Object.assign(env, { TRIAL_LIMIT: allow });
    await db.exec(`INSERT INTO daily_usage VALUES ('${new Date().toISOString().slice(0, 10)}', 'index_trials', 300)`);
    expect((await advise()).status).toBe(503);
  });
});
