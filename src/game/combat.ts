// Combat legality and results. previewCombat() is the single source of truth: the
// engine applies exactly what the preview shows, and bots plan with it.
import { groupOf, livingOpponents } from "./presets.ts";
import { battlefield, cardAt, defOf, isProtected, publicName } from "./table.ts";
import type { Table, TableCard } from "./table.ts";
import { colorsOf, effectivePT, frozen, hasKeyword, infoOf, isSick, isType, keywordsOf, matchesFilter, parseFilter, protectionsOf, readNumber, restrictions } from "./text.ts";
import type { AttackTarget, CardId, Seat } from "./types.ts";

/* ---------- legality ---------- */

/** Creatures, vehicles, and anything a player gave power and toughness by hand. */
function canFight(table: Table, card: TableCard): boolean {
  if (isType(table, card, "creature") || isType(table, card, "vehicle")) return true;
  return effectivePT(table, card) !== null;
}

/** Why this permanent cannot attack, or null when it can. */
export function cannotAttack(table: Table, card: TableCard): string | null {
  const name = publicName(table, card);
  if (card.zone !== "battlefield" || card.phasedOut) return `${name} is not on the battlefield`;
  if (!canFight(table, card)) return `${name} is not a creature. Give it power and toughness first`;
  if (card.tapped && !card.attacking) return `${name} is tapped`;
  if (isSick(table, card)) return `${name} just arrived. Add a haste counter if an effect lets it attack`;
  return restrictions(table, card).cantAttack ? `${name} can't attack` : null;
}

export function attackTargets(table: Table, seat: Seat): AttackTarget[] {
  return livingOpponents(table, seat).flatMap((other) => [
    { kind: "seat" as const, seat: other },
    ...table.players[other].battlefield
      .filter((id) => isType(table, table.cards[id], "planeswalker") || isType(table, table.cards[id], "battle"))
      .map((id) => ({ kind: "card" as const, id })),
  ]);
}

/** The seat being attacked, directly or through its planeswalker. */
export function defenderOf(table: Table, target: AttackTarget): Seat | null {
  return target.kind === "seat" ? target.seat : cardAt(table, target.id)?.controller ?? null;
}

/** Living seats that may still block: the attacked players and their teammates. */
export function defendingSeats(table: Table): Seat[] {
  const seats = new Set<Seat>();
  for (const card of battlefield(table)) {
    const seat = card.attacking && defenderOf(table, card.attacking);
    if (seat !== null) for (const member of groupOf(table, seat)) if (!table.players[member].eliminated) seats.add(member);
  }
  return [...seats].sort((a, b) => a - b);
}

const LANDWALKS = ["island", "swamp", "mountain", "forest", "plains"];

export function protectedFrom(table: Table, card: TableCard, source: TableCard): boolean {
  return protectionsOf(table, card).some((quality) => {
    if (quality === "everything") return true;
    if (quality === "each color" || quality === "all colors") return colorsOf(table, source).length > 0;
    const filter = parseFilter(quality);
    return filter !== null && matchesFilter(table, card.controller, source, filter, card.id);
  });
}

/** Why this blocker cannot block this attacker, or null when it can. */
export function cannotBlock(table: Table, blocker: TableCard, attacker: TableCard): string | null {
  const name = publicName(table, blocker);
  const foe = publicName(table, attacker);
  if (blocker.zone !== "battlefield" || blocker.phasedOut) return `${name} is not on the battlefield`;
  if (!canFight(table, blocker)) return `${name} is not a creature`;
  if (blocker.tapped) return `${name} is tapped`;
  if (restrictions(table, blocker).cantBlock) return `${name} can't block`;
  const evasion = keywordsOf(table, attacker);
  const info = infoOf(table, attacker);
  const has = (keyword: string) => hasKeyword(table, blocker, keyword);
  if (restrictions(table, attacker).unblockable) return `${foe} can't be blocked`;
  if (evasion.has("flying") && !has("flying") && !has("reach")) return `${foe} has flying`;
  if (/~ can block only creatures with flying/.test(infoOf(table, blocker).text) && !evasion.has("flying")) return `${name} can block only creatures with flying`;
  if (evasion.has("shadow") !== has("shadow")) return `Only creatures with shadow can block each other`;
  if (evasion.has("horsemanship") && !has("horsemanship")) return `${foe} has horsemanship`;
  const colors = colorsOf(table, blocker);
  const artifact = isType(table, blocker, "artifact");
  if (evasion.has("fear") && !artifact && !colors.includes("B")) return `${foe} has fear`;
  if (evasion.has("intimidate") && !artifact && !colors.some((color) => colorsOf(table, attacker).includes(color))) return `${foe} has intimidate`;
  const power = effectivePT(table, blocker)?.power ?? 0;
  if (evasion.has("skulk") && power > (effectivePT(table, attacker)?.power ?? 0)) return `${foe} has skulk`;
  const small = info.text.match(/~ can't be blocked by creatures with power (\d+) or (less|greater)/);
  if (small && (small[2] === "less" ? power <= Number(small[1]) : power >= Number(small[1]))) return `${foe} can't be blocked by ${name}`;
  for (const land of LANDWALKS) {
    if (evasion.has(`${land}walk`) && table.players[blocker.controller].battlefield.some((id) => isType(table, table.cards[id], land))) return `${foe} has ${land}walk`;
  }
  return protectedFrom(table, attacker, blocker) ? `${foe} has protection from ${name}` : null;
}

export const canBlock = (table: Table, blocker: TableCard, attacker: TableCard): boolean => cannotBlock(table, blocker, attacker) === null;

/** Blockers an attacker needs at once: 2 with menace. */
export function minBlockers(table: Table, attacker: TableCard): number {
  const printed = infoOf(table, attacker).text.match(/~ can't be blocked except by (two|three) or more creatures/);
  return Math.max(printed ? readNumber(printed[1]) : 1, hasKeyword(table, attacker, "menace") ? 2 : 1);
}

/* ---------- damage ---------- */

interface CombatPlan {
  readonly attacks: readonly { readonly card: CardId; readonly target: AttackTarget }[];
  readonly blocks: readonly { readonly blocker: CardId; readonly attacker: CardId }[];
}

export interface CombatPreview {
  /** Cards that would go to the graveyard, attackers first. */
  readonly deaths: CardId[];
  /** `amount` is combat damage; it is life lost unless `infect`. `poison` counts infect and toxic. */
  readonly damageToPlayers: { seat: Seat; amount: number; infect: boolean; poison: number; source: CardId; commander: string | null }[];
  /** `counters`: dealt as -1/-1 counters. For planeswalkers and battles it is loyalty or defense lost. */
  readonly damageToCards: { card: CardId; amount: number; source: CardId; counters: boolean }[];
  readonly lifegain: { seat: Seat; amount: number; source: CardId }[];
  /** Fighters whose power or toughness has to be worked out by hand. */
  readonly unknown: CardId[];
  /** Defending seats that have not declared blocks yet. */
  readonly waitingFor: Seat[];
}

interface Fighter {
  readonly card: TableCard;
  readonly usesToughness: boolean;
  readonly power: number;
  readonly toughness: number;
  readonly keywords: ReadonlySet<string>;
  readonly toxic: number;
  damage: number;
  weakened: number;
  deadly: boolean;
  dead: boolean;
}

export const commanderKey = (table: Table, card: TableCard): string => `${card.owner}:${defOf(table, card)?.name ?? ""}`;

export function currentPlan(table: Table): CombatPlan {
  const attacks: { card: CardId; target: AttackTarget }[] = [];
  const blocks: { blocker: CardId; attacker: CardId }[] = [];
  for (const card of battlefield(table)) {
    if (card.attacking) attacks.push({ card: card.id, target: card.attacking });
    if (card.blocking) blocks.push({ blocker: card.id, attacker: card.blocking });
  }
  return { attacks, blocks };
}

/** Works out combat damage for the declared combat, or for a hypothetical plan. */
export function previewCombat(table: Table, plan?: CombatPlan): CombatPreview {
  const { attacks, blocks } = plan ?? currentPlan(table);
  const result: CombatPreview = {
    deaths: [], damageToPlayers: [], damageToCards: [], lifegain: [], unknown: [],
    waitingFor: plan ? [] : defendingSeats(table).filter((seat) => !table.blocksDone.includes(seat)),
  };
  const fighter = (card: TableCard): Fighter => {
    const pt = effectivePT(table, card);
    if (pt && (pt.power === null || pt.toughness === null)) result.unknown.push(card.id);
    return {
      card, usesToughness: restrictions(table, card).toughnessDamage, power: Math.max(0, pt?.power ?? 0), toughness: pt?.toughness ?? (pt ? Infinity : 0), keywords: keywordsOf(table, card),
      toxic: infoOf(table, card).toxic, damage: card.damage, weakened: 0, deadly: false, dead: false,
    };
  };
  const fights = attacks.flatMap(({ card: id, target }) => {
    const card = cardAt(table, id);
    if (!card || card.zone !== "battlefield") return [];
    const blockers = blocks.flatMap((b) => { const c = b.attacker === id ? cardAt(table, b.blocker) : undefined; return c?.zone === "battlefield" ? [fighter(c)] : []; });
    return [{ attacker: fighter(card), target, blockers, blocked: blockers.length > 0 || (!plan && card.blocked === true) }];
  });
  const everyone = fights.flatMap((fight) => [fight.attacker, ...fight.blockers]);
  const structures = new Map<CardId, number>(); // loyalty or defense left

  const dealt = (source: Fighter, amount: number) => {
    if (source.keywords.has("lifelink")) result.lifegain.push({ seat: source.card.controller, amount, source: source.card.id });
  };
  const hitCreature = (source: Fighter, victim: Fighter, amount: number) => {
    if (amount <= 0 || protectedFrom(table, victim.card, source.card)) return;
    const counters = source.keywords.has("infect") || source.keywords.has("wither");
    if (counters) victim.weakened += amount; else victim.damage += amount;
    if (source.keywords.has("deathtouch")) victim.deadly = true;
    result.damageToCards.push({ card: victim.card.id, amount, source: source.card.id, counters });
    dealt(source, amount);
  };
  const hitTarget = (source: Fighter, target: AttackTarget, amount: number) => {
    if (amount <= 0) return;
    if (target.kind === "seat") {
      if (table.players[target.seat].eliminated || isProtected(table, target.seat)) return;
      const infect = source.keywords.has("infect");
      const commander = source.card.isCommander && !source.card.faceDown ? commanderKey(table, source.card) : null;
      result.damageToPlayers.push({ seat: target.seat, amount, infect, poison: (infect ? amount : 0) + source.toxic, source: source.card.id, commander });
    } else {
      const card = cardAt(table, target.id);
      if (card?.zone !== "battlefield") return;
      const left = structures.get(card.id) ?? card.counters.Loyalty ?? card.counters.Defense ?? 0;
      structures.set(card.id, left - amount);
      result.damageToCards.push({ card: card.id, amount, source: source.card.id, counters: false });
    }
    dealt(source, amount);
  };

  const assigns = (f: Fighter) => Math.max(0, f.usesToughness && Number.isFinite(f.toughness) ? f.toughness - f.weakened : f.power - f.weakened);
  const strikesFirst = (f: Fighter) => f.keywords.has("first strike") || f.keywords.has("double strike");
  for (const first of everyone.some(strikesFirst) ? [true, false] : [false]) {
    const strikes = (f: Fighter) => !f.dead && (first ? strikesFirst(f) : !f.keywords.has("first strike") || f.keywords.has("double strike"));
    const hits: (() => void)[] = [];
    for (const { attacker, target, blockers, blocked } of fights) {
      if (strikes(attacker)) {
        let left = assigns(attacker);
        if (blocked) {
          // Cheapest kills first: the attacker chooses how damage is split.
          const need = (b: Fighter) => Math.max(0, attacker.keywords.has("deathtouch") ? Math.min(1, b.toughness - b.damage) : b.toughness - b.damage - b.weakened);
          const standing = blockers.filter((b) => !b.dead).sort((a, b) => need(a) - need(b));
          const trample = attacker.keywords.has("trample");
          standing.forEach((blocker, i) => {
            const amount = i === standing.length - 1 && !trample ? left : Math.min(left, need(blocker));
            left -= amount;
            hits.push(() => hitCreature(attacker, blocker, amount));
          });
          if (!trample) left = 0;
        }
        const through = left;
        hits.push(() => hitTarget(attacker, target, through));
      }
      for (const blocker of blockers) if (strikes(blocker) && !attacker.dead) hits.push(() => hitCreature(blocker, attacker, assigns(blocker)));
    }
    for (const hit of hits) hit();
    for (const f of everyone) {
      const toughness = f.toughness - f.weakened;
      f.dead ||= toughness <= 0 || (!f.keywords.has("indestructible") && (f.damage >= toughness || f.deadly));
    }
  }
  for (const f of everyone) if (f.dead) result.deaths.push(f.card.id);
  for (const [id, left] of structures) if (left <= 0) result.deaths.push(id);
  return result;
}

/** Permanents that should go to the graveyard: lethal damage, no toughness, no loyalty or defense left. */
export function lethalCards(now: Table, seat?: Seat): CardId[] {
  const table = frozen(now);
  const out: CardId[] = [];
  for (const card of battlefield(table)) {
    if (card.phasedOut || (seat !== undefined && card.controller !== seat)) continue;
    const { types } = infoOf(table, card);
    if (types.has("creature")) {
      const toughness = effectivePT(table, card)?.toughness;
      if (typeof toughness === "number" && (toughness <= 0 || (card.damage >= toughness && !hasKeyword(table, card, "indestructible")))) out.push(card.id);
    } else if (types.has("planeswalker") ? !card.counters.Loyalty : types.has("battle") && !card.counters.Defense) out.push(card.id);
  }
  return out;
}
