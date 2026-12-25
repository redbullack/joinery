import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { preparePostgres } from "./postgres.ts";
import { parseJson, read, readConfig, readJson, root, seedD1, show, stop, tryRead } from "./wrangler.ts";

/** Cloudflare에 올린다. 여러 번 실행해도 안전하다. 없는 것만 만들고, deploy.env에 새로 적은 값은 다시 넣는다. */
const CONFIG = "wrangler.deploy.json";
const SETTINGS = `${root}/deploy.env`;
if (!existsSync(SETTINGS)) stop("deploy.env가 없습니다. deploy.env.example을 deploy.env로 복사하고 NEON_DATABASE_URL을 채워 주세요.");
const settings = parseEnv(readFileSync(SETTINGS, "utf8"));

await import("./build.ts");
const config = readConfig();

console.log("\n[1/4] D1을 확인합니다");
const databases = () => readJson<{ name: string; uuid: string }[]>(["d1", "list", "--json"], "Cloudflare 계정을 읽지 못했습니다. npx wrangler login을 먼저 실행해 주세요.");
let found = databases();
for (const { database_name: name } of config.d1_databases)
  if (!found.some((item) => item.name === name)) show(["d1", "create", name, "--no-update-config"], `${name}을(를) 만들지 못했습니다.`);
found = databases();
for (const database of config.d1_databases)
  database.database_id = found.find((item) => item.name === database.database_name)?.uuid ?? stop(`${database.database_name}을(를) 찾지 못했습니다.`);

console.log("\n[2/4] Neon 연결을 확인합니다");
// 관리자 접속 주소는 계정과 데이터를 만들 때만 쓰고, Cloudflare에는 권한이 적은 두 계정만 저장한다.
const HYPERDRIVES = { NEON_READER: "joinery-reader", NEON_OWNER: "joinery-owner" };
const connections = () => {
  const lines = read(["hyperdrive", "list"], "Hyperdrive 목록을 읽지 못했습니다.").split("\n");
  return Object.fromEntries(Object.entries(HYPERDRIVES).map(([binding, name]) =>
    [binding, lines.find((line) => line.split(/[^\w-]+/).includes(name))?.match(/\b[0-9a-f]{32}\b/)?.[0]]));
};
let ids = connections();
if (Object.values(ids).every(Boolean)) console.log("이미 있습니다");
else {
  if (!settings.NEON_DATABASE_URL) stop("deploy.env에 NEON_DATABASE_URL을 채워 주세요. Neon 대시보드의 Connect에서 복사합니다.");
  const accounts = await preparePostgres(settings.NEON_DATABASE_URL).catch((error: Error) => stop(`Neon에 연결하지 못했습니다. deploy.env의 NEON_DATABASE_URL을 확인해 주세요.\n${error.message}`));
  for (const [binding, url] of [["NEON_READER", accounts.reader], ["NEON_OWNER", accounts.owner]] as const) {
    // 비밀번호가 새로 정해졌으므로, 하나만 남아 있던 연결도 새 주소로 바꾼다.
    const id = ids[binding];
    read(["hyperdrive", ...(id ? ["update", id] : ["create", HYPERDRIVES[binding], "--no-update-config"]), "--connection-string", url, "--caching-disabled"], "Hyperdrive를 만들지 못했습니다.");
  }
  ids = connections();
}
for (const item of config.hyperdrive) item.id = ids[item.binding] ?? stop(`${item.binding} 연결을 찾지 못했습니다.`);
writeFileSync(`${root}/${CONFIG}`, JSON.stringify(config, null, 2));
seedD1(config, ["--remote", "-c", CONFIG]);

console.log("\n[3/4] 화면과 서버를 올립니다");
const report = `${root}/.generated/deploy.ndjson`;
rmSync(report, { force: true });
show(["deploy", "-c", CONFIG], "올리지 못했습니다.", { WRANGLER_OUTPUT_FILE_PATH: report });
const address = readFileSync(report, "utf8").match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0] ?? stop("배포된 주소를 찾지 못했습니다. 다시 실행해 주세요.");

console.log("\n[4/4] 비밀 값을 확인합니다");
const names = new Set(readJson<{ name: string }[]>(["secret", "list", "-c", CONFIG, "--format", "json"], "비밀 값 목록을 읽지 못했습니다.").map((secret) => secret.name));
const OPTIONAL = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "AI_BASE_URL", "AI_API_KEY", "AI_MODEL"];
const secrets: Record<string, string> = {};
for (const name of OPTIONAL) if (settings[name]?.trim()) secrets[name] = settings[name].trim();
if (!names.has("BETTER_AUTH_SECRET")) secrets.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");

let turnstileReady = names.has("TURNSTILE_SECRET_KEY") || Boolean(secrets.TURNSTILE_SITE_KEY && secrets.TURNSTILE_SECRET_KEY);
if (!turnstileReady) {
  const created = tryRead(["turnstile", "widget", "create", "joinery", "--domain", new URL(address).hostname, "--mode", "managed", "--json"]);
  const widget = "text" in created ? parseJson<{ sitekey?: string; secret?: string }>(created.text) : {};
  if (widget.sitekey && widget.secret) {
    Object.assign(secrets, { TURNSTILE_SITE_KEY: widget.sitekey, TURNSTILE_SECRET_KEY: widget.secret });
    turnstileReady = true;
  }
}
if (Object.keys(secrets).length > 0) {
  const file = `${root}/.generated/secrets.json`;
  writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
  try { read(["secret", "bulk", file, "-c", CONFIG], "비밀 값을 넣지 못했습니다."); } finally { rmSync(file); }
}

console.log(`\n끝났습니다: ${address}`);
for (const [name, label, where] of [["GOOGLE", "Google", "승인된 리디렉션 URI"], ["GITHUB", "GitHub", "Authorization callback URL"]] as const)
  if (![`${name}_CLIENT_ID`, `${name}_CLIENT_SECRET`].every((key) => names.has(key) || secrets[key]))
    console.log(`\n${label} 로그인이 아직 없습니다. 앱을 등록할 때 "${where}"에 아래 주소를 넣고, 받은 값을 deploy.env에 적은 뒤 다시 실행해 주세요.\n  ${address}/api/auth/callback/${label.toLowerCase()}`);
if (!turnstileReady)
  console.log(`\nTurnstile을 자동으로 만들지 못했습니다. Cloudflare 대시보드의 Turnstile에서 위젯을 만들고(호스트 이름 ${new URL(address).hostname}, 모드 Managed) 두 키를 deploy.env에 적은 뒤 다시 실행해 주세요.`);
