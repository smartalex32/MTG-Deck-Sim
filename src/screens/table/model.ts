// Pure layout and reading helpers: what goes where on a board, and who sits where.
import { cannotAttack } from "../../game/combat.ts";
import { MANA_KINDS } from "../../game/mana.ts";
import { activeSeats, livingOpponents, opponentsOf, teammatesOf } from "../../game/presets.ts";
import { isType } from "../../game/text.ts";
import type { AttackTarget, CardId, CardView, GameView, Seat, TargetRef } from "../../game/types.ts";

export const RATIO = 680 / 488;
/** On the board a card shows its name, art and type line; the text is one hover away. */
export const BOARD_RATIO = 0.905;

/** Identical permanents drawn as one pile, plus what is attached to them. */
export interface Group {
  readonly key: string;
  readonly ids: readonly CardId[];
  readonly card: CardView;
  readonly row: "creature" | "land" | "other";
  readonly attached: readonly CardId[];
}

export type Drafts = ReadonlyMap<CardId, AttackTarget> | ReadonlyMap<CardId, CardId>;

export const targetKey = (target: AttackTarget | TargetRef): string => (target.kind === "seat" ? `seat:${target.seat}` : `${target.kind}:${target.id}`);

function rowOf(view: GameView, card: CardView): Group["row"] {
  if (isType(view, card, "creature") || isType(view, card, "planeswalker") || isType(view, card, "battle")) return "creature";
  return isType(view, card, "land") ? "land" : "other";
}

const ROW_ORDER = { creature: 0, land: 1, other: 2 };

/** One seat's permanents as piles. Attached cards travel with their host, also across the table. */
export function groupBoard(view: GameView, seat: Seat, drafts?: Drafts): Group[] {
  const attached = new Map<CardId, CardId[]>();
  for (const player of view.players) for (const id of player.battlefield) {
    const host = view.cards[id].attachedTo;
    if (host && view.cards[host]?.zone === "battlefield") attached.set(host, [...(attached.get(host) ?? []), id]);
  }
  const collect = (id: CardId): CardId[] => (attached.get(id) ?? []).flatMap((other) => [other, ...collect(other)]);
  const piles = new Map<string, { ids: CardId[]; card: CardView; row: Group["row"]; attached: CardId[] }>();
  for (const id of view.players[seat].battlefield) {
    const card = view.cards[id];
    if (card.attachedTo && view.cards[card.attachedTo]?.zone === "battlefield") continue;
    const extra = collect(id);
    const draft = drafts?.get(id);
    const alone = extra.length > 0 || card.isCommander || card.blocking || card.note || (card.faceDown && card.defId);
    const key = alone ? id : JSON.stringify([
      card.defId, card.face, card.tapped, card.counters, card.damage, card.pumpP, card.pumpT, card.phasedOut, card.isToken, card.faceDown,
      card.attacking && targetKey(card.attacking), draft && (typeof draft === "string" ? draft : targetKey(draft)),
      isType(view, card, "creature") && card.sinceTurn >= view.turn,
    ]);
    const pile = piles.get(key);
    if (pile) pile.ids.push(id);
    else piles.set(key, { ids: [id], card, row: rowOf(view, card), attached: extra });
  }
  // The first card names the pile, so the element stays put while the rest of the pile changes.
  return [...piles.values()].map((pile) => ({ ...pile, key: pile.ids[0] })).sort((a, b) => ROW_ORDER[a.row] - ROW_ORDER[b.row]);
}

export interface Placed { readonly group: Group; readonly x: number; readonly y: number; readonly w: number }

const LAYER = 0.13; // how far each hidden card of a pile sticks out
const TUCK = 0.24; // same for attached cards
const GAP = 0.09;
const BACK = 0.84; // lands and artifacts are a little smaller than creatures
export const layersOf = (group: Group) => Math.min(group.ids.length, 4) - 1;
const span = (group: Group) => 1 + layersOf(group) * LAYER + group.attached.length * TUCK;
export const LAYOUT = { LAYER, TUCK };

function splitLines(groups: readonly Group[], lines: number): Group[][] {
  if (lines <= 1) return lines ? [[...groups]] : [];
  const total = groups.reduce((sum, group) => sum + span(group) + GAP, 0);
  const out: Group[][] = Array.from({ length: lines }, () => []);
  let used = 0;
  for (const group of groups) {
    out[Math.min(lines - 1, Math.floor((used / total) * lines))].push(group);
    used += span(group) + GAP;
  }
  return out;
}

/** Biggest cards that still show the whole board: creatures by the middle line, lands and the rest along the edge. */
export function layoutBoard(groups: readonly Group[], width: number, height: number, mirrored: boolean, maxWidth: number): Placed[] {
  if (width < 40 || height < 40 || !groups.length) return [];
  const front = groups.filter((group) => group.row === "creature");
  const back = groups.filter((group) => group.row !== "creature");
  const need = (line: readonly Group[]) => line.reduce((sum, group) => sum + span(group), 0) + Math.max(0, line.length - 1) * GAP;
  let best: { w: number; front: Group[][]; back: Group[][] } | null = null;
  const tries = (row: readonly Group[]) => (row.length ? [1, 2, 3, 4] : [0]);
  for (const f of tries(front)) for (const b of tries(back)) {
    const lines = { front: splitLines(front, f), back: splitLines(back, b) };
    // Both rows always have their place, so the first creature does not push the lands around.
    const rows = Math.max(f, 1) + Math.max(b, 1) * BACK;
    const byHeight = (height - (f + b + 1) * 5) / rows / BOARD_RATIO;
    const widest = Math.max(1, ...lines.front.map(need), ...lines.back.map((line) => need(line) * BACK));
    const w = Math.min(maxWidth, byHeight, width / widest);
    if (!best || w > best.w + 0.5) best = { w, ...lines };
  }
  const { w } = best!;
  const placed: Placed[] = [];
  const place = (lines: readonly Group[][], size: number, at: (total: number, gap: number) => number) => {
    const h = size * BOARD_RATIO;
    const gap = Math.min(12, (height - best!.front.length * w * BOARD_RATIO - best!.back.length * w * BACK * BOARD_RATIO) / (best!.front.length + best!.back.length + 1));
    let y = at(lines.length * h + (lines.length - 1) * gap, gap);
    for (const line of lines) {
      let x = (width - need(line) * size) / 2;
      for (const group of line) {
        placed.push({ group, x: Math.round(x), y: Math.round(mirrored ? height - y - h : y), w: Math.floor(size) });
        x += (span(group) + GAP) * size;
      }
      y += h + gap;
    }
  };
  place(best!.front, w, (_, gap) => gap);
  place(best!.back, w * BACK, (total, gap) => height - gap - total);
  return placed;
}

/* ---------- people ---------- */

/** Everyone else, starting with the player after you. */
export function seatsAround(view: GameView, from: Seat): Seat[] {
  return view.players.slice(1).map((_, i) => (from + i + 1) % view.players.length);
}

export const isMyTurn = (view: GameView, me: Seat | null): boolean => me !== null && !view.players[me].eliminated && activeSeats(view).includes(me);

/** Whose board belongs on the top half when the player has not picked one. */
export function naturalFocus(view: GameView, home: Seat, last: Seat | null): Seat {
  const mates = [home, ...teammatesOf(view, home)];
  if (!mates.includes(view.active)) return view.active;
  const foes = livingOpponents(view, home);
  if (last !== null && !mates.includes(last) && (foes.includes(last) || foes.length === 0)) return last;
  return foes[0] ?? opponentsOf(view, home)[0];
}

export function readyAttackers(view: GameView, seat: Seat): CardId[] {
  return view.players[seat].battlefield.filter((id) => isType(view, view.cards[id], "creature") && cannotAttack(view, view.cards[id]) === null);
}

export const poolSize = (view: GameView, seat: Seat): number => MANA_KINDS.reduce((sum, kind) => sum + view.players[seat].mana[kind], 0);

/** People besides you who could still answer something on the stack. */
export function humansWatching(view: GameView, mine: readonly Seat[]): boolean {
  return view.players.some((player) => player.kind === "human" && !player.eliminated && player.connected && !mine.includes(player.seat));
}
