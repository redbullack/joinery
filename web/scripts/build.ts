import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** 예제 데이터, 화면(out/), 보안 헤더를 만든다. */
await import("./build-sample.ts");
const next = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));
const { status } = spawnSync(process.execPath, [next, "build"], { cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit" });
if (status !== 0) process.exit(status ?? 1);
await import("./build-headers.ts");
