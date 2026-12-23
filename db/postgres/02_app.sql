\connect joinery

-- Better Auth가 쓰는 테이블. 라이브러리의 compileMigrations()로 만든 정의를 그대로 옮겼다.
CREATE TABLE "user" (
  "id" text PRIMARY KEY, "name" text NOT NULL, "email" text NOT NULL UNIQUE, "emailVerified" boolean NOT NULL,
  "image" text, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "session" (
  "id" text PRIMARY KEY, "expiresAt" timestamptz NOT NULL, "token" text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL,
  "ipAddress" text, "userAgent" text, "userId" text NOT NULL REFERENCES "user" ON DELETE CASCADE
);
CREATE TABLE "account" (
  "id" text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL
);
CREATE TABLE "verification" (
  "id" text PRIMARY KEY, "identifier" text NOT NULL, "value" text NOT NULL, "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "session" ("userId");
CREATE INDEX ON "account" ("userId");
CREATE INDEX ON "verification" ("identifier");

-- 저장한 쿼리. spec은 노드 구성, result는 저장할 때의 결과다.
CREATE TABLE saved_query (
  id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    text         NOT NULL REFERENCES "user" ON DELETE CASCADE,
  title       text         NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  visibility  text         NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'link', 'public')),
  spec        jsonb        NOT NULL,
  result      jsonb        NOT NULL,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX ON saved_query (owner_id, updated_at DESC);
CREATE INDEX ON saved_query (updated_at DESC) WHERE visibility = 'public';
