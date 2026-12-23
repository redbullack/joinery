"use client";

import { useId, useState, type ReactNode } from "react";

export function Tabs({ tabs, initial = 0, aside }: { tabs: { name: string; content: ReactNode }[]; initial?: number; aside?: ReactNode }) {
  const id = useId();
  const [active, setActive] = useState(initial);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 border-b border-line">
        <div role="tablist" className="flex gap-1">
          {tabs.map((tab, index) => (
            <button key={tab.name} type="button" role="tab" id={`${id}-tab-${index}`} aria-controls={`${id}-panel`} aria-selected={index === active} tabIndex={index === active ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={(event) => {
                const move = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                if (!move) return;
                const next = (index + move + tabs.length) % tabs.length;
                setActive(next);
                document.getElementById(`${id}-tab-${next}`)?.focus();
              }}
              className="-mb-px cursor-pointer border-b-2 border-transparent px-3 py-3 text-sm text-muted hover:text-ink aria-selected:border-ink aria-selected:font-semibold aria-selected:text-ink">
              {tab.name}
            </button>
          ))}
        </div>
        <div className="ml-auto py-1 text-sm text-muted">{aside}</div>
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`} className="py-4">{tabs[active].content}</div>
    </div>
  );
}
