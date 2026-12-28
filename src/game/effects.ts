// Turns common rules text into structured effects, then into ordinary table actions.
// Quick chips and bots share it. Text it does not know ends up in `unknown`.
import type { Color, ManaKind } from "../cards/types.ts";
import { livingOpponents } from "./presets.ts";
import { battlefield } from "./table.ts";
import type { Table } from "./table.ts";
import { faceInfo, matchesFilter, normalize, parseFilter, readNumber, selfNames } from "./text.ts";
import type { CardFilter, Moment } from "./text.ts";
import type { Action, CardDef, CardId, Seat, TargetRef } from "./types.ts";

export type Who = "you" | "target" | "targetOpponent" | "each" | "opponents";

export type Effect =
  | { readonly kind: "draw" | "mill" | "discard"; readonly who: Who; readonly n: number }
  | { readonly kind: "life"; readonly who: Who; readonly n: number }
  /** `what`: creatures it may hit; `who`: players it may hit. */
  | { readonly kind: "damage"; readonly n: number; readonly what: CardFilter | null; readonly who: Who | null; readonly all: boolean }
  | { readonly kind: "destroy" | "exile" | "bounce" | "tap" | "untap" | "steal"; readonly what: CardFilter; readonly all: boolean }
  | { readonly kind: "return"; readonly what: CardFilter; readonly to: "hand" | "battlefield"; readonly tapped: boolean }
  | { readonly kind: "counters"; readonly n: number; readonly name: string; readonly on: "self" | "target" | "all"; readonly what: CardFilter | null }
  | { readonly kind: "pump"; readonly power: number; readonly toughness: number; readonly on: "self" | "target" | "all"; readonly what: CardFilter | null }
  | { readonly kind: "token"; readonly n: number; readonly tapped: boolean; readonly token: TokenSpec }
  /** `rest`: where any card after the first goes, for Cultivate. */
  | { readonly kind: "search"; readonly n: number; readonly what: CardFilter; readonly to: "hand" | "battlefield" | "library"; readonly tapped: boolean; readonly rest: "hand" | null }
  | { readonly kind: "scry" | "surveil"; readonly n: number }
  | { readonly kind: "shuffle" | "proliferate" }
  | { readonly kind: "counterSpell"; readonly what: CardFilter }
  | { readonly kind: "mana"; readonly mana: readonly ManaKind[] };

export interface TokenSpec {
  readonly name: string;
  readonly typeLine: string;
  readonly power?: string;
  readonly toughness?: string;
  readonly colors: readonly Color[];
  readonly text: string;
}

export interface Mode {
  readonly effects: readonly Effect[];
  /** Understood, but only under a condition or for a price a player has to judge. */
  readonly conditional: readonly Effect[];
  /** Sentences nobody but a player can carry out. */
  readonly unknown: readonly string[];
}

export interface ParsedText {
  /** One entry, or one per bullet of "Choose one". */
  readonly modes: readonly Mode[];
  /** Bullets to choose. */
  readonly choose: number;
}

const N = "(a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\\d+)";
const SUBJECT = "(?:(you|target player|target opponent|each player|each opponent) )?";
const WHO: Readonly<Record<string, Who>> = { you: "you", "target player": "target", "target opponent": "targetOpponent", "each player": "each", "each opponent": "opponents" };
const CLAUSE_BREAK = /(?:, then |, and | and |, )(?=(?:then )?(?:you |draws? |creates? |gains? (?!control)|loses? |puts? |each |scry |surveil |mills? |shuffle|destroy |exile |it (?:deals|gets) |target |~ |deals |discards? |untap |tap |proliferate))/;
const COUNTED = new RegExp(`^${SUBJECT}(draw|mill|discard)s? ${N} (?:additional )?cards?$`);
const DISCARD_HAND = new RegExp(`^${SUBJECT}discards? (?:your|their) hands?$`);
const LIFE = new RegExp(`^${SUBJECT}(gain|lose)s? ${N} life$`);
const DAMAGE = new RegExp(`^(?:~ |it )?deals ${N} damage to (.+)$`);
const TOKEN = new RegExp(`^(?:you )?create ${N} (tapped )?(.+?) tokens?(?: (?:with|that) (.*))?$`);
const SEARCH = new RegExp(`^search your library for (?:up to )?${N} (.*?)cards?(?: with (mana value \\d+ or less))?(?:, |,? and |$)(.*)$`);
const COUNTERS = new RegExp(`^put ${N} ([+-]\\d/[+-]\\d|[a-z ]+?) counters? on (.+)$`);
const PUMP = /^(.+?) gets? ([+-](?:\d+|x))\/([+-](?:\d+|x))(?: and gains? [^.]+)? until end of turn$/;
const REANIMATE = /^(?:return|put) (?:up to one )?target (.*?)cards? from (?:your|a) graveyard (?:in|on)?to (?:your (hand)|the battlefield)( tapped)?(?: under your control)?$/;
const COLOR: Readonly<Record<string, Color>> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
/** Harmless riders that need no action at the table. */
const RIDER = /^(?:it|they|that creature|those creatures) can't be regenerated$|^activate |^spend this mana only|^this (?:ability|spell) /;

/** `n` of "discard your hand". */
export const WHOLE_HAND = 99;

const signed = (value: string, x: number) => (value.endsWith("x") ? (value[0] === "-" ? -x : x) : Number(value));

/** Reads "target creature", "each opponent", "all artifacts": single choice or everything. */
function readTarget(phrase: string): { what: CardFilter; all: boolean } | null {
  if (/^(?:[a-z-]+ )*spells?$/.test(phrase)) return null; // on the stack, not a permanent
  const m = phrase.match(/^(?:up to one )?(another target|target|all other|all|each other|each) (.+)$/);
  const what = m && parseFilter(m[1].includes("other") ? `other ${m[2]}` : m[2]);
  return what ? { what, all: /^(?:all|each)/.test(m[1]) } : null;
}

function readClause(clause: string, x: number, lastWho: Who): Effect | "rider" | null {
  let m: RegExpMatchArray | null;
  if ((m = clause.match(COUNTED))) return { kind: m[2] as "draw", who: m[1] ? WHO[m[1]] : lastWho, n: readNumber(m[3], x) };
  if ((m = clause.match(DISCARD_HAND))) return { kind: "discard", who: m[1] ? WHO[m[1]] : lastWho, n: WHOLE_HAND };
  if ((m = clause.match(LIFE))) return { kind: "life", who: m[1] ? WHO[m[1]] : lastWho, n: readNumber(m[3], x) * (m[2] === "gain" ? 1 : -1) };
  if ((m = clause.match(DAMAGE))) {
    const n = readNumber(m[1], x);
    if (m[2] === "any target") return { kind: "damage", n, what: parseFilter("creature or planeswalker"), who: "target", all: false };
    const who = WHO[m[2]];
    if (who) return { kind: "damage", n, what: null, who, all: who === "each" || who === "opponents" };
    const playerOr = m[2].match(/^target (?:(creature|planeswalker) or player|(player|opponent) or planeswalker)$/);
    if (playerOr) return { kind: "damage", n, what: parseFilter(playerOr[1] ?? "planeswalker"), who: playerOr[2] === "opponent" ? "targetOpponent" : "target", all: false };
    if (m[2] === "each creature and each player") return { kind: "damage", n, what: parseFilter("creature"), who: "each", all: true };
    const target = readTarget(m[2]);
    return target && { kind: "damage", n, ...target, who: null };
  }
  if ((m = clause.match(/^(destroy|exile|tap|untap) (.+)$/))) {
    const target = readTarget(m[2]);
    return target && { kind: m[1] as "destroy", ...target };
  }
  if ((m = clause.match(REANIMATE))) {
    const what = parseFilter(m[1] || "card");
    return what && { kind: "return", what, to: m[2] ? "hand" : "battlefield", tapped: Boolean(m[3]) };
  }
  if ((m = clause.match(/^return (.+) to (?:its owner's hand|their owners' hands?)$/))) {
    const target = readTarget(m[1]);
    return target && { kind: "bounce", ...target };
  }
  if ((m = clause.match(/^gain control of (target .+)$/))) {
    const target = readTarget(m[1]);
    return target && { kind: "steal", ...target };
  }
  if ((m = clause.match(COUNTERS))) {
    const base = { kind: "counters" as const, n: readNumber(m[1], x), name: m[2] };
    if (m[3] === "~" || m[3] === "it") return { ...base, on: "self", what: null };
    const target = readTarget(m[3]);
    return target && { ...base, on: target.all ? "all" : "target", what: target.what };
  }
  if ((m = clause.match(PUMP))) {
    const base = { kind: "pump" as const, power: signed(m[2], x), toughness: signed(m[3], x) };
    if (m[1] === "~" || m[1] === "it") return { ...base, on: "self", what: null };
    const target = readTarget(m[1]);
    if (target) return { ...base, on: target.all ? "all" : "target", what: target.what };
    const group = parseFilter(m[1]);
    return group && { ...base, on: "all", what: group };
  }
  if ((m = clause.match(TOKEN))) {
    const token = readToken(m[3], m[4] ?? "", x);
    return token && { kind: "token", n: readNumber(m[1], x), tapped: Boolean(m[2]), token };
  }
  if ((m = clause.match(/^(scry|surveil) (\d+|x)$/))) return { kind: m[1] as "scry", n: readNumber(m[2], x) };
  if (/^shuffle(?: your library)?$/.test(clause)) return { kind: "shuffle" };
  if (clause === "proliferate") return { kind: "proliferate" };
  if ((m = clause.match(/^counter target (.*?)spell$/))) {
    const what = parseFilter(m[1] || "spell");
    return what && { kind: "counterSpell", what };
  }
  if ((m = clause.match(/^add ((?:\{[wubrgc]\})+)$/))) return { kind: "mana", mana: [...m[1].toUpperCase().matchAll(/\{(.)\}/g)].map((s) => s[1] as ManaKind) };
  return RIDER.test(clause) ? "rider" : null;
}

function readSearch(sentence: string, x: number): Effect | null {
  const m = sentence.match(SEARCH);
  const what = m && parseFilter(`${m[2] || "card"}${m[3] ? ` with ${m[3]}` : ""}`);
  if (!m || !what) return null;
  const rest = m[4];
  const place = rest.match(/put (?:it|them|that card|those cards|one)(?: onto the (battlefield)( tapped)?| into your (hand))/);
  if (!place && !/on top/.test(rest)) return null;
  return {
    kind: "search", n: readNumber(m[1], x), what, to: !place ? "library" : place[1] ? "battlefield" : "hand",
    tapped: Boolean(place?.[2]), rest: /the other into your hand/.test(rest) ? "hand" : null,
  };
}

const NAMED_TOKENS: Readonly<Record<string, string>> = {
  treasure: "{T}, Sacrifice this artifact: Add one mana of any color.",
  gold: "Sacrifice this artifact: Add one mana of any color.",
  food: "{2}, {T}, Sacrifice this artifact: You gain 3 life.",
  clue: "{2}, Sacrifice this artifact: Draw a card.",
  blood: "{1}, {T}, Discard a card, Sacrifice this artifact: Draw a card.",
  map: "{1}, {T}, Sacrifice this artifact: Target creature you control explores. Activate only as a sorcery.",
};
const capital = (word: string) => word.replace(/^[a-z]/, (c) => c.toUpperCase());

function readToken(description: string, abilities: string, x: number): TokenSpec | null {
  const known = NAMED_TOKENS[description];
  if (known) return { name: capital(description), typeLine: `Token Artifact — ${capital(description)}`, colors: [], text: known };
  const m = description.match(/^(?:legendary )?(\d+|x)\/(\d+|x) (.+?) ((?:artifact |enchantment |land )?creature)$/);
  if (!m) return null;
  const words = m[3].split(" ").filter((word) => word !== "and" && word !== "colorless");
  const colors = words.flatMap((word) => COLOR[word] ?? []);
  const name = words.filter((word) => !COLOR[word]).map(capital).join(" ");
  if (!name) return null;
  const size = (value: string) => String(readNumber(value, x));
  return {
    name, colors, power: size(m[1]), toughness: size(m[2]),
    typeLine: `Token ${m[4].split(" ").map(capital).join(" ")} — ${name}`, text: capital(abilities.replace(/ and /g, ", ")),
  };
}

const CONDITION = /^(?:if|when|whenever|for each|at the beginning|otherwise|unless|until)\b|\bif\b/;
const SOMEBODY = /^(?:its|their|that|the|those|an?) (?:[a-z']+ )*?(?:controllers?|owners?|players?|opponents?)\b/;

function readMode(text: string, x: number): Mode {
  const effects: Effect[] = [];
  const conditional: Effect[] = [];
  const unknown: string[] = [];
  for (const raw of text.replace(/ ?"[^"]*"/g, "").split(/\.\s*|\n/)) {
    const trimmed = raw.trim();
    const sentence = trimmed.replace(/^(?:then |you may |(?:if|when) you do, )+/, "")
      // Abilities gained for the turn are left to the players; the size counts.
      .replace(/( gets? [+-](?:\d+|x)\/[+-](?:\d+|x)) and gains? (?!control)[^.]+ until end of turn$/, "$1 until end of turn");
    if (!sentence) continue;
    // "If you do" is only safe when the part before it was understood.
    let sure = !(/^(?:if|when) you do, /.test(trimmed) && unknown.length > 0);
    // Who the next verb is about: "target player draws a card and loses 1 life". Null = somebody else.
    let who: Who | null = "you";
    const search = readSearch(sentence, x);
    if (search) { (sure ? effects : conditional).push(search); continue; }
    for (const part of sentence.split(CLAUSE_BREAK)) {
      const clause = part.trim().replace(/^(?:then |you may )+/, "");
      const effect = readClause(clause, x, who ?? "you");
      if (effect === "rider") continue;
      const subject = clause.match(/^(you|target player|target opponent|each player|each opponent) /)?.[1];
      if (effect === null) {
        unknown.push(clause);
        if (CONDITION.test(clause)) sure = false;
        who = subject ? WHO[subject] : SOMEBODY.test(clause) ? null : who;
        continue;
      }
      if (who === null && !subject && (effect.kind === "shuffle" || "who" in effect && effect.kind !== "damage")) { unknown.push(clause); continue; }
      // A search already ends with a shuffle.
      if (effect.kind === "shuffle" && effects.some((e) => e.kind === "search")) continue;
      if ("who" in effect && effect.who) who = effect.who;
      (sure ? effects : conditional).push(effect);
    }
  }
  return { effects, conditional, unknown };
}

const parseCache = new Map<string, ParsedText>();

/** `text` must be normalized (see text.ts): lowercase, with "~" for the card itself. */
export function parseEffects(text: string, x = 0): ParsedText {
  const key = `${x}|${text}`;
  let parsed = parseCache.get(key);
  if (!parsed) {
    const [head, ...bullets] = text.split(/\n?• ?/);
    const choose = bullets.length > 0 ? head.match(/choose (one|two|three)/)?.[1] : undefined;
    parsed = choose ? { modes: bullets.map((bullet) => readMode(bullet, x)), choose: readNumber(choose) } : { modes: [readMode(text, x)], choose: 1 };
    if (parseCache.size > 4000) parseCache.clear();
    parseCache.set(key, parsed);
  }
  return parsed;
}

/** The effect part of an ability: after the cost, or after the trigger condition. */
export function abilityEffect(text: string, def?: CardDef): string {
  const plain = normalize(text, def?.faces.flatMap((face) => selfNames(face.name)));
  if (/^(?:when|whenever|at the beginning of) /.test(plain)) return plain.slice(plain.indexOf(", ") + 2);
  const colon = plain.indexOf(": ");
  return colon < 0 ? plain : plain.slice(colon + 2);
}

/** What happens at this moment because of this face: its spell text, or its own trigger. */
export function effectText(def: CardDef, face: number, moment: "resolve" | Moment): string {
  const info = faceInfo(def.faces[face] ?? def.faces[0], def);
  if (moment !== "resolve") return info.triggers.filter((t) => t.moment === moment && (/^~/.test(t.event) || /^(?:your|each|the) /.test(t.event) || moment === "combat")).map((t) => t.effect).join("\n");
  if (!info.types.has("instant") && !info.types.has("sorcery")) return "";
  return info.lines.filter((line) => !/^(?:flashback|cycling|kicker|overload|escape|convoke|delve|storm|cascade|rebound|affinity|this spell costs|~ costs)\b/.test(line)).join("\n");
}

/* ---------- actions ---------- */

/** Fill-in marks inside a suggested action that still needs a choice. */
export const ANY_CARD = "";
export const ANY_SEAT = -1;

export interface EffectContext {
  readonly seat: Seat;
  readonly table?: Table;
  readonly targets?: readonly TargetRef[];
  readonly x?: number;
  /** The permanent or spell the text is on. */
  readonly cardId?: CardId | null;
  readonly face?: number;
  /** Ability text, when it is not the card's own spell text. */
  readonly text?: string;
}

export interface Suggestion {
  readonly label: string;
  /** Do them in order. When `needs` is set, replace ANY_CARD or ANY_SEAT first. */
  readonly actions: readonly Action[];
  readonly needs: "card" | "player" | "target" | null;
}

/** A complete token definition. Keeps the Scryfall id so its picture can be loaded. */
export function tokenDef(spec: TokenSpec, source?: CardDef): CardDef {
  const related = source?.tokens.find((token) => token.name.toLowerCase() === spec.name.toLowerCase());
  const id = related?.id ?? `made-${spec.name}-${spec.power ?? ""}-${spec.toughness ?? ""}-${spec.colors.join("")}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  return {
    id, oracleId: id, name: spec.name, layout: "token", cmc: 0, colors: spec.colors, colorIdentity: spec.colors, producedMana: [], keywords: [], tokens: [],
    faces: [{
      name: spec.name, manaCost: "", typeLine: related?.typeLine ?? spec.typeLine, oracleText: spec.text, colors: spec.colors, image: "", imageSmall: "", art: "",
      ...(spec.power !== undefined && { power: spec.power, toughness: spec.toughness }),
    }],
  };
}

function seatsFor(who: Who, ctx: EffectContext): Seat[] {
  const living = ctx.table?.players.filter((p) => !p.eliminated).map((p) => p.seat);
  if (who === "you") return [ctx.seat];
  if (who === "each") return living ?? [ctx.seat];
  if (who === "opponents") return ctx.table ? livingOpponents(ctx.table, ctx.seat) : [ANY_SEAT];
  const chosen = ctx.targets?.find((t) => t.kind === "seat");
  return [chosen ? chosen.seat : ANY_SEAT];
}

function cardsFor(what: CardFilter | null, all: boolean, ctx: EffectContext): CardId[] {
  if (!all) return [ctx.targets?.find((t) => t.kind === "card")?.id ?? ANY_CARD];
  if (!ctx.table || !what) return [];
  const table = ctx.table;
  return battlefield(table).filter((card) => matchesFilter(table, ctx.seat, card, what, ctx.cardId ?? undefined)).map((card) => card.id);
}

const DESTINATION = { destroy: "graveyard", exile: "exile", bounce: "hand" } as const;

/** The actions that carry out one effect. Searching, scrying and discarding only open the choice. */
export function effectActions(effect: Effect, ctx: EffectContext, source?: CardDef): Action[] {
  switch (effect.kind) {
    case "draw": {
      // Players draw their own cards; an open "target player" defaults to you.
      const seats = seatsFor(effect.who, ctx);
      return seats.includes(ctx.seat) || (effect.who === "target" && seats[0] === ANY_SEAT) ? [{ type: "draw", count: effect.n }] : [];
    }
    case "mill": return seatsFor(effect.who, ctx).map((seat) => ({ type: "mill", count: effect.n, seat }));
    case "discard": return [];
    case "life": return seatsFor(effect.who, ctx).map((seat) => ({ type: "life", seat, delta: effect.n }));
    case "damage": {
      const onCard = ctx.targets?.some((t) => t.kind === "card") || !effect.who;
      const cards = effect.what && (effect.all || onCard) ? cardsFor(effect.what, effect.all, ctx) : [];
      const seats = effect.who && (effect.all || !onCard) ? seatsFor(effect.who, ctx) : [];
      return [
        ...cards.map((card): Action => ({ type: "damageCard", card, amount: effect.n })),
        ...seats.map((seat): Action => ({ type: "life", seat, delta: -effect.n })),
      ];
    }
    case "destroy": case "exile": case "bounce": {
      const cards = cardsFor(effect.what, effect.all, ctx);
      return cards.length ? [{ type: "move", cards, to: DESTINATION[effect.kind] }] : [];
    }
    case "tap": case "untap": {
      const cards = cardsFor(effect.what, effect.all, ctx);
      return cards.length ? [{ type: "tap", cards, tapped: effect.kind === "tap" }] : [];
    }
    case "steal": return [{ type: "giveControl", card: cardsFor(effect.what, false, ctx)[0], to: ctx.seat }];
    case "return": return [{ type: "move", cards: cardsFor(effect.what, false, ctx), to: effect.to, ...(effect.tapped && { tapped: true }) }];
    case "counters": case "pump": {
      const cards = effect.on === "self" ? [ctx.cardId ?? ANY_CARD] : cardsFor(effect.what, effect.on === "all", ctx);
      return cards.map((card) => (effect.kind === "counters"
        ? { type: "counters", card, name: effect.name, delta: effect.n }
        : { type: "pump", card, power: effect.power, toughness: effect.toughness }));
    }
    case "token": return effect.n > 0 ? [{ type: "createToken", def: tokenDef(effect.token, source), count: effect.n, ...(effect.tapped && { tapped: true }) }] : [];
    case "search": return [{ type: "search", open: true }];
    case "scry": case "surveil": return [{ type: "lookTop", count: effect.n }];
    case "shuffle": return [{ type: "shuffle" }];
    case "mana": return effect.mana.map((color) => ({ type: "mana", color, delta: 1 }));
    case "counterSpell": return [{ type: "counterItem", item: ctx.targets?.find((t) => t.kind === "stack")?.id ?? ANY_CARD }];
    case "proliferate": return proliferate(ctx);
  }
}

function proliferate({ table, seat }: EffectContext): Action[] {
  if (!table) return [];
  return [
    ...table.players[seat].battlefield.flatMap((id) => Object.keys(table.cards[id].counters).filter((name) => !name.startsWith("-") && name !== "Stun").map((name): Action => ({ type: "counters", card: id, name, delta: 1 }))),
    ...livingOpponents(table, seat).filter((other) => table.players[other].poison > 0).map((other): Action => ({ type: "poison", seat: other, delta: 1 })),
  ];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const WHO_TEXT: Readonly<Record<Who, string>> = { you: "you", target: "target player", targetOpponent: "target opponent", each: "each player", opponents: "each opponent" };
const VERB = { destroy: "Destroy", exile: "Exile", bounce: "Return to hand", tap: "Tap", untap: "Untap" } as const;

export function effectLabel(effect: Effect): string {
  switch (effect.kind) {
    case "draw": case "mill": case "discard": {
      const verb = `${effect.kind} ${effect.kind === "discard" && effect.n === WHOLE_HAND ? "hand" : effect.n}`;
      return effect.who === "you" ? capital(verb) : `${capital(WHO_TEXT[effect.who])}: ${verb}`;
    }
    case "life": {
      const verb = `${effect.n < 0 ? "lose" : "gain"} ${Math.abs(effect.n)} life`;
      return effect.who === "you" ? capital(verb) : `${capital(WHO_TEXT[effect.who])}: ${verb}`;
    }
    case "damage": return `${effect.n} damage${effect.all ? " to each" : ""}`;
    case "destroy": case "exile": case "bounce": case "tap": case "untap": return `${VERB[effect.kind]}${effect.all ? " all" : " target"}`;
    case "steal": return "Take control";
    case "return": return `Return from graveyard to ${effect.to}`;
    case "counters": return `Add ${plural(effect.n, `${effect.name} counter`)}`;
    case "pump": return `${effect.power < 0 ? "" : "+"}${effect.power}/${effect.toughness < 0 ? "" : "+"}${effect.toughness} until end of turn`;
    case "token": return `Create ${plural(effect.n, `${effect.token.name} token`)}`;
    case "search": return "Search library";
    case "scry": case "surveil": return `${capital(effect.kind)} ${effect.n}`;
    case "shuffle": return "Shuffle";
    case "proliferate": return "Proliferate";
    case "counterSpell": return "Counter target spell";
    case "mana": return `Add ${effect.mana.map((kind) => `{${kind}}`).join("")}`;
  }
}

/** Quick chips for what a card's text asks for at this moment. */
export function suggestedActions(def: CardDef, moment: "resolve" | Moment, ctx: EffectContext): Suggestion[] {
  const text = ctx.text ? abilityEffect(ctx.text, def) : effectText(def, ctx.face ?? 0, moment);
  const { modes } = parseEffects(text, ctx.x);
  const searches = modes.some((mode) => mode.unknown.some((part) => part.startsWith("search your library")));
  const chips = modes.flatMap((mode) => [...mode.effects, ...mode.conditional]).map((effect): Suggestion => {
    const actions = effectActions(effect, ctx, def);
    const open = JSON.stringify(actions);
    const card = open.includes(`"card":"${ANY_CARD}"`) || open.includes(`["${ANY_CARD}"]`) || open.includes(`"item":"${ANY_CARD}"`);
    const player = open.includes(`"seat":${ANY_SEAT}`);
    const either = effect.kind === "damage" && !effect.all && effect.what && effect.who;
    return { label: effectLabel(effect), actions, needs: (card || player) && either ? "target" : card ? "card" : player ? "player" : null };
  });
  // The library can be opened even when what to look for was not understood. Closing it is a shuffle.
  return searches ? [{ label: "Search library", actions: [{ type: "search", open: true }], needs: null }, ...chips] : chips;
}
