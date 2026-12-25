"use client";

import { useState, type FormEvent } from "react";
import { postJson } from "@/lib/format";
import type { QuerySpec } from "@/lib/spec";

const EXAMPLES = ["Monthly sales", "Sales by category in 2026", "Top 5 regions by number of orders", "Average satisfaction by team"];

type Entry = { from: "me" | "app"; text: string };

/** 문장으로 노드를 만든다. 만든 뒤에도 노드를 직접 고칠 수 있다. */
export function ChatBox({ spec, aiReady, onDraft }: { spec: QuerySpec; aiReady: boolean; onDraft: (spec: QuerySpec) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);

  const ask = async (message: string) => {
    if (!message.trim() || busy) return;
    setBusy(true); setText("");
    setEntries((current) => [...current, { from: "me" as const, text: message }].slice(-6));
    let answer: string;
    try {
      const draft = await postJson<{ by: "ai" | "rules"; spec: QuerySpec; notice: string | null }>("/api/draft", { message, spec });
      onDraft(draft.spec);
      answer = `${draft.notice ? `${draft.notice} I used built-in rules instead. ` : ""}Placed ${draft.spec.tables.length} ${draft.spec.tables.length === 1 ? "table" : "tables"} and ran the query. You can adjust the nodes directly.`;
    } catch (error) { answer = (error as Error).message; }
    setEntries((current) => [...current, { from: "app" as const, text: answer }].slice(-6));
    setBusy(false);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(text); };

  return (
    <section className="text-sm">
      <h2 className="text-base font-semibold">Describe it</h2>
      <p className="mt-1 text-muted">{aiReady ? "Say what you want to see and AI places the nodes." : "Name a value and a grouping, like “monthly sales”, to place the nodes."}</p>
      {entries.length > 0 && (
        <ol aria-live="polite" className="mt-3 max-h-52 space-y-2 overflow-y-auto">
          {entries.map((entry, index) => (
            <li key={index} className={entry.from === "me" ? "ml-6 w-fit rounded-lg bg-ink px-3 py-1.5 text-page" : "mr-4 text-muted"}>{entry.text}</li>
          ))}
        </ol>
      )}
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <input id="chat-message" aria-label="Data you want to see" className="field" value={text} maxLength={500} placeholder="e.g. monthly sales" onChange={(event) => setText(event.target.value)} />
        <button className="button shrink-0" disabled={busy || !text.trim()}>{busy ? "Creating" : "Create"}</button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {EXAMPLES.map((example) => (
          <button key={example} type="button" disabled={busy} onClick={() => void ask(example)} className="cursor-pointer rounded-full bg-panel px-3 py-1.5 hover:bg-line">{example}</button>
        ))}
      </div>
    </section>
  );
}
