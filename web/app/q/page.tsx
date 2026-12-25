"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import NotFound from "@/app/not-found";
import { Loading } from "@/components/loading";
import { SavedView } from "@/components/saved-view";
import { SiteHeader } from "@/components/site-header";
import { CATALOGS } from "@/lib/sample";
import type { SavedQuery } from "@/lib/saved";
import { useJson, useSession } from "@/lib/session";

export default function SavedPage() {
  return <Suspense fallback={<SiteHeader viewer={null} />}><LoadedQuery /></Suspense>;
}

function LoadedQuery() {
  const id = useSearchParams().get("id");
  const session = useSession();
  const saved = useJson<SavedQuery | null>(id && `/api/queries/${encodeURIComponent(id)}`, null);
  return (
    <>
      <title>{`${saved?.title ?? "Saved query"} · Joinery`}</title>
      <meta name="robots" content="noindex" />
      <SiteHeader viewer={session?.viewer ?? null} />
      {saved === undefined && <Loading />}
      {saved === null && <NotFound />}
      {saved && <SavedView saved={saved} catalog={CATALOGS[saved.spec.source]} />}
    </>
  );
}
