"use client";

import { LibraryView } from "@/components/library-view";
import { SiteHeader } from "@/components/site-header";
import type { SavedSummary } from "@/lib/saved";
import { useJson, useSession } from "@/lib/session";

const NOTHING = { mine: [] as SavedSummary[], shared: [] as SavedSummary[] };

export default function LibraryPage() {
  const session = useSession();
  const lists = useJson("/api/queries", NOTHING);
  return (
    <>
      <title>Library · Joinery</title>
      <SiteHeader viewer={session?.viewer ?? null} />
      {session && lists && <LibraryView signedIn={session.viewer !== null} {...lists} />}
    </>
  );
}
