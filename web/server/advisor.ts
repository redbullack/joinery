import { z } from "zod";
import { findCandidates, type Trial } from "@/lib/advice";
import type { Compiled } from "@/lib/compile";
import { walk, type Plan } from "@/lib/plan";
import type { Catalog, QuerySpec } from "@/lib/spec";
import { findTrial, MAX_TRIALS, resolveIndexes, type Decision } from "@/lib/trials";
import { AiError, type Chat, type Message, type Tool } from "./ai";

const TRY_INDEXES: Tool = {
  type: "function",
  function: {
    name: "try_indexes",
    description: "Creates indexes temporarily, measures the query before and after, and rolls back. Several indexes can be tried together.",
    parameters: {
      type: "object",
      properties: {
        indexes: {
          type: "array",
          items: {
            type: "object",
            properties: { table: { type: "string" }, columns: { type: "array", items: { type: "string" }, description: "Columns of the index. The order matters." } },
            required: ["table", "columns"],
          },
        },
      },
      required: ["indexes"],
    },
  },
};

const indexSpecs = z.array(z.object({ table: z.string().max(64), columns: z.array(z.string().max(64)).max(3) })).max(3);
const toolArguments = z.object({ indexes: indexSpecs });

/** 브라우저가 잰 시험 결과. 숫자와 테이블 이름만 받고, 이름은 카탈로그와 대조한다. 글은 받지 않아 AI에 다른 지시를 끼워 넣을 수 없다. */
const milliseconds = z.number().min(0).max(600_000);
export const trialResults = z.array(z.object({ indexes: indexSpecs, beforeMs: milliseconds, afterMs: milliseconds, used: z.boolean() })).max(MAX_TRIALS);

type Query = { spec: QuerySpec; compiled: Compiled; catalog: Catalog };

/**
 * 성능 에이전트의 한 차례. 실행계획과 지금까지 잰 결과를 읽고, 더 시험할 인덱스나 결론을 돌려준다.
 * 시험은 부른 쪽이 한다. PostgreSQL은 서버가, SQLite는 브라우저가 재서 다음 차례에 넘긴다. 그래서 차례 사이에 서버가 기억할 것이 없다.
 */
export async function decide(chat: Chat, { spec, compiled, catalog }: Query, plan: Plan, trials: Pick<Trial, "indexes" | "beforeMs" | "afterMs" | "used">[]): Promise<Decision> {
  const steps = walk(plan.root).map(({ title, table, index, rows, removedRows, loops, selfMs, spilled }) =>
    plan.untimed ? { title, table, index } : { title, table, index, rows, removedRows, loops, selfMs: Number(selfMs.toFixed(1)), spilled });
  const tables = catalog.tables.filter((table) => spec.tables.some((entry) => entry.name === table.name))
    .map(({ name, label, rows, indexes }) => ({ name, label, rows, indexes: indexes.map((index) => index.columns) }));
  const left = MAX_TRIALS - trials.length;

  const messages: Message[] = [
    {
      role: "system",
      content: `You analyze ${catalog.engine} performance and explain it to someone who is not a developer.
Use try_indexes to measure the effect before you conclude. Try only indexes that are likely to help. Trials left: ${left}.
"trials" lists what was already measured. If one index helps only a little, trying it together with another can help much more.
When you are done, answer without calling a tool, in 2 to 4 plain English sentences: what is slow, and what to change.
Only use the times in "trials" (beforeMs, afterMs), written in ms. Never invent a number you did not measure.
Every trial index has already been rolled back, so do not say that an index was created. Suggest it, as in "adding this index would cut the time". No markdown and no SQL.`,
    },
    // 조건에 입력한 값은 보내지 않는다. SQL에는 자리 표시만 있다.
    {
      role: "user",
      content: JSON.stringify({
        sql: compiled.sql, ...(!plan.untimed && { totalMs: Number(plan.totalMs.toFixed(1)) }), steps, tables, candidates: findCandidates(spec, plan, catalog),
        trials: trials.map(({ indexes, beforeMs, afterMs, used }) => ({
          indexes: indexes.map(({ table, columns }) => ({ table, columns })), beforeMs: Number(beforeMs.toFixed(1)), afterMs: Number(afterMs.toFixed(1)), used,
        })),
      }),
    },
  ];

  // 없는 열이나 이미 해 본 것을 고르면 알려 주고 다시 시킨다. 마지막에는 도구 없이 결론만 받는다.
  for (let attempt = 0; attempt < 3; attempt++) {
    const reply = await chat(messages, left > 0 && attempt < 2 ? { tools: [TRY_INDEXES] } : {});
    const call = reply.tool_calls?.[0];
    if (!call) {
      if (reply.content?.trim()) return { summary: reply.content.trim().slice(0, 1200) };
      break;
    }
    const parsed = toolArguments.safeParse(parseJson(call.function.arguments));
    const indexes = parsed.success ? resolveIndexes(parsed.data.indexes, spec, catalog) : "indexes is not in the expected format.";
    if (typeof indexes !== "string" && !findTrial(trials, indexes)) return { indexes: parsed.data!.indexes };
    messages.push({ role: "user", content: `${typeof indexes === "string" ? indexes : "That was already measured."} Choose something else, or answer with your conclusion.` });
  }
  throw new AiError("AI did not reach a conclusion.");
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
