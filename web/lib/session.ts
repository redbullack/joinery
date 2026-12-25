import { useEffect, useState } from "react";
import type { AiLimit } from "./ai-limit";
import type { Viewer } from "./saved";

export const PROVIDERS = ["google", "github"] as const;
export type Provider = (typeof PROVIDERS)[number];
/** turnstileKey는 봇 확인에 쓰는 공개 키다. 준비되지 않았으면 null이다. */
export type Session = { viewer: Viewer | null; aiReady: boolean; aiLimit: AiLimit | null; providers: Provider[]; turnstileKey: string | null };

/** 화면은 미리 만든 파일이라 서버에서 데이터를 채울 수 없다. 화면이 열린 뒤 읽는다. 읽기 전에는 undefined, 실패하면 fallback이다. */
export function useJson<Value>(url: string | null, fallback: Value): Value | undefined {
  const [loaded, setLoaded] = useState<{ url: string; value: Value }>();
  useEffect(() => {
    if (url === null) return;
    let current = true;
    const finish = (value: Value) => { if (current) setLoaded({ url, value }); };
    fetch(url).then((response) => (response.ok ? response.json() as Promise<Value> : fallback)).then(finish, () => finish(fallback));
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fallback은 부르는 곳마다 고정된 값이다.
  }, [url]);
  if (url === null) return fallback;
  return loaded?.url === url ? loaded.value : undefined;
}

const SIGNED_OUT: Session = { viewer: null, aiReady: false, aiLimit: null, providers: [], turnstileKey: null };
export const useSession = () => useJson<Session>("/api/session", SIGNED_OUT);
