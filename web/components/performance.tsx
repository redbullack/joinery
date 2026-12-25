"use client";

import { useRef, useState } from "react";
import { describeIndex, ms, pickBest, type Advice, type Trial } from "@/lib/advice";
import type { AiLimit } from "@/lib/ai-limit";
import { resultKey } from "@/lib/edit";
import { isUnavailable, postJson, tableColor } from "@/lib/format";
import type { Plan, PlanNode } from "@/lib/plan";
import type { Catalog, QuerySpec } from "@/lib/spec";
import { proveHuman } from "@/lib/turnstile";
import { useKept } from "@/lib/workspace";
import { AiLimitNotice } from "./ai-limit-notice";

type Props = { spec: QuerySpec; catalog: Catalog };

const count = (rows: number) => `${rows.toLocaleString("en-US")} ${rows === 1 ? "row" : "rows"}`;

/** 쿼리의 어느 단계가 오래 걸리는지 보여주고, 개선 방법을 찾는다. 인덱스 시험은 PostgreSQL이면 서버에서, SQLite면 브라우저의 사본에서 한다. */
export function Performance({ spec, catalog, aiReady, limit, onLimit, turnstileKey }: Props & { aiReady: boolean; limit: AiLimit | null; onLimit: (limit: AiLimit | null) => void; turnstileKey: string | null }) {
  const inBrowser = catalog.engine === "SQLite";
  const challenge = useRef<HTMLDivElement>(null);
  // 다른 탭이나 화면에 다녀와도 잰 결과를 남긴다. 쿼리가 바뀌면 버린다.
  const key = resultKey(spec);
  const [measured, setMeasured] = useKept<{ key: string; plan: Plan | null; advice: Advice | null }>("performance", () => ({ key, plan: null, advice: null }));
  const { plan, advice } = measured.key === key ? measured : { plan: null, advice: null };
  const update = (change: { plan?: Plan; advice?: Advice | null }) => setMeasured((current) => ({ ...(current.key === key ? current : { key, plan: null, advice: null }), ...change }));
  const [steps, setSteps] = useState<string[]>([]);
  const [busy, setBusy] = useState<"plan" | "advice" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const measure = async () => {
    setBusy("plan"); setError(null);
    try {
      const plan = await postJson<Plan>("/api/plan", { spec }).catch(async (reason) => {
        if (!inBrowser || !isUnavailable(reason)) throw reason;
        return (await import("@/lib/sandbox")).explainInBrowser(spec);
      });
      update({ plan });
    } catch (reason) { setError((reason as Error).message); }
    setBusy(null);
  };

  const findAdvice = async () => {
    setBusy("advice"); setError(null); update({ advice: null }); setSteps([]);
    const addStep = (step: string) => setSteps((current) => [...current, step]);
    const finish = (found: Advice) => { update({ advice: found }); if (aiReady) onLimit(found.limit ?? null); };
    try {
      if (inBrowser) {
        const { adviseInBrowser } = await import("@/lib/sandbox");
        finish(await adviseInBrowser(spec, aiReady, addStep));
        setBusy(null);
        return;
      }
      if (!turnstileKey) throw new Error("Index trials on PostgreSQL are not set up here yet.");
      addStep("Checking that you are human");
      const token = await proveHuman(challenge.current!, turnstileKey);
      const response = await fetch("/api/advise", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ spec, token }) });
      if (!response.ok || !response.body) throw new Error((await response.json().catch(() => null))?.error ?? "The analysis could not be completed.");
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
          if (event.advice) finish(event.advice);
        }
      }
    } catch (reason) { setError((reason as Error).message); }
    setBusy(null);
  };

  return (
    <div className="grid gap-8 xl:grid-cols-2">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">{inBrowser ? "Order of steps" : "Time by step"}</h3>
          <button type="button" className="button" onClick={measure} disabled={busy !== null}>{busy === "plan" ? "Measuring" : plan ? "Measure again" : inBrowser ? "Show steps" : "Measure steps"}</button>
        </div>
        {plan ? <PlanSteps plan={plan} spec={spec} catalog={catalog} /> : <p className="mt-2 text-sm text-muted">{inBrowser ? "See the order in which the database works and which tables it reads in full." : "Runs the query to show the order in which the database works and where the time goes."}</p>}
      </section>
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">How to speed it up</h3>
          <button type="button" className="button button-primary" onClick={findAdvice} disabled={busy !== null}>{busy === "advice" ? "Analyzing" : "Find improvements"}</button>
        </div>
        {limit && <AiLimitNotice limit={limit}>Built-in rules choose the indexes for now. The times are still measured.</AiLimitNotice>}
        {!advice && steps.length === 0 && (
          <p className="mt-2 text-sm text-muted">
            {inBrowser ? "Downloads a SQLite copy of the same data into this browser, adds indexes there, and measures whether they help. The server database is not touched." : "Adds indexes for a moment, measures whether they help, and rolls them back. Nothing is left in the database."}
          </p>
        )}
        {steps.length > 0 && !advice && (
          <ol role="status" className="mt-3 space-y-1.5 text-sm">
            {steps.map((step, index) => <li key={index} className={index === steps.length - 1 ? "" : "text-muted"}>{step}</li>)}
          </ol>
        )}
        <div ref={challenge} className="mt-3 empty:hidden" />
        {advice && <AdviceView advice={advice} inBrowser={inBrowser} />}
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
      <p className="text-sm text-muted"><b className="text-2xl font-semibold text-ink">{ms(plan.totalMs)}</b> in total{plan.rowsRead ? `, ${count(plan.rowsRead)} read` : ""}. {plan.untimed ? `${plan.local ? "D1 was not available, so this comes from the copy in your browser. " : "Reported by D1. "}Steps run from top to bottom. SQLite does not report the time of each step.` : "Steps run from the bottom up."}</p>
      <ol className="mt-3 text-sm">
        {flat.map(({ node, depth }, index) => {
          const label = labelOf(node.table);
          return (
            <li key={index} className="border-t border-line py-2" style={{ paddingLeft: Math.min(depth, 6) * 12 }}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  {label && <span className="mr-1.5 inline-block size-2.5 rounded-sm" style={{ background: tableColor(node.table!) }} />}
                  <span className="font-medium">{label ? `${label}: ` : ""}{node.title}</span>
                </span>
                {!plan.untimed && <span className="shrink-0 tabular-nums">{ms(node.selfMs)}</span>}
              </div>
              {!plan.untimed && <div className="mt-1 h-1.5 rounded-full bg-panel">
                <div className="h-full rounded-full" style={{ width: `${(100 * node.selfMs) / slowest}%`, background: node.selfMs === slowest ? "var(--accent)" : "var(--muted)" }} />
              </div>}
              {plan.untimed ? node.kind === "full_scan" && <p className="mt-1 text-xs text-accent">Reads the whole table of {count(node.rows)}</p> : <p className="mt-1 text-xs text-muted">
                {node.removedRows > 0 ? `Read ${count(node.rows + node.removedRows)} to get ${node.rows.toLocaleString("en-US")}` : count(node.rows)}{node.spilled && ", used the disk"}
              </p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function AdviceView({ advice, inBrowser }: { advice: Advice; inBrowser: boolean }) {
  const best = pickBest(advice.trials);
  return (
    <div className="mt-3 space-y-5 text-sm">
      <p className="text-base leading-relaxed">{advice.summary}</p>
      {advice.trials.length > 0 && (
        <div>
          <h4 className="font-medium">Measured results</h4>
          <ul className="mt-2 space-y-4">{advice.trials.map((trial, index) => <TrialBars key={index} trial={trial} isBest={trial === best} />)}</ul>
        </div>
      )}
      {best && (
        <div>
          <h4 className="font-medium">What to send to your DBA</h4>
          <pre className="mt-2 overflow-x-auto rounded-md bg-panel p-3 font-mono text-xs">{best.indexes.map((index) => index.ddl).join("\n")}</pre>
          <p className="mt-2 text-muted">An index speeds up reads, but it takes storage and makes inserts and updates slightly slower.</p>
        </div>
      )}
      {advice.tips.length > 0 && <ul className="list-disc space-y-1.5 pl-5">{advice.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>}
      <p className="text-xs text-muted">{advice.by === "ai" ? `AI chose the indexes and wrote this explanation. The times were measured in ${inBrowser ? "this browser, so they vary by device" : "the database"}.` : inBrowser ? "Analyzed with built-in rules. The times were measured in this browser, so they vary by device." : "Analyzed with built-in rules. The times were measured in the database."}</p>
    </div>
  );
}

function TrialBars({ trial, isBest }: { trial: Trial; isBest: boolean }) {
  const limit = Math.max(trial.beforeMs, trial.afterMs);
  return (
    <li>
      <p>{trial.indexes.map(describeIndex).join(" and ")}{isBest && <b className="ml-2 text-accent">Recommended</b>}</p>
      {([["Now", trial.beforeMs, "var(--muted)"], ["With index", trial.afterMs, trial.effective ? "var(--accent)" : "var(--muted)"]] as const).map(([name, value, color]) => (
        <div key={name} className="mt-1 grid grid-cols-[5.5rem_minmax(0,1fr)_4.5rem] items-center gap-2">
          <span className="text-muted">{name}</span>
          <span className="h-3 min-w-0.5 rounded-r" style={{ width: `${(100 * value) / limit}%`, background: color }} />
          <span className="text-right tabular-nums">{ms(value)}</span>
        </div>
      ))}
    </li>
  );
}
