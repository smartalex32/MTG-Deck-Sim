// Pure layout and reading helpers: what goes where on a board, and who sits where.
import { cannotAttack, lethalCards } from "../../game/combat.ts";
import { commanderReturnable, losingSeats, thresholdNotices } from "../../game/engine.ts";
import { isPlayable, MANA_KINDS, manaSources } from "../../game/mana.ts";
import { activeSeats, livingOpponents, opponentsOf, teammatesOf } from "../../game/presets.ts";
import { UNDID } from "../../game/session.ts";
import { activeHolds, publicName } from "../../game/table.ts";
import { isType } from "../../game/text.ts";
import type { Action, AttackTarget, CardId, CardView, GameView, Seat, StackItem, TargetRef } from "../../game/types.ts";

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

type Drafts = ReadonlyMap<CardId, AttackTarget> | ReadonlyMap<CardId, CardId>;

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

/** `y` is the top of the pile, attached cards included. */
interface Placed { readonly group: Group; readonly x: number; readonly y: number; readonly w: number }

const LAYER = 0.13; // how far each hidden card of a pile sticks out
const STRIP = 0.155; // attached cards show their name bar above their host
const GAP = 0.09;
const BACK = 0.84; // lands and artifacts are a little smaller than creatures
export const layersOf = (group: Group) => Math.min(group.ids.length, 4) - 1;
const span = (group: Group) => 1 + layersOf(group) * LAYER;
/** How far attached cards stick out above their host, in card widths. */
export const riseOf = (group: Group) => Math.min(group.attached.length * STRIP, 0.62);
export const LAYOUT = { LAYER };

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
  const tall = (line: readonly Group[]) => BOARD_RATIO + Math.max(0, ...line.map(riseOf));
  // Both rows always have their place, so the first creature does not push the lands around.
  const depth = (lines: readonly Group[][]) => lines.reduce((sum, line) => sum + tall(line), 0) || BOARD_RATIO;
  let best: { w: number; front: Group[][]; back: Group[][] } | null = null;
  const tries = (row: readonly Group[]) => (row.length ? [1, 2, 3, 4] : [0]);
  for (const f of tries(front)) for (const b of tries(back)) {
    const lines = { front: splitLines(front, f), back: splitLines(back, b) };
    const byHeight = (height - (f + b + 1) * 5) / (depth(lines.front) + depth(lines.back) * BACK);
    const widest = Math.max(1, ...lines.front.map(need), ...lines.back.map((line) => need(line) * BACK));
    const w = Math.min(maxWidth, byHeight, width / widest);
    if (!best || w > best.w + 0.5) best = { w, ...lines };
  }
  const { w } = best!;
  const placed: Placed[] = [];
  const place = (lines: readonly Group[][], size: number, at: (total: number, gap: number) => number) => {
    const gap = Math.min(12, (height - (depth(best!.front) + depth(best!.back) * BACK) * w) / (best!.front.length + best!.back.length + 1));
    let y = at(lines.reduce((sum, line) => sum + tall(line) * size + gap, -gap), gap);
    for (const line of lines) {
      const h = tall(line) * size;
      const top = mirrored ? height - y - h : y;
      let x = (width - need(line) * size) / 2;
      for (const group of line) {
        placed.push({ group, x: Math.round(x), y: Math.round(top + h - (BOARD_RATIO + riseOf(group)) * size), w: Math.floor(size) });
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
function humansWatching(view: GameView, mine: readonly Seat[]): boolean {
  return view.players.some((player) => player.kind === "human" && !player.eliminated && player.connected && !mine.includes(player.seat));
}

/** A bot with blue mana up may hold a counterspell, so it gets time to look. */
const mayCounter = (view: GameView, me: Seat, item: StackItem) =>
  view.players.some((player) => player.kind === "bot" && player.seat !== me && !player.eliminated && !item.oks.includes(player.seat) && player.handCount > 0 &&
    manaSources(view, player.seat).some((source) => source.options.some((option) => option.units.some((unit) => unit & 2))));

/** Milliseconds until the top of the stack, or combat damage, goes on without a press, or null when the player decides. */
export function autoDelay(view: GameView, me: Seat | null, mine: readonly Seat[], { autoResolve, fast }: { autoResolve: boolean; fast: boolean }): number | null {
  const top = view.stack.at(-1);
  if (me === null || view.status !== "playing") return null;
  if (view.waiting?.some((item) => item.how === "counterTax" || item.how === "attacking" || item.how === "showHand" || item.how === "inspect")) return null;
  // Whoever just took something back does not want it to happen again by itself.
  if (view.log.filter((entry) => entry.seat === me).at(-1)?.text.endsWith(UNDID)) return null;
  const canAnswer = () => [...view.players[me].hand, ...view.players[me].command].some((id) => isPlayable(view, me, id));
  // Blocks are in and there is no trick left to play: a moment to see them, then the blow.
  if (!top) return view.combatStep === "damage" && isMyTurn(view, me) && autoResolve && !humansWatching(view, mine) && !canAnswer() ? 1000 : null;
  if (top.controller === me) return !autoResolve || activeHolds(view, top).length || humansWatching(view, mine) ? null : mayCounter(view, me, top) ? 2600 : 750;
  // Nothing to answer with: let a bot's spell go after a moment to read it.
  if (view.players[top.controller].kind !== "bot" || top.oks.includes(me) || top.holds.includes(me)) return null;
  return canAnswer() ? null : fast ? 500 : 1100;
}

/** Times around the table. Null in a duel, where turns say it, and in games saved before rounds were counted. */
export const roundOf = (view: Pick<GameView, "round" | "players">): number | null => (view.players.length < 3 ? null : view.round ?? null);

/** Something the rules want settled now. The main button asks it; "no" keeps it quiet for as long as it stays true. */
interface Decision { readonly key: string; readonly text: string; readonly yes: string; readonly no: string; /** Missing = leave the game. */ readonly action?: Action }

export function decisions(view: GameView, me: Seat): Decision[] {
  const lost = thresholdNotices(view).filter((notice) => notice.level === "lost" && losingSeats(view, notice).includes(me));
  const doomed = view.combatStep === "damage" || view.combatStep === "blockers" ? [] : lethalCards(view, me);
  const name = (id: CardId) => publicName(view, view.cards[id]);
  return [
    ...lost.map(({ kind, seat, text }): Decision => ({ key: kind, text: `${seat === me ? addressYou(`You${text.slice(view.players[me].name.length)}`) : text}. That loses the game.`, yes: OUT, no: "Keep playing" })),
    ...(doomed.length ? [{ key: `dead:${doomed.join()}`, text: doomed.length === 1 ? `${name(doomed[0])} has lethal damage` : `${doomed.length} of your permanents should die`, yes: "To graveyard", no: "Keep", action: { type: "move", cards: doomed, to: "graveyard" } } satisfies Decision] : []),
    ...commanderReturnable(view, me).map((id): Decision => ({ key: `commander:${id}:${view.cards[id].zone}`, text: `${name(id)} can go back to the command zone`, yes: "Return it", no: "Leave it", action: { type: "move", cards: [id], to: "command" } })),
  ];
}
export const OUT = "I'm out";

/* ---------- words ---------- */

const IRREGULAR: Record<string, string> = { has: "have", does: "do", goes: "go", is: "are" };
const plainVerb = (verb: string) => IRREGULAR[verb] ?? (/[^aeiou]ies$/.test(verb) ? verb.replace(/ies$/, "y") : /(?:s|sh|ch|x|z)es$/.test(verb) && !/(?:oses|uses|ises)$/.test(verb) ? verb.slice(0, -2) : /[^s]s$/.test(verb) ? verb.slice(0, -1) : verb);

/** The text as this player should read it. */
export const speakTo = (view: GameView, home: Seat, text: string): string => (view.players[home].name === "You" ? addressYou(text) : text);

/** Game text is written about players by name. For someone called "You" it has to address them. */
export function addressYou(text: string): string {
  return text
    .replace(/^You's\b/, "Your")
    .replace(/^You((?: for [^ ]+)?(?: now)?) ([a-z]+)/, (_, between: string, verb: string) => `You${between} ${plainVerb(verb)}`)
    .replace(/^(You\b.*?)\b(their|themselves)\b/, (_, before: string, word: string) => `${before}${word === "their" ? "your" : "yourself"}`)
    .replace(/(?<!^|[.:] )\bYou\b/g, "you");
}
