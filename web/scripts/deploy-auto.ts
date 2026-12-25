import { writeFileSync } from "node:fs";
import { readConfig, readJson, root, show, stop } from "./wrangler.ts";

/**
 * GitHub에 올리면 Cloudflare(Workers Builds)가 실행하는 배포. 화면은 앞의 빌드 단계에서 만들어 둔다.
 * D1과 Hyperdrive의 id는 저장소에 없으므로 지금 공개 중인 버전에서 읽어 그대로 이어 쓴다. 하나라도 없으면 올리지 않아 사이트가 그대로 남는다.
 * DB를 만들거나 비밀 값을 넣는 일은 PC에서 하는 npm run deploy가 맡는다. 비밀 값은 배포해도 지워지지 않는다.
 */
const CONFIG = "wrangler.deploy.json";
const FIRST = "PC에서 npm run deploy를 먼저 실행해 주세요.";

const { versions } = readJson<{ versions: { version_id: string; percentage: number }[] }>(["deployments", "status", "--json"], `공개 중인 버전을 읽지 못했습니다. ${FIRST}`);
const live = versions.reduce((most, version) => (version.percentage > most.percentage ? version : most));
const { resources } = readJson<{ resources: { bindings: { name: string; type: string; id?: string; database_id?: string }[] } }>(["versions", "view", live.version_id, "--json"], "공개 중인 버전의 설정을 읽지 못했습니다.");

const config = readConfig();
const idOf = (type: string, name: string) => {
  const binding = resources.bindings.find((item) => item.type === type && item.name === name);
  return binding?.id ?? binding?.database_id ?? stop(`공개 중인 버전에 ${name} 연결이 없습니다. ${FIRST}`);
};
for (const item of config.d1_databases) item.database_id = idOf("d1", item.binding);
for (const item of config.hyperdrive) item.id = idOf("hyperdrive", item.binding);
if (!resources.bindings.some((item) => item.type === "secret_text" && item.name === "BETTER_AUTH_SECRET")) stop(`로그인에 쓰는 비밀 값이 없습니다. ${FIRST}`);

writeFileSync(`${root}/${CONFIG}`, JSON.stringify(config, null, 2));
show(["deploy", "-c", CONFIG], "올리지 못했습니다. 위의 오류를 확인해 주세요.");
