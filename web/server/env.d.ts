/** wrangler.jsonc에 연결한 것들. 쓰는 부분만 적었다. */
type D1Meta = { duration: number; rows_read: number; rows_written: number; changes: number };
type D1Result<Row> = { results: Row[]; meta: D1Meta };
type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all<Row = Record<string, unknown>>(): Promise<D1Result<Row>>;
  first<Row = Record<string, unknown>>(): Promise<Row | null>;
  run(): Promise<D1Result<never>>;
};
type D1 = { prepare(sql: string): D1Statement; batch(statements: D1Statement[]): Promise<D1Result<Record<string, unknown>>[]> };
type Hyperdrive = { connectionString: string };
type RateLimiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

declare module "cloudflare:workers" {
  export const env: {
    SYSTEM_DB: D1; SAMPLE_DB: D1;
    NEON_READER: Hyperdrive; NEON_OWNER: Hyperdrive;
    AI_LIMIT: RateLimiter; RUN_LIMIT: RateLimiter; TRIAL_LIMIT: RateLimiter; SAVE_LIMIT: RateLimiter; READ_LIMIT: RateLimiter; LOGIN_LIMIT: RateLimiter;
    AI_DAILY: { total: number; guests: number; member: number; guest: number };
    BETTER_AUTH_SECRET: string;
    GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; GITHUB_CLIENT_ID?: string; GITHUB_CLIENT_SECRET?: string;
    TURNSTILE_SITE_KEY?: string; TURNSTILE_SECRET_KEY?: string;
  };
  export function waitUntil(work: Promise<unknown>): void;
}
