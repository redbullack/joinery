import { z } from "zod";
import { handle, readBody, runSpec } from "@/lib/http";
import { limit } from "@/lib/rate-limit";
import { querySpecSchema } from "@/lib/spec";

export const POST = handle(async (request) => {
  await limit(request, "run", 60);
  const { spec } = await readBody(request, z.object({ spec: querySpecSchema }));
  return Response.json(await runSpec(spec));
});
