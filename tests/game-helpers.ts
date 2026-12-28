// Small offline decks and table shortcuts for the game tests.
import type { CardData, CardFace, Color, RelatedToken } from "../src/cards/types.ts";
import type { GameDeckCopy } from "../src/deck/types.ts";
import { applyInPlace, createGame } from "../src/game/engine.ts";
import { newCard } from "../src/game/state.ts";
import type { Action, GameCard, GameState, PresetId, Seat, TableRules, Zone } from "../src/game/types.ts";

export interface Spec {
  name: string;
  cost?: string;
  type: string;
  text?: string;
  pt?: string;
  loyalty?: string;
  keywords?: string[];
  tokens?: RelatedToken[];
  layout?: string;
  back?: Omit<Spec, "back">;
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const colorsIn = (cost: string) => [...new Set(cost.match(/[WUBRG]/g) ?? [])] as Color[];

export function card(spec: Spec): CardData {
  const face = (s: Omit<Spec, "back">): CardFace => {
    const [power, toughness] = s.pt?.split("/") ?? [];
    return { name: s.name, manaCost: s.cost ?? "", typeLine: s.type, oracleText: s.text ?? "", colors: colorsIn(s.cost ?? ""), image: "", imageSmall: "", art: "", ...(s.pt && { power, toughness }), ...(s.loyalty && { loyalty: s.loyalty }) };
  };
  const faces = spec.back ? [face(spec), face(spec.back)] : [face(spec)];
  const cost = spec.cost ?? "";
  const cmc = [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, [, s]) => n + (s === "X" ? 0 : Number(s) || 1), 0);
  return {
    id: slug(spec.name), oracleId: `o-${slug(spec.name)}`, name: spec.back ? `${spec.name} // ${spec.back.name}` : spec.name, layout: spec.layout ?? (spec.back ? "modal_dfc" : "normal"),
    faces, cmc, colors: colorsIn(cost), colorIdentity: colorsIn(cost), producedMana: [], keywords: spec.keywords ?? [], legalities: {}, set: "tst", setName: "Test", collectorNumber: "1",
    releasedAt: "2026-01-01", rarity: "common", artist: "", finishes: ["nonfoil"], prices: { usd: null, usdFoil: null, eur: null, tix: null }, gameChanger: false, edhrecRank: null, tokens: spec.tokens ?? [],
  };
}

const basic = (name: string, symbol: string) => card({ name, type: `Basic Land — ${name}`, text: `({T}: Add {${symbol}}.)` });
export const C = {
  plains: basic("Plains", "W"), island: basic("Island", "U"), swamp: basic("Swamp", "B"), mountain: basic("Mountain", "R"), forest: basic("Forest", "G"),
  gate: card({ name: "Izzet Guildgate", type: "Land — Gate", text: "This land enters tapped.\n{T}: Add {U} or {R}." }),
  temple: card({ name: "Temple of Triumph", type: "Land", text: "Temple of Triumph enters the battlefield tapped.\nWhen Temple of Triumph enters the battlefield, scry 1.\n{T}: Add {R} or {W}." }),
  shock: card({ name: "Steam Vents", type: "Land — Island Mountain", text: "({T}: Add {U} or {R}.)\nAs Steam Vents enters, you may pay 2 life. If you don't, it enters tapped." }),
  tower: card({ name: "Command Tower", type: "Land", text: "{T}: Add one mana of any color in your commander's color identity." }),
  confluence: card({ name: "Mana Confluence", type: "Land", text: "{T}, Pay 1 life: Add one mana of any color." }),
  solRing: card({ name: "Sol Ring", cost: "{1}", type: "Artifact", text: "{T}: Add {C}{C}." }),
  signet: card({ name: "Dimir Signet", cost: "{2}", type: "Artifact", text: "{1}, {T}: Add {U}{B}." }),
  elf: card({ name: "Llanowar Elves", cost: "{G}", type: "Creature — Elf Druid", text: "{T}: Add {G}.", pt: "1/1" }),
  bear: card({ name: "Grizzly Bears", cost: "{1}{G}", type: "Creature — Bear", pt: "2/2" }),
  centaur: card({ name: "Centaur Courser", cost: "{2}{G}", type: "Creature — Centaur Warrior", pt: "3/3" }),
  spider: card({ name: "Giant Spider", cost: "{3}{G}", type: "Creature — Spider", text: "Reach (This creature can block creatures with flying.)", pt: "2/4", keywords: ["Reach"] }),
  wurm: card({ name: "Colossal Dreadmaw", cost: "{4}{G}{G}", type: "Creature — Dinosaur", text: "Trample", pt: "6/6", keywords: ["Trample"] }),
  growth: card({ name: "Rampant Growth", cost: "{1}{G}", type: "Sorcery", text: "Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle." }),
  cultivate: card({ name: "Cultivate", cost: "{2}{G}", type: "Sorcery", text: "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle." }),
  goblin: card({ name: "Goblin Piker", cost: "{1}{R}", type: "Creature — Goblin Warrior", pt: "2/1" }),
  hasty: card({ name: "Raging Goblin", cost: "{R}", type: "Creature — Goblin Berserker", text: "Haste", pt: "1/1", keywords: ["Haste"] }),
  chieftain: card({ name: "Goblin Chieftain", cost: "{1}{R}{R}", type: "Creature — Goblin", text: "Haste\nOther Goblin creatures you control get +1/+1 and have haste.", pt: "2/2", keywords: ["Haste"] }),
  bolt: card({ name: "Lightning Bolt", cost: "{R}", type: "Instant", text: "Lightning Bolt deals 3 damage to any target." }),
  fireball: card({ name: "Blaze", cost: "{X}{R}", type: "Sorcery", text: "Blaze deals X damage to any target." }),
  fodder: card({ name: "Dragon Fodder", cost: "{1}{R}", type: "Sorcery", text: "Create two 1/1 red Goblin creature tokens.", tokens: [{ id: "goblin-token-id", name: "Goblin", typeLine: "Token Creature — Goblin" }] }),
  angel: card({ name: "Serra Angel", cost: "{3}{W}{W}", type: "Creature — Angel", text: "Flying, vigilance", pt: "4/4", keywords: ["Flying", "Vigilance"] }),
  knight: card({ name: "White Knight", cost: "{W}{W}", type: "Creature — Human Knight", text: "First strike\nProtection from black", pt: "2/2", keywords: ["First strike", "Protection"] }),
  anthem: card({ name: "Glorious Anthem", cost: "{1}{W}{W}", type: "Enchantment", text: "Creatures you control get +1/+1." }),
  pacifism: card({ name: "Pacifism", cost: "{1}{W}", type: "Enchantment — Aura", text: "Enchant creature\nEnchanted creature can't attack or block." }),
  wrath: card({ name: "Day of Judgment", cost: "{2}{W}{W}", type: "Sorcery", text: "Destroy all creatures." }),
  greaves: card({ name: "Bonesplitter", cost: "{1}", type: "Artifact — Equipment", text: "Equipped creature gets +2/+0.\nEquip {1}" }),
  divination: card({ name: "Divination", cost: "{2}{U}", type: "Sorcery", text: "Draw two cards." }),
  counterspell: card({ name: "Counterspell", cost: "{U}{U}", type: "Instant", text: "Counter target spell." }),
  drake: card({ name: "Wind Drake", cost: "{2}{U}", type: "Creature — Drake", text: "Flying", pt: "2/2", keywords: ["Flying"] }),
  sage: card({ name: "Elvish Visionary", cost: "{1}{G}", type: "Creature — Elf Shaman", text: "When this creature enters, draw a card.", pt: "1/1" }),
  doomBlade: card({ name: "Doom Blade", cost: "{1}{B}", type: "Instant", text: "Destroy target nonblack creature." }),
  rats: card({ name: "Typhoid Rats", cost: "{B}", type: "Creature — Rat", text: "Deathtouch", pt: "1/1", keywords: ["Deathtouch"] }),
  vampire: card({ name: "Vampire Nighthawk", cost: "{1}{B}{B}", type: "Creature — Vampire Shaman", text: "Flying, deathtouch, lifelink", pt: "2/3", keywords: ["Flying", "Deathtouch", "Lifelink"] }),
  arena: card({ name: "Phyrexian Arena", cost: "{1}{B}{B}", type: "Enchantment", text: "At the beginning of your upkeep, you draw a card and you lose 1 life." }),
  boar: card({ name: "Boggart Brute", cost: "{2}{R}", type: "Creature — Goblin Warrior", text: "Menace", pt: "3/2", keywords: ["Menace"] }),
  morph: card({ name: "Secret Morph", cost: "{4}{U}", type: "Creature — Illusion", text: "Morph {2}{U}", pt: "5/5" }),
  walker: card({ name: "Jace, Card Drawer", cost: "{2}{U}{U}", type: "Legendary Planeswalker — Jace", text: "+1: Draw a card.\n−3: Return target creature to its owner's hand.", loyalty: "3" }),
  hydra: card({ name: "Test Hydra", cost: "{X}{G}", type: "Creature — Hydra", text: "This creature enters with X +1/+1 counters on it.", pt: "0/0" }),
  mdfc: card({ name: "Shatterskull Smashing", cost: "{X}{R}{R}", type: "Sorcery", text: "Shatterskull Smashing deals X damage to target creature.", back: { name: "Shatterskull, the Hammer Pass", type: "Land", text: "{T}: Add {R}." } }),
  rhys: card({ name: "Rhys, Test Commander", cost: "{2}{G}{W}", type: "Legendary Creature — Elf Warrior", text: "Vigilance", pt: "4/4", keywords: ["Vigilance"] }),
  krenko: card({ name: "Krenko, Test Boss", cost: "{2}{R}{R}", type: "Legendary Creature — Goblin Warrior", text: "Haste", pt: "3/3", keywords: ["Haste"] }),
  drana: card({ name: "Drana, Test Tyrant", cost: "{3}{B}{B}", type: "Legendary Creature — Vampire", text: "Flying", pt: "4/4", keywords: ["Flying"] }),
  talrand: card({ name: "Talrand, Test Wizard", cost: "{2}{U}{U}", type: "Legendary Creature — Merfolk Wizard", text: "Flying", pt: "2/2", keywords: ["Flying"] }),
};

type List = readonly (readonly [CardData, number])[];
export function deck(name: string, main: List, commanders: readonly CardData[] = []): GameDeckCopy {
  const entries = (list: List) => list.map(([data, qty]) => ({ card: data, qty }));
  return { deckId: slug(name), name, format: "casual", capturedAt: "2026-01-01T00:00:00Z", commanders: commanders.map((data) => ({ card: data, qty: 1 })), main: entries(main), side: [], warnings: [] };
}

const RED: List = [[C.mountain, 22], [C.hasty, 4], [C.goblin, 8], [C.chieftain, 4], [C.boar, 6], [C.bolt, 4], [C.fireball, 4], [C.fodder, 4], [C.greaves, 4]];
const GREEN: List = [[C.forest, 23], [C.elf, 4], [C.bear, 6], [C.sage, 4], [C.centaur, 7], [C.spider, 4], [C.wurm, 5], [C.growth, 4], [C.cultivate, 3]];
const WHITE: List = [[C.plains, 24], [C.knight, 8], [C.angel, 8], [C.anthem, 4], [C.pacifism, 6], [C.wrath, 2], [C.greaves, 4], [C.solRing, 4]];
const BLACK: List = [[C.swamp, 24], [C.rats, 8], [C.vampire, 8], [C.doomBlade, 8], [C.arena, 4], [C.solRing, 4], [C.greaves, 4]];
const BLUE: List = [[C.island, 24], [C.drake, 12], [C.counterspell, 6], [C.divination, 8], [C.walker, 4], [C.solRing, 6]];
export const DUEL_DECKS = [deck("Red", RED), deck("Green", GREEN), deck("White", WHITE), deck("Black", BLACK), deck("Blue", BLUE)];

const big = (list: List): List => list.map(([data, qty]) => [data, Math.round((qty * 99) / 60)] as const);
export const COMMANDER_DECKS = [
  deck("Krenko", big(RED), [C.krenko]),
  deck("Rhys", [...big(GREEN).filter(([data]) => data !== C.bear), [C.plains, 6], [C.angel, 4]], [C.rhys]),
  deck("Drana", big(BLACK), [C.drana]), deck("Talrand", big(BLUE), [C.talrand]), deck("White", big(WHITE)), deck("Krenko two", big(RED), [C.krenko]),
];

/** A running game with seat 0 active in its first main phase and an empty board. */
export function table(preset: PresetId = "duel", options: { seats?: number; rules?: Partial<TableRules>; kinds?: ("human" | "bot")[]; decks?: GameDeckCopy[]; seed?: number } = {}): GameState {
  const count = options.seats ?? { duel: 2, ffa: 4, "2hg": 4, "3hg": 6, pinnacle: 5 }[preset];
  const names = ["Ann", "Bob", "Cid", "Dee", "Eve", "Fay"];
  for (let seed = options.seed ?? 1; ; seed++) {
    const state = createGame({
      id: "t", preset, seed, organizer: 0, rules: { consent: "trust", ...options.rules },
      players: Array.from({ length: count }, (_, i) => ({ name: names[i], kind: options.kinds?.[i] ?? "human", deck: options.decks?.[i] ?? (preset === "duel" ? DUEL_DECKS : COMMANDER_DECKS)[i % 5] })),
    });
    if (state.active !== 0) continue;
    for (let seat = 0; seat < count; seat++) must(state, seat, { type: "keep", bottom: [] });
    return state;
  }
}

/** Applies in place and throws when refused. */
export function must(state: GameState, seat: Seat, action: Action): GameState {
  const result = applyInPlace(state, seat, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return state;
}

export function refused(state: GameState, seat: Seat, action: unknown): string {
  const result = applyInPlace(state, seat, action as Action);
  if (result.ok) throw new Error("expected a refusal");
  return result.error;
}

/** Puts a card straight into a zone, ready to use. */
export function put(state: GameState, seat: Seat, data: CardData, zone: Exclude<Zone, "stack"> = "battlefield", more: Partial<GameCard> = {}): GameCard {
  state.defs[data.id] ??= data;
  const made = newCard(state, data.id, seat, zone, { sinceTurn: -1, order: state.players[seat].battlefield.length, ...more });
  state.players[seat][zone].push(made.id);
  return made;
}

export const lands = (state: GameState, seat: Seat, data: CardData, count: number): GameCard[] => Array.from({ length: count }, () => put(state, seat, data));

/** Fails unless every card is in exactly one zone and all references hold. */
export function checkInvariants(state: GameState): void {
  const seen = new Map<string, string>();
  const visit = (id: string, zone: Zone, seat: Seat) => {
    if (seen.has(id)) throw new Error(`${id} is in ${seen.get(id)} and ${zone}`);
    seen.set(id, zone);
    const c = state.cards[id];
    if (!c || c.id !== id) throw new Error(`${zone} lists unknown card ${id}`);
    if (c.zone !== zone) throw new Error(`${id} says ${c.zone}, listed in ${zone}`);
    if ((zone === "battlefield" ? c.controller : c.owner) !== seat && zone !== "stack") throw new Error(`${id} is in the wrong ${zone}`);
    if (c.isToken && zone !== "battlefield" && zone !== "stack") throw new Error(`token in ${zone}`);
    if (!state.defs[c.defId]) throw new Error(`no definition for ${id}`);
    if (c.attachedTo && state.cards[c.attachedTo]?.zone !== "battlefield") throw new Error(`${id} hangs from nothing`);
    for (const value of [c.damage, c.pumpP, c.pumpT, ...Object.values(c.counters)]) if (!Number.isSafeInteger(value)) throw new Error(`bad number on ${id}`);
  };
  for (const p of state.players) {
    for (const zone of ["library", "hand", "graveyard", "exile", "command", "battlefield"] as const) for (const id of p[zone]) visit(id, zone, p.seat);
    for (const value of [p.life, p.poison, ...Object.values(p.mana), ...Object.values(p.counters), ...Object.values(p.commanderDamage)]) if (!Number.isSafeInteger(value)) throw new Error(`bad total for ${p.name}`);
  }
  for (const item of state.stack) if (item.kind === "spell") visit(item.cardId!, "stack", item.controller);
  if (seen.size !== Object.keys(state.cards).length) throw new Error(`${Object.keys(state.cards).length - seen.size} cards are in no zone`);
}
