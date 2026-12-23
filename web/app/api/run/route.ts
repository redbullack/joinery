import { z } from "zod";
import { handle, limit, readBody, runSpec } from "@/lib/http";
import { querySpecSchema } from "@/lib/spec";

export const POST = handle(async (request) => {
  limit(request, "run", 60);
  const { spec } = await readBody(request, z.object({ spec: querySpecSchema }));
  return Response.json(await runSpec(spec));
});
