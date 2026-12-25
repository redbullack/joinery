import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { appDb } from "./app-db";

const createAuth = () =>
  betterAuth({
    database: appDb(),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    plugins: [nextCookies()],
  });

let instance: ReturnType<typeof createAuth> | undefined;
/** 빌드할 때는 DB와 비밀 값이 없으므로 처음 쓸 때 만든다. */
export const auth = () => (instance ??= createAuth());

export type Viewer = { id: string; name: string };

export async function getViewer(request?: Request): Promise<Viewer | null> {
  const session = await auth().api.getSession({ headers: request?.headers ?? (await headers()) });
  return session ? { id: session.user.id, name: session.user.name } : null;
}
