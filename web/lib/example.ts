import { assemble } from "./draft";
import { CATALOGS } from "./sample";

/** 빈 화면 대신 바로 고쳐 볼 수 있는 예제로 시작한다. GROUP BY는 필요할 때 켜도록 꺼 둔다. */
export const exampleSpec = () => assemble({
  columns: [{ table: "orders", column: "ordered_at" }, { table: "orders", column: "status" }, { table: "order_items", column: "amount" }],
  filters: [], sort: [{ index: 0, direction: "asc" }], limit: 100,
}, CATALOGS.d1);
