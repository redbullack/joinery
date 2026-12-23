import { emptySpec, type Catalog, type CatalogColumn, type QuerySpec } from "@/lib/spec";

const column = (name: string, label: string, kind: CatalogColumn["kind"], extra: Partial<CatalogColumn> = {}): CatalogColumn =>
  ({ name, label, kind, unique: false, references: null, ...extra });

export const shop: Catalog = {
  source: "shop", title: "쇼핑몰", engine: "PostgreSQL",
  tables: [
    { name: "customers", label: "고객", rows: 20000, indexes: [{ name: "customers_pkey", columns: ["id"] }], columns: [
      column("id", "고객 번호", "number", { unique: true }), column("name", "고객 이름", "text"), column("region", "지역", "text"), column("joined_on", "가입일", "date")] },
    { name: "orders", label: "주문", rows: 200000, indexes: [{ name: "orders_pkey", columns: ["id"] }], columns: [
      column("id", "주문 번호", "number", { unique: true }),
      column("customer_id", "고객 번호", "number", { references: { table: "customers", column: "id" } }),
      column("ordered_at", "주문 일시", "datetime"), column("status", "주문 상태", "text")] },
    { name: "order_items", label: "주문 상품", rows: 500000, indexes: [{ name: "order_items_pkey", columns: ["id"] }], columns: [
      column("id", "주문 상품 번호", "number", { unique: true }),
      column("order_id", "주문 번호", "number", { references: { table: "orders", column: "id" } }),
      column("quantity", "수량", "number"), column("amount", "금액", "number")] },
  ],
};

export const spec = (change: Partial<QuerySpec>): QuerySpec => ({ ...emptySpec("shop"), ...change });
export const orders = { id: "t1", name: "orders", x: 0, y: 0 };
export const items = { id: "t2", name: "order_items", x: 0, y: 0 };
export const itemsToOrders = { id: "j1", from: { table: "t2", column: "order_id" }, to: { table: "t1", column: "id" }, type: "inner" as const };
