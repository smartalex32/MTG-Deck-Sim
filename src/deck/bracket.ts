// Commander bracket estimate, from the rules Wizards published on December 14, 2026.
import type { CardData } from "../cards/types.ts";
import { rolesOf } from "../cards/classify.ts";
import { isPlayed } from "./model.ts";
import type { CardLookup, Deck } from "./types.ts";

export interface BracketEstimate {
  readonly bracket: 1 | 2 | 3 | 4 | 5;
  readonly name: string;
  /** Why it is not lower. */
  readonly reasons: readonly string[];
  readonly gameChangers: readonly string[];
  readonly fastMana: readonly string[];
  readonly extraTurns: readonly string[];
  readonly landDenial: readonly string[];
  readonly combos: readonly string[];
  /** For information: tutors no longer decide a bracket. */
  readonly tutors: readonly string[];
  /** Always show this next to the number. */
  readonly note: string;
}

export const BRACKET_NAMES = { 1: "Exhibition", 2: "Battlecruiser", 3: "Clash", 4: "High-Power", 5: "Unlimited" } as const;

const FAST_MANA = new Set([
  "Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith", "Lion's Eye Diamond",
  "Mana Vault", "Mishra's Workshop", "Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum",
]);

/** Land denial whose text the pattern below does not catch. */
const LAND_DENIAL = new Set([
  "Back to Basics", "Blood Moon", "Magus of the Moon", "Harbinger of the Seas", "Winter Orb", "Winter Moon", "Static Orb", "Stasis", "Rising Waters",
  "Hokori, Dust Drinker", "Contamination", "Infernal Darkness", "Hall of Gemstone", "Naked Singularity", "Ritual of Subdual", "Mana Breach", "Mana Vortex",
  "Sunder", "Upheaval", "Worldpurge", "Global Ruin", "Balance", "Restore Balance", "Cataclysm", "Tectonic Break", "Wildfire", "Burning of Xinye",
  "Destructive Force", "Death Cloud", "Pox", "Smokestack", "Choke", "Storm Cauldron", "Overburden", "Limited Resources", "Fall of the Thran", "Worldfire",
]);

const COMBOS: readonly (readonly [string, string])[] = [
  ["Thassa's Oracle", "Demonic Consultation"],
  ["Thassa's Oracle", "Tainted Pact"],
  ["Laboratory Maniac", "Demonic Consultation"],
  ["Exquisite Blood", "Sanguine Bond"],
  ["Exquisite Blood", "Vito, Thorn of the Dusk Rose"],
  ["Isochron Scepter", "Dramatic Reversal"],
  ["Kiki-Jiki, Mirror Breaker", "Zealous Conscripts"],
  ["Kiki-Jiki, Mirror Breaker", "Felidar Guardian"],
  ["Splinter Twin", "Deceiver Exarch"],
  ["Splinter Twin", "Pestermite"],
  ["Walking Ballista", "Heliod, Sun-Crowned"],
  ["Mikaeus, the Unhallowed", "Triskelion"],
  ["Dualcaster Mage", "Twinflame"],
  ["Dualcaster Mage", "Heat Shimmer"],
  ["Painter's Servant", "Grindstone"],
  ["Helm of Obedience", "Rest in Peace"],
  ["Basalt Monolith", "Rings of Brighthearth"],
  ["Food Chain", "Eternal Scourge"],
  ["Peregrine Drake", "Deadeye Navigator"],
  ["Underworld Breach", "Brain Freeze"],
  ["Bloodchief Ascension", "Mindcrank"],
  ["Time Sieve", "Thopter Assembly"],
];

const textOf = (card: CardData) => card.faces.map((face) => face.oracleText).join("\n");
const deniesLands = (card: CardData) =>
  LAND_DENIAL.has(card.name) || /destroy all (?:[\w-]+,? )*?(?:lands|islands|plains|forests|swamps|mountains)|each player sacrifices [^.]*lands/i.test(textOf(card));

const count = (names: readonly string[], noun: string) => `${names.length} ${noun}${names.length === 1 ? "" : "s"}`;

export function estimateBracket(deck: Deck, lookup: CardLookup): BracketEstimate {
  const cards = [...new Map(deck.entries.filter((entry) => isPlayed(deck, entry)).flatMap((entry) => {
    const card = lookup(entry);
    return card ? [[card.oracleId, card] as const] : [];
  })).values()];
  const pick = (test: (card: CardData) => boolean) => cards.filter(test).map((card) => card.name);
  const names = new Set(cards.map((card) => card.name));
  const gameChangers = pick((card) => card.gameChanger);
  const fastMana = pick((card) => FAST_MANA.has(card.name));
  const extraTurns = pick((card) => /takes? (?:an|two|that many) extra turns?/i.test(textOf(card)));
  const landDenial = pick(deniesLands);
  const combos = COMBOS.filter(([a, b]) => names.has(a) && names.has(b)).map(([a, b]) => `${a} + ${b}`);

  const reasons: string[] = [];
  let bracket: BracketEstimate["bracket"] = 2;
  const raise = (to: BracketEstimate["bracket"], reason: string) => {
    reasons.push(reason);
    if (to > bracket) bracket = to;
  };
  if (gameChangers.length) raise(gameChangers.length > 6 ? 5 : gameChangers.length > 3 ? 4 : 3, count(gameChangers, "Game Changer"));
  if (fastMana.length) raise(fastMana.length > 3 ? 5 : 4, `${count(fastMana, "fast mana Game Changer")}`);
  if (extraTurns.length > 1) raise(4, count(extraTurns, "extra turn card"));
  if (combos.length) raise(4, `Two-card combo: ${combos.join(", ")}`);
  if (landDenial.length) raise(5, `Mass land denial: ${landDenial.join(", ")}`);
  if (!reasons.length) reasons.push("No Game Changers, land denial, extra turn chains or known two-card combos");

  return {
    bracket,
    name: BRACKET_NAMES[bracket],
    reasons,
    gameChangers,
    fastMana,
    extraTurns,
    landDenial,
    combos,
    tutors: pick((card) => rolesOf(card).includes("Tutor")),
    note: "Estimate from the card list. How the deck plays is for you to judge: a themed deck can be bracket 1, a very fast one higher.",
  };
}
