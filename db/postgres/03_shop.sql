-- 예제 데이터: 가상의 온라인 쇼핑몰. 화면에 보이는 한글 이름은 COMMENT에서 읽는다.
-- 외래 키 열의 인덱스는 일부러 만들지 않았다. 성능 화면에서 직접 찾아 보기 위해서다.
\connect shop
SET ROLE shop_owner;
SELECT setseed(0.42);

CREATE TABLE categories (
  id    integer PRIMARY KEY,
  name  text    NOT NULL
);
CREATE TABLE products (
  id          integer  PRIMARY KEY,
  category_id integer  NOT NULL REFERENCES categories,
  name        text     NOT NULL,
  price       integer  NOT NULL
);
CREATE TABLE customers (
  id        integer  PRIMARY KEY,
  name      text     NOT NULL,
  region    text     NOT NULL,
  joined_on date     NOT NULL
);
CREATE TABLE orders (
  id          integer    PRIMARY KEY,
  customer_id integer    NOT NULL REFERENCES customers,
  ordered_at  timestamp  NOT NULL,
  status      text       NOT NULL,
  channel     text       NOT NULL
);
CREATE TABLE order_items (
  id         integer  PRIMARY KEY,
  order_id   integer  NOT NULL REFERENCES orders,
  product_id integer  NOT NULL REFERENCES products,
  quantity   integer  NOT NULL,
  amount     integer  NOT NULL
);

INSERT INTO categories
SELECT n, (ARRAY['문구', '생활가전', '운동용품', '식품', '의류', '도서', '반려동물', '주방용품'])[n]
  FROM generate_series(1, 8) AS n;

INSERT INTO products
SELECT n, 1 + n % 8,
       (ARRAY['문구 세트', '무선 청소기', '요가 매트', '원두', '셔츠', '소설', '사료', '머그컵'])[1 + n % 8] || ' ' || n,
       (ARRAY[8, 180, 35, 18, 42, 15, 30, 12])[1 + n % 8] * 1000 + (n * 37 % 20) * 500
  FROM generate_series(1, 400) AS n;

INSERT INTO customers
SELECT n, '고객 ' || lpad(n::text, 5, '0'),
       (ARRAY['서울', '서울', '서울', '경기', '경기', '경기', '부산', '대구', '충남', '광주'])[1 + floor(random() * 10)::int],
       date '2024-01-01' + floor(random() * 1000)::int
  FROM generate_series(1, 20000) AS n;

-- 연말로 갈수록 주문이 늘어난다.
INSERT INTO orders
SELECT n, 1 + floor(20000 * power(random(), 1.6))::int, at,
       CASE WHEN r < 0.90 THEN '배송 완료' WHEN r < 0.95 THEN '취소' WHEN r < 0.98 THEN '반품' ELSE '준비 중' END,
       CASE WHEN c < 0.62 THEN '모바일' WHEN c < 0.92 THEN '웹' ELSE '전화' END
  FROM (SELECT n, random() AS r, random() AS c,
               timestamp '2025-01-01' + power(random(), 0.8) * interval '710 days' AS at
          FROM generate_series(1, 200000) AS n) AS s;

INSERT INTO order_items
SELECT row_number() OVER (), s.order_id, s.product_id, s.quantity, s.quantity * p.price
  FROM (SELECT o.id AS order_id, 1 + floor(400 * power(random(), 1.3))::int AS product_id, 1 + floor(random() * 3)::int AS quantity
          FROM orders o CROSS JOIN LATERAL generate_series(1, 1 + o.id % 4) AS g) AS s
  JOIN products p ON p.id = s.product_id;

COMMENT ON TABLE categories IS '상품 분류';
COMMENT ON TABLE products IS '상품';
COMMENT ON TABLE customers IS '고객';
COMMENT ON TABLE orders IS '주문';
COMMENT ON TABLE order_items IS '주문 상품';
COMMENT ON COLUMN categories.id IS '분류 번호';
COMMENT ON COLUMN categories.name IS '분류 이름';
COMMENT ON COLUMN products.id IS '상품 번호';
COMMENT ON COLUMN products.category_id IS '분류 번호';
COMMENT ON COLUMN products.name IS '상품 이름';
COMMENT ON COLUMN products.price IS '판매 가격';
COMMENT ON COLUMN customers.id IS '고객 번호';
COMMENT ON COLUMN customers.name IS '고객 이름';
COMMENT ON COLUMN customers.region IS '지역';
COMMENT ON COLUMN customers.joined_on IS '가입일';
COMMENT ON COLUMN orders.id IS '주문 번호';
COMMENT ON COLUMN orders.customer_id IS '고객 번호';
COMMENT ON COLUMN orders.ordered_at IS '주문 일시';
COMMENT ON COLUMN orders.status IS '주문 상태';
COMMENT ON COLUMN orders.channel IS '주문 경로';
COMMENT ON COLUMN order_items.id IS '주문 상품 번호';
COMMENT ON COLUMN order_items.order_id IS '주문 번호';
COMMENT ON COLUMN order_items.product_id IS '상품 번호';
COMMENT ON COLUMN order_items.quantity IS '수량';
COMMENT ON COLUMN order_items.amount IS '금액';

GRANT USAGE ON SCHEMA public TO shop_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO shop_reader;
ANALYZE;
