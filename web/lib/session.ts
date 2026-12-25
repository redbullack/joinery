import { useEffect, useState } from "react";
import type { AiLimit } from "./ai-limit";
import type { Viewer } from "./saved";

export const PROVIDERS = ["google", "github"] as const;
export type Provider = (typeof PROVIDERS)[number];
/** turnstileKey는 봇 확인에 쓰는 공개 키다. 준비되지 않았으면 null이다. */
export type Session = { viewer: Viewer | null; aiReady: boolean; aiLimit: AiLimit | null; providers: Provider[]; turnstileKey: string | null };

const answers = new Map<string, unknown>();
const TIMEOUT_MS = 10_000;

/** 답이 늦거나 서버가 잠시 실패하면 한 번 더 읽는다. 끝내 읽지 못하면 fallback이다. */
async function readJson<Value>(url: string, fallback: Value): Promise<Value> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.ok) return await response.json() as Value;
      if (response.status < 500) return fallback;
    } catch { /* 다시 해 본다. */ }
  }
  return fallback;
}

/**
 * 화면은 미리 만든 파일이라 서버에서 데이터를 채울 수 없다. 화면이 열린 뒤 읽는다. 읽기 전에는 undefined, 실패하면 fallback이다.
 * remember를 켜면 지난번에 읽은 값을 먼저 보여주고 새로 읽은 값으로 바꾼다. 화면을 오갈 때 비어 보이지 않는다.
 */
export function useJson<Value>(url: string | null, fallback: Value, remember = false): Value | undefined {
  const [loaded, setLoaded] = useState(() => (remember && url !== null && answers.has(url) ? { url, value: answers.get(url) as Value } : undefined));
  useEffect(() => {
    if (url === null) return;
    let current = true;
    void readJson(url, fallback).then((value) => {
      if (value === fallback && answers.has(url)) return; // 이미 보여준 것이 있으면 그대로 둔다.
      if (remember && value !== fallback) answers.set(url, value);
      if (current) setLoaded({ url, value });
    });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fallback과 remember는 부르는 곳마다 고정된 값이다.
  }, [url]);
  if (url === null) return fallback;
  return loaded?.url === url ? loaded.value : undefined;
}

export const SIGNED_OUT: Session = { viewer: null, aiReady: false, aiLimit: null, providers: [], turnstileKey: null };
export const useSession = () => useJson<Session>("/api/session", SIGNED_OUT, true);
