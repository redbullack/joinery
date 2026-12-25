"use client";

import { useRef, useState, type ReactNode } from "react";

type Drag = { from: number; to: number; startY: number; offset: number; tops: number[]; heights: number[] };

/**
 * 손잡이를 끌어 순서를 바꾸는 목록. 끄는 동안은 자리만 옮겨 보여주고, 놓았을 때 한 번만 알린다.
 * 손잡이에 초점을 두고 위아래 화살표를 눌러도 된다.
 */
export function SortableList<Item extends { id: string }>({ items, labelOf, onMove, children }: {
  items: Item[]; labelOf: (item: Item) => string; onMove: (from: number, to: number) => void; children: (item: Item, index: number, handle: ReactNode) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  const start = (from: number, startY: number) => {
    const boxes = [...list.current!.children].map((row) => row.getBoundingClientRect());
    let state: Drag = { from, to: from, startY: startY + window.scrollY, offset: 0, tops: boxes.map((box) => box.top), heights: boxes.map((box) => box.height) };
    setDrag(state);
    const move = (event: PointerEvent) => {
      const offset = event.clientY + window.scrollY - state.startY;
      const [top, bottom] = [state.tops[from] + offset, state.tops[from] + offset + state.heights[from]];
      const middle = (index: number) => state.tops[index] + state.heights[index] / 2;
      // 끌고 있는 줄의 끝이 다른 줄의 가운데를 넘으면 그 자리로 간다.
      let to = from;
      while (to + 1 < items.length && bottom > middle(to + 1)) to++;
      while (to > 0 && to <= from && top < middle(to - 1)) to--;
      state = { ...state, offset, to };
      setDrag(state);
    };
    const finish = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      window.removeEventListener("pointermove", move);
      for (const name of ["pointerup", "pointercancel"] as const) window.removeEventListener(name, finish);
      window.removeEventListener("keydown", finish);
      setDrag(null);
      if (event.type === "pointerup" && state.to !== from) onMove(from, state.to);
    };
    window.addEventListener("pointermove", move);
    for (const name of ["pointerup", "pointercancel"] as const) window.addEventListener(name, finish);
    window.addEventListener("keydown", finish);
  };

  const shiftOf = (index: number) => {
    if (!drag) return 0;
    if (index === drag.from) return drag.offset;
    const gap = drag.tops.length > 1 ? drag.tops[1] - drag.tops[0] - drag.heights[0] : 0;
    const step = drag.heights[drag.from] + gap;
    return index > drag.from && index <= drag.to ? -step : index < drag.from && index >= drag.to ? step : 0;
  };

  return (
    <ul ref={list} className="mt-2 space-y-2">
      {items.map((item, index) => {
        const dragging = drag?.from === index;
        const handle = (
          <button type="button" aria-label={`Move ${labelOf(item)}, ${index + 1} of ${items.length}. Drag, or press the up and down arrow keys`} title="Drag to reorder" disabled={items.length < 2}
            className="-ml-1 grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded text-muted hover:bg-panel hover:text-ink active:cursor-grabbing disabled:invisible"
            onPointerDown={(event) => { if (event.button === 0) { event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); start(index, event.clientY); } }}
            onKeyDown={(event) => {
              const to = index + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0);
              if (to === index) return;
              event.preventDefault();
              if (to >= 0 && to < items.length) onMove(index, to);
            }}>
            <svg viewBox="0 0 10 16" className="h-4" fill="currentColor" aria-hidden>{[2, 8].flatMap((x) => [3, 8, 13].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" />))}</svg>
          </button>
        );
        return (
          <li key={item.id} style={drag ? { transform: `translateY(${shiftOf(index)}px)` } : undefined}
            className={`relative rounded-md border bg-page p-2 ${dragging ? "z-10 border-ink shadow-lg" : `border-line ${drag ? "transition-transform duration-150 motion-reduce:transition-none" : ""}`}`}>
            {children(item, index, handle)}
          </li>
        );
      })}
    </ul>
  );
}
