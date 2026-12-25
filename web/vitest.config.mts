import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: { alias: { "@": root, "cloudflare:workers": `${root}tests/workers.ts` } },
  test: { include: ["tests/**/*.test.ts"] },
});
