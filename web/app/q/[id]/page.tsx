import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Canvas } from "@/components/canvas";
import { SqlView } from "@/components/editor";
import { ResultChart } from "@/components/result-chart";
import { ResultGrid } from "@/components/result-grid";
import { Tabs } from "@/components/result-tabs";
import { ShareControls } from "@/components/share-controls";
import { SiteHeader } from "@/components/site-header";
import { getViewer } from "@/lib/auth";
import { compile } from "@/lib/compile";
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
  const { sql, values } = compile(saved.spec, catalog);

  return (
    <>
      <SiteHeader viewer={viewer} />
      <main className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10">
        <div className="space-y-4">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{saved.title}</h1>
          <p className="text-muted">{saved.owner}, {saved.updatedAt}에 저장한 결과입니다. {catalog.title}({catalog.engine}) 데이터를 사용했습니다.</p>
          <ShareControls id={saved.id} mine={saved.mine} visibility={saved.visibility} />
        </div>
        <Tabs initial={0} aside={`${saved.result.rows.length.toLocaleString()}행`} tabs={[
          { name: "차트", content: <ResultChart columns={saved.result.columns} rows={saved.result.rows} settings={saved.spec.chart} /> },
          { name: "표", content: <ResultGrid columns={saved.result.columns} rows={saved.result.rows} /> },
          { name: "SQL", content: <SqlView sql={sql} values={values} /> },
        ]} />
        <section>
          <h2 className="mb-3 text-xl font-semibold">노드 구성</h2>
          <div className="h-[420px] overflow-hidden rounded-lg border border-line">
            <Canvas spec={saved.spec} catalog={catalog} readOnly fitKey={saved.id} />
          </div>
        </section>
      </main>
    </>
  );
}
