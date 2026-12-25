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
type RateLimiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

declare module "cloudflare:workers" {
  export const env: {
    APP_DB: D1; SHOP_DB: D1; SUPPORT_DB: D1;
    AI_LIMIT: RateLimiter; RUN_LIMIT: RateLimiter; SAVE_LIMIT: RateLimiter; LOGIN_LIMIT: RateLimiter;
  };
  export function waitUntil(work: Promise<unknown>): void;
}
