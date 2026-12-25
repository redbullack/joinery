"use client";

import { Suspense, useEffect } from "react";
import { LoginForm } from "@/components/login-form";
import { SiteHeader } from "@/components/site-header";
import { useSession } from "@/lib/session";

export default function LoginPage() {
  const session = useSession();
  const signedIn = Boolean(session?.viewer);
  useEffect(() => { if (signedIn) window.location.replace("/"); }, [signedIn]);
  return (
    <>
      <title>Sign in · Joinery</title>
      <SiteHeader viewer={null} />
      <main className="mx-auto w-full max-w-sm px-4 py-16">
        <Suspense>{session && !signedIn && <LoginForm available={session.providers} />}</Suspense>
      </main>
    </>
  );
}
