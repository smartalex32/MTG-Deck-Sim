import { Copy, Crown, FolderOpen, Image, Info, Minus, Plus, Sparkles, SquareCheck, Trash2 } from "lucide-react";
import { cardStore } from "../../cards/store.ts";
import { FORMATS } from "../../deck/formats.ts";
import { canBeCommander, moveBoard, setCommander, setFoil, setQty, unsetCommander } from "../../deck/model.ts";
import type { Board, Deck, DeckEntry } from "../../deck/types.ts";
import type { MenuEntry } from "../../ui/index.tsx";
import type { Actions } from "./context.ts";
import { removeEntries } from "./edits.ts";

export const BOARD_NAMES: Readonly<Record<Board, string>> = { commander: "Commander", main: "Main deck", side: "Sideboard", maybe: "Maybeboard" };

export function remove(actions: Actions, entries: readonly DeckEntry[]) {
  actions.edit((deck) => removeEntries(deck, entries.map((entry) => entry.id)), entries.length === 1 ? `Removed ${entries[0].name}` : `Removed ${entries.length} cards`);
}

export function toggleCommander(actions: Actions, entry: DeckEntry) {
  actions.edit((deck) => (entry.board === "commander" ? unsetCommander(deck, entry.id) : setCommander(deck, entry.id, cardStore.lookup)));
}

export function mayLead(deck: Deck, entry: DeckEntry): boolean {
  const card = cardStore.lookup(entry);
  return entry.board === "commander" || (FORMATS[deck.format].commander && card !== undefined && canBeCommander(card, deck.format));
}

export function entryMenu(deck: Deck, entry: DeckEntry, actions: Actions): MenuEntry[] {
  const move = (board: Board) => entry.board !== board && { label: BOARD_NAMES[board], onSelect: () => actions.edit((current) => moveBoard(current, entry.id, board)) };
  return [
    { label: "Details and printings", icon: <Info />, onSelect: () => actions.openEntry(entry.id) },
    { label: "Add one", icon: <Plus />, end: "+", onSelect: () => actions.edit((current) => setQty(current, entry.id, entry.qty + 1)) },
    entry.qty > 1 && { label: "Remove one", icon: <Minus />, end: "−", onSelect: () => actions.edit((current) => setQty(current, entry.id, entry.qty - 1)) },
    { label: "Categories", icon: <FolderOpen />, onSelect: () => actions.categorise([entry.id]) },
    mayLead(deck, entry) && { label: entry.board === "commander" ? "Remove as commander" : "Set as commander", icon: <Crown />, end: "C", onSelect: () => toggleCommander(actions, entry) },
    { label: entry.foil ? "Not foil" : "Foil", icon: <Sparkles />, onSelect: () => actions.edit((current) => setFoil(current, entry.id, !entry.foil)) },
    { label: "Use as deck cover", icon: <Image />, onSelect: () => actions.edit((current) => ({ ...current, coverEntryId: entry.id })) },
    { label: "Copy name", icon: <Copy />, onSelect: () => void navigator.clipboard?.writeText(entry.name) },
    { label: "Select", icon: <SquareCheck />, onSelect: () => actions.select(entry.id, false) },
    { heading: "Move to" }, entry.board !== "commander" && move("main"), move("side"), move("maybe"),
    "separator",
    { label: "Remove", icon: <Trash2 />, end: "Del", danger: true, onSelect: () => remove(actions, [entry]) },
  ];
}
