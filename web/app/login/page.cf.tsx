"use client";

import { useEffect } from "react";
import { LoginForm } from "@/components/login-form";
import { SiteHeader } from "@/components/site-header";
import { useSession } from "@/lib/session";

export default function LoginPage() {
  const signedIn = Boolean(useSession()?.viewer);
  useEffect(() => { if (signedIn) window.location.replace("/"); }, [signedIn]);
  return (
    <>
      <title>로그인 · Joinery</title>
      <SiteHeader viewer={null} />
      <main className="mx-auto w-full max-w-sm px-4 py-16"><LoginForm /></main>
    </>
  );
}
