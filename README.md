# Joinery

SQL을 몰라도 테이블을 선으로 이어 데이터를 조회하고, **느린 이유와 개선 방법까지 확인하는** 웹 앱입니다.
비개발자가 스스로 쿼리를 만들게 돕는 것과, 쿼리 성능을 누구나 이해할 수 있게 보여 주는 것에 초점을 둔 개인 학습 프로젝트입니다.

> 쇼핑몰과 고객센터 데이터는 모두 이 프로젝트를 위해 만든 가상의 것입니다.

![편집 화면. 네 테이블을 이어 2026년 분류별 매출을 막대 차트로 보여준다](docs/images/editor.png)

## 만든 이유

그동안 Oracle만 써 와서 PostgreSQL과 MySQL을 공부하려고 시작했습니다. 두 DB의 문법과 실행계획이 어떻게 다른지 비교해 보고, SQL을 모르는 사람도 같은 일을 할 수 있는 화면을 만드는 것이 목표입니다. 개발에는 Claude Code의 도움을 받았습니다.

## 할 수 있는 일

1. **DB와 테이블을 고른다.** PostgreSQL(쇼핑몰)과 MySQL(고객센터) 예제가 들어 있습니다. 관계가 있는 테이블은 놓는 순간 선으로 이어집니다.
2. **열을 체크하고 선을 잇는다.** 합계, 평균, 월별 묶기, 조건, 정렬을 고릅니다. 선을 누르면 연결 방식(INNER, LEFT)이 바뀝니다.
3. **실행한다.** 결과를 표나 차트로 보고, 만들어진 SQL도 확인합니다. 차트의 X축과 Y축에 놓을 열, 색 구분, 선과 막대를 고를 수 있습니다.
4. **말로 만든다.** "2026년 분류별 매출"이라고 적으면 노드가 놓입니다. 그다음 직접 고칠 수 있습니다.
5. **저장하고 공유한다.** 로그인하면 노드와 결과를 저장하고 나만 보기, 링크로 공유, 전체 공개 중에서 고릅니다.

## 쿼리 성능

![성능 화면. 단계별 시간과 인덱스를 시험한 전후 시간을 보여준다](docs/images/performance.png)

실행계획을 "주문 테이블 전체 읽기: 13행을 얻으려고 199,999행을 읽음"처럼 풀어 씁니다.

개선 방법은 짐작으로 말하지 않습니다. **트랜잭션 안에서 인덱스를 만들어 전후 시간을 재고 되돌린 뒤** 효과가 있는 것만 추천합니다. 위 예시에서 인덱스를 하나씩 만들면 43ms 안팎이던 쿼리가 10ms와 34ms가 되지만, 둘을 함께 만들면 0.2ms가 됩니다. 하나씩만 시험했다면 놓쳤을 결과입니다. 인덱스는 저장을 느리게 하므로, 개수가 늘어나는 추천은 30% 넘게 더 빠를 때만 합니다.

수치는 Docker로 띄운 PostgreSQL에서 가상 데이터(주문 20만 건, 주문 상품 50만 건)로 잰 값이며 환경에 따라 달라집니다.

## AI 연결 (선택, 무료로 가능)

**키가 없어도 모든 기능이 동작합니다.** 문장 해석과 개선 추천을 규칙으로 처리합니다. AI를 연결하면 더 자유로운 문장을 이해하고, AI가 시험할 인덱스를 고르고 결과를 설명합니다. AI가 실패하거나 한도에 걸리면 규칙으로 돌아갑니다.

Gemini는 [Google AI Studio](https://aistudio.google.com/)에서 키를 만들고 `AI_MODEL`에 `gemini-3.1-flash-lite`를 넣어 확인했습니다. 키는 `.env`에만 두며 저장소에 올라가지 않습니다.

OpenAI 호환 API라면 `.env`의 세 값만 바꿔 연결합니다.

| 서비스 | `AI_BASE_URL` | 참고 |
|---|---|---|
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai/` | [무료 모델](https://ai.google.dev/gemini-api/docs/pricing), [사용 한도](https://ai.google.dev/gemini-api/docs/rate-limits) |
| Groq | `https://api.groq.com/openai/v1` | [사용 한도](https://console.groq.com/docs/rate-limits) |
| Ollama (내 PC) | `http://host.docker.internal:11434/v1` | 데이터가 밖으로 나가지 않음 |

AI에 보내는 것은 테이블 구조, 종류가 적은 열의 값 목록, 실행계획, 사용자가 적은 문장과 그때의 노드 구성(조건 값 포함)입니다. **조회 결과는 보내지 않습니다.** Gemini 무료 등급은 보낸 내용이 제품 개선에 쓰일 수 있으므로 실제 업무 데이터에는 맞지 않습니다.

## 구조

```mermaid
flowchart LR
  U[문장] --> D[AI 또는 규칙] --> N[노드 구성 JSON]
  E[캔버스 편집] --> N
  N --> C[컴파일러<br/>검사 후 SQL 생성]
  C --> P[(PostgreSQL)]
  C --> M[(MySQL)]
  P & M --> R[표, 차트, 실행계획]
```

- **AI는 SQL을 쓰지 않습니다.** AI의 답도 노드 구성으로만 받고, 실제 DB에 있는 테이블과 열인지 검사한 뒤 컴파일러가 SQL을 만듭니다.
- **조회는 읽기만 합니다.** 읽기 전용 계정과 트랜잭션, 8초 제한을 쓰고 조건 값은 SQL과 분리해 넘깁니다.
- **흔한 실수를 알려 줍니다.** 1:N 연결 때문에 합계가 부풀려질 수 있으면 실행 전에 경고합니다.
- **권한은 서버에서 확인합니다.** 남의 비공개 쿼리는 있다는 사실도 드러내지 않고 404로 답합니다.

| 위치 | 내용 |
|---|---|
| `web/lib/compile.ts` | 노드 구성을 두 DB의 SQL로 바꾸는 컴파일러 |
| `web/lib/advisor.ts` | 인덱스를 시험하고 추천하는 에이전트 |
| `web/lib/plan.ts` | 두 DB의 실행계획을 같은 모양으로 정리 |
| `web/lib/draft.ts`, `draft-ai.ts` | 문장을 노드로 바꾸는 규칙과 AI |
| `web/components/` | 캔버스, 차트, 표, 성능 화면 |
| `db/` | 예제 데이터와 저장용 테이블 |

기술: Next.js 16, React 19, TypeScript, Tailwind CSS 4, React Flow, Better Auth, PostgreSQL 18, MySQL 8.4, Docker

## 실행

Docker가 필요합니다.

```bash
cp .env.example .env   # DB_PASSWORD와 BETTER_AUTH_SECRET을 채웁니다
docker compose up -d --build --wait
```

<http://localhost:3000>에서 엽니다. 처음에는 예제 데이터를 만드느라 조금 걸립니다. 포트가 겹치면 `.env`의 `WEB_PORT`, `POSTGRES_PORT`, `MYSQL_PORT`를 바꿉니다.

테스트는 `web` 폴더에서 `npm ci && npm test`, 실행 중인 앱의 전체 흐름은 `node .github/smoke.mjs`로 확인합니다.

## 한계

- 인덱스 시험은 PostgreSQL에서만 됩니다. MySQL은 인덱스 생성을 되돌릴 수 없어 실행계획만 보고 제안합니다.
- 인덱스를 시험하는 동안 그 테이블에 쓰기가 막힙니다. 운영 DB가 아니라 복제한 DB에서 써야 합니다.
- 요청 횟수 제한을 서버 메모리에 두어, 서버를 여러 대로 늘리려면 공용 저장소로 옮겨야 합니다.
- 이메일 인증과 비밀번호 찾기는 없습니다.
