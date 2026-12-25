"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/format";
import { VISIBILITIES, VISIBILITY_LABEL, type Visibility } from "@/lib/visibility";

export function ShareControls({ id, mine, visibility: initial }: { id: string; mine: boolean; visibility: Visibility }) {
  const router = useRouter();
  const [visibility, setVisibility] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const act = async (work: () => Promise<string | null>) => {
    try { setMessage(await work()); } catch (error) { setMessage((error as Error).message); }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/?from=${id}`} className="button button-primary">{mine ? "이어서 편집" : "사본으로 편집"}</Link>
      {mine && (
        <select aria-label="공개 범위" className="field w-auto" value={visibility}
          onChange={(event) => act(async () => { await postJson(`/api/queries/${id}`, { visibility: event.target.value }, "PATCH"); setVisibility(event.target.value as Visibility); return "공개 범위를 바꿨습니다"; })}>
          {VISIBILITIES.map((value) => <option key={value} value={value}>{VISIBILITY_LABEL[value]}</option>)}
        </select>
      )}
      {visibility !== "private" && (
        <button type="button" className="button" onClick={() => act(async () => { await navigator.clipboard.writeText(location.href); return "주소를 복사했습니다"; })}>주소 복사</button>
      )}
      {mine && (confirming ? (
        <>
          <button type="button" className="button border-accent text-accent" onClick={() => act(async () => { await postJson(`/api/queries/${id}`, {}, "DELETE"); router.push("/library"); router.refresh(); return null; })}>정말 삭제</button>
          <button type="button" className="button" onClick={() => setConfirming(false)}>취소</button>
        </>
      ) : <button type="button" className="button" onClick={() => setConfirming(true)}>삭제</button>)}
      <span role="status" className="text-sm text-muted">{message}</span>
    </div>
  );
}
