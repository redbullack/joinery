import type { Catalog, CatalogColumn, CatalogTable, ColumnKind, SourceId } from "./spec";

/**
 * 두 DB(D1, Neon)에 똑같이 넣는 예제 데이터와 그 카탈로그. 같은 노드를 두 DB에서 실행해 비교할 수 있다.
 * D1 무료 한도는 하루에 읽은 행 500만, 쓴 행 10만이라 전체를 읽는 조회 한 번이 6만~8만 행이 되게 크기를 맞췄다.
 * 항상 같은 값이 나오므로 DB에 넣은 것과 브라우저의 시험용 사본이 똑같다.
 */

type Row = (string | number | null)[];

function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const range = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
const stamp = (from: string, seconds: number) => new Date(Date.parse(`${from}Z`) + Math.floor(seconds) * 1000).toISOString().slice(0, 19).replace("T", " ");
const DAY = 86_400;

const column = (name: string, label: string, kind: ColumnKind, extra: Partial<CatalogColumn> = {}): CatalogColumn => ({ name, label, kind, unique: name === "id", references: null, ...extra });
const link = (name: string, label: string, table: string) => column(name, label, "number", { references: { table, column: "id" } });
const table = (name: string, label: string, rows: number, columns: CatalogColumn[]): CatalogTable => ({ name, label, rows, columns, indexes: [{ name: `${name}_pkey`, columns: ["id"] }] });

const CATEGORIES = ["Stationery", "Home appliances", "Sports", "Food", "Clothing", "Books", "Pets", "Kitchenware"];
const PRODUCTS = ["Pen set", "Cordless vacuum", "Yoga mat", "Coffee beans", "Shirt", "Novel", "Pet food", "Mug"];
const PRICES = [8, 180, 35, 18, 42, 15, 30, 12];
const REGIONS = ["Seoul", "Seoul", "Seoul", "Gyeonggi", "Gyeonggi", "Gyeonggi", "Busan", "Daegu", "Chungnam", "Gwangju"];
const TEAMS = ["Delivery team", "Payment team", "Product team"];
const TOPICS = ["Delivery", "Payment", "Exchange", "Product", "Account"];
const PRIORITIES = ["Urgent", "High", "High", "Normal", "Normal", "Normal", "Normal", "Low", "Low", "Low"];
const listed = (values: string[]) => ({ values: [...new Set(values)].sort() });

const TABLES: CatalogTable[] = [
  table("categories", "Categories", 8, [column("id", "Category ID", "number"), column("name", "Category", "text", listed(CATEGORIES))]),
  table("products", "Products", 400, [column("id", "Product ID", "number"), link("category_id", "Category ID", "categories"), column("name", "Product", "text"), column("price", "Price", "number")]),
  table("customers", "Customers", 2000, [column("id", "Customer ID", "number"), column("name", "Customer", "text"), column("region", "Region", "text", listed(REGIONS)), column("joined_on", "Joined on", "date")]),
  table("orders", "Orders", 8000, [
    column("id", "Order ID", "number"), link("customer_id", "Customer ID", "customers"), column("ordered_at", "Ordered at", "datetime"),
    column("status", "Status", "text", listed(["Delivered", "Cancelled", "Returned", "Preparing"])), column("channel", "Channel", "text", listed(["Mobile", "Web", "Phone"]))]),
  table("order_items", "Order items", 20000, [
    column("id", "Item ID", "number"), link("order_id", "Order ID", "orders"), link("product_id", "Product ID", "products"), column("quantity", "Quantity", "number"), column("amount", "Amount", "number")]),
  table("agents", "Agents", 24, [column("id", "Agent ID", "number"), column("name", "Agent", "text"), column("team", "Team", "text", listed(TEAMS))]),
  table("tickets", "Tickets", 6000, [
    column("id", "Ticket ID", "number"), link("agent_id", "Agent ID", "agents"), column("topic", "Topic", "text", listed(TOPICS)), column("priority", "Priority", "text", listed(PRIORITIES)),
    column("opened_at", "Opened at", "datetime"), column("minutes", "Handling time (min)", "number"), column("score", "Satisfaction", "number")]),
  table("replies", "Replies", 8000, [column("id", "Reply ID", "number"), link("ticket_id", "Ticket ID", "tickets"), column("replied_at", "Replied at", "datetime"), column("length", "Reply length", "number")]),
];

export const CATALOGS: Record<SourceId, Catalog> = {
  d1: { source: "d1", title: "Cloudflare D1", engine: "SQLite", tables: TABLES, bounded: true },
  neon: { source: "neon", title: "Neon", engine: "PostgreSQL", tables: TABLES },
};

function shopRows(): Record<string, Row[]> {
  const random = randomFrom(42);
  const price = (id: number) => PRICES[id % 8] * 1000 + ((id * 37) % 20) * 500;
  const orders = range(8000).map((id): Row => {
    const [status, channel] = [random(), random()];
    return [
      id, 1 + Math.floor(2000 * random() ** 1.6), stamp("2025-01-01T00:00:00", random() ** 0.8 * 710 * DAY), // 연말로 갈수록 주문이 늘어난다.
      status < 0.9 ? "Delivered" : status < 0.95 ? "Cancelled" : status < 0.98 ? "Returned" : "Preparing",
      channel < 0.62 ? "Mobile" : channel < 0.92 ? "Web" : "Phone",
    ];
  });
  let item = 0;
  return {
    categories: CATEGORIES.map((name, index) => [index + 1, name]),
    products: range(400).map((id) => [id, 1 + (id % 8), `${PRODUCTS[id % 8]} ${id}`, price(id)]),
    customers: range(2000).map((id) => [id, `Customer ${String(id).padStart(5, "0")}`, REGIONS[Math.floor(random() * 10)], stamp("2024-01-01T00:00:00", random() * 1000 * DAY).slice(0, 10)]),
    orders,
    order_items: orders.flatMap(([order]) => range(1 + (Number(order) % 4)).map((): Row => {
      const [product, quantity] = [1 + Math.floor(400 * random() ** 1.3), 1 + Math.floor(random() * 3)];
      return [++item, order, product, quantity, quantity * price(product)];
    })),
  };
}

function supportRows(): Record<string, Row[]> {
  const random = randomFrom(7);
  const pick = (values: string[]) => values[Math.floor(random() * values.length)];
  const opened = range(6000).map(() => random() * 710 * DAY);
  return {
    agents: range(24).map((id) => [id, `Agent ${String(id).padStart(2, "0")}`, TEAMS[id % 3]]),
    tickets: opened.map((at, index) => [
      index + 1, 1 + Math.floor(random() * 24), pick(TOPICS), pick(PRIORITIES), stamp("2025-01-01T00:00:00", at),
      5 + Math.floor(random() ** 2 * 240), random() < 0.4 ? null : 1 + Math.floor(random() ** 0.6 * 5)]),
    replies: range(8000).map((id) => {
      const ticket = 1 + (id % 6000);
      return [id, ticket, stamp("2025-01-01T00:00:00", opened[ticket - 1] + random() * 7200), 20 + Math.floor(random() * 600)];
    }),
  };
}

export const createRows = (): Record<string, Row[]> => ({ ...shopRows(), ...supportRows() });

const literal = (value: string | number | null) => (value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`);
const TYPES: Record<Catalog["engine"], Record<ColumnKind, string>> = {
  SQLite: { number: "INTEGER", text: "TEXT", date: "TEXT", datetime: "TEXT" },
  PostgreSQL: { number: "INTEGER", text: "TEXT", date: "DATE", datetime: "TIMESTAMP" },
};

/** 외래 키 열의 인덱스는 일부러 만들지 않는다. 성능 화면에서 직접 찾아 보기 위해서다. */
export function sampleSql(engine: Catalog["engine"], rows = createRows()): string[] {
  return TABLES.flatMap(({ name, columns }) => {
    const definitions = columns.map((item, index) => {
      const key = item.name === "id" ? " PRIMARY KEY" : rows[name].some((row) => row[index] === null) ? "" : " NOT NULL";
      return `${item.name} ${TYPES[engine][item.kind]}${key}${item.references ? ` REFERENCES ${item.references.table} (id)` : ""}`;
    });
    // D1은 SQL 한 문장을 100KB까지만 받는다.
    const inserts = Array.from({ length: Math.ceil(rows[name].length / 500) }, (_, part) =>
      `INSERT INTO ${name} VALUES ${rows[name].slice(part * 500, (part + 1) * 500).map((row) => `(${row.map(literal).join(",")})`).join(",")};`);
    return [`CREATE TABLE ${name} (${definitions.join(", ")});`, ...inserts];
  });
}
