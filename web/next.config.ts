import type { NextConfig } from "next";

/** 화면은 서버 없이 볼 수 있는 파일(out/)로 만들고, /api는 server/worker.ts가 맡는다. */
const config: NextConfig = {
  output: "export",
  distDir: "out",
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
};

export default config;
