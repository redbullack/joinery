import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-20">
      <h1 className="text-3xl font-bold">This page is not available</h1>
      <p className="text-muted">It may have been deleted, or only its owner can see it.</p>
      <Link href="/library" className="button">Go to the Library</Link>
    </main>
  );
}
