import type { Metadata } from "next";
import { LibraryView } from "@/components/library-view";
import { SiteHeader } from "@/components/site-header";
import { getViewer } from "@/lib/auth";
import { listMine, listPublic } from "@/lib/saved";

export const metadata: Metadata = { title: "보관함" };

export default async function LibraryPage() {
  const viewer = await getViewer();
  const [mine, shared] = await Promise.all([viewer ? listMine(viewer.id) : [], listPublic(viewer?.id ?? null)]);
  return (
    <>
      <SiteHeader viewer={viewer} />
      <LibraryView signedIn={viewer !== null} mine={mine} shared={shared} />
    </>
  );
}
