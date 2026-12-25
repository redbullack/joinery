import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * 공개 버전을 Cloudflare에 올린다. 여러 번 실행해도 안전하다. DB는 없을 때만 만들고, 데이터는 비어 있을 때만 넣는다.
 * --local을 붙이면 계정 없이 내 PC에서 같은 구성으로 켠다.
 */
const local = process.argv.includes("--local");
const root = fileURLToPath(new URL("..", import.meta.url));
const WRANGLER = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const CONFIG = "wrangler.deploy.json";
const SEEDS: Record<string, string> = { APP_DB: "cloudflare/schema.sql", SHOP_DB: ".cloudflare/shop.sql", SUPPORT_DB: ".cloudflare/support.sql" };

function stop(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}

/** 화면에 그대로 보여주며 실행한다. */
function show(args: string[], failure: string) {
  if (spawnSync(process.execPath, [WRANGLER, ...args], { cwd: root, stdio: "inherit" }).status !== 0) stop(failure);
}

/** 결과를 읽어야 할 때 쓴다. */
function read(args: string[], failure: string) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [WRANGLER, ...args], { cwd: root, encoding: "utf8", stdio: ["inherit", "pipe", "pipe"], maxBuffer: 64_000_000 });
  if (status !== 0) stop(`${stdout}${stderr}\n${failure}`);
  return stdout;
}
const readJson = <Value>(args: string[], failure: string) => {
  const text = read(args, failure);
  return JSON.parse(text.slice(text.search(/^[[{]/m))) as Value; // 앞에 안내문이 붙을 수 있다.
};

await import("./build.ts");

type Config = { name: string; d1_databases: { binding: string; database_name: string; database_id: string }[] };
const config = JSON.parse(readFileSync(`${root}/wrangler.jsonc`, "utf8").replace(/^\s*\/\/.*$/gm, "")) as Config;

if (!local) {
  console.log("\n[1/4] DB를 확인합니다");
  const list = () => readJson<{ name: string; uuid: string }[]>(["d1", "list", "--json"], "Cloudflare 계정을 읽지 못했습니다. npx wrangler login을 먼저 실행해 주세요.");
  let found = list();
  for (const { database_name: name } of config.d1_databases)
    if (!found.some((item) => item.name === name)) show(["d1", "create", name], `${name}을(를) 만들지 못했습니다.`);
  found = list();
  for (const database of config.d1_databases)
    database.database_id = found.find((item) => item.name === database.database_name)?.uuid ?? stop(`${database.database_name}을(를) 찾지 못했습니다.`);
}
writeFileSync(`${root}/${CONFIG}`, JSON.stringify(config, null, 2));

console.log("\n[2/4] 테이블과 예제 데이터를 확인합니다");
const target = [local ? "--local" : "--remote", "-c", CONFIG, "-y"];
for (const { binding, database_name: name } of config.d1_databases) {
  const [{ results }] = readJson<{ results: { count: number }[] }[]>(
    ["d1", "execute", name, ...target, "--json", "--command", "SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('saved_query', 'order_items', 'replies')"], `${name}을(를) 읽지 못했습니다.`);
  if (results[0].count > 0) console.log(`${name}: 이미 있습니다`);
  else show(["d1", "execute", name, ...target, "--file", SEEDS[binding]], `${name}에 데이터를 넣지 못했습니다. 하루 쓰기 한도를 다 썼다면 한국 시간 오전 9시 뒤에 다시 실행해 주세요.`);
}

if (local) {
  const secrets = `${root}/.dev.vars`;
  if (!existsSync(secrets)) writeFileSync(secrets, `BETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\n`);
  show(["dev", "-c", CONFIG, "--port", process.env.PORT ?? "8788"], "실행하지 못했습니다.");
} else {
  console.log("\n[3/4] 화면과 서버를 올립니다");
  show(["deploy", "-c", CONFIG], "올리지 못했습니다.");

  console.log("\n[4/4] 로그인용 비밀 값을 확인합니다");
  const secrets = readJson<{ name: string }[]>(["secret", "list", "-c", CONFIG, "--format", "json"], "비밀 값 목록을 읽지 못했습니다.");
  if (secrets.some((secret) => secret.name === "BETTER_AUTH_SECRET")) console.log("이미 있습니다");
  else {
    const file = `${root}/.dev.vars.deploy`;
    writeFileSync(file, `BETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
    try { read(["secret", "bulk", file, "-c", CONFIG], "비밀 값을 넣지 못했습니다."); } finally { rmSync(file); }
    console.log("새로 만들어 넣었습니다");
  }
  console.log("\n끝났습니다. 위에 나온 workers.dev 주소를 열어 보세요.");
}
