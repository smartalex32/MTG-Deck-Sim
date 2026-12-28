import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { cardStore } from "../../cards/store.ts";
import { library } from "../../deck/library.ts";
import { mergeDecks } from "../../deck/merge.ts";
import type { Deck } from "../../deck/types.ts";
import { dismissToast, toast } from "../../ui/index.tsx";

/** Undo steps live as long as the tab, so a trip to Test and back keeps them. */
interface Step { readonly before: Deck; readonly after: Deck }
interface Steps { undo: Step[]; redo: Step[] }
const history = new Map<string, Steps>();
const LIMIT = 200;
const stepsOf = (id: string) => {
  if (!history.has(id)) history.set(id, { undo: [], redo: [] });
  return history.get(id)!;
};

export type Edit = (change: (deck: Deck) => Deck, message?: string) => void;

export function useDeckEditor(id: string) {
  useSyncExternalStore(library.subscribe, library.version);
  const steps = stepsOf(id);
  useEffect(() => () => dismissToast("edit"), [id]);

  const edit = useCallback<Edit>((change, message) => {
    const before = library.get(id);
    const after = before && change(before);
    if (!after || after === before) return;
    steps.undo = [...steps.undo.slice(1 - LIMIT), { before, after }];
    steps.redo = [];
    void cardStore.ensureDeck(library.save(after));
    // Undo in a toast must only ever take back the edit it names.
    if (message) toast(message, { key: "edit", action: { label: "Undo", run: () => step("undo", "redo") } });
    else dismissToast("edit");
  }, [id]);

  const step = useCallback((from: keyof Steps, to: keyof Steps) => {
    const current = library.get(id);
    const target = steps[from].at(-1);
    const [start, end] = from === "undo" ? [target?.after, target?.before] : [target?.before, target?.after];
    dismissToast("edit");
    if (!current || !target || !end) return;
    steps[from] = steps[from].slice(0, -1);
    steps[to] = [...steps[to], target];
    // Only this step is taken back. Changes from another tab since then stay.
    void cardStore.ensureDeck(library.save(mergeDecks(start, current, end)));
  }, [id]);

  const restore = useCallback(async (revisionId: string) => {
    const before = library.get(id);
    const after = await library.restoreRevision(id, revisionId);
    if (!before || !after) return;
    steps.undo = [...steps.undo, { before, after }];
    steps.redo = [];
    void cardStore.ensureDeck(after);
    toast("Version restored", { key: "edit", action: { label: "Undo", run: () => step("undo", "redo") } });
  }, [id]);

  return useMemo(() => ({
    deck: library.get(id),
    edit,
    restore,
    undo: () => step("undo", "redo"),
    redo: () => step("redo", "undo"),
    canUndo: steps.undo.length > 0,
    canRedo: steps.redo.length > 0,
  }), [id, library.version()]);
}
