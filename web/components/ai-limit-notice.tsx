import Link from "next/link";
import { describeLimit, type AiLimit } from "@/lib/ai-limit";

/** AI를 더 쓸 수 없는 이유와 풀리는 시각을 알린다. 시각은 보는 사람의 시간대로 적는다. */
export function AiLimitNotice({ limit, children }: { limit: AiLimit; children: string }) {
  return (
    <div role="status" className="mt-3 rounded-md border border-accent px-3 py-2.5 text-sm">
      <p className="font-medium text-accent">{describeLimit(limit)}</p>
      <p className="mt-1">
        {children}
        {limit.resetsAt && ` AI is available again at ${new Date(limit.resetsAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`}
        {limit.canSignIn && <> <Link href="/login" className="underline">Sign in</Link> to use AI now.</>}
      </p>
    </div>
  );
}
