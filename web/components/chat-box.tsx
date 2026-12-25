"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AiLimit } from "@/lib/ai-limit";
import { postJson, type RequestError } from "@/lib/format";
import type { QuerySpec } from "@/lib/spec";
import { useKept } from "@/lib/workspace";
import { AiLimitNotice } from "./ai-limit-notice";

const EXAMPLES = ["Monthly sales", "Sales by category in 2026", "Top 5 regions by number of orders", "Average satisfaction by team"];

type Entry = { from: "me" | "app"; text: string; by?: "ai" | "rules" };
const BY_LABEL = { ai: "Answered by AI", rules: "Answered by built-in rules" };

type Props = { spec: QuerySpec; aiReady: boolean; limit: AiLimit | null; onLimit: (limit: AiLimit | null) => void; onDraft: (spec: QuerySpec) => void };

/** 문장으로 노드를 만든다. 만든 뒤에도 노드를 직접 고칠 수 있다. */
export function ChatBox({ spec, aiReady, limit, onLimit, onDraft }: Props) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null;
  const [entries, setEntries] = useKept<Entry[]>("chat", () => []);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [entries, busy]); // 새 답이 아래에 가려지지 않게 한다.

  const ask = async (message: string) => {
    if (!message.trim() || busy) return;
    setPending(message); setText("");
    let answer: Entry;
    try {
      const draft = await postJson<{ by: "ai" | "rules"; spec: QuerySpec; notice: string | null; limit: AiLimit | null }>("/api/draft", { message, spec });
      const text = `${draft.notice && !draft.limit ? `${draft.notice} I used built-in rules instead. ` : ""}Placed ${draft.spec.tables.length} ${draft.spec.tables.length === 1 ? "table" : "tables"} and ran the query. You can adjust the nodes directly.`;
      answer = { from: "app", text, by: draft.by };
      onLimit(draft.limit);
      onDraft(draft.spec);
    } catch (error) {
      const { message, limit: reached } = error as RequestError;
      answer = { from: "app", text: message };
      if (reached) onLimit(reached);
    }
    setEntries((current) => [...current, { from: "me" as const, text: message }, answer].slice(-6)); // 답과 함께 남겨, 기다리다 화면을 옮겨도 질문만 남지 않게 한다.
    setPending(null);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(text); };

  return (
    <section className="text-sm">
      <h2 className="text-base font-semibold">Describe it</h2>
      <p className="mt-1 text-muted">{aiReady ? "Say what you want to see and AI places the nodes." : "Name a value and a grouping, like “monthly sales”, to place the nodes."}</p>
      {aiReady && <p className="mt-1 text-xs text-muted">Sent to an outside AI service, so leave out personal details. <Link href="/privacy" className="underline underline-offset-4 hover:text-ink">Privacy</Link></p>}
      {limit && <AiLimitNotice limit={limit}>Built-in rules read your request for now, so keep it short, like “monthly sales”.</AiLimitNotice>}
      {(entries.length > 0 || busy) && (
        <ol ref={list} aria-live="polite" className="mt-3 max-h-52 space-y-2 overflow-y-auto">
          {entries.map((entry, index) => (
            <li key={index} className={entry.from === "me" ? "ml-6 w-fit rounded-lg bg-ink px-3 py-1.5 text-page" : "mr-4 text-muted"}>
              {entry.text}
              {entry.by && <span className={`mt-0.5 block text-xs font-medium ${entry.by === "ai" ? "text-accent" : ""}`}>{BY_LABEL[entry.by]}</span>}
            </li>
          ))}
          {busy && <li className="ml-6 w-fit rounded-lg bg-ink px-3 py-1.5 text-page">{pending}</li>}
          {busy && (
            <li className="flex w-fit gap-1 rounded-lg bg-panel px-3 py-2.5">
              <span className="sr-only">Creating</span>
              {[0, 150, 300].map((delay) => <span key={delay} aria-hidden className="size-1.5 animate-bounce rounded-full bg-muted motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />)}
            </li>
          )}
        </ol>
      )}
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <input id="chat-message" aria-label="Data you want to see" className="field" value={text} maxLength={500} placeholder="e.g. monthly sales" onChange={(event) => setText(event.target.value)} />
        <button className="button shrink-0" disabled={busy || !text.trim()} aria-busy={busy}>
          {busy && <span aria-hidden className="mr-1.5 inline-block size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent align-[-2px] motion-reduce:animate-none" />}
          {busy ? "Creating" : "Create"}
        </button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {EXAMPLES.map((example) => (
          <button key={example} type="button" disabled={busy} onClick={() => void ask(example)} className="cursor-pointer rounded-full bg-panel px-3 py-1.5 hover:bg-line">{example}</button>
        ))}
      </div>
    </section>
  );
}
