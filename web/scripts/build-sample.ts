import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { CATALOGS, createRows, sampleSql } from "../lib/sample.ts";

/** 같은 예제 데이터를 D1에 넣을 SQL과 브라우저가 내려받을 SQLite 파일로 만든다. */
const root = new URL("..", import.meta.url);
for (const directory of [".generated/", "public/"]) mkdirSync(new URL(directory, root), { recursive: true });

const rows = createRows();
for (const { name, rows: expected } of CATALOGS.d1.tables)
  if (rows[name].length !== expected) throw new Error(`${name}: 카탈로그는 ${expected}행인데 ${rows[name].length}행을 만들었습니다.`);

const statements = sampleSql("SQLite", rows);
writeFileSync(new URL(".generated/sample.sql", root), `${statements.join("\n")}\n`);

const file = new URL("public/sample.sqlite", root);
rmSync(file, { force: true });
const db = new DatabaseSync(file);
db.exec("PRAGMA journal_mode = OFF");
db.exec(statements.join("\n"));
db.exec("VACUUM");
db.close();
console.log("예제 데이터를 만들었습니다");
