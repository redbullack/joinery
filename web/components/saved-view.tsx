import { useState } from "react";
import { Canvas } from "@/components/canvas";
import { SqlView } from "@/components/editor";
import { ResultChart } from "@/components/result-chart";
import { ResultGrid } from "@/components/result-grid";
import { Tabs } from "@/components/result-tabs";
import { ShareControls } from "@/components/share-controls";
import type { SavedQuery } from "@/lib/saved";
import type { Catalog } from "@/lib/spec";

export function SavedView({ saved, catalog }: { saved: SavedQuery; catalog: Catalog }) {
  const [tab, setTab] = useState(0);
  return (
    <main className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10">
      <div className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{saved.title}</h1>
        <p className="text-muted">Saved by {saved.owner} on {saved.updatedAt}, using {catalog.title} ({catalog.engine}).</p>
        <ShareControls id={saved.id} mine={saved.mine} visibility={saved.visibility} />
      </div>
      <Tabs active={tab} onActive={setTab} aside={`${saved.result.rows.length.toLocaleString("en-US")} rows`} tabs={[
        { name: "Table", content: <ResultGrid columns={saved.result.columns} rows={saved.result.rows} /> },
        { name: "Chart", content: <ResultChart columns={saved.result.columns} rows={saved.result.rows} settings={saved.spec.chart} /> },
        { name: "SQL", content: <SqlView spec={saved.spec} catalog={catalog} /> },
      ]} />
      <section>
        <h2 className="mb-3 text-xl font-semibold">Nodes</h2>
        <div className="h-[420px] overflow-hidden rounded-lg border border-line">
          <Canvas spec={saved.spec} catalog={catalog} readOnly fitKey={saved.id} />
        </div>
      </section>
    </main>
  );
}
