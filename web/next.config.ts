import type { NextConfig } from "next";

const css: NextConfig = {
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

const docker: NextConfig = { ...css, output: "standalone" };
/** 공개 버전은 page.cf.tsx만 화면으로 보고, 서버 없이 볼 수 있는 파일(out/)로 만든다. */
const cloudflare: NextConfig = { ...css, output: "export", distDir: "out", pageExtensions: ["cf.tsx"] };

export default process.env.NEXT_PUBLIC_TARGET === "cloudflare" ? cloudflare : docker;
