import { z } from "zod";
import { advise } from "@/lib/advisor";
import { compile } from "@/lib/compile";
import { describeError, handle, readBody } from "@/lib/http";
import { limit } from "@/lib/rate-limit";
import { getCatalog, getSource } from "@/lib/sources";
import { querySpecSchema } from "@/lib/spec";

/** 분석이 몇 초 걸리므로 진행 상황을 한 줄에 JSON 하나씩 흘려보낸다. */
export const POST = handle(async (request) => {
  await limit(request, "ai", 10);
  const { spec } = await readBody(request, z.object({ spec: querySpecSchema }));
  const catalog = await getCatalog(spec.source);
  const compiled = compile(spec, catalog);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: object) => {
        if (!open) return;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { open = false; } // 사용자가 화면을 떠난 경우
      };
      try {
        const advice = await advise({ spec, compiled, catalog, source: getSource(spec.source), onStep: (text) => send({ step: text }) });
        send({ advice });
      } catch (error) {
        send({ error: describeError(error).message });
      }
      if (open) controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
});
