// Simplified Forge 2.0.14 game objects and validity expressions (GPL-3.0).
import type { Script, Rule, Filter, Amount } from "./compile.ts";
import type { Deck } from "./deck.ts";
import { emptyPool } from "../game/mana.ts";

export type Zone =
  | "Library"
  | "Hand"
  | "Battlefield"
  | "Command"
  | "Graveyard"
  | "Exile"
  | "Stack";
export interface Stats {
  t: number;
  land: number[];
  cast: [number, string][];
  dmg: [number, number][];
  keep: number;
  hand: number[];
}
export class Seat {
  id: number;
  deck: Deck;
  life: number;
  pool = emptyPool();
  Library: Card[] = [];
  Hand: Card[] = [];
  Command: Card[] = [];
  Graveyard: Card[] = [];
  Exile: Card[] = [];
  damage = new Map<Script, number>();
  lost = false;
  gained = 0;
  experience = 0;
  commandCasts = 0;
  castThisTurn: Card[] = [];
  get available() {
    return this.Hand.concat(
      this.Exile.filter((c) => c.playUntil >= this.stats.t),
    );
  }
  rooms = 0;
  underground = false;
  completed = 0;
  stats: Stats = { t: 0, land: [], cast: [], dmg: [], keep: 7, hand: [] };
  constructor(id: number, deck: Deck) {
    this.id = id;
    this.deck = deck;
    this.life = deck.commander ? 40 : 20;
  }
}
export class Card {
  id: string;
  def: Script;
  owner: Seat;
  base: Seat;
  ctrl: Seat;
  zone: Zone;
  commander = false;
  casts = 0;
  playUntil = -1;
  front?: Script;
  castFrom?: Zone;
  finality = false;
  setBy?: Rule;
  damageToughness = false;
  ignoreDefender = false;
  get strength() {
    return this.damageToughness ? this.toughness : this.power;
  }
  protectsFrom(c: Card) {
    return !!(
      c.def.colors &
      ((this.has("Protection from white") ? 1 : 0) |
        (this.has("Protection from blue") ? 2 : 0) |
        (this.has("Protection from black") ? 4 : 0) |
        (this.has("Protection from red") ? 8 : 0) |
        (this.has("Protection from green") ? 16 : 0))
    );
  }
  token = false;
  tapped = false;
  sick = true;
  damage = 0;
  deadly = false;
  counters: Record<string, number> = {};
  level = 1;
  x = 0;
  attached?: Card;
  attacking?: Seat;
  blocking?: Card;
  attacks = 0;
  expires?: string;
  chosen = "";
  used = new Set<Rule>();
  power: number;
  toughness: number;
  types: string[];
  keys: string[];
  buffs: { power: number; toughness: number; keys: string[] }[] = [];
  constructor(id: number, def: Script, owner: Seat, zone: Zone) {
    this.id = String(id);
    this.def = def;
    this.owner = this.ctrl = this.base = owner;
    this.zone = zone;
    if (def.loyalty) this.counters.LOYALTY = def.loyalty;
    this.types = def.types;
    this.keys = def.keywords;
    this.power = def.power;
    this.toughness = def.toughness;
  }
  is(type: string) {
    return this.types.includes(type);
  }
  has(keyword: string) {
    return this.keys.includes(keyword);
  }
  get creature() {
    return this.is("Creature");
  }
  get ready() {
    return !this.tapped && (!this.creature || !this.sick || this.has("Haste"));
  }
}
export interface Event {
  card?: Card;
  player?: Seat;
  victim?: Seat | Card;
  amount?: number;
  origin?: Zone;
  destination?: Zone;
  combat?: boolean;
  phase?: string;
  highest?: number;
  after?: Card;
}
export interface Context {
  host: Card;
  me: Seat;
  event?: Event;
  target?: Card | Seat;
  remembered?: Card[];
  vars?: Record<string, number>;
  x?: number;
  affected?: Card;
}
export interface Board {
  players: Seat[];
  field: Card[];
  active: Seat;
}
export function compare(n: number, [op, v]: [string, number] = ["GE", 1]) {
  switch (op) {
    case "GE":
      return n >= v;
    case "GT":
      return n > v;
    case "LE":
      return n <= v;
    case "LT":
      return n < v;
    case "NE":
      return n !== v;
    default:
      return n === v;
  }
}
export function matches(
  c: Card | Seat,
  f: Filter | undefined,
  ctx: Context,
): boolean {
  if (!f) return true;
  const { me, host } = ctx;
  return f.some((group) =>
    group.every(({ key, not, op, value, counter }) => {
      if (c instanceof Seat)
        return (
          !not &&
          (key === "Player" ||
            key === "Any" ||
            (key === "Opponent" && c !== me) ||
            (key === "You" && c === me))
        );
      let ok: boolean;
      switch (key) {
        case "Any":
          ok = c.creature || c.is("Planeswalker") || c.is("Battle");
          break;
        case "Spell":
          ok = c.zone !== "Battlefield";
          break;
        case "HasCounters":
          ok = Object.values(c.counters).some((n) => n > 0);
          break;
        case "withDevoid":
          ok = c.has("Devoid");
          break;
        case "Card":
          ok = true;
          break;
        case "inZoneBattlefield":
          ok = c.zone === "Battlefield";
          break;
        case "inZoneGraveyard":
          ok = c.zone === "Graveyard";
          break;
        case "attackedThisTurn":
          ok = c.attacks > 0;
          break;
        case "wasCastFromExile":
          ok = c.castFrom === "Exile";
          break;
        case "TargetedPlayerCtrl":
          ok = c.ctrl === ctx.target;
          break;
        case "withDefender":
          ok = c.has("Defender");
          break;
        case "Permanent":
          ok = !c.is("Instant") && !c.is("Sorcery");
          break;
        case "YouCtrl":
          ok = c.ctrl === me;
          break;
        case "OppCtrl":
        case "YouDontCtrl":
          ok = c.ctrl !== me;
          break;
        case "YouOwn":
          ok = c.owner === me;
          break;
        case "OppOwn":
        case "YouDontOwn":
          ok = c.owner !== me;
          break;
        case "Self":
          ok = c === host;
          break;
        case "Other":
        case "StrictlyOther":
          ok = c !== host;
          break;
        case "IsCommander":
          ok = c.commander;
          break;
        case "IsRemembered":
          ok = !!ctx.remembered?.includes(c);
          break;
        case "EquippedBy":
        case "AttachedBy":
        case "EnchantedBy":
          ok = host.attached === c;
          break;
        case "Attached":
          ok = c.attached === (ctx.affected ?? host);
          break;
        case "ChosenType":
          ok = c.is(host.chosen);
          break;
        case "token":
          ok = c.token;
          break;
        case "attacking":
          ok = !!c.attacking;
          break;
        case "blocking":
          ok = !!c.blocking;
          break;
        case "tapped":
          ok = c.tapped;
          break;
        case "untapped":
          ok = !c.tapped;
          break;
        case "withFlying":
          ok = c.has("Flying");
          break;
        case "counters":
          ok = compare(c.counters[counter!] ?? 0, [op!, value!]);
          break;
        case "power":
        case "toughness":
        case "cmc":
          ok = !!op && compare(key === "cmc" ? c.def.mv : c[key], [op, value!]);
          break;
        case "White":
        case "Blue":
        case "Black":
        case "Red":
        case "Green":
          ok = !!(
            c.def.colors &
            { White: 1, Blue: 2, Black: 4, Red: 8, Green: 16 }[key]
          );
          break;
        case "Colorless":
          ok = c.def.colors === 0;
          break;
        case "MultiColor":
          ok = !!(c.def.colors & (c.def.colors - 1));
          break;
        default:
          ok = c.is(key);
      }
      return ok !== not;
    }),
  );
}
export function amount(
  b: Board,
  ctx: Context,
  a: Amount | undefined,
  fallback = 0,
): number {
  if (a === undefined) return fallback;
  if (typeof a === "number") return a;
  const { host, me, event, target } = ctx;
  const ref =
    a.arg === "Targeted" && target instanceof Card
      ? target
      : a.arg === "TriggeredCard" ||
          a.arg === "TriggeredCardLKICopy" ||
          a.arg === "TriggeredAttackerLKICopy"
        ? (event?.card ?? host)
        : host;
  let n = 0;
  switch (a.kind) {
    case "CardNumColors":
      for (let mask = ref.def.colors; mask; mask &= mask - 1) n++;
      break;
    case "YourCountersExperience":
      n = me.experience;
      break;
    case "ThisTurnCast": {
      const cast = b.players
        .flatMap((p) => p.castThisTurn)
        .filter((c) => matches(c, a.filter, ctx));
      n =
        a.arg === "GreatestCardManaCost"
          ? Math.max(0, ...cast.map((c) => c.def.mv))
          : cast.length;
      break;
    }
    case "Valid": {
      const cards =
        a.zone === "Remembered"
          ? (ctx.remembered ?? [])
          : a.zone === "Graveyard"
            ? b.players.flatMap((p) => p.Graveyard)
            : a.zone === "Hand"
              ? b.players.flatMap((p) => p.Hand)
              : b.field;
      const valid = cards.filter((c) => matches(c, a.filter, ctx));
      n =
        a.arg === "GreatestCardPower"
          ? Math.max(0, ...valid.map((c) => c.power))
          : a.arg === "CardPower"
            ? valid.reduce((x, c) => x + c.power, 0)
            : valid.length;
      break;
    }
    case "CardManaCost":
      n = ref.def.mv;
      break;
    case "TotalCommanderCastFromCommandZone":
      n = me.commandCasts;
      break;
    case "UrzaLands":
      n = ["Mine", "Power-Plant", "Tower"].every((t) =>
        b.field.some((c) => c.ctrl === me && c.is("Urza's") && c.is(t)),
      )
        ? amount(b, ctx, a.by, 2)
        : (a.otherwise ?? 1);
      break;
    case "CardPower":
      n = ref.power;
      break;
    case "CardToughness":
      n = ref.toughness;
      break;
    case "CardCounters":
      n = host.counters[a.arg] ?? 0;
      break;
    case "YourLifeTotal":
      n = me.life;
      break;
    case "YourStartingLife":
      n = me.deck.commander ? 40 : 20;
      break;
    case "LifeYouGainedThisTurn":
      n = me.gained;
      break;
    case "AttackersDeclared":
      n = b.field.filter((c) => c.attacking).length;
      break;
    case "xPaid":
      n = ctx.x ?? host.x;
      break;
    case "Amount":
      n =
        a.arg === "PlayerCountOpponents"
          ? b.players.filter((p) => p !== me && !p.lost).length
          : (ctx.remembered?.length ?? 0);
      break;
    case "DamageAmount":
    case "LifeAmount":
      n = event?.amount ?? 0;
      break;
    case "variable":
      n = ctx.vars?.[a.arg] ?? 0;
  }
  const y = a.by === undefined ? 0 : amount(b, ctx, a.by);
  switch (a.op) {
    case "Plus":
      return n + y;
    case "Minus":
      return n - y;
    case "Times":
      return n * y;
    case "DivideDown":
      return y ? Math.floor(n / y) : 0;
    case "DivideUp":
      return y ? Math.ceil(n / y) : 0;
    default:
      return n;
  }
}
export function condition(b: Board, ctx: Context, r: Rule) {
  const { filters: f, nums: n, comparisons: c } = r;
  if (r.blocked) return false;
  if (
    n.CheckSVar !== undefined &&
    !compare(amount(b, ctx, n.CheckSVar), c.SVarCompare)
  )
    return false;
  if (
    n.ConditionCheckSVar !== undefined &&
    !compare(amount(b, ctx, n.ConditionCheckSVar), c.ConditionSVarCompare)
  )
    return false;
  if (
    f.IsPresent &&
    !compare(
      b.field.filter((x) => matches(x, f.IsPresent, ctx)).length,
      c.PresentCompare,
    )
  )
    return false;
  if (
    f.ConditionPresent &&
    !compare(
      (r.args.ConditionDefined === "Remembered"
        ? (ctx.remembered ?? [])
        : r.args.ConditionDefined === "Targeted"
          ? ctx.target
            ? [ctx.target]
            : []
          : r.args.ConditionDefined === "Self"
            ? [ctx.host]
            : b.field
      ).filter((x) => matches(x, f.ConditionPresent, ctx)).length,
      c.ConditionCompare,
    )
  )
    return false;
  return true;
}
// Battlefield order is timestamp order. Counters and temporary modifiers follow setters.
export function layers(b: Board) {
  const effects: { host: Card; r: Rule }[] = [];
  for (const c of b.field) {
    c.ctrl = c.base;
    c.damageToughness = c.ignoreDefender = false;
    c.keys = c.def.keywords;
    c.types = c.def.types;
    c.power = c.def.power;
    c.toughness = c.def.toughness;
    for (const r of c.def.rules)
      if (
        r.kind === "static" &&
        ["Continuous", "CombatDamageToughness", "CanAttackDefender"].includes(
          r.op,
        ) &&
        r.level <= c.level &&
        !r.blocked
      )
        effects.push({ host: c, r });
  }
  for (const { host, r } of effects)
    if (r.op !== "Continuous") {
      const ctx = { host, me: host.ctrl };
      if (condition(b, ctx, r))
        for (const c of b.field)
          if (matches(c, r.filters.ValidCard, ctx)) {
            if (r.op === "CombatDamageToughness") c.damageToughness = true;
            if (r.op === "CanAttackDefender") c.ignoreDefender = true;
          }
    }
  for (let layer = 0; layer < 5; layer++) {
    for (const { host, r } of effects) {
      const { lists: l, nums: n, filters: f, args: a } = r;
      if (
        !(layer === 0
          ? a.GainControl
          : layer === 1
            ? l.AddType || l.RemoveType
            : layer === 2
              ? l.AddKeyword || l.RemoveKeyword
              : layer === 3
                ? a.SetPower || a.SetToughness
                : a.AddPower || a.AddToughness)
      )
        continue;
      const ctx = { host, me: host.ctrl };
      if (!condition(b, ctx, r)) continue;
      for (const c of b.field) {
        if (f.Affected ? !matches(c, f.Affected, ctx) : c !== host) continue;
        const local = { ...ctx, affected: c };
        if (layer === 0) c.ctrl = host.ctrl;
        if (layer === 1)
          c.types = [
            ...c.types.filter((k) => !l.RemoveType?.includes(k)),
            ...(l.AddType ?? []).map((t) =>
              t === "ChosenType" ? host.chosen : t,
            ),
          ];
        if (layer === 3)
          for (const c of b.field)
            if (c.setBy) {
              const ctx = { host: c, me: c.ctrl };
              c.power = amount(b, ctx, c.setBy.nums.SetPower, c.power);
              c.toughness = amount(
                b,
                ctx,
                c.setBy.nums.SetToughness,
                c.toughness,
              );
            }
        if (layer === 2)
          c.keys = [
            ...c.keys.filter((k) => !l.RemoveKeyword?.includes(k)),
            ...(l.AddKeyword ?? []),
          ];
        if (layer === 3) {
          c.power = amount(b, local, n.SetPower, c.power);
          c.toughness = amount(b, local, n.SetToughness, c.toughness);
        }
        if (layer === 4) {
          c.power += amount(b, local, n.AddPower);
          c.toughness += amount(b, local, n.AddToughness);
        }
      }
    }
    if (layer === 3)
      for (const c of b.field)
        if (c.setBy) {
          const ctx = { host: c, me: c.ctrl };
          c.power = amount(b, ctx, c.setBy.nums.SetPower, c.power);
          c.toughness = amount(b, ctx, c.setBy.nums.SetToughness, c.toughness);
        }
    if (layer === 2)
      for (const c of b.field)
        for (const v of c.buffs)
          if (v.keys.length) c.keys = c.keys.concat(v.keys);
  }
  for (const c of b.field) {
    const delta = (c.counters.P1P1 ?? 0) - (c.counters.M1M1 ?? 0);
    c.power += delta;
    c.toughness += delta;
    for (const v of c.buffs) {
      c.power += v.power;
      c.toughness += v.toughness;
    }
  }
}
