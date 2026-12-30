// Simplified Forge 2.0.14 game objects and validity expressions (GPL-3.0).
import { Observations } from "./insights.ts";
import {
  CORE_TYPE_BIT,
  parseColorMask,
  type Script,
  type Rule,
  type Filter,
  type Amount,
} from "./compile.ts";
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
  dmg: [number, number, number?][];
  keep: number;
  hand: number[];
}
export class Seat {
  active = false;
  observations = new Observations();
  hexproof = false;
  shroud = false;
  protEverything = false;
  protExpires?: Expiry;
  poison = 0;
  get corrupted() {
    return this.poison >= 3;
  }
  rad = 0;
  energy = 0;
  id: number;
  deck: Deck;
  defensiveProfile?: boolean;
  shield = 0;
  life: number;
  pool = emptyPool();
  Library: Card[] = [];
  Hand: Card[] = [];
  Command: Card[] = [];
  Graveyard: Card[] = [];
  Exile: Card[] = [];
  damage = new Map<number, number>();
  failedDraw = false;
  mulligans = 0;
  lost = false;
  gained = 0;
  lifeLostThisTurn = 0;
  lifeGainedCount = 0;
  lifeLostCount = 0;
  tokensCreatedThisTurn = 0;
  damagedThisTurn = false;
  combatsThisTurn = 0;
  discardedThisTurn = 0;
  landsPlayedThisTurn = 0;
  damageTakenThisTurn = 0;
  damageToOppsThisTurn = 0;
  maxSingleDamageThisTurn = 0;
  committedCrimeThisTurn = false;
  attackedThisCombat = false;
  oppsAttackedThisCombat = new Set<Seat>();
  oppsAttackedThisTurn = new Set<Seat>();
  sacrificedThisTurn: Card[] = [];
  experience = 0;
  blessing = false;
  enduringStory = false;
  ringLevel = 0;
  ringBearer?: Card;
  transitions: Event[] = [];
  lastTurnCasts = 0;
  commandCasts = 0;
  attackersDeclared = 0;
  drawsThisTurn = 0;
  castThisTurn: Card[] = [];
  get available() {
    return this.Hand.concat(
      this.Exile.filter(
        (c) =>
          (!c.permission || c.permission.me === this) &&
          c.playUntil >= this.stats.t,
      ),
      this.Graveyard.filter(
        (c) =>
          !!c.def.flashback || c.tempFlashback || c.playUntil >= this.stats.t,
      ),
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
  physical: number;
  def: Script;
  owner: Seat;
  // Controller on entry. Gain-control effects are separate (CR 800.4a).
  base: Seat;
  control?: Seat[];
  ctrl: Seat;
  zone: Zone;
  commander = false;
  kicked = 0;
  evoked = false;
  offspring = false;
  buyback = false;
  dashed = false;
  rebound = false;
  tempFlashback = false;
  warped = false;
  warpTurn?: number;
  converted = false;
  allCreatureTypes = false;
  changeling = false;
  suspected = false;
  saddled = false;
  cantChangeControl = false;
  earthbentBy?: Seat;
  enteredFrom?: Zone;
  manaFromTreasure = false;
  manaSources?: Set<Card>;
  echoPending = false;
  discardedThisTurn = false;
  turnedUp = false;
  uncounterable = false;
  manifested = false;
  revert?: { def: Script; front?: Script; expires: Expiry };
  goadedBy?: Seat;
  goaders?: Set<Seat>;
  staticGoaders?: Set<Seat>;
  goadSource?: Seat;
  manaSpent = 0;
  mainCast = false;
  equipped = false;
  enchanted = false;
  modified = false;
  monstrous = false;
  casts = 0;
  playUntil = -1;
  front?: Script;
  rules: Rule[];
  regenerate = 0;
  cantBlock = false;
  cantAttack = false;
  blockedBy: { filter?: Filter; ctx: Context }[] = [];
  flashback = false;
  adventure = false;
  shield = 0;
  permission?: Expiry;

  castFrom?: Zone;
  finality = false;
  unearth = false;
  exiled: Card[] = [];
  hidden?: Card;
  linked: Card[] = [];
  imprinted: Card[] = [];
  ignoreColors = false;
  ignoreColorOnly = false;
  playFree = false;
  playWithFlash = false;
  playAltCost?: import("./compile.ts").Price;
  mayPlayHost?: Card;
  usedCount = new Map<Rule, number>();
  attackHint = false;
  setBy?: Rule;
  damageToughness = false;
  ignoreDefender = false;
  get strength() {
    return this.damageToughness ? this.toughness : this.power;
  }
  protectsFrom(c: Card): boolean {
    if (this.has("Protection from everything")) return true;
    if (this.has("Protection from each color") && c.colors & 31) return true;
    if (
      this.def.protection?.some((f) =>
        matches(c, f, { host: this, me: this.ctrl }),
      )
    )
      return true;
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
  skipUntap = false;
  sick = true;
  enteredThisTurn = false;
  crewedByThisTurn = new Set<Card>();
  saddledByThisTurn = new Set<Card>();
  damage = 0;
  deadly = false;
  counters: Record<string, number> = {};
  level = 1;
  x = 0;
  attached?: Card;
  attachedPlayer?: Seat;
  mustAttack?: Seat;
  attacking?: Seat;
  walker?: Card;
  blocking?: Card;
  attacks = 0;
  expires?: string;
  upkeepSacrifice?: Seat;
  chosen = "";
  chosenMode = "";
  chosenColor = 0;
  chosenCards: Card[] = [];
  chosenPlayer?: Seat;
  vars?: Record<string, number>;
  remembered: Card[] = [];
  damagedBy = new Set<Card>();
  used = new Set<Rule>();
  exhausted = new Set<Rule>();
  resolvedCount = new Map<Rule, number>();
  chosenTurn = new Set<Rule>();
  chosenGame = new Set<Rule>();
  power: number;
  toughness: number;
  basePower: number;
  baseToughness: number;
  colors: number;
  types: string[];
  keys: string[];
  hasKwCounter = false;
  hasExtraPtCounter = false;
  buffs: {
    grants?: Rule[];
    controller?: Seat;
    power: number;
    toughness: number;
    keys: string[];
    types?: string[];
    removeCardTypes?: boolean;
    removeCreatureTypes?: boolean;
    removeLandTypes?: boolean;
    removeAllAbilities?: boolean;
    colorMask?: number;
    overwriteColors?: boolean;
    setPower?: number;
    setToughness?: number;
    expires?: Expiry;
  }[] = [];
  constructor(id: number, def: Script, owner: Seat, zone: Zone) {
    this.id = String(id);
    this.physical = id;
    this.def = def;
    this.rules = def.rules;
    this.owner = this.ctrl = this.base = owner;
    this.zone = zone;
    if (def.loyalty) this.counters.LOYALTY = def.loyalty;
    this.types = def.types;
    this.keys = def.keywords;
    this.changeling = def.keywords.includes("Changeling");
    this.colors = def.colors;
    this.power = def.power;
    this.toughness = def.toughness;
    this.basePower = def.power;
    this.baseToughness = def.toughness;
  }
  is(type: string) {
    if (this.types === this.def.types) {
      const bit = CORE_TYPE_BIT[type];
      if (bit) return (this.def.baseTypeMask & bit) !== 0;
    }
    return (
      this.types.includes(type) ||
      (this.changeling && !!this.def.creatureTypes?.has(type))
    );
  }
  has(keyword: string) {
    return this.keys.length > 0 && this.keys.includes(keyword);
  }
  get creature() {
    return this.types === this.def.types
      ? (this.def.baseTypeMask & 1) !== 0
      : this.types.includes("Creature");
  }
  get ready() {
    return !this.tapped && (!this.creature || !this.sick || this.has("Haste"));
  }
}
export interface Event {
  targets?: (Card | Seat)[];
  batch?: number;
  counter?: string;
  counterPath?: Set<Card>;
  sourcePlayer?: Seat;
  cast?: Card[];
  changed?: Card[];
  explored?: Card;
  card?: Card;
  player?: Seat;
  victim?: Seat | Card;
  defenders?: (Seat | Card)[];
  defendingPlayer?: Seat;
  amount?: number;
  origin?: Zone;
  destination?: Zone;
  combat?: boolean;
  phase?: string;
  highest?: number;
  after?: Card;
  firstTime?: boolean;
  skipStaticMana?: boolean;
  produced?: number;
  exhaust?: boolean;
  ability?: Rule;
}
export interface Context {
  board?: Board;
  rule?: Rule;
  rootRule?: Rule;
  effectEntry?: Continuous;
  countered?: Map<Rule, import("./game.ts").Item>;
  parent?: (Card | Seat)[];
  kicked?: number;
  rememberedPlayer?: Seat;
  rememberedPlayers?: Seat[];
  sacrificed?: Card;
  tappedHelper?: Card;
  replaced?: Card;
  replaceAmount?: number;
  entering?: boolean;
  replacedDraw?: Set<Rule>;
  host: Card;
  me: Seat;
  event?: Event;
  target?: Card | Seat;
  targets?: (Card | Seat)[];
  modes?: { rule: Rule; ctx: Context }[];
  announced?: Map<Rule, (Seat | Card)[]>;
  remembered?: Card[];
  vars?: Record<string, number>;
  x?: number;
  affected?: Card;
}
export interface Expiry {
  duration?: string;
  host: Card;
  me: Seat;
  turn: number;
  phase?: string;
}
export interface Continuous {
  forget?: string;
  exileOnMove?: boolean;
  host: Card;
  r: Rule;
  me?: Seat;
  remembered?: Card[];
  rememberedPlayer?: Seat;
  name?: string;
  used?: Set<Rule>;
  expires?: Expiry;
}
export interface Board {
  scanLayer?(n: number): void;
  cardUse?: "forge" | "all";
  effects?: Continuous[];
  monarch?: Seat;
  initiative?: Seat;
  phase?: string;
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
function ownOnly(filter?: Filter) {
  return filter?.every((group) =>
    group.some((k) => !k.not && k.key === "YouCtrl"),
  );
}
function evalLocalAmount(a: Amount, ctx: Context): number {
  if (typeof a === "number") return a;
  const { host, me, event, target } = ctx;
  const ref =
    a.arg === "Sacrificed"
      ? (ctx.sacrificed ?? host)
      : a.arg === "ParentTargeted" && ctx.parent?.[0] instanceof Card
        ? ctx.parent[0]
        : ["Remembered", "RememberedLKI"].includes(a.arg)
          ? (ctx.remembered?.[0] ?? host)
          : a.arg === "Targeted" && target instanceof Card
            ? target
            : [
                  "TriggeredCard",
                  "TriggeredCardLKICopy",
                  "TriggeredAttackerLKICopy",
                  "TriggeredSpellAbility",
                ].includes(a.arg)
              ? (event?.card ?? host)
              : host;
  let n = 0;
  switch (a.kind) {
    case "GreatestCommanderManaCost":
      n = Math.max(0, ...me.deck.commanders.map((d) => d.mv));
      break;
    case "SVar":
      n = evalLocalAmount(a.base!, ctx);
      break;
    case "negate":
      return -evalLocalAmount(a.by ?? 0, ctx);
    case "xPaid":
      n = ctx.x ?? host.x;
      break;
    case "YourCountersExperience":
      n = me.experience;
      break;
    case "Number":
      n = a.value ?? 0;
      break;
    case "CardManaCost":
    case "CardManaCostLKI":
      n =
        a.arg === "TriggerObjectsAttackers"
          ? (event?.changed ?? []).reduce((s, c) => s + c.def.mv, 0)
          : ref.def.mv;
      break;
    case "CardPower":
      n =
        a.arg === "TriggerObjectsAttackers"
          ? (event?.changed ?? []).reduce((s, c) => s + Math.max(0, c.power), 0)
          : ref.power;
      break;
    case "CardToughness":
      n =
        a.arg === "TriggerObjectsAttackers"
          ? (event?.changed ?? []).reduce(
              (s, c) => s + Math.max(0, c.toughness),
              0,
            )
          : ref.toughness;
      break;
    case "CardCounters": {
      const holder =
        a.zone === "TriggeredCard" || a.zone === "TriggeredCardLKICopy"
          ? event?.card
          : a.zone === "Targeted" || a.zone === "ParentTargeted"
            ? target instanceof Card
              ? target
              : host
            : a.zone === "Remembered" || a.zone === "RememberedLKI"
              ? ctx.remembered?.[0]
              : host;
      n =
        a.arg === "ALL"
          ? Object.values(holder?.counters ?? {}).reduce((x, y) => x + y, 0)
          : (holder?.counters[a.arg] ?? 0);
      break;
    }
    case "YourLifeTotal":
      n = me.life;
      break;
    case "HighestLifeLostThisTurn":
      // AbilityUtils.playerXCount takes the maximum per registered
      // player, including a seat eliminated by this turn's damage.
      for (const p of ctx.board?.players ?? [])
        if (p !== me || a.arg === "PlayerCountDefinedRegistered")
          n = Math.max(n, p.lifeLostThisTurn);
      break;
    case "YouDrewThisTurn":
      n = me.drawsThisTurn;
      break;
    case "HasPropertyLostLifeThisTurn":
      n =
        a.arg === "PlayerCountOpponents"
          ? (ctx.board?.players.filter(
              (p) => p !== me && !p.lost && p.lifeLostThisTurn > 0,
            ).length ?? 0)
          : a.arg === "PlayerCountPlayers"
            ? (ctx.board?.players.filter(
                (p) => !p.lost && p.lifeLostThisTurn > 0,
              ).length ?? 0)
            : me.lifeLostThisTurn > 0
              ? 1
              : 0;
      break;
    case "LifeYouGainedThisTurn":
      n = me.gained;
      break;
    case "CardsInHand":
      n = (a.arg === "TargetedPlayer" && target instanceof Seat ? target : me)
        .Hand.length;
      break;
    case "AttackersDeclared":
      n = me.attackersDeclared;
      break;
    case "DamageAmount":
    case "LifeAmount":
      n = event?.amount ?? 0;
      break;
    case "Amount":
      if (a.arg === "TriggeredPlayersTargets") {
        n = event?.targets?.filter((t) => t instanceof Seat).length ?? 0;
        break;
      }
      if (a.arg === "TriggeredPlayersDefenders") {
        n = event?.defenders?.filter((d) => d instanceof Seat).length ?? 0;
        break;
      }
      n =
        a.arg === "TriggerCount"
          ? (event?.changed?.length ?? event?.amount ?? 0)
          : (ctx.remembered?.length ?? 0);
      break;
    case "variable":
      n = ctx.vars?.[a.arg] ?? host.vars?.[a.arg] ?? a.value ?? 0;
      break;
  }
  const y = a.by === undefined ? 0 : evalLocalAmount(a.by, ctx);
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
const COLOR_MASK: Record<string, number> = {
  White: 1,
  WhiteSource: 1,
  Blue: 2,
  BlueSource: 2,
  Black: 4,
  BlackSource: 4,
  Red: 8,
  RedSource: 8,
  Green: 16,
  GreenSource: 16,
};
export function matches(
  c: Card | Seat,
  f: Filter | undefined,
  ctx: Context,
  b?: Board,
): boolean {
  if (!f) return true;
  const { me, host } = ctx;
  const board = b ?? ctx.board;
  const isSeat = c instanceof Seat;
  groups: for (let gi = 0; gi < f.length; gi++) {
    const group = f[gi];
    let localHost = host;
    for (let ti = 0; ti < group.length; ti++) {
      const term = group[ti];
      const { key, not } = term;
      if (
        !isSeat &&
        ti === 0 &&
        group.length > 1 &&
        (key === "Targeted" || key === "TargetedCard") &&
        !not
      ) {
        const tgt =
          ctx.target instanceof Card
            ? ctx.target
            : ctx.parent?.find((x): x is Card => x instanceof Card);
        if (!tgt) continue groups;
        localHost = tgt;
        continue;
      }
      if (isSeat) {
        if (
          not ||
          !(
            key === "Player" ||
            key === "Any" ||
            (key === "IsPoisoned" && c.poison > 0) ||
            (key === "IsCorrupted" && c.corrupted) ||
            (key === "life" &&
              board &&
              term.op &&
              compare(c.life, [term.op, amount(board, ctx, term.threshold)])) ||
            ((key === "Opponent" || key === "Other") && c !== me) ||
            (key === "DefendingPlayer" &&
              c === (ctx.event?.defendingPlayer ?? host.attacking)) ||
            (key === "ChosenPlayer" && c === host.chosenPlayer) ||
            (key === "EnchantedBy" && c === host.attachedPlayer) ||
            (key === "withMostLife" &&
              (!board ||
                board.players.every((pl) => pl.lost || pl.life <= c.life))) ||
            (key === "isMonarch" && c === board?.monarch) ||
            (key === "ActivePlayer" && c.active) ||
            (key === "LostLifeThisTurn" && c.lifeLostThisTurn > 0) ||
            (key === "You" && c === me)
          )
        )
          continue groups;
        continue;
      }
      let ok: boolean;
      const tk = term.tk;
      if (tk !== undefined && tk < 20) {
        switch (tk) {
          case 0:
            ok = c.chosenMode === key.slice("ChosenMode".length);
            break;
          case 1:
            ok = c.creature;
            break;
          case 2:
            ok = c.ctrl === me;
            break;
          case 3:
            ok = c.ctrl !== me;
            break;
          case 4:
            ok = c !== localHost;
            break;
          case 5:
            ok = c === localHost;
            break;
          case 6:
            ok = true;
            break;
          case 7:
            ok =
              c.types === c.def.types
                ? (c.def.baseTypeMask & 96) === 0
                : !c.is("Instant") && !c.is("Sorcery");
            break;
          case 8:
            ok = c.tapped;
            break;
          case 9:
            ok = !c.tapped;
            break;
          case 10:
            ok = c.token;
            break;
          case 11:
            ok = host.attached === c;
            break;
          case 12:
            ok = c.is(host.chosen);
            break;
          case 13:
            ok = (c.colors & term.cm!) !== 0;
            break;
          case 14:
            ok = c.zone === "Battlefield";
            break;
          case 15:
            ok = c.owner === me;
            break;
          case 16:
            ok = c.owner !== me;
            break;
          case 17:
            ok = c.zone !== "Battlefield";
            break;
          case 18:
            ok =
              term.cm && c.types === c.def.types
                ? (c.def.baseTypeMask & term.cm) !== 0
                : c.is(key);
            break;
          default: {
            const { op, value, counter, threshold } = term;
            if (key === "counters")
              ok = compare(c.counters[counter!] ?? 0, [op!, value!]);
            else
              ok =
                !!op &&
                compare(
                  key === "cmc"
                    ? c.def.mv
                    : c[key as "power" | "toughness" | "basePower" | "baseToughness"],
                  [
                    op,
                    threshold === undefined
                      ? value!
                      : board
                        ? amount(board, ctx, threshold)
                        : evalLocalAmount(threshold, ctx),
                  ],
                );
            break;
          }
        }
        if (ok === not) continue groups;
        continue;
      }
      switch (key) {
        case "DefenderCtrl": {
          const def =
            host.attacking ??
            host.attached?.attacking ??
            ctx.event?.defendingPlayer ??
            ctx.event?.card?.attacking;
          ok = !!def && c.ctrl === def;
          break;
        }
        case "DefenderCtrlForRemembered": {
          const rem = ctx.remembered?.[0] ?? host.remembered?.[0];
          const def = rem?.attacking;
          ok = !!def && c.ctrl === def;
          break;
        }
        case "DefendingPlayerCtrl":
          ok = c.ctrl === (ctx.event?.defendingPlayer ?? host.attacking);
          break;
        case "EffectSource":
          ok = c === host;
          break;
        case "ChosenPlayerCtrl":
          ok = c.ctrl === host.chosenPlayer;
          break;
        case "EnchantedPlayerCtrl":
          ok = !!host.attachedPlayer && c.ctrl === host.attachedPlayer;
          break;
        case "EnchantedPlayerOwn":
          ok = !!host.attachedPlayer && c.owner === host.attachedPlayer;
          break;
        case "EnchantedControllerCtrl":
          ok = !!host.attached && c.ctrl === host.attached.ctrl;
          break;
        case "OwnedBy EnchantedController":
          ok = !!host.attached && c.owner === host.attached.ctrl;
          break;
        case "blockingTriggeredAttacker":
          ok = !!ctx.event?.card && c.blocking === ctx.event.card;
          break;
        case "attackingYou":
          ok = c.attacking === me;
          break;
        case "Targeted":
        case "TargetedCard":
          ok =
            c === ctx.target ||
            !!ctx.targets?.includes(c) ||
            !!ctx.parent?.includes(c);
          break;
        case "NotDefinedTargeted":
          ok =
            c !== ctx.target &&
            !ctx.targets?.includes(c) &&
            !ctx.parent?.includes(c);
          break;
        case "NotDefinedTriggeredCard":
          ok = c !== ctx.event?.card;
          break;
        case "NotDefinedTriggeredTarget":
          ok = c !== ctx.event?.victim;
          break;
        case "ControlledBy TargetedController": {
          const refCard =
            ctx.target instanceof Card
              ? ctx.target
              : ctx.parent?.find((x): x is Card => x instanceof Card);
          ok = !!refCard && c.ctrl === refCard.ctrl;
          break;
        }
        case "OwnedBy TargetedController": {
          const refCard =
            ctx.target instanceof Card
              ? ctx.target
              : ctx.parent?.find((x): x is Card => x instanceof Card);
          ok = !!refCard && c.owner === refCard.ctrl;
          break;
        }
        case "OwnedBy TargetedPlayer":
        case "TargetedPlayerOwn": {
          const refSeat =
            ctx.target instanceof Seat
              ? ctx.target
              : ctx.parent?.find((x): x is Seat => x instanceof Seat);
          ok = !!refSeat && c.owner === refSeat;
          break;
        }
        case "OwnedBy TriggeredAttackingPlayer":
          ok = !!ctx.event?.player && c.owner === ctx.event.player;
          break;
        case "AttachedTo Creature":
          ok = !!c.attached?.creature;
          break;
        case "AttachedTo Creature.EnchantedBy":
        case "AttachedTo Creature.EquippedBy":
          ok =
            !!host.attached &&
            host.attached.creature &&
            c.attached === host.attached;
          break;
        case "AttachedTo Player":
          ok = !!c.attachedPlayer;
          break;
        case "AttachedTo Player.EnchantedBy":
          ok = !!host.attachedPlayer && c.attachedPlayer === host.attachedPlayer;
          break;
        case "MonoColor": {
          const m = c.colors & 31;
          ok = m !== 0 && (m & (m - 1)) === 0;
          break;
        }
        case "AllColors":
          ok = (c.colors & 31) === 31;
          break;
        case "ColorlessSource":
          ok = (c.colors & 31) === 0;
          break;
        case "sharesNameWith TriggeredCard":
          ok = !!ctx.event?.card && c.def.name === ctx.event.card.def.name;
          break;
        case "sharesNameWith Imprinted":
          ok = host.imprinted.some((x) => x.def.name === c.def.name);
          break;
        case "sharesNameWith Targeted": {
          const refCard =
            ctx.target instanceof Card
              ? ctx.target
              : ctx.parent?.find((x): x is Card => x instanceof Card);
          ok = !!refCard && c.def.name === refCard.def.name;
          break;
        }
        case "sharesNameWith NonToken":
          ok = (board?.field ?? []).some(
            (x) => !x.token && x.def.name === c.def.name,
          );
          break;
        case "sharesNameWith Graveyard":
          ok = (board?.players ?? []).some((pl) =>
            pl.Graveyard.some((x) => x.def.name === c.def.name),
          );
          break;
        case "CanEnchantSource": {
          const att = c.is("Aura")
            ? c.rules.find((x) => x.op === "Attach" && x.filters.ValidTgts)
            : undefined;
          ok =
            !!att && matches(host, att.filters.ValidTgts, { host: c, me }, board);
          break;
        }
        case "CrewedThisTurn":
          ok = localHost.crewedByThisTurn.has(c);
          break;
        case "CrewedBySourceThisTurn":
          ok = c.crewedByThisTurn.has(localHost);
          break;
        case "SaddledThisTurn":
          ok = localHost.saddledByThisTurn.has(c);
          break;
        case "tokenCreated":
          ok = c.token && !c.castFrom;
          break;
        case "sharesCreatureTypeWith":
        case "sharesCreatureTypeWith TriggeredCard": {
          const refCard =
            key === "sharesCreatureTypeWith TriggeredCard"
              ? ctx.event?.card
              : localHost;
          ok =
            !!refCard &&
            ((refCard.changeling && c.changeling) ||
              (refCard.changeling ? c : refCard).types.some(
                (type) =>
                  !NON_CREATURE_SUBTYPES.has(type) &&
                  (refCard.changeling ? refCard : c).is(type),
              ));
          break;
        }
        case "ChosenCardStrict":
          ok = host.chosenCards.includes(c);
          break;
        case "NoAbilities":
          ok = !c.rules.length && !c.keys.length;
          break;
        case "TopGraveyard":
          ok = c.zone === "Graveyard" && c.owner.Graveyard.at(-1) === c;
          break;
        case "BottomGraveyard":
          ok = c.zone === "Graveyard" && c.owner.Graveyard[0] === c;
          break;
        case "TopGraveyardCreature": {
          const gy = c.owner.Graveyard;
          let topCreature: Card | undefined;
          for (let i = gy.length - 1; i >= 0; i--)
            if (gy[i].creature) {
              topCreature = gy[i];
              break;
            }
          ok = c.zone === "Graveyard" && topCreature === c;
          break;
        }
        case "IsNotChosenType":
          ok = !c.is(host.chosen);
          break;
        case "IsRingbearer":
          ok = c.ctrl.ringBearer === c;
          break;
        case "withCycling":
          ok = c.has("Cycling");
          break;
        case "withTypeCycling":
          ok = c.has("TypeCycling");
          break;
        case "Transformed":
          ok = !!c.front?.transform && c.def === c.front.transform;
          break;
        case "DoubleFaced":
          ok = !!(c.front ?? c.def).transform || !!(c.front ?? c.def).landFace;
          break;
        case "DiscardedThisTurn":
          ok = c.discardedThisTurn;
          break;
        case "powerLTtoughness":
          ok = c.power < c.toughness;
          break;
        case "Damaged":
          ok = localHost.damagedBy.has(c);
          break;
        case "ThisTurnCast":
          ok = (board?.players ?? []).some((pl) =>
            pl.castThisTurn.some((x) => x === c || x.physical === c.physical),
          );
          break;
        case "withVigilance":
          ok = c.has("Vigilance");
          break;
        case "ActivePlayerCtrl":
          ok = c.ctrl.active;
          break;
        case "RememberedPlayerCtrl":
          ok = c.ctrl === ctx.rememberedPlayer;
          break;
        case "wasCast":
          ok = !!c.castFrom;
          break;
        case "wasCastByYou":
          ok = !!c.castFrom && c.ctrl === me;
          break;
        case "wasCastFromHand":
          ok = c.castFrom === "Hand";
          break;
        case "wasCastFromYourHand":
          ok = c.castFrom === "Hand" && c.owner === me;
          break;
        case "wasCastFromGraveyard":
          ok = c.castFrom === "Graveyard";
          break;
        case "wasCastFromCommand":
          ok = c.castFrom === "Command";
          break;
        case "wasCastFromLibrary":
          ok = c.castFrom === "Library";
          break;
        case "hasABasicLandType":
          ok = ["Plains", "Island", "Swamp", "Mountain", "Forest"].some((k) =>
            c.is(k),
          );
          break;
        case "hasXCost":
          ok = c.def.cost.x > 0;
          break;
        case "greatestPower": {
          ok = c.creature;
          if (!ok || !board) break;
          // Checking every creature against the whole field is quadratic.
          // Count the scan so that a huge board stops at the work limit.
          board.scanLayer?.(board.field.length);
          for (const x of board.field)
            if (x.power > c.power && x.creature) {
              ok = false;
              break;
            }
          break;
        }
        case "cmcM20":
          ok = c.def.mv % 2 === 0;
          break;
        case "cmcM21":
          ok = c.def.mv % 2 === 1;
          break;
        case "sharesCardTypeWith TriggeredCard": {
          const refCard = ctx.event?.card;
          ok =
            !!refCard &&
            [
              "Artifact",
              "Battle",
              "Creature",
              "Enchantment",
              "Instant",
              "Kindred",
              "Land",
              "Planeswalker",
              "Sorcery",
            ].some((t) => refCard.is(t) && c.is(t));
          break;
        }
        case "ControlledBy TriggeredDefendingPlayer":
        case "ControlledBy TriggeredTarget": {
          const defPlayer =
            ctx.event?.victim instanceof Seat
              ? ctx.event.victim
              : ctx.event?.victim?.ctrl;
          ok = !!defPlayer && c.ctrl === defPlayer;
          break;
        }
        case "ControlledBy TriggeredActivator":
          ok = !!ctx.event?.player && c.ctrl === ctx.event.player;
          break;
        case "wasCastFromYourHandByYou":
          ok = c.castFrom === "Hand" && c.ctrl === me;
          break;
        case "wasCastFromYourGraveyard":
          ok = c.castFrom === "Graveyard" && c.owner === me;
          break;
        case "MayPlaySource":
        case "CastSa Spell.MayPlaySource":
          ok =
            !!c.mayPlayHost &&
            (c.mayPlayHost === host ||
              c.mayPlayHost.physical === host.physical);
          break;
        case "ThisTurnEnteredFrom_Battlefield":
        case "ThisTurnEnteredFrom_Graveyard":
        case "ThisTurnEnteredFrom_Exile":
        case "ThisTurnEnteredFrom_Hand":
        case "ThisTurnEnteredFrom_Library":
        case "ThisTurnEnteredFrom_Command":
          // CardProperty requires a move into the current zone this turn.
          ok =
            c.enteredThisTurn &&
            c.enteredFrom === key.slice("ThisTurnEnteredFrom_".length);
          break;
        case "TriggeredAttacker":
          ok = c === ctx.event?.card;
          break;
        case "sharesCreatureTypeWith TriggeredAttacker": {
          // CardProperty resolves the reference against this attack trigger.
          const attacker = ctx.event?.card;
          ok = !!attacker && (
            (attacker.changeling && c.changeling) ||
            (attacker.changeling ? c : attacker).types.some(
              (type) =>
                !NON_CREATURE_SUBTYPES.has(type) &&
                (attacker.changeling || c.changeling || c.is(type)),
            )
          );
          break;
        }
        case "sharesCreatureTypeWith Commander":
          ok = me.deck.commanders.some((d) =>
            d.types.some(
              (k) =>
                ![
                  "Creature",
                  "Legendary",
                  "Artifact",
                  "Enchantment",
                  "Snow",
                  "Planeswalker",
                  "Land",
                  "Kindred",
                ].includes(k) && c.is(k),
            ),
          );
          break;
        case "IsGoaded":
          ok = !!(
            c.goadedBy ||
            c.goadSource ||
            c.goaders?.size ||
            c.staticGoaders?.size
          );
          break;
        case "kicked":
          ok = c.kicked > 0;
          break;
        case "TopLibrary":
          ok = c.zone === "Library" && c.owner.Library.at(-1) === c;
          break;
        case "inZoneStack":
          ok = c.zone === "Stack";
          break;
        case "TriggeredCards":
          ok = !!ctx.event?.changed?.includes(c);
          break;
        case "StrictlySelf":
          ok = c === host;
          break;
        case "EnchantedBy Aura.YouCtrl":
        case "EnchantedBy Aura.Other":
          ok = !!board?.field.some(
            (aura) =>
              aura.attached === c &&
              aura.is("Aura") &&
              (key === "EnchantedBy Aura.Other"
                ? aura !== host
                : aura.ctrl === me),
          );
          break;
        case "enchanted":
          ok = c.enchanted;
          break;
        case "equipped":
          ok = c.equipped;
          break;
        case "modified":
          ok = c.modified || Object.values(c.counters).some((n) => n > 0);
          break;
        case "IsMonstrous":
          ok = c.monstrous;
          break;
        case "faceDown":
          ok = c.manifested || !!c.front?.morph;
          break;
        case "turnedFaceUpThisTurn":
          ok = c.turnedUp;
          break;
        case "withoutDecayed":
          ok = !c.has("Decayed");
          break;
        case "ThisTurnEntered":
          ok = c.enteredThisTurn;
          break;
        case "Outlaw":
          ok =
            (c.creature || c.is("Kindred")) &&
            ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"].some((k) =>
              c.is(k),
            );
          break;
        case "Historic":
          ok = c.is("Artifact") || c.is("Legendary") || c.is("Saga");
          break;
        case "AdventureCard":
          ok = c.def.mode === "Adventure";
          break;
        case "Any":
          ok = c.creature || c.is("Planeswalker") || c.is("Battle");
          break;
        case "SpellAbility":
          ok = true;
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
        case "targetedBy":
          ok = c === ctx.target || !!ctx.targets?.includes(c);
          break;
        case "withDefender":
          ok = c.has("Defender");
          break;
        case "Permanent":
          ok = !c.is("Instant") && !c.is("Sorcery");
          break;
        case "YourTeamCtrl":
          ok = c.ctrl === me;
          break;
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

        case "Other":
        case "StrictlyOther":
          ok = c !== host;
          break;
        case "IsCommander":
          ok = c.commander;
          break;
        case "ExiledWithSource":
          ok =
            host.linked.includes(c) ||
            host.exiled.includes(c) ||
            host.imprinted.includes(c) ||
            host.hidden === c;
          break;
        case "YourGraveyard":
          ok = c.zone === "Graveyard" && c.owner === me;
          break;
        case "OppGraveyard":
          ok = c.zone === "Graveyard" && c.owner !== me;
          break;
        case "IsRemembered":
        case "IsTriggerRemembered":
          ok = !!(
            ctx.remembered?.includes(c) ||
            (!ctx.remembered?.length && host.remembered.includes(c))
          );
          break;
        case "DamagedBy":
          ok = c.damagedBy.has(host);
          break;
        case "IsImprinted":
          ok = host.imprinted.includes(c);
          break;
        case "IsSuspected":
          ok = c.suspected;
          break;
        case "IsSaddled":
          ok = c.saddled;
          break;
        case "IsChosenCard":
        case "ChosenCard":
          ok = host.chosenCards.includes(c);
          break;
        case "ChosenPlayerCtrl":
        case "ChosenCtrl":
          ok = !!host.chosenPlayer && c.ctrl === host.chosenPlayer;
          break;
        case "ChosenPlayerOwn":
        case "ChosenOwn":
          ok = !!host.chosenPlayer && c.owner === host.chosenPlayer;
          break;
        case "ExiledWithSourceLKI":
          ok =
            c.zone === "Exile" &&
            (host.linked.includes(c) ||
              host.exiled.includes(c) ||
              host.imprinted.includes(c));
          break;
        case "EquippedBy":
        case "AttachedBy":
        case "EnchantedBy":
          ok = host.attached === c;
          break;
        case "Attached":
          ok = c.attached === localHost;
          break;
        case "ChosenColor":
          ok = !!(host.chosenColor & c.colors);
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
        case "withoutFlying":
          ok = !c.has("Flying");
          break;
        case "withFlying":
          ok = c.has("Flying");
          break;
        case "counters":
          ok = compare(c.counters[term.counter!] ?? 0, [term.op!, term.value!]);
          break;
        case "power":
        case "toughness":
        case "cmc": {
          const { op, value, threshold } = term;
          ok =
            !!op &&
            compare(key === "cmc" ? c.def.mv : c[key], [
              op,
              threshold === undefined
                ? value!
                : board
                  ? amount(board, ctx, threshold)
                  : evalLocalAmount(threshold, ctx),
            ]);
          break;
        }
        case "White":
        case "WhiteSource":
        case "Blue":
        case "BlueSource":
        case "Black":
        case "BlackSource":
        case "Red":
        case "RedSource":
        case "Green":
        case "GreenSource":
          ok = !!(c.colors & COLOR_MASK[key]);
          break;
        case "Colorless":
          ok = c.colors === 0;
          break;
        case "MultiColor":
          ok = !!(c.colors & (c.colors - 1));
          break;
        default:
          if (key.startsWith("named") && key.length > 5) {
            const targetName = key
              .slice(5)
              .replaceAll(";", ",")
              .replaceAll("_", " ");
            ok = c.def.name === targetName;
          } else ok = c.is(key);
      }
      if (ok === not) continue groups;
    }
    return true;
  }
  return false;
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
  if (a.arg === "Targeted" && !target) return 0;
  if (a.arg === "Imprinted" && !host.imprinted.length) return 0;
  if (a.arg === "TriggerRemembered" && !ctx.remembered?.length) return 0;
  const ref =
    a.arg === "Sacrificed"
      ? (ctx.sacrificed ?? host)
      : a.arg === "Imprinted"
        ? (host.imprinted.at(-1) ?? host)
        : a.arg === "TriggerRemembered"
          ? (ctx.remembered?.[0] ?? host)
          : a.arg === "ParentTargeted" && ctx.parent?.[0] instanceof Card
            ? ctx.parent[0]
            : ["Remembered", "RememberedLKI"].includes(a.arg)
              ? (ctx.remembered?.[0] ?? host)
              : a.arg === "Targeted" && target instanceof Card
                ? target
                : a.arg === "TriggeredCard" ||
                    a.arg === "TriggeredCardLKICopy" ||
                    a.arg === "TriggeredAttackerLKICopy" ||
                    a.arg === "TriggeredSpellAbility"
                  ? (event?.card ?? host)
                  : host;
  let n = 0;
  switch (a.kind) {
    case "Compare":
      return compare(amount(b, ctx, a.by), [a.arg, a.value!])
        ? a.yes!
        : a.otherwise!;
    case "CardsInHand":
      n = (a.arg === "TargetedPlayer" && target instanceof Seat ? target : me)
        .Hand.length;
      break;
    case "GreatestCommanderManaCost":
      n = Math.max(0, ...me.deck.commanders.map((d) => d.mv));
      break;
    case "SVar":
      n = amount(b, ctx, a.base);
      break;
    case "negate":
      return -amount(b, ctx, a.by);
    case "CardNumColors":
      for (let mask = ref.colors; mask; mask &= mask - 1) n++;
      break;
    case "TimesKicked":
      n = host.kicked;
      break;
    case "Kicked":
      return (ctx.kicked ?? host.kicked)
        ? amount(b, ctx, a.by)
        : (a.otherwise ?? 0);
    case "wasCastFromYourHandByYou":
      return host.castFrom === "Hand" && host.ctrl === me
        ? amount(b, ctx, a.by)
        : (a.otherwise ?? 0);
    case "Morbid":
      return b.players.some((p) =>
        p.transitions.some(
          (e) =>
            e.origin === "Battlefield" &&
            e.destination === "Graveyard" &&
            e.card?.creature,
        ),
      )
        ? amount(b, ctx, a.by)
        : (a.otherwise ?? 0);
    case "Party": {
      const roles = ["Cleric", "Rogue", "Warrior", "Wizard"];
      const masks = b.field
        .filter((c) => c.ctrl === me && c.creature)
        .map((c) =>
          roles.reduce((m, role, i) => m | (c.is(role) ? 1 << i : 0), 0),
        )
        .filter((m) => m > 0);
      let best = 0;
      const used = new Set<number>();
      const search = (roleIdx: number, count: number) => {
        if (count > best) best = count;
        if (best === 4 || roleIdx === 4 || count + (4 - roleIdx) <= best)
          return;
        for (let i = 0; i < masks.length; i++)
          if (!used.has(i) && masks[i] & (1 << roleIdx)) {
            used.add(i);
            search(roleIdx + 1, count + 1);
            used.delete(i);
          }
        search(roleIdx + 1, count);
      };
      search(0, 0);
      n = best;
      break;
    }
    case "IfCastInOwnMainPhase":
      return host.mainCast ||
        (host.zone !== "Stack" &&
          b.active === me &&
          ["Main1", "Main2"].includes(
            (b as Board & { phase?: string }).phase ?? "",
          ))
        ? amount(b, ctx, a.by)
        : (a.otherwise ?? 0);
    case "Domain":
      n = ["Plains", "Island", "Swamp", "Mountain", "Forest"].filter((t) =>
        b.field.some((c) => c.ctrl === me && c.is("Land") && c.is(t)),
      ).length;
      break;
    case "Devotion":
    case "DevotionDual":
      for (const c of b.field)
        if (c.ctrl === me)
          for (const pip of c.def.cost.mana.pips)
            if (pip.mask & (a.mask ?? 0)) n++;
      break;
    case "ThisTurnEntered":
      for (const p of b.players)
        for (const e of p.transitions)
          if (
            e.destination === a.zone &&
            (!a.from || e.origin === a.from) &&
            e.card &&
            matches(e.card, a.filter, ctx, b)
          )
            n++;
      break;
    case "YourCountersExperience":
      n = me.experience;
      break;
    case "CastTotalManaSpent":
      n = ref.manaSpent;
      break;
    case "ResolvedThisTurn": {
      const targetRule = ctx.rootRule ?? ctx.rule;
      n = targetRule ? (host.resolvedCount.get(targetRule) ?? 0) : 0;
      break;
    }
    case "ThisTurnCast": {
      const cast = b.players
        .flatMap((p) => p.castThisTurn)
        .filter((c) => matches(c, a.filter, ctx, b));
      n =
        a.arg === "DifferentCardNames"
          ? new Set(cast.map((c) => c.def.name)).size
          : a.arg === "DifferentCardPower"
            ? new Set(cast.map((c) => c.power)).size
            : a.arg === "GreatestCardManaCost"
              ? Math.max(0, ...cast.map((c) => c.def.mv))
              : cast.length;
      break;
    }
    case "Valid": {
      const cards =
        a.zone === "Cast"
          ? (event?.cast ?? [])
          : a.zone === "TriggeredCard"
            ? event?.card
              ? [event.card]
              : []
            : a.zone === "Remembered"
              ? (ctx.remembered ?? [])
              : a.zone === "Graveyard"
                ? b.players.flatMap((p) => p.Graveyard)
                : a.zone === "Hand"
                  ? b.players.flatMap((p) => p.Hand)
                  : a.zone === "Exile"
                    ? b.players.flatMap((p) => p.Exile)
                    : b.field;
      // Simple counts dominate token and land triggers. Reject controllers
      // before card types, and avoid materializing a list just to count it.
      if (!a.arg || a.arg === "Amount") {
        const own = ownOnly(a.filter);
        const clause = a.filter?.length === 1 ? a.filter[0] : undefined;
        const type = clause?.[0];
        if (
          own &&
          clause?.length === 2 &&
          type &&
          !type.not &&
          (type.key === "Land" ||
            type.key === "Artifact" ||
            type.key === "Creature")
        ) {
          for (const c of cards) if (c.ctrl === me && c.is(type.key)) n++;
        } else {
          for (const c of cards)
            if ((!own || c.ctrl === me) && matches(c, a.filter, ctx, b)) n++;
        }
        break;
      }
      const valid = cards.filter((c) => matches(c, a.filter, ctx, b));
      // AbilityUtils.countCardTypesFromList takes the union of core types.
      if (a.arg === "CardTypes" || a.arg === "CardTypesPermanent") {
        const types = new Set<string>();
        for (const c of valid)
          for (const t of c.types)
            if (
              CARD_TYPES.has(t) &&
              (a.arg === "CardTypes" ||
                !["Instant", "Sorcery", "Kindred", "Tribal"].includes(t))
            )
              types.add(t === "Tribal" ? "Kindred" : t);
        n = types.size;
        break;
      }
      n =
        a.arg === "DifferentCardNames"
          ? new Set(valid.map((c) => c.def.name)).size
          : a.arg === "DifferentCardPower"
            ? new Set(valid.map((c) => c.power)).size
            : a.arg === "GreatestCardManaCost"
              ? Math.max(0, ...valid.map((c) => c.def.mv))
              : a.arg === "GreatestCardPower"
                ? Math.max(0, ...valid.map((c) => c.power))
                : a.arg === "CardPower"
                  ? valid.reduce((x, c) => x + c.power, 0)
                  : valid.length;
      break;
    }
    case "Number":
      n = a.value ?? 0;
      break;
    case "CardManaCost":
    case "CardManaCostLKI":
      n =
        a.arg === "TriggerObjectsAttackers"
          ? (event?.changed ?? []).reduce((s, c) => s + c.def.mv, 0)
          : ref.def.mv;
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
      n =
        a.arg === "TriggerObjectsAttackers"
          ? (event?.changed ?? []).reduce((s, c) => s + Math.max(0, c.power), 0)
          : ref.power;
      break;
    case "CardToughness":
      n =
        a.arg === "TriggerObjectsAttackers"
          ? (event?.changed ?? []).reduce(
              (s, c) => s + Math.max(0, c.toughness),
              0,
            )
          : ref.toughness;
      break;
    case "CardCounters": {
      const holder =
        a.zone === "TriggeredCard" || a.zone === "TriggeredCardLKICopy"
          ? event?.card
          : a.zone === "Targeted" || a.zone === "ParentTargeted"
            ? target instanceof Card
              ? target
              : host
            : a.zone === "Remembered" || a.zone === "RememberedLKI"
              ? ctx.remembered?.[0]
              : host;
      n =
        a.arg === "ALL"
          ? Object.values(holder?.counters ?? {}).reduce((x, y) => x + y, 0)
          : (holder?.counters[a.arg] ?? 0);
      break;
    }
    case "YourLifeTotal":
      n = me.life;
      break;
    case "YourStartingLife":
      n = me.deck.commander ? 40 : 20;
      break;
    case "HighestValid": {
      const zones = a.zone ? a.zone.split(",") : ["Battlefield"];
      const pool = zones.flatMap((z) =>
        z === "Battlefield"
          ? b.field
          : z === "Graveyard"
            ? b.players.flatMap((p) => p.Graveyard)
            : z === "Hand"
              ? b.players.flatMap((p) => p.Hand)
              : z === "Exile"
                ? b.players.flatMap((p) => p.Exile)
                : z === "Library"
                  ? b.players.flatMap((p) => p.Library)
                  : [],
      );
      const targets =
        a.arg === "PlayerCountPlayers"
          ? b.players.filter((p) => !p.lost)
          : b.players.filter((p) => p !== me && !p.lost);
      n = Math.max(
        0,
        ...targets.map(
          (pl) =>
            pool.filter((c) => matches(c, a.filter, { ...ctx, me: pl }, b))
              .length,
        ),
      );
      break;
    }
    case "HasPropertyIsCorrupted":
      n = b.players.filter(
        (p) =>
          !p.lost &&
          p.corrupted &&
          (a.arg === "PlayerCountPlayers" || p !== me),
      ).length;
      break;
    case "RadCounters":
      n =
        a.arg === "PlayerCountPlayers"
          ? b.players.reduce((sum, p) => sum + (p.lost ? 0 : p.rad), 0)
          : a.arg === "TriggeredTarget"
            ? event?.victim instanceof Seat
              ? event.victim.rad
              : 0
            : me.rad;
      break;
    case "AttackedLife": {
      const threshold = amount(b, ctx, a.base);
      n =
        event?.defenders?.filter(
          (p) =>
            p instanceof Seat && !p.lost && compare(p.life, [a.arg, threshold]),
        ).length ?? 0;
      break;
    }
    case "LowestLifeTotal":
    case "HighestLifeTotal": {
      const targets =
        a.arg === "PlayerCountPlayers"
          ? b.players.filter((p) => !p.lost)
          : b.players.filter((p) => p !== me && !p.lost);
      const totals = targets.map((pl) => pl.life);
      n =
        a.kind === "LowestLifeTotal" && totals.length
          ? Math.min(...totals)
          : Math.max(0, ...totals);
      break;
    }
    case "HighestLifeLostThisTurn":
      // AbilityUtils.playerXCount takes the maximum per registered
      // player, including a seat eliminated by this turn's damage.
      for (const p of b.players)
        if (p !== me || a.arg === "PlayerCountDefinedRegistered")
          n = Math.max(n, p.lifeLostThisTurn);
      break;
    case "YouDrewThisTurn":
      n = me.drawsThisTurn;
      break;
    case "HasPropertyLostLifeThisTurn":
      n =
        a.arg === "PlayerCountOpponents"
          ? b.players.filter(
              (p) => p !== me && !p.lost && p.lifeLostThisTurn > 0,
            ).length
          : a.arg === "PlayerCountPlayers"
            ? b.players.filter((p) => !p.lost && p.lifeLostThisTurn > 0).length
            : me.lifeLostThisTurn > 0
              ? 1
              : 0;
      break;
    case "LifeYouGainedThisTurn":
      n = me.gained;
      break;
    case "LifeOppsLostThisTurn":
      n = b.players
        .filter((p) => p !== me)
        .reduce((s, p) => s + p.lifeLostThisTurn, 0);
      break;
    case "CardsDiscardedThisTurn":
      n =
        a.arg === "PlayerCountPropertyYou"
          ? me.discardedThisTurn
          : b.players.reduce((s, p) => s + p.discardedThisTurn, 0);
      break;
    case "LifeLostThisTurn":
      n = (a.arg === "TargetedPlayer" && target instanceof Seat ? target : me)
        .lifeLostThisTurn;
      break;
    case "LandsPlayed":
      n = me.landsPlayedThisTurn;
      break;
    case "DamageThisTurn":
      n = me.damageTakenThisTurn;
      break;
    case "DamageToOppsThisTurn":
      n = me.damageToOppsThisTurn;
      break;
    case "OpponentsAttackedThisCombat":
      n = me.oppsAttackedThisCombat.size;
      break;
    case "OpponentsAttackedThisTurn":
      n = me.oppsAttackedThisTurn.size;
      break;
    case "HasPropertyBeenAttackedThisCombat":
      n = me.attackedThisCombat ? 1 : 0;
      break;
    case "HasPropertyActive":
      n = me === b.active ? 1 : 0;
      break;
    case "SacrificedThisTurn":
      n = me.sacrificedThisTurn.filter((c) =>
        matches(c, a.filter, ctx, b),
      ).length;
      break;
    case "ScryNum":
      n = event?.amount ?? 0;
      break;
    case "GreatestCardPower":
      n =
        a.arg === "TriggerObjectsAttackers"
          ? Math.max(0, ...(event?.changed ?? []).map((c) => c.power))
          : 0;
      break;
    case "GreatestCardManaCost":
      n =
        a.arg === "TriggerObjectsAttackers"
          ? Math.max(0, ...(event?.changed ?? []).map((c) => c.def.mv))
          : 0;
      break;
    case "AttackersDeclared":
      n = me.attackersDeclared;
      break;
    case "xPaid":
      n = ctx.x ?? host.x;
      break;
    case "Amount":
      if (a.arg === "TriggeredPlayersTargets") {
        n = event?.targets?.filter((t) => t instanceof Seat).length ?? 0;
        break;
      }
      if (a.arg === "TriggeredPlayersDefenders") {
        n = event?.defenders?.filter((d) => d instanceof Seat).length ?? 0;
        break;
      }
      n =
        a.arg === "DungeonsCompleted"
          ? me.completed
          : a.arg === "TriggerCount" || a.arg === "TriggerObjectsAttackers"
            ? (event?.changed?.length ?? event?.amount ?? 0)
            : a.arg === "Imprinted"
              ? host.imprinted.length
              : a.arg === "PlayerCountOpponents"
                ? b.players.filter((p) => p !== me && !p.lost).length
                : a.arg === "PlayerCountPlayers"
                  ? b.players.filter((p) => !p.lost).length
                  : (ctx.remembered?.length ?? 0);
      break;
    case "DamageAmount":
    case "LifeAmount":
      n = event?.amount ?? 0;
      break;
    case "ReplaceCount":
      n = ctx.replaceAmount ?? 0;
      break;
    case "variable":
      n = ctx.vars?.[a.arg] ?? host.vars?.[a.arg] ?? a.value ?? 0;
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
function presentCards(b: Board, zone?: string) {
  switch (zone) {
    case "Hand":
    case "Graveyard":
    case "Exile":
    case "Command":
      return b.players.flatMap((p) => p[zone]);
    default:
      return b.field;
  }
}
function checkFlagCondition(b: Board, p: Seat, key: string): boolean {
  switch (key) {
    case "Blessing":
      return p.blessing;
    case "PlayerTurn":
      return p === b.active;
    case "NotPlayerTurn":
      return p !== b.active;
    case "Threshold":
      return p.Graveyard.length >= 7;
    case "Hellbent":
      return p.Hand.length === 0;
    case "Metalcraft":
      return (
        b.field.filter((c) => c.ctrl === p && c.is("Artifact")).length >= 3
      );
    case "Delirium":
      return (
        [
          "Artifact",
          "Battle",
          "Creature",
          "Enchantment",
          "Instant",
          "Kindred",
          "Land",
          "Planeswalker",
          "Sorcery",
        ].filter((k) => p.Graveyard.some((c) => c.is(k))).length >= 4
      );
    case "Revolt":
      return b.players.some((pl) =>
        pl.transitions.some(
          (e) => e.origin === "Battlefield" && e.player === p,
        ),
      );
    case "FatefulHour":
      return p.life <= 5;
    case "Monarch":
      return b.monarch === p;
    case "Bloodthirst":
      return b.players.some((o) => o !== p && !o.lost && o.damagedThisTurn);
    case "EnduringStory":
      return p.enduringStory;
    default:
      return true;
  }
}
export function matchPhase(spec: string, cur: string) {
  if (spec === cur) return true;
  if (spec === "Combat")
    return ["BeginCombat", "Combat", "EndCombat"].includes(cur);
  if (spec === "Declare Attackers" && cur === "Combat") return true;
  const m = spec.match(/^(.+)->(.+)$/);
  if (!m) return false;
  const order = [
    "Upkeep",
    "Draw",
    "Main1",
    "BeginCombat",
    "Declare Attackers",
    "Declare Blockers",
    "Combat Damage",
    "EndCombat",
    "Main2",
    "End of Turn",
  ];
  const mapped = cur === "Combat" ? "Declare Attackers" : cur;
  const lo = order.indexOf(m[1].trim()),
    hi = order.indexOf(m[2].trim()),
    at = order.indexOf(mapped);
  return lo >= 0 && hi >= 0 && at >= lo && at <= hi;
}
const FLAG_COND_KEYS = [
  "Revolt",
  "Hellbent",
  "Threshold",
  "Metalcraft",
  "Delirium",
  "FatefulHour",
  "Monarch",
  "Blessing",
  "Bloodthirst",
  "EnduringStory",
];
export function condition(b: Board, ctx: Context, r: Rule) {
  if (r.blocked) return false;
  if (r.hasCondition === false) return true;
  const { filters: f, nums: n, comparisons: c } = r;
  if (r.args.PlayerTurn) {
    const wantOwn = r.args.PlayerTurn === "True" || r.args.PlayerTurn === "You";
    if (wantOwn !== (ctx.me === b.active)) return false;
  }
  if (
    r.args.ConditionPlayerTurn &&
    (r.args.ConditionPlayerTurn === "True") !== (ctx.me === b.active)
  )
    return false;
  if (
    r.args.OpponentTurn &&
    (r.args.OpponentTurn === "True") !== (ctx.me !== b.active)
  )
    return false;
  if (
    r.lists.Phases &&
    b.phase &&
    !r.lists.Phases.some((ph) => matchPhase(ph, b.phase!))
  )
    return false;
  if (
    r.lists.ConditionPhases &&
    b.phase &&
    !r.lists.ConditionPhases.some((ph) => matchPhase(ph, b.phase!))
  )
    return false;
  if (
    r.lists.ActivationPhases &&
    b.phase &&
    !r.lists.ActivationPhases.some((ph) => matchPhase(ph, b.phase!))
  )
    return false;
  if (
    (r.args.ActivationFirstCombat === "True" ||
      r.args.ConditionFirstCombat === "True" ||
      r.args.FirstCombat === "True") &&
    b.active.combatsThisTurn > 1
  )
    return false;
  for (let i = 0; i < FLAG_COND_KEYS.length; i++) {
    const condKey = FLAG_COND_KEYS[i];
    if (
      r.args[condKey] &&
      (r.args[condKey] === "True") !== checkFlagCondition(b, ctx.me, condKey)
    )
      return false;
  }
  for (const key of [r.args.Condition, r.args.Activation]) {
    if (!key) continue;
    if (key === "Kicked") {
      if (!ctx.host.kicked) return false;
    } else if (key === "NotKicked") {
      if (ctx.host.kicked) return false;
    } else if (!checkFlagCondition(b, ctx.me, key)) return false;
  }
  const cmpPair = (key: string): [string, number] | undefined => {
    const raw = c[key];
    if (!raw) return undefined;
    if (Number.isNaN(raw[1]) && n["cmp_" + key] !== undefined)
      return [raw[0], amount(b, ctx, n["cmp_" + key])];
    return raw;
  };
  let checkCtx = ctx;
  if (r.args.CheckDefinedPlayer) {
    const cdp = r.args.CheckDefinedPlayer;
    if (cdp === "You.isMonarch") {
      if (b.monarch !== ctx.me) return false;
    } else if (cdp === "Opponent.isMonarch") {
      if (!b.monarch || b.monarch === ctx.me) return false;
    } else if (cdp === "You.hasInitiative") {
      if (b.initiative !== ctx.me) return false;
    } else if (cdp === "You.withMostLife") {
      if (b.players.some((pl) => !pl.lost && pl.life > ctx.me.life))
        return false;
    } else if (cdp === "You.committedCrimeThisTurn") {
      if (!ctx.me.committedCrimeThisTurn) return false;
    } else if (cdp.startsWith("You.damageDoneSingleSource ")) {
      const m = cdp.match(
        /^You\.damageDoneSingleSource (GE|GT|EQ|LE|LT)(\d+)$/,
      );
      if (m && !compare(ctx.me.maxSingleDamageThisTurn, [m[1], +m[2]]))
        return false;
    } else {
      const defP =
        cdp === "Targeted" && ctx.target instanceof Seat
          ? ctx.target
          : cdp === "TriggeredPlayer"
            ? ctx.event?.player
            : cdp === "ActivePlayer"
              ? b.active
              : cdp === "Opponent"
                ? b.players.find((pl) => pl !== ctx.me && !pl.lost)
                : undefined;
      if (defP) checkCtx = { ...ctx, me: defP };
    }
  }
  if (
    n.CheckSVar !== undefined &&
    !compare(amount(b, checkCtx, n.CheckSVar), cmpPair("SVarCompare"))
  )
    return false;
  if (
    n.ConditionCheckSVar !== undefined &&
    !compare(
      amount(b, checkCtx, n.ConditionCheckSVar),
      cmpPair("ConditionSVarCompare"),
    )
  )
    return false;
  if (f.IsPresent) {
    const scope =
      r.args.PresentDefined === "Remembered"
        ? (ctx.remembered ?? [])
        : r.args.PresentDefined === "Imprinted"
          ? ctx.host.imprinted
          : r.args.PresentDefined === "ChosenCard" ||
              r.args.PresentDefined === "ChosenCards"
            ? ctx.host.chosenCards
            : r.args.PresentDefined === "Targeted"
              ? ctx.target
                ? [ctx.target]
                : []
              : r.args.PresentDefined === "Self"
                ? [ctx.host]
                : r.args.PresentDefined === "TriggeredCard" ||
                    r.args.PresentDefined === "TriggeredCardLKICopy"
                  ? ctx.event?.card
                    ? [ctx.event.card]
                    : []
                  : ["Enchanted", "Equipped", "Attached"].includes(
                        r.args.PresentDefined ?? "",
                      )
                    ? ctx.host.attached
                      ? [ctx.host.attached]
                      : []
                    : presentCards(b, r.args.PresentZone);
    if (
      !compare(
        scope.filter((x) => matches(x, f.IsPresent, ctx, b)).length,
        cmpPair("PresentCompare"),
      )
    )
      return false;
  }
  if (
    f.ConditionPresent &&
    !compare(
      (r.args.ConditionDefined === "Remembered"
        ? (ctx.remembered ?? [])
        : r.args.ConditionDefined === "Imprinted"
          ? ctx.host.imprinted
          : r.args.ConditionDefined === "ChosenCard" ||
              r.args.ConditionDefined === "ChosenCards"
            ? ctx.host.chosenCards
            : r.args.ConditionDefined === "Targeted"
              ? ctx.target
                ? [ctx.target]
                : []
              : r.args.ConditionDefined === "Self"
                ? [ctx.host]
                : presentCards(b, r.args.ConditionPresentZone)
      ).filter((x) => matches(x, f.ConditionPresent, ctx, b)).length,
      cmpPair("ConditionCompare"),
    )
  )
    return false;
  return true;
}
export function matchesPlayer(
  p: Seat,
  spec: string | undefined,
  ctx: Context,
  b: Board,
): boolean {
  if (!spec || spec === "Player") return true;
  if (spec === "You") return p === ctx.me;
  if (
    spec === "Opponent" ||
    spec === "Player.Opponent" ||
    spec === "Player.Other"
  )
    return p !== ctx.me;
  if (spec === "Opponent.Active") return p !== ctx.me && p === b.active;
  if (spec === "Player.IsRemembered")
    return ctx.rememberedPlayers?.includes(p) ?? p === ctx.rememberedPlayer;
  if (spec === "Player.Chosen") return p === ctx.host.chosenPlayer;
  if (spec === "Player.NotChosen") return p !== ctx.host.chosenPlayer;
  if (spec === "Player.EnchantedBy" || spec === "EnchantedPlayer")
    return p === ctx.host.attachedPlayer;
  if (spec === "Player.ActivePlayer") return p === b.active;
  if (spec === "Player.NonActive") return p !== b.active;
  if (spec === "CardOwner") return p === ctx.host.owner;
  return false;
}
export function matchesAbility(
  spec: string | undefined,
  c: Card,
  ability: Rule | undefined,
  ctx: Context,
  filter?: Filter,
): boolean {
  if (!spec) return true;
  return spec.split(",").some((raw) => {
    const part = raw.trim();
    if (part.startsWith("SpellAbility")) {
      const isMana =
        !!ability &&
        (ability.op === "Mana" || ability.op === "ManaReflected") &&
        !ability.price.isLoyalty;
      if (part.includes("!ManaAbility") && isMana) return false;
      return true;
    }
    if (part.startsWith("Activated")) {
      if (!ability || !ability.args.AB) return false;
      const isMana =
        (ability.op === "Mana" || ability.op === "ManaReflected") &&
        !ability.price.isLoyalty;
      if (part.includes("!ManaAbility") && isMana) return false;
      if (
        part.includes("Loyalty") &&
        !(ability.price.isLoyalty || ability.args.Planeswalker)
      )
        return false;
      if (
        part.includes("Equip") &&
        !(ability.op === "Attach" && c.is("Equipment"))
      )
        return false;
      return true;
    }
    if (part.startsWith("Spell")) {
      if (ability && !ability.args.SP) return false;
      return filter ? matches(c, filter, ctx) : true;
    }
    if (part.startsWith("Ability")) {
      if (!ability || ability.args.SP) return false;
      return filter ? matches(c, filter, ctx) : true;
    }
    if (part.startsWith("Triggered")) {
      if (!ability || ability.args.SP || ability.args.AB) return false;
      return filter ? matches(c, filter, ctx) : true;
    }
    return false;
  });
}
export function cantBeActivated(
  b: Board,
  p: Seat,
  c: Card,
  ability: Rule,
): boolean {
  const check = (
    host: Card,
    r: Rule,
    me: Seat,
    remembered?: Card[],
  ): boolean => {
    if (r.kind !== "static" || r.op !== "CantBeActivated" || r.blocked)
      return false;
    if (r.level > host.level) return false;
    const ctx: Context = { host, me, remembered };
    if (!condition(b, ctx, r)) return false;
    if (!matchesPlayer(p, r.args.Activator, ctx, b)) return false;
    if (r.lists.AffectedZone && !r.lists.AffectedZone.includes(c.zone))
      return false;
    if (r.filters.ValidCard && !matches(c, r.filters.ValidCard, ctx))
      return false;
    return matchesAbility(r.args.ValidSA, c, ability, ctx, r.filters.ValidSA);
  };
  for (const host of b.field)
    for (const r of host.rules) if (check(host, r, host.ctrl)) return true;
  for (const e of b.effects ?? [])
    if (check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered)) return true;
  return false;
}
const CARD_TYPES = new Set([
  "Artifact",
  "Battle",
  "Creature",
  "Enchantment",
  "Instant",
  "Kindred",
  "Land",
  "Planeswalker",
  "Sorcery",
  "Tribal",
]);
const LAND_SUBTYPES = new Set([
  "Plains",
  "Island",
  "Swamp",
  "Mountain",
  "Forest",
  "Desert",
  "Gate",
  "Lair",
  "Locus",
  "Mine",
  "Power-Plant",
  "Sphere",
  "Tower",
  "Urza's",
  "Cave",
  "Town",
  "Planet",
]);
const NON_CREATURE_SUBTYPES = new Set([
  "Basic",
  "Legendary",
  "Snow",
  "World",
  ...CARD_TYPES,
  ...LAND_SUBTYPES,
  "Aura",
  "Background",
  "Cartouche",
  "Case",
  "Class",
  "Curse",
  "Role",
  "Room",
  "Rune",
  "Saga",
  "Shard",
  "Shrine",
  "Blood",
  "Clue",
  "Contraption",
  "Equipment",
  "Food",
  "Fortification",
  "Gold",
  "Incubator",
  "Junk",
  "Lander",
  "Map",
  "Powerstone",
  "Spacecraft",
  "Treasure",
  "Vehicle",
  "Arcane",
  "Adventure",
  "Lesson",
  "Omen",
  "Trap",
  "Siege",
]);
export function stripTypes(
  types: string[],
  creatureTypes: Set<string> | undefined,
  opts: {
    removeCardTypes?: boolean;
    removeCreatureTypes?: boolean;
    removeLandTypes?: boolean;
  },
): string[] {
  return types.filter((t) => {
    if (opts.removeCardTypes && CARD_TYPES.has(t)) return false;
    if (opts.removeLandTypes && LAND_SUBTYPES.has(t)) return false;
    if (
      opts.removeCreatureTypes &&
      (creatureTypes ? creatureTypes.has(t) : !NON_CREATURE_SUBTYPES.has(t))
    )
      return false;
    return true;
  });
}
function resolveColorMask(spec: string | undefined, host: Card): number {
  if (!spec) return 0;
  const mask = parseColorMask(spec);
  if (mask < 0) return 0;
  return (mask & 31) | (mask & 128 ? host.chosenColor : 0);
}
export const KEYWORD_COUNTERS = new Set([
  "Flying",
  "Vigilance",
  "Deathtouch",
  "Haste",
  "Lifelink",
  "First Strike",
  "Double Strike",
  "Trample",
  "Reach",
  "Indestructible",
  "Menace",
  "Hexproof",
  "Shadow",
  "Decayed",
  "Defender",
]);
export const EXTRA_PT_COUNTERS = new Set([
  "P1P0",
  "P1P2",
  "P2P2",
  "M1M0",
  "M2M2",
  "P0P1",
  "M0M1",
]);
const ONE_CARD: Card[] = [];
const EMPTY_CARDS: Card[] = [];
const COMBAT_STATIC_OPS = new Set([
  "CombatDamageToughness",
  "CanAttackDefender",
  "CantBlock",
  "CantAttack",
  "CantAttack,CantBlock",
  "CantBlockBy",
]);
// Battlefield order is timestamp order. Counters and temporary modifiers follow setters.
export function layers(b: Board) {
  for (const p of b.players) p.hexproof = p.shroud = false;
  const effects: Continuous[] = [];
  const buffed: Card[] = [],
    setters: Card[] = [],
    attachments: Card[] = [];
  let hasLivingMetal = false,
    layerUsed = 0,
    hasGraveyardAff = false,
    hasCombatStatic = false;
  for (let fi = 0; fi < b.field.length; fi++) {
    const c = b.field[fi];
    if (c.buffs.length) buffed.push(c);
    if (c.setBy) setters.push(c);
    if (c.attached) attachments.push(c);
    c.goadSource = undefined;
    c.allCreatureTypes = false;
    c.cantChangeControl = false;
    c.staticGoaders?.clear();
    c.ctrl = c.control?.at(-1) ?? c.base;
    c.attackHint = false;
    c.cantAttack = false;
    c.equipped = false;
    c.enchanted = false;
    c.modified = false;
    if (c.blockedBy.length) c.blockedBy.length = 0;
    c.rules = c.def.rules;
    if (c.buffs.length)
      for (const v of c.buffs) if (v.grants) c.rules = c.rules.concat(v.grants);
    c.damageToughness = c.ignoreDefender = false;
    c.colors = c.def.colors;
    c.keys = c.suspected ? c.def.keywords.concat("Menace") : c.def.keywords;
    if (c.keys.length) {
      c.cantBlock = c.suspected || c.keys.includes("Decayed");
      if (!hasLivingMetal && c.keys.includes("Living metal"))
        hasLivingMetal = true;
    } else c.cantBlock = c.suspected;
    if (c.hasKwCounter)
      for (const key in c.counters)
        if (c.counters[key] > 0 && KEYWORD_COUNTERS.has(key))
          c.keys = c.keys.concat(key);
    c.types = c.def.types;
    if (c.setBy) {
      const sa = c.setBy.args,
        sl = c.setBy.lists;
      if (sa.RemoveCardTypes || sa.RemoveCreatureTypes || sa.RemoveLandTypes)
        c.types = stripTypes(c.types, c.def.creatureTypes, {
          removeCardTypes: sa.RemoveCardTypes === "True",
          removeCreatureTypes: sa.RemoveCreatureTypes === "True",
          removeLandTypes: sa.RemoveLandTypes === "True",
        });
      if (sl.RemoveType)
        c.types = c.types.filter((k) => !sl.RemoveType.includes(k));
      if (sl.AddType) c.types = c.types.concat(sl.AddType);
      if (sl.RemoveKeyword)
        c.keys = c.keys.filter((k) => !sl.RemoveKeyword.includes(k));
      if (sl.AddKeyword) c.keys = c.keys.concat(sl.AddKeyword);
      if (c.setBy.grants) c.rules = c.rules.concat(c.setBy.grants);
      if (sa.SetColor) {
        c.colors = resolveColorMask(sa.SetColor, c);
      } else if (sa.Colors || sa.AddColor || sa.OverwriteColors === "True") {
        const mask = resolveColorMask(sa.Colors ?? sa.AddColor, c);
        c.colors = sa.OverwriteColors === "True" ? mask : c.colors | mask;
      }
    }
    c.changeling = c.keys.length > 0 && c.keys.includes("Changeling");
    c.power = c.def.power;
    c.toughness = c.def.toughness;
    c.basePower = c.def.power;
    c.baseToughness = c.def.toughness;
    const ls = c.def.layerStatics;
    if (ls)
      for (let ri = 0; ri < ls.length; ri++) {
        const r = ls[ri];
        if (r.level <= c.level) {
          effects.push({ host: c, r });
          if (r.op === "Continuous") {
            layerUsed |= r.layerMask ?? 0;
            if (r.args.AffectedZone === "Graveyard") hasGraveyardAff = true;
          } else hasCombatStatic = true;
        }
      }
    if (c.rules !== c.def.rules)
      for (let ri = c.def.rules.length; ri < c.rules.length; ri++) {
        const r = c.rules[ri];
        if (
          r.kind === "static" &&
          !r.blocked &&
          r.args.EffectZone !== "Graveyard" &&
          r.level <= c.level &&
          (r.op === "Continuous" || COMBAT_STATIC_OPS.has(r.op))
        ) {
          effects.push({ host: c, r });
          if (r.op === "Continuous") {
            layerUsed |= r.layerMask ?? 0;
            if (r.args.AffectedZone === "Graveyard") hasGraveyardAff = true;
          } else hasCombatStatic = true;
        }
      }
  }
  for (let pi = 0; pi < b.players.length; pi++) {
    const gy = b.players[pi].Graveyard;
    for (let gi = 0; gi < gy.length; gi++) {
      const host = gy[gi];
      if (host.types !== host.def.types) host.types = host.def.types;
      if (host.def.hasGraveyardStatic)
        for (const r of host.rules)
          if (
            r.kind === "static" &&
            r.op === "Continuous" &&
            r.args.EffectZone === "Graveyard" &&
            !r.blocked
          ) {
            effects.push({ host, r });
            layerUsed |= r.layerMask ?? 0;
            if (r.args.AffectedZone === "Graveyard") hasGraveyardAff = true;
          }
    }
  }
  for (let ai = 0; ai < attachments.length; ai++) {
    const c = attachments[ai];
    const att = c.attached!;
    if (c.is("Aura")) att.enchanted = true;
    if (c.is("Equipment") || c.ctrl === att.ctrl) {
      att.modified = true;
      if (c.is("Equipment")) att.equipped = true;
    }
  }
  if (b.effects?.length) {
    for (let ei = 0; ei < b.effects.length; ei++) {
      const e = b.effects[ei];
      if (e.r.kind === "static" && !e.r.blocked) {
        effects.push(e);
        if (e.r.op === "Continuous") {
          layerUsed |= e.r.layerMask ?? 0;
          if (e.r.args.AffectedZone === "Graveyard") hasGraveyardAff = true;
        } else if (COMBAT_STATIC_OPS.has(e.r.op)) hasCombatStatic = true;
      }
    }
  }
  if (
    layerUsed ||
    hasGraveyardAff ||
    buffed.length ||
    setters.length ||
    hasLivingMetal
  ) {
    let grantedStatics: Set<string> | undefined;
    for (let layer = 0; layer < 5; layer++) {
      const bit = 1 << layer;
      if (layer === 3 && setters.length)
        for (const c of setters)
          if (c.setBy) {
            const ctx = { host: c, me: c.ctrl };
            c.power = amount(b, ctx, c.setBy.nums.SetPower, c.power);
            c.toughness = amount(b, ctx, c.setBy.nums.SetToughness, c.toughness);
          }
      if (layerUsed & bit || (layer === 1 && hasGraveyardAff)) {
        const passes =
          layer === 3 &&
          effects.some((e) => e.r.args.CharacteristicDefining === "True")
            ? [true, false]
            : [undefined];
        for (const cdaPass of passes)
        for (let ei = 0; ei < effects.length; ei++) {
          const { host, r, me, remembered } = effects[ei];
          if (
            cdaPass !== undefined &&
            (r.args.CharacteristicDefining === "True") !== cdaPass
          )
            continue;
          if (
            r.kind !== "static" ||
            r.op !== "Continuous" ||
            r.args.AffectedZone === "Stack" ||
            r.args.AffectedZone === "Hand"
          )
            continue;
          if (r.args.AffectedZone === "Graveyard") {
            if (layer === 1 && (r.lists.AddType || r.lists.RemoveType)) {
              const ctx = { host, me: me ?? host.ctrl, remembered };
              if (r.hasCondition !== false && !condition(b, ctx, r)) continue;
              for (const pl of b.players)
                for (const c of pl.Graveyard) {
                  if (
                    r.filters.Affected &&
                    !matches(c, r.filters.Affected, ctx, b)
                  )
                    continue;
                  let types = c.types;
                  if (r.lists.RemoveType)
                    types = types.filter(
                      (k) => !r.lists.RemoveType.includes(k),
                    );
                  if (r.lists.AddType)
                    types = types.concat(
                      r.lists.AddType.map((t) =>
                        t === "ChosenType" ? host.chosen : t,
                      ),
                    );
                  c.types = types;
                }
            }
            continue;
          }
          if (!((r.layerMask ?? 0) & bit)) continue;
          const { lists: l, nums: n, filters: f, args: a } = r;
          const ctx = { host, me: me ?? host.ctrl, remembered };
          if (r.hasCondition !== false && !condition(b, ctx, r)) continue;
          if (layer === 2 && f.Affected && (l.AddKeyword || l.RemoveKeyword))
            for (const p of b.players) {
              if (!matches(p, f.Affected, ctx)) continue;
              if (l.AddKeyword?.includes("Hexproof")) p.hexproof = true;
              if (l.RemoveKeyword?.includes("Hexproof")) p.hexproof = false;
              if (l.AddKeyword?.includes("Shroud")) p.shroud = true;
              if (l.RemoveKeyword?.includes("Shroud")) p.shroud = false;
            }
          let targets: Card[];
          if (!f.Affected || r.selfOnly) {
            if (host.zone === "Battlefield" && b.field.includes(host)) {
              ONE_CARD.length = 1;
              ONE_CARD[0] = host;
              targets = ONE_CARD;
            } else targets = EMPTY_CARDS;
          } else if (r.attachedOnly) {
            if (
              host.attached &&
              host.attached.zone === "Battlefield" &&
              b.field.includes(host.attached)
            ) {
              ONE_CARD.length = 1;
              ONE_CARD[0] = host.attached;
              targets = ONE_CARD;
            } else targets = EMPTY_CARDS;
          } else targets = b.field;
          // Count actual effect/recipient pairs, including the repeated
          // layer passes between resolutions on a large copy board.
          b.scanLayer?.(targets.length);
          const yc = r.youCtrlOnly;
          for (let ci = 0; ci < targets.length; ci++) {
            const c = targets[ci];
            if (yc && c.ctrl !== ctx.me) continue;
            if (f.Affected ? !matches(c, f.Affected, ctx, b) : c !== host)
              continue;
            if (layer === 0) c.ctrl = ctx.me;
            if (layer === 1) {
              let types = c.types;
              if (
                a.RemoveCardTypes ||
                a.RemoveCreatureTypes ||
                a.RemoveLandTypes
              )
                types = stripTypes(types, c.def.creatureTypes, {
                  removeCardTypes: a.RemoveCardTypes === "True",
                  removeCreatureTypes: a.RemoveCreatureTypes === "True",
                  removeLandTypes: a.RemoveLandTypes === "True",
                });
              if (l.RemoveType)
                types = types.filter((k) => !l.RemoveType.includes(k));
              if (a.AddAllCreatureTypes === "True")
                c.allCreatureTypes = c.changeling = true;
              if (l.AddType) {
                const added: string[] = [];
                for (const t of l.AddType) {
                  if (t === "ChosenType") added.push(host.chosen);
                  else if (t === "ImprintedCreatureType") {
                    const imp = host.imprinted.at(-1);
                    if (imp)
                      for (const sub of imp.def.types)
                        if (imp.def.creatureTypes?.has(sub)) added.push(sub);
                  } else added.push(t);
                }
                types = types.concat(added);
              }
              c.types = types;
              if (a.SetColor) {
                c.colors = resolveColorMask(a.SetColor, host);
              } else if (
                a.Colors ||
                a.AddColor ||
                a.OverwriteColors === "True"
              ) {
                const mask = resolveColorMask(a.Colors ?? a.AddColor, host);
                c.colors = a.OverwriteColors === "True" ? mask : c.colors | mask;
              }
            }
            if (layer === 2) {
              if (a.RemoveAllAbilities === "True") {
                c.rules = [];
                c.keys = [];
                c.changeling = c.allCreatureTypes;
              }
              if (a.AddHiddenKeyword) {
                if (a.AddHiddenKeyword === "CARDNAME can't block.")
                  c.cantBlock = true;
                else if (
                  a.AddHiddenKeyword === "CARDNAME can't attack or block."
                )
                  c.cantAttack = c.cantBlock = true;
                else if (
                  a.AddHiddenKeyword ===
                  "This card doesn't untap during your next untap step."
                )
                  c.skipUntap = true;
                else if (
                  a.AddHiddenKeyword ===
                  "Other players can't gain control of CARDNAME."
                )
                  c.cantChangeControl = true;
              }
              if (a.Goad) {
                c.goadSource = ctx.me;
                (c.staticGoaders ??= new Set()).add(ctx.me);
              }
              if (r.attackHint) c.attackHint = true;
              if (r.grants) {
                c.rules = c.rules.concat(r.grants);
                for (let gi = 0; gi < r.grants.length; gi++) {
                  const gr = r.grants[gi];
                  if (
                    gr.kind === "static" &&
                    gr.op === "Continuous" &&
                    !gr.blocked
                  ) {
                    grantedStatics ??= new Set();
                    const gk = `${c.id}:${gi}:${gr.op}`;
                    if (!grantedStatics.has(gk)) {
                      grantedStatics.add(gk);
                      effects.push({ host: c, r: gr });
                      layerUsed |= gr.layerMask ?? 0;
                    }
                  }
                }
              }
              if (l.RemoveKeyword || l.AddKeyword) {
                let keys = l.RemoveKeyword
                  ? c.keys.filter((k) => !l.RemoveKeyword.includes(k))
                  : c.keys;
                if (l.AddKeyword) keys = keys.concat(l.AddKeyword);
                c.keys = keys;
                c.changeling =
                  c.allCreatureTypes ||
                  (keys.length > 0 && keys.includes("Changeling"));
              }
            }
            if (layer === 3) {
              if (typeof n.SetPower === "number") c.power = n.SetPower;
              else if (n.SetPower !== undefined)
                c.power = amount(b, { ...ctx, affected: c }, n.SetPower, c.power);
              if (typeof n.SetToughness === "number") c.toughness = n.SetToughness;
              else if (n.SetToughness !== undefined)
                c.toughness = amount(
                  b,
                  { ...ctx, affected: c },
                  n.SetToughness,
                  c.toughness,
                );
            }
            if (layer === 4) {
              if (typeof n.AddPower === "number") c.power += n.AddPower;
              else if (n.AddPower !== undefined) {
                const local =
                  a.AddPower === "AffectedX"
                    ? { ...ctx, affected: c, host: c }
                    : { ...ctx, affected: c };
                c.power += amount(b, local, n.AddPower);
              }
              if (typeof n.AddToughness === "number")
                c.toughness += n.AddToughness;
              else if (n.AddToughness !== undefined) {
                const local =
                  a.AddToughness === "AffectedX"
                    ? { ...ctx, affected: c, host: c }
                    : { ...ctx, affected: c };
                c.toughness += amount(b, local, n.AddToughness);
              }
            }
          }
        }
      }
      if (layer === 0 && buffed.length)
        for (const c of buffed)
          for (const buff of c.buffs)
            if (buff.controller) c.ctrl = buff.controller;
      if (layer === 1 && (buffed.length || hasLivingMetal))
        for (const c of hasLivingMetal ? b.field : buffed) {
          if (
            hasLivingMetal &&
            c.has("Living metal") &&
            c.ctrl === b.active &&
            !c.types.includes("Creature")
          )
            c.types = c.types.concat("Creature");
          for (const buff of c.buffs) {
            if (
              buff.removeCardTypes ||
              buff.removeCreatureTypes ||
              buff.removeLandTypes
            )
              c.types = stripTypes(c.types, c.def.creatureTypes, buff);
            if (buff.types) c.types = c.types.concat(buff.types);
            if (buff.colorMask !== undefined || buff.overwriteColors) {
              const mask = buff.colorMask ?? 0;
              c.colors = buff.overwriteColors ? mask : c.colors | mask;
            }
          }
        }
      if (layer === 3) {
        if (buffed.length)
          for (const c of buffed)
            for (const buff of c.buffs) {
              c.power = buff.setPower ?? c.power;
              c.toughness = buff.setToughness ?? c.toughness;
            }
        for (let fi = 0; fi < b.field.length; fi++) {
          const c = b.field[fi];
          c.basePower = c.power;
          c.baseToughness = c.toughness;
        }
      }
      if (layer === 2 && buffed.length)
        for (const c of buffed) {
          // Grants were collected before the layer pass. Pods only need
          // to rebuild them after a reset. Preserve the legacy second
          // application for duel predictions (see script-usage.md).
          let rebuildGrants = b.players.length === 2;
          for (const v of c.buffs) {
            if (v.removeAllAbilities) {
              rebuildGrants = true;
              c.rules = v.grants ? v.grants.slice() : [];
              c.keys = [];
              c.changeling = c.allCreatureTypes;
            } else if (rebuildGrants && v.grants) {
              c.rules = c.rules.concat(v.grants);
            }
            if (v.keys.length) {
              c.keys = c.keys.concat(v.keys);
              if (v.keys.includes("Changeling")) c.changeling = true;
            }
          }
        }
    }
  }
  for (let fi = 0; fi < b.field.length; fi++) {
    const c = b.field[fi];
    if (c.keys.length) {
      if (!c.cantAttack && c.keys.includes("HIDDEN CARDNAME can't attack."))
        c.cantAttack = true;
      if (!c.cantBlock && c.keys.includes("HIDDEN CARDNAME can't block."))
        c.cantBlock = true;
    }
    const delta = (c.counters.P1P1 ?? 0) - (c.counters.M1M1 ?? 0);
    if (c.hasExtraPtCounter) {
      c.power +=
        delta +
        (c.counters.P1P0 ?? 0) +
        (c.counters.P1P2 ?? 0) +
        2 * (c.counters.P2P2 ?? 0) -
        (c.counters.M1M0 ?? 0) -
        2 * (c.counters.M2M2 ?? 0);
      c.toughness +=
        delta +
        (c.counters.P0P1 ?? 0) +
        2 * (c.counters.P1P2 ?? 0) +
        2 * (c.counters.P2P2 ?? 0) -
        (c.counters.M0M1 ?? 0) -
        2 * (c.counters.M2M2 ?? 0);
    } else if (delta) {
      c.power += delta;
      c.toughness += delta;
    }
    for (const v of c.buffs) {
      c.power += v.power;
      c.toughness += v.toughness;
    }
    if (c.setBy) {
      const ctx = { host: c, me: c.ctrl };
      c.power += amount(b, ctx, c.setBy.nums.AddPower);
      c.toughness += amount(b, ctx, c.setBy.nums.AddToughness);
    }
    // Include combat statics granted onto c.rules in layer 2.
    if (c.rules !== c.def.rules)
      for (const r of c.rules)
        if (
          r.kind === "static" &&
          !c.def.rules.includes(r) &&
          !r.blocked &&
          COMBAT_STATIC_OPS.has(r.op)
        ) {
          effects.push({ host: c, r });
          hasCombatStatic = true;
        }
  }
  if (hasCombatStatic)
    for (const { host, r, me, remembered } of effects) {
      if (r.kind !== "static" || r.op === "Continuous") continue;
      const ctx = { host, me: me ?? host.ctrl, remembered };
      if (r.hasCondition !== false && !condition(b, ctx, r)) continue;
      const vf = r.filters.ValidAttacker ?? r.filters.ValidCard;
      let targets: Card[];
      if (r.selfOnly) {
        if (host.zone === "Battlefield" && b.field.includes(host)) {
          ONE_CARD.length = 1;
          ONE_CARD[0] = host;
          targets = ONE_CARD;
        } else targets = EMPTY_CARDS;
      } else if (r.attachedOnly) {
        if (
          host.attached &&
          host.attached.zone === "Battlefield" &&
          b.field.includes(host.attached)
        ) {
          ONE_CARD.length = 1;
          ONE_CARD[0] = host.attached;
          targets = ONE_CARD;
        } else targets = EMPTY_CARDS;
      } else targets = b.field;
      const yc = r.youCtrlOnly;
      for (let ci = 0; ci < targets.length; ci++) {
        const c = targets[ci];
        if (yc && c.ctrl !== ctx.me) continue;
        if (!matches(c, vf, ctx, b)) continue;
        if (r.op === "CantBlockBy")
          c.blockedBy.push({ filter: r.filters.ValidBlocker, ctx });
        if (r.op === "CantBlock" || r.op === "CantAttack,CantBlock")
          c.cantBlock = true;
        if (r.op === "CantAttack" || r.op === "CantAttack,CantBlock")
          c.cantAttack = true;
        if (r.op === "CombatDamageToughness") c.damageToughness = true;
        if (r.op === "CanAttackDefender") c.ignoreDefender = true;
      }
    }
  for (const p of b.players) {
    const rb = p.ringBearer;
    if (rb && b.field.includes(rb) && rb.ctrl === p) {
      if (!rb.is("Legendary")) rb.types = rb.types.concat("Legendary");
      rb.blockedBy.push({
        filter: [[{ key: "power", not: false, op: "GT", value: rb.power }]],
        ctx: { host: rb, me: p },
      });
    }
  }
}
