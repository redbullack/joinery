import Link from "next/link";
import { DeleteAccount } from "@/components/delete-account";
import type { SavedSummary } from "@/lib/saved";
import { CATALOGS } from "@/lib/sample";
import { VISIBILITY_LABEL } from "@/lib/visibility";

const count = (value: number, noun: string) => `${value.toLocaleString("en-US")} ${noun}${value === 1 ? "" : "s"}`;

export function LibraryView({ signedIn, mine, shared }: { signedIn: boolean; mine: SavedSummary[]; shared: SavedSummary[] }) {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-14 px-4 py-10">
      <section>
        <h1 className="text-3xl font-bold tracking-tight">My queries</h1>
        {!signedIn ? <p className="mt-3 text-muted"><Link href="/login" className="text-accent underline underline-offset-4">Sign in</Link> to keep your saved queries here.</p>
          : mine.length === 0 ? <p className="mt-3 text-muted">You have no saved queries yet. <Link href="/" className="text-accent underline underline-offset-4">Create one</Link></p>
          : <SavedList items={mine} />}
      </section>
      <section>
        <h2 className="text-2xl font-bold tracking-tight">Public queries</h2>
        {shared.length === 0 ? <p className="mt-3 text-muted">No public queries yet.</p> : <SavedList items={shared} />}
      </section>
      {signedIn && <DeleteAccount />}
      <p className="text-sm text-muted"><Link href="/privacy" className="underline underline-offset-4 hover:text-ink">Privacy</Link></p>
    </main>
  );
}

function SavedList({ items }: { items: SavedSummary[] }) {
  return (
    <ul className="mt-4 border-t border-ink">
      {items.map((item) => (
        <li key={item.id} className="border-b border-line">
          <Link href={`/q?id=${item.id}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-4 hover:bg-panel">
            <span className="text-lg font-medium">{item.title}</span>
            <span className="text-sm text-muted">{item.mine ? VISIBILITY_LABEL[item.visibility] : item.owner}</span>
            <span className="w-full text-sm text-muted">{CATALOGS[item.source].title}, {count(item.tables, "table")}, {count(item.rows, "row")}, {item.updatedAt}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
