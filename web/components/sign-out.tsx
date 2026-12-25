"use client";

import { postJson } from "@/lib/format";
import { forgetWork } from "@/lib/workspace";

export function SignOut() {
  const signOut = async () => { await postJson("/api/auth/sign-out", {}).catch(() => {}); forgetWork(); window.location.reload(); };
  return <button type="button" className="cursor-pointer py-2 hover:underline" onClick={signOut}>Sign out</button>;
}
