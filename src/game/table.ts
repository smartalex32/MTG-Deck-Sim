// What GameState and GameView have in common, so helpers work on both.
import { groupOf } from "./presets.ts";
import type { CardFace } from "../cards/types.ts";
import { EVERYONE } from "./types.ts";
import type { CardDef, CardId, GameCard, GameState, Permit, PlayerState, Seat, StackItem } from "./types.ts";

export type TableCard = Omit<GameCard, "defId"> & { readonly defId: string | null };
export type TablePlayer = Omit<PlayerState, "library">;

export interface Table
  extends Pick<
    GameState,
    "preset" | "rules" | "status" | "turn" | "active" | "phase" | "combatStep" | "blocksDone" | "defs" | "stack" | "resolved" | "decided" | "handled" | "permits" | "fromGrave"
  > {
  readonly commandZoneCasts?: readonly number[];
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
  return def ? changedFace(card, def.faces[card.face] ?? def.faces[0]) : FACE_DOWN;
}

const changedFaces = new WeakMap<CardFace, Map<string, CardFace>>();
const CHAPTER_GAINS = /^(I|II|III|IV) — This Saga gains "(.+)"$/;

/** The face with what happened to this permanent: abilities lost or gained, no longer a creature. */
function changedFace(card: TableCard, face: CardFace): CardFace {
  if (card.zone !== "battlefield") return face;
  const lore = card.counters.Lore && face.oracleText.includes("This Saga gains") ? card.counters.Lore : 0;
  if (!card.blank && !card.uncreature && !lore) return face;
  const key = `${card.blank ?? ""}|${card.uncreature ?? ""}|${lore}`;
  const known = changedFaces.get(face)?.get(key);
  if (known) return known;
  const { power, toughness, ...rest } = face;
  let made: CardFace = face;
  if (card.uncreature) made = { ...rest, typeLine: rest.typeLine.replace(/ ?\bCreature\b/, "").replace(/ — .*/, "") };
  if (lore) made = { ...made, oracleText: [made.oracleText, ...made.oracleText.split("\n").flatMap((line) => { const m = line.match(CHAPTER_GAINS); return m && ["I", "II", "III", "IV"].indexOf(m[1]) < lore ? [m[2]] : []; })].join("\n") };
  if (card.blank) { const [p, t] = card.blank.split("/"); made = { ...made, oracleText: "", ...(!card.uncreature && { power: p, toughness: t }) }; }
  changedFaces.set(face, (changedFaces.get(face) ?? new Map<string, CardFace>()).set(key, made));
  return made;
}

const landPermissions = new WeakMap<CardFace, { extra: number; graveyard: boolean }>();

/** Ongoing permissions, including multiple extra land drops. */
export function landRules(table: Table, seat: Seat): { drops: number; graveyard: boolean } {
  let drops = 1 + (table.handled?.filter((key) => key === `extraLand:${seat}`).length ?? 0);
  let graveyard = false;
  for (const id of table.players[seat].battlefield) {
    const card = table.cards[id];
    if (card.faceDown || card.phasedOut) continue;
    const face = faceOf(table, card);
    let permission = landPermissions.get(face);
    if (!permission) {
      const text = face.oracleText;
      permission = {
        extra: /^You may play an additional land on each of your turns\.$/m.test(text) ? 1 : /^You may play two additional lands on each of your turns\.$/m.test(text) ? 2 : 0,
        graveyard: /^You may play lands from your graveyard\.$/m.test(text),
      };
      landPermissions.set(face, permission);
    }
    drops += permission.extra;
    graveyard ||= permission.graveyard;
  }
  return { drops, graveyard };
}

const graveLand = (table: Table, id: CardId) => /\bLand\b/.test(faceOf(table, table.cards[id]).typeLine) && defOf(table, table.cards[id])?.faces.length === 1;

/** The permission this seat has to play a card from exile or its graveyard, if any. */
export function permitFor(table: Table, seat: Seat, card: Pick<TableCard, "id" | "zone" | "owner">): Permit | undefined {
  if (card.zone === "exile") return table.permits?.find((permit) => permit.card === card.id && permit.seat === seat);
  return card.zone === "graveyard" && card.owner === seat && (table.fromGrave?.includes(seat) || (graveLand(table, card.id) && landRules(table, seat).graveyard)) ? { seat, card: card.id } : undefined;
}

/** Everything this seat may play from exile and its graveyard. */
export const permitted = (table: Table, seat: Seat): CardId[] => [
  ...(table.permits ?? []).filter((permit) => permit.seat === seat && table.cards[permit.card]?.zone === "exile").map((permit) => permit.card),
  ...(table.fromGrave?.includes(seat) ? table.players[seat].graveyard : table.players[seat].graveyard.length && landRules(table, seat).graveyard ? table.players[seat].graveyard.filter((id) => graveLand(table, id)) : []),
];

/** Protection from everything, as The One Ring gives; kept as a counter so that people see it and can change it. */
export const PROTECTION = "Protection";
export const isProtected = (table: Pick<Table, "players">, seat: Seat): boolean => (table.players[seat].counters[PROTECTION] ?? 0) > 0;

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
