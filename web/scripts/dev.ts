import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { preparePostgres } from "./postgres.ts";
import { readConfig, root, seedD1, show, stop } from "./wrangler.ts";

/** Cloudflare 계정 없이 내 PC에서 같은 코드를 켠다. D1은 .wrangler/의 파일이고, Neon 대신 DATABASE_URL의 PostgreSQL을 쓴다. */
const { DATABASE_URL, PORT = "8788", HOST = "127.0.0.1" } = process.env;
if (!DATABASE_URL) stop("DATABASE_URL이 필요합니다. 저장소의 compose.yaml을 쓰면 PostgreSQL까지 함께 켜집니다.");

if (!process.argv.includes("--built")) await import("./build.ts");
const accounts = await preparePostgres(DATABASE_URL);
seedD1(readConfig(), ["--local"]);

// Turnstile의 테스트 키: 어느 주소에서나 되고 항상 통과한다. https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const defaults = { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" };
const names = ["BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "AI_BASE_URL", "AI_API_KEY", "AI_MODEL"];
const file = `${root}/.dev.vars`;
const saved = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
const vars: Record<string, string | undefined> = { BETTER_AUTH_SECRET: saved.BETTER_AUTH_SECRET ?? randomBytes(32).toString("hex"), ...defaults };
for (const name of names) if (process.env[name]) vars[name] = process.env[name];
writeFileSync(file, Object.entries(vars).map(([name, value]) => `${name}="${value}"\n`).join(""), { mode: 0o600 });

show(["dev", "--local", "--ip", HOST, "--port", PORT, "--show-interactive-dev-session=false"], "실행하지 못했습니다.", {
  CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_NEON_READER: accounts.reader,
  CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_NEON_OWNER: accounts.owner,
});
