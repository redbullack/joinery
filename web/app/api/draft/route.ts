import { z } from "zod";
import { AiError, isAiReady } from "@/lib/ai";
import { compile, SpecError } from "@/lib/compile";
import { assemble, draftByRules } from "@/lib/draft";
import { draftByAi } from "@/lib/draft-ai";
import { handle, readBody } from "@/lib/http";
import { limit } from "@/lib/rate-limit";
import { getCatalogs } from "@/lib/sources";
import { querySpecSchema } from "@/lib/spec";

const EXAMPLES = "“월별 매출”, “지역별 주문 수 상위 5개”, “팀별 평균 만족도”";

/** 문장을 노드 구성으로 바꾼다. AI를 쓸 수 없으면 규칙으로 해석한다. */
export const POST = handle(async (request) => {
  await limit(request, "ai", 10);
  const { message, spec } = await readBody(request, z.object({ message: z.string().trim().min(1).max(500), spec: querySpecSchema }));
  const catalogs = await getCatalogs();

  let notice: string | null = null;
  if (isAiReady()) {
    try {
      return Response.json({ by: "ai", spec: await draftByAi(message, catalogs, spec), notice });
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      notice = error.message;
    }
  }
  const found = draftByRules(message, catalogs, spec.source);
  if (!found) throw new SpecError(`${notice ? `${notice} ` : ""}이 문장은 이해하지 못했습니다. ${EXAMPLES}처럼 기준과 값을 적어 주세요.`);
  const drafted = assemble(found.draft, found.catalog);
  compile(drafted, found.catalog);
  return Response.json({ by: "rules", spec: drafted, notice });
});
