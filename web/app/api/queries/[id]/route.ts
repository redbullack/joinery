import { z } from "zod";
import { getViewer } from "@/lib/auth";
import { handle, HttpError, readBody, runSpec } from "@/lib/http";
import { limit } from "@/lib/rate-limit";
import { deleteSaved, updateSaved } from "@/lib/saved";
import { querySpecSchema } from "@/lib/spec";
import { VISIBILITIES } from "@/lib/visibility";

type Context = { params: Promise<{ id: string }> };

async function requireViewer(request: Request) {
  const viewer = await getViewer(request);
  if (!viewer) throw new HttpError(401, "로그인해 주세요.");
  return viewer;
}

const changeSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(), visibility: z.enum(VISIBILITIES).optional(), spec: querySpecSchema.optional(),
});

export const PATCH = (request: Request, { params }: Context) => handle(async () => {
  await limit(request, "save", 20);
  const viewer = await requireViewer(request);
  const change = await readBody(request, changeSchema);
  const result = change.spec && (await runSpec(change.spec));
  if (!(await updateSaved((await params).id, viewer.id, { ...change, result }))) throw new HttpError(404, "찾을 수 없습니다.");
  return Response.json({ ok: true });
})(request);

export const DELETE = (request: Request, { params }: Context) => handle(async () => {
  const viewer = await requireViewer(request);
  if (!(await deleteSaved((await params).id, viewer.id))) throw new HttpError(404, "찾을 수 없습니다.");
  return Response.json({ ok: true });
})(request);
