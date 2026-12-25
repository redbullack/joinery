"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compile, SpecError } from "@/lib/compile";
import { addTable, resultKey } from "@/lib/edit";
import { formatCell } from "@/lib/format";
import { runQuery } from "@/lib/run-query";
import type { QueryResult } from "@/lib/saved";
import { CATALOGS } from "@/lib/sample";
import { emptySpec, querySpecSchema, SOURCE_IDS, type Catalog, type QuerySpec } from "@/lib/spec";
import { ms } from "@/lib/advice";
import { Canvas } from "./canvas";
import type { AiLimit } from "@/lib/ai-limit";
import { ChatBox } from "./chat-box";
import { Inspector } from "./inspector";
import { Performance } from "./performance";
import { ResultChart } from "./result-chart";
import { ResultGrid } from "./result-grid";
import { Tabs } from "./result-tabs";
import { SaveDialog, type Existing } from "./save-dialog";

type Props = { initialSpec: QuerySpec; existing: Existing | null; signedIn: boolean; aiReady: boolean; aiLimit: AiLimit | null; turnstileKey: string | null };

const STASH_KEY = "joinery-draft"; // 로그인하러 갔다 와도 만들던 노드를 잃지 않게 한다.
const MAX_HISTORY = 50;

type Result = QueryResult & { key: string };
type Snapshot = { spec: QuerySpec; existing: Existing | null; result: Result | null };

export function Editor({ initialSpec, existing: initialExisting, signedIn, aiReady, aiLimit: initialLimit, turnstileKey }: Props) {
  const [spec, setSpec] = useState(initialSpec);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [existing, setExisting] = useState(initialExisting);
  const [fitKey, setFitKey] = useState("first");
  const [result, setResult] = useState<Result | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiLimit, setAiLimit] = useState(initialLimit); // 채팅과 성능 분석이 같은 몫을 쓰므로 한쪽에서 알게 되면 양쪽에 알린다.
  const latestRun = useRef(0);

  const catalog = CATALOGS[spec.source];
  const key = resultKey(spec);
  const compiled = useMemo(() => {
    try { return { ok: true as const, ...compile(spec, catalog) }; }
    catch (reason) {
      if (!(reason instanceof SpecError)) throw reason;
      return { ok: false as const, message: reason.message };
    }
  }, [spec, catalog]);

  const run = useCallback(async (target: QuerySpec) => {
    const number = ++latestRun.current;
    setRunning(true); setError(null);
    try {
      const next = await runQuery(target);
      if (number === latestRun.current) setResult({ ...next, key: resultKey(target) }); // 늦게 도착한 이전 결과는 버린다.
    } catch (reason) {
      if (number === latestRun.current) setError((reason as Error).message);
    }
    if (number === latestRun.current) setRunning(false);
  }, []);

  const change = (update: (spec: QuerySpec) => QuerySpec) => {
    const next = update(spec);
    if (next === spec) return;
    setHistory((current) => [...current, { spec, existing, result }].slice(-MAX_HISTORY));
    setSpec(next);
  };
  const replace = (next: QuerySpec) => { change(() => next); setFitKey(crypto.randomUUID()); void run(next); };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setSpec(previous.spec);
    setExisting(previous.existing);
    setResult((current) => current ?? previous.result); // 비운 것을 되돌리면 그때의 결과도 다시 보여준다.
    setHistory(history.slice(0, -1));
  };
  const clear = () => {
    change((current) => emptySpec(current.source));
    latestRun.current++; // 실행 중이던 결과가 빈 화면에 나타나지 않게 한다.
    setRunning(false); setResult(null); setExisting(null); setError(null);
  };
  /** 두 DB에 같은 데이터가 있다. 노드는 그대로 두고 다른 DB에서 다시 실행해 비교할 수 있게 한다. */
  const switchSource = (source: QuerySpec["source"]) => {
    if (source === spec.source) return;
    const next = { ...spec, source };
    change(() => next);
    latestRun.current++;
    setRunning(false); setResult(null); setError(null);
    if (isComplete(next)) void run(next);
  };
  const canRun = compiled.ok && !running;

  // 처음 열 때 한 번: 로그인 전에 만들던 것이 있으면 되살리고 바로 실행한다.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    queueMicrotask(() => {
      let first = initialSpec;
      const stash = sessionStorage.getItem(STASH_KEY);
      if (stash && signedIn) {
        sessionStorage.removeItem(STASH_KEY);
        try {
          const parsed = querySpecSchema.safeParse(JSON.parse(stash));
          if (parsed.success) { first = parsed.data; setSpec(first); setFitKey("restored"); }
        } catch { /* 읽을 수 없으면 무시한다. */ }
      }
      if (isComplete(first)) void run(first);
    });
  }, [initialSpec, run, signedIn]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canRun) { event.preventDefault(); void run(spec); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canRun, run, spec]);

  const stale = result !== null && result.key !== key;

  return (
    <div className="grid flex-1 lg:grid-cols-[17rem_minmax(0,1fr)_18rem]">
      <aside className="space-y-8 border-line p-4 max-lg:border-b lg:border-r">
        <ChatBox spec={spec} aiReady={aiReady} limit={aiLimit} onLimit={setAiLimit} onDraft={replace} />
        <section className="text-sm">
          <h2 className="text-base font-semibold">Build it yourself</h2>
          <p className="mt-3 mb-1.5 text-muted">1. Choose a database</p>
          <div className="grid grid-cols-2 gap-2">
            {SOURCE_IDS.map((source) => CATALOGS[source]).map((item) => (
              <button key={item.source} type="button" aria-pressed={item.source === spec.source} onClick={() => switchSource(item.source)}
                className="cursor-pointer rounded-md border border-line px-3 py-2 text-left hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-page">
                <span className="block font-medium">{item.title}</span>
                <span className="block text-xs opacity-75">{item.engine}</span>
              </button>
            ))}
          </div>
          <p className="mt-5 mb-1.5 text-muted">2. Add tables</p>
          <ul className="space-y-1.5">
            {catalog.tables.map((table) => (
              <li key={table.name}>
                <button type="button" disabled={spec.tables.length >= 8}
                  onClick={() => { change((current) => addTable(current, table.name, catalog)); setFitKey(crypto.randomUUID()); }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-md border border-line px-3 py-2 text-left hover:border-ink disabled:opacity-45">
                  <span className="font-medium">{table.label}</span>
                  <span className="font-mono text-xs text-muted">{table.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-muted">3. Check the columns to show, and drag the dot next to a column to link another table.</p>
        </section>
      </aside>

      <main className="flex min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
          <h1 className="mr-auto min-w-0 truncate font-semibold">{existing?.title ?? "New query"}</h1>
          <button type="button" className="button" onClick={undo} disabled={history.length === 0}>Undo</button>
          <button type="button" className="button" title="Clears every node. Undo brings them back." onClick={clear} disabled={spec.tables.length === 0}>Reset</button>
          {signedIn
            ? <SaveDialog spec={spec} disabled={!compiled.ok} existing={existing} onSaved={setExisting} />
            : <Link href="/login" className="button" onClick={() => sessionStorage.setItem(STASH_KEY, JSON.stringify(spec))}>Sign in to save</Link>}
          <button type="button" className="button button-primary min-w-20" disabled={!canRun} title="Ctrl+Enter" onClick={() => void run(spec)}>{running ? "Running" : "Run"}</button>
        </div>
        <div className="relative h-[430px] shrink-0 border-b border-line">
          <Canvas spec={spec} catalog={catalog} fitKey={fitKey} onChange={change} />
          {spec.tables.length === 0 && (
            <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-lg text-muted">Pick a table on the left to place it here</p>
          )}
        </div>
        <div className="min-w-0 px-4 pb-10">
          {!compiled.ok && <Notice>{compiled.message}</Notice>}
          {compiled.ok && compiled.warnings.map((warning) => <Notice key={warning}>{warning}</Notice>)}
          {error && <Notice alert>{error}</Notice>}
          <Tabs
            aside={result && <span aria-live="polite">{stale ? "The nodes have changed. Run again" : describeResult(result)}</span>}
            tabs={[
              { name: "Table", content: result ? <div className={stale ? "opacity-50" : ""}><ResultGrid columns={result.columns} rows={result.rows} /></div> : <Empty running={running} /> },
              { name: "Chart", content: result ? <div className={stale ? "opacity-50" : ""}><ResultChart columns={result.columns} rows={result.rows} settings={spec.chart} onChange={(chart) => change((current) => ({ ...current, chart }))} /></div> : <Empty running={running} /> },
              { name: "Performance", content: compiled.ok ? <Performance key={key} spec={spec} catalog={catalog} aiReady={aiReady} limit={aiLimit} onLimit={setAiLimit} turnstileKey={turnstileKey} /> : <Empty running={false} /> },
              { name: "SQL", content: compiled.ok ? <SqlView spec={spec} catalog={catalog} /> : <Empty running={false} /> },
            ]}
          />
        </div>
      </main>

      <aside className="border-line p-4 max-lg:border-t lg:border-l">
        <Inspector spec={spec} catalog={catalog} onChange={change} />
      </aside>
    </div>
  );
}

function isComplete(spec: QuerySpec) {
  try { compile(spec, CATALOGS[spec.source]); return true; } catch { return false; }
}

function Notice({ alert = false, children }: { alert?: boolean; children: string }) {
  return <p role={alert ? "alert" : "status"} className={`mt-3 rounded-md px-3 py-2.5 text-sm ${alert ? "bg-accent text-on-accent" : "bg-panel"}`}>{children}</p>;
}

function Empty({ running }: { running: boolean }) {
  return <p className="py-10 text-center text-muted">{running ? "Running the query" : "Complete the nodes and run to see the result"}</p>;
}

/** DB가 알려 주면 읽은 행 수도 보여준다. 적은 행을 얻으려고 많은 행을 읽는 쿼리가 느린 쿼리다. */
function describeResult({ rows, ms: elapsed, rowsRead, cached, local }: QueryResult) {
  const parts = [`${rows.length.toLocaleString("en-US")} ${rows.length === 1 ? "row" : "rows"}`, cached ? "cached result" : ms(elapsed)];
  if (rowsRead) parts.push(`${rowsRead.toLocaleString("en-US")} rows read${cached ? " the first time" : ""}`);
  if (local) parts.push("run in your browser because today's quota is used up");
  return parts.join(", ");
}

const ENGINES = ["SQLite", "PostgreSQL"] as const;

/** 같은 노드를 DB마다 어떻게 쓰는지 바꿔 가며 볼 수 있다. */
export function SqlView({ spec, catalog }: { spec: QuerySpec; catalog: Catalog }) {
  const [engine, setEngine] = useState(catalog.engine);
  const { sql, values } = compile(spec, { ...catalog, engine });
  return (
    <div className="space-y-3 text-sm">
      <div role="group" aria-label="SQL dialect" className="flex flex-wrap items-center gap-2">
        {ENGINES.map((item) => (
          <button key={item} type="button" aria-pressed={item === engine} onClick={() => setEngine(item)}
            className="cursor-pointer rounded-md border border-line px-3 py-1.5 hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-page">{item}</button>
        ))}
        <span className="text-muted">{engine === catalog.engine ? "This is the SQL that runs." : `This is how ${engine} would write it.`}</span>
      </div>
      <pre className="overflow-x-auto rounded-md bg-panel p-4 font-mono leading-relaxed">{sql}</pre>
      {values.length > 0 && <p className="text-muted">Values passed separately: {values.map((value, index) => `(${index + 1}) ${formatCell(value)}`).join(", ")}</p>}
    </div>
  );
}
