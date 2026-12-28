import type { CardData } from "../cards/types.ts";
import type { FormatId } from "./types.ts";

const text = (card: CardData) => card.faces.map((face) => face.oracleText).join("\n");
const frontType = (card: CardData) => card.faces[0]!.typeLine;
const isBackground = (card: CardData) => /\bBackground\b/.test(frontType(card));

/** Whether the rules let this card lead a deck. Banned cards still count: checkDeck reports those. */
export function canBeCommander(card: CardData, format: FormatId = "commander"): boolean {
  const type = frontType(card);
  if (format === "oathbreaker") return /\bPlaneswalker\b/.test(type) || /\b(Instant|Sorcery)\b/.test(type);
  if (format === "paupercommander") return card.rarity === "uncommon" && (/\bCreature\b/.test(type) || isBackground(card));
  if (isBackground(card) || /can be your commander/.test(text(card))) return true;
  if (!/\bLegendary\b/.test(type)) return false;
  if (/\bCreature\b/.test(type)) return true;
  if (format === "brawl" && /\bPlaneswalker\b/.test(type)) return true;
  // Vehicles and Spacecraft count when they have a printed power and toughness.
  if (/\b(Vehicle|Spacecraft)\b/.test(type)) return card.faces[0]!.power !== undefined;
  // Grist is a creature everywhere but on the battlefield.
  return /isn't on the battlefield, it's a [^.]*creature/.test(text(card));
}

type Pairing = { readonly kind: "partner" | "background" | "companion" } | { readonly kind: "with"; readonly name: string } | { readonly kind: "group"; readonly name: string };

function pairings(card: CardData): Pairing[] {
  const found: Pairing[] = [];
  for (const raw of text(card).split("\n")) {
    const line = raw.replace(/\s*\(.*$/, "").trim();
    const named = /^Partner with (.+)$/.exec(line);
    const group = /^Partner—(.+)$/.exec(line);
    if (line === "Partner") found.push({ kind: "partner" });
    else if (named) found.push({ kind: "with", name: named[1]! });
    else if (group) found.push({ kind: "group", name: group[1]! });
    else if (/^Choose a Background$/i.test(line)) found.push({ kind: "background" });
    else if (/^Doctor's companion$/i.test(line)) found.push({ kind: "companion" });
  }
  return found;
}

function allows(a: CardData, b: CardData): boolean {
  const other = pairings(b);
  return pairings(a).some((pairing) => {
    if (pairing.kind === "with") return pairing.name === b.name;
    if (pairing.kind === "background") return isBackground(b);
    if (pairing.kind === "companion") return /^Legendary Creature — Time Lord Doctor$/.test(frontType(b));
    if (pairing.kind === "group") return other.some((match) => match.kind === "group" && match.name === pairing.name);
    return other.some((match) => match.kind === "partner");
  });
}

/** Whether two cards may be commanders together. */
export function canPair(a: CardData, b: CardData, format: FormatId = "commander"): boolean {
  if (a.oracleId === b.oracleId) return false;
  if (format === "oathbreaker") {
    const walkers = [a, b].filter((card) => /\bPlaneswalker\b/.test(frontType(card)));
    return walkers.length === 1 && [a, b].some((card) => /\b(Instant|Sorcery)\b/.test(frontType(card)));
  }
  return allows(a, b) || allows(b, a);
}
