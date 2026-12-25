"use client";

import { useState } from "react";
import { describeIndex, ms, pickBest, type Advice, type Trial } from "@/lib/advice";
import { postJson, tableColor } from "@/lib/format";
import type { Plan, PlanNode } from "@/lib/plan";
import type { Catalog, QuerySpec } from "@/lib/spec";
import { CLOUDFLARE } from "@/lib/target";

type Props = { spec: QuerySpec; catalog: Catalog };

/** 쿼리의 어느 단계가 오래 걸리는지 보여주고, 개선 방법을 찾는다. */
export function Performance({ spec, catalog }: Props) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [busy, setBusy] = useState<"plan" | "advice" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const measure = async () => {
    setBusy("plan"); setError(null);
    try { setPlan(await (CLOUDFLARE ? import("@/cloudflare/sandbox").then((sandbox) => sandbox.explainInBrowser(spec)) : postJson<Plan>("/api/plan", { spec }))); } catch (reason) { setError((reason as Error).message); }
    setBusy(null);
  };

  const findAdvice = async () => {
    setBusy("advice"); setError(null); setAdvice(null); setSteps([]);
    const addStep = (step: string) => setSteps((current) => [...current, step]);
    try {
      if (CLOUDFLARE) {
        const { adviseInBrowser } = await import("@/cloudflare/sandbox");
        setAdvice(await adviseInBrowser(spec, addStep));
        setBusy(null);
        return;
      }
      const response = await fetch("/api/advise", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ spec }) });
      if (!response.ok || !response.body) throw new Error((await response.json().catch(() => null))?.error ?? "분석하지 못했습니다.");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (buffer + value).split("\n");
        buffer = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const event = JSON.parse(line) as { step?: string; advice?: Advice; error?: string };
          if (event.error) throw new Error(event.error);
          if (event.step) addStep(event.step);
          if (event.advice) setAdvice(event.advice);
        }
      }
    } catch (reason) { setError((reason as Error).message); }
    setBusy(null);
  };

  return (
    <div className="grid gap-8 xl:grid-cols-2">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">{CLOUDFLARE ? "실행 순서" : "단계별 시간"}</h3>
          <button type="button" className="button" onClick={measure} disabled={busy !== null}>{busy === "plan" ? "재는 중" : plan ? "다시 재기" : CLOUDFLARE ? "실행 순서 보기" : "단계별 시간 재기"}</button>
        </div>
        {plan ? <PlanSteps plan={plan} spec={spec} catalog={catalog} /> : <p className="mt-2 text-sm text-muted">{CLOUDFLARE ? "DB가 어떤 순서로 일하는지, 어느 테이블을 전부 읽는지 확인합니다." : "쿼리를 실제로 실행해 DB가 어떤 순서로 일했는지, 어디에서 오래 걸렸는지 확인합니다."}</p>}
      </section>
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">개선 방법</h3>
          <button type="button" className="button button-primary" onClick={findAdvice} disabled={busy !== null}>{busy === "advice" ? "분석하는 중" : "개선 방법 찾기"}</button>
        </div>
        {!advice && steps.length === 0 && (
          <p className="mt-2 text-sm text-muted">
            {CLOUDFLARE ? "이 브라우저에 내려받은 같은 데이터의 SQLite 사본에 인덱스를 만들어 실제로 빨라지는지 재 봅니다. 서버의 DB는 건드리지 않습니다." : catalog.engine === "PostgreSQL" ? "인덱스를 잠시 만들어 실제로 빨라지는지 재 본 뒤 되돌립니다. DB에는 아무것도 남지 않습니다." : "실행계획을 읽고 개선할 곳을 찾습니다."}
          </p>
        )}
        {steps.length > 0 && !advice && (
          <ol role="status" className="mt-3 space-y-1.5 text-sm">
            {steps.map((step, index) => <li key={index} className={index === steps.length - 1 ? "" : "text-muted"}>{step}</li>)}
          </ol>
        )}
        {advice && <AdviceView advice={advice} />}
      </section>
      {error && <p role="alert" className="text-sm text-accent xl:col-span-2">{error}</p>}
    </div>
  );
}

function PlanSteps({ plan, spec, catalog }: { plan: Plan } & Props) {
  const flat: { node: PlanNode; depth: number }[] = [];
  const visit = (node: PlanNode, depth: number) => { flat.push({ node, depth }); node.children.forEach((child) => visit(child, depth + 1)); };
  if (plan.untimed) plan.root.children.forEach((child) => visit(child, 0));
  else visit(plan.root, 0);
  const slowest = Math.max(...flat.map(({ node }) => node.selfMs), 0.001);
  const labelOf = (alias: string | null) => catalog.tables.find((table) => table.name === spec.tables.find((item) => item.id === alias)?.name)?.label;

  return (
    <div className="mt-3">
      <p className="text-sm text-muted"><b className="text-2xl font-semibold text-ink">{ms(plan.totalMs)}</b> 걸렸습니다. {plan.untimed ? "위에서 아래로 진행합니다. SQLite는 단계별 시간을 알려 주지 않습니다." : "아래 단계부터 위로 진행합니다."}</p>
      <ol className="mt-3 text-sm">
        {flat.map(({ node, depth }, index) => {
          const label = labelOf(node.table);
          return (
            <li key={index} className="border-t border-line py-2" style={{ paddingLeft: Math.min(depth, 6) * 12 }}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  {label && <span className="mr-1.5 inline-block size-2.5 rounded-sm" style={{ background: tableColor(node.table!) }} />}
                  <span className="font-medium">{label ? `${label} ` : ""}{node.title}</span>
                </span>
                {!plan.untimed && <span className="shrink-0 tabular-nums">{ms(node.selfMs)}</span>}
              </div>
              {!plan.untimed && <div className="mt-1 h-1.5 rounded-full bg-panel">
                <div className="h-full rounded-full" style={{ width: `${(100 * node.selfMs) / slowest}%`, background: node.selfMs === slowest ? "var(--accent)" : "var(--muted)" }} />
              </div>}
              {plan.untimed ? node.kind === "full_scan" && <p className="mt-1 text-xs text-accent">{node.rows.toLocaleString()}행을 모두 읽음</p> : <p className="mt-1 text-xs text-muted">
                {node.rows.toLocaleString()}행{node.removedRows > 0 && `을 얻으려고 ${(node.rows + node.removedRows).toLocaleString()}행을 읽음`}{node.spilled && ", 디스크 사용"}
              </p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function AdviceView({ advice }: { advice: Advice }) {
  const best = pickBest(advice.trials);
  return (
    <div className="mt-3 space-y-5 text-sm">
      <p className="text-base leading-relaxed">{advice.summary}</p>
      {advice.trials.length > 0 && (
        <div>
          <h4 className="font-medium">직접 재 본 결과</h4>
          <ul className="mt-2 space-y-4">{advice.trials.map((trial, index) => <TrialBars key={index} trial={trial} isBest={trial === best} />)}</ul>
        </div>
      )}
      {best && (
        <div>
          <h4 className="font-medium">DB 담당자에게 전달할 내용</h4>
          <pre className="mt-2 overflow-x-auto rounded-md bg-panel p-3 font-mono text-xs">{best.indexes.map((index) => index.ddl).join("\n")}</pre>
          <p className="mt-2 text-muted">인덱스는 조회를 빠르게 하는 대신 저장 공간을 쓰고 입력과 수정을 조금 느리게 합니다.</p>
        </div>
      )}
      {advice.tips.length > 0 && <ul className="list-disc space-y-1.5 pl-5">{advice.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>}
      <p className="text-xs text-muted">{advice.by === "ai" ? "AI가 시험할 인덱스를 고르고 설명을 썼습니다. 시간은 DB에서 잰 값입니다." : CLOUDFLARE ? "규칙으로 분석했습니다. 시간은 이 브라우저에서 잰 값이라 기기마다 다릅니다." : "규칙으로 분석했습니다. AI를 연결하면 설명이 더 자세해집니다."}</p>
    </div>
  );
}

function TrialBars({ trial, isBest }: { trial: Trial; isBest: boolean }) {
  const limit = Math.max(trial.beforeMs, trial.afterMs);
  return (
    <li>
      <p>{trial.indexes.map(describeIndex).join(", ")}{isBest && <b className="ml-2 text-accent">추천</b>}</p>
      {([["지금", trial.beforeMs, "var(--muted)"], ["인덱스 추가", trial.afterMs, trial.effective ? "var(--accent)" : "var(--muted)"]] as const).map(([name, value, color]) => (
        <div key={name} className="mt-1 grid grid-cols-[5rem_minmax(0,1fr)_4.5rem] items-center gap-2">
          <span className="text-muted">{name}</span>
          <span className="h-3 min-w-0.5 rounded-r" style={{ width: `${(100 * value) / limit}%`, background: color }} />
          <span className="text-right tabular-nums">{ms(value)}</span>
        </div>
      ))}
    </li>
  );
}
