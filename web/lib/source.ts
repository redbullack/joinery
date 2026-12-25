import type { Plan } from "./plan";

export type Cell = string | number | boolean | null;

export type IndexSpec = { table: string; columns: string[] };
export type IndexTrial = { beforeMs: number; afterMs: number; used: boolean };
/** rowsRead는 결과를 만들려고 DB가 읽은 행 수. D1만 알려 준다. */
export type RunResult = { rows: Cell[][]; ms: number; rowsRead?: number };

/** 성능을 분석하는 데 필요한 것. PostgreSQL은 서버가, SQLite는 브라우저가 구현한다. */
export type Analyzer = {
  explain(sql: string, values: string[]): Promise<Plan>;
  /** 인덱스를 잠시 만들어 효과를 재고 되돌린다. */
  tryIndexes(sql: string, values: string[], indexes: IndexSpec[]): Promise<IndexTrial>;
};
