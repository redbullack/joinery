import "server-only";
import type { Catalog, SourceId } from "../spec";
import { createMySqlSource } from "./mysql";
import { createPostgresSource } from "./postgres";
import type { Source } from "./types";

const CATALOG_TTL_MS = 5 * 60_000;

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 환경 변수가 없습니다.`);
  return value;
}

// 개발 서버가 모듈을 다시 읽어도 연결 풀이 늘어나지 않도록 전역에 둔다.
const store = globalThis as typeof globalThis & {
  joinerySources?: Partial<Record<SourceId, Source>>;
  joineryCatalogs?: Partial<Record<SourceId, { at: number; value: Promise<Catalog> }>>;
};

export function getSource(id: SourceId): Source {
  const sources = (store.joinerySources ??= {});
  return (sources[id] ??= id === "shop"
    ? createPostgresSource("쇼핑몰", env("SHOP_READER_URL"), env("SHOP_OWNER_URL"))
    : createMySqlSource("고객센터", env("SUPPORT_READER_URL")));
}

export function getCatalog(id: SourceId): Promise<Catalog> {
  const catalogs = (store.joineryCatalogs ??= {});
  const cached = catalogs[id];
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) return cached.value;
  const value = getSource(id).catalog();
  value.catch(() => { delete catalogs[id]; }); // 실패한 결과는 기억하지 않는다.
  catalogs[id] = { at: Date.now(), value };
  return value;
}

export const getCatalogs = () => Promise.all([getCatalog("shop"), getCatalog("support")]);
