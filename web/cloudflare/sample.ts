import type { Catalog, CatalogColumn, CatalogTable, ColumnKind, SourceId } from "../lib/spec";

/**
 * 공개 버전(D1)의 예제 데이터와 카탈로그. db/의 PostgreSQL, MySQL 예제와 같은 구조를 약 1/25로 줄였다.
 * D1 무료 한도는 하루에 읽은 행 500만, 쓴 행 10만이라 전체를 읽는 조회 한 번이 4만 행 정도가 되게 맞췄다.
 * 항상 같은 값이 나오므로 D1에 넣은 것과 브라우저의 시험용 사본이 똑같다.
 */

type Row = (string | number | null)[];
type Sample = { catalog: Catalog; rows: Record<string, Row[]> };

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

const CATEGORIES = ["문구", "생활가전", "운동용품", "식품", "의류", "도서", "반려동물", "주방용품"];
const PRODUCTS = ["문구 세트", "무선 청소기", "요가 매트", "원두", "셔츠", "소설", "사료", "머그컵"];
const PRICES = [8, 180, 35, 18, 42, 15, 30, 12];
const REGIONS = ["서울", "서울", "서울", "경기", "경기", "경기", "부산", "대구", "충남", "광주"];
const TEAMS = ["배송팀", "결제팀", "상품팀"];
const TOPICS = ["배송", "결제", "교환", "상품", "계정"];
const PRIORITIES = ["긴급", "높음", "높음", "보통", "보통", "보통", "보통", "낮음", "낮음", "낮음"];
const listed = (values: string[]) => ({ values: [...new Set(values)].sort((a, b) => a.localeCompare(b, "ko")) });

const SHOP: Catalog = {
  source: "shop", title: "쇼핑몰", engine: "SQLite", bounded: true,
  tables: [
    table("categories", "상품 분류", 8, [column("id", "분류 번호", "number"), column("name", "분류 이름", "text", listed(CATEGORIES))]),
    table("products", "상품", 400, [column("id", "상품 번호", "number"), link("category_id", "분류 번호", "categories"), column("name", "상품 이름", "text"), column("price", "판매 가격", "number")]),
    table("customers", "고객", 2000, [column("id", "고객 번호", "number"), column("name", "고객 이름", "text"), column("region", "지역", "text", listed(REGIONS)), column("joined_on", "가입일", "date")]),
    table("orders", "주문", 8000, [
      column("id", "주문 번호", "number"), link("customer_id", "고객 번호", "customers"), column("ordered_at", "주문 일시", "datetime"),
      column("status", "주문 상태", "text", listed(["배송 완료", "취소", "반품", "준비 중"])), column("channel", "주문 경로", "text", listed(["모바일", "웹", "전화"]))]),
    table("order_items", "주문 상품", 20000, [
      column("id", "주문 상품 번호", "number"), link("order_id", "주문 번호", "orders"), link("product_id", "상품 번호", "products"), column("quantity", "수량", "number"), column("amount", "금액", "number")]),
  ],
};

const SUPPORT: Catalog = {
  source: "support", title: "고객센터", engine: "SQLite", bounded: true,
  tables: [
    table("agents", "상담원", 24, [column("id", "상담원 번호", "number"), column("name", "상담원 이름", "text"), column("team", "팀", "text", listed(TEAMS))]),
    table("tickets", "문의", 6000, [
      column("id", "문의 번호", "number"), link("agent_id", "상담원 번호", "agents"), column("topic", "문의 유형", "text", listed(TOPICS)), column("priority", "중요도", "text", listed(PRIORITIES)),
      column("opened_at", "접수 일시", "datetime"), column("minutes", "처리 시간(분)", "number"), column("score", "만족도", "number")]),
    table("replies", "답변", 8000, [column("id", "답변 번호", "number"), link("ticket_id", "문의 번호", "tickets"), column("replied_at", "답변 일시", "datetime"), column("length", "답변 글자 수", "number")]),
  ],
};

export const SAMPLE_CATALOGS: Record<SourceId, Catalog> = { shop: SHOP, support: SUPPORT };

function shopRows(): Record<string, Row[]> {
  const random = randomFrom(42);
  const price = (id: number) => PRICES[id % 8] * 1000 + ((id * 37) % 20) * 500;
  const orders = range(8000).map((id): Row => {
    const [status, channel] = [random(), random()];
    return [
      id, 1 + Math.floor(2000 * random() ** 1.6), stamp("2025-01-01T00:00:00", random() ** 0.8 * 710 * DAY), // 연말로 갈수록 주문이 늘어난다.
      status < 0.9 ? "배송 완료" : status < 0.95 ? "취소" : status < 0.98 ? "반품" : "준비 중",
      channel < 0.62 ? "모바일" : channel < 0.92 ? "웹" : "전화",
    ];
  });
  let item = 0;
  return {
    categories: CATEGORIES.map((name, index) => [index + 1, name]),
    products: range(400).map((id) => [id, 1 + (id % 8), `${PRODUCTS[id % 8]} ${id}`, price(id)]),
    customers: range(2000).map((id) => [id, `고객 ${String(id).padStart(5, "0")}`, REGIONS[Math.floor(random() * 10)], stamp("2024-01-01T00:00:00", random() * 1000 * DAY).slice(0, 10)]),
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
    agents: range(24).map((id) => [id, `상담원 ${String(id).padStart(2, "0")}`, TEAMS[id % 3]]),
    tickets: opened.map((at, index) => [
      index + 1, 1 + Math.floor(random() * 24), pick(TOPICS), pick(PRIORITIES), stamp("2025-01-01T00:00:00", at),
      5 + Math.floor(random() ** 2 * 240), random() < 0.4 ? null : 1 + Math.floor(random() ** 0.6 * 5)]),
    replies: range(8000).map((id) => {
      const ticket = 1 + (id % 6000);
      return [id, ticket, stamp("2025-01-01T00:00:00", opened[ticket - 1] + random() * 7200), 20 + Math.floor(random() * 600)];
    }),
  };
}

export const createSample = (source: SourceId): Sample => ({ catalog: SAMPLE_CATALOGS[source], rows: source === "shop" ? shopRows() : supportRows() });

const literal = (value: string | number | null) => (value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`);

/** 외래 키 열의 인덱스는 일부러 만들지 않는다. 성능 화면에서 직접 찾아 보기 위해서다. */
export function sampleSql({ catalog, rows }: Sample): string[] {
  return catalog.tables.flatMap(({ name, columns }) => {
    const nullable = rows[name].some((row) => row.includes(null));
    const definitions = columns.map((item, index) => {
      const optional = nullable && rows[name].some((row) => row[index] === null);
      const key = item.name === "id" ? " PRIMARY KEY" : optional ? "" : " NOT NULL";
      return `${item.name} ${item.kind === "number" ? "INTEGER" : "TEXT"}${key}${item.references ? ` REFERENCES ${item.references.table} (id)` : ""}`;
    });
    // D1은 SQL 한 문장을 100KB까지만 받는다.
    const inserts = Array.from({ length: Math.ceil(rows[name].length / 500) }, (_, part) =>
      `INSERT INTO ${name} VALUES ${rows[name].slice(part * 500, (part + 1) * 500).map((row) => `(${row.map(literal).join(",")})`).join(",")};`);
    return [`CREATE TABLE ${name} (${definitions.join(", ")});`, ...inserts];
  });
}
