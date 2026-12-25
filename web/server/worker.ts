import { env } from "cloudflare:workers";
import { z } from "zod";
import { compile, SpecError } from "@/lib/compile";
import { assemble, draftByRules } from "@/lib/draft";
import { CATALOGS } from "@/lib/sample";
import { querySpecSchema, type QuerySpec } from "@/lib/spec";
import type { Session } from "@/lib/session";
import { VISIBILITIES } from "@/lib/visibility";
import { advise } from "./advisor";
import { AiError, isAiReady } from "./ai";
import { availableProviders, deleteAccount, getViewer, handleAuth } from "./auth";
import { draftByAi } from "./draft-ai";
import { describeError, handle, readBody } from "./http";
import { HttpError } from "./http-error";
import { postgresAnalyzer } from "./postgres";
import { limit } from "./rate-limit";
import { runSpec } from "./run";
import { createSaved, deleteSaved, getSaved, listMine, listPublic, updateSaved } from "./saved";
import { requireHuman } from "./turnstile";
import { addUsage, checkUsage } from "./usage";

/** 화면은 미리 만든 파일을 Cloudflare가 바로 보내고, 여기에는 /api 요청만 온다. */

type Handler = (request: Request, id: string) => Promise<Response>;

const specBody = z.object({ spec: querySpecSchema });
const title = z.string().trim().min(1).max(80);
const visibility = z.enum(VISIBILITIES);

/** 누구의 요청인지에 따라 횟수를 센다. */
const limitViewer = async (request: Request, name: "ai" | "run" | "trial") => limit(request, name, (await getViewer(request))?.id);

async function requireViewer(request: Request) {
  const viewer = await getViewer(request);
  if (!viewer) throw new HttpError(401, "Please sign in first.");
  return viewer;
}

/** 실행계획과 인덱스 시험은 PostgreSQL만 서버에서 한다. SQLite는 브라우저의 사본에서 한다(lib/sandbox.ts). */
function postgresQuery(spec: QuerySpec) {
  if (spec.source !== "neon") throw new HttpError(400, "SQLite is analyzed in the browser.");
  return { spec, catalog: CATALOGS.neon, compiled: compile(spec, CATALOGS.neon) };
}

const session: Handler = async (request) => Response.json({
  viewer: await getViewer(request), aiReady: isAiReady(), providers: availableProviders(), turnstileKey: env.TURNSTILE_SITE_KEY ?? null,
} satisfies Session);

const signIn: Handler = async (request) => {
  await limit(request, "login");
  return handleAuth(request);
};

const run: Handler = async (request) => {
  await limitViewer(request, "run");
  return Response.json(await runSpec((await readBody(request, specBody)).spec));
};

const plan: Handler = async (request) => {
  await limitViewer(request, "run");
  const { compiled } = postgresQuery((await readBody(request, specBody)).spec);
  return Response.json(await postgresAnalyzer.explain(compiled.sql, compiled.values));
};

/** 인덱스 시험은 Neon에 가장 부담이 커서 1분 횟수, 하루 횟수, 봇 확인을 모두 거친다. 분석이 몇 초 걸리므로 진행 상황을 한 줄에 JSON 하나씩 흘려보낸다. */
const adviseQuery: Handler = async (request) => {
  await limitViewer(request, "trial");
  const { spec, token } = await readBody(request, specBody.extend({ token: z.string().min(1).max(2048) }));
  const query = postgresQuery(spec);
  await checkUsage("index_trials");
  await requireHuman(request, token);
  const analyzer = {
    ...postgresAnalyzer,
    async tryIndexes(...input: Parameters<typeof postgresAnalyzer.tryIndexes>) {
      await addUsage("index_trials", 1);
      return postgresAnalyzer.tryIndexes(...input);
    },
  };
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: object) => {
        if (!open) return;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { open = false; } // 사용자가 화면을 떠난 경우
      };
      try {
        send({ advice: await advise({ ...query, analyzer, onStep: (step) => send({ step }) }) });
      } catch (error) {
        send({ error: describeError(error).message });
      }
      if (open) controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
};

/** 문장을 노드 구성으로 바꾼다. AI를 쓸 수 없으면 규칙으로 해석한다. */
const draft: Handler = async (request) => {
  await limitViewer(request, "ai");
  const { message, spec } = await readBody(request, z.object({ message: z.string().trim().min(1).max(500), spec: querySpecSchema }));
  const catalog = CATALOGS[spec.source];
  let notice: string | null = null;
  if (isAiReady()) {
    try {
      return Response.json({ by: "ai", spec: await draftByAi(message, catalog, spec), notice });
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      notice = error.message;
    }
  }
  const found = draftByRules(message, catalog);
  if (!found) throw new SpecError(`${notice ? `${notice} ` : ""}I didn't understand that. Try naming a value and a grouping, like “monthly sales” or “top 5 regions by number of orders”.`);
  const drafted = assemble(found, catalog);
  compile(drafted, catalog);
  return Response.json({ by: "rules", spec: drafted, notice });
};

const listQueries: Handler = async (request) => {
  const viewer = await getViewer(request);
  const [mine, shared] = await Promise.all([viewer ? listMine(viewer.id) : [], listPublic(viewer?.id ?? null)]);
  return Response.json({ mine, shared });
};

const readQuery: Handler = async (request, id) => {
  const found = await getSaved(id, (await getViewer(request))?.id ?? null);
  if (!found) throw new HttpError(404, "This query is not available.");
  return Response.json(found);
};

const saveQuery: Handler = async (request) => {
  const viewer = await requireViewer(request);
  await limit(request, "save", viewer.id);
  const body = await readBody(request, z.object({ title, visibility, spec: querySpecSchema }));
  // 결과는 브라우저가 보낸 것을 믿지 않고 서버에서 다시 실행해 저장한다.
  return Response.json({ id: await createSaved(viewer.id, body.title, body.visibility, body.spec, await runSpec(body.spec)) }, { status: 201 });
};

const changeQuery: Handler = async (request, id) => {
  const viewer = await requireViewer(request);
  await limit(request, "save", viewer.id);
  const change = await readBody(request, z.object({ title, visibility, spec: querySpecSchema }).partial());
  const result = change.spec && (await runSpec(change.spec));
  if (!(await updateSaved(id, viewer.id, { ...change, result }))) throw new HttpError(404, "This query is not available.");
  return Response.json({ ok: true });
};

const deleteQuery: Handler = async (request, id) => {
  const viewer = await requireViewer(request);
  if (!(await deleteSaved(id, viewer.id))) throw new HttpError(404, "This query is not available.");
  return Response.json({ ok: true });
};

const closeAccount: Handler = async (request) => {
  await deleteAccount((await requireViewer(request)).id);
  return Response.json({ ok: true });
};

const QUERY_PATH = /^\/api\/queries\/([0-9a-f-]{36})$/;
const ROUTES: [method: string, path: RegExp, handler: Handler][] = [
  ["GET", /^\/api\/session$/, session],
  // 쓰는 로그인 기능만 연다. better-auth의 나머지 주소는 404다.
  ["POST", /^\/api\/auth\/(?:sign-in\/social|sign-out)$/, signIn],
  ["GET", /^\/api\/auth\/callback\/(?:google|github)$/, signIn],
  ["DELETE", /^\/api\/account$/, closeAccount],
  ["POST", /^\/api\/run$/, run],
  ["POST", /^\/api\/plan$/, plan],
  ["POST", /^\/api\/advise$/, adviseQuery],
  ["POST", /^\/api\/draft$/, draft],
  ["GET", /^\/api\/queries$/, listQueries],
  ["POST", /^\/api\/queries$/, saveQuery],
  ["GET", QUERY_PATH, readQuery],
  ["PATCH", QUERY_PATH, changeQuery],
  ["DELETE", QUERY_PATH, deleteQuery],
];

const worker = {
  fetch: handle(async (request) => {
    const { pathname } = new URL(request.url);
    for (const [method, path, handler] of ROUTES) {
      const match = request.method === method && path.exec(pathname);
      if (match) return handler(request, match[1]);
    }
    throw new HttpError(404, "Not found.");
  }),
};
export default worker;
