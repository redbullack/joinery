import { z } from "zod";
import { compile } from "@/lib/compile";
import { handle, readBody } from "@/lib/http";
import { limit } from "@/lib/rate-limit";
import { getCatalog, getSource } from "@/lib/sources";
import { querySpecSchema } from "@/lib/spec";

export const POST = handle(async (request) => {
  await limit(request, "run", 60);
  const { spec } = await readBody(request, z.object({ spec: querySpecSchema }));
  const { sql, values } = compile(spec, await getCatalog(spec.source));
  return Response.json(await getSource(spec.source).explain(sql, values));
});
