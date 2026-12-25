"use client";

import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { useSession } from "@/lib/session";

/** 무엇을 저장하고 어디로 보내는지 알린다. 저장하는 것이나 쓰는 서비스를 바꾸면 여기도 함께 고친다. */
export default function PrivacyPage() {
  const session = useSession();
  return (
    <>
      <title>Privacy · Joinery</title>
      <SiteHeader viewer={session?.viewer ?? null} />
      <main className="mx-auto w-full max-w-2xl space-y-10 px-4 py-10">
        <div className="space-y-3">
          <h1 className="text-3xl font-bold tracking-tight">Privacy</h1>
          <p className="text-muted">Joinery is a personal portfolio project. It has no ads and no visitor tracking. The data you query is made up.</p>
        </div>
        <Section title="What is stored">
          <li><b>Your account:</b> your name, your email, and the ID that Google or GitHub gives you. The email is used only to tell when the same person signs in both ways.</li>
          <li><b>Queries you save:</b> their nodes, results, and who can see them. Your name appears on queries you share by link or publicly.</li>
          <li><b>Sign-in history:</b> the time, the service, and whether it worked. It is deleted after 90 days.</li>
          <li><b>Daily AI use:</b> a count under a scrambled form of your account or IP address, deleted after about two days.</li>
          <li><b>In your browser:</b> a sign-in cookie that lasts 7 days, your light or dark choice, and the nodes you are working on.</li>
        </Section>
        <Section title="Where it goes">
          <li><b>AI service:</b> what you type in “Describe it”, and the query you analyze, go to Google Gemini. Its free tier may use them to improve Google products, and people may review them. Please leave out personal or confidential details.</li>
          <li><b>Cloudflare</b> runs this site, stores the account data, and checks that visitors are human. Its request logs can include your IP address and are kept for up to 7 days.</li>
          <li><b>Neon</b> runs the PostgreSQL sample database in Singapore. It receives the queries you run there, not your account.</li>
        </Section>
        <Section title="How to delete it">
          <li>Delete a saved query from its page, or your whole account at the bottom of the Library. Both take effect right away.</li>
          <li>Database backups keep deleted data for up to 7 more days.</li>
          <li>For anything else, contact <a className="text-accent underline underline-offset-4" href="https://github.com/redbullack">the owner on GitHub</a>.</li>
        </Section>
      </main>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold">{title}</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5">{children}</ul>
    </section>
  );
}
