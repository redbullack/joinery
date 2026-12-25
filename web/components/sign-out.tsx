"use client";

import { authClient } from "@/lib/auth-client";

export function SignOut() {
  return (
    <button type="button" className="cursor-pointer py-2 hover:underline" onClick={async () => { await authClient.signOut(); window.location.reload(); }}>
      로그아웃
    </button>
  );
}
