import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { getViewer } from "@/lib/auth";
import { listMine, listPublic, type SavedSummary } from "@/lib/saved";
import { VISIBILITY_LABEL } from "@/lib/visibility";

export const metadata: Metadata = { title: "보관함" };

const SOURCE_LABEL = { shop: "쇼핑몰, PostgreSQL", support: "고객센터, MySQL" };

export default async function LibraryPage() {
  const viewer = await getViewer();
  const [mine, shared] = await Promise.all([viewer ? listMine(viewer.id) : [], listPublic(viewer?.id ?? null)]);
  return (
    <>
      <SiteHeader viewer={viewer} />
      <main className="mx-auto w-full max-w-4xl space-y-14 px-4 py-10">
        <section>
          <h1 className="text-3xl font-bold tracking-tight">내 쿼리</h1>
          {!viewer ? <p className="mt-3 text-muted"><Link href="/login" className="text-accent underline underline-offset-4">로그인</Link>하면 저장한 쿼리가 여기에 모입니다.</p>
            : mine.length === 0 ? <p className="mt-3 text-muted">아직 저장한 쿼리가 없습니다. <Link href="/" className="text-accent underline underline-offset-4">새 쿼리 만들기</Link></p>
            : <SavedList items={mine} />}
        </section>
        <section>
          <h2 className="text-2xl font-bold tracking-tight">공개된 쿼리</h2>
          {shared.length === 0 ? <p className="mt-3 text-muted">아직 공개된 쿼리가 없습니다.</p> : <SavedList items={shared} />}
        </section>
      </main>
    </>
  );
}

function SavedList({ items }: { items: SavedSummary[] }) {
  return (
    <ul className="mt-4 border-t border-ink">
      {items.map((item) => (
        <li key={item.id} className="border-b border-line">
          <Link href={`/q/${item.id}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-4 hover:bg-panel">
            <span className="text-lg font-medium">{item.title}</span>
            <span className="text-sm text-muted">{item.mine ? VISIBILITY_LABEL[item.visibility] : item.owner}</span>
            <span className="w-full text-sm text-muted">{SOURCE_LABEL[item.source]}, 테이블 {item.tables}개, {item.rows.toLocaleString()}행, {item.updatedAt}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
