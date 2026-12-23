"use client";

import { useState, type FormEvent } from "react";
import { postJson } from "@/lib/format";
import type { QuerySpec, SourceId } from "@/lib/spec";

const EXAMPLES: Record<SourceId, string[]> = {
  shop: ["월별 매출", "2026년 분류별 매출", "지역별 주문 수 상위 5개"],
  support: ["팀별 평균 만족도", "월별 문의 수", "문의 유형별 처리 시간"],
};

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
      answer = `${draft.notice ? `${draft.notice} 대신 규칙으로 해석했습니다. ` : ""}테이블 ${draft.spec.tables.length}개를 놓고 실행했습니다. 노드에서 바로 고칠 수 있습니다.`;
    } catch (error) { answer = (error as Error).message; }
    setEntries((current) => [...current, { from: "app" as const, text: answer }].slice(-6));
    setBusy(false);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(text); };

  return (
    <section className="text-sm">
      <h2 className="text-base font-semibold">말로 만들기</h2>
      <p className="mt-1 text-muted">{aiReady ? "보고 싶은 내용을 적으면 AI가 노드를 놓습니다." : "‘월별 매출’처럼 기준과 값을 적으면 노드를 놓습니다."}</p>
      {entries.length > 0 && (
        <ol aria-live="polite" className="mt-3 max-h-52 space-y-2 overflow-y-auto">
          {entries.map((entry, index) => (
            <li key={index} className={entry.from === "me" ? "ml-6 w-fit rounded-lg bg-ink px-3 py-1.5 text-page" : "mr-4 text-muted"}>{entry.text}</li>
          ))}
        </ol>
      )}
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <input id="chat-message" aria-label="보고 싶은 데이터" className="field" value={text} maxLength={500} placeholder="예: 월별 매출" onChange={(event) => setText(event.target.value)} />
        <button className="button shrink-0" disabled={busy || !text.trim()}>{busy ? "만드는 중" : "만들기"}</button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {EXAMPLES[spec.source].map((example) => (
          <button key={example} type="button" disabled={busy} onClick={() => void ask(example)} className="cursor-pointer rounded-full bg-panel px-3 py-1.5 hover:bg-line">{example}</button>
        ))}
      </div>
    </section>
  );
}
