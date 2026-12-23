import { z } from "zod";
import { compile } from "@/lib/compile";
import { handle, limit, readBody } from "@/lib/http";
import { getCatalog, getSource } from "@/lib/sources";
import { querySpecSchema } from "@/lib/spec";

export const POST = handle(async (request) => {
  limit(request, "run", 60);
  const { spec } = await readBody(request, z.object({ spec: querySpecSchema }));
  const { sql, values } = compile(spec, await getCatalog(spec.source));
  return Response.json(await getSource(spec.source).explain(sql, values));
});
