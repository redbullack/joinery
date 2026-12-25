import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** 예제 데이터와 공개 버전의 화면(out/)을 만든다. 환경 변수를 넘기는 방법이 운영체제마다 달라 스크립트로 둔다. */
await import("./build-sample.ts");
const { status } = spawnSync(process.execPath, [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "build"], {
  cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit", env: { ...process.env, NEXT_PUBLIC_TARGET: "cloudflare" },
});
if (status !== 0) process.exit(status ?? 1);
