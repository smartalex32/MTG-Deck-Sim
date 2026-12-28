import { X } from "lucide-react";
import { Button, CardImage, IconButton, MenuButton } from "../../ui/index.tsx";
import { readableFace } from "./faces.ts";
import { groupMenu } from "./menus.tsx";
import { useTableApi, type TableApi } from "./useTable.ts";
import type { CardId } from "../../game/types.ts";

/** What to do with the permanents you selected. */
export function Selection({ table }: { table: TableApi }) {
  const { ui, act, set, view } = table;
  const cards = [...ui.selected];
  const tapped = cards.every((id) => view.cards[id]?.tapped);
  return (
    <div className="tb-selection" role="toolbar" aria-label="Selected cards">
      <span className="num">{cards.length} selected</span>
      <Button onClick={() => void act({ type: "tap", cards, tapped: !tapped })}>{tapped ? "Untap" : "Tap"}</Button>
      <Button onClick={() => void act({ type: "move", cards, to: "graveyard" })}>Graveyard</Button>
      <MenuButton items={groupMenu(table).slice(2)}>More</MenuButton>
      <IconButton label="Clear selection" onClick={() => set({ selected: new Set() })}><X /></IconButton>
    </div>
  );
}

/** On touch the chosen hand card is shown large, since there is no hover. */
export function Armed({ id }: { id: CardId }) {
  const { view } = useTableApi();
  const card = view.cards[id];
  return card ? <div className="tb-armed"><CardImage face={readableFace(view, card)} eager /></div> : null;
}
