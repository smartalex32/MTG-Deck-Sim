import { Minus, Plus } from "lucide-react";
import { memo, type ReactNode } from "react";
import type { CardData } from "../../cards/types.ts";
import { CardImage, useCardPreview } from "../../ui/index.tsx";
import type { Actions } from "./context.ts";
import { removeCopy } from "./edits.ts";

/** A card from a search: the image opens it, the button under it adds one. */
export const ResultCard = memo(function ResultCard({ card, count, limit, caption, verb = "Add", onAdd, actions }: {
  card: CardData; count: number; /** Copies the format allows. */ limit: number; caption?: ReactNode; verb?: string; onAdd: (card: CardData) => void; actions: Actions;
}) {
  const preview = useCardPreview("left");
  return (
    <li className="db-result" data-in={count > 0 || undefined}>
      <button type="button" className="db-result-open" data-drag={`card:${card.id}`} aria-label={`Details for ${card.name}`} {...preview.bind(card.faces[0])} onClick={() => actions.openCard(card)}><CardImage face={card.faces[0]} /></button>
      <div className="db-result-foot">
        <span className="small muted num truncate">{caption}</span>
        <span className="db-stepper">
          {count > 0 && <><button type="button" aria-label={`One less ${card.name}`} onClick={() => actions.edit((deck) => removeCopy(deck, card.oracleId))}><Minus /></button><span className="num" aria-label={`${count} in deck`}>{count}</span></>}
          <button type="button" className="db-add" aria-label={`${verb} ${card.name}`} aria-disabled={count >= limit} title={count >= limit ? `This format allows ${limit}` : undefined} onClick={() => { if (count < limit) onAdd(card); }}><Plus />{!count && verb}</button>
        </span>
      </div>
      {preview.node}
    </li>
  );
});
