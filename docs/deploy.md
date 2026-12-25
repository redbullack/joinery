# 배포와 설정

## Cloudflare에 올리기

Node.js 24와 Cloudflare, Neon의 무료 계정을 준비한다.

```bash
cd web
npm ci
npx wrangler login
cp deploy.env.example deploy.env   # NEON_DATABASE_URL을 채운다
npm run deploy
```

`npm run deploy`는 없는 것만 만들므로 여러 번 실행해도 된다. 하는 일은 다음과 같다.

1. D1 두 개(시스템, 예제 데이터)를 만들고 데이터를 넣는다.
2. Neon에 계정 두 개와 예제 데이터를 만들고 Hyperdrive로 연결한다. `joinery_reader`는 조회만 하고, `joinery_owner`는 인덱스 시험에만 쓴다. 관리자 접속 주소는 Cloudflare에 저장하지 않는다.
3. 화면과 서버를 올린다. 처음이면 `workers.dev` 주소에 쓸 이름을 묻는다.
4. Turnstile 위젯을 만들고 비밀 값을 저장한다.

`wrangler login`이 되지 않으면 환경 변수 `CLOUDFLARE_API_TOKEN`이 남아 있는지 확인한다.

## GitHub에 올리면 자동으로 배포하기

첫 배포를 PC에서 끝낸 뒤 Cloudflare의 `joinery` Worker에 저장소를 연결하고, **Settings > Build**를 다음과 같이 정한다.

| 항목 | 값 |
|---|---|
| Production branch | `main` |
| Root directory | `web` |
| Build command | `npm test && npm run build` |
| Deploy command | `npm run deploy:auto` |
| 다른 브랜치 빌드 | 끔 |

- 빌드 변수는 필요 없다. Node.js 버전은 `web/.node-version`을 따른다.
- `deploy:auto`는 D1과 Hyperdrive의 id를 지금 공개 중인 버전에서 읽어 이어 쓴다. 찾지 못하면 올리지 않는다.
- 비밀 값은 배포해도 그대로 남는다. 새로 넣거나 바꿀 때, DB를 새로 만들 때는 PC에서 `npm run deploy`를 쓴다.
- 테이블 구조를 바꾸는 일은 두 명령 모두 하지 않는다. 이미 만든 D1은 `npx wrangler d1 execute`로 따로 바꾼다.

## Google, GitHub 로그인

| 서비스 | 앱에 등록할 주소 |
|---|---|
| Google | `<주소>/api/auth/callback/google` |
| GitHub | `<주소>/api/auth/callback/github` |

- 배포용은 첫 배포가 끝나면 등록할 주소가 화면에 나온다. 받은 값을 `web/deploy.env`에 적고 다시 배포한다.
- 로컬용은 `http://localhost:3000`으로 등록하고 받은 값을 `.env`에 적는다. `WEB_PORT`를 바꿨다면 그 번호를 쓴다.
- 같은 이메일로 두 서비스를 모두 쓰면 먼저 가입한 쪽으로만 로그인된다. 계정을 자동으로 합치지 않기 때문이다.

## AI 연결

OpenAI 호환 API라면 `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` 세 값만 바꿔 연결한다. 로컬은 `.env`, 배포용은 `web/deploy.env`에 적는다. 두 파일 모두 저장소에 올라가지 않는다.

| 서비스 | `AI_BASE_URL` | 참고 |
|---|---|---|
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai/` | `gemini-3.1-flash-lite`로 확인했다. [사용 한도](https://ai.google.dev/gemini-api/docs/rate-limits) |
| Groq | `https://api.groq.com/openai/v1` | [사용 한도](https://console.groq.com/docs/rate-limits) |
| Ollama (내 PC) | `http://host.docker.internal:11434/v1` | 데이터가 밖으로 나가지 않는다 |

Gemini 무료 등급은 보낸 내용이 [제품 개선에 쓰일 수 있다](https://ai.google.dev/gemini-api/docs/pricing). 실제 업무 데이터에는 쓰지 않는다.

### 하루 횟수 바꾸기

`web/wrangler.jsonc`의 `AI_DAILY`를 고치고 다시 배포한다.

- 질문 수가 아니라 AI를 부른 횟수다. 문장 하나는 보통 1번, 성능 분석은 보통 2~5번을 쓴다.
- Gemini처럼 태평양 시간 자정(한국 시간 오후 4~5시)에 새로 시작한다.
- 로그인하지 않은 방문자는 IP로 구분한다. IP와 사용자 번호는 알아볼 수 없는 값(HMAC)으로 바꿔 세고, 이틀쯤 지나면 지운다.

## 보안 설정

- **보안 헤더**는 빌드할 때 `scripts/build-headers.ts`가 `out/_headers`로 만든다. 다른 사이트의 스크립트나 그림을 새로 쓰려면 이 파일의 정책에 주소를 더한다. 더하지 않으면 브라우저가 막는다.
- **1분 요청 제한**은 `web/wrangler.jsonc`의 `ratelimits`에서 바꾼다.
- **Dependabot**은 `.github/dependabot.yml`에 따라 매주 월요일 새 버전을 PR로 알린다. 합치면 바로 배포되므로 CI 결과를 보고 합친다. 취약점 알림은 저장소의 **Settings > Advanced Security**에서 켠다.
- 저장하는 정보나 쓰는 서비스를 바꾸면 `web/app/privacy/page.tsx`도 고친다.
