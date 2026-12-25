import Link from "next/link";
import type { Viewer } from "@/lib/saved";
import { SignOut } from "./sign-out";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader({ viewer }: { viewer: Viewer | null }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-5 border-b border-line px-4">
      <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
        <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
          <path fill="var(--ink)" d="M2 6h14v7h6v6h-6v7H2z" />
          <path fill="var(--accent)" d="M18 6h12v20H18v-5h6V11h-6z" />
        </svg>
        Joinery
      </Link>
      <nav className="flex gap-4 text-sm">
        <Link href="/" className="py-2 hover:underline">New query</Link>
        <Link href="/library" className="py-2 hover:underline">Library</Link>
      </nav>
      <div className="ml-auto flex items-center gap-3 text-sm">
        {viewer ? (
          <>
            <span className="max-w-32 truncate text-muted">{viewer.name}</span>
            <SignOut />
          </>
        ) : (
          <Link href="/login" className="button">Sign in</Link>
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}
