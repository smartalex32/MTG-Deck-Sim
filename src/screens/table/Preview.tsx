// The large card beside whatever the mouse rests on.
import { CardImage } from "../../ui/index.tsx";
import { keywordsOf } from "../../game/text.ts";
import type { GameView } from "../../game/types.ts";
import { readableFace } from "./faces.ts";
import { RATIO } from "./model.ts";
import { hovered } from "./signals.ts";

export function Preview({ view }: { view: GameView }) {
  const at = hovered.use();
  const card = at && view.cards[at.id];
  const face = card && readableFace(view, card);
  if (!at || !card || !face) return null;
  const width = Math.min(310, innerWidth * 0.4, (innerHeight - 90) / RATIO);
  const height = width * RATIO;
  const right = at.rect.right + 14 + width < innerWidth - 8;
  // Keywords it gained at the table, which the picture cannot show.
  const printed = face.oracleText.toLowerCase();
  const gained = card.zone === "battlefield" ? [...keywordsOf(view, card)].filter((keyword) => /^[a-z ]+$/.test(keyword) && !printed.includes(keyword)) : [];
  return (
    <div className="tb-preview" style={{ width, left: right ? at.rect.right + 14 : Math.max(8, at.rect.left - width - 14), top: Math.max(8, Math.min(at.rect.top + at.rect.height / 2 - height / 2, innerHeight - height - (gained.length || card.note ? 60 : 8))) }}>
      <CardImage face={face} eager />
      {(gained.length > 0 || card.note) && <p>{[gained.length > 0 && `Has ${gained.join(", ")}`, card.note].filter(Boolean).join(". ")}</p>}
    </div>
  );
}
