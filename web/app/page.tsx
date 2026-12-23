import type { Metadata } from "next";
import { Editor } from "@/components/editor";
import { SiteHeader } from "@/components/site-header";
import { isAiReady } from "@/lib/ai";
import { getViewer } from "@/lib/auth";
import { assemble } from "@/lib/draft";
import { getSaved } from "@/lib/saved";
import { getCatalogs } from "@/lib/sources";

export const metadata: Metadata = { title: "쿼리 만들기" };

type Props = { searchParams: Promise<{ from?: string | string[] }> };

/** from이 있으면 저장한 쿼리를 이어서 편집한다. 남의 쿼리라면 사본으로 시작한다. */
export default async function EditorPage({ searchParams }: Props) {
  const [{ from }, viewer, catalogs] = await Promise.all([searchParams, getViewer(), getCatalogs()]);
  const saved = typeof from === "string" ? await getSaved(from, viewer?.id ?? null) : null;

  // 빈 화면 대신 바로 고쳐 볼 수 있는 예제로 시작한다.
  const example = () => assemble({
    columns: [{ table: "orders", column: "ordered_at", bucket: "month" }, { table: "order_items", column: "amount", aggregate: "sum" }],
    filters: [], sort: { index: 0, direction: "asc" }, limit: 100,
  }, catalogs[0]);

  return (
    <>
      <SiteHeader viewer={viewer} />
      <Editor key={saved?.id ?? "new"} catalogs={catalogs} initialSpec={saved?.spec ?? example()} signedIn={viewer !== null} aiReady={isAiReady()}
        existing={saved?.mine ? { id: saved.id, title: saved.title, visibility: saved.visibility } : null} />
    </>
  );
}
