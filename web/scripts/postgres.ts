import { randomBytes } from "node:crypto";
import pg from "pg";
import { sampleSql } from "../lib/sample.ts";

/**
 * PostgreSQL에 계정 두 개와 예제 데이터를 준비한다. Neon과 PC의 Docker에서 똑같이 쓴다.
 * - joinery_owner: 예제 테이블의 주인. 인덱스 시험에만 쓴다.
 * - joinery_reader: 읽기 전용. 조회는 모두 이 계정으로 한다.
 * 비밀번호는 실행할 때마다 새로 만든다. 관리자 접속 주소는 여기서만 쓰고 앱에는 넘기지 않는다.
 */
export async function preparePostgres(adminUrl: string): Promise<{ reader: string; owner: string }> {
  const url = new URL(adminUrl);
  const secure = url.searchParams.has("sslmode");
  url.search = "";
  url.hostname = url.hostname.replace("-pooler.", "."); // Hyperdrive가 연결을 모으므로 Neon의 풀러를 거치지 않는다.
  const connect = async (connectionString: string) => {
    const client = new pg.Client({ connectionString, ssl: secure, connectionTimeoutMillis: 30_000 });
    await client.connect();
    return client;
  };
  const accountUrl = (role: string, password: string) => {
    const account = new URL(url);
    [account.username, account.password] = [role, password];
    return account;
  };
  const passwords = { joinery_owner: randomBytes(24).toString("hex"), joinery_reader: randomBytes(24).toString("hex") };

  const admin = await connect(url.href);
  try {
    for (const [role, password] of Object.entries(passwords)) {
      const { rowCount } = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      await admin.query(`${rowCount ? "ALTER" : "CREATE"} ROLE ${role} LOGIN PASSWORD '${password}'`);
      await admin.query(`ALTER ROLE ${role} SET search_path = shop`);
    }
    await admin.query("ALTER ROLE joinery_reader SET default_transaction_read_only = on");
    await admin.query(`GRANT CREATE ON DATABASE ${pg.escapeIdentifier(url.pathname.slice(1))} TO joinery_owner`);
  } finally { await admin.end(); }

  const owner = await connect(accountUrl("joinery_owner", passwords.joinery_owner).href);
  try {
    const { rows } = await owner.query<{ found: string | null }>("SELECT to_regclass('shop.replies') AS found");
    if (rows[0].found) console.log("PostgreSQL 예제 데이터: 이미 있습니다");
    else {
      console.log("PostgreSQL에 예제 데이터를 넣습니다");
      await owner.query("BEGIN"); // 도중에 끊겨도 반만 들어간 데이터가 남지 않는다.
      await owner.query("CREATE SCHEMA IF NOT EXISTS shop");
      for (const statement of sampleSql("PostgreSQL")) await owner.query(statement);
      await owner.query("GRANT USAGE ON SCHEMA shop TO joinery_reader");
      await owner.query("GRANT SELECT ON ALL TABLES IN SCHEMA shop TO joinery_reader");
      await owner.query("COMMIT");
      await owner.query("ANALYZE");
    }
  } finally { await owner.end(); }

  const result = (role: keyof typeof passwords) => {
    const account = accountUrl(role, passwords[role]);
    if (secure) account.searchParams.set("sslmode", "require");
    return account.href;
  };
  return { reader: result("joinery_reader"), owner: result("joinery_owner") };
}
