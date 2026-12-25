import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SavedView } from "@/components/saved-view";
import { SiteHeader } from "@/components/site-header";
import { getViewer } from "@/lib/auth";
import { getSaved } from "@/lib/saved";
import { getCatalog } from "@/lib/sources";

type Props = { params: Promise<{ id: string }> };

const load = cache(async (id: string) => {
  const viewer = await getViewer();
  return { viewer, saved: await getSaved(id, viewer?.id ?? null) };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saved } = await load((await params).id);
  // 링크로만 공유한 쿼리는 검색에 나오지 않게 한다.
  return { title: saved?.title ?? "볼 수 없는 쿼리", robots: saved?.visibility === "public" ? undefined : { index: false } };
}

export default async function SavedPage({ params }: Props) {
  const { viewer, saved } = await load((await params).id);
  if (!saved) notFound();
  const catalog = await getCatalog(saved.spec.source);

  return (
    <>
      <SiteHeader viewer={viewer} />
      <SavedView saved={saved} catalog={catalog} />
    </>
  );
}
