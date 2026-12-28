import { Check, Ellipsis, TriangleAlert } from "lucide-react";
import { memo } from "react";
import type { CardData } from "../../cards/types.ts";
import type { DeckEntry } from "../../deck/types.ts";
import { CardImage } from "../../ui/index.tsx";
import { faceOf, type Actions } from "./context.ts";

interface Props { entry: DeckEntry; card: CardData | undefined; selected: boolean; dim: boolean; issue: boolean; actions: Actions }

export const describeEntry = (entry: DeckEntry) => `${entry.qty} ${entry.name}${entry.foil ? ", foil" : ""}`;

/** One entry as a card image. The stack and grid views place it. */
export const CardTile = memo(function CardTile({ entry, card, selected, dim, issue, actions }: Props) {
  return (
    <li className="db-card" data-dim={dim || undefined} data-selected={selected || undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        if ((event.nativeEvent as PointerEvent).pointerType !== "touch") actions.menu(entry.id, { x: event.clientX, y: event.clientY });
      }}>
      <button type="button" className="db-hit" data-entry={entry.id} data-drag={entry.id} aria-label={`${describeEntry(entry)}${issue ? ", needs attention" : ""}`} aria-pressed={selected || undefined}
        onClick={(event) => actions.press(entry.id, event)} onKeyDown={(event) => actions.key(entry.id, event)} />
      <div className="db-face">
        <CardImage face={faceOf(entry, card)} foil={entry.foil} />
        {(entry.qty > 1 || issue) && <span className="db-qty num" data-issue={issue || undefined}>{issue && <TriangleAlert />}{entry.qty > 1 && entry.qty}</span>}
        {selected && <span className="db-check"><Check /></span>}
      </div>
      <button type="button" className="db-more" tabIndex={-1} aria-label={`Actions for ${entry.name}`} title="Actions"
        onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); actions.menu(entry.id, { x: rect.left, y: rect.bottom, rect }); }}><Ellipsis /></button>
    </li>
  );
});
