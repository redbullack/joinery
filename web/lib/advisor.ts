import "server-only";
import { z } from "zod";
import { AiError, chat, isAiReady, type Message, type Tool } from "./ai";
import { describeIndex, findCandidates, findTips, isEffective, ms, summarize, type Advice, type Trial, type TrialIndex } from "./advice";
import type { Compiled } from "./compile";
import { walk, type Plan } from "./plan";
import type { IndexSpec, Source } from "./sources/types";
import type { Catalog, QuerySpec } from "./spec";

const MAX_TRIALS = 3;
const MAX_TURNS = 5;

type Context = { spec: QuerySpec; compiled: Compiled; catalog: Catalog; source: Source; onStep: (text: string) => void };

/**
 * 성능 에이전트. 실행계획을 읽고, 인덱스를 실제로 시험해 본 뒤, 잰 값으로 결론을 낸다.
 * AI가 설정되어 있으면 무엇을 시험할지 AI가 정하고, 없거나 실패하면 규칙이 정한다. 수치는 어느 쪽이든 DB에서 잰 것만 쓴다.
 */
export async function advise(context: Context): Promise<Advice> {
  const { spec, compiled, catalog, source, onStep } = context;
  onStep("쿼리를 실행하며 단계별 시간을 재고 있습니다");
  const plan = await source.explain(compiled.sql, compiled.values);
  const candidates = findCandidates(spec, plan, catalog);
  const tips = findTips(spec, plan, compiled);
  const trials: Trial[] = [];

  const tryIndexes = async (requested: IndexSpec[]): Promise<Trial | string> => {
    if (!source.tryIndexes) return "이 DB에서는 인덱스를 시험할 수 없습니다.";
    if (requested.length === 0 || requested.length > 3) return "인덱스는 한 번에 1~3개만 시험할 수 있습니다.";
    const indexes: TrialIndex[] = [];
    for (const { table: name, columns } of requested) {
      const table = catalog.tables.find((item) => item.name === name && spec.tables.some((entry) => entry.name === name));
      const infos = columns.map((column) => table?.columns.find((item) => item.name === column));
      if (!table || columns.length === 0 || columns.length > 3 || infos.some((info) => !info)) return "이 쿼리에 없는 테이블이나 열입니다.";
      indexes.push({ table: name, tableLabel: table.label, columns, columnLabels: infos.map((info) => info!.label), ddl: `CREATE INDEX ON ${name} (${columns.join(", ")});` });
    }
    const key = (list: TrialIndex[]) => list.map((index) => index.ddl).sort().join();
    const done = trials.find((trial) => key(trial.indexes) === key(indexes));
    if (done) return done;
    if (trials.length >= MAX_TRIALS) return "시험 횟수를 모두 썼습니다.";

    onStep(`${indexes.map(describeIndex).join(", ")} 인덱스를 시험하고 있습니다`);
    const measured = await source.tryIndexes(compiled.sql, compiled.values, indexes);
    const trial: Trial = { indexes, ...measured, effective: isEffective(measured) };
    trials.push(trial);
    onStep(`${ms(trial.beforeMs)}에서 ${ms(trial.afterMs)}${trial.effective ? "로 빨라졌습니다" : "로 큰 차이가 없습니다"}`);
    return trial;
  };

  if (isAiReady()) {
    try {
      const summary = await runAgent({ ...context, plan, candidates, tryIndexes });
      return { by: "ai", summary, trials, tips };
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      onStep(`${error.message} 규칙으로 이어서 분석합니다`);
    }
  }
  if (source.tryIndexes) {
    // 하나씩 시험한 뒤, 후보가 둘 이상이면 함께 만들었을 때도 재 본다.
    const picked = candidates.slice(0, MAX_TRIALS - 1);
    for (const candidate of picked) await tryIndexes([candidate]);
    if (picked.length > 1) await tryIndexes(picked);
  }
  return { by: "rules", summary: summarize(trials, Boolean(source.tryIndexes), candidates, catalog), trials, tips };
}

const TRY_INDEXES: Tool = {
  type: "function",
  function: {
    name: "try_indexes",
    description: "인덱스를 임시로 만들어 쿼리 시간을 재고 되돌린다. 전후 시간(ms)과 인덱스 사용 여부를 돌려준다. 여러 개를 함께 시험할 수도 있다.",
    parameters: {
      type: "object",
      properties: {
        indexes: {
          type: "array",
          items: {
            type: "object",
            properties: { table: { type: "string" }, columns: { type: "array", items: { type: "string" }, description: "인덱스에 넣을 열. 순서가 중요하다." } },
            required: ["table", "columns"],
          },
        },
      },
      required: ["indexes"],
    },
  },
};

const toolArguments = z.object({ indexes: z.array(z.object({ table: z.string(), columns: z.array(z.string()) })) });

async function runAgent({ spec, compiled, catalog, source, onStep, plan, candidates, tryIndexes }: Context & {
  plan: Plan; candidates: ReturnType<typeof findCandidates>; tryIndexes: (indexes: IndexSpec[]) => Promise<Trial | string>;
}): Promise<string> {
  const steps = walk(plan.root).map(({ title, table, index, rows, removedRows, loops, selfMs, spilled }) => ({ title, table, index, rows, removedRows, loops, selfMs: Number(selfMs.toFixed(1)), spilled }));
  const tables = catalog.tables.filter((table) => spec.tables.some((entry) => entry.name === table.name))
    .map(({ name, label, rows, indexes }) => ({ name, label, rows, indexes: indexes.map((index) => index.columns) }));

  const messages: Message[] = [
    {
      role: "system",
      content: `너는 ${catalog.engine} 성능을 분석해 개발자가 아닌 사람에게 설명한다.
${source.tryIndexes ? "try_indexes로 효과를 직접 재고 판단한다. 효과가 있을 만한 것만 최대 3번 시험한다." : "이 DB에서는 인덱스를 시험할 수 없다. 예상이라는 점을 밝힌다."}
끝나면 도구를 부르지 말고 한국어 존댓말 2~4문장으로 답한다. 무엇이 느린지, 무엇을 바꾸면 되는지 쉬운 말로 쓴다.
시간은 도구가 돌려준 beforeMs와 afterMs만 쓰고, 단위는 ms로 적는다. 재지 않은 수치를 만들지 않는다.
시험한 인덱스는 이미 되돌려서 지금 DB에는 없다. 만들어졌다고 말하지 말고 "만들면 줄어듭니다"처럼 제안한다. "인덱스"라는 말을 그대로 쓴다. 마크다운과 SQL은 쓰지 않는다.`,
    },
    // 조건에 입력한 값은 보내지 않는다. SQL에는 자리 표시만 있다.
    { role: "user", content: JSON.stringify({ sql: compiled.sql, totalMs: Number(plan.totalMs.toFixed(1)), steps, tables, candidates }) },
  ];

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    onStep(turn === 0 ? "AI가 실행계획을 읽고 있습니다" : "AI가 시험 결과를 확인하고 있습니다");
    const isLast = turn === MAX_TURNS - 1;
    const reply = await chat(messages, source.tryIndexes && !isLast ? { tools: [TRY_INDEXES] } : {});
    if (!reply.tool_calls?.length) {
      if (reply.content?.trim()) return reply.content.trim().slice(0, 1200);
      break;
    }
    messages.push({ role: "assistant", content: reply.content ?? null, tool_calls: reply.tool_calls });
    for (const call of reply.tool_calls) {
      let result: Trial | string = "알 수 없는 요청입니다.";
      if (call.function.name === "try_indexes") {
        const parsed = toolArguments.safeParse(parseJson(call.function.arguments));
        result = parsed.success ? await tryIndexes(parsed.data.indexes) : "indexes 형식이 맞지 않습니다.";
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  throw new AiError("AI가 결론을 내지 못했습니다.");
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
