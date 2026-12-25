"use client";

import { LibraryView } from "@/components/library-view";
import { LoadFailed, Loading } from "@/components/loading";
import { SiteHeader } from "@/components/site-header";
import type { SavedSummary } from "@/lib/saved";
import { SIGNED_OUT, useJson, useSession } from "@/lib/session";

export default function LibraryPage() {
  const session = useSession();
  const lists = useJson<{ mine: SavedSummary[]; shared: SavedSummary[] } | null>("/api/queries", null, true);
  return (
    <>
      <title>Library · Joinery</title>
      <SiteHeader viewer={session?.viewer ?? null} />
      {session === SIGNED_OUT || lists === null ? <LoadFailed />
        : session && lists ? <LibraryView signedIn={session.viewer !== null} {...lists} /> : <Loading />}
    </>
  );
}
