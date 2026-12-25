import { useEffect, useState } from "react";
import type { QueryResult, SavedQuery } from "./saved";
import { querySpecSchema, type QuerySpec } from "./spec";
import { VISIBILITIES, type Visibility } from "./visibility";

/**
 * 만들던 쿼리를 화면을 오가도 잃지 않게 둔다.
 * - 화면을 옮길 때: 결과와 되돌리기 기록까지 메모리(kept)에 남긴다.
 * - 새로 고치거나 로그인하러 다녀올 때: 노드 구성만 이 브라우저 탭의 sessionStorage에 남긴다.
 */

export type Existing = { id: string; title: string; visibility: Visibility };
export type Result = QueryResult & { key: string };
export type Snapshot = { spec: QuerySpec; existing: Existing | null; result: Result | null };

const kept = new Map<string, unknown>();
const STORAGE_KEY = "joinery-editor";
const MAX_HISTORY = 50;

/** 화면을 떠났다 돌아와도 값이 남는 useState. */
export function useKept<Value>(key: string, initial: () => Value) {
  const [value, setValue] = useState<Value>(() => (kept.has(key) ? (kept.get(key) as Value) : initial()));
  useEffect(() => { kept.set(key, value); }, [key, value]);
  return [value, setValue] as const;
}

export const pushHistory = (history: Snapshot[], snapshot: Snapshot) => [...history, snapshot].slice(-MAX_HISTORY);

export function storeWork(spec: QuerySpec, existing: Existing | null) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ spec, existing })); } catch { /* 저장할 수 없으면 메모리에만 남긴다. */ }
}

export function readWork(): { spec: QuerySpec; existing: Existing | null } | null {
  try {
    const { spec, existing } = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    const valid = existing && typeof existing.id === "string" && typeof existing.title === "string" && VISIBILITIES.includes(existing.visibility);
    return { spec: querySpecSchema.parse(spec), existing: valid ? existing : null };
  } catch { return null; } // 없거나 읽을 수 없으면 처음부터 시작한다.
}

/** 저장한 쿼리를 편집 화면에 올린다. 만들던 것은 Undo로 되돌아갈 수 있게 기록에 넣는다. */
export function openSaved(saved: SavedQuery) {
  const stored = kept.has("spec") ? { spec: kept.get("spec") as QuerySpec, existing: kept.get("existing") as Existing | null } : readWork();
  if (stored) kept.set("history", pushHistory((kept.get("history") as Snapshot[] | undefined) ?? [], { ...stored, result: (kept.get("result") as Result | null | undefined) ?? null }));
  const existing = saved.mine ? { id: saved.id, title: saved.title, visibility: saved.visibility } : null;
  kept.set("spec", saved.spec);
  kept.set("existing", existing);
  kept.set("result", null);
  kept.set("tab", 0); // 결과는 표부터 보여준다.
  storeWork(saved.spec, existing);
}

/** Library에서 공개 범위를 바꾸거나 지운 것을 편집 화면에도 알린다. 그러지 않으면 다음에 덮어쓸 때 예전 공개 범위로 돌아간다. */
export function syncExisting(id: string, visibility: Visibility | null) {
  const update = <Item extends { existing: Existing | null }>(item: Item): Item =>
    item.existing?.id === id ? { ...item, existing: visibility && { ...item.existing, visibility } } : item;
  const stored = readWork();
  if (stored) { const next = update(stored); storeWork(next.spec, next.existing); }
  if (kept.has("existing")) kept.set("existing", update({ existing: kept.get("existing") as Existing | null }).existing);
  if (kept.has("history")) kept.set("history", (kept.get("history") as Snapshot[]).map(update));
}

/** 로그아웃하면 같은 PC를 쓰는 다른 사람에게 보이지 않게 지운다. */
export function forgetWork() {
  kept.clear();
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* 저장소를 쓸 수 없으면 남은 것도 없다. */ }
}
