// Cards whose text asks a player for something no list of plain effects can express:
// what each of them wants, and what may be chosen for it. The engine carries out the answers.
import { abilityEffect, effectText } from "./effects.ts";
import { livingOpponents, opponentsOf } from "./presets.ts";
import { cardAt, defOf } from "./table.ts";
import type { Table, TableCard } from "./table.ts";
import { infoOf, isLandFace, isType, matchesFilter, parseFilter, readNumber } from "./text.ts";
import type { CardId, ResolvedItem, Seat, Waiting } from "./types.ts";

type Hands = Table & { readonly players: readonly { readonly hand: readonly CardId[]; readonly library?: readonly CardId[] | null }[] };

/** Permanents this player could sacrifice to "a creature" or "a nonland permanent". */
export const sacrificeable = (table: Table, seat: Seat, what: string): CardId[] => {
  const filter = parseFilter(what);
  return table.players[seat].battlefield.filter((id) => !table.cards[id].phasedOut && filter && matchesFilter(table, seat, table.cards[id], filter));
};
export const GIVES_UP = "nonland permanent";
/** What can be sacrificed for bargain. */
export const BARGAIN = "artifact, enchantment, or token";

/** What this player may choose for something that waits for them. */
export function choicesFor(table: Hands, item: Pick<Waiting, "seat" | "kind" | "what" | "how" | "cardId" | "amount" | "player" | "privateHand">): CardId[] {
  const { seat, kind, what = "", how, cardId } = item;
  const { hand, graveyard } = table.players[seat];
  if (kind === "discard") return [...hand];
  if (kind === "sacrifice") return sacrificeable(table, seat, what || "permanent");
  if (kind === "punish") return [...hand, ...sacrificeable(table, seat, GIVES_UP)];
  const filter = parseFilter(what || "card");
  const fits = (id: CardId) => filter !== null && matchesFilter(table, seat, table.cards[id], filter, undefined, true);
  switch (how) {
    case "attacking": return hand.filter((id) => isType(table, table.cards[id], "creature") && fits(id));
    case "inspect": return table.players[item.player!].hand.filter((id) => item.privateHand?.includes(id) && fits(id));
    case "returnLand": return sacrificeable(table, seat, "land");
    case "discardFor": case "imprint": return hand.filter(fits);
    case "begin": return hand.filter((id) => id !== cardId);
    case "sacrificeFor": case "offer": case "match": return sacrificeable(table, seat, what).filter((id) => how !== "sacrificeFor" || id !== cardId);
    case "revive": return graveyard.filter((id) => fits(id) && costOf(table, id) <= (item.amount ?? 0));
    case "regrow": return graveyard.filter(fits);
    case "free": return opponentsOf(table, seat).flatMap((other) => table.players[other].exile).filter((id) => (table.cards[id].counters.Void ?? 0) > 0);
    case "seek": return (table.players[item.player ?? seat].library ?? []).filter((id) => cardAt(table, id) && fits(id));
    default: return [];
  }
}

export const costOf = (table: Table, id: CardId): number => defOf(table, table.cards[id])?.cmc ?? 0;

/* ---------- as it enters ---------- */

type Asked = Pick<Waiting, "how" | "what" | "count">;

/** What a permanent asks for as it enters, and whether it waits tapped for the answer. */
export function onArrival(table: Table, card: TableCard): (Asked & { readonly tapped: boolean }) | null {
  const { text } = infoOf(table, card);
  if (/^when ~ enters, return a land you control to its owner's hand\.$/m.test(text)) return { how: "returnLand", tapped: false };
  if (/^as ~ enters, choose a creature type\.$/m.test(text)) return { how: "creatureType", tapped: false };
  let m = text.match(/(?:^|\n)as ~ enters, you may pay (\d+) life\. if you don't, it enters tapped/);
  if (m) return { how: "payLife", count: Number(m[1]), tapped: true };
  if ((m = text.match(/(?:^|\n)if ~ would enter, (?:you may )?(discard|sacrifice) (an? [a-z ]+?) instead\. if you do, put ~ onto the battlefield/))) return { how: m[1] === "discard" ? "discardFor" : "sacrificeFor", what: m[2], count: 1, tapped: true };
  if ((m = text.match(/when ~ enters, you may exile (an? [a-z, ]+? card) from your hand\./)) && text.includes("the exiled card's colors")) return { how: "imprint", what: m[1], count: 1, tapped: false };
  return null;
}

/** The counter a card like Gemstone Caverns begins the game with; null for every other card. */
export const beginsWith = (table: Table, card: TableCard): string | null =>
  infoOf(table, card).text.match(/if ~ is in your opening hand and you're not the starting player, you may begin the game with ~ on the battlefield with an? ([a-z]+) counter on it/)?.[1] ?? null;

/** This trigger puts a creature into combat without declaring it as an attacker. */
export function attackingFromHand(table: Table, card: TableCard): string | undefined {
  for (const { event, effect } of infoOf(table, card).triggers) {
    if (event !== "~ attacks an opponent") continue;
    const match = effect.match(/^you may put an? (?:([a-z ,'-]+) )?creature card from your hand onto the battlefield tapped and attacking that opponent\.$/);
    if (match) return match[1] ?? "creature";
  }
}

/* ---------- as it resolves ---------- */

export type Special =
  | { readonly how: "extraTurn"; readonly opponent: boolean; readonly target: boolean }
  | { readonly how: "inspect"; readonly what: string; readonly opponent: boolean; readonly life: number }
  | { readonly how: "retarget" | "eachSeeks" | "fromGrave" | "free" | "castFound" }
  | { readonly how: "revive"; readonly what: string }
  | { readonly how: "regrow"; readonly what: string; readonly mill: number; readonly to: "hand" | "battlefield" | "tapped"; readonly all: boolean };

export const FROM_GRAVE = /until end of turn, you may play lands and cast spells from your graveyard\.\nif a card would be put into your graveyard from anywhere this turn, exile that card instead/;

/** Spells and abilities the table handles as a whole. */
export function specialText(text: string): Special | null {
  let m: RegExpMatchArray | null;
  if ((m = text.match(/^(?:(?:you )?take|(target player|target opponent) takes) an extra turn after this one\.(?:\s+exile ~\.)?$/))) return { how: "extraTurn", target: !!m[1], opponent: m[1] === "target opponent" };
  if ((m = text.match(/^target (player|opponent) reveals their hand\. you choose a (nonland|noncreature, nonland|creature) card from it\. that player discards that card\.(?: you lose (\d+) life\.)?$/))) return { how: "inspect", what: m[2] + " card", opponent: m[1] === "opponent", life: Number(m[3] ?? 0) };
  if (/^change the target of target spell with a single target\. you lose life equal to that spell's mana value/.test(text)) return { how: "retarget" };
  if (/^choose two target players\. each of them searches their library for a card, then shuffles and puts that card on top/.test(text)) return { how: "eachSeeks" };
  if (FROM_GRAVE.test(text)) return { how: "fromGrave" };
  if (/^choose an exiled card an opponent owns with a void counter on it\. you may play it this turn without paying its mana cost/.test(text)) return { how: "free" };
  if (/search your library for a card, exile it face down, then shuffle\. if ~ was bargained, you may cast the exiled card without paying its mana cost/.test(text)) return { how: "castFound" };
  if ((m = text.match(/^return from your graveyard to the battlefield any number of target ([a-z ]*cards) that each have a different mana value x or less/))) return { how: "revive", what: m[1] };
  if ((m = text.match(/^mill (\w+) cards?[.,] then (?:you may )?return (an?|all) ([a-z -]+ cards?(?: with mana value \d+ or less)?) from your graveyard to (your hand|the battlefield(?: tapped)?)\.(?: this ability costs \{\d+\} less to activate for each legendary creature you control\.)?$/))) {
    const mill = readNumber(m[1]);
    const what = m[3];
    if (mill > 0 && parseFilter(what) && !/\b(?:target|another|or a|or an)\b/.test(what) && !(m[2] === "all" && text.includes("you may"))) {
      return { how: "regrow", what, mill, to: m[4] === "your hand" ? "hand" : m[4].endsWith("tapped") ? "tapped" : "battlefield", all: m[2] === "all" };
    }
  }
  return null;
}

export const specialOf = (table: Table, item: Pick<ResolvedItem, "defId" | "face" | "text">): Special | null =>
  specialText(item.text ? abilityEffect(item.text, table.defs[item.defId]) : effectText(table.defs[item.defId], item.face, "resolve") || effectText(table.defs[item.defId], item.face, "enters"));

/* ---------- others ---------- */

const OFFER = /^you may sacrifice (an? [a-z, ]+?)\. if you do, each opponent may sacrifice a permanent of their choice that shares a card type with it\. for each opponent who doesn't, that player loses (\d+) life and you draw a card/;
/** Braids: a sacrifice that every opponent matches or pays for. */
export function offerIn(effect: string): { what: string; amount: number } | null {
  const m = effect.match(OFFER);
  return m && { what: m[1], amount: Number(m[2]) };
}

const TYPES = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];
/** The card types of this permanent as a filter: "artifact or creature". */
export const sharedTypes = (table: Table, card: TableCard): string => TYPES.filter((type) => infoOf(table, card).types.has(type)).join(" or ");

/** The opponent who searches in place of this player, because of a card like Opposition Agent. */
export const searchedBy = (table: Table, seat: Seat): Seat | null => livingOpponents(table, seat).find((other) => table.players[other].battlefield.some((id) => {
  const card = table.cards[id];
  return !card.faceDown && !card.phasedOut && infoOf(table, card).text.includes("while an opponent is searching their library, they exile each card they find. you may play those cards");
})) ?? null;

/** Whether the card found with Beseech the Mirror may be cast for nothing. */
export const castsFree = (table: Table, id: CardId, bargained: boolean | undefined): boolean => {
  const def = defOf(table, table.cards[id]);
  return bargained === true && def !== undefined && def.cmc <= 4 && !def.faces.every(isLandFace);
};
