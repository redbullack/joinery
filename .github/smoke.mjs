// 실행 중인 앱에 문장을 보내 쿼리를 만들고, SQLite(D1)와 PostgreSQL(Neon)의 결과가 같은지 확인한다.
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const empty = { source: "d1", tables: [], joins: [], columns: [], filters: [], sort: null, limit: 100 };
const post = async (path, body) => {
  const response = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await response.text();
  assert.equal(response.status, 200, `${path}: ${text}`);
  return text;
};
const byName = (rows) => rows.toSorted((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));

let last;
for (const message of ["Monthly sales", "2026년 분류별 매출", "Top 5 regions by number of orders", "Average satisfaction by team"]) {
  const { spec } = JSON.parse(await post("/api/draft", { message, spec: empty }));
  const [d1, neon] = await Promise.all(["d1", "neon"].map(async (source) => JSON.parse(await post("/api/run", { spec: { ...spec, source } })).rows));
  assert.ok(d1.length > 0, `${message}: 결과가 비어 있음`);
  assert.deepEqual(byName(d1), byName(neon), `${message}: 두 DB의 결과가 다름`);
  console.log(`${message}: ${d1.length}행, 두 DB의 결과가 같음`);
  last = { ...spec, source: "neon" };
}

// 날짜와 숫자의 LIKE도 두 DB에서 같은 뜻이어야 한다.
for (const [column, value] of [["ordered_at", "2026-02-1%"], ["id", "10_"]]) {
  const spec = { ...empty, tables: [{ id: "t1", name: "orders", x: 0, y: 0 }], columns: [{ id: "c1", table: "t1", column: "id", aggregate: "count" }], filters: [{ id: "f1", table: "t1", column, op: "like", value }] };
  const [d1, neon] = await Promise.all(["d1", "neon"].map(async (source) => JSON.parse(await post("/api/run", { spec: { ...spec, source } })).rows[0][0]));
  assert.ok(d1 > 0 && d1 === neon, `${column} LIKE ${value}: ${d1}, ${neon}`);
}

const { root } = JSON.parse(await post("/api/plan", { spec: last }));
assert.ok(root, "실행계획이 없음");
// 토큰은 Turnstile의 테스트 키가 받아 주는 값이다.
const advise = await fetch(`${BASE}/api/advise`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ spec: last, token: "XXXX.DUMMY.TOKEN.XXXX" }) });
const text = await advise.text();
if (process.env.OFFLINE) assert.equal(advise.status, 503, text); // Turnstile 서버에 닿을 수 없는 곳에서는 막혀야 한다.
else {
  const { advice } = JSON.parse(text.trim().split("\n").at(-1));
  assert.ok(advice?.trials.length > 0, `인덱스를 시험하지 못함: ${text}`);
  console.log(`인덱스 시험: ${advice.summary}`);
}
