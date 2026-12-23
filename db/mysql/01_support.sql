-- 예제 데이터: 가상의 고객센터. PostgreSQL과 다른 DB도 같은 화면으로 다루는지 확인하기 위해 둔다.
SET NAMES utf8mb4;
SET SESSION cte_max_recursion_depth = 200000;

CREATE TABLE agents (
  id        INT          PRIMARY KEY COMMENT '상담원 번호',
  name      VARCHAR(40)  NOT NULL COMMENT '상담원 이름',
  team      VARCHAR(20)  NOT NULL COMMENT '팀'
) COMMENT '상담원';

CREATE TABLE tickets (
  id          INT          PRIMARY KEY COMMENT '문의 번호',
  agent_id    INT          NOT NULL COMMENT '상담원 번호',
  topic       VARCHAR(20)  NOT NULL COMMENT '문의 유형',
  priority    VARCHAR(10)  NOT NULL COMMENT '중요도',
  opened_at   DATETIME     NOT NULL COMMENT '접수 일시',
  minutes     INT          NOT NULL COMMENT '처리 시간(분)',
  score       INT          NULL COMMENT '만족도',
  FOREIGN KEY (agent_id) REFERENCES agents (id)
) COMMENT '문의';

CREATE TABLE replies (
  id          INT          PRIMARY KEY COMMENT '답변 번호',
  ticket_id   INT          NOT NULL COMMENT '문의 번호',
  replied_at  DATETIME     NOT NULL COMMENT '답변 일시',
  length      INT          NOT NULL COMMENT '답변 글자 수',
  FOREIGN KEY (ticket_id) REFERENCES tickets (id)
) COMMENT '답변';

INSERT INTO agents
WITH RECURSIVE seq AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM seq WHERE n < 24)
SELECT n, CONCAT('상담원 ', LPAD(n, 2, '0')), ELT(1 + n % 3, '배송팀', '결제팀', '상품팀') FROM seq;

INSERT INTO tickets
WITH RECURSIVE seq AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM seq WHERE n < 100000)
SELECT n, 1 + FLOOR(RAND(1) * 24),
       ELT(1 + FLOOR(RAND(2) * 5), '배송', '결제', '교환', '상품', '계정'),
       ELT(1 + FLOOR(RAND(3) * 10), '긴급', '높음', '높음', '보통', '보통', '보통', '보통', '낮음', '낮음', '낮음'),
       TIMESTAMP('2025-01-01') + INTERVAL FLOOR(RAND(4) * 61344000) SECOND,
       5 + FLOOR(POW(RAND(5), 2) * 240),
       IF(RAND(6) < 0.4, NULL, 1 + FLOOR(POW(RAND(7), 0.6) * 5))
  FROM seq;

INSERT INTO replies
WITH RECURSIVE seq AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM seq WHERE n < 180000)
SELECT s.n, s.ticket_id, t.opened_at + INTERVAL FLOOR(RAND(8) * 7200) SECOND, 20 + FLOOR(RAND(9) * 600)
  FROM (SELECT n, 1 + n % 100000 AS ticket_id FROM seq) AS s
  JOIN tickets t ON t.id = s.ticket_id;

ANALYZE TABLE agents, tickets, replies;
