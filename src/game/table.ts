// What GameState and GameView have in common, so helpers work on both.
import { groupOf } from "./presets.ts";
import type { CardFace } from "../cards/types.ts";
import { EVERYONE } from "./types.ts";
import type { CardDef, CardId, GameCard, GameState, PlayerState, Seat, StackItem } from "./types.ts";

export type TableCard = Omit<GameCard, "defId"> & { readonly defId: string | null };
export type TablePlayer = Omit<PlayerState, "library">;

export interface Table
  extends Pick<
    GameState,
    "preset" | "rules" | "status" | "turn" | "active" | "phase" | "combatStep" | "blocksDone" | "defs" | "stack" | "resolved" | "decided" | "handled"
  > {
  readonly players: readonly TablePlayer[];
  readonly cards: Readonly<Record<CardId, TableCard>>;
}

/** Any face-down card on the table is a nameless 2/2 creature. */
const FACE_DOWN: CardFace = {
  name: "Face-down card", manaCost: "", typeLine: "Creature", oracleText: "", power: "2", toughness: "2", image: "", imageSmall: "", art: "",
};

export function cardAt(table: Table, id: CardId | null | undefined): TableCard | undefined {
  return typeof id === "string" && Object.hasOwn(table.cards, id) ? table.cards[id] : undefined;
}

export function defOf(table: Table, card: TableCard): CardDef | undefined {
  return card.defId === null ? undefined : table.defs[card.defId];
}

export function faceOf(table: Table, card: TableCard): CardFace {
  const def = card.faceDown ? undefined : defOf(table, card);
  return def ? def.faces[card.face] ?? def.faces[0] : FACE_DOWN;
}

/** This card was revealed to this seat, or to the whole room. */
export const shownTo = (card: Pick<GameCard, "revealedTo">, seat: Seat | null): boolean => card.revealedTo.includes(seat ?? EVERYONE) || card.revealedTo.includes(EVERYONE);

/** Face-down permanents and spells are known to their controller, face-down cards in exile only to whoever was shown them. */
export const seesFace = (card: Pick<GameCard, "faceDown" | "revealedTo" | "controller" | "zone">, seat: Seat | null): boolean =>
  !card.faceDown || shownTo(card, seat) || (card.controller === seat && card.zone !== "exile");

/** Players still in the game who asked to wait before this resolves. */
export const activeHolds = (table: Pick<Table, "players">, item: StackItem): Seat[] => item.holds.filter((seat) => !table.players[seat].eliminated);

/** The name everyone at the table may read. */
export function publicName(table: Table, card: TableCard): string {
  if (card.faceDown) return "a face-down card";
  const def = defOf(table, card);
  if (!def) return "a card";
  return card.zone === "battlefield" || card.zone === "stack" ? faceOf(table, card).name : def.name;
}

/** Every permanent, in seat order. */
export function battlefield<T extends Pick<Table, "players" | "cards">>(table: T): T["cards"][string][] {
  const out: T["cards"][string][] = [];
  for (const player of table.players) for (const id of player.battlefield) out.push(table.cards[id] as T["cards"][string]);
  return out;
}

export function handSize(player: TablePlayer): number {
  return "handCount" in player ? (player.handCount as number) : player.hand.length;
}

/** Turn number on which this seat's team last started a turn. */
function lastTurnOf(table: Table, seat: Seat): number {
  const leaders = table.players.filter((p) => !p.eliminated && groupOf(table, p.seat).every((s) => s >= p.seat || table.players[s].eliminated));
  const leaderIndex = (s: Seat) => leaders.findIndex((p) => groupOf(table, p.seat).includes(s));
  const own = leaderIndex(seat);
  const active = leaderIndex(table.active);
  return own < 0 || active < 0 ? table.turn : table.turn - ((active - own + leaders.length) % leaders.length);
}

/** Came under its controller's control since their last turn began. Ignores haste. */
export function isNew(table: Table, card: TableCard): boolean {
  if (card.sinceTurn >= table.turn) return true;
  return card.controller !== table.active && card.sinceTurn >= lastTurnOf(table, card.controller);
}
