// Spells and abilities waiting to resolve. The next one is on top and large.
import { defOf } from "../../game/table.ts";
import type { GameView, StackItem } from "../../game/types.ts";
import { plural } from "../../format.ts";
import { CardImage, Mana, RulesText } from "../../ui/index.tsx";
import { onePicture, pictured, shownFace } from "./faces.ts";
import { useTableApi } from "./useTable.ts";

function faceOfItem(view: GameView, item: StackItem) {
  const card = item.cardId ? view.cards[item.cardId] : undefined;
  if (item.kind === "spell") return card && shownFace(view, card);
  const def = item.defId ? view.defs[item.defId] : card && defOf(view, card);
  return def && pictured(def, item.face ?? 0);
}

/** The half that was cast, when the picture shows more than one. */
function castHalf(view: GameView, item: StackItem) {
  const card = item.cardId ? view.cards[item.cardId] : undefined;
  const def = item.kind === "spell" && card && !card.faceDown ? defOf(view, card) : undefined;
  return def && onePicture(def) ? def.faces[item.face ?? card!.face] : undefined;
}

export function Stack() {
  const { view, ui } = useTableApi();
  if (!view.stack.length) return null;
  const items = [...view.stack].reverse();
  return (
    <section className="tb-stack" aria-label={`Stack, ${plural(items.length, "item")}`}>
      {items.map((item, index) => {
        const face = faceOfItem(view, item);
        const legal = ui.targeting?.plan.fits({ kind: "stack", id: item.id });
        const half = castHalf(view, item);
        const holds = item.holds.map((seat) => view.players[seat].name);
        const by = view.players[item.controller].name;
        return (
          <div key={item.id} className={`tb-item ${index === 0 ? "top" : ""} ${item.kind} ${legal ? "can" : ""}`} data-stack={item.id} data-ids={item.kind === "spell" ? item.cardId ?? undefined : undefined} role="button" tabIndex={0} aria-label={`${item.text}, by ${by}`}>
            {index === 0 && item.kind === "spell" ? <><CardImage face={face} back={!face} eager />{half && <span className="tb-half-name"><strong>{half.name}</strong><Mana cost={half.manaCost} /></span>}</> : (
              <span className="tb-item-row">{face?.art && <img crossOrigin="anonymous" src={face.art} alt="" />}<span><strong className="truncate">{face?.name ?? "Face-down card"}</strong>{item.kind === "ability" && <span className="tb-item-text"><RulesText text={item.text} /></span>}</span></span>
            )}
            <span className="tb-item-by truncate">{holds.length ? `${holds.join(", ")} ${holds.length === 1 ? "is" : "are"} responding` : `${by}${item.x ? `, X = ${item.x}` : ""}`}</span>
          </div>
        );
      })}
    </section>
  );
}
