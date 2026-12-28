import { FolderOpen, Sparkles, Trash2, X } from "lucide-react";
import { moveBoard, setFoil } from "../../deck/model.ts";
import type { DeckEntry } from "../../deck/types.ts";
import { plural } from "../../format.ts";
import { Button, IconButton, MenuButton } from "../../ui/index.tsx";
import { useBuilder } from "./context.ts";
import { BOARD_NAMES, remove } from "./entry-actions.tsx";

export function BulkBar({ entries, onClear }: { entries: readonly DeckEntry[]; onClear: () => void }) {
  const { actions } = useBuilder();
  const ids = entries.map((entry) => entry.id);
  const cards = entries.reduce((sum, entry) => sum + entry.qty, 0);
  const allFoil = entries.every((entry) => entry.foil);
  return (
    <div className="db-bulk" role="toolbar" aria-label="Selected cards">
      <span className="num">{cards} selected</span>
      <MenuButton items={(["main", "side", "maybe"] as const).map((board) => ({ label: BOARD_NAMES[board], onSelect: () => actions.edit((deck) => moveBoard(deck, ids, board), `Moved ${plural(cards, "card")} to the ${BOARD_NAMES[board].toLowerCase()}`) }))}>Move to</MenuButton>
      <Button aria-label="Categories" onClick={() => actions.categorize(ids)}><FolderOpen /><span>Categories</span></Button>
      <Button aria-label={allFoil ? "Not foil" : "Foil"} onClick={() => actions.edit((deck) => setFoil(deck, ids, !allFoil))}><Sparkles /><span>{allFoil ? "Not foil" : "Foil"}</span></Button>
      <Button variant="danger" aria-label="Remove" onClick={() => { remove(actions, entries); onClear(); }}><Trash2 /><span>Remove</span></Button>
      <IconButton label="Clear selection" onClick={onClear}><X /></IconButton>
    </div>
  );
}
