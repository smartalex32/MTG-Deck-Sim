// Values that change on every hover. Kept out of React state so the table does not re-render for them.
import { useSyncExternalStore } from "react";
import type { CardId } from "../../game/types.ts";

function signal<T>(value: T) {
  const listeners = new Set<() => void>();
  const get = () => value;
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => void listeners.delete(listener); };
  return {
    get,
    set(next: T) { if (next !== value) { value = next; listeners.forEach((listener) => listener()); } },
    use: () => useSyncExternalStore(subscribe, get),
  };
}

/** Card under the mouse, shown large beside it. */
export const hovered = signal<{ readonly id: CardId; readonly rect: DOMRect } | null>(null);
/** Permanents that would be tapped for the card you are looking at, as "id id". */
export const paying = signal("");
