import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { CardData } from "../../cards/types.ts";
import { moveBoard, setQty } from "../../deck/model.ts";
import type { Deck } from "../../deck/types.ts";
import type { MenuAnchor } from "../../ui/index.tsx";
import type { Actions } from "./context.ts";
import { mayLead, remove, toggleCommander } from "./entry-actions.tsx";
import type { Edit } from "./useDeckEditor.ts";

const NONE: ReadonlySet<string> = new Set();

/** Selection, keyboard and menus shared by every card on the page. */
export function useCardActions(root: RefObject<HTMLElement | null>, options: {
  deck: Deck; edit: Edit; openSheet: (sheet: { entry?: string; card?: CardData }) => void; openMenu: (id: string, anchor: MenuAnchor) => void; categorize: (ids: readonly string[]) => void;
}) {
  const [selection, setSelection] = useState<ReadonlySet<string>>(NONE);
  const last = useRef<string | null>(null);
  const latest = useRef({ ...options, selection });
  latest.current = { ...options, selection };

  // Cards that left the deck leave the selection too.
  const selected = useMemo(() => {
    if (!selection.size) return NONE;
    const ids = new Set(options.deck.entries.map((entry) => entry.id));
    return [...selection].every((id) => ids.has(id)) ? selection : new Set([...selection].filter((id) => ids.has(id)));
  }, [selection, options.deck.entries]);
  useEffect(() => { if (selected !== selection) setSelection(selected); }, [selected, selection]);
  const clear = useCallback(() => setSelection(NONE), []);

  const actions = useMemo<Actions>(() => {
    const tiles = () => [...root.current!.querySelectorAll<HTMLElement>("[data-entry]")];
    const find = (id: string) => latest.current.deck.entries.find((entry) => entry.id === id);
    const actions: Actions = {
      edit: (change, message) => latest.current.edit(change, message),
      openEntry: (entry) => latest.current.openSheet({ entry }),
      openCard: (card) => {
        const entry = latest.current.deck.entries.find((item) => item.oracleId === card.oracleId && item.board !== "maybe");
        latest.current.openSheet(entry ? { entry: entry.id } : { card });
      },
      menu: (id, anchor) => latest.current.openMenu(id, anchor),
      categorize: (ids) => latest.current.categorize(ids),
      selectMany: (ids) => setSelection((old) => new Set([...old, ...ids])),
      select: (id, range) => {
        const order = tiles().map((tile) => tile.dataset.entry!);
        const from = range && last.current ? order.indexOf(last.current) : -1;
        const to = order.indexOf(id);
        last.current = id;
        if (from >= 0 && to >= 0) return actions.selectMany(order.slice(Math.min(from, to), Math.max(from, to) + 1));
        setSelection((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
      },
      press: (id, event) => {
        if (event.shiftKey || event.metaKey || event.ctrlKey || latest.current.selection.size) actions.select(id, event.shiftKey);
        else actions.openEntry(id);
      },
      key: (id, event) => {
        const entry = find(id);
        if (!entry || event.metaKey || event.ctrlKey || event.altKey) return;
        const all = tiles();
        const at = all.indexOf(event.currentTarget);
        const leave = () => { const next = all[at + 1] ?? all[at - 1]; setTimeout(() => next?.isConnected && next.focus()); };
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
        if (step) all[at + step]?.focus();
        else if (event.key === "+" || event.key === "=") actions.edit((deck) => setQty(deck, id, entry.qty + 1));
        else if (event.key === "-" && entry.qty > 1) actions.edit((deck) => setQty(deck, id, entry.qty - 1));
        else if (event.key === "-" || event.key === "Delete" || event.key === "Backspace") { leave(); remove(actions, [entry]); }
        else if (event.key.toLowerCase() === "c" && mayLead(latest.current.deck, entry)) toggleCommander(actions, entry);
        else if (event.key.toLowerCase() === "m") { leave(); actions.edit((deck) => moveBoard(deck, id, entry.board === "maybe" ? "main" : "maybe"), entry.board === "maybe" ? `Moved ${entry.name} to the main deck` : `Moved ${entry.name} to the maybeboard`); }
        else return;
        event.preventDefault();
      },
    };
    return actions;
  }, [root]);

  return { actions, selected, clear };
}
