// Mana: what a permanent can make, what a spell costs, and which sources to tap.
import type { CardFace, ManaKind } from "../cards/types.ts";
import { activeSeats, livingOpponents } from "./presets.ts";
import { additionalCost, kicker } from "./effects.ts";
import { sacrificeable } from "./choices.ts";
import { counterName } from "./counter-names.ts";
import { cardAt, defOf, faceOf, landRules, permitFor } from "./table.ts";
import type { Table, TableCard, TablePlayer } from "./table.ts";
import { addedLandTypes, countPhrase, measure, faceInfo, infoOf, isSick, isType, matchesFilter, parseFilter, readNumber } from "./text.ts";
import type { CardId, ManaPool, Seat } from "./types.ts";

export const MANA_KINDS: readonly ManaKind[] = ["W", "U", "B", "R", "G", "C"];
const BIT: Readonly<Record<string, number>> = { W: 1, U: 2, B: 4, R: 8, G: 16, C: 32 };
const ANY_COLOR = 31;
/** A unit of mana is the set of kinds it may be, as bits. */
type Unit = number;

export const emptyPool = (): ManaPool => ({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
const bitCount = (mask: number) => { let n = 0; for (let m = mask; m; m &= m - 1) n++; return n; };
const kindOf = (mask: Unit): ManaKind => MANA_KINDS[31 - Math.clz32(mask & -mask)];

/* ---------- what a permanent makes ---------- */

export interface ManaOption {
  readonly units: readonly Unit[];
  readonly life: number;
  /** The source is sacrificed, like a Treasure. */
  readonly sacrifice: boolean;
  /** Needs {1} put in first, like a Signet. */
  readonly filter: boolean;
  /** Mana to pay first, for a source like Cabal Coffers. Only when a player taps it on purpose. */
  readonly price?: string;
  /** What to sacrifice for it: "a creature". */
  readonly gives?: string;
}

interface ManaAbility extends ManaOption {
  /** Repeat the units for each of these. */
  readonly per: string | null;
  /** Has a cost or restriction that is not worked out automatically. */
  readonly manual: boolean;
  readonly minLands?: number;
}

const abilityCache = new WeakMap<CardFace, readonly ManaAbility[]>();
const BASIC_TYPES: Readonly<Record<string, string>> = { plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G" };

function parseAdded(phrase: string): { choices: Unit[][]; per: string | null } | null {
  const [, body, per = null] = phrase.replace(/^x (mana of any one color), where x is the number of /, "one $1 for each ").match(/^(.*?)(?: for each (.*))?$/)!;
  const scaled = phrase.match(/^x mana in any combination of colors, where x is the number of (.+)$/);
  if (scaled) return { choices: [[ANY_COLOR]], per: scaled[1] };
  const any = body.match(/^(\w+) mana (?:of any (one )?(?:color|type)|in any combination of (?:colors|(.*)$)|of the chosen color)/);
  if (any) {
    const count = readNumber(any[1]);
    if (!(count > 0)) return null;
    const listed = any[3] ? [...any[3].matchAll(/\{([wubrgc])\}/g)].reduce((mask, m) => mask | BIT[m[1].toUpperCase()], 0) : 0;
    if ((count > 1 || per) && any[2]) return { choices: [1, 2, 4, 8, 16].map((bit) => Array<Unit>(count).fill(bit)), per };
    return { choices: [Array<Unit>(count).fill(listed || ANY_COLOR)], per };
  }
  if (/\bamount\b|\bx\b/.test(body)) return null;
  const runs = body.split(/,? or |, /).map((run) => (run === "one mana of the chosen color" ? [ANY_COLOR] : [...run.matchAll(/\{([wubrgc])\}/g)].map((m) => BIT[m[1].toUpperCase()])));
  if (runs.length === 0 || runs.some((run) => run.length === 0)) return null;
  if (runs.every((run) => run.length === 1)) return { choices: [[runs.reduce((mask, run) => mask | run[0], 0)]], per };
  return { choices: runs, per };
}

/** The ways this face can make mana. Several entries = choose one. */
export function manaAbilities(face: CardFace, producedMana: readonly ManaKind[] = []): readonly ManaAbility[] {
  let abilities = abilityCache.get(face);
  if (abilities) return abilities;
  const info = faceInfo(face);
  const found: ManaAbility[] = [];
  const plain = { life: 0, sacrifice: false, filter: false, per: null, manual: false };
  const basics = info.types.has("land") ? Object.entries(BASIC_TYPES).reduce((mask, [type, kind]) => (info.types.has(type) ? mask | BIT[kind] : mask), 0) : 0;
  if (basics) found.push({ ...plain, units: [basics] });
  for (const line of info.lines) {
    const m = line.match(/^(?:[a-z][a-z ]* — )?([^:"]+): (.*?[.,] )??add ([^.]+)\.?(.*)$/);
    const costs = m?.[1].split(", ") ?? [];
    // Abilities that do not use the card up, like sacrifice outlets, are activated instead.
    if (!m || !(costs.includes("{t}") || costs.includes("sacrifice ~"))) continue;
    const price = costs.filter((cost) => /^(?:\{\d+\})+$/.test(cost) && cost !== "{1}").join("").toUpperCase();
    const gives = costs.map((cost) => cost.match(/^sacrifice (an? .+)$/)?.[1]).find((what) => what !== undefined);
    const more = { ...(price && { price }), ...(gives && { gives }) };
    if (/^an amount of mana of that color equal to your devotion to that color/.test(m[3])) {
      for (const bit of [1, 2, 4, 8, 16]) found.push({ ...plain, ...more, units: [bit], per: DEVOTION, manual: true });
      continue;
    }
    const added = parseAdded(m[3]);
    if (!added) {
      found.push({ ...plain, units: [producedMana.reduce((mask, kind) => mask | BIT[kind], 0) || ANY_COLOR], manual: true });
      continue;
    }
    const life = Number(m[1].match(/pay (\d+) life/)?.[1] ?? 0) + Number(m[4].match(/~ deals (\d+) damage to you/)?.[1] ?? 0);
    const known = costs.every((cost) => /^(?:\{t\}|\{1\}|sacrifice ~|pay \d+ life)$/.test(cost));
    const limit = m[4].match(/^ activate only if you control (\w+) or more lands\.$/);
    const minLands = limit && readNumber(limit[1]);
    const manual = m[2] !== undefined || /^[^:]* — /.test(line) || !known || !costs.includes("{t}") || (!minLands && /spend this mana only|activate/.test(m[4]));
    for (const units of added.choices) {
      found.push({ units, per: added.per, life, sacrifice: costs.includes("sacrifice ~"), filter: costs.includes("{1}"), manual, ...(minLands && { minLands }), ...more });
    }
  }
  if (found.length === 0 && producedMana.length > 0 && info.types.has("land") && !info.text.includes("add ")) {
    found.push({ ...plain, units: [producedMana.reduce((mask, kind) => mask | BIT[kind], 0)] });
  }
  abilities = found.sort((a, b) => a.life - b.life);
  abilityCache.set(face, abilities);
  return abilities;
}

const DEVOTION = "devotion";

/** Mana symbols of these colors in the costs of what this seat controls. */
function devotion(table: Table, seat: Seat, mask: number): number {
  let total = 0;
  for (const id of table.players[seat].battlefield) {
    const card = table.cards[id];
    if (!card.faceDown && !card.phasedOut) total += parseCost(faceOf(table, card).manaCost).pips.filter((pip) => pip.mask & mask).length;
  }
  return total;
}

/** What other permanents add to the lands of this seat. */
interface LandHelp {
  /** Kinds every land can make, thanks to a card like Urborg. */
  readonly kinds: readonly number[];
  /** "Whenever you tap a Swamp for mana, add an additional {B}." */
  readonly extra: readonly { readonly type: string; readonly unit: Unit }[];
}

function landHelp(table: Table, seat: Seat): LandHelp {
  const extra = table.players[seat].battlefield.flatMap((id) => {
    const card = table.cards[id];
    const m = card.faceDown || card.phasedOut ? null : infoOf(table, card).text.match(/whenever you tap an? (plains|island|swamp|mountain|forest) for mana, add an additional \{([wubrgc])\}/);
    return m ? [{ type: m[1], unit: BIT[m[2].toUpperCase()] }] : [];
  });
  return { kinds: addedLandTypes(table).map((type) => BIT[BASIC_TYPES[type]]), extra };
}

function optionsNow(table: Table, card: TableCard, includeManual: boolean, help = landHelp(table, card.controller)): ManaOption[] {
  const out: ManaOption[] = [];
  const { text } = infoOf(table, card);
  const plain = { life: 0, sacrifice: false, filter: false };
  // Chrome Mox: the colors of the card exiled with it.
  if (text.includes("the exiled card's colors") && (card.linked || table.rules.autoSteps)) {
    const exiled = cardAt(table, card.linked);
    const mask = exiled?.zone === "exile" ? (defOf(table, exiled)?.colors ?? []).reduce((all, color) => all | BIT[color], 0) : 0;
    return mask ? [{ ...plain, units: [mask] }] : [];
  }
  const instead = text.match(/if ~ has an? ([a-z]+) counter on it, instead add one mana of any color/);
  if (instead && card.counters[counterName(instead[1])]) return [{ ...plain, units: [ANY_COLOR] }];
  for (const ability of manaAbilities(faceOf(table, card), defOf(table, card)?.producedMana)) {
    if (ability.manual && !includeManual) continue;
    if (ability.minLands && countPhrase(table, card.controller, "lands you control")! < ability.minLands) continue;
    if (!ability.per) { out.push(ability); continue; }
    const times = ability.per === DEVOTION ? devotion(table, card.controller, ability.units[0]) : countPhrase(table, card.controller, ability.per, card.id) ?? 0;
    if (times > 0) out.push({ ...ability, units: Array.from({ length: times }, () => ability.units).flat() });
  }
  if (!isType(table, card, "land") || (!help.kinds.length && !help.extra.length)) return out;
  // The free way first: it is what a player means by tapping the land for that color.
  for (const kind of help.kinds) if (!out.some((option) => option.units.length === 1 && option.units[0] & kind && !option.life && !option.sacrifice && !option.filter && !option.price)) out.unshift({ units: [kind], life: 0, sacrifice: false, filter: false });
  const extra = help.extra.flatMap(({ type, unit }) => (isType(table, card, type) ? [unit] : []));
  return extra.length ? out.map((option) => ({ ...option, units: [...option.units, ...extra] })) : out;
}

/** What tapping this permanent for `kind` adds. Unknown abilities add one, as the player asked. */
export function manaFor(table: Table, card: TableCard, kind: ManaKind): ManaOption {
  const bit = BIT[kind];
  const option = optionsNow(table, card, true).find((o) => o.units.some((unit) => unit & bit));
  if (!option) return { units: [bit], life: 0, sacrifice: false, filter: false };
  return { ...option, units: option.units.map((unit) => (unit & bit ? bit : unit & -unit)) };
}

/** Kinds this permanent can be tapped for, in WUBRGC order. */
export function manaChoices(table: Table, card: TableCard): ManaKind[] {
  const mask = optionsNow(table, card, true).reduce((all, option) => option.units.reduce((m, unit) => m | unit, all), 0);
  return MANA_KINDS.filter((kind) => mask & BIT[kind]);
}

export const addUnits = (pool: ManaPool, units: readonly Unit[]): void => {
  for (const unit of units) pool[kindOf(unit)]++;
};

/* ---------- sources ---------- */

export interface ManaSource {
  readonly card: CardId;
  readonly options: readonly ManaOption[];
  /** Lower is tapped first. */
  readonly weight: number;
}

/** Permanents this seat can use for mana right now. */
export function manaSources(table: Table, seat: Seat): ManaSource[] {
  const found: { card: TableCard; options: ManaOption[]; mask: number }[] = [];
  const perKind = [0, 0, 0, 0, 0, 0];
  const help = landHelp(table, seat);
  for (const id of table.players[seat].battlefield) {
    const card = table.cards[id];
    if (card.phasedOut || card.faceDown || card.attacking) continue;
    // Bots may spend a mana token even if it just arrived or is tapped.
    // A human decides when to give up a creature, and blocks stay intact.
    const spend = card.isToken && !card.blocking && table.players[seat].kind === "bot"
      && /^sacrifice ~: add \{[wubrgc]\}\.$/.test(infoOf(table, card).text);
    if (card.tapped && !spend) continue;
    if (manaAbilities(faceOf(table, card), defOf(table, card)?.producedMana).length === 0 && !(help.kinds.length && isType(table, card, "land"))) continue;
    if (!spend && isSick(table, card)) continue;
    const options = optionsNow(table, card, spend, help);
    if (options.length === 0) continue;
    const mask = options.reduce((all, option) => option.units.reduce((m, unit) => m | unit, all), 0);
    for (let i = 0; i < 6; i++) if (mask & (1 << i)) perKind[i]++;
    found.push({ card, options, mask });
  }
  return found
    .map(({ card, options, mask }) => {
      // Keep flexible, scarce and fragile sources for later.
      let scarcity = 0;
      for (let i = 0; i < 6; i++) if (mask & (1 << i)) scarcity = Math.max(scarcity, 9 - Math.min(9, perKind[i]));
      const first = options[0];
      const weight = bitCount(mask) * 10 + scarcity + (first.sacrifice ? 200 : 0) + first.life * 60 + (first.filter ? 15 : 0) + (isType(table, card, "creature") ? 5 : 0);
      return { card: card.id, options, weight };
    })
    .sort((a, b) => a.weight - b.weight);
}

/** Most mana this seat could have right now, ignoring colors. */
export function manaCapacity(pool: ManaPool, sources: readonly ManaSource[]): number {
  let total = MANA_KINDS.reduce((sum, kind) => sum + pool[kind], 0);
  for (const source of sources) total += Math.max(...source.options.map((o) => o.units.length - (o.filter ? 1 : 0)));
  return total;
}

/* ---------- costs ---------- */

export interface Pip {
  readonly mask: number;
  /** May be paid with this much generic mana instead ({2/W}). */
  readonly generic?: number;
  /** May be paid with this much life instead ({W/P}). */
  readonly life?: number;
}
export interface Cost {
  readonly generic: number;
  readonly pips: readonly Pip[];
}

const costCache = new Map<string, Cost>();
export function parseCost(text: string, x = 0): Cost {
  const saved = x === 0 && costCache.get(text);
  if (saved) return saved;
  let generic = 0;
  const pips: Pip[] = [];
  for (const [, symbol] of text.toUpperCase().matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(symbol)) generic += Number(symbol);
    else if (/^[XYZ]$/.test(symbol)) generic += x;
    else if (symbol === "S") generic += 1;
    else {
      const parts = symbol.split("/");
      const mask = parts.reduce((all, part) => all | (BIT[part] ?? 0), 0);
      if (mask) pips.push({ mask, ...(/^\d+$/.test(parts[0]) && { generic: Number(parts[0]) }), ...(parts.includes("P") && { life: 2 }) });
    }
  }
  const cost = { generic, pips };
  if (x === 0) {
    if (costCache.size > 2000) costCache.clear();
    costCache.set(text, cost);
  }
  return cost;
}

export const costSize = (cost: Cost): number => cost.generic + cost.pips.length;
export const plusGeneric = (cost: Cost, extra: number): Cost => (extra === 0 ? cost : { ...cost, generic: cost.generic + extra });

/** The mana cost text used for a card where it is now; null when it cannot be paid with mana. */
export function costText(table: Table, card: TableCard, face: number): string | null {
  const printed = defOf(table, card)?.faces[face];
  if (!printed) return null;
  const flashback = card.zone === "graveyard" && !table.fromGrave?.includes(card.owner) && printed.oracleText.match(/Flashback(?: |—)((?:\{[^}]+\})+)/);
  return flashback ? flashback[1] : printed.manaCost || null;
}

/** The normal cost is still available to a player who wants to pay it. */
export function commanderFree(table: Table, card: TableCard, face = 0): boolean {
  const printed = defOf(table, card)?.faces[face];
  return !!printed && card.zone === "hand" && faceInfo(printed).lines.includes("if you control a commander, you may cast ~ without paying its mana cost.")
    && table.players[card.controller].battlefield.some((id) => table.cards[id].isCommander && !table.cards[id].phasedOut);
}

/** The same permanent can tap to pay and then be sacrificed, but cannot be sacrificed twice. */
export function reserving(sources: readonly ManaSource[], victim?: CardId): readonly ManaSource[] {
  return victim ? sources.map((s) => s.card !== victim ? s : { ...s, options: s.options.filter((o) => !o.sacrifice) }).filter((s) => s.options.length) : sources;
}

/** Full cost to cast a card from where it is, commander tax included. */
export function castCost(table: Table, card: TableCard, face = 0, x = 0, kicked = false): Cost | null {
  const text = costText(table, card, face);
  const permit = card.zone === "exile" ? table.permits?.find((each) => each.card === card.id) : undefined;
  if (text === null && !permit?.free) return null;
  const extra = kicked ? kicker(defOf(table, card)!.faces[face])?.cost : "";
  if (extra === undefined) return null;
  const printed = plusGeneric(parseCost((permit?.free ? "" : text) + extra, x), commanderTax(card));
  const cost = permit?.anyMana ? { generic: printed.generic, pips: printed.pips.map((pip) => ({ ...pip, mask: 63 })) } : printed;
  return { ...cost, generic: Math.max(0, cost.generic - discount(table, card, face, permit?.seat ?? card.controller)) };
}

/** Only generic mana can be saved. Keep the multiplier unevaluated until payment. */
export function readDiscount(line: string) {
  if (line === "undaunted") return { amount: 1, per: "opponents" };
  const outside = line.match(/^spells you cast (but don't own|from anywhere other than your hand|from your graveyard or from exile) cost \{(\d+)\} less to cast\.$/);
  if (outside) return { filter: parseFilter("spell")!, zone: outside[1], amount: Number(outside[2]) };
  const chosen = line.match(/^creature spells( you cast)? of the chosen type cost \{(\d+)\} less to cast\.$/);
  if (chosen) return { filter: parseFilter("creature of the chosen type")!, amount: Number(chosen[2]), global: !chosen[1] };
  const self = line.match(/^~ costs \{(\d+)\} less to cast for each (.+)\.$/);
  const affinity = line.match(/^affinity for ([a-z-]+)$/);
  const power = line.match(/^~ costs \{x\} less to cast, where x is the (greatest power among|total power of) creatures you control\.$/);
  if (power) return { power: power[1], amount: 1 };
  const first = line.match(/^the first (?:(creature|artifact|instant|sorcery|enchantment|noncreature) )?spell you cast each turn costs \{(\d+)\} less to cast\.$/);
  const spells = line.match(/^((?:[a-z-]+ )*)spells you cast( with (?:power|mana value) \d+ or (?:less|greater))? cost \{(\d+)\} less to cast(?: for each (.+))?\.$/);
  if (!self && !affinity && !first && !spells) return null;
  const per = affinity ? affinity[1] + " you control" : self?.[2] ?? spells?.[4];
  if (per && !/^(?:[a-z-]+ ){1,3}(?:you control|your opponents control|on the battlefield|in your graveyard)$|^instant and sorcery card in your graveyard$|^attacking creature$|^(?:[+-]\d\/[+-]\d|[a-z]+) counter on ~$/.test(per)) return null;
  const filter = first ? parseFilter(first[1] ?? "spell") : spells ? parseFilter(spells[1] + "spell" + (spells[2] ?? "")) : null;
  if ((spells || first) && !filter) return null;
  return { filter, first: first ? first[1] ?? "spell" : null, amount: Number(self?.[1] ?? spells?.[3] ?? first?.[2] ?? 1), per };
}

const discounts = new WeakMap<CardFace, NonNullable<ReturnType<typeof readDiscount>>[]>();
export function reductions(face: CardFace) {
  let saved = discounts.get(face);
  if (!saved) discounts.set(face, (saved = faceInfo(face).lines.flatMap((line) => readDiscount(line) ?? [])));
  return saved;
}

/** Record only public spell types, even when the spell leaves the stack or is countered. */
export function castMarks(table: Table, card: TableCard): string[] {
  const types = infoOf(table, card).types;
  const marks = ["spell", types.has("creature") ? "creature" : "noncreature", ...["artifact", "instant", "sorcery", "enchantment"].filter((type) => types.has(type))];
  return marks.map((type) => `cast:${card.controller}:${type}`);
}

function discount(table: Table, card: TableCard, face: number, seat: Seat): number {
  let less = 0;
  const spell = card.face === face ? card : { ...card, face };
  const apply = (source: TableCard, own: boolean) => {
    for (const rule of reductions(faceOf(table, source))) {
      if (source.controller !== seat && !own && !rule.global) continue;
      if (rule.power) {
        if (!own) continue;
        less += Math.max(0, measure(table, `the ${rule.power} creatures you control`, "", { seat }) ?? 0);
        continue;
      }
      if (own !== !rule.filter || (rule.filter && !matchesFilter(table, seat, spell, rule.filter, source.id, true))) continue;
      if (rule.zone && !(rule.zone === "but don't own" ? spell.owner !== seat : rule.zone === "from anywhere other than your hand" ? spell.zone !== "hand" : spell.zone === "graveyard" || spell.zone === "exile")) continue;
      if (rule.first && table.handled?.includes(`cast:${seat}:${rule.first}`)) continue;
      const counter = rule.per?.match(/^(.+) counter on ~$/);
      const times = rule.per === "opponents" ? livingOpponents(table, seat).length : counter ? source.counters[counterName(counter[1])] ?? 0 : rule.per ? countPhrase(table, seat, rule.per, source.id) ?? 0 : 1;
      less += rule.amount * times;
    }
  };
  apply(spell, true);
  for (const player of table.players) for (const id of player.battlefield) {
    const source = table.cards[id];
    if (player.seat !== seat && !source.chosenType) continue;
    if (!source.faceDown && !source.phasedOut) apply(source, false);
  }
  return less;
}

export const commanderTax = (card: TableCard): number => (card.isCommander && card.zone === "command" ? card.commanderCasts * 2 : 0);

/* ---------- solver ---------- */

interface Payment {
  readonly taps: readonly { readonly card: CardId; readonly sacrifice: boolean }[];
  readonly life: number;
  /** Pool after paying; surplus from big sources stays here. */
  readonly pool: ManaPool;
}

const STEP_LIMIT = 20000;

/**
 * Finds sources to tap for a cost. Colored symbols are matched by backtracking,
 * scarcest first; generic mana then takes the least useful sources left.
 * Mana from filter sources never pays for a filter, so results are always playable.
 */
export function solve(cost: Cost, pool: ManaPool, sources: readonly ManaSource[]): Payment | null {
  const least = cost.generic + cost.pips.reduce((n, pip) => n + (pip.life ? 0 : 1), 0);
  if (manaCapacity(pool, sources) < least) return null;

  const units: { mask: Unit; filtered: boolean; pooled: boolean; used: boolean }[] = [];
  MANA_KINDS.forEach((kind) => {
    for (let i = 0; i < Math.min(pool[kind], costSize(cost) + cost.pips.length + sources.length); i++) units.push({ mask: BIT[kind], filtered: false, pooled: true, used: false });
  });
  const pooledUnits = units.length;
  const supply = (pip: Pip) => units.filter((u) => u.mask & pip.mask).length + sources.filter((s) => s.options.some((o) => o.units.some((u) => u & pip.mask))).length;
  const pips = cost.pips.map((pip) => ({ pip, supply: supply(pip) })).sort((a, b) => a.supply - b.supply).map((entry) => entry.pip);
  const taken: (ManaOption | null)[] = sources.map(() => null);
  let steps = 0;

  const tap = (index: number, option: ManaOption) => {
    taken[index] = option;
    for (const mask of option.units) units.push({ mask, filtered: option.filter, pooled: false, used: false });
  };
  const untap = (index: number, option: ManaOption) => {
    taken[index] = null;
    units.length -= option.units.length;
  };

  const assign = (at: number, generic: number, life: number): Payment | null => {
    if (++steps > STEP_LIMIT) return null;
    if (at === pips.length) return payGeneric(generic, life);
    const pip = pips[at];
    const tried = new Set<string>();
    const free = units.filter((u) => !u.used && u.mask & pip.mask).sort((a, b) => bitCount(a.mask) - bitCount(b.mask));
    for (const unit of free) {
      const key = `${unit.mask}/${unit.filtered}`;
      if (tried.has(key)) continue;
      tried.add(key);
      unit.used = true;
      const paid = assign(at + 1, generic, life);
      if (paid) return paid;
      unit.used = false;
    }
    for (let i = 0; i < sources.length; i++) {
      if (taken[i]) continue;
      for (const option of sources[i].options) {
        const best = option.units.reduce((pick, mask, index) => (mask & pip.mask && (pick < 0 || bitCount(mask) < bitCount(option.units[pick])) ? index : pick), -1);
        if (best < 0) continue;
        const key = `${option.units.join()}/${option.filter}/${option.life}/${option.sacrifice}/${sources[i].options.length}`;
        if (tried.has(key)) continue;
        tried.add(key);
        tap(i, option);
        units[units.length - option.units.length + best].used = true;
        const paid = assign(at + 1, generic, life + option.life);
        if (paid) return paid;
        untap(i, option);
      }
    }
    if (pip.generic) {
      const paid = assign(at + 1, generic + pip.generic, life);
      if (paid) return paid;
    }
    return pip.life ? assign(at + 1, generic, life + pip.life) : null;
  };

  const payGeneric = (generic: number, life: number): Payment | null => {
    const filters = taken.filter((option) => option?.filter).length;
    let owed = generic + filters;
    let unfiltered = 0; // plain mana spent here; it must cover every filter
    const spent: typeof units = [];
    const spend = (unit: (typeof units)[number]) => { unit.used = true; spent.push(unit); owed--; if (!unit.filtered) unfiltered++; };
    // Floating mana first: colorless, then whatever there is most of.
    const amount = (mask: Unit) => (mask === 32 ? 1000 : pool[kindOf(mask)]);
    const floating = units.filter((u) => !u.used).sort((a, b) => Number(a.pooled) - Number(b.pooled) || amount(b.mask) - amount(a.mask) || bitCount(a.mask) - bitCount(b.mask));
    for (const unit of floating) if (owed > 0) spend(unit);
    const tapped: [number, ManaOption][] = [];
    const use = (index: number, option: ManaOption) => {
      tap(index, option);
      tapped.push([index, option]);
      life += option.life;
      for (const unit of units.slice(-option.units.length)) if (owed > 0) spend(unit);
    };
    const pickGeneric = (index: number) => sources[index].options.filter((o) => !o.filter).reduce<ManaOption | null>((a, b) => (!a || (b.units.length > a.units.length && b.life <= a.life) ? b : a), null);
    // Big sources that fit whole, then singles, then whatever overshoots least.
    for (const pass of ["big", "single", "rest"] as const) {
      for (let i = 0; i < sources.length && owed > 0; i++) {
        const option = taken[i] ? null : pickGeneric(i);
        if (!option) continue;
        const size = option.units.length;
        if (pass === "big" ? size > 1 && size <= owed && !option.sacrifice : pass === "single" ? size === 1 : true) use(i, option);
      }
    }
    let used = filters;
    for (let i = 0; i < sources.length && owed > 0; i++) {
      const option = taken[i] ? undefined : sources[i].options.find((o) => o.filter);
      if (!option) continue;
      used++;
      owed++;
      use(i, option);
    }
    if (owed === 0 && used <= unfiltered) {
      const left = emptyPool();
      for (const kind of MANA_KINDS) left[kind] = pool[kind];
      for (let i = 0; i < units.length; i++) {
        const kind = kindOf(units[i].mask);
        if (i < pooledUnits) { if (units[i].used) left[kind]--; } else if (!units[i].used) left[kind]++;
      }
      return { taps: sources.flatMap((s, i) => (taken[i] ? [{ card: s.card, sacrifice: taken[i]!.sacrifice }] : [])), life, pool: left };
    }
    for (const [index, option] of tapped.reverse()) untap(index, option);
    for (const unit of spent) unit.used = false;
    return null;
  };

  return assign(0, cost.generic, 0);
}

/** A payment this player can really make: nobody can pay more life than they have. */
export function payment(player: Pick<TablePlayer, "mana" | "life">, cost: Cost, sources: readonly ManaSource[]): Payment | null {
  const found = solve(cost, player.mana, sources);
  return found && found.life <= Math.max(0, player.life) ? found : null;
}

/* ---------- highlighting ---------- */

/** Faces of this card that can be cast from its zone, by index. */
export function castableFaces(table: Table, card: TableCard): number[] {
  const def = defOf(table, card);
  if (!def) return [];
  return def.faces.flatMap((face, i) => (faceInfo(face, def).types.has("land") || (i > 0 && !face.manaCost) ? [] : [i]));
}

export function instantSpeed(table: Table, card: TableCard, face: number): boolean {
  const def = defOf(table, card);
  const info = def && faceInfo(def.faces[face], def);
  return info !== undefined && (info.types.has("instant") || info.keywords.has("flash"));
}

/** The seat could play this card now: a land drop is left, or it can be paid at a legal time. */
export function isPlayable(table: Table, seat: Seat, cardId: CardId): boolean {
  const card = cardAt(table, cardId);
  const player = table.players[seat];
  const permit = card && permitFor(table, seat, card);
  if (!card || (card.owner !== seat && !permit) || player.eliminated || table.status !== "playing") return false;
  const def = defOf(table, card);
  if (!def) return false;
  const flashback = card.zone === "graveyard" && infoOf(table, card).text.includes("flashback");
  const adventure = card.zone === "exile" && card.note === ADVENTURE_NOTE;
  if (card.zone !== "hand" && card.zone !== "command" && !flashback && !adventure && !permit) return false;
  const mainPhase = activeSeats(table).includes(seat) && (table.phase === "main1" || table.phase === "main2") && table.stack.length === 0;
  if ((card.zone === "hand" || permit) && mainPhase && player.landsPlayed < landRules(table, seat).drops && def.faces.some((face) => faceInfo(face, def).types.has("land"))) return true;
  let sources: ManaSource[] | null = null;
  for (const face of adventure ? [0] : castableFaces(table, card)) {
    if (!mainPhase && !instantSpeed(table, card, face)) continue;
    const cost = commanderFree(table, card, face) ? parseCost("") : castCost(table, card, face);
    if (!cost) continue;
    sources ??= manaSources(table, seat);
    const paid = payment(player, cost, sources);
    if (!paid) continue;
    const extra = additionalCost(def.faces[face]);
    if (!extra) return true;
    const left = player.life - paid.life;
    if (extra.life) return extra.life === "x" || left >= Number(extra.life);
    if (extra.discard && (player.hand.some((id) => id !== cardId) || (extra.alternative && extra.alternative <= left))) return true;
    if (extra.sacrifice && sacrificeable(table, seat, extra.sacrifice).some((id) => payment(player, cost, reserving(sources!, id)))) return true;
  }
  return false;
}

export const ADVENTURE_NOTE = "On an adventure";
