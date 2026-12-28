// Your hand: a fan that rises towards you, or a swipeable row on phones.
import { Crown, Sparkles } from "lucide-react";
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { castCost, commanderTax, castableFaces, isPlayable, manaSources, payment } from "../../game/mana.ts";
import { permitted } from "../../game/table.ts";
import type { CardId, GameView, Seat } from "../../game/types.ts";
import { CardImage, useSize } from "../../ui/index.tsx";
import { readableFace } from "./faces.ts";
import { RATIO } from "./model.ts";
import { paying, underMouse } from "./signals.ts";

/** Lights up the permanents that would pay for this card. */
function showPayment(view: GameView, me: Seat, id: CardId | null) {
  const card = id ? view.cards[id] : undefined;
  const face = card && castableFaces(view, card)[0];
  const cost = card && face !== undefined && view.rules.autoSteps ? castCost(view, card, face) : null;
  paying.set(cost ? (payment(view.players[me], cost, manaSources(view, me))?.taps ?? []).map((tap) => tap.card).join(" ") : "");
}

export const Hand = memo(function Hand({ view, me, armed, aiming, flat }: { view: GameView; me: Seat; armed: CardId | null; /** Being cast: waits for its target. */ aiming: CardId | null; flat: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(ref);
  const [over, setOver] = useState<CardId | null>(null);
  const { hand, command } = view.players[me];
  // What may be played from exile or the graveyard lies next to the hand; from the graveyard only what can be played right now.
  const extra = permitted(view, me).filter((id) => view.cards[id].zone === "exile" || isPlayable(view, me, id));
  const ids = [...command, ...hand, ...extra];

  const w = flat ? Math.round(height / RATIO) : Math.max(84, Math.min(168, height * 1.02));
  const h = w * RATIO;
  const lifted = over && ids.includes(over) ? over : armed;
  useEffect(() => showPayment(view, me, lifted ?? aiming), [view, me, lifted, aiming]);
  useEffect(() => setOver(null), [aiming]); // out of the way of the targets
  // When the focused card is played, the keyboard goes on with the one that took its place.
  const focusedAt = useRef(-1);
  useEffect(() => {
    const cards = ref.current?.querySelectorAll<HTMLElement>("[data-hand-card]");
    if (focusedAt.current >= 0 && document.activeElement === document.body && cards?.length) cards[Math.min(focusedAt.current, cards.length - 1)].focus();
    // Cards moved up: the raised one may no longer be under the mouse.
    const timer = setTimeout(() => setOver((id) => (id && !underMouse(id) && !document.activeElement?.matches(`[data-hand-card="${id}"]:focus-visible`) ? null : id)), 300);
    return () => clearTimeout(timer);
  }, [ids.join()]);
  useEffect(() => () => paying.set(""), []);
  const at = lifted ? ids.indexOf(lifted) : -1;
  // The commander stands apart from the hand.
  const gap = command.length && hand.length ? w * 0.3 : 0;
  const step = ids.length > 1 ? Math.min(w * 0.74, (width - w - gap - 56) / (ids.length - 1)) : 0;
  const span = step * (ids.length - 1) + w + gap;
  const grow = Math.max(1.12, Math.min(1.75, 330 / w, (innerHeight * 0.52) / h));
  const middle = (ids.length - 1) / 2;
  const turn = Math.min(3, 18 / Math.max(1, ids.length));

  const style = (index: number, id: CardId): CSSProperties => {
    if (flat) return { width: w, height: h };
    const off = index - middle;
    const x = (width - span) / 2 + index * step + (index >= command.length ? gap : 0);
    if (id === lifted) return { width: w, height: h, transform: `translate(${Math.max(((grow - 1) * w) / 2, Math.min(width - w - ((grow - 1) * w) / 2, x))}px, ${height - h - 10}px) scale(${over || !armed ? grow : 1.2})`, zIndex: 30 };
    const aside = at >= 0 && over ? Math.sign(index - at) * w * 0.26 * Math.max(0, 1 - (Math.abs(index - at) - 1) * 0.5) : 0;
    return { width: w, height: h, transform: `translate(${x + aside}px, ${6 + off * off * turn * 0.55}px) rotate(${off * turn}deg)`, zIndex: index };
  };

  return (
    <div ref={ref} className={`tb-hand ${flat ? "flat" : ""}`} data-pile={`${me}:hand`} role="group" aria-label={`Your hand, ${hand.length} cards`} onPointerLeave={() => setOver(null)}>
      {width > 0 && ids.map((id, index) => {
        const card = view.cards[id];
        const face = readableFace(view, card);
        const playable = isPlayable(view, me, id);
        const tax = commanderTax(card);
        return (
          <div key={id} className={`tb-handcard ${playable ? "can" : ""} ${armed === id || aiming === id ? "armed" : ""} ${lifted === id ? "lifted" : ""}`} style={style(index, id)} data-ids={id} data-hand-card={id} role="button" tabIndex={0} aria-pressed={armed === id}
            aria-label={`${face?.name ?? "Card"}${card.zone === "command" ? ", commander" : ""}${playable ? ", playable" : ""}${tax ? `, ${tax} tax` : ""}${extra.includes(id) ? `, in ${card.zone}` : ""}`}
            onPointerMove={(event) => { if (event.pointerType === "mouse" && !event.buttons && (event.movementX || event.movementY)) setOver(id); }} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) { setOver(id); focusedAt.current = index; } }} onBlur={() => { setOver(null); focusedAt.current = -1; }}>
            <CardImage face={face} eager />
            {extra.includes(id) && <span className="tb-crown"><Sparkles />{card.zone === "exile" ? "Exile" : "Graveyard"}</span>}
            {card.zone === "command" && <span className="tb-crown num"><Crown />{tax > 0 && `+${tax}`}</span>}
          </div>
        );
      })}
    </div>
  );
});
