/** 바로 끝나면 깜빡이지 않도록 조금 기다렸다가 나타난다. */
export function Loading() {
  return (
    <p role="status" className="appear-late flex items-center justify-center gap-2 px-4 py-24 text-sm text-muted">
      <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />
      Loading
    </p>
  );
}

/** 읽지 못했을 때 빈 화면 대신 보여준다. */
export function LoadFailed() {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-20">
      <h1 className="text-3xl font-bold">This page could not be loaded</h1>
      <p className="text-muted">The server did not answer. Your nodes are kept, so you can reload safely.</p>
      <button type="button" className="button" onClick={() => window.location.reload()}>Reload</button>
    </main>
  );
}
