import type { Catalog } from "../spec";
import type { Plan } from "../plan";

export type Cell = string | number | boolean | null;

export type IndexSpec = { table: string; columns: string[] };
export type IndexTrial = { beforeMs: number; afterMs: number; used: boolean };

/** rowsRead는 결과를 만들려고 DB가 읽은 행 수. 알려 주는 DB에서만 채운다. ms가 없으면 부른 쪽에서 잰다. */
export type RunResult = { rows: Cell[][]; ms?: number; rowsRead?: number; cached?: boolean };

/** DB 종류마다 다른 부분만 모은 것. 새 DB는 이 형태를 구현해 추가한다. */
export type Source = {
  catalog(): Promise<Catalog>;
  run(sql: string, values: string[]): Promise<RunResult>;
  explain(sql: string, values: string[]): Promise<Plan>;
  /** 인덱스를 잠시 만들어 효과를 재고 되돌린다. 되돌릴 수 없는 DB에는 없다. */
  tryIndexes?(sql: string, values: string[], indexes: IndexSpec[]): Promise<IndexTrial>;
};

export const TIMEOUT_MS = 8000;
/** 이보다 종류가 많은 열은 목록으로 고르지 않는다. */
export const MAX_LISTED_VALUES = 12;
