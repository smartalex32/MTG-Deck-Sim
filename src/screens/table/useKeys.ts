// Keyboard: Space always presses the main button.
import { useEffect, useRef, type RefObject } from "react";
import { refuse } from "./motion.ts";
import type { Step } from "./nextStep.ts";
import { seatsAround } from "./model.ts";
import { clickCard, clickSeat, clickStack } from "./usePointer.ts";
import type { TableApi } from "./useTable.ts";

export const SHORTCUTS: readonly [keys: string, what: string][] = [
  ["Space", "Main button"], ["Enter", "Use the focused card"], ["Esc", "Cancel"], ["A / D", "Watch the previous or next player"], ["O", "All boards at once"], ["F", "Attack with everything"],
  ["C", "Draw a card"], ["U", "Untap everything"], ["T", "Create a token"], ["G", "Your graveyard"], ["L", "Log and chat"], ["H", "What should I do?"], ["Shift + click", "Select several"], ["⌘ / Ctrl + Z", "Undo"], ["?", "Shortcuts"],
];

export function useKeys(table: TableApi, step: Step | null, rootRef: RefObject<HTMLElement | null>) {
  const now = useRef({ table, step });
  now.current = { table, step };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { table, step } = now.current;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, dialog, [popover]") || document.querySelector("dialog[open]")) return;
      const { key } = event;
      if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === "z" && !event.shiftKey) { event.preventDefault(); return void table.undo(); }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (key === " ") {
        event.preventDefault();
        if (event.repeat) return;
        // Past the hand: the raised card makes way for the board.
        if (!table.ui.armed && target.matches("[data-hand-card]")) target.blur();
        if (step?.run) step.run(); else refuse();
        return;
      }
      if (event.repeat) return;
      if (key === "Enter") {
        if (target.closest("button, a")) return;
        const element = target.closest<HTMLElement>("[data-ids], [data-stack], [data-seat]");
        if (!element || !rootRef.current?.contains(element)) return;
        event.preventDefault();
        if (element.dataset.stack) clickStack(table, element.dataset.stack);
        else if (element.dataset.ids) clickCard(table, element.dataset.ids.split(" "), element, event.shiftKey);
        else clickSeat(table, Number(element.dataset.seat));
        return;
      }
      if (key === "Escape") { if (table.cancel()) event.preventDefault(); return; }
      const { me, view, act, set, focus, home } = table;
      const scout = (by: number) => {
        const seats = seatsAround(view, home);
        set({ pinned: seats[(seats.indexOf(focus) + by + seats.length) % seats.length], overview: false });
      };
      const onCard = target.closest("[data-ids]") !== null;
      switch (key.toLowerCase()) {
        case "a": return scout(-1);
        case "d": return scout(1);
        case "arrowleft": case "arrowright": {
          if (!onCard) return scout(key === "ArrowLeft" ? -1 : 1);
          event.preventDefault();
          const cards = [...rootRef.current!.querySelectorAll<HTMLElement>("[data-ids]")].filter((element) => element.closest(".tb-board, .tb-hand") === target.closest(".tb-board, .tb-hand"));
          return cards[(cards.indexOf(target) + (key === "ArrowLeft" ? -1 : 1) + cards.length) % cards.length]?.focus();
        }
        case "o": return set({ overview: !table.ui.overview });
        case "l": return set({ log: !table.ui.log });
        case "h": return me === null ? undefined : set({ hint: !table.ui.hint });
        case "?": return set({ dialog: { kind: "shortcuts" } });
        case "f": return table.role === "attack" ? table.attackAll() : undefined;
        case "c": return me === null ? undefined : void act({ type: "draw", count: 1 });
        case "u": return me === null ? undefined : void act({ type: "untapAll" });
        case "t": return me === null ? undefined : set({ dialog: { kind: "tokens" } });
        case "g": return set({ dialog: { kind: "zone", seat: home, zone: "graveyard" } });
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [rootRef]);
}
