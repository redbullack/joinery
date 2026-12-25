import { z } from "zod";
import { getViewer } from "@/lib/auth";
import { handle, HttpError, readBody, runSpec } from "@/lib/http";
import { limit } from "@/lib/rate-limit";
import { createSaved } from "@/lib/saved";
import { querySpecSchema } from "@/lib/spec";
import { VISIBILITIES } from "@/lib/visibility";

export const POST = handle(async (request) => {
  await limit(request, "save", 20);
  const viewer = await getViewer(request);
  if (!viewer) throw new HttpError(401, "저장하려면 로그인해 주세요.");
  const { title, visibility, spec } = await readBody(request, z.object({
    title: z.string().trim().min(1).max(80), visibility: z.enum(VISIBILITIES), spec: querySpecSchema,
  }));
  // 결과는 브라우저가 보낸 것을 믿지 않고 서버에서 다시 실행해 저장한다.
  return Response.json({ id: await createSaved(viewer.id, title, visibility, spec, await runSpec(spec)) }, { status: 201 });
});
