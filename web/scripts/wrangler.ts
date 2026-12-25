import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** 배포와 로컬 실행이 함께 쓰는 wrangler 도우미. */
export const root = fileURLToPath(new URL("..", import.meta.url));
const WRANGLER = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));

export function stop(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}

/** 화면에 그대로 보여주며 실행한다. */
export function show(args: string[], failure: string, env: Record<string, string> = {}) {
  if (spawnSync(process.execPath, [WRANGLER, ...args], { cwd: root, stdio: "inherit", env: { ...process.env, ...env } }).status !== 0) stop(failure);
}

/** 결과를 읽어야 할 때 쓴다. 실패하면 null이다. */
export function tryRead(args: string[]): { text: string } | { error: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, [WRANGLER, ...args], { cwd: root, encoding: "utf8", stdio: ["inherit", "pipe", "pipe"], maxBuffer: 64_000_000 });
  return status === 0 ? { text: stdout } : { error: `${stdout}${stderr}` };
}
export function read(args: string[], failure: string) {
  const result = tryRead(args);
  return "text" in result ? result.text : stop(`${result.error}\n${failure}`);
}
export const parseJson = <Value>(text: string) => JSON.parse(text.slice(text.search(/^[[{]/m))) as Value; // 앞에 안내문이 붙을 수 있다.
export const readJson = <Value>(args: string[], failure: string) => parseJson<Value>(read(args, failure));

export type Config = {
  name: string;
  d1_databases: { binding: string; database_name: string; database_id: string }[];
  hyperdrive: { binding: string; id: string }[];
};
export const readConfig = () => JSON.parse(readFileSync(`${root}/wrangler.jsonc`, "utf8").replace(/(^|,)\s*\/\/.*$/gm, "$1")) as Config;

const SEEDS: Record<string, string> = { SYSTEM_DB: "server/schema.sql", SAMPLE_DB: ".generated/sample.sql" };

/** D1에 테이블이 없으면 만들고 예제 데이터를 넣는다. */
export function seedD1(config: Config, target: string[]) {
  for (const { binding, database_name: name } of config.d1_databases) {
    const [{ results }] = readJson<{ results: { count: number }[] }[]>(
      ["d1", "execute", name, ...target, "-y", "--json", "--command", "SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('saved_query', 'replies')"], `${name}을(를) 읽지 못했습니다.`);
    if (results[0].count > 0) console.log(`${name}: 이미 있습니다`);
    else show(["d1", "execute", name, ...target, "-y", "--file", SEEDS[binding]], `${name}에 데이터를 넣지 못했습니다. 하루 쓰기 한도를 다 썼다면 한국 시간 오전 9시 뒤에 다시 실행해 주세요.`);
  }
}
