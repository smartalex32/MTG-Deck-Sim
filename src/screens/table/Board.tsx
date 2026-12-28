// One player's permanents, sized so everything fits.
import { memo, useMemo, useRef, type CSSProperties } from "react";
import { isMyTurn, layersOf, LAYOUT, groupBoard, layoutBoard, riseOf, readyAttackers, BOARD_RATIO, type Group } from "./model.ts";
import { cannotBlock, type CombatPreview } from "../../game/combat.ts";
import { publicName } from "../../game/table.ts";
import { livingOpponents } from "../../game/presets.ts";
import { effectivePT, isSick, isType } from "../../game/text.ts";
import type { CardId, GameView, Seat } from "../../game/types.ts";
import { CardImage, useSize } from "../../ui/index.tsx";
import { CardOnTable, type PermanentProps } from "./CardOnTable.tsx";
import { coverArt, readableFace, shownFace } from "./faces.ts";
import { paying } from "./signals.ts";
import { attackersOn, type CombatRole, type Targeting, type Ui } from "./useTable.ts";

function sizeOf(view: GameView, id: CardId): Pick<PermanentProps, "size" | "tone"> {
  const card = view.cards[id];
  const face = shownFace(view, card);
  if (isType(view, card, "planeswalker") && !isType(view, card, "creature")) return { size: String(card.counters.Loyalty ?? 0), tone: "" };
  if (isType(view, card, "battle")) return { size: String(card.counters.Defense ?? 0), tone: "" };
  const pt = effectivePT(view, card);
  if (!pt) return { size: "", tone: "" };
  const { power, toughness } = pt;
  const left = toughness === null ? "*" : toughness - card.damage;
  const change = (power ?? 0) + (toughness ?? 0) - Number(face?.power ?? 2) - Number(face?.toughness ?? 2);
  return { size: `${power ?? "*"}/${left}`, tone: card.damage > 0 ? "hurt" : change > 0 ? "up" : change < 0 ? "down" : "" };
}

/** Who an attacker is going for. Only worth showing when there is more than one possible answer. */
function aimOf(view: GameView, id: CardId, attacks: Ui["attacks"]): Pick<PermanentProps, "aim" | "aimArt"> {
  const card = view.cards[id];
  const target = attacks.get(id) ?? card.attacking;
  if (!target || (target.kind === "seat" && livingOpponents(view, card.controller).length < 2)) return { aim: "", aimArt: "" };
  if (target.kind === "seat") return { aim: view.players[target.seat].name, aimArt: coverArt(view, target.seat) };
  const other = view.cards[target.id];
  return other ? { aim: publicName(view, other), aimArt: shownFace(view, other)?.art ?? "" } : { aim: "", aimArt: "" };
}

const HIDDEN = new Set(["Loyalty", "Defense"]);

interface BoardProps {
  readonly view: GameView;
  readonly seat: Seat;
  readonly me: Seat | null;
  readonly role: CombatRole;
  readonly mirrored?: boolean;
  readonly maxWidth: number;
  readonly selected: Ui["selected"];
  readonly attacks: Ui["attacks"];
  readonly blocks: Ui["blocks"];
  readonly blocker: CardId | null;
  readonly targeting: Targeting | null;
  readonly preview: CombatPreview | null;
}

export const Board = memo(function Board({ view, seat, me, role, mirrored = false, maxWidth, selected, attacks, blocks, blocker, targeting, preview }: BoardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(ref);
  const drafts = role === "block" ? blocks : attacks;
  const groups = useMemo(() => groupBoard(view, seat, drafts), [view, seat, drafts]);
  const placed = useMemo(() => layoutBoard(groups, width, height, mirrored, maxWidth), [groups, width, height, mirrored, maxWidth]);
  const mine = seat === me;
  const owes = paying.use();
  const payIds = useMemo(() => new Set(mine && owes ? owes.split(" ") : []), [mine, owes]);
  const ready = useMemo(() => new Set(mine && role === "attack" ? readyAttackers(view, seat) : []), [view, seat, mine, role]);
  const incoming = useMemo(() => (role === "block" && me !== null ? attackersOn(view, me) : []), [view, role, me]);
  const facing = mirrored ? 1 : -1;

  const props = (ids: readonly CardId[], count: number): PermanentProps => {
    const id = ids[0];
    const card = view.cards[id];
    const marks = [
      targeting ? targeting.plan.fits({ kind: "card", id }) && "can"
        : role === "attack" ? ready.has(id) && !attacks.has(id) && "can"
        : role === "block" && blocker ? incoming.includes(id) && cannotBlock(view, view.cards[blocker], card) === null && "can"
        : role === "block" && mine && !blocks.has(id) && isType(view, card, "creature") && incoming.some((attacker) => cannotBlock(view, card, view.cards[attacker]) === null) && "can",
      (targeting?.picked.some((target) => target.kind === "card" && target.id === id) || blocker === id) && "picked",
      ids.some((each) => selected.has(each)) && "selected",
      (card.attacking || card.blocking || attacks.has(id) || blocks.has(id)) && "fight",
      ids.some((each) => payIds.has(each)) && "pay",
      preview?.deaths.includes(id) && "doomed",
      card.phasedOut && "phased",
    ].filter(Boolean).join(" ");
    return {
      ids: ids.join(" "), count, marks, ...sizeOf(view, id), ...aimOf(view, id, attacks), small: maxWidth < 70 || (placed[0]?.w ?? 100) * devicePixelRatio < 150,
      face: card.controller === me ? readableFace(view, card) : shownFace(view, card), name: publicName(view, card), tapped: card.tapped,
      counters: Object.entries(card.counters).filter(([name, n]) => n && !HIDDEN.has(name)).map(([name, n]) => `${name}:${n}`).join("|"),
      sick: isSick(view, card) && isMyTurn(view, card.controller), noted: card.note !== "",
    };
  };
  const pile = ({ group, x, y, w }: { group: Group; x: number; y: number; w: number }) => {
    const { attached, card, ids } = group;
    const layers = layersOf(group);
    const fights = card.attacking || card.blocking || attacks.has(ids[0]) || blocks.has(ids[0]);
    const rise = riseOf(group) * w;
    const height = w * BOARD_RATIO;
    const style = { width: w, height: height + rise, "--w": `${w}px`, transform: `translate(${x}px, ${y + (fights ? facing * Math.min(16, w * 0.1) : 0)}px)` } as CSSProperties;
    return (
      <div key={group.key} className={`tb-pile ${w < 32 ? "tiny" : ""}`} style={style}>
        {attached.map((id, i) => <div key={id} className="tb-layer" style={{ height, top: (i * rise) / attached.length }}><CardOnTable {...props([id], 1)} /></div>)}
        {Array.from({ length: layers }, (_, i) => <div key={i} className="tb-layer tb-under" data-tapped={card.tapped || undefined} style={{ height, top: rise, left: i * LAYOUT.LAYER * w }} aria-hidden><CardImage face={shownFace(view, card)} small eager /></div>)}
        <div className="tb-layer" style={{ height, top: rise, left: layers * LAYOUT.LAYER * w }}><CardOnTable {...props(ids, ids.length)} /></div>
      </div>
    );
  };
  return <div ref={ref} className="tb-board" data-own={mine || undefined} role="group" aria-label={`${view.players[seat].name}'s board`}>{placed.map(pile)}</div>;
});
