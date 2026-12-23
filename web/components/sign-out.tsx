"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export function SignOut() {
  const router = useRouter();
  return (
    <button type="button" className="cursor-pointer py-2 hover:underline" onClick={async () => { await authClient.signOut(); router.refresh(); }}>
      로그아웃
    </button>
  );
}
