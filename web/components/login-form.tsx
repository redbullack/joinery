"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/format";
import { PROVIDERS, type Provider } from "@/lib/session";

const NAME: Record<Provider, string> = { google: "Google", github: "GitHub" };

/** 로그인 서버가 주소에 붙여 돌려보내는 이유. 없는 것은 일반적인 말로 알린다. */
const REASON: Record<string, string> = {
  access_denied: "Sign-in was cancelled.",
  account_not_linked: "This email is already registered with the other sign-in option. Please use that one.",
  email_not_found: "Your account did not share an email address, so sign-in could not finish.",
};

export function LoginForm({ available }: { available: Provider[] }) {
  const reason = useSearchParams().get("error");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(reason && (REASON[reason] ?? "Sign-in did not finish. Please try again."));

  const signIn = async (provider: Provider) => {
    setBusy(true); setError(null);
    try {
      const { url } = await postJson<{ url: string }>("/api/auth/sign-in/social", { provider, callbackURL: "/", errorCallbackURL: "/login" });
      window.location.assign(url);
    } catch (failure) { setError((failure as Error).message); setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold tracking-tight">Sign in</h1>
      <p className="text-muted">Sign in to save and share your nodes and results. You can run queries without an account.</p>
      {PROVIDERS.filter((provider) => available.includes(provider)).map((provider) => (
        <button key={provider} type="button" className="button h-11 w-full" disabled={busy} onClick={() => void signIn(provider)}>Continue with {NAME[provider]}</button>
      ))}
      {available.length === 0 && <p>Sign-in is not set up here yet.</p>}
      {error && <p role="alert" className="text-sm text-accent">{error}</p>}
      <p className="text-sm text-muted">Joinery keeps only your name and email. Your name appears on the queries you share. You can delete your account in the Library. <Link href="/privacy" className="underline underline-offset-4 hover:text-ink">Privacy</Link></p>
    </div>
  );
}
