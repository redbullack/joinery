import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

/**
 * 화면에 붙일 보안 헤더(out/_headers)를 만든다. Cloudflare가 이 파일을 읽어 응답에 붙인다.
 * Next.js가 화면마다 넣는 인라인 스크립트는 해시로 하나씩 허용한다. 그래서 누군가 끼워 넣은 스크립트는 실행되지 않는다.
 */
const out = new URL("../out/", import.meta.url);
const TURNSTILE = "https://challenges.cloudflare.com";

const hashesOf = (page: string) =>
  [...readFileSync(new URL(page, out), "utf8").matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, code]) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`);

const policy = (...pages: string[]) => `  Content-Security-Policy: ${[
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${TURNSTILE} ${[...new Set(pages.flatMap(hashesOf))].join(" ")}`, // wasm은 브라우저에서 도는 SQLite가 쓴다.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `frame-src ${TURNSTILE}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ")}`;

// 규칙은 이름순으로 적용되고 겹치면 값이 합쳐진다. 그래서 모든 주소의 정책은 첫 화면과 404에 맞추고, 나머지 화면은 그것을 떼어 낸 뒤(!) 자기 것을 붙인다.
const pages = readdirSync(out).filter((name) => name.endsWith(".html") && !["index.html", "404.html", "_not-found.html"].includes(name));
const text = [
  "/*",
  policy("index.html", "404.html"),
  "  X-Content-Type-Options: nosniff",
  "  X-Frame-Options: DENY",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  ...pages.flatMap((page) => [`/${page.replace(".html", "")}`, "  ! Content-Security-Policy", policy(page)]),
].join("\n");
const tooLong = text.split("\n").find((line) => line.length > 2000);
if (tooLong) throw new Error(`보안 헤더 한 줄이 Cloudflare의 한도(2,000자)를 넘었습니다: ${tooLong.length}자`);
writeFileSync(new URL("_headers", out), `${text}\n`);
console.log("보안 헤더를 만들었습니다");
