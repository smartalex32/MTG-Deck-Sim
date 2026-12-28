import { useCallback, useState } from "react";
import type { GroupBy, SortBy } from "./grouping.ts";

export type ViewMode = "stacks" | "grid" | "list" | "text";
export type Panel = "search" | "suggestions" | "insights";
export interface ViewPrefs {
  readonly view: ViewMode;
  readonly group: GroupBy;
  readonly sort: SortBy;
  readonly down: boolean;
  /** Smallest card width in pixels. */
  readonly size: number;
  readonly maybeOpen: boolean;
  /** Groups folded away in this deck. */
  readonly collapsed: readonly string[];
  /** Undefined until chosen for this deck. */
  readonly panel?: Panel | null;
}
const DEFAULTS: ViewPrefs = { view: "stacks", group: "category", sort: "mana", down: false, size: 190, maybeOpen: true, collapsed: [] };
const KEY = "decklab.view.v1";
const read = (key: string): Partial<ViewPrefs> => { try { return JSON.parse(localStorage.getItem(key) ?? "{}"); } catch { return {}; } };

/** Remembered per deck. A new deck starts with the last choice made anywhere. */
export function useViewPrefs(deckId: string): [ViewPrefs, (patch: Partial<ViewPrefs>) => void] {
  const [prefs, setPrefs] = useState<ViewPrefs>(() => ({ ...DEFAULTS, ...read(KEY), panel: undefined, collapsed: [], ...read(`${KEY}/${deckId}`) }));
  const update = useCallback((patch: Partial<ViewPrefs>) => setPrefs((old) => {
    const next = { ...old, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(next)); localStorage.setItem(`${KEY}/${deckId}`, JSON.stringify(next)); } catch { /* only this visit */ }
    return next;
  }), [deckId]);
  return [prefs, update];
}
