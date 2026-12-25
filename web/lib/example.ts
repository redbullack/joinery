import { assemble } from "./draft";
import type { Catalog } from "./spec";

/** 빈 화면 대신 바로 고쳐 볼 수 있는 예제로 시작한다. */
export const exampleSpec = (shop: Catalog) => assemble({
  columns: [{ table: "orders", column: "ordered_at", bucket: "month" }, { table: "order_items", column: "amount", aggregate: "sum" }],
  filters: [], sort: { index: 0, direction: "asc" }, limit: 100,
}, shop);
