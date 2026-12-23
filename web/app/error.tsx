"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-20">
      <h1 className="text-3xl font-bold">DB에 연결하지 못했습니다</h1>
      <p className="text-muted">PostgreSQL과 MySQL 컨테이너가 실행 중인지 확인한 뒤 다시 시도해 주세요.</p>
      <button onClick={reset} className="button button-primary">다시 시도</button>
    </main>
  );
}
