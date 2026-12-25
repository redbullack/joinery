import { z } from "zod";
import type { Advice, Trial } from "@/lib/advice";
import { walk } from "@/lib/plan";
import type { IndexSpec } from "@/lib/source";
import { startAnalysis, type AdviceContext } from "@/lib/trials";
import { AiError, chat, isAiReady, type Message, type Tool } from "./ai";

const MAX_TURNS = 5;

/**
 * PostgreSQL의 성능 에이전트. 실행계획을 읽고, 인덱스를 실제로 시험해 본 뒤, 잰 값으로 결론을 낸다.
 * AI가 설정되어 있으면 무엇을 시험할지 AI가 정하고, 없거나 실패하면 규칙이 정한다. 수치는 어느 쪽이든 DB에서 잰 것만 쓴다.
 */
export async function advise(context: AdviceContext): Promise<Advice> {
  const analysis = await startAnalysis(context);
  if (isAiReady()) {
    try {
      const summary = await runAgent(context, analysis);
      return { by: "ai", summary, trials: analysis.trials, tips: analysis.tips };
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      context.onStep(`${error.message} Continuing with built-in rules`);
    }
  }
  return analysis.byRules();
}

const TRY_INDEXES: Tool = {
  type: "function",
  function: {
    name: "try_indexes",
    description: "Creates indexes temporarily, measures the query, and rolls back. Returns the time before and after in ms and whether the indexes were used. Several indexes can be tried together.",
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

const toolArguments = z.object({ indexes: z.array(z.object({ table: z.string(), columns: z.array(z.string()) })) });

async function runAgent({ spec, compiled, catalog, onStep }: AdviceContext, { plan, candidates, tryIndexes }: Awaited<ReturnType<typeof startAnalysis>>): Promise<string> {
  const steps = walk(plan.root).map(({ title, table, index, rows, removedRows, loops, selfMs, spilled }) => ({ title, table, index, rows, removedRows, loops, selfMs: Number(selfMs.toFixed(1)), spilled }));
  const tables = catalog.tables.filter((table) => spec.tables.some((entry) => entry.name === table.name))
    .map(({ name, label, rows, indexes }) => ({ name, label, rows, indexes: indexes.map((index) => index.columns) }));

  const messages: Message[] = [
    {
      role: "system",
      content: `You analyze ${catalog.engine} performance and explain it to someone who is not a developer.
Use try_indexes to measure the effect before you conclude. Try only indexes that are likely to help, at most 4 times.
When you are done, answer without calling a tool, in 2 to 4 plain English sentences: what is slow, and what to change.
Only use times returned by the tool (beforeMs, afterMs), written in ms. Never invent a number you did not measure.
Every trial index has already been rolled back, so do not say that an index was created. Suggest it, as in "adding this index would cut the time". No markdown and no SQL.`,
    },
    // 조건에 입력한 값은 보내지 않는다. SQL에는 자리 표시만 있다.
    { role: "user", content: JSON.stringify({ sql: compiled.sql, totalMs: Number(plan.totalMs.toFixed(1)), steps, tables, candidates }) },
  ];

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    onStep(turn === 0 ? "AI is reading the query plan" : "AI is reviewing the results");
    const reply = await chat(messages, turn < MAX_TURNS - 1 ? { tools: [TRY_INDEXES] } : {});
    if (!reply.tool_calls?.length) {
      if (reply.content?.trim()) return reply.content.trim().slice(0, 1200);
      break;
    }
    messages.push({ role: "assistant", content: reply.content ?? null, tool_calls: reply.tool_calls });
    for (const call of reply.tool_calls) {
      let result: Trial | string = "Unknown tool.";
      if (call.function.name === "try_indexes") {
        const parsed = toolArguments.safeParse(parseJson(call.function.arguments));
        result = parsed.success ? await tryIndexes(parsed.data.indexes satisfies IndexSpec[]) : "indexes is not in the expected format.";
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  throw new AiError("AI did not reach a conclusion.");
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
