import { Info, Plus } from "lucide-react";
import { memo, type ReactNode } from "react";
import type { CardData } from "../../cards/types.ts";
import { CardImage, useCardPreview } from "../../ui/index.tsx";
import type { Actions } from "./context.ts";
import { Stepper } from "./views.tsx";
import { removeCopy } from "./edits.ts";

/** A card that can be added: click adds one, the count under it takes it back. */
export const ResultCard = memo(function ResultCard({ card, count, caption, onAdd, actions }: {
  card: CardData; count: number; caption?: ReactNode; onAdd: (card: CardData) => void; actions: Actions;
}) {
  const preview = useCardPreview("left");
  return (
    <li className="db-result" data-in={count > 0 || undefined}>
      <button type="button" className="db-result-add" data-drag={`card:${card.id}`} aria-label={`Add ${card.name}`} {...preview.bind(card.faces[0])} onClick={() => onAdd(card)}>
        <CardImage face={card.faces[0]} />
        <span className="db-plus"><Plus /></span>
      </button>
      <button type="button" className="db-info" aria-label={`Details for ${card.name}`} title="Details" onClick={() => actions.openCard(card)}><Info /></button>
      <div className="db-result-foot">
        {count > 0 ? <Stepper qty={count} name={card.name} onChange={(by) => (by > 0 ? onAdd(card) : actions.edit((deck) => removeCopy(deck, card.oracleId)))} /> : <span className="small muted truncate">{caption}</span>}
      </div>
      {preview.node}
    </li>
  );
});
