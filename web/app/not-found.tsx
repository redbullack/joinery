import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-20">
      <h1 className="text-3xl font-bold">볼 수 없는 쿼리입니다</h1>
      <p className="text-muted">삭제되었거나 만든 사람만 볼 수 있게 설정되어 있습니다.</p>
      <Link href="/library" className="button">보관함으로 가기</Link>
    </main>
  );
}
