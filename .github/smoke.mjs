// 실행 중인 앱에 문장을 보내 쿼리를 만들고, PostgreSQL과 MySQL에서 실제로 실행되는지 확인한다.
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const empty = (source) => ({ source, tables: [], joins: [], columns: [], filters: [], sort: null, limit: 100 });
const post = async (path, body) => {
  const response = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await response.text();
  assert.equal(response.status, 200, `${path}: ${text}`);
  return text;
};

for (const [source, message] of [["shop", "2026년 분류별 매출"], ["support", "팀별 평균 만족도"]]) {
  const { spec } = JSON.parse(await post("/api/draft", { message, spec: empty(source) }));
  const { rows } = JSON.parse(await post("/api/run", { spec }));
  assert.ok(rows.length > 0, `${message}: 결과가 비어 있음`);
  if (process.env.CLOUDFLARE) { console.log(`${message}: ${rows.length}행`); continue; } // 공개 버전은 실행계획과 시험을 브라우저가 맡는다.
  const { root } = JSON.parse(await post("/api/plan", { spec }));
  assert.ok(root, `${message}: 실행계획이 없음`);
  const advice = (await post("/api/advise", { spec })).trim().split("\n").map((line) => JSON.parse(line)).at(-1);
  assert.ok(advice.advice, `${message}: 개선 방법이 없음`);
  console.log(`${message}: ${rows.length}행`);
}
