"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/format";
import { syncExisting } from "@/lib/workspace";
import { VISIBILITIES, VISIBILITY_LABEL, type Visibility } from "@/lib/visibility";

export function ShareControls({ id, mine, visibility: initial }: { id: string; mine: boolean; visibility: Visibility }) {
  const router = useRouter();
  const [visibility, setVisibility] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const act = async (work: () => Promise<string | null>) => {
    try { setMessage(await work()); } catch (error) { setMessage((error as Error).message); }
  };

  /** 고른 것을 먼저 보여주고, 저장하지 못하면 되돌린다. */
  const changeVisibility = (next: Visibility) => act(async () => {
    setVisibility(next);
    try { await postJson(`/api/queries/${id}`, { visibility: next }, "PATCH"); } catch (error) { setVisibility(visibility); throw error; }
    syncExisting(id, next);
    return `Saved: ${VISIBILITY_LABEL[next]}`;
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/?from=${id}`} className="button button-primary">{mine ? "Continue editing" : "Edit a copy"}</Link>
      {mine && (
        <select aria-label="Who can see it" className="field w-auto" value={visibility}
          onChange={(event) => void changeVisibility(event.target.value as Visibility)}>
          {VISIBILITIES.map((value) => <option key={value} value={value}>{VISIBILITY_LABEL[value]}</option>)}
        </select>
      )}
      {visibility !== "private" && (
        <button type="button" className="button" onClick={() => act(async () => { await navigator.clipboard.writeText(location.href); return "Link copied"; })}>Copy link</button>
      )}
      {mine && (confirming ? (
        <>
          <button type="button" className="button border-accent text-accent" onClick={() => act(async () => { await postJson(`/api/queries/${id}`, {}, "DELETE"); syncExisting(id, null); router.push("/library"); return null; })}>Delete for good</button>
          <button type="button" className="button" onClick={() => setConfirming(false)}>Cancel</button>
        </>
      ) : <button type="button" className="button" onClick={() => setConfirming(true)}>Delete</button>)}
      <span role="status" className="text-sm text-muted">{message}</span>
    </div>
  );
}
