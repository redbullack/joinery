import { env } from "cloudflare:workers";
import { z } from "zod";
import { compile } from "@/lib/compile";
import { assemble, draftByRules } from "@/lib/draft";
import type { Plan } from "@/lib/plan";
import { CATALOGS } from "@/lib/sample";
import { querySpecSchema, type QuerySpec } from "@/lib/spec";
import type { Session } from "@/lib/session";
import { analyze, resolveIndexes } from "@/lib/trials";
import { VISIBILITIES } from "@/lib/visibility";
import { decide, trialResults } from "./advisor";
import { AiError, createChat, isAiReady } from "./ai";
import { checkAi, spendAi } from "./ai-budget";
import { availableProviders, deleteAccount, getViewer, handleAuth } from "./auth";
import { draftByAi } from "./draft-ai";
import { describeError, handle, readBody } from "./http";
import { HttpError } from "./http-error";
import { postgresAnalyzer } from "./postgres";
import { limit } from "./rate-limit";
import { explainD1, runSpec } from "./run";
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

/** 부를 때마다 이 방문자와 사이트 전체의 하루 AI 횟수를 하나씩 쓴다. */
const chatFor = async (request: Request) => {
  const viewer = await getViewer(request);
  return createChat(() => spendAi(request, viewer?.id));
};

async function requireViewer(request: Request) {
  const viewer = await getViewer(request);
  if (!viewer) throw new HttpError(401, "Please sign in first.");
  return viewer;
}

const prepare = (spec: QuerySpec) => ({ spec, catalog: CATALOGS[spec.source], compiled: compile(spec, CATALOGS[spec.source]) });

const session: Handler = async (request) => {
  await limit(request, "read");
  const viewer = await getViewer(request);
  return Response.json({
    viewer, aiReady: isAiReady(), aiLimit: isAiReady() ? await checkAi(request, viewer?.id) : null,
    providers: availableProviders(), turnstileKey: env.TURNSTILE_SITE_KEY ?? null,
  } satisfies Session);
};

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
  const { spec, compiled } = prepare((await readBody(request, specBody)).spec);
  if (spec.source === "d1") {
    const [found, { ms, rowsRead }] = await Promise.all([explainD1(spec), runSpec(spec)]); // 시간과 읽은 행 수는 D1이 이 쿼리를 실행했을 때 알려 준 값이다.
    return Response.json({ ...found, totalMs: ms, rowsRead } satisfies Plan);
  }
  return Response.json(await postgresAnalyzer.explain(compiled.sql, compiled.values));
};

/** 인덱스 시험은 Neon에 가장 부담이 커서 1분 횟수, 하루 횟수, 봇 확인을 모두 거친다. 분석이 몇 초 걸리므로 진행 상황을 한 줄에 JSON 하나씩 흘려보낸다. */
const adviseQuery: Handler = async (request) => {
  await limitViewer(request, "trial");
  const { spec, token } = await readBody(request, specBody.extend({ token: z.string().min(1).max(2048) }));
  if (spec.source !== "neon") throw new HttpError(400, "SQLite indexes are tried in the browser.");
  const query = prepare(spec);
  await checkUsage("index_trials");
  await requireHuman(request, token);
  const analyzer = {
    ...postgresAnalyzer,
    async tryIndexes(...input: Parameters<typeof postgresAnalyzer.tryIndexes>) {
      await addUsage("index_trials", 1);
      return postgresAnalyzer.tryIndexes(...input);
    },
  };
  const chat = await chatFor(request);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: object) => {
        if (!open) return;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { open = false; } // 사용자가 화면을 떠난 경우
      };
      try {
        send({ advice: await analyze({ ...query, analyzer, onStep: (step) => send({ step }) }, isAiReady() ? (trials, plan) => decide(chat, query, plan, trials) : null) });
      } catch (error) {
        send({ error: describeError(error).message });
      }
      if (open) controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
};

/** D1의 인덱스 시험은 브라우저의 사본에서 한다. 여기서는 AI가 잰 결과를 보고 다음에 할 일만 정한다. */
const decideNext: Handler = async (request) => {
  await limitViewer(request, "ai");
  const { spec, trials } = await readBody(request, specBody.extend({ trials: trialResults }));
  if (spec.source !== "d1") throw new HttpError(400, "PostgreSQL indexes are tried on the server.");
  if (!isAiReady()) throw new HttpError(503, "AI is not set up here yet.");
  const query = prepare(spec);
  const measured = trials.map(({ indexes, ...times }) => {
    const resolved = resolveIndexes(indexes, spec, query.catalog);
    if (typeof resolved === "string") throw new HttpError(400, resolved);
    return { indexes: resolved, ...times };
  });
  return Response.json(await decide(await chatFor(request), query, await explainD1(spec), measured));
};

/** 문장을 노드 구성으로 바꾼다. AI를 쓸 수 없으면 규칙으로 해석한다. */
const draft: Handler = async (request) => {
  await limitViewer(request, "ai");
  const { message, spec } = await readBody(request, z.object({ message: z.string().trim().min(1).max(500), spec: querySpecSchema }));
  const catalog = CATALOGS[spec.source];
  let failure: AiError | null = null;
  if (isAiReady()) {
    try {
      return Response.json({ by: "ai", spec: await draftByAi(await chatFor(request), message, catalog, spec), notice: null, limit: null });
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      failure = error;
    }
  }
  const [notice, limit] = [failure?.message ?? null, failure?.limit ?? null];
  const found = draftByRules(message, catalog);
  if (!found) return Response.json({ limit, error: `${notice ? `${notice} ` : ""}I didn't understand that. Try naming a value and a grouping, like “monthly sales” or “top 5 regions by number of orders”.` }, { status: 422 });
  const drafted = assemble(found, catalog);
  compile(drafted, catalog);
  return Response.json({ by: "rules", spec: drafted, notice, limit });
};

const listQueries: Handler = async (request) => {
  await limit(request, "read");
  const viewer = await getViewer(request);
  const [mine, shared] = await Promise.all([viewer ? listMine(viewer.id) : [], listPublic(viewer?.id ?? null)]);
  return Response.json({ mine, shared });
};

const readQuery: Handler = async (request, id) => {
  await limit(request, "read");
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
  await limit(request, "save", viewer.id);
  if (!(await deleteSaved(id, viewer.id))) throw new HttpError(404, "This query is not available.");
  return Response.json({ ok: true });
};

const closeAccount: Handler = async (request) => {
  const viewer = await requireViewer(request);
  await limit(request, "save", viewer.id);
  await deleteAccount(viewer.id);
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
  ["POST", /^\/api\/advise\/next$/, decideNext],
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
