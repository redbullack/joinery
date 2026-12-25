-- 로그인, 저장한 쿼리, 사용량을 두는 시스템 DB(D1). 예제 데이터와는 다른 DB라서 조회 화면에서 이 테이블을 읽을 길이 없다.
CREATE TABLE "user" (
  "id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "email" TEXT NOT NULL UNIQUE, "emailVerified" INTEGER NOT NULL,
  "image" TEXT, "createdAt" TEXT NOT NULL, "updatedAt" TEXT NOT NULL
);
CREATE TABLE "session" (
  "id" TEXT PRIMARY KEY, "expiresAt" TEXT NOT NULL, "token" TEXT NOT NULL UNIQUE, "createdAt" TEXT NOT NULL, "updatedAt" TEXT NOT NULL,
  "ipAddress" TEXT, "userAgent" TEXT, "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
);
CREATE TABLE "account" (
  "id" TEXT PRIMARY KEY, "accountId" TEXT NOT NULL, "providerId" TEXT NOT NULL, "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "accessToken" TEXT, "refreshToken" TEXT, "idToken" TEXT, "accessTokenExpiresAt" TEXT, "refreshTokenExpiresAt" TEXT, "scope" TEXT, "password" TEXT,
  "createdAt" TEXT NOT NULL, "updatedAt" TEXT NOT NULL
);
CREATE TABLE "verification" (
  "id" TEXT PRIMARY KEY, "identifier" TEXT NOT NULL, "value" TEXT NOT NULL, "expiresAt" TEXT NOT NULL, "createdAt" TEXT NOT NULL, "updatedAt" TEXT NOT NULL
);
CREATE INDEX session_user ON "session" ("userId");
CREATE INDEX account_user ON "account" ("userId");
CREATE INDEX verification_identifier ON "verification" ("identifier");

-- 로그인 성공(failure가 NULL)과 실패를 90일 동안 남긴다.
CREATE TABLE sign_in_log (at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, provider TEXT NOT NULL, user_id TEXT, failure TEXT);
CREATE INDEX sign_in_log_at ON sign_in_log (at);

CREATE TABLE saved_query (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  visibility  TEXT NOT NULL CHECK (visibility IN ('private', 'link', 'public')),
  spec        TEXT NOT NULL CHECK (json_valid(spec)),
  result      TEXT NOT NULL CHECK (json_valid(result)),
  updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX saved_query_owner ON saved_query (owner_id, updated_at DESC);
CREATE INDEX saved_query_public ON saved_query (updated_at DESC) WHERE visibility = 'public';

-- 예제 데이터는 바뀌지 않으므로 한 번 조회한 결과를 다시 쓴다. 자리 수를 정해 두고 덮어써서 끝없이 커지지 않게 한다.
CREATE TABLE result_cache (slot INTEGER PRIMARY KEY, key TEXT NOT NULL, result TEXT NOT NULL);
-- 무료 한도를 다 쓰면 로그인까지 멈춘다. 하루에 쓴 양을 세어 그 전에 멈춘다. name은 rows_read(D1 조회), index_trials(PostgreSQL 인덱스 시험), ai로 시작하는 것(AI 호출)이다.
CREATE TABLE daily_usage (day TEXT NOT NULL, name TEXT NOT NULL, amount INTEGER NOT NULL, PRIMARY KEY (day, name));
