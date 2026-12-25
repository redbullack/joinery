import * as draft from "@/app/api/draft/route";
import * as saved from "@/app/api/queries/[id]/route";
import * as queries from "@/app/api/queries/route";
import * as run from "@/app/api/run/route";
import { isAiReady } from "@/lib/ai";
import { handle, HttpError } from "@/lib/http";
import { getSaved, listMine, listPublic } from "@/lib/saved";
import { auth, getViewer } from "./auth";
import { limit } from "./rate-limit";

/**
 * 공개 버전의 서버. 화면은 미리 만든 파일을 Cloudflare가 바로 보내고, 여기에는 /api 요청만 온다.
 * 조회와 저장은 Docker 버전과 같은 코드를 쓴다. DB에 닿는 부분만 wrangler.jsonc의 alias로 바뀐다.
 */

type Handler = (request: Request, id: string) => Promise<Response>;

const withId = (work: typeof saved.PATCH): Handler => (request, id) => work(request, { params: Promise.resolve({ id }) });

const signIn: Handler = async (request) => {
  if (request.method === "POST") await limit(request, "login");
  return auth(request).handler(request);
};

const ROUTES: [method: string, path: RegExp, handler: Handler][] = [
  ["POST", /^\/api\/run$/, run.POST],
  ["POST", /^\/api\/draft$/, draft.POST],
  ["POST", /^\/api\/queries$/, queries.POST],
  ["PATCH", /^\/api\/queries\/([0-9a-f-]{36})$/, withId(saved.PATCH)],
  ["DELETE", /^\/api\/queries\/([0-9a-f-]{36})$/, withId(saved.DELETE)],
  ["GET", /^\/api\/auth\//, signIn],
  ["POST", /^\/api\/auth\//, signIn],
  // 아래 셋은 Docker 버전에서 화면을 그릴 때 서버가 직접 읽는 값이다.
  ["GET", /^\/api\/session$/, async (request) => Response.json({ viewer: await getViewer(request), aiReady: isAiReady() })],
  ["GET", /^\/api\/queries$/, async (request) => {
    const viewer = await getViewer(request);
    const [mine, shared] = await Promise.all([viewer ? listMine(viewer.id) : [], listPublic(viewer?.id ?? null)]);
    return Response.json({ mine, shared });
  }],
  ["GET", /^\/api\/queries\/([0-9a-f-]{36})$/, async (request, id) => {
    const found = await getSaved(id, (await getViewer(request))?.id ?? null);
    if (!found) throw new HttpError(404, "볼 수 없는 쿼리입니다.");
    return Response.json(found);
  }],
];

const worker = {
  fetch: handle(async (request) => {
    const { pathname } = new URL(request.url);
    for (const [method, path, handler] of ROUTES) {
      const match = request.method === method && path.exec(pathname);
      if (match) return handler(request, match[1]);
    }
    throw new HttpError(404, "없는 주소입니다.");
  }),
};
export default worker;
