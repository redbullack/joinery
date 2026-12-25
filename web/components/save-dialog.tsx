"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { postJson } from "@/lib/format";
import type { QuerySpec } from "@/lib/spec";
import { savedHref } from "@/lib/target";
import { VISIBILITIES, VISIBILITY_LABEL, type Visibility } from "@/lib/visibility";

export type Existing = { id: string; title: string; visibility: Visibility };

export function SaveDialog({ spec, disabled, existing, onSaved }: { spec: QuerySpec; disabled: boolean; existing: Existing | null; onSaved: (saved: Existing) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const asNew = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "new";
    const body = { title: String(form.get("title")), visibility: form.get("visibility") as Visibility, spec };
    setBusy(true); setError(null);
    try {
      let id = existing?.id;
      if (id && !asNew) await postJson(`/api/queries/${id}`, body, "PATCH");
      else id = (await postJson<{ id: string }>("/api/queries", body)).id;
      onSaved({ id, title: body.title, visibility: body.visibility });
      setSavedId(id);
    } catch (reason) { setError((reason as Error).message); }
    setBusy(false);
  };

  return (
    <>
      <button type="button" className="button" disabled={disabled} onClick={() => { setSavedId(null); setError(null); dialog.current?.showModal(); }}>저장</button>
      <dialog ref={dialog} aria-labelledby="save-title" className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-line bg-page p-6 text-ink backdrop:bg-black/40">
        {savedId ? (
          <div className="space-y-4">
            <h2 id="save-title" className="text-xl font-bold">저장했습니다</h2>
            <p className="text-sm text-muted">노드 구성과 지금 결과를 함께 저장했습니다.</p>
            <div className="flex gap-2">
              <Link href={savedHref(savedId)} className="button button-primary">저장한 화면 보기</Link>
              <button type="button" className="button" onClick={() => dialog.current?.close()}>계속 편집</button>
            </div>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-5">
            <h2 id="save-title" className="text-xl font-bold">쿼리 저장</h2>
            <label className="block text-sm">
              <span className="mb-1.5 block">이름</span>
              <input name="title" required maxLength={80} defaultValue={existing?.title ?? ""} placeholder="예: 월별 매출" className="field" />
            </label>
            <fieldset className="text-sm">
              <legend className="mb-1.5">누가 볼 수 있나요?</legend>
              {VISIBILITIES.map((value) => (
                <label key={value} className="flex cursor-pointer items-center gap-2 py-1.5">
                  <input type="radio" name="visibility" value={value} defaultChecked={value === (existing?.visibility ?? "private")} className="size-4 accent-(--accent)" />
                  {VISIBILITY_LABEL[value]}
                </label>
              ))}
            </fieldset>
            {error && <p role="alert" className="text-sm text-accent">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button value="save" className="button button-primary" disabled={busy}>{busy ? "저장하는 중" : existing ? "덮어쓰기" : "저장"}</button>
              {existing && <button value="new" className="button" disabled={busy}>새로 저장</button>}
              <button type="button" className="button" onClick={() => dialog.current?.close()}>닫기</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
