"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Editor } from "@/components/editor";
import { Loading } from "@/components/loading";
import { SiteHeader } from "@/components/site-header";
import type { SavedQuery } from "@/lib/saved";
import { useJson, useSession } from "@/lib/session";
import { openSaved } from "@/lib/workspace";

/** 편집 화면. from이 있으면 저장한 쿼리를 올린 뒤 주소에서 뺀다. 남겨 두면 새로 고칠 때 고친 것이 처음으로 돌아간다. */
export default function EditorPage() {
  return <Suspense fallback={<SiteHeader viewer={null} />}><LoadedEditor /></Suspense>;
}

function LoadedEditor() {
  const router = useRouter();
  const from = useSearchParams().get("from");
  const session = useSession();
  const saved = useJson<SavedQuery | null>(from && `/api/queries/${encodeURIComponent(from)}`, null);
  useEffect(() => {
    if (!from || saved === undefined) return;
    if (saved) openSaved(saved);
    router.replace("/");
  }, [from, router, saved]);
  return (
    <>
      <SiteHeader viewer={session?.viewer ?? null} />
      {session && !from
        ? <Editor turnstileKey={session.turnstileKey} signedIn={session.viewer !== null} aiReady={session.aiReady} aiLimit={session.aiLimit} />
        : <Loading />}
    </>
  );
}
