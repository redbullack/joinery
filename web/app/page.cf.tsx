"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { SAMPLE_CATALOGS } from "@/cloudflare/sample";
import { Editor } from "@/components/editor";
import { SiteHeader } from "@/components/site-header";
import { exampleSpec } from "@/lib/example";
import type { SavedQuery } from "@/lib/saved";
import { useJson, useSession } from "@/lib/session";

/** 공개 버전의 편집 화면. from이 있으면 저장한 쿼리를 이어서 편집한다. */
export default function EditorPage() {
  return <Suspense fallback={<SiteHeader viewer={null} />}><LoadedEditor /></Suspense>;
}

function LoadedEditor() {
  const from = useSearchParams().get("from");
  const session = useSession();
  const saved = useJson<SavedQuery | null>(from && `/api/queries/${encodeURIComponent(from)}`, null);
  return (
    <>
      <SiteHeader viewer={session?.viewer ?? null} />
      {session && saved !== undefined && (
        <Editor key={saved?.id ?? "new"} catalogs={[SAMPLE_CATALOGS.shop, SAMPLE_CATALOGS.support]} initialSpec={saved?.spec ?? exampleSpec(SAMPLE_CATALOGS.shop)}
          signedIn={session.viewer !== null} aiReady={session.aiReady} existing={saved?.mine ? { id: saved.id, title: saved.title, visibility: saved.visibility } : null} />
      )}
    </>
  );
}
