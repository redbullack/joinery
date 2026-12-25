/** Cloudflare Turnstile. 사람인지 확인하고 한 번만 쓸 수 있는 토큰을 받는다. 토큰이 진짜인지는 서버가 확인한다(server/turnstile.ts). */

type Turnstile = {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widget: string): void;
};

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const FAILED = "We could not confirm that you are human. Please try again.";
let loading: Promise<Turnstile> | undefined;

function load() {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = Object.assign(document.createElement("script"), { src: SCRIPT, async: true });
    script.onload = () => resolve((window as unknown as { turnstile: Turnstile }).turnstile);
    script.onerror = () => { loading = undefined; script.remove(); reject(new Error(FAILED)); };
    document.head.append(script);
  });
  return loading;
}

export async function proveHuman(container: HTMLElement, sitekey: string): Promise<string> {
  const turnstile = await load();
  let widget = "";
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error(FAILED));
      widget = turnstile.render(container, { sitekey, appearance: "interaction-only", callback: resolve, "error-callback": fail, "timeout-callback": fail });
    });
  } finally {
    if (widget) turnstile.remove(widget);
  }
}
