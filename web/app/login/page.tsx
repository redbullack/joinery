import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { SiteHeader } from "@/components/site-header";
import { getViewer } from "@/lib/auth";

export const metadata: Metadata = { title: "로그인" };

export default async function LoginPage() {
  if (await getViewer()) redirect("/");
  return (
    <>
      <SiteHeader viewer={null} />
      <main className="mx-auto w-full max-w-sm px-4 py-16"><LoginForm /></main>
    </>
  );
}
