"use client";

import { useState } from "react";
import { postJson } from "@/lib/format";
import { forgetWork } from "@/lib/workspace";

export function DeleteAccount() {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    try {
      await postJson("/api/account", {}, "DELETE");
      await postJson("/api/auth/sign-out", {}).catch(() => {}); // 계정은 이미 지워졌고, 브라우저에 남은 쿠키를 치운다.
      forgetWork();
      window.location.replace("/");
    } catch (reason) { setError((reason as Error).message); }
  };
  return (
    <section className="text-sm">
      <h2 className="text-2xl font-bold tracking-tight">Account</h2>
      <p className="mt-3 text-muted">Deleting your account also deletes your name, email, and every query you saved. This cannot be undone.</p>
      <div className="mt-3 flex items-center gap-2">
        {confirming ? (
          <>
            <button type="button" className="button border-accent text-accent" onClick={() => void remove()}>Delete everything</button>
            <button type="button" className="button" onClick={() => setConfirming(false)}>Cancel</button>
          </>
        ) : <button type="button" className="button" onClick={() => setConfirming(true)}>Delete account</button>}
        {error && <span role="alert" className="text-accent">{error}</span>}
      </div>
    </section>
  );
}
