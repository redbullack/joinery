import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createSample, SAMPLE_CATALOGS, sampleSql } from "./sample.ts";
import type { SourceId } from "../lib/spec";

/** 같은 예제 데이터를 D1에 넣을 SQL과 브라우저가 내려받을 SQLite 파일로 만든다. */
const root = new URL("..", import.meta.url);
const sqlDir = new URL(".cloudflare/", root);
const publicDir = new URL("public/sample/", root);
for (const directory of [sqlDir, publicDir]) mkdirSync(directory, { recursive: true });

for (const source of Object.keys(SAMPLE_CATALOGS) as SourceId[]) {
  const sample = createSample(source);
  for (const { name, rows } of sample.catalog.tables)
    if (sample.rows[name].length !== rows) throw new Error(`${name}: 카탈로그는 ${rows}행인데 ${sample.rows[name].length}행을 만들었습니다.`);
  const statements = sampleSql(sample);
  writeFileSync(new URL(`${source}.sql`, sqlDir), `${statements.join("\n")}\n`);

  const file = new URL(`${source}.sqlite`, publicDir);
  rmSync(file, { force: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = OFF");
  db.exec(statements.join("\n"));
  db.exec("VACUUM");
  db.close();
}
console.log("예제 데이터를 만들었습니다: .cloudflare/*.sql, public/sample/*.sqlite");
