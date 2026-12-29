// Turns common rules text into structured effects, then into ordinary table actions.
// Quick chips and bots share it. Text it does not know ends up in `unknown`.
import type { CardFace, Color, ManaKind } from "../cards/types.ts";
import { plural } from "../format.ts";
import { groupOf, livingOpponents } from "./presets.ts";
import { battlefield, cardAt, isProtected } from "./table.ts";
import type { Table, TableCard } from "./table.ts";
import { CHAPTER, effectivePT, faceInfo, hasKeyword, infoOf, interferes, isType, matchesFilter, normalize, parseFilter, placedCounters, protectionsOf, readNumber, selfNames, settle } from "./text.ts";
import type { CardFilter, Moment } from "./text.ts";
import type { Action, CardDef, CardId, ResolvedItem, Seat, TargetRef, Waiting } from "./types.ts";

/** "that": the player the text spoke of before, see EffectContext.player. "controller": of the targeted card. */
export type Who = "controller" | "you" | "target" | "targetOpponent" | "each" | "opponents" | "that";

export type Effect =
  | { readonly kind: "draw" | "mill" | "discard"; readonly who: Who; readonly n: number }
  | { readonly kind: "life"; readonly who: Who; readonly n: number }
  /** `what`: creatures it may hit; `who`: players it may hit. */
  | { readonly kind: "damage"; readonly n: number; readonly what: CardFilter | null; readonly who: Who | null; readonly all: boolean }
  | { readonly untilLeaves?: boolean; readonly kind: "destroy" | "exile" | "bounce" | "tap" | "untap" | "steal"; readonly what: CardFilter; readonly all: boolean }
  | { readonly kind: "return"; readonly what: CardFilter; readonly any: boolean; readonly all: boolean; readonly upTo?: number; readonly to: "hand" | "battlefield"; readonly tapped: boolean }
  | { readonly kind: "populate" }
  | { readonly kind: "copy"; readonly what: CardFilter; readonly n: number }
  | { readonly kind: "extraLand" }
  | { readonly kind: "exileTop"; readonly n: number; readonly untilNextTurn: boolean }
  | { readonly kind: "explore"; readonly on: "self" | "target" | "all"; readonly what: CardFilter | null }
  | { readonly kind: "experience"; readonly n: number }
  | { readonly kind: "counters"; readonly n: number; readonly name: string; readonly on: "self" | "target" | "all"; readonly what: CardFilter | null }
  | { readonly kind: "pump"; readonly keywords?: readonly string[]; readonly power: number; readonly toughness: number; readonly on: "self" | "target" | "all"; readonly what: CardFilter | null }
  | { readonly kind: "token"; readonly who?: "controller"; readonly n: number; readonly tapped: boolean; readonly token: TokenSpec }
  /** `rest`: where any card after the first goes, for Cultivate. */
  | { readonly kind: "search"; readonly reveal?: boolean; readonly pair?: "shared" | readonly [string, string]; readonly n: number; readonly phrase?: string; readonly what: CardFilter; readonly to: "hand" | "battlefield" | "library" | "graveyard"; readonly tapped: boolean; readonly rest: "hand" | null }
  | { readonly kind: "select"; readonly reveal?: CardFilter; readonly n: number; readonly take: number; readonly rest: "bottom" | "graveyard" }
  | { readonly kind: "scry" | "surveil"; readonly n: number }
  /** "transform": leaves and comes back with its other side up, as the last chapter of some Sagas does. */
  | { readonly kind: "shuffle" | "proliferate" | "transform" }
  | { readonly kind: "counterSpell"; readonly what: CardFilter; readonly tax?: number; readonly nextMainMana?: boolean }
  | { readonly kind: "mana"; readonly mana: readonly ManaKind[] }
  | { readonly kind: "amass"; readonly n: number; readonly type: string }
  /** `permanent` is a filter phrase: the player who chooses may not be who used the card. */
  | { readonly kind: "sacrifice"; readonly who: Who; readonly n: number; readonly permanent: string }
  /** Lose `n` life or give something up, `times` over. */
  | { readonly kind: "punish"; readonly who: Who; readonly n: number; readonly times: number }
  /** The whole hand for as many new cards, minus `less`. */
  | { readonly kind: "redraw"; readonly who: Who; readonly how: "discard" | "bottom"; readonly less: number }
  | { readonly kind: "setAside"; readonly who: Who; readonly from: "top" | "hand"; readonly n: number; readonly until: "own" | "next"; readonly discard: boolean }
  | { readonly kind: "exileGrave"; readonly who: Who }
  /** The card the event was about: put it in play under your control, or exile it. */
  | { readonly kind: "claim"; readonly to: "battlefield" | "exile" }
  | { readonly kind: "tapSelf"; readonly tapped: boolean }
  /** An opponent gets the permanent this is on. */
  | { readonly kind: "give" }
  /** That player's creatures lose their abilities and get this base size, for the turn. */
  | { readonly kind: "blank"; readonly who: Who; readonly power: number; readonly toughness: number }
  | { readonly kind: "grant"; readonly keywords: readonly string[]; readonly on: "self" | "target" | "all"; readonly what: CardFilter | null };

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
const WHO: Readonly<Record<string, Who>> = { you: "you", "target player": "target", "target opponent": "targetOpponent", "each player": "each", "each opponent": "opponents", "that player": "that", "its controller": "controller" };
const PEOPLE = Object.keys(WHO).join("|");
const SUBJECT = `(?:(${PEOPLE}) )?`;
const STARTS_WITH_SOMEONE = new RegExp(`^(${PEOPLE}) `);
const CLAUSE_BREAK = /(?:, then |, and | and |, )(?=(?:then )?(?:you |draws? |creates? |gains? (?!control)|loses? |puts? |each |that player |scry |surveil |mills? |shuffle|destroy |exile |it (?:deals|gets) |target |~ |deals |discards? |untap |tap |return (?!it\b)|proliferate))/;
const COUNTED = new RegExp(`^${SUBJECT}(draw|mill|discard)s? ${N} (?:additional )?cards?$`);
const DISCARD_HAND = new RegExp(`^${SUBJECT}discards? (?:your|their) hands?$`);
const LIFE = new RegExp(`^${SUBJECT}(gain|lose)s? ${N} life$`);
const DAMAGE = new RegExp(`^(?:~ |it )?deals ${N} damage to (.+)$`);
const TOKEN = new RegExp(`^(?:(its controller) creates|(?:you )?create) ${N} (tapped )?(.+?) tokens?(?: (?:with|that) (.*))?$`);
const SEARCH = new RegExp(`^search your library for (?:up to )?${N} (.*?)cards?(?: with (mana value \\d+ or less))?(?:, |,? and |$)(.*)$`);
const COUNTERS = new RegExp(`^put ${N} ([+-]\\d/[+-]\\d|[a-z ]+?) counters? on (.+)$`);
const REANIMATE = new RegExp(`^(?:return|put) (?:(?:up to ${N} )?target|(all)) (.*?cards?(?: with mana value (?:x|\\d+) or less)?) from (your|a|all) graveyards? (?:in|on)?to (?:your (hand)|the battlefield)( tapped)?( under your control)?$`);
const COPY = new RegExp(`^create ${N} tokens? (?:that's|that (?:is|are)) (?:a copy|copies) of target ((?:artifact or creature|creature or artifact|artifact|creature)(?: you control)?)$`);
const REDRAW = new RegExp(`^(${PEOPLE}) (?:discards? (?:all the cards in )?(?:their|your) hands?|puts? the cards in (?:their|your) hand on the (bottom) of (?:their|your) library in any order), then draws? that many cards(?: minus (one|two|three))?$`);
const COUNTER = /^counter target (.*?)spell(?: unless its controller pays \{(\d+|x)\})?$/;
const PUNISH = new RegExp(`^(${PEOPLE}) loses ${N} life unless (?:that player|they) sacrifices? a nonland permanent of their choice or discards? a card$`);
const SACRIFICE = new RegExp(`^(${PEOPLE}) sacrifices? ${N} (.+?)(?: of their choice)?$`);
const COLOR: Readonly<Record<string, Color>> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const GRANTED = "(?:flying|first strike|double strike|deathtouch|lifelink|haste|hexproof|indestructible|menace|reach|trample|vigilance)";
const GRANTS = `(${GRANTED}(?:(?:, |,? and )${GRANTED})*)`;
const PUMP = new RegExp(`^(.+?) (?:gains? ${GRANTS} and )?gets? ([+-](?:\\d+|x))/([+-](?:\\d+|x))(?: and gains? ${GRANTS})? until end of turn$`);
const GRANT = new RegExp(`^(creatures you control|permanents you control|target (?:creature|permanent)(?: you control)?|~) gains? (${GRANTED}(?:(?:, |,? and )${GRANTED})*) until end of turn$`);

const BLANK = /^until end of turn, creatures (target player|target opponent|each opponent) controls? lose all abilities and have base power and toughness (\d+)\/(\d+)$/;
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
  if (clause === "play an additional land this turn") return { kind: "extraLand" };
  if (clause === "~ explores") return { kind: "explore", on: "self", what: null };
  if ((m = clause.match(/^(each|target) ((?:[a-z-]+ )?creature you control) explores$/))) {
    const what = parseFilter(m[2]);
    return what && { kind: "explore", on: m[1] === "each" ? "all" : "target", what };
  }
  if ((m = clause.match(COUNTED))) return { kind: m[2] as "draw", who: m[1] ? WHO[m[1]] : lastWho, n: readNumber(m[3], x) };
  if ((m = clause.match(DISCARD_HAND))) return { kind: "discard", who: m[1] ? WHO[m[1]] : lastWho, n: WHOLE_HAND };
  if ((m = clause.match(LIFE))) return { kind: "life", who: m[1] ? WHO[m[1]] : lastWho, n: readNumber(m[3], x) * (m[2] === "gain" ? 1 : -1) };
  if ((m = clause.match(DAMAGE))) {
    const n = readNumber(m[1], x);
    if (m[2] === "any target") return { kind: "damage", n, what: parseFilter("creature or planeswalker"), who: "target", all: false };
    const who = WHO[m[2] === "them" ? "that player" : m[2]];
    if (who) return { kind: "damage", n, what: null, who, all: who === "each" || who === "opponents" };
    const playerOr = m[2].match(/^target (?:(creature|planeswalker) or player|(player|opponent) or planeswalker)$/);
    if (playerOr) return { kind: "damage", n, what: parseFilter(playerOr[1] ?? "planeswalker"), who: playerOr[2] === "opponent" ? "targetOpponent" : "target", all: false };
    if (m[2] === "each creature and each player") return { kind: "damage", n, what: parseFilter("creature"), who: "each", all: true };
    const target = readTarget(m[2]);
    return target && { kind: "damage", n, ...target, who: null };
  }
  if (/^exile ~, then return it to the battlefield transformed(?: under (?:your|its owner's) control)?$/.test(clause)) return { kind: "transform" };
  if ((m = clause.match(/^exile (target player|target opponent|that player|each opponent)'s graveyard$/))) return { kind: "exileGrave", who: WHO[m[1]] };
  if ((m = clause.match(/^(un)?tap ~$/))) return { kind: "tapSelf", tapped: !m[1] };
  if (clause === "exile that card from your graveyard") return { kind: "claim", to: "exile" };
  if ((m = clause.match(/^exile ((?:up to one )?(?:another )?target .+) until ~ leaves the battlefield$/))) {
    const target = readTarget(m[1]);
    return target && { kind: "exile", ...target, untilLeaves: true };
  }
  if (clause === "populate") return { kind: "populate" };
  if ((m = clause.match(/^(~|target (?:[a-z-]+ )?creature(?: you control)?(?: with power \d+ or less)?) can't be blocked this turn$/))) {
    const what = m[1] === "~" ? null : parseFilter(m[1]);
    if (what || m[1] === "~") return { kind: "grant", keywords: ["can't be blocked"], on: what ? "target" : "self", what };
  }
  if ((m = clause.match(COPY))) return { kind: "copy", what: parseFilter(m[2])!, n: readNumber(m[1], x) };
  if ((m = clause.match(/^(destroy|exile|tap|untap) (.+)$/))) {
    const target = readTarget(m[2]);
    return target && { kind: m[1] as "destroy", ...target };
  }
  if ((m = clause.match(REANIMATE))) {
    if (m[4] !== "your" && (!m[7] || m[5] || (m[4] === "all") !== !!m[2])) return null;
    const what = parseFilter(m[3].replace("mana value x", `mana value ${x}`));
    return what && { kind: "return", what, any: m[4] !== "your", all: !!m[2], ...(m[1] && { upTo: readNumber(m[1], x) }), to: m[5] ? "hand" : "battlefield", tapped: Boolean(m[6]) };
  }
  if ((m = clause.match(/^return (.+) to (?:its owner's hand|their owners' hands?)$/))) {
    const target = readTarget(m[1]);
    return target && { kind: "bounce", ...target };
  }
  if ((m = clause.match(/^gain control of (target .+)$/))) {
    const target = readTarget(m[1].replace("mana value x", `mana value ${x}`));
    return target && { kind: "steal", ...target };
  }
  if ((m = clause.match(/^you get (an|one|two|three|\d+) experience counters?$/))) return { kind: "experience", n: readNumber(m[1]) };
  if ((m = clause.match(COUNTERS))) {
    const base = { kind: "counters" as const, n: readNumber(m[1], x), name: m[2] };
    if (m[3] === "~" || m[3] === "it") return { ...base, on: "self", what: null };
    const target = readTarget(m[3]);
    return target && { ...base, on: target.all ? "all" : "target", what: target.what };
  }
  if ((m = clause.match(PUMP))) {
    const grants = m[2] ?? m[5];
    const base = { kind: "pump" as const, power: signed(m[3], x), toughness: signed(m[4], x), ...(grants && { keywords: grants.split(/, and |, | and /) }) };
    if (m[1] === "~" || m[1] === "it") return { ...base, on: "self", what: null };
    const target = readTarget(m[1]);
    if (target) return { ...base, on: target.all ? "all" : "target", what: target.what };
    const group = parseFilter(m[1]);
    return group && { ...base, on: "all", what: group };
  }
  if ((m = clause.match(GRANT))) {
    const on = m[1] === "~" ? "self" : m[1].startsWith("target") ? "target" : "all";
    return { kind: "grant", keywords: m[2].split(/, and |, | and /), on, what: on === "self" ? null : parseFilter(m[1]) };
  }
  if ((m = clause.match(TOKEN))) {
    const token = readToken(m[4], m[5] ?? "", x);
    return token && { kind: "token", ...(m[1] && { who: "controller" as const }), n: readNumber(m[2], x), tapped: Boolean(m[3]), token };
  }
  if ((m = clause.match(/^(scry|surveil) (\d+|x)$/))) return { kind: m[1] as "scry", n: readNumber(m[2], x) };
  if (/^shuffle(?: your library)?$/.test(clause)) return { kind: "shuffle" };
  if (clause === "proliferate") return { kind: "proliferate" };
  if ((m = clause.match(COUNTER))) {
    const what = parseFilter(m[1] || "spell");
    return what && { kind: "counterSpell", what, ...(m[2] && { tax: readNumber(m[2], x) }) };
  }
  if ((m = clause.match(/^add ((?:\{[wubrgc]\})+)$/))) return { kind: "mana", mana: [...m[1].toUpperCase().matchAll(/\{(.)\}/g)].map((s) => s[1] as ManaKind) };
  if ((m = clause.match(/^amass (?:([a-z]+) )?(\d+|x)$/))) return { kind: "amass", n: readNumber(m[2], x), type: (m[1] ?? "zombies").replace(/s$/, "") };
  if ((m = clause.match(SACRIFICE)) && WHO[m[1]] !== "you" && parseFilter(m[3])) return { kind: "sacrifice", who: WHO[m[1]], n: readNumber(m[2], x), permanent: m[3] };
  if (clause === "put that card from a graveyard onto the battlefield under your control") return { kind: "claim", to: "battlefield" };
  if (clause === "an opponent gains control of ~") return { kind: "give" };
  return RIDER.test(clause) ? "rider" : null;
}

/** Sentences whose parts only make sense together. `repeat`: how often the text said to do it. */
function readWhole(sentence: string, x: number, repeat: number, effects: readonly Effect[]): Effect[] | null {
  let m: RegExpMatchArray | null;
  if ((m = sentence.match(REDRAW))) return [{ kind: "redraw", who: WHO[m[1]], how: m[2] ? "bottom" : "discard", less: m[3] ? readNumber(m[3]) : 0 }];
  if ((m = sentence.match(BLANK))) return [{ kind: "blank", who: WHO[m[1]], power: Number(m[2]), toughness: Number(m[3]) }];
  if ((m = sentence.match(PUNISH))) return [{ kind: "punish", who: WHO[m[1]], n: readNumber(m[2], x), times: repeat }];
  if ((m = sentence.match(new RegExp(`^each player exiles all cards from their hand face down and draws ${N} cards$`)))) {
    return [{ kind: "setAside", who: "each", from: "hand", n: WHOLE_HAND, until: "next", discard: true }, { kind: "draw", who: "each", n: readNumber(m[1], x) }];
  }
  if (sentence === "exile the top card of your library face down") return [{ kind: "setAside", who: "you", from: "top", n: 1, until: "own", discard: false }];
  // How it comes back is part of setting aside.
  const returns = /^put that card into your hand at the beginning of your next end step$|^at the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way$/;
  return returns.test(sentence) && effects.some((effect) => effect.kind === "setAside") ? [] : null;
}

function readSearch(sentence: string, x: number): Effect | null {
  const pair = sentence.match(/^search your library for (?:up to two basic land cards that share a land type|an? (plains|island|swamp|mountain|forest) card and an? (plains|island|swamp|mountain|forest) card), put them onto the battlefield( tapped)?, then shuffle$/);
  if (pair) return {
    kind: "search", n: 2, pair: pair[1] ? [pair[1], pair[2]] : "shared",
    what: parseFilter(pair[1] ? pair[1] + " or " + pair[2] : "basic land")!, to: "battlefield", tapped: !!pair[3], rest: null,
  };
  const m = sentence.replace("mana value x or less", `mana value ${x} or less`).replace(/ with mana cost \{0\} or \{(\d)\}/, " with mana value $1 or less").match(SEARCH);
  if (!m) return null;
  const phrase = m[2] + "card" + (m[3] ? " with " + m[3] : "");
  const what = parseFilter(phrase);
  if (!what) return null;
  const rest = m[4];
  if (/^put (?:it|them|that card|those cards) into your graveyard, then shuffle$/.test(rest)) return { kind: "search", n: readNumber(m[1], x), what, phrase, to: "graveyard", tapped: false, rest: null };
  const place = rest.match(/put (?:it|them|that card|those cards|one)(?: onto the (battlefield)( tapped)?| into your (hand))/);
  if (!place && !/on top/.test(rest)) return null;
  return {
    kind: "search", n: readNumber(m[1], x), what, to: !place ? "library" : place[1] ? "battlefield" : "hand",
    ...(/^reveal (?:it|them|that card|those cards), /.test(rest) && { reveal: true }),
    ...(/^put (?:it|them|that card|those cards) onto the battlefield(?: tapped)?, then shuffle$/.test(rest) && { phrase }),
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
  if (/\btokens?\b|,/.test(description)) return null;
  const known = NAMED_TOKENS[description];
  if (known) return { name: capital(description), typeLine: `Token Artifact — ${capital(description)}`, colors: [], text: known };
  const m = description.match(/^(?:legendary )?(\d+|x)\/(\d+|x) (.+?) ((?:artifact |enchantment |land )?creature)$/);
  if (!m) return null;
  const words = m[3].split(" ").filter((word) => word !== "and" && word !== "colorless");
  const colors = words.flatMap((word) => COLOR[word] ?? []);
  const name = words.filter((word) => !COLOR[word]).map(capital).join(" ");
  if (!name) return null;
  const size = (value: string) => String(readNumber(value, x));
  const mana = abilities.match(/^sacrifice ~: add (\{[wubrgc]\})$/);
  return {
    name, colors, power: size(m[1]), toughness: size(m[2]),
    typeLine: `Token ${m[4].split(" ").map(capital).join(" ")} — ${name}`,
    text: mana ? `Sacrifice this token: Add ${mana[1].toUpperCase()}.` : capital(abilities.replace(/ and ~ /g, ".\n~ ").replace(/ and /g, ", ").replaceAll("~", "This token")),
  };
}

const CONDITION = /^(?:if|when|whenever|for each|at the beginning|otherwise|unless|until)\b|\bif\b/;
const SOMEBODY = /^(?:its|their|that|the|those|an?) (?:[a-z']+ )*?(?:controllers?|owners?|players?|opponents?)\b/;

const REVEAL_SELECT = new RegExp(`^reveal the top ${N} cards of your library\\. (?:you may put an? ([a-z -]+ card) from among them into your hand\\. put the rest|put all ([a-z -]+ cards) revealed this way into your hand and the rest) (on the bottom of your library in any order|into your graveyard)\\.$`);
const SELECT = new RegExp(`^look at the top ${N} cards of your library\\. put ${N} of (?:them|those cards) into your hand and the rest (on the bottom of your library in any order|into your graveyard)\\.$`);

// Permission to play the exiled cards does not cast anything for the player.
const IMPULSE = /^exile the top (?:(one|two|three|four|five|\d+) cards?|card) of your library\. (?:until (?:end of turn|the end of your next turn), you may play (?:that card|those cards|it|them)|you may play (?:it|them|that card|those cards|cards exiled this way) (?:this turn|until the end of your next turn))\.$/;

function readMode(text: string, x: number): Mode {
  const effects: Effect[] = [];
  const conditional: Effect[] = [];
  const unknown: string[] = [];
  if (text === "counter target spell. at the beginning of your next main phase, add an amount of {c} equal to that spell's mana value.") {
    return { effects: [{ kind: "counterSpell", what: parseFilter("spell")!, nextMainMana: true }], conditional, unknown };
  }
  const impulse = text.startsWith("exile the top ") && text.split("\n")[0].match(IMPULSE);
  if (impulse) {
    const rest = text.slice(impulse[0].length).trim();
    if (!rest || rest === "you may play an additional land this turn.") {
      effects.push({ kind: "exileTop", n: readNumber(impulse[1] ?? "one"), untilNextTurn: impulse[0].includes("next turn") });
      if (rest) effects.push({ kind: "extraLand" });
      return { effects, conditional, unknown };
    }
  }
  const revealed = text.match(REVEAL_SELECT);
  if (revealed) {
    const reveal = parseFilter(revealed[2] ?? revealed[3]);
    const n = readNumber(revealed[1], x);
    if (reveal && n) return { effects: [{ kind: "select", n, reveal, take: revealed[2] ? 1 : n, rest: revealed[4].startsWith("on") ? "bottom" : "graveyard" }], conditional, unknown };
  }
  const select = text.match(SELECT);
  if (select) return { effects: [{ kind: "select", n: readNumber(select[1], x), take: readNumber(select[2], x), rest: select[3].startsWith("on") ? "bottom" : "graveyard" }], conditional, unknown };
  let repeat = 1;
  // An ability a token gets inside a quoted ability belongs to that token.
  for (const raw of text.replace(/"~ can't block\."/g, "~ can't block.").replace(/ ?"[^"]*"/g, (quote) => quote.endsWith('."') ? "." : "").replace(/ tokens? with '([^'.]+)\.?'/g, " token with $1").split(/\.\s*|\n/)) {
    const trimmed = raw.trim();
    const sentence = trimmed.replace(/^(?:then |you may |(?:if|when) you do, )+/, "")
      .replace(/^until end of turn, (.+? (?:gets? [+-](?:\d+|x)\/[+-](?:\d+|x)(?: and gains? [a-z ,]+)?|gains? [a-z ,]+))$/, "$1 until end of turn");
    if (!sentence) continue;
    // "If you do" is only safe when the part before it was understood.
    let sure = !/\b(?:if|otherwise)\b/.test(sentence) && !(/^(?:if|when) you do, /.test(trimmed) && (unknown.length > 0 || !effects.length || conditional.length > 0));
    // Who the next verb is about: "target player draws a card and loses 1 life". Null = somebody else.
    let who: Who | null = "you";
    const again = sentence.match(/^repeat the following process (\w+) times$/);
    if (again) { repeat = readNumber(again[1], x); continue; }
    // A list of distinct tokens is a single instruction. Read every member or none.
    if (/^create .* tokens?(?:,| and) (?:and )?(?:a|an|one|two|three|\d+) /.test(sentence)) {
      const parts = sentence.slice(7).split(/(?<= tokens?)(?:, and |, | and )/);
      const tokens = parts.map((part) => readClause("create " + part, x, "you"));
      if (tokens.every((t) => t && t !== "rider" && t.kind === "token")) (sure ? effects : conditional).push(...tokens as Effect[]);
      else unknown.push(sentence);
      continue;
    }
    const whole = readWhole(sentence, x, repeat, effects);
    if (whole) { (sure ? effects : conditional).push(...whole); continue; }
    // A trailing "unless" can govern every verb, even those before the split.
    if (/\bunless\b/.test(sentence) && !COUNTER.test(sentence)) sure = false;
    const search = /\b(?:if|unless)\b/.test(sentence) ? null : readSearch(sentence, x);
    if (search) { (sure ? effects : conditional).push(search); continue; }
    if (sentence.includes(", where x is ")) { unknown.push(sentence); continue; }
    for (const part of PUMP.test(sentence) || GRANT.test(sentence) || / and ~ can't block$/.test(sentence) ? [sentence] : sentence.split(CLAUSE_BREAK)) {
      const clause = part.trim().replace(/^(?:then |you may )+/, "");
      const effect = readClause(clause, x, who ?? "you");
      if (effect === "rider") continue;
      const subject = clause.match(STARTS_WITH_SOMEONE)?.[1];
      if (effect === null) {
        unknown.push(clause);
        if (CONDITION.test(clause)) sure = false;
        // What follows depends on what each of them did.
        if (/^for each opponent who\b/.test(clause)) break;
        who = subject ? WHO[subject] : SOMEBODY.test(clause) ? null : who;
        continue;
      }
      if ((who === null || (who === "controller" && effect.kind === "shuffle")) && !subject && (effect.kind === "shuffle" || "who" in effect && effect.kind !== "damage")) { unknown.push(clause); continue; }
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
    const choose = bullets.length > 0 ? head.match(/choose (one|two|three|any number)/)?.[1] : undefined;
    if (bullets.length && /\b(?:if|unless)\b/.test(head)) return { modes: [{ effects: [], conditional: [], unknown: [text] }], choose: 1 };
    parsed = choose ? { modes: bullets.map((bullet) => readMode(bullet, x)), choose: choose === "any number" ? bullets.length : readNumber(choose) } : { modes: [readMode(text, x)], choose: 1 };
    if (parseCache.size > 4000) parseCache.clear();
    parseCache.set(key, parsed);
  }
  return parsed;
}

export const outlastCost = (line: string): string | null => line.match(/^outlast ((?:\{(?:\d+|[wubrgc])\})+)$/i)?.[1] ?? null;

/** Only plain cycling has a fixed draw. Typecycling searches instead. */
export const cyclingCost = (line: string): string | null => line.match(/^cycling ((?:\{(?:\d+|[wubrgc])\})+)$/i)?.[1] ?? null;

/** Fixed-cost land typecycling searches for the stated type, without a draw. */
export function landcycling(text: string) {
  const match = text.match(/^(basic land|plains|island|swamp|mountain|forest)cycling ((?:\{(?:\d+|[wubrgc])\})+)$/i);
  return match ? { type: match[1].toLowerCase(), cost: match[2] } : null;
}

/** The effect part of an ability: after the cost, or after the trigger condition. */
export function abilityEffect(text: string, def?: CardDef): string {
  const plain = normalize(text, def?.faces.flatMap((face) => selfNames(face.name))).replace(/^[a-z][a-z' ]+ — (?=when|at the)/, "");
  if (outlastCost(plain)) return "put a +1/+1 counter on ~.";
  const find = landcycling(plain);
  if (find) return `search your library for a ${find.type} card, reveal it, put it into your hand, then shuffle.`;
  if (cyclingCost(plain)) return "draw a card.";
  if (CHAPTER.test(plain)) return plain.replace(CHAPTER, "");
  if (/^(?:when|whenever|at the beginning of) /.test(plain)) return plain.slice(plain.search(/, (?!non[a-z]+ )/) + 2);
  const colon = plain.indexOf(": ");
  return colon < 0 ? plain : plain.slice(colon + 2);
}

/** Costs on top of mana that the table collects as the spell is cast. */
export const EXTRA_COST = /^as an additional cost to cast ~, (?:pay (x|\d+) life|sacrifice (an? [a-z -]+?)( or discard a card)?|(discard a card)(?: or pay (\d+) life)?)\.$/;

export function additionalCost(face: CardFace) {
  const lines = faceInfo(face).lines.filter((line) => line.startsWith("as an additional cost"));
  if (!lines.length) return undefined;
  const match = lines.length === 1 && lines[0].match(EXTRA_COST);
  if (!match || (match[2] && !parseFilter(match[2]))) return null;
  return { life: match[1], sacrifice: match[2], discard: !!(match[3] || match[4]), alternative: Number(match[5] ?? 0) };
}

/** Another way to pay, used by casting without paying mana. */
const OTHER_COST = /^(?:if [^,]+, )?you may (?:pay \d+ life rather than pay|cast ~ without paying) (?:~'s|its) mana cost\.$/;

interface Kicker {
  readonly cost: string;
  readonly moment: "resolve" | "enters" | "cast";
  readonly base: string;
  readonly paid: string;
}
const kickers = new WeakMap<CardFace, Kicker | null>();

/** One fixed additional mana payment, with both alternatives understood in full. */
export function kicker(face: CardFace): Kicker | null {
  if (!kickers.has(face)) kickers.set(face, readKicker(face));
  return kickers.get(face)!;
}

function readKicker(face: CardFace): Kicker | null {
  const info = faceInfo(face);
  const cost = info.lines.find((line) => line.startsWith("kicker "))?.match(/^kicker ((?:\{(?:\d+|[wubrgc])\})+)$/)?.[1].toUpperCase();
  if (!cost || face.manaCost.includes("{X}") || info.lines.filter((line) => line.includes("kicked")).length !== 1) return null;
  const complete = (text: string) => parseEffects(text).modes.every((mode) => mode.effects.length && !mode.unknown.length && !mode.conditional.length);
  if (info.types.has("instant") || info.types.has("sorcery")) {
    const text = info.lines.filter((line) => !line.startsWith("kicker ")).join("\n");
    const m = text.match(/^([^.]+\.) if ~ was kicked, (.+)\.$/);
    if (!m || !complete(m[1])) return null;
    const instead = m[2].match(/^(?:instead (.+)|(.+) instead)$/);
    let paid = instead ? (instead[1] ?? instead[2]) + "." : m[1] + " " + m[2] + ".";
    const damage = paid.match(/^it deals (\d+) damage(?: to that creature)?\.$/);
    if (damage && /^~ deals \d+ damage to /.test(m[1])) paid = m[1].replace(/\d+ damage/, damage[1] + " damage");
    return complete(paid) ? { cost, moment: "resolve", base: m[1], paid } : null;
  }
  const trigger = info.triggers.find((t) => t.effect.includes("kicked"));
  const paid = trigger?.effect.match(/^if (?:~|it|he|she|they) was kicked, (.+)$/)?.[1];
  if (!paid || !trigger || !complete(paid)) return null;
  if (trigger.event === "you cast ~") return { cost, moment: "cast", base: "", paid };
  if (trigger.event === "~ enters" && info.triggers.filter((t) => t.moment === "enters").length === 1) return { cost, moment: "enters", base: "", paid };
  return null;
}

/** What happens at this moment because of this face: its spell text, or its own trigger. */
export function effectText(def: CardDef, face: number, moment: "resolve" | Moment, kicked = false): string {
  const printed = def.faces[face] ?? def.faces[0];
  const info = faceInfo(printed, def);
  const extra = kicker(printed);
  if (extra?.moment === moment) return kicked ? extra.paid : extra.base;
  if (moment === "enters" && info.lines.includes("when ~ leaves the battlefield, return the exiled card to the battlefield under its owner's control.")) {
    const exile = info.lines.find((line) => /^when ~ enters, exile another target [^.]+\.$/.test(line));
    if (exile && info.triggers.filter((trigger) => trigger.moment === "enters").length === 1) return exile.slice("when ~ enters, ".length, -1) + " until ~ leaves the battlefield.";
  }
  if (moment === "enters" && info.lines.includes("ravenous")) {
    return [...info.triggers.filter((t) => t.moment === "enters" && t.event.startsWith("~")).map((t) => t.effect), "if x is 5 or more, draw a card."].join("\n");
  }
  if (moment !== "resolve") return info.triggers.filter((t) => t.moment === moment && (/^~/.test(t.event) || /^(?:your|each|the) /.test(t.event) || moment === "combat")).map((t) => t.effect).join("\n");
  if (!info.types.has("instant") && !info.types.has("sorcery")) return "";
  const text = info.lines.filter((line) => !/^(?:devoid|dredge|flashback|cycling|kicker|overload|escape|convoke|delve|storm|cascade|rebound|affinity|split second|this spell costs|~ costs)\b/.test(line) && !OTHER_COST.test(line) && !EXTRA_COST.test(line)).join("\n");
  return additionalCost(printed)?.sacrifice === "a creature" ? text.replace(", where x is the sacrificed creature's power", "").replace("damage equal to the sacrificed creature's power", "x damage") : text;
}

/* ---------- actions ---------- */

/** Fill-in marks inside a suggested action that still needs a choice. */
export const ANY_CARD = "";
export const ANY_SEAT = -1;

export interface EffectContext {
  readonly seat: Seat;
  readonly table?: Table;
  readonly targets?: readonly TargetRef[];
  /** Who "that player" is, when a trigger set it off. */
  readonly player?: Seat;
  /** How much "that much" is. */
  readonly amount?: number;
  /** The card the event was about. */
  readonly subject?: CardId;
  readonly x?: number;
  readonly kicked?: boolean;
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
  if (who === "that" && ctx.player !== undefined) return [ctx.player];
  if (who === "controller") {
    const target = ctx.targets?.find((t) => t.kind !== "seat");
    if (target?.kind === "stack") {
      const item = ctx.table?.stack.find((item) => item.id === target.id && item.kind === "spell");
      return item ? [item.controller] : [];
    }
    const card = ctx.table && cardAt(ctx.table, target?.id);
    return card ? [card.controller] : [];
  }
  const chosen = ctx.targets?.find((t) => t.kind === "seat");
  return [chosen ? chosen.seat : ANY_SEAT];
}

function cardsFor(what: CardFilter | null, all: boolean, ctx: EffectContext): CardId[] {
  if (!all) return [ctx.targets?.find((t) => t.kind === "card")?.id ?? ANY_CARD];
  if (!ctx.table || !what) return [];
  const table = ctx.table;
  return battlefield(table).filter((card) => !card.phasedOut && matchesFilter(table, ctx.seat, card, what, ctx.cardId ?? undefined)).map((card) => card.id);
}

/** The graveyard a return effect may use, with the same filter for picking and resolving. */
export function graveCards(table: Table, seat: Seat, effect: Extract<Effect, { kind: "return" }>): CardId[] {
  const players = effect.any ? table.players : [table.players[seat]];
  return players.flatMap((player) => player.graveyard).filter((id) => matchesFilter(table, seat, table.cards[id], effect.what, undefined, true));
}

const ARMY = parseFilter("army creature")!;
const DESTINATION = { destroy: "graveyard", exile: "exile", bounce: "hand" } as const;

/** Everybody chooses what to give up themselves. */
const demands = (seats: readonly Seat[], more: Omit<Extract<Action, { type: "demand" }>, "type" | "seat">): Action[] => seats.map((seat) => ({ type: "demand", seat, ...more }));

/** The actions that carry out one effect. Searching, scrying and your own discarding only open the choice. */
export function effectActions(effect: Effect, ctx: EffectContext, source?: CardDef): Action[] {
  switch (effect.kind) {
    case "extraLand": return [{ type: "extraLand" }];
    case "exileTop": return [{ type: "exileTop", count: effect.n, untilNextTurn: effect.untilNextTurn }];
    case "explore": return [];
    case "experience": return effect.n > 0 ? [{ type: "playerCounter", seat: ctx.seat, name: "Experience", delta: effect.n }] : [];
    case "draw": return effect.n > 0 ? seatsFor(effect.who, ctx).map((seat) => ({ type: "draw", count: effect.n, ...(seat !== ctx.seat && { seat }) })) : [];
    case "mill": return seatsFor(effect.who, ctx).map((seat) => ({ type: "mill", count: effect.n, seat }));
    case "discard": return effect.who === "you" ? [] : demands(seatsFor(effect.who, ctx), { kind: "discard", count: effect.n });
    case "life": return seatsFor(effect.who, ctx).map((seat) => ({ type: "life", seat, delta: effect.n }));
    case "sacrifice": return demands(seatsFor(effect.who, ctx), { kind: "sacrifice", count: effect.n, what: effect.permanent });
    case "punish": return effect.times > 0 ? demands(seatsFor(effect.who, ctx), { kind: "punish", count: effect.n, times: effect.times }) : [];
    case "redraw": return seatsFor(effect.who, ctx).map((seat) => ({ type: "redraw", seat, how: effect.how, less: effect.less }));
    case "setAside": return seatsFor(effect.who, ctx).map((seat) => ({ type: "setAside", seat, from: effect.from, count: effect.n, until: effect.until, ...(effect.discard && { discard: true }) }));
    case "blank": return seatsFor(effect.who, ctx).map((seat) => ({ type: "blank", seat, power: effect.power, toughness: effect.toughness }));
    case "grant": {
      const cards = effect.on === "self" ? [ctx.cardId ?? ANY_CARD] : cardsFor(effect.what, effect.on === "all", ctx);
      return cards.length ? [{ type: "grant", cards, keywords: [...effect.keywords] }] : [];
    }
    case "exileGrave": return seatsFor(effect.who, ctx).map((seat) => ({ type: "exileGraveyard", seat }));
    case "claim": {
      const card = ctx.table && cardAt(ctx.table, ctx.subject);
      return card?.zone === "graveyard" ? [{ type: "move", cards: [card.id], to: effect.to }] : [];
    }
    case "tapSelf": return [{ type: "tap", cards: [ctx.cardId ?? ANY_CARD], tapped: effect.tapped }];
    case "give": {
      const foes = ctx.table ? livingOpponents(ctx.table, ctx.seat) : [];
      const chosen = ctx.targets?.find((t) => t.kind === "seat");
      return [{ type: "giveControl", card: ctx.cardId ?? ANY_CARD, to: chosen ? chosen.seat : foes.length === 1 ? foes[0] : ANY_SEAT }];
    }
    case "amass": {
      const army = ctx.table?.players[ctx.seat].battlefield.find((id) => matchesFilter(ctx.table!, ctx.seat, ctx.table!.cards[id], ARMY));
      if (army) return [{ type: "counters", card: army, name: "+1/+1", delta: effect.n }];
      const name = `${capital(effect.type)} Army`;
      const spec = { name, typeLine: `Token Creature — ${name}`, power: "0", toughness: "0", colors: ["B"] as const, text: `This token enters with ${effect.n} +1/+1 counters on it.` };
      return effect.n > 0 ? [{ type: "createToken", def: tokenDef(spec, source), count: 1 }] : [];
    }
    case "damage": {
      const onCard = ctx.targets?.some((t) => t.kind === "card") || !effect.who;
      const cards = effect.what && (effect.all || onCard) ? cardsFor(effect.what, effect.all, ctx) : [];
      const seats = effect.who && (effect.all || !onCard) ? seatsFor(effect.who, ctx).filter((seat) => seat === ANY_SEAT || !ctx.table || !isProtected(ctx.table, seat)) : [];
      const dealer = ctx.table && cardAt(ctx.table, ctx.cardId);
      const links = seats.length > 0 && dealer?.zone === "battlefield" && hasKeyword(ctx.table!, dealer, "lifelink");
      return [
        ...cards.map((card): Action => ({ type: "damageCard", card, amount: effect.n })),
        ...seats.map((seat): Action => ({ type: "life", seat, delta: -effect.n })),
        ...(links ? [{ type: "life", seat: ctx.seat, delta: effect.n * seats.length } as const] : []),
      ];
    }
    case "destroy": case "exile": case "bounce": {
      const { table } = ctx;
      const cards = cardsFor(effect.what, effect.all, ctx).filter((id) => !(effect.all && table && effect.kind === "destroy" && hasKeyword(table, table.cards[id], "indestructible")));
      if (effect.untilLeaves && (!ctx.cardId || ctx.table && cardAt(ctx.table, ctx.cardId)?.zone !== "battlefield")) return [];
      return cards.length ? [{ type: "move", cards, to: DESTINATION[effect.kind], ...(effect.untilLeaves && { until: ctx.cardId! }) }] : [];
    }
    case "tap": case "untap": {
      const cards = cardsFor(effect.what, effect.all, ctx);
      return cards.length ? [{ type: "tap", cards, tapped: effect.kind === "tap" }] : [];
    }
    case "steal": return [{ type: "giveControl", card: cardsFor(effect.what, false, ctx)[0], to: ctx.seat }];
    case "populate": return [];
    case "copy": return [{ type: "copyCard", card: cardsFor(effect.what, false, ctx)[0], count: effect.n }];
    case "return": {
      const options = ctx.table && graveCards(ctx.table, ctx.seat, effect);
      const chosen = ctx.targets?.flatMap((t) => t.kind === "card" && (!options || options.includes(t.id)) ? t.id : []) ?? [];
      const cards = effect.all ? options ?? [] : ctx.targets?.length ? chosen.slice(0, effect.upTo ?? 1) : [ANY_CARD];
      return cards.length ? [{ type: "move", cards, to: effect.to, ...(effect.tapped && { tapped: true }) }] : [];
    }
    case "counters": case "pump": {
      const cards = effect.on === "self" ? [ctx.cardId ?? ANY_CARD] : cardsFor(effect.what, effect.on === "all", ctx);
      const actions = cards.map((card): Action => (effect.kind === "counters"
        ? { type: "counters", card, name: effect.name, delta: ctx.table ? placedCounters(ctx.table, cardAt(ctx.table, card), effect.name, effect.n) : effect.n }
        : { type: "pump", card, power: effect.power, toughness: effect.toughness }));
      if (effect.kind === "pump" && effect.keywords && cards.length) actions.push({ type: "grant", cards, keywords: [...effect.keywords] });
      return actions;
    }
    case "token": return effect.n > 0 ? seatsFor(effect.who ?? "you", ctx).map((seat) => ({ type: "createToken", ...(seat !== ctx.seat && { seat }), def: tokenDef(effect.token, source), count: effect.n, ...(effect.tapped && { tapped: true }) })) : [];
    case "search": return [{ type: "search", open: true }];
    case "select": case "scry": case "surveil": return [{ type: "lookTop", count: effect.n }];
    case "shuffle": return [{ type: "shuffle" }];
    case "mana": return effect.mana.map((color) => ({ type: "mana", color, delta: 1 }));
    case "counterSpell": return [{ type: "counterItem", item: ctx.targets?.find((t) => t.kind === "stack")?.id ?? ANY_CARD, ...(effect.tax !== undefined && { tax: effect.tax }), ...(effect.nextMainMana && { nextMainMana: true }) }];
    case "proliferate": return proliferate(ctx);
    case "transform": {
      const cards = [ctx.cardId ?? ANY_CARD];
      return [{ type: "move", cards, to: "exile" }, { type: "move", cards, to: "battlefield", face: 1 }];
    }
  }
}

function proliferate({ table, seat }: EffectContext): Action[] {
  if (!table) return [];
  return [
    ...table.players[seat].battlefield.flatMap((id) => Object.keys(table.cards[id].counters).filter((name) => !name.startsWith("-") && name !== "Stun").map((name): Action => ({ type: "counters", card: id, name, delta: 1 }))),
    ...livingOpponents(table, seat).filter((other) => table.players[other].poison > 0).map((other): Action => ({ type: "poison", seat: other, delta: 1 })),
  ];
}

const WHO_TEXT: Readonly<Record<Who, string>> = { you: "you", target: "target player", targetOpponent: "target opponent", each: "each player", opponents: "each opponent", that: "that player", controller: "its controller" };
const VERB = { destroy: "Destroy", exile: "Exile", bounce: "Return to hand", tap: "Tap", untap: "Untap" } as const;

/** The label with "that player" by name; "you" for yourself. */
function labelFor(effect: Effect, player: string | undefined): string {
  if (!player || !("who" in effect) || effect.who !== "that") return effectLabel(effect);
  if (effect.kind === "damage") return `${effect.n} damage to ${player}`;
  const label = effectLabel({ ...effect, who: "you" });
  return player === "you" ? label : `${player}: ${label[0].toLowerCase()}${label.slice(1)}`;
}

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
    case "populate": return "Populate";
    case "copy": return "Create a token copy";
    case "return": return `Return from graveyard to ${effect.to}`;
    case "explore": return "Explore";
    case "extraLand": return "Allow an additional land";
    case "exileTop": return `Exile ${effect.n} to play`;
    case "experience": return `Get ${plural(effect.n, "experience counter")}`;
    case "counters": return `Add ${plural(effect.n, `${effect.name} counter`)}`;
    case "pump": return `${effect.power < 0 ? "" : "+"}${effect.power}/${effect.toughness < 0 ? "" : "+"}${effect.toughness}${effect.keywords ? " and " + effect.keywords.join(" and ") : ""} until end of turn`;
    case "token": return `${effect.who ? "Its controller creates" : "Create"} ${plural(effect.n, `${effect.token.name} token`)}`;
    case "search": return "Search library";
    case "select": return effect.reveal ? `Reveal ${effect.n} and choose matching cards` : `Look at ${effect.n}, take ${effect.take}, rest to ${effect.rest}`;
    case "scry": case "surveil": return `${capital(effect.kind)} ${effect.n}`;
    case "shuffle": return "Shuffle";
    case "proliferate": return "Proliferate";
    case "transform": return "Transform";
    case "counterSpell": return effect.tax === undefined ? "Counter target spell" : `Counter unless its controller pays {${effect.tax}}`;
    case "amass": return `Amass ${effect.n}`;
    case "sacrifice": return `${capital(WHO_TEXT[effect.who])}: sacrifice ${effect.n === 1 ? "one" : effect.n}`;
    case "punish": return `${capital(WHO_TEXT[effect.who])}: lose ${effect.n * effect.times} life or give something up`;
    case "redraw": return `${capital(WHO_TEXT[effect.who])}: new hand`;
    case "setAside": return effect.from === "hand" ? `${capital(WHO_TEXT[effect.who])}: set the hand aside` : "Exile the top card until your end step";
    case "exileGrave": return `Exile ${WHO_TEXT[effect.who]}'s graveyard`;
    case "blank": return `${capital(WHO_TEXT[effect.who])}: creatures become ${effect.power}/${effect.toughness} with no abilities`;
    case "grant": return `Gain ${effect.keywords.join(" and ")} until end of turn`;
    case "claim": return effect.to === "exile" ? "Exile it" : "Put it onto the battlefield";
    case "tapSelf": return effect.tapped ? "Tap it" : "Untap it";
    case "give": return "Give it to an opponent";
    case "mana": return `Add ${effect.mana.map((kind) => `{${kind}}`).join("")}`;
  }
}

/** Which fill-in marks these actions still hold. */
function openMarks(actions: readonly Action[]): { card: boolean; player: boolean } {
  const text = JSON.stringify(actions);
  return { card: text.includes(`"card":"${ANY_CARD}"`) || text.includes(`["${ANY_CARD}"]`) || text.includes(`"item":"${ANY_CARD}"`), player: text.includes(`"seat":${ANY_SEAT}`) || text.includes(`"to":${ANY_SEAT}`) };
}

/** Text of a triggered ability, which may start with a condition. */
const TRIGGERED = /^(?:when|whenever|at the beginning of)\b/i;

/** What the card says to do now, numbers filled in where the table knows them. */
function textNow(def: CardDef, moment: "resolve" | Moment, ctx: EffectContext): string {
  const text = ctx.text ? abilityEffect(ctx.text, def) : effectText(def, ctx.face ?? 0, moment, ctx.kicked);
  return ctx.table ? settle(ctx.table, text, { ...ctx, triggered: ctx.text ? TRIGGERED.test(ctx.text) : moment !== "resolve" }) ?? "" : text;
}

/** Reads what a card says to do now; see parseEffects. */
export const effectsNow = (def: CardDef, moment: "resolve" | Moment, ctx: EffectContext): ParsedText => parseEffects(textNow(def, moment, ctx), ctx.x);

const PAY_FOR = /^you may pay ((?:\{[^}]+\})+)\. if you do, ([^\n]+)$/;

/** Quick chips for what a card's text asks for at this moment. */
export function suggestedActions(def: CardDef, moment: "resolve" | Moment, ctx: EffectContext): Suggestion[] {
  const text = textNow(def, moment, ctx);
  const paid = text.match(PAY_FOR);
  if (paid && ctx.cardId) {
    const cost = paid[1].toUpperCase();
    return [{ label: `Pay ${cost}: ${parseEffects(paid[2]).modes[0].effects.map(effectLabel).join(", ").toLowerCase() || "use it"}`, actions: [{ type: "activate", card: ctx.cardId, text: `${cost}: ${capital(paid[2])}` }], needs: null }];
  }
  const { modes } = parseEffects(text, ctx.x);
  const player = ctx.player === undefined ? undefined : ctx.player === ctx.seat ? "you" : ctx.table?.players[ctx.player].name;
  const searches = modes.some((mode) => mode.unknown.some((part) => part.startsWith("search your library")));
  const chips = modes.flatMap((mode) => [...mode.effects, ...mode.conditional]).filter((effect) => effect.kind !== "explore" && effect.kind !== "populate").map((effect): Suggestion => {
    const actions = effectActions(effect, ctx, def);
    const open = openMarks(actions);
    const either = effect.kind === "damage" && !effect.all && effect.what && effect.who;
    return { label: labelFor(effect, player), actions, needs: (open.card || open.player) && either ? "target" : open.card ? "card" : open.player ? "player" : null };
  });
  // The library can be opened even when what to look for was not understood. Closing it is a shuffle.
  return searches ? [{ label: "Search library", actions: [{ type: "search", open: true }], needs: null }, ...chips] : chips;
}

/* ---------- effects that need nobody ---------- */

/** Something else to do or decide around the spell. */
const EXTRA = /^(?:kicker|multikicker|overload|buyback|storm|cascade|rebound|replicate|entwine|escalate|spree|bargain|splice|casualty|conspire|demonstrate|gravestorm)\b/;
/** Text that leaves something to a player, or that the reader leaves out. */
const LEFT_OPEN = /\byou may\b|\bup to (?!one\b)|"|^this ability |\bthis ability triggers/m;

/** Same check for the table, the buttons it offers, and a bot answering one. */
export function answerActions(table: Table, item: Waiting, targets: readonly TargetRef[], modes?: readonly number[]): Action[] | null {
  return certainActions(table, { ...item, kind: "ability", targets, x: 0, done: 0 }, { subject: item.subject, modes, agreed: true });
}

interface Chosen {
  readonly subject?: CardId;
  /** The bullets that were chosen. */
  readonly modes?: readonly number[];
  /** Its player said yes to "you may". */
  readonly agreed?: boolean;
}

export const FIGHT = "target creature you control fights target creature you don't control.";

/** A fight deals power both ways, without combat steps. Leave unusual damage to the players. */
export function fightDamage(table: Table, seat: Seat, own: TableCard, foe: TableCard): [number, number] | null {
  if (own.controller !== seat || groupOf(table, seat).includes(foe.controller) || hasKeyword(table, foe, "hexproof")) return null;
  for (const card of [own, foe]) {
    if (card.zone !== "battlefield" || card.phasedOut || !isType(table, card, "creature") || card.counters.Shield || protectionsOf(table, card).length) return null;
    if (["shroud", "deathtouch", "lifelink", "wither", "infect"].some((k) => hasKeyword(table, card, k))) return null;
  }
  const a = effectivePT(table, own)?.power;
  const b = effectivePT(table, foe)?.power;
  return a == null || b == null ? null : [Math.max(0, b), Math.max(0, a)];
}

/** The target's controller gets the choice, even if the target changes zones. */
const BASIC_SEARCH = /^(?:destroy|exile) target [^.]+\. (its controller may search their library for a basic land card, put (?:that card|it) onto the battlefield( tapped)?, then shuffle\.)$/;

/**
 * The actions that carry out all of what just resolved, or null when anything about it is left to
 * a player: a choice, a missing or lost target, or another card that may change the outcome.
 */
export function certainActions(table: Table, item: ResolvedItem, { subject, modes: picked, agreed = false }: Chosen = {}): Action[] | null {
  const def = table.defs[item.defId];
  const source = cardAt(table, item.cardId);
  const spell = !item.text && !(source?.zone === "battlefield");
  const context: EffectContext = { seat: item.seat, table, targets: item.targets, cardId: item.cardId, x: item.x, kicked: item.kicked, face: item.face, player: item.player, amount: item.amount, subject };
  const moment = spell ? "resolve" : "enters";
  const raw = textNow(def, moment, { ...context, text: item.text || undefined });
  const search = raw.match(BASIC_SEARCH);
  const text = search ? raw.slice(0, -search[1].length).trimEnd() : raw;
  const counted = text !== (item.text ? abilityEffect(item.text, def) : effectText(def, item.face, moment, item.kicked));
  if (!text) return counted ? [] : null;
  const parsed = parseEffects(text, item.x);
  if (spell && additionalCost(def.faces[item.face]) === null) return null;
  if (text === FIGHT && spell) {
    const [a, b] = item.targets.map((t) => t.kind === "card" ? cardAt(table, t.id) : undefined);
    if (item.targets.length !== 2 || !a || !b || battlefield(table).some((card) => interferes(table, card))) return null;
    const damage = fightDamage(table, item.seat, a, b);
    if (!damage) return null;
    return [a, b].flatMap((card, i) => damage[i] ? [{ type: "damageCard" as const, card: card.id, amount: damage[i] }] : []);
  }
  const [single] = parsed.modes;
  const [back] = single.effects;
  if (back?.kind === "return" && back.upTo !== undefined && single.effects.length === 1 && !single.unknown.length && !single.conditional.length && !text.includes("you may") && !text.includes("•") && spell) {
    if (item.targets.length > back.upTo || item.targets.some((t) => t.kind !== "card") || new Set(item.targets.map((t) => t.kind === "card" && t.id)).size !== item.targets.length || battlefield(table).some((c) => interferes(table, c))) return null;
    return item.targets.length ? effectActions(back, context) : [];
  }
  const simple = harmless(text, item) || IMPULSE.test(text) || text === "you may play an additional land this turn.";
  if (/\b(?:if|when) you do,/.test(text) && !simple) return null;
  if (LEFT_OPEN.test(agreed || simple ? text.replace(/\byou may\b/g, "") : text)) return null;
  if (spell && faceInfo(def.faces[item.face], def).lines.some((line) => EXTRA.test(line) && !(line.startsWith("kicker ") && kicker(def.faces[item.face])))) return null;
  const modes = picked ? parsed.modes.filter((_, i) => picked.includes(i)) : parsed.modes;
  if (modes.length === 0 || (modes.length > 1 && !picked)) return null;
  // A number that turned out to be nothing leaves nothing to do.
  const effects = modes.flatMap((mode) => mode.effects).filter((effect) => !(counted && "n" in effect && effect.n === 0));
  const conditional = modes.flatMap((mode) => mode.conditional);
  const unknown = modes.flatMap((mode) => mode.unknown);
  if (counted && !conditional.length && !unknown.length && !effects.length) return [];
  if (effects.length === 0 || conditional.length > 0 || unknown.length > 0) return null;
  const aims = text.match(/\btarget\b/g)?.length ?? 0;
  const targets = aims ? item.targets : [];
  // What was chosen for a permanent spell is what an Aura goes on, not what its trigger aims at.
  if (aims > 1 || targets.length !== aims || (aims && !spell && !item.text)) return null;
  if (battlefield(table).some((card) => interferes(table, card))) return null;
  const ctx = { ...context, targets };
  // Damage to nobody but players with protection from everything does nothing.
  const wasted = (effect: Effect) => {
    const hit = effect.kind === "damage" && effect.who && !effect.what ? seatsFor(effect.who, ctx) : [];
    return hit.length > 0 && hit.every((seat) => seat !== ANY_SEAT && isProtected(table, seat));
  };
  const real = effects.filter((effect) => !wasted(effect) && !(effect.kind === "destroy" && effect.all && !effectActions(effect, ctx).length));
  if (real.length === 0) return [];
  const actions = real.map((effect) => (certain(effect, ctx, text, source) ? effectActions(effect, ctx, def) : []));
  const all = actions.flat();
  if (search) {
    const [move] = all;
    if (move?.type !== "move" || move.cards.length !== 1 || all.length !== 1) return null;
    move.basicSearch = search[2] ? "tapped" : "battlefield";
  }
  const { card, player } = openMarks(all);
  return card || player || actions.some((own) => own.length === 0) ? null : all;
}

/** "You may" that nobody turns down: an opponent loses life, you gain some, or a quest counter goes on the card itself. */
function harmless(text: string, { seat, player }: ResolvedItem): boolean {
  if (!/\byou may\b/.test(text)) return false;
  const [{ effects, conditional, unknown }, ...more] = parseEffects(text).modes;
  return more.length + conditional.length + unknown.length === 0 && effects.every((effect) => (effect.kind === "life"
    ? effect.n > 0 ? effect.who === "you" : effect.who === "opponents" || (effect.who === "that" && player !== undefined && player !== seat)
    : effect.kind === "counters" && effect.on === "self" && effect.name === "quest"));
}

function certain(effect: Effect, ctx: EffectContext, text: string, source: TableCard | undefined): boolean {
  const table = ctx.table!;
  const { seat } = ctx;
  if ("n" in effect && !(Math.abs(effect.n) > 0)) return false;
  // "It" after a target may be that target.
  if ("on" in effect && effect.on === "self" && (ctx.targets!.length > 0 || source?.zone !== "battlefield")) return false;
  const [target] = ctx.targets!;
  if (target?.kind === "seat" && table.players[target.seat].eliminated) return false;
  if (target?.kind === "seat" && "who" in effect && effect.who === "targetOpponent" && !livingOpponents(table, seat).includes(target.seat)) return false;
  const chosen = target?.kind === "card" ? cardAt(table, target.id) : undefined;
  if (target?.kind === "card" && !chosen) return false;
  if (chosen && "what" in effect && effect.what && !("all" in effect && effect.all)) {
    const grave = effect.kind === "return";
    if (chosen.zone !== (grave ? "graveyard" : "battlefield") || chosen.phasedOut || !matchesFilter(table, seat, chosen, effect.what, ctx.cardId ?? undefined, grave)) return false;
    if (grave && chosen.owner !== seat && text.includes("your graveyard")) return false;
    if (!grave && (hasKeyword(table, chosen, "shroud") || protectionsOf(table, chosen).length || (!groupOf(table, seat).includes(chosen.controller) && hasKeyword(table, chosen, "hexproof")))) return false;
  }
  const hit = ({ what, all }: { what: CardFilter | null; all: boolean }) => cardsFor(what, all, ctx).filter((id) => id !== ANY_CARD);
  switch (effect.kind) {
    case "copy": return !!chosen && !chosen.faceDown;
    case "return": return effect.all || !!chosen;
    case "discard": return effect.who !== "you";
    case "populate": case "explore": case "search": case "select": case "scry": case "surveil": case "proliferate": return false;
    case "destroy": return hit(effect).every((id) => !table.cards[id].counters.Shield && (effect.all || !hasKeyword(table, table.cards[id], "indestructible")));
    case "damage":
      return !(source && (effect.what && !(effect.who && target?.kind === "seat") ? ["deathtouch", "lifelink", "infect", "wither"] : ["infect"]).some((keyword) => hasKeyword(table, source, keyword)))
        && hit(effect).every((id) => protectionsOf(table, table.cards[id]).length === 0);
    case "transform": return source?.zone === "battlefield";
    case "counterSpell": {
      const item = target?.kind === "stack" ? table.stack.find((other) => other.id === target.id) : undefined;
      const card = item?.kind === "spell" ? cardAt(table, item.cardId) : undefined;
      if (effect.nextMainMana && (!card || card.faceDown || !card.defId || table.defs[card.defId]?.faces.length !== 1)) return false;
      return card !== undefined && matchesFilter(table, seat, card, effect.what, undefined, true) && !infoOf(table, card).text.includes("can't be countered");
    }
    default: return true;
  }
}
