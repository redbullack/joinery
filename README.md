# Joinery

SQL을 몰라도 테이블을 선으로 이어 데이터를 조회하고, **느린 이유와 개선 방법까지 확인하는** 웹 앱입니다.
비개발자가 스스로 쿼리를 만들게 돕는 것과, 쿼리 성능을 누구나 이해할 수 있게 보여 주는 것에 초점을 둔 개인 학습 프로젝트입니다.

> 쇼핑몰과 고객 문의 데이터는 모두 이 프로젝트를 위해 만든 가상의 것입니다. 화면은 영어입니다.

![편집 화면. 네 테이블을 이어 2026년 분류별 매출을 막대 차트로 보여준다](docs/images/editor.png)

## 만든 이유

그동안 Oracle만 써 와서 PostgreSQL과 SQLite를 공부하려고 시작했습니다. 두 DB의 문법과 실행계획이 어떻게 다른지 비교해 보고, SQL을 모르는 사람도 같은 일을 할 수 있는 화면을 만드는 것이 목표입니다. 개발에는 Claude Code의 도움을 받았습니다.

## 할 수 있는 일

1. **DB를 고른다.** Cloudflare D1(SQLite)과 Neon(PostgreSQL)에 같은 데이터가 있습니다. DB를 바꿔도 노드가 그대로라 같은 쿼리를 두 DB에서 실행해 비교할 수 있습니다.
2. **열을 체크하고 선을 잇는다.** 관계가 있는 테이블은 놓는 순간 이어집니다. 합계, 평균, 월별 묶기, 조건, 정렬을 고르고, 선을 누르면 연결 방식(INNER, LEFT)이 바뀝니다.
3. **실행한다.** 결과를 표나 차트로 보고, 만들어진 SQL을 두 DB의 문법으로 비교합니다.
4. **말로 만든다.** "Sales by category in 2026"이라고 적으면 노드가 놓입니다. 한국어로 "2026년 분류별 매출"이라고 적어도 됩니다.
5. **저장하고 공유한다.** 로그인하면 노드와 결과를 저장하고 나만 보기, 링크로 공유, 전체 공개 중에서 고릅니다. 조회는 로그인하지 않아도 됩니다.

## 쿼리 성능

![성능 화면. 단계별 시간과 인덱스를 시험한 전후 시간을 보여준다](docs/images/performance.png)

실행계획을 "Orders: Read 8,000 rows to get 15"처럼 풀어 씁니다.

개선 방법은 짐작으로 말하지 않습니다. PostgreSQL에서는 **트랜잭션 안에서 인덱스를 만들어 전후 시간을 재고 되돌린 뒤** 효과가 있는 것만 추천합니다. 인덱스를 하나씩 시험한 다음 함께 만들었을 때도 재 봅니다. 위 예시에서는 3~4ms이던 쿼리가 인덱스 하나로는 2.9ms와 0.8ms, 둘을 함께 만들면 0.2ms가 됐습니다. 하나씩만 시험하면 이런 조합을 놓칩니다. 인덱스는 저장을 느리게 하므로, 개수가 늘어나는 추천은 30% 넘게 더 빠를 때만 합니다.

SQLite의 실행계획, 전체 시간, 읽은 행 수는 D1에서 가져옵니다. SQLite가 단계별 시간은 알려 주지 않아 실행 순서만 보여 줍니다. 인덱스는 같은 데이터를 브라우저에 내려받아 시험합니다.

AI를 연결하면 두 DB 모두 **AI가 실행계획을 보고 시험할 인덱스를 고르고, 잰 결과를 다시 받아 다음 시험이나 결론을 정합니다.** 추천 표시는 AI의 말이 아니라 잰 값으로 정합니다. 브라우저가 보내는 측정값은 믿을 수 없으므로 숫자와 카탈로그에 있는 이름만 받고, 저장하지 않습니다.

## 구조

```mermaid
flowchart LR
  U[문장] --> D[AI 또는 규칙] --> N[노드 구성 JSON]
  E[캔버스 편집] --> N
  N --> C[컴파일러<br/>검사 후 SQL 생성]
  C --> S[(D1 예제 데이터)]
  C --> H[Hyperdrive] --> P[(Neon PostgreSQL)]
  S & P --> R[표, 차트, 실행계획]
  L[Google, GitHub 로그인] --> Y[(D1 시스템 DB<br/>로그인, 저장한 쿼리)]
```

- **AI는 SQL을 쓰지 않습니다.** AI의 답도 노드 구성으로만 받고, 실제로 있는 테이블과 열인지 검사한 뒤 컴파일러가 SQL을 만듭니다.
- **PostgreSQL 조회는 읽기 전용 계정으로 합니다.** 5초 제한을 두고, 조건 값은 SQL과 분리해 넘깁니다. 인덱스 시험만 예제 테이블의 주인 계정으로 합니다.
- **한쪽이 멈춰도 나머지는 동작합니다.** 로그인과 저장은 D1에, 분석할 데이터는 Neon에도 두었습니다. D1의 하루 한도가 끝나면 브라우저의 SQLite로 조회합니다.
- **흔한 실수를 알려 줍니다.** 1:N 연결 때문에 합계가 부풀려질 수 있으면 실행 전에 경고합니다.
- **권한은 서버에서 확인합니다.** 남의 비공개 쿼리는 있다는 사실도 드러내지 않고 404로 답합니다.

| 위치 | 내용 |
|---|---|
| `web/lib/compile.ts` | 노드 구성을 두 DB의 SQL로 바꾸는 컴파일러 |
| `web/lib/plan.ts` | 두 DB의 실행계획을 같은 모양으로 정리 |
| `web/lib/trials.ts`, `sandbox.ts` | 인덱스 시험과 추천, 브라우저의 SQLite |
| `web/lib/draft.ts` | 영어와 한국어 문장을 노드로 바꾸는 규칙 |
| `web/server/` | Cloudflare Worker. API, 로그인, PostgreSQL, 횟수 제한 |
| `web/scripts/` | 예제 데이터, 로컬 실행, 배포 |
| `web/components/` | 캔버스, 차트, 표, 성능 화면 |

기술: Next.js 16, React 19, TypeScript, Tailwind CSS 4, React Flow, Better Auth, Cloudflare Workers, D1, Hyperdrive, Turnstile, Neon(PostgreSQL)

## 로그인과 보안

Google과 GitHub 계정(OAuth 2.0)으로만 로그인합니다. 비밀번호를 받지도 보관하지도 않습니다.

- 로그인 쿠키는 자바스크립트로 읽을 수 없고(HttpOnly) HTTPS에서만 보냅니다(Secure).
- 이름과 이메일만 저장합니다. 받은 접근 토큰, 사진, IP는 저장하지 않습니다.
- 계정은 이메일이 아니라 두 서비스가 준 고유 번호로 구분하고, 이메일이 같아도 자동으로 합치지 않습니다.
- 로그인 성공과 실패를 90일 동안 기록하고, 사용자가 계정과 저장한 쿼리를 직접 지울 수 있습니다.

이 네 가지는 `web/tests/auth.test.ts`에서 실제 서버 코드로 확인합니다.

| 기능 | 1분 횟수 제한 | 하루 한도 | Turnstile(봇 확인) |
|---|---|---|---|
| 조회 | 30번 | D1 읽기 400만 행 | |
| 로그인 | 10번 | | |
| AI(문장 해석, 성능 분석) | 10번 | 한 사람 50번(로그인 전 30번), 전체 450번 | |
| PostgreSQL 인덱스 시험 | 5번 | 인덱스 시험 300번 | 사용 |

1분 제한은 Workers의 Rate Limiting으로 로그인한 사용자나 IP마다 셉니다. 지역마다 따로 세는 대략적인 값이라, 정확해야 하는 하루 한도는 D1에 따로 셉니다.

AI의 하루 횟수는 화면의 질문 수가 아니라 **AI를 부른 횟수**입니다. 질문은 보통 1번, 성능 분석은 보통 2~5번을 씁니다. Gemini 무료 한도는 [Google이 숫자를 공개하지 않고](https://ai.google.dev/gemini-api/docs/rate-limits) 외부에서 잰 값이 하루 500번이라, 조금 적게 잡았습니다.

- 로그인하지 않은 방문자는 모두 합쳐 300번까지입니다. 방문자가 몰려도 로그인한 사용자의 몫 150번이 남습니다.
- 몫 확인과 차감을 SQL 한 문장으로 처리해, 동시에 요청해도 넘지 않습니다.
- Gemini처럼 태평양 시간 자정에 새로 시작합니다.
- IP와 사용자 번호는 알아볼 수 없는 값(HMAC)으로 바꿔 세고, 이틀쯤 지나면 지웁니다.
- 횟수는 `web/wrangler.jsonc`의 `AI_DAILY`에서 바꾸고 다시 배포합니다.

## 무료 한도 안에서 돌리기

| 한도 | 부딪힌 문제 | 해결 |
|---|---|---|
| D1 읽기 하루 500만 행 | 큰 데이터를 전부 읽으면 몇 번 만에 끝난다 | 조회 한 번이 6만~8만 행을 읽도록 데이터 크기를 맞추고, 한 번 조회한 결과를 다시 쓴다. 결과가 어느 한 테이블의 행 수를 넘지 않는 연결만 허용한다 |
| D1 쓰기 하루 10만 행 | 인덱스를 시험할 때마다 약 2만 행을 쓴다 | 브라우저의 SQLite 사본에서 시험한다 |
| 요청마다 CPU 10ms | 화면 그리기와 비밀번호 해시가 넘을 수 있다 | 화면은 미리 만든 파일로 보내고, 비밀번호를 쓰지 않는다 |
| Neon은 5분 쉬면 잠든다 | 다음 첫 조회가 느리다 | 첫 화면은 D1으로 시작한다 |

## PC에서 실행

Docker가 필요합니다. 배포한 것과 같은 코드를 켜고, Neon 대신 PostgreSQL 컨테이너를 씁니다.

```bash
cp .env.example .env   # DB_PASSWORD와 BETTER_AUTH_SECRET을 채웁니다
docker compose up -d --build --wait
```

<http://localhost:3000>에서 엽니다. 포트가 겹치면 `.env`의 `WEB_PORT`, `POSTGRES_PORT`를 바꿉니다. PC에서도 로그인하려면 Google과 GitHub에 등록한 앱의 값을 `.env`에 넣습니다. 돌아올 주소는 `http://localhost:3000/api/auth/callback/google`과 `.../github`입니다.

테스트는 `web` 폴더에서 `npm ci && npm test`, 실행 중인 앱의 전체 흐름은 `node .github/smoke.mjs`로 확인합니다.

## Cloudflare에 배포

Node.js 24와 Cloudflare, Neon의 무료 계정이 필요합니다.

```bash
cd web
npm ci
npx wrangler login
cp deploy.env.example deploy.env   # NEON_DATABASE_URL을 채웁니다
npm run deploy
```

`npm run deploy`는 없는 것만 만들므로 여러 번 실행해도 됩니다. D1 두 개, Neon의 계정 두 개와 예제 데이터, Hyperdrive 연결, Turnstile 위젯을 준비하고 올립니다. **Neon의 관리자 접속 주소는 Cloudflare에 저장하지 않습니다.**

첫 배포가 끝나면 Google과 GitHub에 등록할 주소가 나옵니다. 앱을 등록해 받은 값을 `deploy.env`에 적고 `npm run deploy`를 다시 실행하면 로그인이 켜집니다.

## AI 연결 (선택, 무료로 가능)

**키가 없어도 모든 기능이 동작합니다.** 문장 해석과 개선 추천을 규칙으로 처리합니다. AI를 연결하면 더 자유로운 문장을 이해하고, AI가 시험할 인덱스를 고르고 결과를 설명합니다. 연결이 끊기면 한 번 더 시도하고, 그래도 실패하거나 한도에 걸리면 규칙으로 돌아갑니다. 채팅 답마다 AI와 규칙 중 무엇이 답했는지 표시합니다.

Gemini는 [Google AI Studio](https://aistudio.google.com/)에서 키를 만들고 `AI_MODEL`에 `gemini-3.1-flash-lite`를 넣어 확인했습니다. 키는 PC에서 쓰는 `.env`와 배포용 `web/deploy.env`에만 두며 저장소에 올라가지 않습니다.

OpenAI 호환 API라면 세 값만 바꿔 연결합니다.

| 서비스 | `AI_BASE_URL` | 참고 |
|---|---|---|
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai/` | [무료 모델](https://ai.google.dev/gemini-api/docs/pricing), [사용 한도](https://ai.google.dev/gemini-api/docs/rate-limits) |
| Groq | `https://api.groq.com/openai/v1` | [사용 한도](https://console.groq.com/docs/rate-limits) |
| Ollama (내 PC) | `http://host.docker.internal:11434/v1` | 데이터가 밖으로 나가지 않음 |

AI에 보내는 것은 테이블 구조, 종류가 적은 열의 값 목록, 실행계획, 사용자가 적은 문장과 그때의 노드 구성(조건 값 포함)입니다. **조회 결과는 보내지 않습니다.** Gemini 무료 등급은 보낸 내용이 제품 개선에 쓰일 수 있으므로 실제 업무 데이터에는 맞지 않습니다.

## 한계

- PostgreSQL에서 인덱스를 시험하는 동안 그 테이블에 쓰기가 막힙니다. 운영 DB가 아니라 복제한 DB에서 써야 합니다.
- 데이터가 작아 시간이 몇 ms 단위입니다. 데이터가 커지면 차이도 달라집니다.
- 같은 이메일로 Google과 GitHub 계정을 모두 쓰면 먼저 가입한 쪽으로만 로그인할 수 있습니다.
