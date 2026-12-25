import { env } from "cloudflare:workers";
import { HttpError } from "./http-error";

/** 브라우저가 받은 토큰이 진짜인지 Cloudflare에 묻는다. 여기서 확인하지 않으면 봇이 화면을 거치지 않고 바로 요청할 수 있다. */
export async function requireHuman(request: Request, token: string) {
  if (!env.TURNSTILE_SECRET_KEY) throw new HttpError(503, "Index trials on PostgreSQL are not set up here yet.");
  const form = new FormData();
  form.set("secret", env.TURNSTILE_SECRET_KEY);
  form.set("response", token);
  const address = request.headers.get("cf-connecting-ip");
  if (address) form.set("remoteip", address);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form }).catch(() => null);
  const result = await response?.json().catch(() => null) as { success?: boolean } | null;
  if (!result) throw new HttpError(503, "The human check is not responding. Please try again shortly.");
  if (!result.success) throw new HttpError(403, "We could not confirm that you are human. Please try again.");
}
