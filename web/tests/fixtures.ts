import { CATALOGS } from "@/lib/sample";
import { emptySpec, type Catalog, type QuerySpec } from "@/lib/spec";

export const postgres: Catalog = CATALOGS.neon;
export const sqlite: Catalog = CATALOGS.d1;

export const spec = (change: Partial<QuerySpec>): QuerySpec => ({ ...emptySpec("neon"), ...change });
export const orders = { id: "t1", name: "orders", x: 0, y: 0 };
export const items = { id: "t2", name: "order_items", x: 0, y: 0 };
export const itemsToOrders = { id: "j1", from: { table: "t2", column: "order_id" }, to: { table: "t1", column: "id" }, type: "inner" as const };
