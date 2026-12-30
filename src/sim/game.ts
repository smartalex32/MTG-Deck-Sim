// Simplified stack, state actions and effects following Forge 2.0.14
// forge-game (Card-Forge contributors, GPL-3.0). No script text at runtime.
import {
  compile,
  parseColorMask,
  typeMask,
  type Rule,
  type Price,
  type Script,
} from "./compile.ts";
import type { Deck } from "./deck.ts";
import {
  Card,
  EXTRA_PT_COUNTERS,
  KEYWORD_COUNTERS,
  Seat,
  amount,
  cantBeActivated,
  compare,
  condition,
  layers,
  matchPhase,
  matches,
  matchesAbility,
  matchesPlayer,
  stripTypes,
  type Event,
  type Context,
  type Zone,
  type Continuous,
  type Expiry,
} from "./model.ts";
import { MANA_KINDS } from "../game/mana.ts";
import { quote, sacrificeCost } from "./mana.ts";

const radiationEffect = compile(
  "Name:Radiation\nTypes:Effect\nManaCost:no cost",
);
const manifestedBody = compile(
  "Name:Face down\nTypes:Creature\nPT:2/2\nManaCost:no cost",
);
export interface Item extends Context {
  rule?: Rule;
  spell?: boolean;
  trigger?: Rule;
  notBefore?: number;
  chapter?: boolean;
  radiation?: boolean;
  miracle?: Price;
  cascade?: boolean;
  persist?: Card;
  undying?: Card;
  upkeepSacrifices?: Card[];
  evoke?: boolean;
  offspring?: boolean;
  earthbendReturn?: Card;
  storm?: { original: Item; count: number };
  madness?: import("./compile.ts").Price;
  echo?: import("./compile.ts").Price;
  cumulativeUpkeep?: import("./compile.ts").Price;
  partner?: string;
  hideaway?: number;
  ward?: { target: Item; cost: Rule };
}
export class Limit extends Error {}
export class Game {
  cardUse: "forge" | "all" = "forge";
  players: Seat[];
  field: Card[] = [];
  private turnPlayer!: Seat;
  get active() {
    return this.turnPlayer;
  }
  set active(player: Seat) {
    if (this.turnPlayer) this.turnPlayer.active = false;
    this.turnPlayer = player;
    player.active = true;
  }
  stack: Item[] = [];
  pending: Item[] = [];
  delayed: Item[] = [];
  phasedOut: Card[] = [];
  effects: Continuous[] = [];
  damageBatch?: Map<Card | Seat, Map<Card, number>>;
  exploreDiscard?: (p: Seat, top: Card) => boolean;
  declineOptionalDraw?: (ctx: Context, r: Rule) => boolean;
  attackDestination?: (p: Seat) => Seat | undefined;
  modeScore?: (r: Rule, ctx: Context) => number;
  expiry(ctx: Context, duration?: string): Expiry {
    return {
      duration,
      me: ctx.me,
      host: ctx.host,
      turn: ctx.me.stats.t,
      phase: this.phase,
    };
  }
  expire(step: string) {
    const keep = (x?: Expiry) => {
      if (!x) return step !== "cleanup";
      // CR 800.4. A departed player's next turn still defines the end
      // of a duration, without awarding that player another personal turn.
      if (step === "skipped")
        return (
          x.me !== this.active ||
          (x.duration !== "UntilYourNextTurn" &&
            x.duration !== "UntilTheEndOfYourNextTurn" &&
            x.duration !== "UntilTheEndOfYourNextUntap" &&
            x.duration !== "UntilYourNextUpkeep" &&
            x.duration !== "UntilYourNextEndStep")
        );
      switch (x.duration) {
        case "AsLongAsControl":
          return this.field.includes(x.host) && x.host.ctrl === x.me;
        case "Permanent":
          return true;
        case "UntilHostLeavesPlay":
        case "AsLongAsInPlay":
          return this.field.includes(x.host);
        case "UntilUntaps":
          return this.field.includes(x.host) && x.host.tapped;
        case "UntilHostLeavesOrUntaps":
          return this.field.includes(x.host) && x.host.tapped;
        case "AsLongAsControlAndTapped":
          return (
            this.field.includes(x.host) && x.host.ctrl === x.me && x.host.tapped
          );
        case "UntilHostLeavesPlayOrEOT":
          return step !== "cleanup" && this.field.includes(x.host);
        case "UntilEndOfCombat":
          return step !== "combat";
        case "UntilYourNextTurn":
        case "UntilTheEndOfYourNextUntap":
        case "UntilYourNextUpkeep":
          return x.me.stats.t <= x.turn;
        case "UntilYourNextEndStep":
          return (
            step !== "cleanup" ||
            this.active !== x.me ||
            (x.phase === "End of Turn" && x.me.stats.t <= x.turn)
          );
        case "UntilTheEndOfYourNextTurn":
          return (
            step !== "cleanup" || this.active !== x.me || x.me.stats.t <= x.turn
          );
        default:
          return step !== "cleanup";
      }
    };
    if (this.effects.length)
      this.effects = this.effects.filter((x) => keep(x.expires));
    if (step === "start") {
      for (const e of this.effects) e.used?.clear();
      for (const pl of this.players) {
        pl.lifeLostThisTurn = 0;
        pl.lifeGainedCount = 0;
        pl.lifeLostCount = 0;
        pl.tokensCreatedThisTurn = 0;
        pl.damagedThisTurn = false;
        pl.combatsThisTurn = 0;
        pl.discardedThisTurn = 0;
        pl.landsPlayedThisTurn = 0;
        pl.damageTakenThisTurn = 0;
        pl.damageToOppsThisTurn = 0;
        pl.maxSingleDamageThisTurn = 0;
        pl.committedCrimeThisTurn = false;
        pl.attackedThisCombat = false;
        pl.oppsAttackedThisCombat.clear();
        pl.oppsAttackedThisTurn.clear();
        pl.sacrificedThisTurn = [];
        for (const gy of pl.Graveyard) {
          gy.discardedThisTurn = false;
          gy.tempFlashback = false;
        }
      }
      for (const c of this.active.Exile.slice())
        if (c.rebound) {
          c.rebound = false;
          this.play(c, undefined, true, this.active);
        }
      // ReplaceUntap (Layer$ CantHappen) and Stun counters prevent untapping during untap step.
      let untapRepl:
        | { host: Card; r: Rule; me: Seat; remembered?: Card[] }[]
        | undefined;
      for (let i = 0; i < this.field.length; i++) {
        const host = this.field[i];
        if (!host.def.hasUntapReplace && host.rules === host.def.rules)
          continue;
        for (const r of host.rules)
          if (
            r.kind === "replace" &&
            r.op === "Untap" &&
            !r.blocked &&
            r.level <= host.level
          ) {
            untapRepl ??= [];
            untapRepl.push({ host, r, me: host.ctrl });
          }
      }
      for (let i = 0; i < this.effects.length; i++) {
        const e = this.effects[i];
        if (
          e.r.kind === "replace" &&
          e.r.op === "Untap" &&
          !e.r.blocked &&
          e.r.level <= e.host.level
        ) {
          untapRepl ??= [];
          untapRepl.push({
            host: e.host,
            r: e.r,
            me: e.me ?? e.host.ctrl,
            remembered: e.remembered,
          });
        }
      }
      const cantUntap = (c: Card): boolean => {
        if (!untapRepl) return false;
        for (let i = 0; i < untapRepl.length; i++) {
          const { host, r, me, remembered } = untapRepl[i];
          const ctx = { host, me, remembered };
          if (r.hasCondition !== false && !condition(this, ctx, r)) continue;
          if (
            r.args.ValidStepTurnToController === "Player.Activator" &&
            this.active !== me
          )
            continue;
          if (!r.filters.ValidCard || matches(c, r.filters.ValidCard, ctx))
            return true;
        }
        return false;
      };
      for (const c of this.phasedOut.slice())
        if (c.ctrl === this.active) {
          this.phasedOut.splice(this.phasedOut.indexOf(c), 1);
          this.field.push(c);
          if (c.def.loyalty)
            c.counters.LOYALTY = this.replaceCounter(
              c,
              "LOYALTY",
              c.def.loyalty,
              c.ctrl,
              true,
            );
        }
      for (const c of this.field) {
        c.chosenTurn.clear();
        c.resolvedCount.clear();
        c.enteredFrom = undefined;
        if (c.ctrl === this.active && c.tapped) {
          if (cantUntap(c)) c.skipUntap = true;
          else if (!c.skipUntap && (c.counters.STUN ?? 0) > 0) {
            c.counters.STUN--;
            c.skipUntap = true;
          }
        }
      }
    }
    for (const c of this.field) {
      if (step === "start") c.usedCount.clear();
      if (c.buffs.length) c.buffs = c.buffs.filter((v) => keep(v.expires));
      if (
        (step === "start" || step === "skipped") &&
        c.goaders?.delete(this.active)
      )
        c.goadedBy = c.goaders.values().next().value;
      if (c.revert && !keep(c.revert.expires)) {
        c.def = c.revert.def;
        c.front = c.revert.front;
        c.revert = undefined;
      }
      if (step === "cleanup") {
        c.regenerate = 0;
        c.shield = 0;
        c.saddled = false;
        c.crewedByThisTurn.clear();
        c.saddledByThisTurn.clear();
        c.enteredThisTurn = false;
        c.damagedBy.clear();
      }
    }
    if (step === "cleanup")
      for (const p of this.players) {
        p.shield = 0;
        for (const c of [...p.Graveyard, ...p.Exile, ...p.Hand])
          c.enteredThisTurn = false;
      }
    for (const p of this.players)
      if (p.protEverything && !keep(p.protExpires)) {
        p.protEverything = false;
        p.protExpires = undefined;
      }
    for (const p of this.players) {
      for (const c of p.Graveyard)
        if (c.permission && !keep(c.permission)) {
          c.playUntil = -1;
          c.permission = undefined;
          c.ignoreColors = false;
          c.ignoreColorOnly = false;
          c.playFree = false;
          c.playWithFlash = false;
          c.playAltCost = undefined;
        }
      for (const c of p.Exile)
        if (c.permission && !keep(c.permission)) {
          c.playUntil = -1;
          c.permission = undefined;
          c.ignoreColors = false;
          c.ignoreColorOnly = false;
          c.playFree = false;
          c.playWithFlash = false;
          c.playAltCost = undefined;
        }
    }
    if (step === "combat")
      for (const pl of this.players) {
        pl.attackedThisCombat = false;
        pl.oppsAttackedThisCombat.clear();
      }
    if (step === "cleanup" || step === "combat") layers(this);
  }
  lore(c: Card, n = 1, sourcePlayer?: Seat) {
    const amt = this.replaceCounter(c, "LORE", n, sourcePlayer ?? c.ctrl, true);
    if (amt <= 0) return;
    const before = c.counters.LORE ?? 0;
    c.counters.LORE = before + amt;
    const chapters = c.def.chapters;
    if (!chapters) return;
    for (const r of chapters.slice(before, before + amt))
      if (r) this.pending.push({ host: c, me: c.ctrl, rule: r, chapter: true });
  }
  recordRemoval(player: Seat, c: Card) {
    if (player === c.ctrl) return;
    player.observations.removed++;
    c.ctrl.observations.lostToRemoval++;
  }
  destroy(c: Card, ignoreRegen = false) {
    if (c.has("Indestructible")) return false;
    const umbra = this.field.find(
      (a) => a.attached === c && a.is("Aura") && a.has("Umbra armor"),
    );
    if (umbra) {
      c.damage = 0;
      c.deadly = false;
      this.die([umbra]);
      return false;
    }
    if ((c.counters.SHIELD ?? 0) > 0) {
      c.counters.SHIELD--;
      return false;
    }
    if (ignoreRegen || !c.regenerate) return true;
    c.regenerate--;
    c.deadly = false;
    c.damage = 0;
    c.attacking = undefined;
    c.blocking = undefined;
    if (!c.tapped) {
      c.tapped = true;
      this.emit("Taps", { card: c, player: c.ctrl });
    }
    return false;
  }
  initiative?: Seat;
  monarch?: Seat;
  extra = 0;
  activated = new Map<Rule, Map<number, number>>();
  serial = 0;
  check?: () => void;
  // A new rules object still represents the same physical card. The only
  // objects outside this initial manifest must be tokens or spell copies.
  enableChecks() {
    // Physical ids are dense within a game. Stamp entries by check number
    // instead of allocating a new set for all 400 cards at every boundary.
    const original: ({ owner: Seat; def: Script } | undefined)[] = [];
    const seen: number[] = [];
    let generation = 0;
    for (const p of this.players)
      for (const c of [...p.Library, ...p.Command])
        original[c.physical] = { owner: p, def: c.def };
    this.check = () => {
      generation++;
      const check = (c: Card, zone: Zone, owner?: Seat) => {
        if (c.zone !== zone || (owner && owner !== c.owner))
          throw Error("wrong zone " + c.id + " " + zone);
        if (seen[c.physical] === generation)
          throw Error("duplicate physical card " + c.physical);
        seen[c.physical] = generation;
        const initial = original[c.physical];
        if (c.token) {
          if (initial) throw Error("physical card became token");
        } else if (
          !initial ||
          initial.owner !== c.owner ||
          initial.def !== (c.front ?? c.def)
        )
          throw Error(
            "unexpected physical card " +
              c.physical +
              " (" +
              initial?.def.name +
              " became " +
              c.def.name +
              ", front " +
              c.front?.name +
              " in " +
              zone +
              ")",
          );
      };
      for (const p of this.players) {
        for (const n of Object.values(p.pool))
          if (!Number.isSafeInteger(n) || n < 0) throw Error("invalid mana");
        for (const zone of [
          "Hand",
          "Command",
          "Library",
          "Graveyard",
          "Exile",
        ] as const)
          for (const c of p[zone]) check(c, zone, p);
      }
      for (const c of this.field) check(c, "Battlefield");
      for (const c of this.phasedOut) check(c, "Battlefield");
      for (const item of this.stack) if (item.spell) check(item.host, "Stack");
      for (let id = 1; id < original.length; id++) {
        const card = original[id];
        if (
          card &&
          (seen[id] === generation) ===
            (this.players.length > 2 && card.owner.lost)
        )
          throw Error(
            (seen[id] === generation ? "retained" : "lost") +
              " physical card " +
              id,
          );
      }
      if (
        this.players.length > 2 &&
        (this.field.some((c) => c.owner.lost || c.ctrl.lost) ||
          [...this.stack, ...this.pending, ...this.delayed].some(
            (i) => i.me.lost,
          ))
      )
        throw Error(
          "object retained by eliminated player " +
            this.field
              .filter((c) => c.owner.lost || c.ctrl.lost)
              .map((c) => c.def.name) +
            " abilities " +
            [...this.stack, ...this.pending, ...this.delayed]
              .filter((i) => i.me.lost)
              .map((i) => i.host.def.name),
        );
    };
    this.check();
  }
  batch = 0;
  actions = 0;
  turn = 0;
  phase = "Main1";
  seed: number;
  tokens: Map<string, Script>;
  misses = new Map<Script, number>();
  trace?: (s: string) => void;
  // Offer only legal public targets. The policy may decline a bad choice.
  choose = (
    options: (Card | Seat)[],
    _r: Rule,
    _ctx: Context,
  ): Card | Seat | undefined => options[0];
  respond?: (item: Item, priority?: Seat) => boolean;
  vote?: (
    voter: Seat,
    options: (Card | Seat | Rule)[],
    rule: Rule,
    first?: Card | Seat | Rule,
  ) => Card | Seat | Rule;
  constructor(decks: Deck[], tokens: Map<string, Script>, seed: number) {
    this.seed = seed;
    this.tokens = tokens;
    this.players = decks.map((d, i) => new Seat(i, d));
    for (const p of this.players) {
      p.Library = p.deck.main.map((d) => this.card(d, p, "Library"));
      p.Command = p.deck.commanders.map((d) => {
        const c = this.card(d, p, "Command");
        c.commander = true;
        this.seen(c);
        return c;
      });
      this.shuffle(p.Library);
    }
    // The benchmark advances by an odd seed stride. Rotate independently
    // of deck size and how many random numbers were used for shuffling.
    this.active = this.players[(seed >>> 0) % this.players.length];
  }
  // Bound cumulative work as well as live objects. A finite wave of
  // independent triggers can exceed the old field cap long before combat.
  private work = 0;
  private layerWork = 0;
  scanLayer(n: number) {
    // A separate allowance keeps the action and object guards independent.
    this.layerWork += n;
    if (this.layerWork > 4_000_000 * this.players.length)
      throw new Limit("work");
  }
  budget(n = 1) {
    this.work +=
      n * (this.field.length + this.pending.length + this.stack.length);
    if (this.work > 4_000_000 * this.players.length) throw new Limit("work");
    if (
      this.field.length > 2048 ||
      this.stack.length + this.pending.length > 4096
    )
      throw new Limit("objects");
    if ((this.actions += n) > 6000 * this.players.length)
      throw new Limit("actions");
  }
  random(n: number) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((n * this.seed) / 2 ** 32);
  }
  shuffle(cards: Card[]) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = this.random(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
  }
  card(d: Script, p: Seat, z: Zone) {
    return new Card(++this.serial, d, p, z);
  }
  seen(c: Card) {
    if (c.def.missing.length)
      this.misses.set(c.def, (this.misses.get(c.def) ?? 0) + 1);
  }
  get maxTurns() {
    // Give a pod enough draw steps to exhaust an unaccelerated Commander
    // library even through a ground stall. Work and object guards still apply.
    return this.players.length * (this.players.length > 2 ? 100 : 60);
  }
  order(from = this.active) {
    return this.players
      .slice(from.id)
      .concat(this.players.slice(0, from.id))
      .filter((p) => !p.lost);
  }
  opponents(p: Seat) {
    return this.players.filter((o) => o !== p && !o.lost);
  }
  draw(p: Seat, n = 1, replaced = new Set<Rule>()) {
    if (n <= 0 || p.lost) return;
    const findDrawRep = () => {
      const check = (
        host: Card,
        r: Rule,
        me: Seat,
        remembered?: Card[],
        rememberedPlayer?: Seat,
        entry?: Continuous,
      ):
        | {
            host: Card;
            r: Rule;
            me: Seat;
            remembered?: Card[];
            rememberedPlayer?: Seat;
            entry?: Continuous;
          }
        | undefined => {
        if (
          r.kind !== "replace" ||
          r.op !== "Draw" ||
          r.blocked ||
          replaced.has(r) ||
          r.level > host.level
        )
          return;
        if (
          r.args.NotFirstCardInDrawStep === "True" &&
          this.phase === "Draw" &&
          p === this.active &&
          p.drawsThisTurn === 0
        )
          return;
        const ctx: Context = {
          host,
          me,
          remembered,
          rememberedPlayer,
          board: this,
        };
        if (!condition(this, ctx, r)) return;
        if (
          r.args.ValidPlayer &&
          !matchesPlayer(p, r.args.ValidPlayer, ctx, this)
        )
          return;
        return { host, r, me, remembered, rememberedPlayer, entry };
      };
      for (const host of this.field.slice())
        for (const r of host.rules)
          if (!r.args.ActiveZones || r.args.ActiveZones === "Battlefield") {
            const hit = check(host, r, host.ctrl);
            if (hit) return hit;
          }
      for (const e of this.effects.slice()) {
        const hit = check(
          e.host,
          e.r,
          e.me ?? e.host.ctrl,
          e.remembered,
          e.rememberedPlayer,
          e,
        );
        if (hit) return hit;
      }
      return undefined;
    };
    for (let i = 0; i < n && !p.lost; i++) {
      const rep = findDrawRep();
      if (rep) {
        const nextReplaced = new Set(replaced);
        nextReplaced.add(rep.r);
        if (rep.r.args.Prevent === "True" || rep.r.args.Layer === "CantHappen")
          continue;
        if (rep.r.run) {
          this.effect(
            {
              host: rep.host,
              me: rep.me,
              remembered: rep.remembered,
              rememberedPlayer: rep.rememberedPlayer,
              effectEntry: rep.entry,
              event: { player: p },
              replacedDraw: nextReplaced,
            },
            rep.r.run,
          );
          continue;
        }
      }
      // Dredge is optional. Recover a land for a missed drop or a
      // playable creature when the seat has no other threat in hand.
      const dredge = p.Graveyard.find(
        (c) =>
          c.def.dredge &&
          p.Library.length > c.def.dredge &&
          (c.is("Land")
            ? !p.Hand.some((x) => x.is("Land"))
            : c.creature &&
              !p.Hand.some((x) => x.creature) &&
              c.def.mv <=
                this.field.filter((x) => x.ctrl === p && x.is("Land")).length),
      );
      if (dredge) {
        for (const x of p.Library.slice(-dredge.def.dredge!).reverse())
          this.move(x, "Graveyard");
        this.move(dredge, "Hand");
        continue;
      }
      const c = p.Library.pop();
      if (!c) {
        // An empty draw loses at the next state check, after resolution.
        p.failedDraw = true;
        break;
      }
      c.zone = "Hand";
      p.Hand.push(c);
      if (p === this.active && p.Hand.length > 1)
        p.observations.refilled = true;
      this.seen(c);
      this.emit("Drawn", { player: p, card: c, amount: ++p.drawsThisTurn });
      if (p.drawsThisTurn === 1) this.offerMiracle(p, c);
    }
  }
  // CardFactoryUtil creates an immediate play trigger for a revealed
  // first draw. Capture the hand-zone grant before any responses.
  private offerMiracle(p: Seat, card: Card) {
    if (card.is("Land")) return;
    const offer = (cost: Price | number) => {
      const printed = card.def.cost;
      const miracle =
        typeof cost === "number"
          ? {
              ...printed,
              mana: {
                ...printed.mana,
                generic: Math.max(0, printed.mana.generic - cost),
              },
            }
          : cost;
      if (!quote(this, p, card, undefined, undefined, false, miracle)) return;
      this.pending.push({ host: card, me: p, miracle });
    };
    if (card.def.miracle) offer(card.def.miracle);
    for (const host of this.field)
      for (const r of host.rules) {
        if (r.miracle === undefined || r.level > host.level) continue;
        const ctx = { host, me: host.ctrl };
        if (
          condition(this, ctx, r) &&
          matches(card, r.filters.Affected, ctx, this)
        )
          offer(r.miracle);
      }
  }
  cantChangeLife(p: Seat): boolean {
    const check = (host: Card, r: Rule, me: Seat, remembered?: Card[]) => {
      if (r.kind !== "static" || r.op !== "CantChangeLife" || r.blocked)
        return false;
      if (r.level > host.level) return false;
      const ctx = { host, me, remembered };
      return (
        condition(this, ctx, r) &&
        matchesPlayer(p, r.args.ValidPlayer, ctx, this)
      );
    };
    for (const host of this.field)
      for (const r of host.rules) if (check(host, r, host.ctrl)) return true;
    for (const e of this.effects)
      if (check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered)) return true;
    return false;
  }
  gain(p: Seat, n: number) {
    if (p.lost || n <= 0 || this.cantChangeLife(p)) return;
    const applied = new Set<Rule>();
    const applyGainRep = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ) => {
      if (
        n <= 0 ||
        r.kind !== "replace" ||
        r.op !== "GainLife" ||
        r.blocked ||
        applied.has(r) ||
        r.level > host.level
      )
        return;
      const ctx: Context = { host, me, remembered, board: this };
      if (!condition(this, ctx, r)) return;
      if (
        r.args.ValidPlayer &&
        !matchesPlayer(p, r.args.ValidPlayer, ctx, this)
      )
        return;
      applied.add(r);
      if (r.args.Prevent === "True") {
        n = 0;
        return;
      }
      if (r.run?.op === "ReplaceEffect" && r.run.args.VarName === "LifeGained")
        n = Math.max(
          0,
          amount(this, { ...ctx, replaceAmount: n }, r.run.nums.VarValue, n),
        );
      else if (r.run) {
        const amt = n;
        n = 0;
        this.effect(
          { ...ctx, event: { player: p }, replaceAmount: amt },
          r.run,
        );
      }
    };
    for (const host of this.field.slice())
      for (const r of host.rules)
        if (!r.args.ActiveZones || r.args.ActiveZones === "Battlefield")
          applyGainRep(host, r, host.ctrl);
    for (const e of this.effects.slice())
      applyGainRep(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
    if (n > 0) {
      p.life += n;
      p.gained += n;
      p.lifeGainedCount++;
      this.emit("LifeGained", {
        player: p,
        amount: n,
        firstTime: p.lifeGainedCount === 1,
      });
    }
  }
  loseLife(p: Seat, n: number, sourceCtrl?: Seat) {
    if (n <= 0 || this.cantChangeLife(p)) return;
    p.life -= n;
    p.lifeLostThisTurn += n;
    p.lifeLostCount++;
    if (sourceCtrl && sourceCtrl !== p) sourceCtrl.observations.damage += n;
    this.emit("LifeLost", {
      player: p,
      amount: n,
      firstTime: p.lifeLostCount === 1,
    });
  }
  hit(source: Card, target: Seat | Card, n: number, combat = false) {
    if (this.players.length > 2 && target instanceof Seat && target.lost)
      return;
    if (!Number.isFinite(n)) throw new Limit("invalid amount");
    if (
      n <= 0 ||
      (target instanceof Card && target.protectsFrom(source)) ||
      (target instanceof Seat && target.protEverything)
    )
      return;
    if (target instanceof Card && (target.counters.SHIELD ?? 0) > 0) {
      target.counters.SHIELD--;
      return;
    }
    // Apply ReplaceDamage replacements (at most once each).
    const applied = new Set<Rule>();
    const applyDmgRep = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ) => {
      if (
        n <= 0 ||
        r.kind !== "replace" ||
        r.op !== "DamageDone" ||
        r.blocked ||
        applied.has(r) ||
        r.level > host.level
      )
        return;
      if (r.args.IsCombat && (r.args.IsCombat === "True") !== combat) return;
      if (r.comparisons.DamageAmount && !compare(n, r.comparisons.DamageAmount))
        return;
      const ctx: Context = { host, me, remembered };
      if (!condition(this, ctx, r)) return;
      if (r.filters.ValidSource && !matches(source, r.filters.ValidSource, ctx))
        return;
      if (r.filters.ValidTarget && !matches(target, r.filters.ValidTarget, ctx))
        return;
      applied.add(r);
      if (r.args.Prevent === "True" && !r.run) {
        n = 0;
        return;
      }
      if (
        r.run?.op === "ReplaceEffect" &&
        r.run.args.VarName === "DamageAmount"
      ) {
        n = Math.max(
          0,
          amount(this, { ...ctx, replaceAmount: n }, r.run.nums.VarValue, n),
        );
        return;
      }
      if (r.args.Prevent === "True" && r.run) {
        const amt = n;
        n = 0;
        this.effect(
          {
            ...ctx,
            event: { card: source, victim: target, amount: amt, combat },
          },
          r.run,
        );
      }
    };
    for (const host of this.field.slice())
      for (const r of host.rules)
        if (!r.args.ActiveZones || r.args.ActiveZones === "Battlefield")
          applyDmgRep(host, r, host.ctrl);
    for (const e of this.effects.slice())
      applyDmgRep(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
    if (n <= 0) return;
    const prevented = Math.min(n, target.shield);
    n -= prevented;
    target.shield -= prevented;
    if (!n) return;
    if (this.damageBatch) {
      const group = this.damageBatch.get(target) ?? new Map<Card, number>();
      group.set(source, (group.get(source) ?? 0) + n);
      this.damageBatch.set(target, group);
    } else
      this.emit("DamageDoneOnce", {
        card: source,
        player: source.ctrl,
        victim: target,
        amount: n,
        combat,
      });
    if (target instanceof Seat) {
      target.damagedThisTurn = true;
      target.damageTakenThisTurn += n;
      if (target !== source.ctrl) source.ctrl.damageToOppsThisTurn += n;
      if (n > source.ctrl.maxSingleDamageThisTurn)
        source.ctrl.maxSingleDamageThisTurn = n;
      if (source.has("Infect"))
        this.addPlayerCounter(target, "POISON", n, source.ctrl, false);
      else this.loseLife(target, n, source.ctrl);
      if (combat && source.def.toxic)
        this.addPlayerCounter(
          target,
          "POISON",
          source.def.toxic,
          source.ctrl,
          false,
        );
      if (combat && source.commander)
        target.damage.set(
          source.physical,
          (target.damage.get(source.physical) ?? 0) + n,
        );
      if (combat && target !== source.ctrl) {
        source.ctrl.stats.dmg.push(
          this.players.length > 2
            ? [source.ctrl.stats.t, n, target.id]
            : [source.ctrl.stats.t, n],
        );
        if (this.initiative === target) this.take(source.ctrl);
        if (this.monarch === target) this.monarch = source.ctrl;
      }
    } else {
      target.damagedBy.add(source);
      if (n > source.ctrl.maxSingleDamageThisTurn)
        source.ctrl.maxSingleDamageThisTurn = n;
      if (target.is("Planeswalker")) target.counters.LOYALTY -= n;
      else if (
        (source.has("Wither") || source.has("Infect")) &&
        target.creature
      )
        this.addCounter(target, "M1M1", n, source.ctrl);
      else target.damage += n;
      if (source.has("Deathtouch")) target.deadly = true;
    }
    if (source.has("Lifelink")) this.gain(source.ctrl, n);
    this.emit("DamageDone", {
      card: source,
      player: source.ctrl,
      victim: target,
      amount: n,
      combat,
    });
    this.emit("DamageDealtOnce", {
      card: source,
      player: source.ctrl,
      victim: target,
      amount: n,
      combat,
    });
  }
  discard(c: Card) {
    if (c.def.madness && !c.token) {
      const exiled = this.move(c, "Exile");
      if (exiled) {
        const ev = {
          card: c,
          player: c.owner,
          after: exiled,
          batch: this.batch,
        };
        this.emit("Discarded", ev);
        this.emit("DiscardedAll", ev);
        this.pending.push({
          host: exiled,
          me: c.owner,
          madness: c.def.madness,
        });
      }
      return exiled;
    }
    const next = this.move(c, "Graveyard");
    if (next) {
      next.discardedThisTurn = true;
      c.owner.discardedThisTurn++;
      const ev = { card: c, player: c.owner, after: next, batch: this.batch };
      this.emit("Discarded", ev);
      this.emit("DiscardedAll", ev);
    }
    return next;
  }
  replaceCounter(
    target: Card | Seat,
    counter: string,
    n: number,
    sourcePlayer: Seat,
    isEffect = true,
  ): number {
    if (n <= 0) return 0;
    const applied = new Set<Rule>();
    const applyRep = (host: Card, r: Rule, me: Seat, remembered?: Card[]) => {
      if (
        n <= 0 ||
        r.kind !== "replace" ||
        r.op !== "AddCounter" ||
        r.blocked ||
        applied.has(r) ||
        r.level > host.level
      )
        return;
      if (r.args.EffectOnly === "True" && !isEffect) return;
      if (r.args.ValidCounterType && r.args.ValidCounterType !== counter)
        return;
      const ctx: Context = { host, me, remembered, board: this };
      if (!condition(this, ctx, r)) return;
      if (
        r.args.ValidSource &&
        !matchesPlayer(sourcePlayer, r.args.ValidSource, ctx, this)
      )
        return;
      if (r.filters.ValidCard) {
        if (
          !(target instanceof Card) ||
          !matches(target, r.filters.ValidCard, ctx, this)
        )
          return;
      }
      if (r.args.ValidPlayer) {
        if (
          !(target instanceof Seat) ||
          !matchesPlayer(target, r.args.ValidPlayer, ctx, this)
        )
          return;
      }
      if (r.args.ValidObject) {
        const parts = r.args.ValidObject.split(",").map((s) => s.trim());
        const ok =
          target instanceof Seat
            ? parts.some(
                (p) => p === "Player" || matchesPlayer(target, p, ctx, this),
              )
            : !!r.filters.ValidObject &&
              matches(target, r.filters.ValidObject, ctx, this);
        if (!ok) return;
      }
      applied.add(r);
      if (r.args.Prevent === "True") {
        n = 0;
        return;
      }
      if (r.run?.op === "ReplaceCounter") {
        if (
          r.run.args.ValidCounterType &&
          r.run.args.ValidCounterType !== counter
        )
          return;
        if (
          r.run.args.ValidSource &&
          !matchesPlayer(sourcePlayer, r.run.args.ValidSource, ctx, this)
        )
          return;
        n = Math.max(
          0,
          amount(this, { ...ctx, replaceAmount: n }, r.run.nums.Amount, n),
        );
      }
    };
    for (const host of this.field.slice())
      for (const r of host.rules)
        if (!r.args.ActiveZones || r.args.ActiveZones === "Battlefield")
          applyRep(host, r, host.ctrl);
    for (const e of this.effects.slice())
      applyRep(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
    return n;
  }
  addPlayerCounter(
    p: Seat,
    counter: "ENERGY" | "POISON" | "RAD" | "Experience",
    n: number,
    sourcePlayer: Seat,
    isEffect = true,
  ) {
    const amt = this.replaceCounter(p, counter, n, sourcePlayer, isEffect);
    if (amt <= 0) return;
    if (counter === "ENERGY") p.energy += amt;
    else if (counter === "POISON") p.poison += amt;
    else if (counter === "RAD") p.rad += amt;
    else if (counter === "Experience") p.experience += amt;
    this.emit("CounterAddedOnce", {
      player: p,
      amount: amt,
      counter,
      sourcePlayer,
    });
  }
  private removeCounters(c: Card, key: string, amount: number) {
    const before = c.counters[key] ?? 0;
    if (!before || amount <= 0) return;
    c.counters[key] = Math.max(0, before - amount);
    // Vanishing uses CounterRemoved with NewCounterAmount$ 0. It also
    // triggers when an effect or a cost removes the last time counter.
    if (key === "TIME" && c.counters[key] === 0 && this.field.includes(c))
      this.emit("LastTimeCounterRemoved", { card: c, player: c.ctrl });
  }
  addCounter(
    c: Card,
    counter: string,
    n: number,
    sourcePlayer: Seat,
    counterPath?: Set<Card>,
    isEffect = true,
  ) {
    // Replacements and triggers each scan the field for every recipient.
    // Without a limit, counters on a whole token army take seconds.
    this.scanLayer(2 * this.field.length);
    n = this.replaceCounter(c, counter, n, sourcePlayer, isEffect);
    if (n <= 0) return;
    c.counters[counter] = (c.counters[counter] ?? 0) + n;
    if (KEYWORD_COUNTERS.has(counter)) c.hasKwCounter = true;
    else if (EXTRA_PT_COUNTERS.has(counter)) c.hasExtraPtCounter = true;
    this.emit(
      "CounterAddedOnce",
      {
        card: c,
        amount: n,
        counter,
        sourcePlayer,
        player: c.ctrl,
        counterPath,
      },
      this.field.includes(c) ? this.field : [...this.field, c],
    );
  }
  // GameAction.mill emits one MilledAll for the entire instruction,
  // including multiple players. Surveil and ordinary digs are not mill.
  private mill(players: Seat[], count: number) {
    const changed: Card[] = [];
    if (count <= 0) return changed;
    for (const p of players)
      for (const card of p.Library.slice(-count).reverse()) {
        const moved = this.move(card, "Graveyard");
        if (moved) changed.push(moved);
      }
    if (changed.length) this.emit("MilledAll", { changed });
    return changed;
  }
  emit(mode: string, event: Event, observers = this.field) {
    if (mode === "Phase" && event.phase === "Main1" && event.player?.rad) {
      const me = event.player;
      this.pending.push({
        host: this.card(radiationEffect, me, "Command"),
        me,
        radiation: true,
      });
    }
    if (mode === "SpellCast")
      event.cast = this.players.flatMap((p) => p.castThisTurn);
    if (mode === "ChangesZone" && event.card) {
      event.batch = this.batch;
      event.card.owner.transitions.push(event);
    }
    if (mode === "Attacks" && event.card) {
      const rb = event.card;
      if (rb.ctrl.ringBearer === rb && rb.ctrl.ringLevel >= 2) {
        this.draw(rb.ctrl, 1);
        if (rb.ctrl.Hand.length) {
          const worst = rb.ctrl.Hand.slice().sort(
            (a, b) => b.def.mv - a.def.mv,
          )[0];
          this.discard(worst);
        }
      }
    }
    if (mode === "AttackerBlocked" && event.card) {
      const rb = event.card;
      if (rb.ctrl.ringBearer === rb && rb.ctrl.ringLevel >= 3) {
        for (const b of this.field)
          if (b.blocking === rb) b.expires = "Sacrifice";
      }
    }
    if (
      mode === "DamageDone" &&
      event.combat &&
      event.card &&
      event.victim instanceof Seat
    ) {
      const rb = event.card;
      if (rb.ctrl.ringBearer === rb && rb.ctrl.ringLevel >= 4) {
        for (const opp of this.opponents(rb.ctrl))
          this.loseLife(opp, 3, rb.ctrl);
      }
    }
    if (mode === "ChangesZone" && event.origin === "Battlefield") {
      for (const item of this.delayed.slice())
        if (
          item.host === event.card &&
          item.trigger?.args.Mode === "ChangesZone"
        ) {
          this.pending.push({ ...item, event });
          this.delayed.splice(this.delayed.indexOf(item), 1);
        }
    }
    if (mode === "Phase") {
      if (event.phase === "BeginCombat" && event.player)
        event.player.combatsThisTurn++;
      if (event.phase === "Upkeep" && event.player) {
        const due = this.field.filter(
          (c) => c.upkeepSacrifice === event.player,
        );
        for (const c of due) c.upkeepSacrifice = undefined;
        if (due.length)
          this.pending.push({
            host: due[0],
            me: event.player,
            upkeepSacrifices: due,
          });
        for (const c of this.field)
          if (c.ctrl === event.player) {
            if (c.def.cumulativeUpkeep)
              this.pending.push({
                host: c,
                me: event.player,
                cumulativeUpkeep: c.def.cumulativeUpkeep,
              });
            if (c.def.echo && c.echoPending)
              this.pending.push({
                host: c,
                me: event.player,
                echo: c.def.echo,
              });
          }
      }
      if (event.phase === "End of Turn") {
        for (const c of this.field.filter(
          (x) => x.expires === "Bounce" || x.expires === "Hand",
        ))
          this.move(c, "Hand");
        for (const c of this.field.filter((x) => x.expires === "WarpExile")) {
          const ex = this.move(c, "Exile");
          if (ex) {
            ex.playUntil = Infinity;
            ex.warpTurn = ex.owner.stats.t + 1;
          }
        }
      }
      for (const item of this.delayed.slice()) {
        const a = item.trigger!;
        if (
          (!item.notBefore || this.turn >= item.notBefore) &&
          a.lists.Phase?.includes(event.phase!) &&
          (!a.args.ValidPlayer ||
            (event.player &&
              matchesPlayer(
                event.player,
                a.args.ValidPlayer,
                { host: item.host, me: item.me },
                this,
              )))
        ) {
          this.pending.push({ ...item, event });
          this.delayed.splice(this.delayed.indexOf(item), 1);
        }
      }
    }
    if (mode === "Attacks" && event.player && event.victim) {
      const def =
        event.victim instanceof Seat ? event.victim : event.victim.ctrl;
      if (def !== event.player) {
        event.player.oppsAttackedThisCombat.add(def);
        event.player.oppsAttackedThisTurn.add(def);
        def.attackedThisCombat = true;
      }
    }
    if (mode === "CommitCrime" && event.player)
      event.player.committedCrimeThisTurn = true;
    let doublers: Card[] | undefined;
    const checkTrigger = (
      host: Card,
      r: Rule,
      me: Seat,
      used: Set<Rule>,
      remembered?: Card[],
      rememberedPlayer?: Seat,
      effectEntry?: Continuous,
    ) => {
      const fromEffect = !!effectEntry;
      if (
        r.kind !== "on" ||
        (r.op !== mode &&
          !(mode === "ChangesZone" && r.op === "ChangesZoneAll") &&
          !(
            r.op === "SpellCastOrCopy" &&
            (mode === "SpellCast" || mode === "SpellCopy")
          )) ||
        !r.run ||
        (!fromEffect && r.level > host.level)
      )
        return;
      if (
        !fromEffect &&
        r.lists.TriggerZones &&
        !r.lists.TriggerZones.includes(host.zone)
      )
        return;
      if (
        !fromEffect &&
        !r.lists.TriggerZones &&
        host.zone !== "Battlefield" &&
        !(mode === "SpellCast" && host === event.card) &&
        !(mode === "Cycled" && host === event.card) &&
        !(mode === "Discarded" && host === event.card) &&
        !(mode === "ChangesZone" && host === event.card)
      )
        return;
      const ctx: Context = {
        host,
        me,
        event,
        remembered,
        rememberedPlayer,
        effectEntry,
      };
      const a = r.args,
        l = r.lists,
        f = r.filters;
      if (
        a.Static === "True" &&
        event.skipStaticMana &&
        (r.run.op === "Mana" || r.run.op === "ManaReflected")
      )
        return;
      if (
        mode === "SpellCast" &&
        host === event.card &&
        !f.ValidCard?.some((group) => group.some((t) => t.key === "Self"))
      )
        return;
      if (r.nums.Number !== undefined && event.amount !== r.nums.Number) return;
      if (
        a.EvolveCheck === "True" &&
        (!event.card ||
          (event.card.power <= host.power &&
            event.card.toughness <= host.toughness))
      )
        return;
      if (mode === "SpellCast" || mode === "SpellCopy") {
        if (a.ValidSA === "Spell.ManaSpent EQ0") {
          if (event.card?.manaSpent !== 0) return;
        } else if (a.ValidSA === "Spell.ManaFromTreasure") {
          if (!event.card?.manaFromTreasure) return;
        } else if (a.ValidSA === "Spell.ManaFromCard.StrictlySelf") {
          if (!event.card?.manaSources?.has(host)) return;
        } else if (a.ValidSA?.startsWith("Spell.ManaSpent ")) {
          const m = a.ValidSA.match(/^Spell\.ManaSpent (GE|GT|LE|LT|EQ)(\d+)$/);
          if (m && !compare(event.card?.manaSpent ?? 0, [m[1], +m[2]])) return;
        } else if (
          a.ValidSA &&
          (!event.card || !matches(event.card, f.ValidSA, ctx, this))
        )
          return;
        if (a.ValidSAonCard) {
          const vsa = a.ValidSAonCard;
          if (vsa.startsWith("Spell.ManaSpent ")) {
            const m = vsa.match(/^Spell\.ManaSpent (GE|GT|LE|LT|EQ)(\d+)$/);
            if (m && !compare(event.card?.manaSpent ?? 0, [m[1], +m[2]]))
              return;
          } else if (
            f.ValidSAonCard &&
            (!event.card || !matches(event.card, f.ValidSAonCard, ctx, this))
          )
            return;
        }
      }
      if (mode === "AbilityCast" && a.ValidSA) {
        const saOk = a.ValidSA.split(",").some((s) => {
          const p = s.trim();
          if (p === "Activated.Exhaust") return !!event.exhaust;
          if (!event.ability) return false;
          return matchesAbility(p, event.card ?? host, event.ability, ctx);
        });
        if (!saOk) return;
      }
      if (
        a.WerewolfTransformCondition &&
        (this.turn === 1 || this.players.some((p) => p.lastTurnCasts > 0))
      )
        return;
      if (
        a.WerewolfUntransformCondition &&
        !this.players.some((p) => p.lastTurnCasts > 1)
      )
        return;
      if (l.Phase && !l.Phase.includes(event.phase!)) return;
      if (
        l.Origin &&
        !l.Origin.includes("Any") &&
        !l.Origin.includes(event.origin!)
      )
        return;
      if (
        l.Destination &&
        !l.Destination.includes("Any") &&
        !l.Destination.includes(event.destination!)
      )
        return;
      if (r.op === "ChangesZoneAll" || r.op === "DiscardedAll") {
        const filter = f.ValidCards ?? f.ValidCard;
        if (!event.card || (filter && !matches(event.card, filter, ctx)))
          return;
        const prior = this.pending.find(
          (i) =>
            i.host === host &&
            i.trigger === r &&
            i.event?.batch === event.batch,
        );
        const changed = event.after ?? event.card;
        if (prior?.event?.changed) {
          prior.event.changed.push(changed);
          return;
        }
        ctx.event = { ...event, changed: [changed] };
      }
      if (a.FirstTime === "True" && event.firstTime === false) return;
      if ((a.ActivationLimit || a.ResolvedLimit || a.FirstTime) && used.has(r))
        return;
      if (
        (mode === "TokenCreated" || mode === "TokenCreatedOnce") &&
        ((f.ValidToken &&
          (!event.card || !matches(event.card, f.ValidToken, ctx))) ||
          (a.OnlyFirst &&
            (!event.firstTime ||
              !event.player ||
              !matchesPlayer(event.player, a.OnlyFirst, ctx, this))))
      )
        return;
      if (
        a.ActivatorThisTurnCast &&
        (!event.player ||
          !compare(
            event.player.castThisTurn.filter((c) =>
              matches(c, f.ValidCard, ctx),
            ).length,
            r.comparisons.ActivatorThisTurnCast,
          ))
      )
        return;
      // Decline an optional trigger that would revisit a source in this
      // uninterrupted chain. Independent placements start a fresh chain.
      if (
        mode === "CounterAddedOnce" &&
        a.OptionalDecider === "You" &&
        event.counterPath?.has(host)
      )
        return;
      if (
        mode === "CounterAddedOnce" &&
        ((a.CounterType && a.CounterType !== event.counter) ||
          (a.ValidSource === "You" && event.sourcePlayer !== me) ||
          (a.ValidSource === "Opponent" && event.sourcePlayer === me))
      )
        return;
      // TriggerAttackersDeclared.setTriggeringObjects keeps the attackers
      // and defenders for this trigger, before attacking tokens are created.
      if (
        mode === "AttackersDeclared" ||
        mode === "AttackersDeclaredOneTarget"
      ) {
        if (
          event.player &&
          !matchesPlayer(event.player, a.AttackingPlayer, ctx, this)
        )
          return;
        const declared = event.changed ?? this.field.filter((c) => c.attacking);
        const valid = f.ValidAttackers
          ? declared.filter((c) => matches(c, f.ValidAttackers, ctx, this))
          : declared;
        const required =
          this.players.length > 2
            ? r.comparisons.ValidAttackersAmount
            : undefined;
        if (!compare(valid.length, required)) return;
        const defenders = [
          ...new Set(valid.map((c) => c.walker ?? c.attacking!)),
        ];
        ctx.event = {
          ...event,
          changed: valid,
          defenders: f.AttackedTarget
            ? defenders.filter((d) => matches(d, f.AttackedTarget, ctx, this))
            : defenders,
        };
      }
      if (
        f.Attacked &&
        (!event.victim || !matches(event.victim, f.Attacked, ctx))
      )
        return;
      if (f.AttackedTarget && !ctx.event?.defenders?.length) return;
      if (
        a.AttackDifferentPlayers &&
        (!(event.victim instanceof Seat) ||
          !event.defenders?.some(
            (t) => t instanceof Seat && t !== event.victim,
          ))
      )
        return;
      // TriggerDamageAll filters the damage table once per damage step.
      // Only pairs that actually dealt damage supply sources and targets.
      if (mode === "DamageAll") {
        if (!this.damageBatch) return;
        const sources = new Set<Card>(),
          targets = new Set<Card | Seat>();
        let amount = 0;
        for (const [victim, hits] of this.damageBatch) {
          if (!matches(victim, f.ValidTarget, ctx, this)) continue;
          for (const [source, n] of hits) {
            if (!matches(source, f.ValidSource, ctx, this)) continue;
            sources.add(source);
            targets.add(victim);
            amount += n;
          }
        }
        if (!amount) return;
        ctx.event = {
          ...event,
          changed: [...sources],
          targets: [...targets],
          amount,
        };
      }
      // TriggerMilledAll supplies cards and a filtered amount, no single
      // player or card. TriggerCount therefore sees only matching cards.
      if (mode === "MilledAll") {
        const changed = event.changed?.filter((c) =>
          matches(c, f.ValidCard, ctx, this),
        );
        if (!changed?.length) return;
        ctx.event = { ...event, changed, amount: changed.length };
      }
      const who = a.ValidPlayer ?? a.ValidActivatingPlayer ?? a.Activator;
      if (
        mode !== "MilledAll" &&
        who &&
        (!event.player || !matchesPlayer(event.player, who, ctx, this))
      )
        return;
      if (
        mode !== "MilledAll" &&
        mode !== "DamageAll" &&
        (f.ValidCard || (f.ValidSource && mode !== "CounterAddedOnce")) &&
        (!event.card ||
          !matches(event.card, f.ValidCard ?? f.ValidSource, ctx, this))
      )
        return;
      if (
        f.ValidExplored &&
        (!event.explored ||
          !matches(event.explored, f.ValidExplored, ctx, this))
      )
        return;
      if (
        mode !== "DamageAll" &&
        f.ValidTarget &&
        (!event.victim || !matches(event.victim, f.ValidTarget, ctx, this))
      )
        return;
      if (
        f.ValidBlocker &&
        mode === "AttackerBlocked" &&
        !this.field.some(
          (c) => c.blocking === event.card && matches(c, f.ValidBlocker, ctx),
        )
      )
        return;
      if (
        f.TargetsValid &&
        !event.targets?.some((t) => matches(t, f.TargetsValid, ctx))
      )
        return;
      if (a.CombatDamage && !!event.combat !== (a.CombatDamage === "True"))
        return;
      if (
        l.ValidResult &&
        !l.ValidResult.some((x, i) =>
          x === "Highest"
            ? event.amount === event.highest
            : r.results?.[i] === event.amount,
        )
      )
        return;
      if (
        (a.FirstAttack && event.card?.attacks !== 1) ||
        (a.Alone &&
          (a.Alone === "True") !==
            (this.field.filter((c) => c.attacking).length === 1))
      )
        return;
      if (a.ClassLevel && host.level !== r.nums.ClassLevel) return;
      if (!condition(this, ctx, r)) return;
      if (a.ActivationLimit || a.ResolvedLimit || a.FirstTime) used.add(r);
      if (a.Static === "True") {
        this.effect(ctx, r.run);
        return;
      }
      if (mode === "DamageDoneOnce") {
        const prior = this.pending.find(
          (i) =>
            i.host === host &&
            i.trigger === r &&
            i.event?.victim === event.victim,
        );
        if (prior?.event) {
          prior.event = {
            ...prior.event,
            amount: (prior.event.amount ?? 0) + (event.amount ?? 0),
          };
          return;
        }
      }
      if (mode === "DamageDealtOnce") {
        const prior = this.pending.find(
          (i) =>
            i.host === host &&
            i.trigger === r &&
            i.event?.card === event.card &&
            i.event?.combat === event.combat,
        );
        if (prior?.event) {
          prior.event = {
            ...prior.event,
            amount: (prior.event.amount ?? 0) + (event.amount ?? 0),
          };
          return;
        }
      }
      const trigMe = a.TriggerController
        ? (this.recipients(ctx, a.TriggerController).find(
            (x): x is Seat => x instanceof Seat,
          ) ?? me)
        : me;
      if (trigMe.lost) return;
      const trigEvent =
        mode === "AttackersDeclared" && !ctx.event?.changed
          ? {
              ...ctx.event,
              changed: this.field.filter(
                (c) =>
                  c.attacking &&
                  (!f.ValidAttackers || matches(c, f.ValidAttackers, ctx)),
              ),
            }
          : ctx.event;
      const trigRemembered =
        fromEffect &&
        mode === "ChangesZone" &&
        event.card &&
        event.after &&
        remembered?.includes(event.card) &&
        r.run.op === "ChangeZone" &&
        r.run.args.Defined === "Remembered" &&
        r.run.lists.Origin?.includes(event.after.zone)
          ? remembered.map((x) => (x === event.card ? event.after! : x))
          : ctx.remembered;
      this.pending.push({
        ...ctx,
        remembered: trigRemembered,
        event: trigEvent,
        me: trigMe,
        rule: r.run,
        trigger: r,
      });
      // StaticAbilityPanharmonicon excludes delayed and activation-limited triggers.
      if (
        !fromEffect &&
        !a.ActivationLimit &&
        !a.ResolvedLimit &&
        host.zone === "Battlefield"
      )
        for (const source of (doublers ??= observers.filter((x) =>
          x.rules.some((m) => m.op === "Panharmonicon"),
        )))
          for (const mod of source.rules) {
            if (
              mod.op !== "Panharmonicon" ||
              (mod.lists.ValidMode && !mod.lists.ValidMode.includes(r.op))
            )
              continue;
            const scope = { me: source.ctrl, host: source };
            if (
              !condition(this, scope, mod) ||
              (mod.args.CombatDamage &&
                !!event.combat !== (mod.args.CombatDamage === "True")) ||
              (mod.filters.ValidSource &&
                (!event.card ||
                  !matches(event.card, mod.filters.ValidSource, scope))) ||
              (mod.filters.ValidTarget &&
                (!event.victim ||
                  !matches(event.victim, mod.filters.ValidTarget, scope))) ||
              !matches(host, mod.filters.ValidCard, scope) ||
              (mod.args.Origin && mod.args.Origin !== event.origin) ||
              (mod.args.Destination &&
                mod.args.Destination !== event.destination)
            )
              continue;
            if (
              !mod.filters.ValidCause ||
              (event.card
                ? matches(event.card, mod.filters.ValidCause, scope)
                : this.field.some(
                    (c) =>
                      c.attacking && matches(c, mod.filters.ValidCause, scope),
                  ))
            )
              this.pending.push({
                ...ctx,
                event: trigEvent,
                me: trigMe,
                rule: r.run,
                trigger: r,
              });
          }
    };
    const wantsRule = (r: Rule) =>
      r.kind === "on" &&
      (r.op === mode ||
        (mode === "ChangesZone" && r.op === "ChangesZoneAll") ||
        (r.op === "SpellCastOrCopy" &&
          (mode === "SpellCast" || mode === "SpellCopy")));
    // Identical token copies with only a land-entry trigger can share a
    // failed type check for this event. Identity and controller checks cannot.
    let skipRules: Rule[] | undefined;
    const nonland =
      mode === "ChangesZone" && event.card && !event.card.is("Land");
    for (let oi = 0; oi < observers.length; oi++) {
      const host = observers[oi];
      if (!host.def.hasTriggers && host.rules === host.def.rules) continue;
      const rules = host.rules;
      if (rules === skipRules) continue;
      if (
        nonland &&
        host.token &&
        rules.length === 1 &&
        rules[0].op === "ChangesZone" &&
        rules[0].filters.ValidCard?.every((group) =>
          group.some((k) => k.key === "Land" && !k.not),
        )
      ) {
        skipRules = rules;
        continue;
      }
      for (let ri = 0; ri < rules.length; ri++) {
        const r = rules[ri];
        if (wantsRule(r)) checkTrigger(host, r, host.ctrl, host.used);
      }
    }
    if (mode === "Discarded" && event.card && !observers.includes(event.card))
      for (const r of event.card.rules)
        if (!r.lists.TriggerZones && wantsRule(r))
          checkTrigger(event.card, r, event.card.owner, event.card.used);
    for (const pl of this.players) {
      for (const host of pl.Graveyard)
        if (host.def.zoneTriggers?.includes("Graveyard"))
          for (const r of host.rules)
            if (wantsRule(r)) checkTrigger(host, r, host.owner, host.used);
      for (const host of pl.Hand)
        if (host.def.zoneTriggers?.includes("Hand"))
          for (const r of host.rules)
            if (wantsRule(r)) checkTrigger(host, r, host.owner, host.used);
      for (const host of pl.Exile)
        if (host.def.zoneTriggers?.includes("Exile"))
          for (const r of host.rules)
            if (wantsRule(r)) checkTrigger(host, r, host.owner, host.used);
      for (const host of pl.Command)
        if (host.def.zoneTriggers?.includes("Command"))
          for (const r of host.rules)
            if (wantsRule(r)) checkTrigger(host, r, host.owner, host.used);
    }
    for (const e of this.effects.slice())
      if (wantsRule(e.r))
        checkTrigger(
          e.host,
          e.r,
          e.me ?? e.host.ctrl,
          (e.used ??= new Set()),
          e.remembered,
          e.rememberedPlayer,
          e,
        );
  }
  cantBeCountered(target: Item, cause?: Card): boolean {
    if (target.spell && target.host.uncounterable) return true;
    const check = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ): boolean => {
      if (r.kind !== "replace" || r.op !== "Counter" || r.blocked) return false;
      if (r.level > host.level) return false;
      const ctx: Context = { host, me, remembered };
      if (!condition(this, ctx, r)) return false;
      if (
        r.filters.ValidCard &&
        !matches(target.host, r.filters.ValidCard, ctx)
      )
        return false;
      if (
        r.args.ValidSA &&
        !matchesAbility(
          r.args.ValidSA,
          target.host,
          target.spell ? undefined : target.rule,
          ctx,
          r.filters.ValidSA,
        )
      )
        return false;
      if (
        r.filters.ValidCause &&
        (!cause || !matches(cause, r.filters.ValidCause, ctx))
      )
        return false;
      return true;
    };
    for (const r of target.host.rules)
      if (!r.args.ActiveZones || r.args.ActiveZones === "Stack")
        if (check(target.host, r, target.me)) return true;
    for (const host of this.field)
      for (const r of host.rules)
        if (r.args.ActiveZones === "Battlefield")
          if (check(host, r, host.ctrl)) return true;
    for (const e of this.effects)
      if (check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered)) return true;
    return false;
  }
  hasFlash(p: Seat, c: Card, ability?: Rule): boolean {
    if (!ability && (c.is("Instant") || c.has("Flash") || c.playWithFlash))
      return true;
    const check = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ): boolean => {
      if (r.kind !== "static" || r.op !== "CastWithFlash" || r.blocked)
        return false;
      if (r.level > host.level) return false;
      if (
        host === c &&
        r.args.EffectZone !== "All" &&
        !r.args.EffectZone?.split(",").includes(c.zone)
      )
        return false;
      const ctx: Context = { host, me, remembered };
      if (!condition(this, ctx, r)) return false;
      if (!matchesPlayer(p, r.args.Caster, ctx, this)) return false;
      if (r.filters.ValidCard && !matches(c, r.filters.ValidCard, ctx))
        return false;
      return matchesAbility(r.args.ValidSA, c, ability, ctx, r.filters.ValidSA);
    };
    for (const host of this.field)
      for (const r of host.rules) if (check(host, r, host.ctrl)) return true;
    for (const e of this.effects)
      if (check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered)) return true;
    if (!this.field.includes(c))
      for (const r of c.rules) if (check(c, r, p)) return true;
    return false;
  }
  cantBeCast(p: Seat, c: Card): boolean {
    const check = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ): boolean => {
      if (r.kind !== "static" || r.op !== "CantBeCast" || r.blocked)
        return false;
      if (r.level > host.level) return false;
      if (
        host === c &&
        r.args.EffectZone !== "All" &&
        !r.args.EffectZone?.split(",").includes(c.zone)
      )
        return false;
      const ctx: Context = { host, me, remembered };
      if (!condition(this, ctx, r)) return false;
      if (!matchesPlayer(p, r.args.Caster, ctx, this)) return false;
      if (r.filters.ValidCard && !matches(c, r.filters.ValidCard, ctx))
        return false;
      if (r.lists.Origin && !r.lists.Origin.includes(c.zone)) return false;
      if (
        r.args.OnlySorcerySpeed === "True" &&
        p === this.active &&
        !this.stack.length &&
        (this.phase === "Main1" || this.phase === "Main2")
      )
        return false;
      if (r.lists.Phases) {
        const inPhase = r.lists.Phases.some((ph) =>
          ph === "BeginCombat->EndCombat"
            ? ["BeginCombat", "Combat", "EndCombat"].includes(this.phase)
            : ph === this.phase,
        );
        if (!inPhase) return false;
      }
      if (r.nums.NumLimitEachTurn !== undefined) {
        const limit = amount(this, ctx, r.nums.NumLimitEachTurn);
        const cast = p.castThisTurn.filter(
          (x) => !r.filters.ValidCard || matches(x, r.filters.ValidCard, ctx),
        ).length;
        if (cast < limit) return false;
      }
      return true;
    };
    for (const host of this.field)
      for (const r of host.rules) if (check(host, r, host.ctrl)) return true;
    for (const e of this.effects)
      if (check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered)) return true;
    if (!this.field.includes(c))
      for (const r of c.rules) if (check(c, r, p)) return true;
    return false;
  }
  cantPlayLand(p: Seat, c: Card): boolean {
    const check = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ): boolean => {
      if (r.kind !== "static" || r.op !== "CantPlayLand" || r.blocked)
        return false;
      if (r.level > host.level) return false;
      const ctx: Context = { host, me, remembered };
      if (!condition(this, ctx, r)) return false;
      if (!matchesPlayer(p, r.args.Player, ctx, this)) return false;
      if (r.filters.ValidCard && !matches(c, r.filters.ValidCard, ctx))
        return false;
      if (r.lists.Origin && !r.lists.Origin.includes(c.zone)) return false;
      return true;
    };
    for (const host of this.field)
      for (const r of host.rules) if (check(host, r, host.ctrl)) return true;
    for (const e of this.effects)
      if (check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered)) return true;
    return false;
  }
  mayPlayGrant(
    p: Seat,
    c: Card,
    sources = this.field,
  ): { host: Card; r: Rule } | undefined {
    const matchesGrant = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ) => {
      if (r.args.MayPlay !== "True" || r.blocked || r.level > host.level)
        return false;
      if (r.lists.AffectedZone && !r.lists.AffectedZone.includes(c.zone))
        return false;
      if (r.nums.MayPlayLimit !== undefined) {
        const limit = amount(
          this,
          { host, me, remembered },
          r.nums.MayPlayLimit,
        );
        if ((host.usedCount.get(r) ?? 0) >= limit) return false;
      }
      const scope: Context = { host, me, remembered };
      if (
        r.args.MayPlayPlayer === "CardOwner"
          ? p !== c.owner
          : !matchesPlayer(p, r.args.MayPlayPlayer ?? "You", scope, this)
      )
        return false;
      if (!condition(this, scope, r)) return false;
      if (
        r.filters.ValidAfterStack &&
        !c.is("Land") &&
        !matches(c, r.filters.ValidAfterStack, scope, this)
      )
        return false;
      return matches(c, r.filters.Affected, scope);
    };
    if (c.zone === "Graveyard")
      for (const r of c.rules)
        if (r.args.EffectZone === "Graveyard" && matchesGrant(c, r, c.owner))
          return { host: c, r };
    for (const host of sources)
      for (const r of host.rules)
        if (
          r.args.MayPlay === "True" &&
          !r.args.Affected?.includes("IsRemembered") &&
          matchesGrant(host, r, host.ctrl)
        )
          return { host, r };
    if (c.zone === "Exile" && c.owner === p && p.Exile.includes(c))
      for (const r of c.rules)
        if (r.args.EffectZone === "Exile" && matchesGrant(c, r, c.ctrl))
          return { host: c, r };
    for (const e of this.effects)
      if (matchesGrant(e.host, e.r, e.me ?? e.host.ctrl, e.remembered))
        return { host: e.host, r: e.r };
    return undefined;
  }
  // Only look at a library card when a continuous effect explicitly
  // grants permission for that top card. Never offer an entire library.
  available(p: Seat) {
    const cards = p.available.filter(
      (c) => c.warpTurn === undefined || p.stats.t >= c.warpTurn,
    );
    for (const c of p.Graveyard)
      if (c.def.mayhem && c.discardedThisTurn && !cards.includes(c))
        cards.push(c);
    for (const owner of this.players)
      if (owner !== p)
        for (const c of owner.Exile)
          if (c.permission?.me === p && c.playUntil >= p.stats.t) cards.push(c);
    // Every location and every permission is evaluated against this single
    // snapshot. Do not scan the entire battlefield once per graveyard card.
    const sources: Card[] = [];
    for (let i = 0; i < this.field.length; i++) {
      const host = this.field[i];
      if (!host.def.hasMayPlay && host.rules === host.def.rules) continue;
      for (const r of host.rules)
        if (r.args.MayPlay === "True") {
          sources.push(host);
          break;
        }
    }
    const hasExtGrant = sources.length > 0 || this.effects.length > 0;
    for (const c of p.Graveyard)
      if (
        (c.def.hasMayPlay || hasExtGrant) &&
        !cards.includes(c) &&
        this.mayPlayGrant(p, c, sources)
      )
        cards.push(c);
    for (const c of p.Exile)
      if (
        (c.def.hasMayPlay || hasExtGrant) &&
        !cards.includes(c) &&
        this.mayPlayGrant(p, c, sources)
      )
        cards.push(c);
    const checkGrant = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ) => {
      if (
        r.args.MayPlay !== "True" ||
        r.blocked ||
        r.level > host.level ||
        !r.lists.AffectedZone
      )
        return;
      if (r.nums.MayPlayLimit !== undefined) {
        const limit = amount(
          this,
          { host, me, remembered },
          r.nums.MayPlayLimit,
        );
        if ((host.usedCount.get(r) ?? 0) >= limit) return;
      }
      const scope: Context = { host, me, remembered };
      if (
        r.args.MayPlayPlayer !== "CardOwner" &&
        !matchesPlayer(p, r.args.MayPlayPlayer ?? "You", scope, this)
      )
        return;
      if (!condition(this, scope, r)) return;
      const candidates: Card[] = [];
      for (const zone of r.lists.AffectedZone) {
        if (zone === "Graveyard") {
          for (const pl of this.players) candidates.push(...pl.Graveyard);
        } else if (zone === "Library") {
          for (const pl of this.players)
            if (pl.Library.length) candidates.push(pl.Library.at(-1)!);
        } else if (zone === "Exile") {
          const aff = r.args.Affected ?? "";
          if (
            remembered ||
            aff.includes("ExiledWithSource") ||
            aff.includes("IsRemembered") ||
            aff.includes("IsImprinted")
          ) {
            const pool = remembered ?? [
              ...(host.hidden ? [host.hidden] : []),
              ...host.linked,
              ...host.exiled,
              ...host.imprinted,
              ...host.remembered,
            ];
            for (const x of pool)
              if (x.zone === "Exile" && x.owner.Exile.includes(x))
                candidates.push(x);
          } else {
            for (const pl of this.players) candidates.push(...pl.Exile);
          }
        } else if (zone === "Hand") candidates.push(...p.Hand);
      }
      for (const c of candidates)
        if (
          (r.args.MayPlayPlayer !== "CardOwner" || c.owner === p) &&
          matches(c, r.filters.Affected, scope) &&
          !cards.includes(c)
        )
          cards.push(c);
    };
    for (const host of sources) {
      for (const r of host.rules)
        if (r.args.MayPlay === "True") checkGrant(host, r, host.ctrl);
    }
    for (const e of this.effects)
      if (e.r.args.MayPlay === "True")
        checkGrant(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
    return cards;
  }
  consumeGrant(p: Seat, c: Card) {
    if (c.zone === "Command" || c.zone === "Battlefield") return;
    const grant = this.mayPlayGrant(p, c);
    if (
      grant &&
      grant.r.nums.MayPlayLimit !== undefined &&
      (c.zone !== "Hand" || grant.r.lists.AffectedZone?.includes("Hand"))
    )
      grant.host.usedCount.set(
        grant.r,
        (grant.host.usedCount.get(grant.r) ?? 0) + 1,
      );
  }
  playLand(c: Card) {
    const p = c.permission?.me ?? c.ctrl;
    if (this.cantPlayLand(p, c)) return;
    this.consumeGrant(p, c);
    const after = this.move(
      c,
      "Battlefield",
      p,
      false,
      undefined,
      undefined,
      true,
    );
    if (!after) return;
    p.landsPlayedThisTurn++;
    this.emit("LandPlayed", { card: after, player: p, origin: c.zone });
    p.stats.land.push(p.stats.t);
    this.priority();
  }
  move(
    c: Card,
    to: Zone,
    ctrl = c.owner,
    tapped = false,
    observers?: Card[],
    attach?: Card | Seat,
    asLand = false,
    blink = false,
    entry?: {
      effect?: Rule;
      counter?: string;
      amount: number;
      source: Seat;
      manifest?: boolean;
      transformed?: boolean;
    },
  ) {
    // CR 304.4 / 307.4: an instant or sorcery card cannot enter the battlefield
    // unless entering as a land face, face-down via manifest, or transformed.
    if (
      to === "Battlefield" &&
      !asLand &&
      !entry?.manifest &&
      !((entry?.transformed || c.converted) && c.def.transform) &&
      (c.def.types.includes("Instant") || c.def.types.includes("Sorcery"))
    )
      return;
    if (c.unearth && c.zone === "Battlefield") to = "Exile";
    if (c.flashback && c.zone === "Stack") to = "Exile";
    if (c.finality && to === "Graveyard") to = "Exile";
    const from = c.zone,
      who = c.owner;
    // Apply ReplaceMoved redirection replacements (e.g. Rest in Peace, Leyline of the Void, Blightsteel).
    let repShuffle = false;
    let repLibPos: number | undefined;
    let repExileHost: Card | undefined;
    const repSubs: { ctx: Context; rule: Rule }[] = [];
    if (to !== "Battlefield" && to !== "Stack") {
      const applied = new Set<Rule>();
      for (let pass = 0; pass < 8; pass++) {
        let changed = false;
        const tryRep = (host: Card, r: Rule, me: Seat, remembered?: Card[]) => {
          if (
            changed ||
            applied.has(r) ||
            r.kind !== "replace" ||
            r.op !== "Moved" ||
            r.blocked ||
            r.level > host.level ||
            r.run?.op !== "ChangeZone" ||
            r.run.args.Defined !== "ReplacedCard"
          )
            return;
          if (r.lists.Destination && !r.lists.Destination.includes(to)) return;
          if (r.lists.ExcludeDestination?.includes(to)) return;
          if (
            r.lists.Origin &&
            !r.lists.Origin.includes("Any") &&
            !r.lists.Origin.includes("All") &&
            !r.lists.Origin.includes(from)
          )
            return;
          const rctx: Context = { host, me, remembered, board: this };
          if (!condition(this, rctx, r)) return;
          if (
            r.filters.ValidCard &&
            !matches(c, r.filters.ValidCard, rctx, this)
          )
            return;
          if (r.filters.ValidLKI && !matches(c, r.filters.ValidLKI, rctx, this))
            return;
          const dest = r.run.args.Destination as Zone;
          if (!["Exile", "Library", "Hand", "Graveyard"].includes(dest)) return;
          applied.add(r);
          to = dest;
          if (dest === "Exile") repExileHost = host;
          if (r.run.next) repSubs.push({ ctx: rctx, rule: r.run.next });
          if (dest === "Library") {
            if (r.run.args.Shuffle === "True") repShuffle = true;
            if (r.run.nums.LibraryPosition !== undefined)
              repLibPos = amount(this, rctx, r.run.nums.LibraryPosition, -1);
          }
          changed = true;
        };
        for (const r of c.rules)
          if (!r.args.ActiveZones || r.args.ActiveZones === "All")
            tryRep(c, r, c.ctrl);
        for (const host of this.field)
          for (const r of host.rules)
            if (!r.args.ActiveZones || r.args.ActiveZones === "Battlefield")
              tryRep(host, r, host.ctrl);
        for (const e of this.effects)
          tryRep(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
        if (!changed) break;
      }
    }
    if (c.commander && to === "Library") to = "Command";
    if (from === "Battlefield" && !observers) observers = this.field.slice();
    if (from !== "Stack") {
      const list = from === "Battlefield" ? this.field : who[from];
      const i = list.indexOf(c);
      if (i < 0) return;
      list.splice(i, 1);
    }
    const after = this.card(
      to === "Battlefield" && from === "Stack" ? c.def : (c.front ?? c.def),
      who,
      to,
    );
    after.physical = c.physical;
    after.token = c.token;
    after.enteredThisTurn = true;
    after.enteredFrom = from;
    if (to === "Battlefield" && from === "Stack") after.front = c.front;
    const forgetEffects = () => {
      for (const e of this.effects)
        if (e.forget === from && e.remembered?.includes(c)) {
          e.remembered = e.remembered.filter((x) => x !== c);
          if (e.exileOnMove || !e.remembered.length)
            this.effects = this.effects.filter((x) => x !== e);
        }
    };
    if (to !== "Battlefield") forgetEffects();
    else
      for (const e of this.effects)
        if (
          e.r.kind === "replace" &&
          e.r.op === "Moved" &&
          e.r.lists.Destination?.includes("Battlefield") &&
          e.remembered?.includes(c)
        )
          e.remembered = [...e.remembered, after];
    if (to === "Battlefield" && c.def.landFace && asLand) {
      after.front = c.def;
      after.def = c.def.landFace;
      after.rules = after.def.rules;
      after.types = after.def.types;
      after.keys = after.def.keywords;
    }
    after.commander = c.commander;
    after.casts = c.casts;
    if (from === "Stack" && to === "Battlefield") {
      after.castFrom = c.castFrom;
      after.evoked = c.evoked;
      after.offspring = c.offspring;
      after.dashed = c.dashed;
      after.warped = c.warped;
      after.converted = c.converted;
      after.kicked = c.kicked;
      after.mainCast = c.mainCast;
      after.manaSpent = c.manaSpent;
      for (const b of c.buffs)
        if (b.expires?.duration === "Permanent") after.buffs.push(b);
    }
    if (from === "Stack") after.x = c.x;
    if (to === "Stack") after.castFrom = from;
    if (to === "Battlefield") {
      after.base = after.ctrl = ctrl;
      after.tapped = tapped;
      if (attach instanceof Seat) after.attachedPlayer = attach;
      else after.attached = attach;
      if ((entry?.transformed || after.converted) && after.def.transform) {
        after.front = after.def;
        after.def = after.def.transform;
        after.rules = after.def.rules;
        after.keys = after.def.keywords;
        after.types = after.def.types;
        after.colors = after.def.colors;
        after.power = after.def.power;
        after.toughness = after.def.toughness;
      }
      if (entry?.manifest) {
        after.front = after.def;
        after.def = manifestedBody;
        after.manifested = true;
        after.rules = [];
        after.keys = [];
        after.types = manifestedBody.types;
        after.power = after.toughness = 2;
      }
      if (entry) {
        after.setBy = entry.effect;
        if (entry.effect?.lists.AddType)
          after.types = after.types.concat(entry.effect.lists.AddType);
        if (entry.effect?.lists.AddKeyword)
          after.keys = after.keys.concat(entry.effect.lists.AddKeyword);
        if (entry.counter === "FINALITY") after.finality = true;
        else if (entry.counter)
          this.addCounter(after, entry.counter, entry.amount, entry.source);
      }
      this.enter(after, from);
      forgetEffects();
    } else if (to !== "Stack" && !c.token) {
      if (c.commander && to !== "Hand" && to !== "Library" && !blink)
        after.zone = "Command";
      who[
        after.zone as "Command" | "Hand" | "Library" | "Graveyard" | "Exile"
      ].push(after);
      if (after.zone === "Exile" && repExileHost && !c.token)
        repExileHost.linked.push(after);
      if (after.zone === "Library") {
        if (repLibPos !== undefined) this.bottom(after, repLibPos);
        if (repShuffle) this.shuffle(who.Library);
      }
      if (to === "Hand") {
        this.seen(after);
        if (who === this.active && who.Hand.length > 1)
          who.observations.refilled = true;
      }
    }
    if (to !== "Battlefield")
      this.emit(
        "ChangesZone",
        {
          card: from === "Battlefield" ? c : after,
          player: c.ctrl,
          origin: from,
          destination: to,
          after,
        },
        observers,
      );
    if (
      from === "Battlefield" &&
      (after.zone === "Graveyard" || after.zone === "Exile") &&
      c.earthbentBy &&
      !c.token
    )
      this.pending.push({
        host: after,
        me: c.earthbentBy,
        earthbendReturn: after,
      });
    if (
      from === "Battlefield" &&
      after.zone === "Graveyard" &&
      c.has("Persist") &&
      !c.counters.M1M1 &&
      !c.token
    )
      this.pending.push({ host: c, me: c.ctrl, persist: after });
    if (
      from === "Battlefield" &&
      after.zone === "Graveyard" &&
      c.has("Undying") &&
      !c.counters.P1P1 &&
      !c.token
    )
      this.pending.push({ host: c, me: c.ctrl, undying: after });
    if (from === "Battlefield") {
      for (const held of c.exiled)
        if (held.owner.Exile.includes(held)) this.move(held, "Battlefield");
      this.expire("leave");
    }
    for (const sub of repSubs)
      this.branch({ ...sub.ctx, replaced: after }, sub.rule);
    this.trace?.(c.def.name + " " + from + " -> " + after.zone);
    return after;
  }
  enter(c: Card, from: Zone = "Stack") {
    this.budget();
    const ctx: Context = { host: c, me: c.ctrl, entering: true };
    // Copy-as-entering happens before ordinary entry counters and triggers.
    const copy = c.def.rules.find(
      (r) => r.kind === "enter" && r.op === "Clone" && condition(this, ctx, r),
    );
    if (copy) this.effect(ctx, copy);
    for (const r of c.def.rules) {
      if (
        (r.kind !== "enter" && r.kind !== "replace") ||
        r.level > c.level ||
        !condition(this, ctx, r)
      )
        continue;
      if (
        r.kind === "replace" &&
        r.op === "Moved" &&
        r.lists.Destination?.includes("Battlefield") &&
        (!r.args.ActiveZones || r.args.ActiveZones === "All") &&
        (!r.filters.ValidCard || matches(c, r.filters.ValidCard, ctx)) &&
        r.run
      )
        this.effect({ ...ctx, replaced: c }, r.run);
      if (r.kind === "enter" && r.op !== "Clone") this.effect(ctx, r);
    }
    // External Battlefield entry replacements (Authority of the Consuls, Archelos, Arwen, etc.)
    const applyExtETB = (
      host: Card,
      r: Rule,
      me: Seat,
      remembered?: Card[],
    ) => {
      if (
        r.kind !== "replace" ||
        r.op !== "Moved" ||
        r.blocked ||
        r.level > host.level ||
        !r.lists.Destination?.includes("Battlefield") ||
        !r.run
      )
        return;
      if (
        r.lists.Origin &&
        !r.lists.Origin.includes("Any") &&
        !r.lists.Origin.includes("All") &&
        !r.lists.Origin.includes(from)
      )
        return;
      const rctx: Context = { host, me, remembered, replaced: c };
      if (!condition(this, rctx, r)) return;
      if (r.filters.ValidCard && !matches(c, r.filters.ValidCard, rctx)) return;
      this.effect(rctx, r.run);
    };
    for (const host of this.field)
      for (const r of host.rules)
        if (r.args.ActiveZones === "Battlefield")
          applyExtETB(host, r, host.ctrl);
    for (const e of this.effects)
      applyExtETB(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
    this.field.push(c);
    if (c.def.loyalty)
      c.counters.LOYALTY = this.replaceCounter(
        c,
        "LOYALTY",
        c.def.loyalty,
        c.ctrl,
        true,
      );
    if (c.def.hideaway)
      this.pending.push({ host: c, me: c.ctrl, hideaway: c.def.hideaway });
    if (c.evoked) this.pending.push({ host: c, me: c.ctrl, evoke: true });
    if (c.offspring)
      this.pending.push({ host: c, me: c.ctrl, offspring: true });
    if (c.warped) c.expires = "WarpExile";
    if (c.dashed) {
      c.expires = "Bounce";
      c.buffs.push({
        power: 0,
        toughness: 0,
        keys: ["Haste"],
        expires: this.expiry(ctx, "Permanent"),
      });
    }
    if (c.def.echo) c.echoPending = true;
    if (c.def.partner)
      this.pending.push({ host: c, me: c.ctrl, partner: c.def.partner });
    c.enteredThisTurn = true;
    // Granted triggers can observe the very event that puts their host on
    // the battlefield. Recompute before taking the observer snapshot.
    const observesEntry = (r: Rule) =>
      r.grants &&
      (this.players.length === 2 ||
        r.grants.some(
          (grant) =>
            grant.kind === "on" &&
            (grant.op === "ChangesZone" || grant.op === "ChangesZoneAll"),
        ));
    if (
      c.buffs.some((b) => b.grants?.length) ||
      this.field.some((x) => x.def.rules.some(observesEntry)) ||
      this.effects.some((e) => observesEntry(e.r))
    )
      layers(this);
    if (c.def.chapters) this.lore(c);
    if (c.token || (from !== "Hand" && from !== "Stack")) this.seen(c);
    this.emit("ChangesZone", {
      card: c,
      player: c.ctrl,
      origin: from,
      destination: "Battlefield",
    });
  }
  // Leave a dead permanent's object intact for triggers. A zone change always
  // creates a fresh object, so returning a card cannot revive an old target.
  sacrifice(cards: Card[]) {
    const victims = cards.filter((c) => this.field.includes(c));
    for (const c of victims) {
      c.ctrl.sacrificedThisTurn.push(c);
      this.emit("Sacrificed", { card: c, player: c.ctrl });
    }
    this.die(victims);
  }
  die(cards: Card[], to: Zone = "Graveyard") {
    this.batch++;
    const observers = this.field.slice();
    for (const c of [...cards])
      if (this.field.includes(c)) this.move(c, to, c.owner, false, observers);
  }
  // CR 800.4a: remove owned objects without a zone change, end control
  // grants, then exile anything still controlled by the departing seats.
  private depart() {
    for (const p of this.players)
      if (p.lost && !p.observations.atElimination) {
        p.observations.atElimination = p.observations.finish(this, p);
        p.Library.length =
          p.Hand.length =
          p.Command.length =
          p.Graveyard.length =
          p.Exile.length =
            0;
      }
    // Phased-out permanents still leave with their owners (800.4a).
    this.phasedOut = this.phasedOut.filter((c) => !c.owner.lost);
    const removed = this.field.filter((c) => c.owner.lost);
    // Game.onPlayerLost and CR 800.4d. Surviving controllers can
    // observe a permanent leaving, including their stolen permanent's
    // own leave trigger. There is no destination and nothing died.
    const observers = this.field.filter((c) => !c.ctrl.lost);
    this.batch++;
    for (const card of removed)
      this.emit(
        "ChangesZone",
        { card, player: card.ctrl, origin: "Battlefield" },
        observers,
      );
    this.field = this.field.filter((c) => !c.owner.lost);
    this.pending = this.pending.filter((i) => !i.me.lost);
    this.delayed = this.delayed.filter((i) => !i.me.lost);
    this.stack = this.stack.filter((i) => {
      if (i.spell && i.host.owner.lost) return false;
      if (!i.me.lost) return true;
      if (i.spell && !i.host.token) this.move(i.host, "Exile");
      return false;
    });
    const previous = new Map(this.field.map((c) => [c, c.ctrl]));
    for (const c of [...this.field, ...this.phasedOut]) {
      c.buffs = c.buffs.filter((b) => !b.controller?.lost);
      if (c.control) c.control = c.control.filter((p) => !p.lost);
    }
    for (const c of this.phasedOut.slice()) {
      if (!c.ctrl.lost) continue;
      c.ctrl =
        c.buffs
          .slice()
          .reverse()
          .find((b) => b.controller)?.controller ??
        c.control?.at(-1) ??
        c.base;
      if (c.ctrl.lost) {
        this.phasedOut.splice(this.phasedOut.indexOf(c), 1);
        this.field.push(c);
      }
    }
    this.effects = this.effects.filter(
      // A delayed/command-zone trigger cannot be controlled by someone
      // who has left. Ordinary continuous effects retain their duration.
      (e) =>
        !(
          (e.r.kind === "on" || e.r.args.GainControl) &&
          (e.me ?? e.host.ctrl).lost
        ),
    );
    this.expire("state");
    layers(this);
    for (const c of this.field) {
      if (previous.get(c) !== c.ctrl) c.sick = true;
      if (
        previous.get(c) !== c.ctrl ||
        c.attacking?.lost ||
        c.blocking?.owner.lost
      ) {
        c.attacking = c.blocking = c.walker = undefined;
      }
    }
    for (const c of this.field)
      if (c.blocking && !c.blocking.attacking) c.blocking = undefined;
    for (const c of removed)
      for (const held of c.exiled)
        if (held.owner.Exile.includes(held)) this.move(held, "Battlefield");
    this.die(
      this.field.filter((c) => c.ctrl.lost),
      "Exile",
    );
    this.pending = this.pending.filter((i) => !i.me.lost);
    const successor = this.order()[0];
    if (this.monarch?.lost) this.monarch = successor;
    if (this.initiative?.lost) {
      this.initiative = undefined;
      if (successor) this.take(successor);
    }
  }
  state() {
    for (;;) {
      this.budget();
      if (this.effects.length || this.field.some((c) => c.buffs.length))
        this.expire("state");
      for (const c of this.field) {
        const cancel = Math.min(c.counters.P1P1 ?? 0, c.counters.M1M1 ?? 0);
        if (cancel) {
          c.counters.P1P1 -= cancel;
          c.counters.M1M1 -= cancel;
        }
        if (
          c.keys.length > 0 &&
          !c.ctrl.blessing &&
          c.has("Ascend") &&
          this.field.filter((x) => x.ctrl === c.ctrl).length >= 10
        )
          c.ctrl.blessing = true;
        if (
          c.keys.length > 0 &&
          !c.ctrl.enduringStory &&
          c.has("Storied") &&
          this.field.filter(
            (x) =>
              x.ctrl === c.ctrl &&
              (x.is("Artifact") || x.is("Legendary") || x.is("Saga")),
          ).length >= 3
        )
          c.ctrl.enduringStory = true;
      }
      for (const pl of this.players)
        if (
          pl.ringBearer &&
          (!this.field.includes(pl.ringBearer) || pl.ringBearer.ctrl !== pl)
        )
          pl.ringBearer = undefined;
      layers(this);
      for (let pi = 0; pi < this.players.length; pi++) {
        const p = this.players[pi];
        if (!p.lost) {
          let commander = false;
          if (p.damage.size)
            for (const v of p.damage.values())
              if (v >= 21) {
                commander = true;
                break;
              }
          const poisoned = p.poison >= 10;
          if (p.life <= 0 || commander || poisoned || p.failedDraw) {
            p.lost = true;
            p.observations.eliminatedBy = p.failedDraw
              ? "library"
              : commander
                ? "commander damage"
                : poisoned
                  ? "poison"
                  : "life";
          }
        }
      }
      if (
        this.players.length > 2 &&
        this.players.some((p) => p.lost && !p.observations.atElimination)
      ) {
        this.depart();
        continue;
      }
      let legends: Map<Seat, Set<string>> | undefined;
      let roles: Map<string, Card> | undefined;
      let orphaned: Card[] | undefined;
      const dead: Card[] = [];
      for (let fi = 0; fi < this.field.length; fi++) {
        const c = this.field[fi];
        // ControlGainEffect can expire after the original controller left.
        // Apply Game.onPlayerLost's exile rule when that controller would
        // regain the permanent, not while a survivor still controls it.
        if (this.players.length > 2 && c.ctrl.lost) {
          (orphaned ??= []).push(c);
          continue;
        }
        if (
          c.attached &&
          !this.field.includes(c.attached) &&
          !(
            c.attached.zone === "Graveyard" &&
            c.attached.owner.Graveyard.includes(c.attached) &&
            c.rules.some((r) => r.args.TgtZone === "Graveyard")
          )
        )
          c.attached = undefined;
        if (c.attachedPlayer?.lost) c.attachedPlayer = undefined;
        if (
          (c.creature &&
            (c.toughness <= 0 ||
              ((c.deadly || c.damage >= c.toughness) && this.destroy(c)))) ||
          (c.def.chapters &&
            c.counters.LORE >= c.def.chapters.length &&
            !this.stack.some((i) => i.host === c && i.chapter) &&
            !this.pending.some((i) => i.host === c && i.chapter)) ||
          (c.is("Aura") && !c.attached && !c.attachedPlayer) ||
          (c.is("Planeswalker") && !(c.counters.LOYALTY > 0))
        ) {
          dead.push(c);
          continue;
        }
        if (c.is("Aura") && c.is("Role") && c.attached) {
          roles ??= new Map();
          const roleKey = `${c.ctrl.id}:${c.attached.id}`;
          const prevRole = roles.get(roleKey);
          if (prevRole) dead.push(prevRole);
          roles.set(roleKey, c);
        }
        if (!c.is("Legendary")) continue;
        legends ??= new Map();
        let seen = legends.get(c.ctrl);
        if (!seen) {
          seen = new Set();
          legends.set(c.ctrl, seen);
        }
        if (seen.has(c.def.name)) dead.push(c);
        seen.add(c.def.name);
      }
      if (orphaned) {
        this.die(orphaned, "Exile");
        continue;
      }
      if (!dead.length) return;
      this.die(dead);
    }
  }
  stackTargets(r: Rule, ctx?: Context) {
    const types = r.lists.TargetType ?? ["Spell"];
    return this.stack
      .filter((i) =>
        types.some((raw) => {
          if (raw === "SpellAbility") return true;
          if (raw === "SpellAbility.singleTarget") {
            let total = 0;
            for (const [, grp] of i.announced ?? []) total += grp.length;
            return total === 1;
          }
          const [base, mod] = raw.split(".");
          if (mod === "YouCtrl" && ctx && i.me !== ctx.me) return false;
          if (mod === "OppCtrl" && ctx && i.me === ctx.me) return false;
          if (base === "SpellAbility") return true;
          const kind = i.spell
            ? "Spell"
            : i.rule?.args.AB && !i.trigger
              ? "Activated"
              : "Triggered";
          return base === kind;
        }),
      )
      .reverse();
  }
  legal(ctx: Context, r: Rule) {
    const options: (Card | Seat)[] =
      r.op === "Counter" ||
      r.op === "CopySpellAbility" ||
      r.op === "ChangeTargets"
        ? this.stackTargets(r, ctx).map((i) => i.host)
        : r.args.TgtZone === "Stack,Battlefield" ||
            r.args.TgtZone === "Battlefield,Stack"
          ? [
              ...this.field,
              ...this.stack.filter((i) => i.spell).map((i) => i.host),
            ]
          : r.args.Origin === "Graveyard" || r.args.TgtZone === "Graveyard"
            ? this.players.flatMap((p) => p.Graveyard)
            : [...this.field, ...this.players.filter((p) => !p.lost)];
    const reqCtrls = r.args.TargetsWithDefinedController
      ? this.recipients(ctx, r.args.TargetsWithDefinedController).filter(
          (x): x is Seat => x instanceof Seat,
        )
      : undefined;
    // The field cannot change during a legal-target query. Find restrictions
    // once instead of rescanning every copy's rules for every candidate.
    let restrictions: Continuous[] | undefined;
    const cantBeTargeted = (t: Card | Seat) => {
      const check = (host: Card, st: Rule, me: Seat, remembered?: Card[]) => {
        if (st.kind !== "static" || st.op !== "CantTarget" || st.blocked)
          return false;
        if (st.level > host.level) return false;
        const sctx: Context = { host, me, remembered, board: this };
        if (!condition(this, sctx, st)) return false;
        if (
          st.args.Activator &&
          !matchesPlayer(ctx.me, st.args.Activator, sctx, this)
        )
          return false;
        if (
          st.filters.ValidTarget &&
          !matches(t, st.filters.ValidTarget, sctx, this)
        )
          return false;
        if (
          st.args.ValidSA &&
          !matchesAbility(
            st.args.ValidSA,
            ctx.host,
            r,
            sctx,
            st.filters.ValidSA,
          )
        )
          return false;
        return true;
      };
      if (!restrictions) {
        restrictions = [];
        for (const host of this.field)
          for (const r of host.rules)
            if (r.op === "CantTarget") restrictions.push({ host, r });
        for (const e of this.effects)
          if (e.r.op === "CantTarget") restrictions.push(e);
      }
      for (const e of restrictions)
        if (check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered)) return true;
      return false;
    };
    return options.filter(
      (t) =>
        (!reqCtrls || (t instanceof Card && reqCtrls.includes(t.ctrl))) &&
        matches(t, r.filters.ValidTgts, ctx, this) &&
        !cantBeTargeted(t) &&
        (r.op === "Counter" ||
          r.op === "ChangeTargets" ||
          ((!(t instanceof Seat) ||
            (!t.shroud &&
              !t.protEverything &&
              (!t.hexproof || t === ctx.me))) &&
            (!(t instanceof Card) ||
              t.zone !== "Battlefield" ||
              (!t.protectsFrom(ctx.host) &&
                !t.has("Shroud") &&
                (t.ctrl === ctx.me || !t.has("Hexproof")))))),
    );
  }
  aim(item: Item, entwine = false): boolean {
    const r = item.rule;
    if (!r) return true;
    if (
      item.trigger?.args.OptionalDecider === "You" &&
      this.declineOptionalDraw?.(item, r)
    )
      return false;
    if (r.op === "Charm") {
      const options: { rule: Rule; ctx: Context }[] = [];
      for (const choice of r.choices) {
        if (
          (r.args.ChoiceRestriction === "ThisTurn" &&
            item.host.chosenTurn.has(choice)) ||
          (r.args.ChoiceRestriction === "ThisGame" &&
            item.host.chosenGame.has(choice))
        )
          continue;
        const sub: Item = {
          host: item.host,
          me: item.me,
          rule: choice,
          x: item.x,
          event: item.event,
          remembered: item.remembered,
        };
        if (!choice.blocked && this.aim(sub))
          options.push({ rule: choice, ctx: sub });
      }
      const n = entwine
        ? r.choices.length
        : amount(this, item, r.nums.CharmNum, 1);
      const minimum = entwine ? n : amount(this, item, r.nums.MinCharmNum, n);
      if (options.length < minimum) return false;
      const score = this.modeScore;
      if (score)
        options.sort((a, b) => score(b.rule, b.ctx) - score(a.rule, a.ctx));
      item.modes = options
        .slice(0, n)
        .sort((a, b) => r.choices.indexOf(a.rule) - r.choices.indexOf(b.rule));
    }
    const usedUnique = new Set<Card | Seat>();
    for (let part: Rule | undefined = r; part; part = part.next) {
      if (!part.filters.ValidTgts) continue;
      const options = this.legal(item, part).filter(
        (t) => part.args.TargetUnique !== "True" || !usedUnique.has(t),
      );
      const min = amount(this, item, part.nums.TargetMin, 1),
        max = amount(this, item, part.nums.TargetMax, 1);
      const picked: (Card | Seat)[] = [];
      const seenPlayers = new Set<Seat>();
      while (options.length && picked.length < max) {
        const t =
          this.choose(options, part, item) ??
          (picked.length < min && (item.trigger || item.chapter)
            ? options[0]
            : undefined);
        if (!t) break;
        picked.push(t);
        usedUnique.add(t);
        options.splice(options.indexOf(t), 1);
        if (part.args.TargetsForEachPlayer === "True" && t instanceof Card) {
          const ownerOrCtrl = t.zone === "Battlefield" ? t.ctrl : t.owner;
          seenPlayers.add(ownerOrCtrl);
          for (let j = options.length - 1; j >= 0; j--) {
            const o = options[j];
            if (
              o instanceof Card &&
              seenPlayers.has(o.zone === "Battlefield" ? o.ctrl : o.owner)
            )
              options.splice(j, 1);
          }
        }
      }
      if (picked.length < min) return false;
      (item.announced ??= new Map()).set(part, picked);
      if (
        part.op === "Counter" ||
        part.op === "ChangeTargets" ||
        part.op === "CopySpellAbility"
      ) {
        const entry = this.stackTargets(part, item).find(
          (i) => i.host === picked[0],
        );
        if (entry) (item.countered ??= new Map()).set(part, entry);
      }
      if (part === r) {
        item.targets = picked;
        item.target = picked[0];
      }
    }
    return true;
  }
  recheck(ctx: Context) {
    let total = 0,
      legal = 0;
    const check = (x: Context) => {
      for (const [r, targets] of x.announced ?? []) {
        total += targets.length;
        const options = this.legal(x, r),
          remaining = targets.filter(
            (t) =>
              options.includes(t) &&
              (!x.countered?.has(r) ||
                this.stack.includes(x.countered.get(r)!)),
          );
        legal += remaining.length;
        x.announced!.set(r, remaining);
        if (targets === x.targets) {
          x.targets = remaining;
          x.target = remaining[0];
        }
      }
    };
    check(ctx);
    for (const m of ctx.modes ?? []) check(m.ctx);
    return !total || legal > 0;
  }
  cycle(c: Card) {
    const p = c.ctrl,
      r = c.def.cycle;
    if (!r || r.blocked || !p.Hand.includes(c)) return false;
    const q = quote(this, p, c, r);
    if (!q) return false;
    this.pay(p, c, q);
    this.discard(c);
    this.stack.push({ host: c, me: p, rule: r, x: q.x });
    this.emit("Cycled", { card: c, player: p }, [...this.field, c]);
    return true;
  }
  unearth(c: Card) {
    const p = c.owner,
      r = c.def.unearth;
    if (
      !r ||
      !p.Graveyard.includes(c) ||
      p !== this.active ||
      this.stack.length ||
      !["Main1", "Main2"].includes(this.phase)
    )
      return false;
    const q = quote(this, p, c, r);
    if (!q) return false;
    this.pay(p, c, q);
    this.stack.push({ host: c, me: p, rule: r });
    return true;
  }
  turnUp(c: Card, free = false) {
    const f = c.front;
    if (
      !f ||
      (!f.morph && !c.manifested) ||
      !this.field.includes(c) ||
      f.types.includes("Instant") ||
      f.types.includes("Sorcery")
    )
      return false;
    if (!free) {
      const q =
        (f.morph ? quote(this, c.ctrl, c, f.morph) : undefined) ??
        (c.manifested && f.types.includes("Creature")
          ? quote(this, c.ctrl, c, undefined, undefined, false, f.cost)
          : undefined);
      if (!q) return false;
      this.pay(c.ctrl, c, q);
    }
    c.turnedUp = true;
    c.manifested = false;
    c.def = f;
    c.front = undefined;
    if (f.keywords.includes("Megamorph"))
      c.counters.P1P1 = (c.counters.P1P1 ?? 0) + 1;
    layers(this);
    this.emit("TurnFaceUp", { card: c, player: c.ctrl });
    return true;
  }
  playOther(c: Card, faceDown = false) {
    const front = c.def,
      back = faceDown ? front.faceDown : front.otherFace;
    if (!back || c.zone !== "Hand") return false;
    const view = new Card(+c.id, back, c.owner, c.zone);
    view.physical = c.physical;
    const index = c.owner.Hand.indexOf(c);
    if (index < 0) return false;
    c.owner.Hand[index] = view;
    if (!this.play(view)) {
      c.owner.Hand[index] = c;
      return false;
    }
    const item = this.stack.at(-1)!;
    item.host.front = front;
    item.host.adventure = front.mode === "Adventure";
    return true;
  }
  announce(item: Item) {
    this.stack.push(item);
    const targets = new Set<Card | Seat>();
    for (const ctx of [item, ...(item.modes ?? []).map((m) => m.ctx)])
      for (const [part, group] of ctx.announced ?? [])
        if (part.op !== "Counter" || ctx.countered?.get(part)?.spell)
          for (const t of group) targets.add(t);
    if (item.spell)
      this.emit(
        "SpellCast",
        { card: item.host, player: item.me, targets: [...targets] },
        [...this.field, item.host],
      );
    let crime = false;
    for (const victim of targets) {
      if (
        (victim instanceof Seat && victim !== item.me) ||
        (victim instanceof Card &&
          (victim.zone === "Battlefield" || victim.zone === "Stack"
            ? victim.ctrl !== item.me
            : victim.owner !== item.me))
      )
        crime = true;
      this.emit("BecomesTarget", { card: item.host, player: item.me, victim });
      if (
        victim instanceof Card &&
        victim.zone === "Battlefield" &&
        victim.ctrl !== item.me
      ) {
        const wards = [...(victim.def.wards ?? [])];
        for (const k of victim.keys)
          if (k.startsWith("Ward:")) {
            const w = compile("Name:W\nTypes:Artifact\nK:" + k).wards?.[0];
            if (w) wards.push(w);
          }
        for (const cost of wards)
          this.pending.push({
            host: victim,
            me: victim.ctrl,
            ward: { target: item, cost },
          });
      }
    }
    if (crime) this.emit("CommitCrime", { player: item.me, card: item.host });
  }
  play(c: Card, r?: Rule, free = false, effectCaster?: Seat, miracle?: Price) {
    const p = effectCaster ?? c.permission?.me ?? c.ctrl,
      spell = !r;
    if (
      this.stack.some((i) => i.spell && i.host.has("Split second")) &&
      (!r || (r.op !== "Mana" && r.op !== "ManaReflected"))
    )
      return false;
    const rule = r ?? c.rules.find((a) => a.args.SP);
    if (
      r &&
      (c.zone !== (r.args.ActivationZone ?? "Battlefield") ||
        !(c.zone === "Battlefield"
          ? this.field.includes(c)
          : c.zone !== "Stack" && p[c.zone].includes(c)) ||
        !r.args.AB ||
        !c.rules.includes(r) ||
        (r.args.ActivationLimit && c.used.has(r)) ||
        (r.args.Exhaust === "True" && c.exhausted.has(r)) ||
        ((r.price.isLoyalty ||
          r.args.Planeswalker ||
          r.args.SorcerySpeed === "True") &&
          !this.hasFlash(p, c, r) &&
          (this.active !== p ||
            this.stack.length ||
            (this.phase !== "Main1" && this.phase !== "Main2"))) ||
        (r.lists.ActivationPhases &&
          !r.lists.ActivationPhases.some((ph) => matchPhase(ph, this.phase))) ||
        (r.args.ActivationFirstCombat === "True" &&
          this.active.combatsThisTurn > 1) ||
        (r.op === "Level" && r.level !== c.level + 1) ||
        !condition(this, { host: c, me: p }, r) ||
        cantBeActivated(this, p, c, r))
    )
      return false;
    if (
      spell &&
      (!(effectCaster
        ? c.zone !== "Battlefield" &&
          c.zone !== "Stack" &&
          c.owner[c.zone].includes(c)
        : p.Command.includes(c) ||
          (c.zone === "Hand" &&
            (c.warpTurn === undefined || p.stats.t >= c.warpTurn) &&
            p.Hand.includes(c)) ||
          this.available(p).includes(c)) ||
        c.is("Land") ||
        c.def.missing.includes("script missing") ||
        this.cantBeCast(p, c))
    )
      return false;
    const grant = spell && !effectCaster ? this.mayPlayGrant(p, c) : undefined;
    if (
      spell &&
      !free &&
      (c.playFree || grant?.r.args.MayPlayWithoutManaCost === "True")
    )
      free = true;
    const grantAlt =
      spell && !free
        ? (miracle ??
          c.playAltCost ??
          (grant?.r.args.MayPlayAltManaCost === "PayLife<ConvertedManaCost>"
            ? {
                ...c.def.cost,
                mana: { generic: 0, pips: [] },
                x: 0,
                life: c.def.mv,
                noCost: false,
                invalid: false,
              }
            : grant?.r.args.MayPlayAltManaCost
              ? grant.r.price
              : undefined))
        : undefined;
    const prevIgnoreColors = c.ignoreColors,
      prevIgnoreColorOnly = c.ignoreColorOnly;
    if (grant?.r.args.MayPlayIgnoreType === "True") c.ignoreColors = true;
    else if (grant?.r.args.MayPlayIgnoreColor === "True")
      c.ignoreColorOnly = true;
    const restoreIgnore = () => {
      c.ignoreColors = prevIgnoreColors;
      c.ignoreColorOnly = prevIgnoreColorOnly;
    };
    const item: Item = { host: c, me: p, rule, spell };
    let kicked = 0,
      evoked = false,
      offspring = false,
      buyback = false,
      dashed = false,
      warped = false,
      converted = false;
    let q =
      spell && !miracle && c.def.entwine
        ? quote(this, p, c, r, c.def.entwine, free)
        : undefined;
    if (q) {
      item.x = q.x;
      if (!this.aim(item, true)) q = undefined;
    }
    if (!q) {
      if (spell && !free && !miracle && c.def.overload) {
        const overload = c.def.overload,
          eligible = this.field.filter((x) =>
            matches(x, overload.rule.filters.Defined, item),
          );
        const friendly = eligible.filter((x) => x.ctrl === p).length;
        const beneficial =
          ["Pump", "Untap", "PutCounter"].includes(overload.rule.op) &&
          !overload.rule.args.IsCurse &&
          amount(this, item, overload.rule.nums.NumAtt) >= 0 &&
          amount(this, item, overload.rule.nums.NumDef) >= 0;
        const advantage =
          (eligible.length - 2 * friendly) * (beneficial ? -1 : 1);
        if (
          advantage > 1 ||
          (advantage > 0 && !this.legal(item, rule!).length)
        ) {
          q = quote(this, p, c, undefined, undefined, false, overload.price);
          if (q) item.rule = overload.rule;
        }
      }
      const alt =
        spell && !free && c.zone !== "Graveyard"
          ? c.rules.find(
              (a) =>
                a.op === "AlternativeCost" &&
                condition(this, item, a) &&
                !a.price.invalid,
            )
          : undefined;
      const grantExtra =
        spell && !free && grant?.r.args.RaiseCost ? grant.r.price : undefined;
      if (
        !q &&
        spell &&
        c.zone === "Graveyard" &&
        c.discardedThisTurn &&
        c.def.mayhem
      )
        q = quote(this, p, c, r, grantExtra, free, c.def.mayhem);
      if (!q && spell && c.def.altAdditional) {
        const [a1, a2] = c.def.altAdditional;
        const first = a1.sacrifice || a1.discard ? a2 : a1;
        const second = first === a1 ? a2 : a1;
        q =
          quote(this, p, c, r, first, free, grantAlt) ??
          quote(this, p, c, r, second, free, grantAlt);
      } else {
        if (!q && grantAlt)
          q = quote(this, p, c, r, grantExtra, false, grantAlt);
        // An immediate play cannot fall back to the printed cost.
        if (!q && miracle) return false;
        if (!q && alt?.price.exile?.hand) q = quote(this, p, c, r, grantExtra);
        if (!q && alt) q = quote(this, p, c, r, grantExtra, false, alt.price);
        q ??= quote(this, p, c, r, grantExtra, free);
      }
      if (
        !q &&
        spell &&
        !free &&
        c.def.spectacle &&
        c.zone !== "Graveyard" &&
        this.opponents(p).some((o) => o.lifeLostThisTurn > 0)
      )
        q = quote(this, p, c, r, undefined, false, c.def.spectacle);
      if (
        !q &&
        spell &&
        !free &&
        c.def.surge &&
        c.zone !== "Graveyard" &&
        p.castThisTurn.length > 0
      )
        q = quote(this, p, c, r, undefined, false, c.def.surge);
      if (!q && spell && !free && c.def.webSlinging && c.zone !== "Graveyard")
        q = quote(this, p, c, r, undefined, false, c.def.webSlinging);
      if (!q && spell && !free && c.def.warp && c.zone === "Hand") {
        q = quote(this, p, c, r, undefined, false, c.def.warp);
        warped = !!q;
      }
      if (!q && spell && !free && c.def.dash && c.zone === "Hand") {
        q = quote(this, p, c, r, undefined, false, c.def.dash);
        dashed = !!q;
      }
      if (
        !q &&
        spell &&
        !free &&
        c.def.moreThanMeets &&
        c.zone !== "Graveyard"
      ) {
        q = quote(this, p, c, r, undefined, false, c.def.moreThanMeets);
        converted = !!q;
      }
      if (!q && spell && !free && c.def.evoke && c.zone !== "Graveyard") {
        q = quote(this, p, c, r, undefined, false, c.def.evoke);
        evoked = !!q;
      }
      const base = q;
      if (q && spell && c.def.buyback && !free) {
        const raised = quote(this, p, c, r, c.def.buyback, false, q.price);
        if (raised) {
          q = raised;
          buyback = true;
        }
      }
      if (q && spell && c.def.offspring && !evoked && !warped) {
        const raised = quote(this, p, c, r, c.def.offspring, free, q.price);
        if (raised) {
          q = raised;
          offspring = true;
        }
      }
      const kReq = c.def.needsToPlayKicked;
      const canPayKicker =
        !c.def.kicker ||
        this.cardUse !== "forge" ||
        this.players.length <= 2 ||
        ((!kReq ||
          (kReq === "WillAttack"
            ? this.active !== p ||
              (c.creature && !c.has("Defender") && c.has("Haste"))
            : this.field.some((x) =>
                matches(x, kReq, { host: c, me: p }, this),
              ))) &&
          (!c.def.needsToPlayKickedVar ||
            compare(
              amount(this, { host: c, me: p }, c.def.needsToPlayKickedVar.left),
              [
                c.def.needsToPlayKickedVar.op,
                amount(
                  this,
                  { host: c, me: p },
                  c.def.needsToPlayKickedVar.right,
                ),
              ],
            )));
      if (q && spell && c.def.kicker && !evoked && canPayKicker) {
        const k = c.def.kicker;
        const limit =
          c.has("Multikicker") && (k.mana.generic || k.mana.pips.length)
            ? 64
            : 1;
        for (let n = 1; n <= limit; n++) {
          const extra = {
            ...k,
            mana: {
              ...k.mana,
              generic: k.mana.generic * n,
              pips: Array(n).fill(k.mana.pips).flat(),
            },
          };
          const raised = quote(this, p, c, r, extra, free, q.price);
          if (!raised) break;
          q = raised;
          kicked = n;
        }
      }
      if (!q) {
        const hasTargetReduce = (card: Card) =>
          card.rules.some(
            (st) =>
              st.kind === "static" &&
              st.op === "ReduceCost" &&
              !st.blocked &&
              st.level <= card.level &&
              !!st.args.ValidTarget,
          );
        if (
          (this.field.some(hasTargetReduce) ||
            this.effects.some(
              (e) =>
                e.r.kind === "static" &&
                e.r.op === "ReduceCost" &&
                !e.r.blocked &&
                !!e.r.args.ValidTarget,
            ) ||
            hasTargetReduce(c)) &&
          this.aim(item)
        ) {
          const allTargets = [...(item.announced?.values() ?? [])].flat();
          if (allTargets.length)
            q = quote(
              this,
              p,
              c,
              r,
              grantExtra,
              free,
              grantAlt,
              undefined,
              false,
              allTargets,
            );
        }
        if (!q) {
          restoreIgnore();
          return false;
        }
      } else {
        item.x = q.x;
        item.kicked = kicked;
        if (!this.aim(item)) {
          if (!kicked || !base) {
            restoreIgnore();
            return false;
          }
          q = base;
          item.kicked = kicked = 0;
          item.x = q.x;
          item.announced = undefined;
          item.countered = undefined;
          if (!this.aim(item)) {
            restoreIgnore();
            return false;
          }
        }
        const allTargets = [...(item.announced?.values() ?? [])].flat();
        if (allTargets.length) {
          const hasTargetCostMod = (card: Card) =>
            card.rules.some(
              (st) =>
                st.kind === "static" &&
                (st.op === "RaiseCost" || st.op === "ReduceCost") &&
                !st.blocked &&
                st.level <= card.level &&
                !!st.args.ValidTarget,
            );
          if (
            this.field.some(hasTargetCostMod) ||
            this.effects.some(
              (e) =>
                e.r.kind === "static" &&
                (e.r.op === "RaiseCost" || e.r.op === "ReduceCost") &&
                !e.r.blocked &&
                !!e.r.args.ValidTarget,
            ) ||
            hasTargetCostMod(c)
          ) {
            q = quote(
              this,
              p,
              c,
              r,
              q.extra,
              free,
              q.alternative,
              undefined,
              false,
              allTargets,
            );
            if (!q) {
              restoreIgnore();
              return false;
            }
          }
        }
      }
    }
    restoreIgnore();
    if (!q) return false;
    const { x } = q;
    item.x = x;
    item.sacrificed = q.victims[0] ?? (q.price.sac ? c : undefined);
    item.tappedHelper = q.helpers[0];
    let uncounterable = false;
    let manaFromTreasure = false;
    const manaSources = new Set<Card>();
    const spent: { host: Card; trigger: Rule }[] = [];
    if (spell)
      for (const tap of q.pay.taps) {
        const source = this.field.find((v) => v.id === tap.card);
        if (!source) continue;
        manaSources.add(source);
        if (source.is("Treasure")) manaFromTreasure = true;
        for (const mana of source.rules) {
          if (
            !mana.args.AddsNoCounter ||
            !matches(c, mana.filters.RestrictValid, { host: source, me: p })
          )
            continue;
          if (
            mana.args.AddsNoCounter === "True" ||
            c.is("Instant") ||
            c.is("Sorcery")
          )
            uncounterable = true;
        }
        const trigger = source.rules.find((r) => r.whenSpent)?.whenSpent;
        if (trigger?.run) spent.push({ host: source, trigger });
      }
    // CR 601.2a precedes payment. Sacrificing the source of an exile
    // permission cannot return the spell as it is being cast.
    const fromExile =
      spell && c.zone === "Exile" ? this.move(c, "Stack") : undefined;
    this.pay(p, c, q);
    if (spell) {
      if (c.zone === "Command") {
        c.casts++;
        p.commandCasts++;
      }
      if (!effectCaster) this.consumeGrant(p, c);
      item.host = fromExile ?? this.move(c, "Stack")!;
      item.host.ctrl = p;
      item.host.x = x;
      item.host.kicked = kicked;
      item.host.evoked = evoked;
      item.host.offspring = offspring;
      item.host.buyback = buyback;
      item.host.dashed = dashed;
      item.host.warped = warped;
      item.host.converted = converted;
      item.host.mainCast =
        p === this.active && ["Main1", "Main2"].includes(this.phase);
      item.host.flashback =
        (!effectCaster &&
          c.zone === "Graveyard" &&
          (!!c.def.flashback || c.tempFlashback)) ||
        grant?.r.args.ReplaceGraveyard === "Exile";
      item.host.manaSpent = q.manaSpent;
      item.host.manaFromTreasure = manaFromTreasure;
      item.host.manaSources = manaSources;
      item.host.uncounterable = uncounterable;
      item.host.mayPlayHost = grant?.host;
      for (const { host, trigger } of spent)
        if (matches(item.host, trigger.filters.ValidCard, { host, me: p }))
          this.pending.push({
            host,
            me: p,
            rule: trigger.run,
            trigger,
            event: { card: item.host, player: p },
          });
      const stackMods = (
        host: Card,
        mod: Rule,
        me: Seat,
        remembered?: Card[],
      ) => {
        if (
          mod.args.AffectedZone === "Stack" &&
          mod.lists.AddKeyword &&
          !mod.blocked &&
          mod.level <= host.level &&
          condition(this, { host, me, remembered }, mod) &&
          (!mod.filters.Affected ||
            matches(item.host, mod.filters.Affected, { host, me, remembered }))
        )
          item.host.keys = item.host.keys.concat(mod.lists.AddKeyword);
      };
      for (const host of this.field)
        for (const mod of host.rules) stackMods(host, mod, host.ctrl);
      for (const e of this.effects)
        stackMods(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
      const priorSpells = this.players.reduce(
        (s, pl) => s + pl.castThisTurn.length,
        0,
      );
      if (item.host.has("Cascade"))
        this.pending.push({ host: item.host, me: p, cascade: true });
      if (item.host.has("Storm") && priorSpells > 0)
        this.pending.push({
          host: item.host,
          me: p,
          storm: { original: item, count: priorSpells },
        });
      const casKw = item.host.keys.find((k) => k.startsWith("Casualty:"));
      if (casKw) {
        const reqPow = Number(casKw.slice(9));
        const myCreatures = this.field.filter(
          (x) => x.ctrl === p && x.creature,
        );
        const fodder = myCreatures
          .filter(
            (x) => x.power >= reqPow && (x.token || myCreatures.length >= 2),
          )
          .sort(
            (a, b) => sacrificeCost(a, item.host) - sacrificeCost(b, item.host),
          )[0];
        if (fodder) {
          this.sacrifice([fodder]);
          this.pending.push({
            host: item.host,
            me: p,
            storm: { original: item, count: 1 },
          });
        }
      }
      p.castThisTurn.push(item.host);
      p.observations.lastCast = this.turn;
      if (c.commander) p.observations.commanderTurn ??= p.stats.t;
      p.stats.cast.push([p.stats.t, c.def.printedName ?? c.def.name]);
    } else {
      c.used.add(r!);
      if (r!.args.Exhaust === "True") c.exhausted.add(r!);
      if (!this.activated.has(r!)) this.activated.set(r!, new Map());
      const counts = this.activated.get(r!)!;
      counts.set(c.physical, (counts.get(c.physical) ?? 0) + 1);
      this.emit("AbilityCast", {
        card: c,
        player: p,
        ability: r,
        exhaust: r!.args.Exhaust === "True",
      });
    }
    if (r?.op === "Mana" && !r.price.isLoyalty) {
      this.effect(item, r);
      if (r.price.tap)
        this.emit("TapsForMana", {
          card: c,
          player: p,
          skipStaticMana: false,
          produced: r.produce[0],
        });
    } else this.announce(item);
    this.trace?.(
      p.id +
        " " +
        (r?.op ?? "cast") +
        " " +
        c.def.name +
        " -> " +
        (item.target instanceof Card
          ? item.target.def.name
          : (item.target?.id ?? "")),
    );
    return true;
  }
  pay(p: Seat, c: Card, q: NonNullable<ReturnType<typeof quote>>) {
    const { pay, price, victims, discard } = q;
    if (p === this.active) p.observations.spent += q.manaSpent;

    for (const tap of pay.taps) {
      const source = this.field.find((c) => c.id === tap.card)!;
      if (
        !tap.sacrifice ||
        !source.rules.some(
          (r) => r.op === "Mana" && r.price.sac && !r.price.tap,
        )
      ) {
        source.tapped = true;
        this.emit("Taps", { card: source, player: p });
        this.emit("TapsForMana", {
          card: source,
          player: p,
          skipStaticMana: true,
        });
      }
      const bonus = source.rules.find(
        (r) => r.op === "Mana" && r.args.AB && r.next?.op === "GainLife",
      );
      if (
        bonus?.next &&
        !source.def.basicMana &&
        !source.rules.some(
          (r) =>
            r !== bonus &&
            r.args.AB &&
            (r.op === "Mana" || r.op === "ManaReflected"),
        )
      )
        this.effect({ me: p, host: source }, bonus.next);
      if (tap.sacrifice) this.sacrifice([source]);
    }
    p.pool = pay.pool;
    const paidLife = pay.life + price.life;
    if (paidLife > 0) this.loseLife(p, paidLife);
    if (price.energy) p.energy = Math.max(0, p.energy - price.energy);
    if (price.tap) {
      c.tapped = true;
      this.emit("Taps", { card: c, player: p });
    }
    if (price.sac) this.sacrifice([c]);
    if (price.returnSelf && this.field.includes(c)) this.move(c, "Hand");
    if (price.exileSelf && this.field.includes(c)) this.move(c, "Exile");

    if (price.loyalty) c.counters.LOYALTY += price.loyalty;
    if (price.counter) {
      if (price.counter.delta < 0)
        this.removeCounters(c, price.counter.name, -price.counter.delta);
      else if (price.counter.delta > 0) {
        c.counters[price.counter.name] =
          (c.counters[price.counter.name] ?? 0) + price.counter.delta;
        if (KEYWORD_COUNTERS.has(price.counter.name)) c.hasKwCounter = true;
        else if (EXTRA_PT_COUNTERS.has(price.counter.name))
          c.hasExtraPtCounter = true;
      }
    }
    if (price.removeAnyCounter) {
      let left = price.removeAnyCounter.count;
      const { name: cname, filter: cfilter, self } = price.removeAnyCounter;
      const cands = self
        ? [c]
        : this.field.filter(
            (perm) =>
              perm.ctrl === p &&
              (!cfilter || matches(perm, cfilter, { host: c, me: p }, this)),
          );
      for (const perm of cands) {
        if (left <= 0) break;
        if (cname) {
          const have = perm.counters[cname] ?? 0;
          if (have > 0) {
            const take = Math.min(have, left);
            this.removeCounters(perm, cname, take);
            left -= take;
          }
        } else {
          for (const k of Object.keys(perm.counters)) {
            if (left <= 0) break;
            const have = perm.counters[k] ?? 0;
            if (have > 0) {
              const take = Math.min(have, left);
              this.removeCounters(perm, k, take);
              left -= take;
            }
          }
        }
      }
    }
    for (const helper of q.helpers) {
      helper.tapped = true;
      if (price.crew) {
        if (price.isSaddle) c.saddledByThisTurn.add(helper);
        else c.crewedByThisTurn.add(helper);
      }
      this.emit("Taps", { card: helper, player: p });
    }
    if (price.discardSelf) this.discard(c);
    if (price.discardHand)
      for (const hc of p.Hand.slice()) if (hc !== c) this.discard(hc);
    for (const x of q.exile) this.move(x, "Exile");
    for (const x of discard) this.discard(x);
    for (const x of q.returned)
      if (this.field.includes(x)) this.move(x, "Hand");
    if (victims.length) this.sacrifice(victims);
  }
  priority() {
    let priority = this.stack.at(-1)?.me ?? this.active;
    for (;;) {
      this.state();
      this.check?.();
      let living = 0;
      for (let i = 0; i < this.players.length; i++)
        if (!this.players[i].lost && ++living === 2) break;
      if (living < 2) return;
      if (!this.pending.length && !this.stack.length) return;
      const pending = this.pending.splice(0);
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[(this.active.id + i) % this.players.length];
        if (p.lost) continue;
        for (const item of pending)
          if (item.me === p && this.aim(item)) this.announce(item);
      }
      if (this.pending.length) continue;
      if (!this.stack.length) return;
      if (pending.length) priority = this.active;
      if (this.respond?.(this.stack.at(-1)!, priority)) {
        priority = this.stack.at(-1)?.me ?? this.active;
        continue;
      }
      priority = this.active;
      const item = this.stack.pop()!,
        { host, rule, spell, target } = item;
      if (item.ward) {
        const { target, cost } = item.ward,
          index = this.stack.indexOf(target);
        if (index >= 0) {
          const q = quote(this, target.me, target.host, cost);
          if (q) this.pay(target.me, target.host, q);
          else if (!this.cantBeCountered(target, host)) {
            this.stack.splice(index, 1);
            if (target.spell) this.move(target.host, "Graveyard");
          }
        }
        continue;
      }
      if (item.radiation) {
        // InternalRadiationEffect reads the current count on resolution.
        const p = item.me;
        this.batch++;
        const n = this.mill([p], p.rad).filter((c) => !c.is("Land")).length;
        if (
          this.field.some((c) =>
            c.rules.some(
              (r) =>
                r.op === "GainLifeRadiation" &&
                matchesPlayer(
                  p,
                  r.args.ValidPlayer,
                  { host: c, me: c.ctrl },
                  this,
                ) &&
                condition(this, { host: c, me: c.ctrl }, r),
            ),
          )
        )
          this.gain(p, n);
        else this.loseLife(p, n);
        p.rad = Math.max(0, p.rad - n);
        continue;
      }
      if (item.persist) {
        const x = item.persist;
        if (x.owner.Graveyard.includes(x)) {
          const next = this.move(x, "Battlefield");
          if (next) this.addCounter(next, "M1M1", 1, x.owner);
        }
        continue;
      }
      if (item.undying) {
        const x = item.undying;
        if (x.owner.Graveyard.includes(x)) {
          const next = this.move(x, "Battlefield");
          if (next) this.addCounter(next, "P1P1", 1, x.owner);
        }
        continue;
      }
      if (item.upkeepSacrifices) {
        this.sacrifice(item.upkeepSacrifices.filter((c) => c.ctrl === item.me));
        continue;
      }
      if (item.evoke) {
        this.sacrifice([host]);
        continue;
      }
      if (item.offspring) {
        const def = { ...host.def, power: 1, toughness: 1 };
        const tok = this.card(def, item.me, "Battlefield");
        tok.token = true;
        this.enter(tok);
        continue;
      }
      if (item.earthbendReturn) {
        const x = item.earthbendReturn;
        if (
          (x.zone === "Graveyard" && x.owner.Graveyard.includes(x)) ||
          (x.zone === "Exile" && x.owner.Exile.includes(x))
        )
          this.move(x, "Battlefield", item.me, true);
        continue;
      }
      if (item.storm) {
        const { original, count } = item.storm;
        for (let i = 0; i < count; i++) {
          this.budget();
          const copy = this.card(original.host.def, item.me, "Stack");
          copy.token = true;
          copy.x = original.host.x;
          const dup: Item = {
            ...original,
            host: copy,
            me: item.me,
            announced: new Map(original.announced),
            modes: original.modes?.map((m) => ({
              ...m,
              ctx: {
                ...m.ctx,
                host: copy,
                me: item.me,
                announced: new Map(m.ctx.announced),
              },
            })),
          };
          if (dup.rule?.filters.ValidTgts) {
            const retarget: Item = {
              ...dup,
              announced: undefined,
              countered: undefined,
            };
            if (this.aim(retarget)) Object.assign(dup, retarget);
          }
          this.stack.push(dup);
          this.emit("SpellCopy", { card: copy, player: item.me });
        }
        continue;
      }
      if (item.miracle) {
        const playable =
          !(host.is("Instant") || host.is("Sorcery")) ||
          host.rules.some((r) => r.args.SP && !r.blocked);
        if (playable && item.me.Hand.includes(host))
          this.play(host, undefined, false, item.me, item.miracle);
        continue;
      }
      if (item.madness) {
        if (host.owner.Exile.includes(host)) {
          const prevAlt = host.playAltCost;
          host.playAltCost = item.madness;
          const cast = this.play(host, undefined, false, item.me);
          host.playAltCost = prevAlt;
          if (!cast && host.owner.Exile.includes(host))
            this.move(host, "Graveyard");
        }
        continue;
      }
      if (item.echo) {
        if (this.field.includes(host) && host.echoPending) {
          host.echoPending = false;
          const q = quote(
            this,
            item.me,
            host,
            undefined,
            undefined,
            false,
            item.echo,
          );
          if (q) this.pay(item.me, host, q);
          else this.sacrifice([host]);
        }
        continue;
      }
      if (item.cumulativeUpkeep) {
        if (this.field.includes(host)) {
          this.addCounter(host, "AGE", 1, item.me);
          const n = host.counters.AGE ?? 1;
          const base = item.cumulativeUpkeep;
          const scaled = {
            ...base,
            mana: {
              generic: base.mana.generic * n,
              pips: Array(n).fill(base.mana.pips).flat(),
            },
            life: base.life * n,
            counter: base.counter
              ? { name: base.counter.name, delta: base.counter.delta * n }
              : undefined,
          };
          const q =
            n <= 4
              ? quote(
                  this,
                  item.me,
                  host,
                  undefined,
                  undefined,
                  false,
                  scaled,
                  undefined,
                  true,
                )
              : undefined;
          if (q) this.pay(item.me, host, q);
          else this.sacrifice([host]);
        }
        continue;
      }
      if (item.hideaway) {
        const top = item.me.Library.slice(-item.hideaway).reverse();
        const pick = top.sort((a, b) => b.def.mv - a.def.mv).shift();
        if (pick) host.hidden = this.move(pick, "Exile");
        this.shuffle(top);
        for (const c of top) this.bottom(c);
        continue;
      }
      if (item.partner) {
        const library = item.me.Library;
        const found = library.find((x) => x.def.name === item.partner);
        if (found) {
          this.move(found, "Hand");
          this.shuffle(library);
        }
        continue;
      }
      if (item.cascade) {
        const p = item.me,
          exiled: Card[] = [];
        while (p.Library.length) {
          // CardFactoryUtil implements cascade as sequential DigUntil.
          // Each exile has its own ChangesZoneAll event, even on a miss.
          this.batch++;
          const c = this.move(p.Library.at(-1)!, "Exile")!;
          if (!c.is("Land") && c.def.mv < host.def.mv) {
            c.playUntil = p.stats.t;
            if (!this.play(c, undefined, true)) exiled.push(c);
            break;
          }
          exiled.push(c);
        }
        this.shuffle(exiled);
        for (const c of exiled) this.bottom(c);
        continue;
      }
      // Trigger checks evolve again on resolution. A previous trigger
      // might already have made the host as large as the entrant.
      const evolve = item.trigger?.args.EvolveCheck === "True";
      const entrant = item.event?.card;
      const ok =
        (!evolve ||
          (entrant &&
            this.field.includes(host) &&
            (entrant.power > host.power ||
              entrant.toughness > host.toughness))) &&
        this.recheck(item) &&
        (!item.trigger ||
          item.trigger.args.NoResolvingCheck === "True" ||
          condition(this, item, item.trigger));
      if (spell && ok && !host.is("Instant") && !host.is("Sorcery")) {
        this.move(
          host,
          "Battlefield",
          item.me,
          false,
          undefined,
          target instanceof Card || (target instanceof Seat && host.is("Aura"))
            ? target
            : undefined,
        );
      } else {
        if (
          ok &&
          spell &&
          host.has("Ascend") &&
          this.field.filter((c) => c.ctrl === item.me).length >= 10
        )
          item.me.blessing = true;
        if (ok && rule) {
          if (item.trigger && rule.args.AB && rule.args.Cost) {
            const q = quote(
              this,
              item.me,
              host,
              rule,
              undefined,
              false,
              undefined,
              undefined,
              false,
              undefined,
              item.event,
            );
            if (!q || (q.price.tap && !this.field.includes(host))) continue;
            item.sacrificed = q.victims[0] ?? (q.price.sac ? host : undefined);
            item.x = q.x;
            this.pay(item.me, host, q);
          }
          const before = host.counters.P1P1 ?? 0;
          this.effect(item, rule);
          // Card.addCounter fires Evolved only for counters actually placed.
          if (evolve && host.counters.P1P1 > before)
            this.emit("Evolved", { card: host, player: item.me });
        }
        if (spell) {
          const movedAlready =
            !host.token &&
            [
              ...host.owner.Library,
              ...host.owner.Exile,
              ...host.owner.Hand,
              ...host.owner.Graveyard,
              ...this.field,
            ].some((x) => x.physical === host.physical);
          if (movedAlready) {
            // Spell already moved itself (e.g. Ever After, Green Sun's Zenith).
          } else if (ok && host.buyback) this.move(host, "Hand");
          else if (ok && host.has("Rebound") && host.castFrom === "Hand") {
            const ex = this.move(host, "Exile");
            if (ex) ex.rebound = true;
          } else if (ok && host.adventure) {
            const next = this.move(host, "Exile");
            if (next) next.playUntil = Infinity;
          } else this.move(host, "Graveyard");
        }
      }
    }
  }
  bottom(c: Card, position = -1) {
    const next = c.zone === "Library" ? c : this.move(c, "Library");
    if (!next || next.zone !== "Library") return;
    const list = next.owner.Library,
      i = list.indexOf(next);
    if (i < 0) return;
    list.splice(i, 1);
    list.splice(
      position < 0 ? 0 : Math.max(0, list.length - position),
      0,
      next,
    );
  }
  recipients(ctx: Context, defined?: string): (Seat | Card)[] {
    const { host, me, target, event } = ctx;
    switch (defined) {
      case "You":
        return [me];
      case "Player":
        return this.players.length > 2
          ? this.order()
          : this.players.filter((p) => !p.lost);
      case "Opponent.IsCorrupted":
      case "Player.Opponent+IsCorrupted":
        return this.order().filter((p) => p !== me && p.corrupted);
      case "Player.Other":
      case "Player.Opponent":
      case "Opponent":
        return this.players.length > 2
          ? this.order().filter((p) => p !== me)
          : this.opponents(me);
      case "Self":
      case "Parent":
        return [host];
      case "Player.IsRemembered":
        return (
          ctx.rememberedPlayers ??
          (ctx.rememberedPlayer ? [ctx.rememberedPlayer] : [])
        );
      case "ReplacedCard":
        return [ctx.replaced ?? host];
      case "TriggeredActivator":
        return event?.player ? [event.player] : [];
      case "Equipped":
      case "Enchanted":
      case "Attached":
        return host.attached
          ? [host.attached]
          : host.attachedPlayer && !host.attachedPlayer.lost
            ? [host.attachedPlayer]
            : [];
      case "Player.EnchantedBy":
      case "EnchantedPlayer":
        return host.attachedPlayer && !host.attachedPlayer.lost
          ? [host.attachedPlayer]
          : [];
      case "ChosenPlayer":
        return host.chosenPlayer && !host.chosenPlayer.lost
          ? [host.chosenPlayer]
          : [];
      case "TriggeredAttackedTarget":
        return event?.defenders ?? [];
      case "TriggeredDefender":
        return event?.victim ? [event.victim] : [];
      case "DefendingPlayer":
      case "TriggeredDefendingPlayer":
        if (event?.defendingPlayer) return [event.defendingPlayer];
        if (host.attacking) return [host.attacking];
        return event?.victim instanceof Seat
          ? [event.victim]
          : event?.victim
            ? [event.victim.ctrl]
            : [];
      case "Sacrificed":
        return ctx.sacrificed ? [ctx.sacrificed] : [];
      case "RememberedController":
        return [...new Set(ctx.remembered?.map((c) => c.ctrl))];
      case "OppNonRememberedController": {
        const excl = new Set(ctx.remembered?.map((c) => c.ctrl));
        return (
          this.players.length > 2
            ? this.order().filter((p) => p !== me)
            : this.opponents(me)
        ).filter((p) => !excl.has(p));
      }
      case "DelayTriggerRemembered":
        return ctx.rememberedPlayer
          ? [ctx.rememberedPlayer]
          : (ctx.remembered ?? []);
      case "ExiledWith":
        return (host.hidden ? [host.hidden] : host.linked).filter((c) =>
          c.owner.Exile.includes(c),
        );
      case "DelayTriggerRememberedLKI":
      case "RememberedLKI":
      case "RememberedCard":
      case "Remembered":
        if (ctx.rememberedPlayers?.length) return ctx.rememberedPlayers;
        return ctx.rememberedPlayer
          ? [ctx.rememberedPlayer]
          : ctx.remembered?.length
            ? ctx.remembered
            : host.remembered;
      case "Imprinted":
        return host.imprinted.slice();
      case "ImprintedController":
        return host.imprinted.length ? [host.imprinted.at(-1)!.ctrl] : [];
      case "ImprintedOwner":
        return host.imprinted.length ? [host.imprinted.at(-1)!.owner] : [];
      case "ChosenCard":
      case "ChosenCards":
        return host.chosenCards.slice();
      case "ChosenCardController":
        return host.chosenCards.length ? [host.chosenCards.at(-1)!.ctrl] : [];
      case "ChosenCardOwner":
        return host.chosenCards.length ? [host.chosenCards.at(-1)!.owner] : [];
      case "ThisTargetedPlayer":
        // AbilityUtils.getDefinedPlayers excludes targets inherited from a parent mode.
        if (!ctx.rule?.filters.ValidTgts) return [];
        return (ctx.targets ?? (target ? [target] : [])).filter(
          (x): x is Seat => x instanceof Seat && !x.lost,
        );
      case "ThisTargetedCard":
        return ctx.targets ?? (ctx.target ? [ctx.target] : []);
      case "TriggeredCardController":
      case "TriggeredSourceController":
        return [event?.card?.ctrl ?? me];
      case "AttackingPlayer":
      case "TriggeredAttackingPlayer":
      case "TriggeredPlayer":
      case "ReplacedPlayer":
        return event?.player ? [event.player] : [];
      case "TriggeredSourcesController & You":
        return [...new Set([...(event?.changed ?? []).map((c) => c.ctrl), me])];
      case "TriggeredTargets":
        return event?.targets ?? [];
      case "TriggeredTarget":
      case "TriggeredTargetLKICopy":
        return event?.victim ? [event.victim] : [];
      case "TriggeredNewCardLKICopy":
      case "TriggeredCard":
        return event?.after ? [event.after] : event?.card ? [event.card] : [];
      case "TriggeredCardLKICopy":
      case "TriggeredAttackerLKICopy":
      case "TriggeredSourceLKICopy":
        return event?.card ? [event.card] : [];
      case "TriggeredSpellAbility":
        return event?.card ? [event.card] : [];
      case "Targeted": {
        if (
          ctx.announced &&
          (ctx.announced.size > 1 || (!ctx.targets?.length && !target))
        ) {
          const out: (Card | Seat)[] = [];
          for (
            let part: Rule | undefined = ctx.rootRule;
            part;
            part = part.next
          ) {
            for (const t of ctx.announced.get(part) ?? [])
              if (!out.includes(t)) out.push(t);
          }
          if (out.length) return out;
        }
        return ctx.targets ?? (target ? [target] : []);
      }
      case "TargetedAndYou": {
        const list = [...(ctx.targets ?? (target ? [target] : []))];
        if (!list.includes(me)) list.push(me);
        return list;
      }
      case "ParentTarget":
        return ctx.parent ?? ctx.targets ?? (target ? [target] : []);
      case "TargetedController":
        return target instanceof Card ? [target.ctrl] : [];
      case "TargetedOwner":
        return target instanceof Card ? [target.owner] : [];
      case "TopOfLibrary":
        return me.Library.length ? [me.Library.at(-1)!] : [];
      default:
        return ctx.targets ?? (target ? [target] : []);
    }
  }
  private joinAttack(card: Card, ctx: Context, destination: string) {
    const target =
      destination === "TriggeredAttackedTarget"
        ? ctx.event?.defenders?.[0]
        : destination === "TriggeredDefender"
          ? ctx.event?.victim
          : undefined;
    const player =
      target instanceof Card
        ? target.ctrl
        : (target ??
          ctx.host.attacking ??
          this.attackDestination?.(card.ctrl) ??
          this.opponents(card.ctrl)[0]);
    if (!player || player.lost || player === card.ctrl) return;
    card.attacking = player;
    if (target instanceof Card) card.walker = target;
  }
  effect(ctx: Context, r: Rule) {
    this.budget();
    ctx.board = this;
    ctx.rootRule ??= r;
    ctx.rule = r;
    if (r === ctx.rootRule)
      ctx.host.resolvedCount.set(r, (ctx.host.resolvedCount.get(r) ?? 0) + 1);
    if (!condition(this, ctx, r)) {
      // Condition applies to the current effect, not an independent follow-up.
      if (
        !r.blocked &&
        r.next &&
        (r.args.Condition ||
          r.args.ConditionPresent ||
          r.args.ConditionCheckSVar ||
          r.args.ConditionPhases ||
          r.args.ConditionPlayerTurn)
      )
        this.branch(ctx, r.next);
      return;
    }
    this.batch++;
    this.trace?.(
      "resolve " +
        ctx.host.def.name +
        " " +
        r.op +
        " field " +
        this.field.length +
        " pending " +
        this.pending.length +
        " stack " +
        this.stack.length,
    );
    const { me, host, event } = ctx,
      { op, args: a, filters: f, lists: l } = r;
    const num = (key: string, d = 1) => {
      const result = amount(this, ctx, r.nums[key], d);
      if (!Number.isFinite(result)) throw new Limit("invalid amount");
      return result;
    };
    let runNext = true;
    if (
      f.RevealPayment &&
      me.Hand.some((c) => c !== host && matches(c, f.RevealPayment, ctx))
    ) {
      if (r.next) this.branch(ctx, r.next);
      return;
    }
    if (r.unlessMana || r.unlessPrice) {
      const payers = this.recipients(
        ctx,
        a.UnlessPayer ?? "TargetedController",
      ).filter((x): x is Seat => x instanceof Seat && !x.lost);
      const isSwitched = a.UnlessSwitched === "True";
      const resolveSubs = a.UnlessResolveSubs;
      const execSubsWhenPaid = !resolveSubs || resolveSubs === "WhenPaid";
      const execSubsWhenNotPaid = !resolveSubs || resolveSubs === "WhenNotPaid";
      const harmful =
        [
          "Sacrifice",
          "Discard",
          "LoseLife",
          "DealDamage",
          "Destroy",
          "Tap",
          "Counter",
          "Mill",
        ].includes(op) ||
        (op === "ChangeZone" &&
          a.Origin === "Battlefield" &&
          a.Destination !== "Battlefield");
      const costRule = r.unlessMana
        ? r.nums.UnlessCost === undefined
          ? r.unlessMana
          : {
              ...r.unlessMana,
              price: {
                ...r.unlessMana.price,
                mana: { generic: Math.max(0, num("UnlessCost")), pips: [] },
              },
            }
        : { ...r, price: r.unlessPrice! };
      let paid = false;
      for (const payer of payers) {
        const wantsToPay =
          payer === me ? (isSwitched ? true : harmful) : !isSwitched;
        if (!wantsToPay) continue;
        const pay = quote(this, payer, host, costRule);
        if (pay) {
          this.pay(payer, host, pay);
          paid = true;
          break;
        }
      }
      runNext = (paid && execSubsWhenPaid) || (!paid && execSubsWhenNotPaid);
      if (paid !== isSwitched) {
        if (runNext && r.next) this.branch(ctx, r.next);
        return;
      }
    }
    if (r.unlessExile) {
      const payment = me.Graveyard.slice()
        .sort((a, b) => a.def.mv - b.def.mv)
        .slice(0, r.unlessExile);
      if (payment.length < r.unlessExile) {
        if (r.next) this.branch(ctx, r.next);
        return;
      }
      for (const c of payment) this.move(c, "Exile");
      runNext = false;
    }
    const baseTargets = f.Defined
      ? this.field.filter((c) => matches(c, f.Defined, ctx))
      : f.ValidTgts || a.Defined
        ? this.recipients(ctx, a.Defined)
        : [];
    const targets = a.ThisDefinedAndTgts
      ? [...this.recipients(ctx, a.ThisDefinedAndTgts), ...baseTargets].filter(
          (x, i, arr) => arr.indexOf(x) === i,
        )
      : baseTargets;
    const players = targets.filter(
      (x): x is Seat => x instanceof Seat && !x.lost,
    );
    if (!players.length && !a.Defined && !f.ValidTgts) players.push(me);
    const targetPlayers =
      (f.ValidTgts || a.Defined) &&
      players.length &&
      (op === "DestroyAll" ||
        op === "DamageAll" ||
        op === "PutCounterAll" ||
        op === "RemoveCounterAll" ||
        op === "AnimateAll" ||
        op === "PumpAll" ||
        op === "TapAll" ||
        op === "TapOrUntap")
        ? players
        : undefined;
    const cards =
      f.ValidCards || f.Valid
        ? this.field.filter(
            (c) =>
              (!targetPlayers || targetPlayers.includes(c.ctrl)) &&
              matches(c, f.ValidCards ?? f.Valid, ctx),
          )
        : targets.filter((x): x is Card => x instanceof Card);
    // PutCounterEffect chooses at resolution without targeting (shroud
    // and hexproof do not apply). An empty choice never defaults to Self.
    if (op === "PutCounter" && f.Choices) {
      const options = this.field.filter((c) =>
        matches(c, f.Choices, ctx, this),
      );
      const pick = this.choose(options, r, ctx) ?? options[0];
      if (pick instanceof Card) cards.push(pick);
    }
    const chosen =
      (op === "PutCounter" && f.Choices) ||
      cards.length ||
      f.ValidTgts ||
      a.Defined ||
      f.ValidCards ||
      f.Valid
        ? cards
        : [host];
    if (a.RememberTargets) ctx.remembered = cards.slice();
    const n = num("CounterNum");
    switch (op) {
      case "PeekAndReveal":
      case "Reveal": {
        const n = Math.max(0, num(op === "Reveal" ? "NumCards" : "PeekAmount"));
        // For a hand reveal the owner chooses the least valuable cards.
        const visible = players.flatMap((p) =>
          op === "Reveal"
            ? p.Hand.slice()
                .sort((x, y) => x.def.mv - y.def.mv)
                .slice(0, n)
            : n
              ? p.Library.slice(-n).reverse()
              : [],
        );
        if (a.RememberRevealed)
          ctx.remembered = visible.filter((c) =>
            matches(c, f.RevealValid, ctx),
          );
        break;
      }
      case "TwoPiles": {
        // PlayerControllerAi chooses the larger revealed pile, first on ties.
        const piles: Card[][] = [[], []];
        const visible = (ctx.remembered ?? [])
          .slice()
          .sort((x, y) => y.def.mv - x.def.mv);
        for (const [i, c] of visible.entries()) piles[i % 2].push(c);
        if (r.yes) this.branch({ ...ctx, remembered: piles[0] }, r.yes);
        if (r.no) this.branch({ ...ctx, remembered: piles[1] }, r.no);
        break;
      }
      case "Play": {
        const pool = f.Valid
          ? (a.ValidZone === "Hand"
              ? me.Hand
              : a.Valid?.includes("ExiledWithSource")
                ? [...host.linked, ...host.exiled, ...host.imprinted]
                : (ctx.remembered ?? [])
            ).filter((c) => matches(c, f.Valid, ctx))
          : cards;
        let left = num("Amount");
        for (const c of pool.slice().sort((x, y) => y.def.mv - x.def.mv)) {
          if (left <= 0) break;
          if (
            (a.ValidZone && a.ValidZone !== c.zone) ||
            !matches(c, f.ValidSA, ctx) ||
            c.is("Land") ||
            ((c.is("Instant") || c.is("Sorcery")) &&
              !c.rules.some((x) => x.args.SP && !x.blocked))
          )
            continue;
          let castOk: boolean;
          if (a.CopyCard === "True") {
            const copy = this.card(c.def, me, "Exile");
            copy.token = true;
            me.Exile.push(copy);
            castOk = this.play(
              copy,
              undefined,
              a.WithoutManaCost === "True",
              me,
            );
            if (!castOk) {
              const idx = me.Exile.indexOf(copy);
              if (idx >= 0) me.Exile.splice(idx, 1);
            }
          } else {
            castOk = this.play(c, undefined, a.WithoutManaCost === "True", me);
          }
          if (!castOk) continue;
          left--;
          if (a.ReplaceGraveyard === "Exile" && this.stack.length)
            this.stack.at(-1)!.host.flashback = true;
          if (a.ForgetRemembered || a.ForgetPlayed)
            ctx.remembered = ctx.remembered?.filter((x) => x !== c);
          if (a.RememberPlayed) ctx.remembered = [this.stack.at(-1)!.host];
          if (a.ImprintPlayed && this.stack.length)
            host.imprinted.push(this.stack.at(-1)!.host);
        }
        break;
      }
      case "Vote": {
        // VoteEffect.resolve rotates voters to begin with the activator.
        const options = f.VoteCard
          ? this.field.filter((c) => matches(c, f.VoteCard, ctx))
          : a.VotePlayer
            ? this.recipients(
                ctx,
                a.VotePlayer === "Other" ? "Player" : a.VotePlayer,
              )
            : r.choices;
        const votes = new Map<Seat | Card | Rule, Seat[]>();
        for (const voter of this.order(me)) {
          if (!players.includes(voter)) continue;
          const choices = options.filter(
            (t) => a.VotePlayer !== "Other" || t !== voter,
          );
          if (!choices.length) continue;
          const picked =
            this.vote?.(voter, choices, r, votes.keys().next().value) ??
            choices[this.random(choices.length)];
          if (!votes.has(picked)) votes.set(picked, []);
          votes.get(picked)!.push(voter);
        }
        if (!votes.size) break;
        if (a.EachVote) {
          for (const [choice, voters] of votes)
            if ("op" in choice)
              for (const rememberedPlayer of voters)
                this.branch({ ...ctx, rememberedPlayer }, choice);
          break;
        }
        const max = Math.max(...[...votes.values()].map((v) => v.length));
        const winners = [...votes.keys()].filter(
          (x) => votes.get(x)!.length === max,
        );
        if (winners.length > 1 && r.no) this.branch(ctx, r.no);
        else if (r.yes)
          this.branch(
            {
              ...ctx,
              remembered: winners.filter((t): t is Card => t instanceof Card),
              rememberedPlayers: winners.filter(
                (t): t is Seat => t instanceof Seat,
              ),
            },
            r.yes,
          );
        else
          for (const winner of winners)
            if ("op" in winner) this.branch(ctx, winner);
        break;
      }
      case "GenericChoice": {
        // ChooseGenericEffect.resolve evaluates choices for every defined
        // player and restores any previous remembered players afterwards.
        for (const chooser of players) {
          const valid = r.choices.filter(
            (x) =>
              condition(this, ctx, x) &&
              !(a.ChoiceRestriction === "ThisTurn" && host.chosenTurn.has(x)) &&
              !(a.ChoiceRestriction === "ThisGame" && host.chosenGame.has(x)),
          );

          if (!valid.length) continue;
          const score = (rule: Rule) => this.modeScore?.(rule, ctx) ?? 0;
          const choice =
            a.AtRandom || a.AILogic === "Random"
              ? valid[this.random(valid.length)]
              : (valid.find(
                  (x) => a.AILogic && x.args.SpellDescription === a.AILogic,
                ) ??
                valid.sort(
                  (a, b) => (score(b) - score(a)) * (chooser === me ? 1 : -1),
                )[0]);
          // ChooseGenericEffect stores the chosen description on the
          // permanent before the selected ability resolves.
          if (a.SetChosenMode)
            host.chosenMode = choice.args.SpellDescription ?? "";
          if (a.ChoiceRestriction === "ThisTurn") host.chosenTurn.add(choice);
          if (a.ChoiceRestriction === "ThisGame") host.chosenGame.add(choice);
          this.branch(
            a.TempRemember ? { ...ctx, rememberedPlayers: [chooser] } : ctx,
            choice,
          );
        }
        break;
      }
      case "Branch": {
        const run = compare(
          num("BranchConditionSVar", 0),
          r.comparisons.BranchConditionSVarCompare,
        )
          ? r.yes
          : r.no;
        if (run) this.branch(ctx, run);
        break;
      }
      case "Manifest": {
        for (const p of a.DefinedPlayer
          ? this.recipients(ctx, a.DefinedPlayer)
          : players)
          if (p instanceof Seat)
            for (let i = 0; i < num("Amount") && p.Library.length; i++) {
              const next = this.move(
                p.Library.at(-1)!,
                "Battlefield",
                p,
                false,
                undefined,
                undefined,
                false,
                false,
                { amount: 0, source: me, manifest: true },
              );
              if (next && a.RememberManifested)
                (ctx.remembered ??= []).push(next);
            }
        break;
      }
      case "Clone": {
        const cloneTarget =
          f.Choices && (f.ValidTgts || a.Defined) ? cards[0] : host;
        if (
          !cloneTarget ||
          (!this.field.includes(cloneTarget) &&
            r.kind !== "enter" &&
            !ctx.entering)
        )
          break;
        const source = f.Choices
          ? this.field
              .filter((x) => x !== cloneTarget && matches(x, f.Choices, ctx))
              .sort((x, y) =>
                cloneTarget.ctrl === me
                  ? y.def.mv - x.def.mv
                  : x.def.mv - y.def.mv,
              )[0]
          : cards[0];
        if (!source || source === cloneTarget) break;
        if (
          ["UntilEndOfTurn", "EndOfTurn", "EOT", "UntilYourNextTurn"].includes(
            a.Duration,
          )
        )
          cloneTarget.revert ??= {
            def: cloneTarget.def,
            front: cloneTarget.front,
            expires: this.expiry(ctx, a.Duration),
          };
        cloneTarget.front ??= cloneTarget.def;
        const modify =
          a.GainThisAbility ||
          a.RemoveCardTypes ||
          a.RemoveCreatureTypes ||
          a.RemoveLandTypes ||
          l.AddTypes ||
          l.AddKeywords ||
          l.SetCreatureTypes ||
          a.Colors ||
          a.SetColor ||
          a.OverwriteColors ||
          a.NewName;
        if (modify) {
          let types = source.def.types;
          if (a.RemoveCardTypes || a.RemoveCreatureTypes || a.RemoveLandTypes)
            types = stripTypes(types, source.def.creatureTypes, {
              removeCardTypes: a.RemoveCardTypes === "True",
              removeCreatureTypes: a.RemoveCreatureTypes === "True",
              removeLandTypes: a.RemoveLandTypes === "True",
            });
          if (l.SetCreatureTypes)
            types = stripTypes(types, source.def.creatureTypes, {
              removeCreatureTypes: true,
            }).concat(l.SetCreatureTypes);
          if (l.AddTypes) types = types.concat(l.AddTypes);
          const keywords = l.AddKeywords
            ? source.def.keywords.concat(l.AddKeywords)
            : source.def.keywords;
          let colors = source.def.colors;
          if (a.SetColor) {
            const m = parseColorMask(a.SetColor);
            colors = (m & 31) | (m & 128 ? host.chosenColor : 0);
          } else if (a.Colors || a.OverwriteColors === "True") {
            const m = a.Colors ? parseColorMask(a.Colors) : 0;
            const resolved = (m & 31) | (m & 128 ? host.chosenColor : 0);
            colors =
              a.OverwriteColors === "True" ? resolved : colors | resolved;
          }
          cloneTarget.def = {
            ...source.def,
            name: a.NewName ?? source.def.name,
            types,
            baseTypeMask: typeMask(types),
            keywords,
            colors,
            rules: a.GainThisAbility
              ? source.def.rules.concat(r)
              : source.def.rules,
          };
        } else cloneTarget.def = source.def;
        cloneTarget.rules = cloneTarget.def.rules;
        cloneTarget.keys = cloneTarget.def.keywords;
        cloneTarget.types = cloneTarget.def.types;
        cloneTarget.colors = cloneTarget.def.colors;
        cloneTarget.power = cloneTarget.def.power;
        cloneTarget.toughness = cloneTarget.def.toughness;
        if (l.PumpKeywords)
          cloneTarget.buffs.push({
            power: 0,
            toughness: 0,
            keys: l.PumpKeywords,
            expires: this.expiry(ctx, a.PumpDuration ?? a.Duration),
          });
        break;
      }
      case "Goad":
        for (const c of chosen)
          if (this.field.includes(c)) {
            c.goadedBy = me;
            (c.goaders ??= new Set()).add(me);
          }
        break;
      case "SetState":
        for (const c of chosen) {
          if (a.Mode === "TurnFaceUp") this.turnUp(c, true);
          else if (
            a.Mode === "Flip" &&
            c.def.mode === "Flip" &&
            !c.front &&
            c.def.transform &&
            this.field.includes(c)
          ) {
            c.front = c.def;
            c.def = c.def.transform;
            layers(this);
          } else if (
            a.Mode === "Transform" &&
            c.def.mode !== "Flip" &&
            this.field.includes(c)
          ) {
            // A single-faced card copying the front of a transforming
            // permanent cannot transform (Card.canTransform). Keep its physical face.
            if (c.def.transform && !c.front) {
              c.front = c.def;
              c.def = c.def.transform;
            } else if (
              c.front?.mode !== "Flip" &&
              c.front?.transform === c.def
            ) {
              c.def = c.front;
              c.front = undefined;
            } else continue;
            layers(this);
            this.emit("Transformed", { card: c, player: c.ctrl });
          }
        }
        break;
      case "Explore": {
        // ExploreEffect resolves each reveal separately. TriggerExplores
        // distinguishes the explorer from the card it revealed, if any.
        const count = num("Num");
        this.budget(Math.max(0, count * chosen.length));
        for (const c of chosen) {
          const p = c.ctrl;
          for (let i = 0; i < count; i++) {
            const top = p.Library.at(-1);
            const land = top?.is("Land");
            if (top && land) this.move(top, "Hand");
            else if (
              top &&
              (this.exploreDiscard
                ? this.exploreDiscard(p, top)
                : top.def.mv >
                    this.field.filter((x) => x.ctrl === p && x.is("Land"))
                      .length || p.Hand.length >= 5)
            )
              this.move(top, "Graveyard");
            this.emit("Explores", { card: c, player: p, explored: top });
            if (!land && this.field.includes(c))
              this.addCounter(c, "P1P1", 1, p);
          }
        }
        break;
      }
      case "Effect": {
        const rawObjects = a.RememberObjects
          ? a.RememberObjects.split(" & ").flatMap((k) =>
              this.recipients(ctx, k.trim()),
            )
          : (ctx.remembered ?? []);
        const remembered = rawObjects.filter(
          (x): x is Card => x instanceof Card,
        );
        const rememberedPlayer =
          rawObjects.find((x): x is Seat => x instanceof Seat) ??
          ctx.rememberedPlayer;
        if (
          a.RememberObjects &&
          !remembered.length &&
          !rememberedPlayer &&
          (a.ForgetOnMoved || a.ExileOnMoved)
        )
          break;
        const owners = a.EffectOwner
          ? this.recipients(ctx, a.EffectOwner).filter(
              (x): x is Seat => x instanceof Seat,
            )
          : [me];
        const effName = a.Name ?? host.def.name + "'s Effect";
        if (a.ForgetOtherRemembered === "True") ctx.remembered = [];
        for (const owner of owners) {
          if (owner.lost) continue;
          if (
            a.Unique === "True" &&
            this.effects.some((e) => e.name === effName && e.me === owner)
          )
            continue;
          for (const child of r.statics ?? []) {
            if (child.blocked) continue;
            if (
              child.args.MayPlay === "True" &&
              child.args.Affected?.includes("IsRemembered") &&
              remembered.length
            ) {
              for (const c of remembered)
                if (
                  (!child.lists.AffectedZone ||
                    child.lists.AffectedZone.includes(c.zone)) &&
                  matches(c, child.filters.Affected, {
                    ...ctx,
                    me: owner,
                    remembered,
                  })
                ) {
                  const who =
                    child.args.MayPlayPlayer === "CardOwner" ? c.owner : owner;
                  c.playUntil =
                    a.Duration === "Permanent"
                      ? Infinity
                      : who.stats.t +
                        (a.Duration === "UntilTheEndOfYourNextTurn" ? 1 : 0);
                  c.permission = this.expiry({ ...ctx, me: who }, a.Duration);
                  c.ignoreColors = child.args.MayPlayIgnoreType === "True";
                  c.ignoreColorOnly = child.args.MayPlayIgnoreColor === "True";
                  c.playFree = child.args.MayPlayWithoutManaCost === "True";
                  c.playWithFlash = child.args.MayPlayWithFlash === "True";
                  c.playAltCost =
                    child.args.MayPlayAltManaCost ===
                    "PayLife<ConvertedManaCost>"
                      ? {
                          ...c.def.cost,
                          mana: { generic: 0, pips: [] },
                          x: 0,
                          life: c.def.mv,
                          noCost: false,
                          invalid: false,
                        }
                      : child.args.MayPlayAltManaCost
                        ? child.price
                        : undefined;
                  this.seen(c);
                }
            } else
              this.effects.push({
                host,
                me: owner,
                r: child,
                remembered,
                rememberedPlayer,
                name: effName,
                expires: this.expiry({ ...ctx, me: owner }, a.Duration),
                forget: a.ForgetOnMoved ?? a.ExileOnMoved,
                exileOnMove: !!a.ExileOnMoved,
              });
          }
        }
        break;
      }
      case "RepeatEach": {
        if (r.run && a.RepeatPlayers) {
          ctx.remembered ??= [];
          for (const p of this.recipients(ctx, a.RepeatPlayers))
            if (p instanceof Seat)
              this.branch({ ...ctx, rememberedPlayer: p }, r.run);
        }
        if (r.run && f.RepeatCards)
          for (const c of this.field.filter((c) =>
            matches(c, f.RepeatCards, ctx),
          )) {
            if (a.UseImprinted === "True") {
              const prev = host.imprinted.slice();
              host.imprinted = [c];
              this.branch(ctx, r.run);
              host.imprinted = prev;
            } else this.branch({ ...ctx, remembered: [c] }, r.run);
          }
        break;
      }
      case "ImmediateTrigger":
      case "DelayedTrigger": {
        if (r.run) {
          const objects = a.RememberObjects
            ? a.RememberObjects.split(" & ").flatMap((k) =>
                this.recipients(ctx, k.trim()),
              )
            : ctx.remembered;
          const remembered = objects?.filter(
            (x): x is Card => x instanceof Card,
          );
          const trigCtrl = a.TriggerController
            ? (this.recipients(ctx, a.TriggerController).find(
                (x): x is Seat => x instanceof Seat,
              ) ?? me)
            : me;
          if (trigCtrl.lost) break;
          const item = {
            host,
            me: trigCtrl,
            trigger: r,
            rule: r.run,
            remembered,
            rememberedPlayer: objects?.find(
              (x): x is Seat => x instanceof Seat,
            ),
            notBefore: a.NextTurn ? this.turn + 1 : undefined,
            vars: ctx.vars,
            x: ctx.x,
          };
          if (op === "ImmediateTrigger") this.pending.push(item);
          else this.delayed.push(item);
        }
        break;
      }
      case "Mana": {
        for (const p of players)
          for (const mask of r.produce) {
            const color = MANA_KINDS.find(
              (_, i) =>
                (mask === 64
                  ? p.deck.identity
                  : mask === 128
                    ? host.chosenColor
                    : mask) &
                (1 << i),
            );
            if (color) p.pool[color] += Math.max(0, num("Amount"));
          }
        break;
      }
      case "ManaReflected": {
        const mask =
          a.ReflectProperty === "Produced" ? (event?.produced ?? 0) : 0;
        if (mask) {
          for (const p of players) {
            const color = MANA_KINDS.find(
              (_, i) =>
                (mask === 64
                  ? p.deck.identity
                  : mask === 128
                    ? host.chosenColor
                    : mask) &
                (1 << i),
            );
            if (color) p.pool[color] += Math.max(0, num("Amount"));
          }
        }
        break;
      }
      case "Regenerate":
        for (const c of chosen) c.regenerate++;
        break;
      case "PreventDamage":
        for (const t of a.Defined || f.ValidTgts ? targets : chosen)
          t.shield += num("Amount");
        break;
      case "Animate":
      case "AnimateAll": {
        // AnimateAi.confirmAction only confirms before Main2.
        if (
          a.Optional &&
          (this.phase === "Main2" || this.phase === "End of Turn")
        )
          break;
        const colorSpec = a.SetColor ?? a.Colors;
        const colorMask = colorSpec
          ? (() => {
              const m = parseColorMask(colorSpec);
              return m < 0
                ? undefined
                : (m & 31) | (m & 128 ? host.chosenColor : 0);
            })()
          : undefined;
        for (const c of chosen) {
          if (a.AtEOT) c.expires = a.AtEOT;
          c.buffs.push({
            power: 0,
            toughness: 0,
            setPower: a.Power ? num("Power") : undefined,
            setToughness: a.Toughness ? num("Toughness") : undefined,
            keys: l.Keywords ?? [],
            grants: r.grants,
            types: l.Types?.map((t) => (t === "ChosenType" ? host.chosen : t)),
            removeCardTypes: a.RemoveCardTypes === "True",
            removeCreatureTypes: a.RemoveCreatureTypes === "True",
            removeLandTypes: a.RemoveLandTypes === "True",
            removeAllAbilities: a.RemoveAllAbilities === "True",
            colorMask,
            overwriteColors: a.OverwriteColors === "True" || !!a.SetColor,
            expires: this.expiry(ctx, a.Duration),
          });
        }
        if (r.next) layers(this);
        break;
      }
      case "Draw":
        for (const p of players)
          this.draw(
            p,
            a.Upto
              ? Math.min(num("NumCards"), Math.max(0, p.Library.length - 1))
              : num("NumCards"),
            ctx.replacedDraw,
          );
        break;
      case "LoseLife": {
        let totalLost = 0;
        for (const p of players) {
          const amt = num("LifeAmount");
          if (amt > 0 && !this.cantChangeLife(p)) {
            this.loseLife(p, amt, me);
            totalLost += amt;
          }
        }
        if (a.ExtortDrain === "True" && totalLost > 0) this.gain(me, totalLost);
        break;
      }
      case "Riot":
        if (this.active === host.ctrl && this.phase === "Main1")
          host.buffs.push({
            power: 0,
            toughness: 0,
            keys: ["Haste"],
            expires: this.expiry(ctx, "Permanent"),
          });
        else this.addCounter(host, "P1P1", 1, host.ctrl);
        break;
      case "Amass": {
        const subtype = a.Type || "Zombie";
        const amt = Math.max(0, num("Num"));
        let army = this.field.find((c) => c.ctrl === me && c.is("Army"));
        if (!army) {
          const def = compile(
            `Name:${subtype} Army\nTypes:Creature ${subtype} Army\nColors:black\nPT:0/0\nManaCost:no cost`,
          );
          army = this.card(def, me, "Battlefield");
          army.token = true;
          this.enter(army);
        } else if (!army.is(subtype)) {
          army.buffs.push({
            power: 0,
            toughness: 0,
            keys: [],
            types: [subtype],
            expires: this.expiry(ctx, "Permanent"),
          });
        }
        if (amt > 0) this.addCounter(army, "P1P1", amt, me);
        break;
      }
      case "Discover": {
        const limit = Math.max(0, num("Num"));
        for (const p of players) {
          const exiled: Card[] = [];
          while (p.Library.length) {
            const c = this.move(p.Library.at(-1)!, "Exile")!;
            if (!c.is("Land") && c.def.mv <= limit) {
              c.playUntil = p.stats.t;
              if (!this.play(c, undefined, true, p)) this.move(c, "Hand");
              break;
            }
            exiled.push(c);
          }
          this.shuffle(exiled);
          for (const c of exiled) this.bottom(c);
        }
        break;
      }
      case "Airbend": {
        const alt2 = compile("Name:A\nTypes:Sorcery\nManaCost:2").cost;
        for (const c of chosen) {
          if (c.zone === "Stack") {
            const i = this.stack.findIndex((x) => x.spell && x.host === c);
            if (i < 0 && c !== host) continue;
            if (i >= 0) this.stack.splice(i, 1);
          } else if (!this.field.includes(c)) continue;
          const ex = this.move(c, "Exile");
          if (ex && !ex.token && ex.zone === "Exile") {
            ex.playUntil = Infinity;
            ex.permission = this.expiry({ ...ctx, me: ex.owner }, "Permanent");
            ex.playAltCost = alt2;
            this.seen(ex);
          }
        }
        break;
      }
      case "Earthbend": {
        const amt = Math.max(0, num("Num"));
        for (const c of chosen) {
          if (!this.field.includes(c)) continue;
          c.buffs.push({
            power: 0,
            toughness: 0,
            setPower: 0,
            setToughness: 0,
            types: ["Creature"],
            keys: ["Haste"],
            expires: this.expiry(ctx, "Permanent"),
          });
          if (amt > 0) this.addCounter(c, "P1P1", amt, me);
          c.earthbentBy = me;
        }
        break;
      }
      case "Fog": {
        const fogRule = compile(
          "Name:Fog\nTypes:Instant\nR:Event$ DamageDone | IsCombat$ True | Prevent$ True",
        ).rules[0];
        this.effects.push({
          host,
          me,
          r: fogRule,
          expires: this.expiry(ctx, "UntilEndOfTurn"),
        });
        break;
      }
      case "WinsGame":
        for (const p of players)
          for (const opp of this.opponents(p)) {
            opp.lost = true;
            opp.observations.eliminatedBy = "effect";
          }
        break;
      case "LosesGame":
        for (const p of players) {
          p.lost = true;
          p.observations.eliminatedBy = "effect";
        }
        break;
      case "RingTemptsYou":
        for (const p of players) {
          p.ringLevel = Math.min(4, p.ringLevel + 1);
          const pick = this.field
            .filter((c) => c.ctrl === p && c.creature)
            .sort((x, y) => y.power + y.toughness - (x.power + x.toughness))[0];
          if (pick) p.ringBearer = pick;
          this.emit("RingTemptsYou", { player: p, card: pick });
        }
        break;
      case "Incubate": {
        const times = num("Times", 1),
          amt = num("Amount", 1),
          def = this.tokens.get("incubator_c_0_0_a_phyrexian");
        if (def)
          for (const p of players)
            for (let i = 0; i < times; i++) {
              const tok = this.card(def, p, "Battlefield");
              tok.token = true;
              this.enter(tok);
              if (amt > 0) this.addCounter(tok, "P1P1", amt, me);
              p.tokensCreatedThisTurn++;
              this.emit("TokenCreated", {
                card: tok,
                player: p,
                firstTime: p.tokensCreatedThisTurn === 1,
              });
              if (a.RememberTokens) (ctx.remembered ??= []).push(tok);
            }
        break;
      }
      case "GainLife":
        for (const p of players) this.gain(p, num("LifeAmount"));
        break;
      case "DealDamage":
      case "DamageAll": {
        const victims =
          op === "DamageAll"
            ? [
                ...cards,
                ...(a.ValidPlayers
                  ? this.players.filter(
                      (p) =>
                        !p.lost && matchesPlayer(p, a.ValidPlayers, ctx, this),
                    )
                  : []),
              ]
            : targets;
        const dmgSource =
          a.DamageSource === "TriggeredCard" && event?.card
            ? event.card
            : a.DamageSource === "ParentTarget" &&
                ctx.parent?.[0] instanceof Card
              ? ctx.parent[0]
              : host;
        if (a.DividedAsYouChoose && victims.length) {
          let remaining = Math.max(0, num("DividedAsYouChoose"));
          const list = victims.slice(0, remaining);
          for (let i = 0; i < list.length && remaining > 0; i++) {
            const t = list[i],
              reserve = list.length - i - 1;
            const want =
              i === list.length - 1
                ? remaining
                : t instanceof Card && t.creature
                  ? Math.max(
                      1,
                      Math.min(remaining - reserve, t.toughness - t.damage),
                    )
                  : 1;
            this.hit(dmgSource, t, want);
            remaining -= want;
          }
        } else {
          for (const t of victims) this.hit(dmgSource, t, num("NumDmg"));
        }
        break;
      }
      case "Fight": {
        const fighters = [
          ...(a.Defined ? cards : []),
          ...(ctx.targets ?? []).filter((x): x is Card => x instanceof Card),
        ];
        if (
          fighters.length !== 2 ||
          fighters.some((c) => !c.creature || !this.field.includes(c))
        )
          break;
        const [a1, b1] = fighters;
        if (a1 === b1) this.hit(a1, a1, a1.power * 2);
        else {
          this.hit(a1, b1, a1.power);
          this.hit(b1, a1, b1.power);
        }
        break;
      }
      case "DestroyAll":
      case "Destroy": {
        const dying = chosen.filter(
          (c) =>
            (!players.length || !f.ValidTgts || players.includes(c.ctrl)) &&
            this.field.includes(c) &&
            this.destroy(c, a.NoRegen === "True"),
        );
        for (const c of dying) this.recordRemoval(me, c);
        if (a.RememberDestroyed) ctx.remembered = dying.slice();
        this.die(dying);
        break;
      }
      case "Sacrifice":
      case "SacrificeAll": {
        if (a.UnlessCost && !f.RevealPayment) {
          const q = quote(this, me, host, r);
          if (q) {
            this.pay(me, host, q);
            break;
          }
        }
        const sacrificed: Card[] = [];
        if (a.SacValid) {
          for (const p of players) {
            // ComputerUtil.choosePermanentsToSacrifice declines optional
            // opponent sacrifices unless declining would cause lethal life loss.
            if (a.Optional && op === "Sacrifice" && p !== me) {
              let lethal = false;
              for (let sub = r.next; sub; sub = sub.next) {
                if (sub.op !== "LoseLife") continue;
                const def = sub.args.Defined ?? "";
                if (
                  def.includes("OppNon") ||
                  def.includes("Opponent") ||
                  def.includes("TriggeredPlayer")
                ) {
                  if (amount(this, ctx, sub.nums.LifeAmount, 1) >= p.life)
                    lethal = true;
                }
                break;
              }
              if (!lethal) continue;
            }
            sacrificed.push(
              ...this.field
                .filter((c) => c.ctrl === p && matches(c, f.SacValid, ctx))
                .sort((x, y) => sacrificeCost(x, host) - sacrificeCost(y, host))
                .slice(0, op === "SacrificeAll" ? Infinity : num("Amount")),
            );
          }
        } else sacrificed.push(...chosen.filter((c) => this.field.includes(c)));
        if (a.RememberSacrificed) ctx.remembered = sacrificed;
        this.sacrifice(sacrificed);
        break;
      }
      case "ChoosePlayer": {
        const choices = a.Choices
          ? this.recipients(ctx, a.Choices).filter(
              (x): x is Seat => x instanceof Seat && !x.lost,
            )
          : this.players.length > 2
            ? this.order()
            : this.players.filter((p) => !p.lost);
        const harm =
          a.AILogic === "Curse" ||
          (r.next &&
            [
              "LoseLife",
              "DealDamage",
              "Sacrifice",
              "Discard",
              "Mill",
              "Destroy",
            ].includes(r.next.op));
        for (const p of players) {
          if (p.lost) continue;
          let picked: Seat | undefined;
          if (!choices.length) picked = undefined;
          else if (a.Random === "True")
            picked = choices[this.random(choices.length)];
          else if (a.AILogic === "MostCardsInHand")
            picked = choices
              .slice()
              .sort((x, y) => y.Hand.length - x.Hand.length)[0];
          else if (a.AILogic === "LeastCreatures") {
            const cnt = (s: Seat) =>
              this.field.filter((c) => c.ctrl === s && c.creature).length;
            picked = choices.slice().sort((x, y) => cnt(x) - cnt(y))[0];
          } else if (harm) {
            const opps = choices.filter((x) => x !== p);
            const score = (s: Seat) =>
              this.field
                .filter((c) => c.ctrl === s)
                .reduce((t, c) => t + (c.creature ? c.power : 1), 0);
            picked = (opps.length ? opps : choices)
              .slice()
              .sort((x, y) => score(y) - score(x))[0];
          } else {
            picked = choices.includes(p) ? p : choices[0];
          }
          if (picked) {
            host.chosenPlayer = picked;
            if (a.ForgetOtherRemembered === "True") ctx.remembered = [];
            if (a.RememberChosen === "True") ctx.rememberedPlayer = picked;
            if (r.yes) this.branch(ctx, r.yes);
          } else if (r.no) {
            this.branch(ctx, r.no);
          }
        }
        break;
      }
      case "ChooseCard": {
        const zones = a.ChoiceZone
          ? a.ChoiceZone.split(",").map((z) => z.trim())
          : ["Battlefield"];
        const collect = (z: string): Card[] => {
          if (z === "Battlefield") return this.field.slice();
          if (z === "Stack")
            return this.stack.filter((i) => i.spell).map((i) => i.host);
          return this.players.flatMap((pl) =>
            z === "Hand"
              ? pl.Hand
              : z === "Graveyard"
                ? pl.Graveyard
                : z === "Exile"
                  ? pl.Exile
                  : z === "Library"
                    ? pl.Library
                    : z === "Command"
                      ? pl.Command
                      : [],
          );
        };
        let pool: Card[] = a.DefinedCards
          ? this.recipients(ctx, a.DefinedCards).filter(
              (x): x is Card => x instanceof Card,
            )
          : a.AllCards === "True"
            ? [
                ...this.field,
                ...this.players.flatMap((pl) => [
                  ...pl.Hand,
                  ...pl.Graveyard,
                  ...pl.Exile,
                  ...pl.Library,
                  ...pl.Command,
                ]),
              ]
            : zones.flatMap(collect);
        if (a.IncludeSpellsOnStack === "True")
          pool = pool.concat(
            this.stack.filter((i) => i.spell).map((i) => i.host),
          );
        if (f.Choices)
          pool = pool.filter((c) => matches(c, f.Choices, ctx, this));
        if (a.TargetControls === "True")
          pool = pool.filter((c) => players.includes(c.ctrl));
        const validAmount =
          a.Amount === "Random"
            ? this.random(pool.length + 1)
            : num("Amount", 1);
        const minAmount =
          a.MinAmount !== undefined ? +a.MinAmount : validAmount;
        if (validAmount <= 0) break;
        const harm =
          a.AILogic === "OppPreferred" ||
          a.AILogic === "Curse" ||
          (r.next &&
            [
              "Destroy",
              "Sacrifice",
              "Discard",
              "Tap",
              "DealDamage",
              "LoseLife",
            ].includes(r.next.op));
        const allChosen: Card[] = [];
        for (const p of players) {
          let pPool =
            a.ControlledByPlayer === "Chooser"
              ? pool.filter((c) => c.ctrl === p)
              : pool.slice();
          if (!pPool.length) continue;
          let picked: Card[];
          if (a.Random === "True") {
            this.shuffle(pPool);
            picked = pPool.slice(0, validAmount);
          } else if (a.AILogic === "Clone") {
            // ChooseCardAi prefers non-legendary or opponent cards, then best creature/card.
            const pref = pPool.filter(
              (c) => c.ctrl !== p || !c.is("Legendary"),
            );
            if (pref.length >= validAmount) pPool = pref;
            const cloneScore = (c: Card) =>
              (c.creature ? c.power + c.toughness : c.def.mv + 1) + c.def.mv;
            pPool.sort((x, y) => cloneScore(y) - cloneScore(x));
            picked = pPool.slice(0, validAmount);
          } else {
            const score = (c: Card) => {
              const val = c.creature ? c.power + c.toughness : c.def.mv + 1;
              if (a.AILogic === "WorstCard" || a.AILogic === "Worst")
                return -val;
              const own = c.ctrl === p ? 1 : -1;
              const sign = harm ? -own : own;
              return sign * 100 + sign * val;
            };
            pPool.sort((x, y) => score(y) - score(x));
            picked =
              !a.Mandatory && minAmount === 0
                ? pPool.filter((c) => score(c) > 0).slice(0, validAmount)
                : pPool.slice(0, validAmount);
          }
          allChosen.push(...picked);
        }
        host.chosenCards = allChosen;
        if (a.ForgetOtherRemembered === "True") ctx.remembered = [];
        if (a.RememberChosen === "True")
          (ctx.remembered ??= []).push(...allChosen);
        if (a.ForgetChosen === "True")
          ctx.remembered = ctx.remembered?.filter(
            (c) => !allChosen.includes(c),
          );
        if (a.ImprintChosen === "True") host.imprinted.push(...allChosen);
        break;
      }
      case "AlterAttribute":
        for (const c of chosen) {
          if (!this.field.includes(c)) continue;
          for (const attr of (a.Attributes ?? "").split(",")) {
            const t = attr.trim();
            if (t === "Suspected") c.suspected = true;
            else if (t === "Saddled") c.saddled = true;
          }
        }
        break;
      case "GainControl": {
        const lose = a.LoseControl
          ? a.LoseControl.split(",").map((x) => x.trim())
          : undefined;
        if (lose?.includes("LeavesPlay") && !this.field.includes(host)) break;
        if (lose?.includes("LoseControl") && host.ctrl !== me) break;
        if (lose?.includes("Untap") && !host.tapped) break;
        // A combat-damage trigger may resolve after the victim has lost.
        // CR 800.4. A missing controller cannot receive the permanent.
        const targetSeat = f.ValidTgts
          ? (ctx.targets ?? []).find((x): x is Seat => x instanceof Seat)
          : undefined;
        const newCtrl = a.NewController
          ? this.recipients(ctx, a.NewController).find(
              (x): x is Seat => x instanceof Seat && !x.lost,
            )
          : (targetSeat ?? me);
        if (!newCtrl || newCtrl.lost) break;
        const dur = !lose
          ? undefined
          : lose.includes("EOT")
            ? "UntilEndOfTurn"
            : lose.includes("EndOfCombat")
              ? "UntilEndOfCombat"
              : lose.includes("UntilTheEndOfYourNextTurn")
                ? "UntilTheEndOfYourNextTurn"
                : lose.includes("LoseControl") && lose.includes("Untap")
                  ? "AsLongAsControlAndTapped"
                  : lose.includes("LoseControl")
                    ? "AsLongAsControl"
                    : lose.includes("LeavesPlay") && lose.includes("Untap")
                      ? "UntilHostLeavesOrUntaps"
                      : lose.includes("Untap")
                        ? "UntilUntaps"
                        : "UntilHostLeavesPlay";
        const targets = f.AllValid
          ? this.field.filter((c) => matches(c, f.AllValid, ctx, this))
          : f.Choices
            ? (() => {
                const chooser =
                  (a.Chooser
                    ? this.recipients(ctx, a.Chooser).find(
                        (x): x is Seat => x instanceof Seat,
                      )
                    : undefined) ?? me;
                const opts = this.field.filter((c) =>
                  matches(c, f.Choices, ctx, this),
                );
                const score = (c: Card) =>
                  (c.ctrl === newCtrl ? -100 : 100) +
                  (c.creature ? c.power + c.toughness : c.def.mv + 1);
                opts.sort((x, y) =>
                  chooser === newCtrl
                    ? score(y) - score(x)
                    : score(x) - score(y),
                );
                return opts.slice(0, 1);
              })()
            : cards;
        for (const c of targets) {
          if (!this.field.includes(c)) continue;
          if (c.cantChangeControl && newCtrl !== c.ctrl) continue;
          const prevCtrl = c.ctrl;
          if (dur) {
            c.buffs.push({
              controller: newCtrl,
              power: 0,
              toughness: 0,
              keys: l.AddKWs ?? [],
              expires: this.expiry(ctx, dur),
            });
            c.ctrl = newCtrl;
          } else {
            if (this.players.length > 2) (c.control ??= []).push(newCtrl);
            else c.base = newCtrl;
            c.ctrl = newCtrl;
            if (l.AddKWs?.length)
              c.buffs.push({
                power: 0,
                toughness: 0,
                keys: l.AddKWs,
                expires: this.expiry(ctx, "Permanent"),
              });
          }
          if (newCtrl !== prevCtrl) {
            c.sick = true;
            c.attacking = c.blocking = c.walker = undefined;
          }
          if (a.Untap === "True") c.tapped = false;
          if (a.RememberControlled === "True") (ctx.remembered ??= []).push(c);
        }
        break;
      }
      case "Pump":
      case "PumpAll":
        if (a.ForgetImprinted) {
          const forgetSet = new Set(this.recipients(ctx, a.ForgetImprinted));
          host.imprinted = host.imprinted.filter((x) => !forgetSet.has(x));
        }
        if (a.PumpZone === "Graveyard" && l.KW?.includes("Flashback")) {
          const gyCards = f.ValidCards
            ? this.players
                .flatMap((pl) => pl.Graveyard)
                .filter((c) => matches(c, f.ValidCards, ctx, this))
            : chosen;
          for (const c of gyCards)
            if (c.zone === "Graveyard") {
              c.tempFlashback = true;
              c.playUntil = Math.max(c.playUntil, me.stats.t);
            }
          break;
        }
        if (l.KW?.includes("Protection from everything"))
          for (const p of players) {
            p.protEverything = true;
            p.protExpires = this.expiry(ctx, a.Duration);
          }
        for (const c of chosen) {
          if (
            op === "PumpAll" &&
            players.length &&
            f.ValidTgts &&
            !players.includes(c.ctrl)
          )
            continue;
          if (a.AtEOT === "Sacrifice") c.expires = "Sacrifice";
          if (
            l.KW?.includes(
              "HIDDEN This card doesn't untap during your next untap step.",
            )
          )
            c.skipUntap = true;
          const kwOrder = [
            "Double Strike",
            "Indestructible",
            "Hexproof",
            "Flying",
            "Lifelink",
            "Deathtouch",
            "First Strike",
            "Menace",
            "Vigilance",
            "Trample",
            "Haste",
            "Reach",
          ];
          const chosenKw = l.KWChoice?.length
            ? [
                l.KWChoice.slice().sort(
                  (x, y) =>
                    (kwOrder.indexOf(x) < 0 ? 99 : kwOrder.indexOf(x)) -
                    (kwOrder.indexOf(y) < 0 ? 99 : kwOrder.indexOf(y)),
                )[0],
              ]
            : [];
          c.buffs.push({
            power: a.NumAtt === "Double" ? c.power : num("NumAtt", 0),
            toughness: a.NumDef === "Double" ? c.toughness : num("NumDef", 0),
            keys: chosenKw.length
              ? (l.KW ?? []).concat(chosenKw)
              : (l.KW ?? []),
            expires: this.expiry(ctx, a.Duration),
          });
        }
        break;
      case "Tap":
      case "TapAll":
      case "Untap":
      case "UntapAll":
        for (const c of f.UntapType
          ? this.field
              .filter(
                (c) =>
                  c.ctrl === me && c.tapped && matches(c, f.UntapType, ctx),
              )
              .slice(0, num("Amount"))
          : chosen) {
          if (r.price.life && c.ctrl.life > r.price.life + 2) {
            c.ctrl.life -= r.price.life;
            continue;
          }
          if (
            (op === "TapAll" || op === "UntapAll") &&
            (a.Defined || f.ValidTgts) &&
            !players.includes(c.ctrl)
          )
            continue;
          const tap = op === "Tap" || op === "TapAll";
          if (c.tapped === tap) continue;
          if (!tap && (c.counters.STUN ?? 0) > 0) {
            c.counters.STUN--;
            continue;
          }
          c.tapped = tap;
          if (a.RememberUntapped || a.RememberTapped)
            (ctx.remembered ??= []).push(c);
          if (tap && this.field.includes(c))
            this.emit("Taps", { card: c, player: me });
        }
        break;
      case "MultiplyCounter":
        for (const c of chosen)
          for (const [key, n] of Object.entries(c.counters))
            if (n > 0 && (!a.CounterType || key === a.CounterType))
              this.addCounter(c, key, n * (num("Multiplier", 2) - 1), me);
        break;
      case "TapOrUntap":
        for (const c of chosen) {
          if (!this.field.includes(c)) continue;
          if (c.ctrl === me && c.tapped) {
            if ((c.counters.STUN ?? 0) > 0) c.counters.STUN--;
            else c.tapped = false;
          } else if (c.ctrl !== me && !c.tapped) {
            c.tapped = true;
            this.emit("Taps", { card: c, player: me });
          }
        }
        break;
      case "RemoveCounter": {
        const amt = a.CounterNum === "All" ? Infinity : num("CounterNum");
        if (a.CounterType === "RAD")
          for (const p of players) p.rad = Math.max(0, p.rad - amt);
        for (const c of chosen) {
          if (a.CounterType === "All") {
            for (const k of Object.keys(c.counters))
              this.removeCounters(c, k, amt);
          } else if (a.CounterType === "Any") {
            const keys = Object.keys(c.counters).filter(
              (k) => c.counters[k] > 0,
            );
            const pick =
              keys.find((k) =>
                c.ctrl === me
                  ? ["M1M1", "STUN", "AGE", "FINALITY"].includes(k)
                  : ["P1P1", "LOYALTY", "SHIELD", "Indestructible"].includes(k),
              ) ?? keys[0];
            if (pick) this.removeCounters(c, pick, amt);
          } else if (a.CounterType) this.removeCounters(c, a.CounterType, amt);
        }
        break;
      }
      case "Phases": {
        const list = f.AllValid
          ? this.field.filter((c) => matches(c, f.AllValid, ctx))
          : chosen;
        if (a.PhaseInOrOut === "True") {
          for (const c of list) {
            const i = this.phasedOut.indexOf(c);
            if (i >= 0) {
              this.phasedOut.splice(i, 1);
              this.field.push(c);
              if (c.def.loyalty)
                c.counters.LOYALTY = this.replaceCounter(
                  c,
                  "LOYALTY",
                  c.def.loyalty,
                  c.ctrl,
                  true,
                );
            } else {
              const j = this.field.indexOf(c);
              if (j >= 0) {
                this.field.splice(j, 1);
                c.attacking = c.blocking = c.walker = undefined;
                this.phasedOut.push(c);
              }
            }
          }
        } else {
          for (const c of list) {
            const j = this.field.indexOf(c);
            if (j >= 0) {
              this.field.splice(j, 1);
              c.attacking = c.blocking = c.walker = undefined;
              this.phasedOut.push(c);
            }
          }
        }
        break;
      }
      case "Shuffle":
        for (const p of players) this.shuffle(p.Library);
        break;
      case "RearrangeTopOfLibrary":
        for (const p of players) {
          const count = Math.min(
            p.Library.length,
            Math.max(0, num("NumCards")),
          );
          if (count > 1) {
            const top = p.Library.splice(-count);
            const lands = this.field.filter(
              (c) => c.ctrl === p && c.is("Land"),
            ).length;
            const needLand = lands < 4;
            // Library end is top: put highest priority card last.
            top.sort((x, y) => {
              const sx =
                (x.is("Land") === needLand ? 20 : 0) +
                (x.is("Land")
                  ? 0
                  : x.def.mv <= lands + 1
                    ? 10 + x.def.mv
                    : -x.def.mv);
              const sy =
                (y.is("Land") === needLand ? 20 : 0) +
                (y.is("Land")
                  ? 0
                  : y.def.mv <= lands + 1
                    ? 10 + y.def.mv
                    : -y.def.mv);
              return sx - sy;
            });
            p.Library.push(...top);
          }
          if (a.MayShuffle === "True" && p.Library.length > 1) {
            const best = p.Library.at(-1)!;
            const lands = this.field.filter(
              (c) => c.ctrl === p && c.is("Land"),
            ).length;
            if (
              (best.is("Land") && lands >= 6) ||
              (!best.is("Land") && best.def.mv > lands + 2)
            )
              this.shuffle(p.Library);
          }
        }
        break;
      case "ChangeTargets": {
        const entry =
          ctx.countered?.get(r) ??
          (cards[0] ? this.stack.find((i) => i.host === cards[0]) : undefined);
        if (!entry || !this.stack.includes(entry)) break;
        const retarget = (sub: Context, rule: Rule | undefined) => {
          for (let part = rule; part; part = part.next) {
            if (!part.filters.ValidTgts) continue;
            const prev = sub.announced?.get(part);
            if (!prev?.length) continue;
            const options = this.legal(sub, part);
            const picked: (Card | Seat)[] = [];
            while (options.length && picked.length < prev.length) {
              const t =
                this.choose(options, part, { ...sub, me }) ?? options[0];
              if (!t) break;
              picked.push(t);
              options.splice(options.indexOf(t), 1);
            }
            if (picked.length === prev.length) {
              sub.announced!.set(part, picked);
              if (part === rule) {
                sub.targets = picked;
                sub.target = picked[0];
              }
            }
          }
        };
        retarget(entry, entry.rule);
        for (const m of entry.modes ?? []) retarget(m.ctx, m.rule);
        break;
      }
      case "MoveCounter": {
        const src = (
          a.Source ? this.recipients(ctx, a.Source) : [host]
        ).find((x): x is Card => x instanceof Card && this.field.includes(x));
        const dest = chosen.find((c) => this.field.includes(c));
        const ctype = a.CounterType;
        if (!src || !dest || !ctype || ctype === "Any" || ctype === "All")
          break;
        const have = src.counters[ctype] ?? 0;
        const amt = Math.min(have, num("CounterNum", 1));
        if (amt <= 0) break;
        if (
          (ctx as Item).trigger?.args.OptionalDecider === "You" ||
          a.Optional
        ) {
          // CountersMoveAi.doTriggerNoCost declines moving to opponents or
          // expiring bodies, and in Forge 2.0.14 only confirms untargeted
          // moves with AILogic DontMoveCounterIfLethal when non-lethal.
          if (dest.ctrl !== me || dest.expires) break;
          if (this.cardUse === "forge") {
            if (a.AILogic !== "DontMoveCounterIfLethal") break;
            if (ctype === "P1P1" && src.creature && src.toughness - amt <= 0)
              break;
          } else if (
            ctype === "P1P1" &&
            src.creature &&
            src.toughness - amt <= 0
          )
            break;
        }
        this.removeCounters(src, ctype, amt);
        this.addCounter(dest, ctype, amt, me);
        if (r.next) layers(this);
        break;
      }
      case "PutCounter":
      case "PutCounterAll":
        if (a.CounterType === "Experience")
          for (const p of players)
            this.addPlayerCounter(p, "Experience", n, me);
        else if (a.CounterType === "ENERGY")
          for (const p of players) this.addPlayerCounter(p, "ENERGY", n, me);
        else if (a.CounterType === "POISON")
          for (const p of players) this.addPlayerCounter(p, "POISON", n, me);
        else if (a.DividedAsYouChoose && chosen.length) {
          const total = Math.max(0, num("DividedAsYouChoose"));
          const list = chosen.slice(0, total);
          const each = Math.floor(total / list.length);
          let rem = total - each * list.length;
          for (const c of list) {
            const share = each + (rem-- > 0 ? 1 : 0);
            if (share > 0) this.addCounter(c, a.CounterType, share, me);
          }
        } else
          for (const c of chosen) {
            if (a.Adapt === "True" && (c.counters.P1P1 ?? 0) > 0) continue;
            if (a.Monstrosity && c.monstrous) continue;
            // CountersPutEffect evaluates this SVar with the recipient
            // as the reference card, once for each defined permanent.
            const addAmt = a.CounterNumPerDefined
              ? amount(this, { ...ctx, host: c }, r.nums.CounterNumPerDefined)
              : a.StationPower === "True"
                ? Math.max(0, ctx.tappedHelper?.power ?? 0)
                : n;
            if (a.CounterType === "LORE") this.lore(c, addAmt);
            else
              this.addCounter(
                c,
                a.CounterType,
                addAmt,
                me,
                event?.counter
                  ? new Set(event.counterPath).add(host)
                  : undefined,
              );
            if (a.Monstrosity) {
              c.monstrous = true;
              this.emit("BecomeMonstrous", {
                card: c,
                player: me,
                amount: addAmt,
              });
            }
          }
        if (r.next) layers(this);
        break;
      case "Proliferate":
        // CountersProliferateAi selects players for poison or friendly
        // experience/energy, then ProliferateEffect adds *every* kind.
        for (const p of this.players) {
          if (
            p.lost ||
            (p === me ? p.poison || !(p.experience || p.energy) : !p.poison)
          )
            continue;
          if (p.experience) this.addPlayerCounter(p, "Experience", 1, me);
          if (p.energy) this.addPlayerCounter(p, "ENERGY", 1, me);
          if (p.poison) this.addPlayerCounter(p, "POISON", 1, me);
          if (p.rad) this.addPlayerCounter(p, "RAD", 1, me);
        }
        for (const c of this.field)
          for (const k of Object.keys(c.counters))
            if (c.counters[k] > 0 && (k === "M1M1") !== (c.ctrl === me)) {
              if (k === "LORE") this.lore(c);
              else this.addCounter(c, k, 1, me);
            }
        break;
      case "Attach":
        if (cards[0] || ctx.target instanceof Seat)
          for (const obj of a.Object ? this.recipients(ctx, a.Object) : [host])
            if (obj instanceof Card && this.field.includes(obj)) {
              if (ctx.target instanceof Seat) {
                obj.attached = undefined;
                obj.attachedPlayer = ctx.target;
              } else {
                obj.attached = cards[0];
                obj.attachedPlayer = undefined;
              }
            }
        break;
      case "Level":
        if (this.field.includes(host)) {
          host.level = r.level;
          this.emit("ClassLevelGained", { card: host, player: me });
        }
        break;
      case "ChooseColor": {
        const weights = [1, 2, 4, 8, 16].map((mask) => ({
          mask,
          n: me.deck.main.filter((d) => d.colors & mask).length,
        }));
        host.chosenColor = weights.sort((a, b) => b.n - a.n)[0].mask;
        break;
      }
      case "ChooseType": {
        if (a.Type === "Basic Land") {
          const basics: [string, number][] = [
            ["Plains", 1],
            ["Island", 2],
            ["Swamp", 4],
            ["Mountain", 8],
            ["Forest", 16],
          ];
          const counts = basics.map(([t, bit]) => ({
            t,
            n:
              me.deck.main.filter((d) => d.types.includes(t)).length * 10 +
              (me.deck.identity & bit ? 1 : 0),
          }));
          host.chosen = counts.sort((a, b) => b.n - a.n)[0].t;
          break;
        }
        if (a.Type === "Card" || a.Type === "CardType") {
          host.chosen = "Creature";
          break;
        }
        const counts = new Map<string, number>();
        for (const d of [...me.deck.main, ...me.deck.commanders])
          if (d.types.includes("Creature"))
            for (const t of d.types)
              if (
                ![
                  "Creature",
                  "Legendary",
                  "Artifact",
                  "Enchantment",
                  "Snow",
                ].includes(t)
              )
                counts.set(t, (counts.get(t) ?? 0) + 1);
        host.chosen =
          [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Human";
        break;
      }
      case "Investigate":
      case "Token":
      case "CopyPermanent": {
        const defs =
          op === "Investigate"
            ? [this.tokens.get("c_a_clue_draw")]
            : op === "Token"
              ? (l.TokenScript ?? []).map((id) => this.tokens.get(id))
              : (a.Populate
                  ? this.field
                      .filter((c) => c.token && c.ctrl === me && c.creature)
                      .sort((a, b) => b.power - a.power)
                      .slice(0, 1)
                  : cards
                ).map((c) => c.def);
        const owners = a.TokenOwner
          ? this.recipients(ctx, a.TokenOwner).filter(
              (x): x is Seat => x instanceof Seat && !x.lost,
            )
          : [me];
        if (!owners.length) break;
        const count =
          op === "Investigate"
            ? num("Num")
            : num("TokenAmount", num("NumCopies"));
        if (a.RememberTokens) ctx.remembered = [];
        const attachTarget = a.AttachedTo
          ? this.recipients(ctx, a.AttachedTo).find(
              (x): x is Card => x instanceof Card && this.field.includes(x),
            )
          : undefined;
        for (const owner of owners) {
          if (owner.lost) continue;
          // Apply each replacement once to the creation event. Added tokens
          // may still be modified by a different permanent.
          let groups = defs.flatMap((d) =>
            d && count > 0 ? [{ d, count }] : [],
          );
          const applyTokRep = (
            source: Card,
            rep: Rule,
            repMe: Seat,
            repRem?: Card[],
          ) => {
            if (
              rep.op !== "CreateToken" ||
              rep.blocked ||
              rep.level > source.level ||
              !rep.run ||
              rep.run.op !== "ReplaceToken"
            )
              return;
            const scope = { host: source, me: repMe, remembered: repRem };
            if (
              !condition(this, scope, rep) ||
              !condition(this, scope, rep.run) ||
              (rep.args.ValidPlayer === "You" && repMe !== owner) ||
              (rep.args.ValidPlayer === "Opponent" && repMe === owner)
            )
              return;
            const child = rep.run;
            let affected = false;
            const replacement = (n: number) =>
              (child.lists.TokenScript ?? []).flatMap((id) => {
                const d = this.tokens.get(id);
                return d ? [{ d, count: n }] : [];
              });
            groups = groups.flatMap((group) => {
              const token = new Card(-1, group.d, owner, "Battlefield");
              token.token = true;
              if (
                !matches(token, rep.filters.ValidToken, scope) ||
                !matches(token, child.filters.ValidCard, scope)
              )
                return [group];
              affected = true;
              if (child.args.Type === "ReplaceToken")
                return replacement(group.count);
              if (child.args.Type === "Amount")
                return [
                  {
                    d: group.d,
                    count:
                      child.args.Amount === "HalfDown"
                        ? Math.floor(group.count / 2)
                        : group.count *
                          (child.args.Amount === "Thrice" ? 3 : 2),
                  },
                ];
              return [group];
            });
            if (affected && child.args.Type === "AddToken")
              groups.push(
                ...replacement(amount(this, scope, child.nums.Amount, 1)),
              );
            if (groups.length > 500) throw new Limit("token groups");
          };
          for (const source of this.field)
            for (const rep of source.rules)
              applyTokRep(source, rep, source.ctrl);
          for (const e of this.effects)
            applyTokRep(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
          const perOpp: (Seat | undefined)[] =
            a.ForEach === "Opponent"
              ? this.players.length > 2
                ? this.order(owner).filter((o) => o !== owner)
                : this.opponents(owner)
              : [undefined];
          for (const forceOpp of perOpp)
          for (const { d, count: total } of groups)
            for (let i = 0; i < total; i++) {
              const modify =
                a.NonLegendary ||
                a.SetPower ||
                a.SetToughness ||
                a.TokenPower ||
                a.TokenToughness ||
                l.AddTypes ||
                l.AddKeywords ||
                l.SetCreatureTypes ||
                a.RemoveCardTypes ||
                a.RemoveCreatureTypes ||
                a.RemoveLandTypes ||
                a.Colors ||
                a.SetColor ||
                a.OverwriteColors ||
                a.NewName;
              let def = d;
              if (modify) {
                let types = d.types.filter(
                  (t) => !a.NonLegendary || t !== "Legendary",
                );
                if (
                  a.RemoveCardTypes ||
                  a.RemoveCreatureTypes ||
                  a.RemoveLandTypes
                )
                  types = stripTypes(types, d.creatureTypes, {
                    removeCardTypes: a.RemoveCardTypes === "True",
                    removeCreatureTypes: a.RemoveCreatureTypes === "True",
                    removeLandTypes: a.RemoveLandTypes === "True",
                  });
                if (l.SetCreatureTypes)
                  types = stripTypes(types, d.creatureTypes, {
                    removeCreatureTypes: true,
                  }).concat(l.SetCreatureTypes);
                if (l.AddTypes) types = types.concat(l.AddTypes);
                const keywords = l.AddKeywords
                  ? d.keywords.concat(l.AddKeywords)
                  : d.keywords;
                let colors = d.colors;
                if (a.SetColor) {
                  const m = parseColorMask(a.SetColor);
                  colors = (m & 31) | (m & 128 ? host.chosenColor : 0);
                } else if (a.Colors || a.OverwriteColors === "True") {
                  const m = a.Colors ? parseColorMask(a.Colors) : 0;
                  const resolved = (m & 31) | (m & 128 ? host.chosenColor : 0);
                  colors =
                    a.OverwriteColors === "True" ? resolved : colors | resolved;
                }
                def = {
                  ...d,
                  name: a.NewName ?? d.name,
                  types,
                  baseTypeMask: typeMask(types),
                  keywords,
                  colors,
                  power:
                    a.SetPower !== undefined
                      ? num("SetPower", d.power)
                      : num("TokenPower", d.power),
                  toughness:
                    a.SetToughness !== undefined
                      ? num("SetToughness", d.toughness)
                      : num("TokenToughness", d.toughness),
                };
              }
              const c = this.card(def, owner, "Battlefield");
              c.token = true;
              c.tapped = a.TokenTapped === "True";
              if (forceOpp) c.mustAttack = forceOpp;
              if (attachTarget) c.attached = attachTarget;
              if (a.TokenAttacking && a.TokenAttacking !== "False")
                this.joinAttack(c, ctx, a.TokenAttacking);
              c.expires =
                a.AtEOT ?? (a.AddTriggers ? "ExileCombat" : undefined);
              if (a.AtEOT === "YourSacrificeUpkeep") c.upkeepSacrifice = me;
              if (a.WithCountersType === "FINALITY") c.finality = true;
              else if (a.WithCountersType) {
                c.counters[a.WithCountersType] =
                  (c.counters[a.WithCountersType] ?? 0) +
                  num("WithCountersAmount");
                if (KEYWORD_COUNTERS.has(a.WithCountersType))
                  c.hasKwCounter = true;
                else if (EXTRA_PT_COUNTERS.has(a.WithCountersType))
                  c.hasExtraPtCounter = true;
              }
              this.enter(c);
              owner.tokensCreatedThisTurn++;
              const firstToken = owner.tokensCreatedThisTurn === 1;
              this.emit("TokenCreated", {
                card: c,
                player: owner,
                firstTime: firstToken,
              });
              if (l.PumpKeywords)
                c.buffs.push({
                  power: 0,
                  toughness: 0,
                  keys: l.PumpKeywords,
                  expires: this.expiry(ctx, a.PumpDuration ?? a.Duration),
                });
              if (a.RememberTokens) ctx.remembered!.push(c);
            }
          if (groups.some((g) => g.count > 0)) {
            const created = groups.reduce((s, g) => s + g.count, 0);
            this.emit("TokenCreatedOnce", {
              player: owner,
              amount: created,
              firstTime: owner.tokensCreatedThisTurn === created,
            });
          }
        }
        break;
      }
      case "ChangeZone":
      case "ChangeZoneAll": {
        if (
          op === "ChangeZone" &&
          a.Defined === "Self" &&
          a.Origin === "Command" &&
          a.Destination === "Exile" &&
          ctx.effectEntry
        ) {
          const entry = ctx.effectEntry;
          this.effects = this.effects.filter(
            (e) =>
              e !== entry &&
              !(
                entry.name &&
                e.name === entry.name &&
                e.host === entry.host &&
                e.rememberedPlayer === entry.rememberedPlayer
              ),
          );
          break;
        }
        const dest = a.Destination as Zone;
        if (
          !["Library", "Battlefield", "Hand", "Exile", "Graveyard"].includes(
            dest,
          )
        )
          break;
        const searchers = a.DefinedPlayer
          ? this.recipients(ctx, a.DefinedPlayer)
          : players.length
            ? players
            : [me];
        for (const searcher of searchers) {
          if (!(searcher instanceof Seat) || searcher.lost) continue;
          if (
            a.Optional &&
            op === "ChangeZone" &&
            searcher !== me &&
            dest !== "Battlefield" &&
            dest !== "Hand"
          )
            continue;
          let list = chosen;
          if (
            f.ChangeType ||
            op === "ChangeZoneAll" ||
            (!a.Defined && !f.ValidTgts && a.Origin === "Hand")
          ) {
            const origins =
              l.Origin ?? (a.Origin ? [a.Origin] : ["Battlefield"]);
            const collectZone = (z: string): Card[] => {
              if (z === "Library") return searcher.Library;
              if (z === "Command") return searcher.Command;
              if (z === "Hand") return searcher.Hand;
              if (z === "Exile")
                return op === "ChangeZoneAll" &&
                  !a.DefinedPlayer &&
                  !a.Defined &&
                  !a.ValidTgts
                  ? this.players.flatMap((pl) => pl.Exile)
                  : searcher.Exile;
              if (z === "Stack")
                return this.stack.filter((i) => i.spell).map((i) => i.host);
              if (z === "Graveyard")
                return op === "ChangeZoneAll" &&
                  !a.DefinedPlayer &&
                  !a.Defined &&
                  !a.ValidTgts
                  ? this.players.flatMap((p) => p.Graveyard)
                  : searcher.Graveyard;
              return this.field;
            };
            const source =
              a.ChangeType?.includes("IsRemembered") &&
              !a.ChangeType.includes("!IsRemembered") &&
              ctx.remembered
                ? ctx.remembered.filter(
                    (c) =>
                      origins.includes("Any") ||
                      origins.includes("All") ||
                      origins.includes(c.zone),
                  )
                : origins.includes("Any") || origins.includes("All")
                  ? [
                      ...this.field,
                      ...this.players.flatMap((p) => [
                        ...p.Graveyard,
                        ...p.Exile,
                        ...p.Hand,
                      ]),
                    ]
                  : origins.flatMap(collectZone);
            list = source.filter(
              (c) =>
                (source !== this.field ||
                  !f.ValidTgts ||
                  !players.length ||
                  c.ctrl === searcher) &&
                matches(c, f.ChangeType ?? f.ValidCards ?? f.Valid, ctx, this),
            );
            if (a.Origin === "Library") {
              const needed =
                [...searcher.Hand, ...searcher.Command].reduce(
                  (n, c) => n | c.def.colors,
                  0,
                ) &
                ~this.field
                  .filter((c) => c.ctrl === searcher)
                  .reduce((n, c) => n | c.def.basicMana, 0);
              const score = (c: Card) =>
                c.def.mv + (c.def.basicMana & needed ? 1 : 0);
              list.sort((x, y) => score(y) - score(x));
            }
            if (
              a.Origin === "Battlefield" &&
              dest === "Hand" &&
              a.AILogic === "NeverBounceItself"
            )
              list.sort(
                (x, y) =>
                  Number(x === host) - Number(y === host) ||
                  Number(y.tapped) - Number(x.tapped),
              );
            else if (a.Chooser) {
              const chooser =
                this.recipients(ctx, a.Chooser).find(
                  (x): x is Seat => x instanceof Seat,
                ) ?? me;
              const goodDest = dest === "Battlefield" || dest === "Hand";
              const wantBest = (chooser === searcher) === goodDest;
              list.sort((x, y) =>
                wantBest ? y.def.mv - x.def.mv : x.def.mv - y.def.mv,
              );
            }
            if (a.Origin === "Hand" && dest === "Battlefield")
              list.sort((a, b) => b.def.mv - a.def.mv);
            if (a.ShareLandType && list.length)
              list = list.filter((c) => c.def === list[0].def);
            if (r.nums.WithTotalCMC !== undefined) {
              let remaining = num("WithTotalCMC");
              list = list.filter(
                (c) => c.def.mv <= remaining && (remaining -= c.def.mv) >= 0,
              );
            }
            if (op !== "ChangeZoneAll") list = list.slice(0, num("ChangeNum"));
          }
          if (
            a.Duration === "UntilHostLeavesPlay" &&
            !this.field.includes(host)
          )
            break;
          const moved: Card[] = [];
          if (
            a.Origin === "Library" &&
            dest === "Library" &&
            a.Shuffle !== "False" &&
            a.NoShuffle !== "True"
          )
            this.shuffle(searcher.Library);
          if (a.RandomOrder === "True" && dest === "Library")
            this.shuffle(list);
          for (const c of list) {
            if (c.zone === dest) {
              if (dest === "Library") this.bottom(c, num("LibraryPosition", 0));
              moved.push(c);
              continue;
            }
            if (
              l.Origin &&
              !l.Origin.includes(c.zone) &&
              !l.Origin.includes("Any") &&
              !l.Origin.includes("All")
            )
              continue;
            if (c.zone === "Stack") {
              const i = this.stack.findIndex((x) => x.spell && x.host === c);
              if (i < 0 && c !== host) continue;
              if (i >= 0) this.stack.splice(i, 1);
            }
            const follow =
              r.next?.op === "DelayedTrigger" ? r.next.run : r.next;
            const blink =
              dest === "Exile" &&
              follow?.op === "ChangeZone" &&
              (follow.args.Origin === "Exile" ||
                follow.args.Origin === "Any") &&
              follow.args.Destination === "Battlefield";
            const attachTo =
              dest === "Battlefield" && a.AttachedTo
                ? this.recipients(ctx, a.AttachedTo).find(
                    (x): x is Card =>
                      x instanceof Card && this.field.includes(x),
                  )
                : undefined;
            if (
              dest === "Battlefield" &&
              a.Transformed === "True" &&
              !(c.front ?? c.def).transform
            )
              continue;
            const next = this.move(
              c,
              dest,
              a.GainControl === "True" ? me : c.owner,
              a.Tapped === "True",
              undefined,
              attachTo,
              false,
              blink,
              a.WithCountersType || r.staticEffect || a.Transformed === "True"
                ? {
                    effect: r.staticEffect,
                    counter: a.WithCountersType,
                    amount: num("WithCountersAmount"),
                    source: me,
                    transformed: a.Transformed === "True",
                  }
                : undefined,
            );
            if (next) {
              if (
                a.Duration === "UntilHostLeavesPlay" &&
                dest === "Exile" &&
                !next.token
              )
                host.exiled.push(next);
              if (c.zone === "Battlefield" && dest !== "Battlefield" && !blink)
                this.recordRemoval(me, c);
              if (r === host.def.unearth) {
                next.unearth = true;
                next.expires = "Exile";
                next.buffs.push({
                  power: 0,
                  toughness: 0,
                  keys: ["Haste"],
                  expires: this.expiry(ctx, "Permanent"),
                });
              }
              if (dest === "Library" && a.LibraryPosition)
                this.bottom(next, num("LibraryPosition"));
              if (dest === "Library" && a.Shuffle === "True")
                this.shuffle(next.owner.Library);
              if (
                a.Attacking &&
                a.Attacking !== "False" &&
                dest === "Battlefield"
              )
                this.joinAttack(next, ctx, a.Attacking);
              if (next.zone === "Exile" && !next.token) host.linked.push(next);
              moved.push(next);
            }
          }
          if (
            a.Origin === "Library" &&
            dest !== "Library" &&
            a.Shuffle !== "False" &&
            a.NoShuffle !== "True"
          )
            this.shuffle(searcher.Library);
          // A linked effect follows only the new objects produced by this
          // instruction. Independent targets still refer to their old objects.
          if (
            dest === "Battlefield" &&
            (r.next?.args.Defined === "Targeted" ||
              r.next?.args.AttachedTo === "Targeted") &&
            moved.length
          ) {
            ctx.target = moved[0];
            ctx.targets = moved;
          }
          if (a.ForgetChanged)
            ctx.remembered = ctx.remembered?.filter((c) => !list.includes(c));
          if (a.ForgetOtherRemembered === "True") {
            ctx.remembered = [];
            host.remembered = [];
          }
          if (a.RememberChanged || a.RememberTargets) {
            ctx.remembered = moved;
            host.remembered = moved.slice();
          } else if (a.RememberLKI) ctx.remembered = list;
          else if (
            dest === "Battlefield" &&
            a.Defined?.includes("Remembered") &&
            !a.ForgetChanged &&
            moved.length
          )
            ctx.remembered = moved;
          if (a.Unimprint === "True") host.imprinted = [];
          if (a.Imprint === "True" && moved.length) {
            if (a.ImprintLast === "True") host.imprinted = [moved.at(-1)!];
            else host.imprinted.push(...moved);
          }
        }
        break;
      }
      case "DigUntil": {
        if (a.ForgetOtherRemembered === "True") ctx.remembered = [];
        for (const p of players) {
          let left = num("Amount");
          const rest: Card[] = [],
            found: Card[] = [];
          for (const c of p.Library.slice().reverse()) {
            if (left <= 0) break;
            if (matches(c, f.Valid, ctx)) {
              found.push(c);
              left--;
            } else rest.push(c);
          }
          // DigUntilEffect uses one zone table per revealed card when
          // both destinations are the same. Keep the actual reveal order.
          if (a.FoundDestination === "Exile" && a.RevealedDestination === "Exile") {
            const hits = new Set(found);
            const count = found.length + rest.length;
            if (!count) continue;
            for (const c of p.Library.slice(-count).reverse()) {
              this.batch++;
              const x = this.move(c, "Exile", p);
              if (!x) continue;
              const hit = hits.has(c);
              if (a.RememberChanged || (hit ? a.RememberFound : a.RememberRevealed))
                (ctx.remembered ??= []).push(x);
              if (hit && a.ImprintFound === "True") host.imprinted.push(x);
            }
            continue;
          }
          if (a.RevealRandomOrder === "True") this.shuffle(rest);
          for (const [list, zone, pos, isFound] of [
            [rest, a.RevealedDestination, "RevealedLibraryPosition", false],
            [found, a.FoundDestination, "FoundLibraryPosition", true],
          ] as const) {
            if (!zone) continue;
            for (const c of list.reverse()) {
              if (zone === "Library") this.bottom(c, num(pos, 0));
              else {
                const x = this.move(c, zone as Zone, p, a.Tapped === "True");
                if (x) {
                  if (
                    a.RememberChanged ||
                    (isFound && a.RememberFound) ||
                    (!isFound && a.RememberRevealed)
                  )
                    (ctx.remembered ??= []).push(x);
                  if (isFound && a.ImprintFound === "True")
                    host.imprinted.push(x);
                }
              }
            }
          }
        }
        break;
      }
      case "Cleanup":
        if (a.ClearImprinted === "True") host.imprinted = [];
        if (a.ClearChosenCard === "True") host.chosenCards = [];
        if (a.ClearChosenPlayer === "True") host.chosenPlayer = undefined;
        if (
          a.ClearRemembered === "True" ||
          (!a.ClearImprinted &&
            !a.ClearChosenCard &&
            !a.ClearChosenPlayer &&
            a.ClearRemembered !== "False")
        ) {
          ctx.remembered = [];
          host.remembered = [];
        }
        break;
      case "Connive":
        for (const c of chosen) {
          const count = num("ConniveNum"),
            p = c.ctrl;
          this.draw(p, count);
          let nonland = 0;
          for (const card of p.Hand.slice()
            .sort((x, y) => y.def.mv - x.def.mv)
            .slice(0, count)) {
            if (!card.is("Land")) nonland++;
            this.discard(card);
          }
          if (nonland && this.field.includes(c))
            this.addCounter(c, "P1P1", nonland, p);
        }
        break;
      case "Radiation":
        for (const p of players) {
          const delta = num("Num", 0);
          if (delta > 0) this.addPlayerCounter(p, "RAD", delta, me);
          else p.rad = Math.max(0, p.rad + delta);
        }
        break;
      case "Mill": {
        if (a.ForgetOtherRemembered === "True") ctx.remembered = [];
        const moved = this.mill(players, num("NumCards"));
        if (
          a.RememberMilled ||
          a.RememberChanged ||
          a.RememberRevealed === "True"
        )
          (ctx.remembered ??= []).push(...moved);
        if (a.Imprint === "True") host.imprinted.push(...moved);
        break;
      }
      case "Discard":
      case "Scry":
      case "Surveil":
      case "Dig":
        for (const p of players) {
          if (op === "Discard") {
            let pick: Card[];
            if (a.Mode === "Defined") {
              // DiscardEffect:147 uses PlayerActionConfirmMode.Random, which
              // DiscardAi.confirmAction always accepts for both self and opponents.
              pick = a.DefinedCards
                ? this.recipients(ctx, a.DefinedCards).filter(
                    (x): x is Card => x instanceof Card && x.zone === "Hand",
                  )
                : [];
            } else if (a.Mode === "Hand") {
              // DiscardEffect:164 uses PlayerActionConfirmMode.Random -> always confirms.
              pick = p.Hand.slice();
            } else if (a.Mode === "Random") {
              // DiscardEffect:189 uses PlayerActionConfirmMode.Random -> always confirms.
              const pool = p.Hand.slice();
              const k = Math.min(pool.length, Math.max(0, num("NumCards")));
              pick = [];
              for (let i = 0; i < k; i++)
                pick.push(pool.splice(this.random(pool.length), 1)[0]);
            } else {
              // Chosen-card path (DiscardEffect:258): Optional sets min = 0.
              // When the chooser is the discarder (TgtChoose, or YouChoose on self),
              // AiController.getCardsToDiscard(0, max) returns empty unless
              // AILogic is Always or UnlessAtLife.<N> triggers.
              // When chooser != discarder (YouChoose on opponent),
              // ComputerUtil.getCardsToDiscardFromOpponent picks up to max.
              const chooser = a.Mode?.endsWith("YouChoose")
                ? me
                : a.Mode === "RevealTgtChoose" && ctx.target instanceof Seat
                  ? ctx.target
                  : p;
              const max = a.AnyNumber
                ? p.Hand.length
                : Math.min(p.Hand.length, Math.max(0, num("NumCards")));
              let want = max;
              if (a.Optional && p === chooser) {
                const logic = a.AILogic ?? "";
                if (logic === "Always" && max > 0) want = 1;
                else if (
                  logic.startsWith("UnlessAtLife.") &&
                  max > 0 &&
                  p.life <= Number(logic.slice("UnlessAtLife.".length))
                )
                  want = 1;
                else want = 0;
              }
              pick = want
                ? p.Hand.slice()
                    .sort((x, y) => y.def.mv - x.def.mv)
                    .slice(0, want)
                : [];
            }
            for (const c of pick) {
              const moved = this.discard(c);
              if (moved && a.RememberDiscarded)
                (ctx.remembered ??= []).push(moved);
            }
            continue;
          }
          const count = num(
            op === "Dig"
              ? "DigNum"
              : op === "Surveil"
                ? a.Amount
                  ? "Amount"
                  : "SurveilNum"
                : "ScryNum",
          );
          if (count <= 0) continue;
          const top = p.Library.slice(-count).reverse();
          if (op === "Scry" || op === "Surveil") {
            const need =
              this.field.filter((c) => c.ctrl === p && c.is("Land")).length < 4;
            for (const c of top)
              if (c.is("Land") !== need) {
                if (op === "Surveil") this.move(c, "Graveyard");
                else {
                  p.Library.splice(p.Library.indexOf(c), 1);
                  p.Library.unshift(c);
                }
              }
            if (op === "Scry")
              this.emit("Scry", { player: p, amount: top.length });
          } else {
            if (a.ForgetOtherRemembered === "True") ctx.remembered = [];
            if (a.RestRandomOrder === "True") this.shuffle(top);
            // Dig explicitly permits the chooser to see this window.
            if (a.ForceRevealToController === "True" && p === me)
              top.sort(
                (x, y) =>
                  Number(matches(y, f.ChangeValid, ctx)) -
                    Number(matches(x, f.ChangeValid, ctx)) ||
                  y.def.mv - x.def.mv,
              );
            let left = num("ChangeNum");
            for (const c of top) {
              const chosen = left > 0 && matches(c, f.ChangeValid, ctx);
              const zone = chosen
                ? (left--, a.DestinationZone ?? "Hand")
                : (a.DestinationZone2 ?? "Library");
              if (zone === "Library") {
                this.bottom(
                  c,
                  chosen
                    ? num("LibraryPosition", -1)
                    : num("LibraryPosition2", -1),
                );
                if (a.RememberRevealed === "True")
                  (ctx.remembered ??= []).push(c);
              } else if (
                ["Hand", "Exile", "Battlefield", "Graveyard"].includes(zone)
              ) {
                const moved = this.move(
                  c,
                  zone as Zone,
                  a.GainControl === "True" ? me : p,
                  a.Tapped === "True",
                );
                if (
                  moved &&
                  (a.RememberChanged ||
                    a.RememberMilled ||
                    a.RememberRevealed === "True")
                )
                  (ctx.remembered ??= []).push(moved);
                if (moved && moved.zone === "Exile" && !moved.token)
                  host.linked.push(moved);
                if (moved && a.Imprint === "True") host.imprinted.push(moved);
              }
            }
          }
        }
        break;
      case "RollDice": {
        const sides = num("Sides", 6),
          count = num("Amount");
        const extra = this.field.filter(
          (c) =>
            c.ctrl === me &&
            c.def.rules.some(
              (v) =>
                v.kind === "replace" &&
                v.op === "RollDice" &&
                v.level <= c.level &&
                v.run?.op === "ReplaceEffect" &&
                !v.blocked &&
                !v.run.blocked &&
                v.run.args.VarName === "Number",
            ),
        ).length;
        const ignore = extra + num("IgnoreLower", 0);
        this.budget(Math.max(0, count + extra));
        const rolls = Array.from(
          { length: count + extra },
          () => 1 + this.random(sides),
        )
          .sort((a, b) => a - b)
          .slice(ignore);
        const total = rolls.reduce((x, y) => x + y, 0) + num("Modifier", 0);
        for (const roll of rolls)
          this.emit("RolledDie", { player: me, amount: roll, highest: sides });
        this.emit("RolledDieOnce", { player: me, amount: total });
        if (a.ResultSVar) (ctx.vars ??= {})[a.ResultSVar] = total;
        const branch = r.rolls.find((x) => x.lo <= total && x.hi >= total);
        if (branch) this.branch(ctx, branch.run);
        break;
      }
      case "StoreSVar":
        if (["Number", "Calculate", "CountSVar"].includes(a.Type)) {
          const val = num("Expression", 0);
          (ctx.vars ??= {})[a.SVar] = val;
          (host.vars ??= {})[a.SVar] = val;
        }
        break;
      case "Repeat": {
        let iterations = 0;
        if (r.run)
          do {
            const before = ctx.vars?.[a.RepeatCheckSVar],
              serial = this.serial;
            this.effect(ctx, r.run);
            if (
              before === ctx.vars?.[a.RepeatCheckSVar] &&
              this.serial === serial &&
              compare(before ?? 0, r.comparisons.RepeatSVarCompare)
            ) {
              if (a.RepeatOptional) break;
              throw new Limit("actions");
            }
          } while (
            (!a.RepeatOptional || ++iterations < 20) &&
            a.RepeatCheckSVar &&
            compare(
              ctx.vars?.[a.RepeatCheckSVar] ?? 0,
              r.comparisons.RepeatSVarCompare,
            )
          );
        break;
      }
      case "CopySpellAbility": {
        const direct = ctx.countered?.get(r);
        const originals = direct
          ? [direct]
          : cards
              .map((card) =>
                this.stack.find((i) => i.host === card && i.spell),
              )
              .filter((x): x is Item => !!x);
        for (const original of originals) {
          const card = original.host;
          for (let i = 0; i < num("Amount"); i++) {
            this.budget();
            let duplicate: Item;
            if (original.spell) {
              let copyDef = card.def;
              if (
                l.AddTypes?.length ||
                l.AddKeywords?.length ||
                a.NonLegendary
              ) {
                const copyTypes = card.def.types
                  .filter((t) => !a.NonLegendary || t !== "Legendary")
                  .concat(l.AddTypes ?? []);
                copyDef = {
                  ...card.def,
                  types: copyTypes,
                  baseTypeMask: typeMask(copyTypes),
                  keywords: l.AddKeywords?.length
                    ? card.def.keywords.concat(l.AddKeywords)
                    : card.def.keywords,
                };
              }
              const copy = this.card(copyDef, me, "Stack");
              copy.token = true;
              copy.x = card.x;
              duplicate = {
                ...original,
                host: copy,
                me,
                announced: new Map(original.announced),
                modes: original.modes?.map((m) => ({
                  ...m,
                  ctx: {
                    ...m.ctx,
                    host: copy,
                    me,
                    announced: new Map(m.ctx.announced),
                  },
                })),
              };
            } else {
              duplicate = {
                ...original,
                me,
                announced: new Map(original.announced),
                modes: original.modes?.map((m) => ({
                  ...m,
                  ctx: {
                    ...m.ctx,
                    me,
                    announced: new Map(m.ctx.announced),
                  },
                })),
              };
            }
            if (a.MayChooseTarget && duplicate.rule?.filters.ValidTgts) {
              const retarget: Item = {
                ...duplicate,
                announced: undefined,
                countered: undefined,
              };
              if (this.aim(retarget)) Object.assign(duplicate, retarget);
            }
            this.stack.push(duplicate);
            if (original.spell)
              this.emit("SpellCopy", { card: duplicate.host, player: me });
          }
        }
        break;
      }
      case "Counter": {
        const entry =
          ctx.countered?.get(r) ??
          (a.Defined === "TriggeredSpellAbility"
            ? this.stack.find((i) => i.host === event?.card && i.spell)
            : undefined);
        const index = entry ? this.stack.indexOf(entry) : -1;
        if (index >= 0 && !this.cantBeCountered(entry!, host)) {
          const [removed] = this.stack.splice(index, 1);
          if (removed.spell)
            this.move(
              removed.host,
              a.Destination === "Exile" || a.Destination === "Hand"
                ? a.Destination
                : "Graveyard",
            );
        }
        break;
      }
      case "Charm": {
        if (!ctx.modes) {
          const item = { ...ctx, rule: r };
          if (this.aim(item)) ctx.modes = item.modes;
        }
        for (const m of ctx.modes ?? []) {
          if (a.ChoiceRestriction === "ThisTurn") host.chosenTurn.add(m.rule);
          if (a.ChoiceRestriction === "ThisGame") host.chosenGame.add(m.rule);
          this.effect({ ...m.ctx, host, me }, m.rule);
        }
        break;
      }
      case "AddPhase":
        this.extra++;
        break;
      case "BecomeMonarch":
        for (const p of players) this.monarch = p;
        break;
      case "TakeInitiative":
        for (const p of players) this.take(p);
        break;
      case "Venture":
        for (const p of players) this.venture(p, false);
        break;
    }
    if (r.next && runNext) this.branch(ctx, r.next);
  }
  branch(ctx: Context, rule: Rule) {
    const picked = ctx.announced?.get(rule);
    if (picked) {
      this.effect(
        { ...ctx, parent: ctx.targets, target: picked[0], targets: picked },
        rule,
      );
      return true;
    }
    if (!rule.filters.ValidTgts) {
      this.effect(ctx.targets ? { ...ctx, parent: ctx.targets } : ctx, rule);
      return true;
    }
    const next = { ...ctx, rule };
    if (!this.aim(next)) return false;
    this.effect(next, rule);
    return true;
  }
  take(p: Seat) {
    this.initiative = p;
    this.venture(p, true);
  }
  // Fixed legal paths through Lost Mine and Undercity. A venture continues
  // the current dungeon, including when initiative changes hands.
  venture(p: Seat, initiative: boolean) {
    if (!p.rooms) p.underground = initiative;
    const room = ++p.rooms;
    const token = (id: string) => {
      const d = this.tokens.get(id);
      if (d) {
        const c = this.card(d, p, "Battlefield");
        c.token = true;
        this.enter(c);
      }
    };
    const boost = (n: number) => {
      const c = this.field
        .filter((c) => c.ctrl === p && c.creature)
        .sort((a, b) => b.power - a.power)[0];
      if (c) c.counters.P1P1 = (c.counters.P1P1 ?? 0) + n;
    };
    if (p.underground) {
      if (room === 1) {
        const c = p.Library.find((c) => c.is("Basic") && c.is("Land"));
        if (c) this.move(c, "Hand");
        this.shuffle(p.Library);
      }
      if (room === 2) boost(2);
      if (room === 3) {
        const o = this.opponents(p)
          .filter((o) => !o.hexproof && !o.shroud)
          .sort((a, b) => a.life - b.life)[0];
        if (o) {
          o.life -= 5;
          p.observations.damage += 5;
        }
      }
      if (room === 4) token("c_a_treasure_sac");
      if (room === 5) {
        const top = p.Library.slice(-10);
        const c = top
          .filter((c) => c.creature)
          .sort((x, y) => y.def.mv - x.def.mv)[0];
        if (c) {
          const next = this.move(c, "Battlefield")!;
          next.counters.P1P1 = (next.counters.P1P1 ?? 0) + 3;
          next.buffs.push({ power: 0, toughness: 0, keys: ["Hexproof"] });
        }
        for (const other of top)
          if (other !== c) {
            p.Library.splice(p.Library.indexOf(other), 1);
            p.Library.unshift(other);
          }
      }
    } else {
      if (
        room === 1 &&
        p.Library.at(-1)?.is("Land") &&
        p.Hand.some((c) => c.is("Land"))
      )
        p.Library.unshift(p.Library.pop()!);
      if (room === 2) token("r_1_1_goblin");
      if (room === 3) boost(1);
      if (room === 4) this.draw(p);
    }
    this.emit("RoomEntered", { player: p });
    if (room === (p.underground ? 5 : 4)) {
      p.rooms = 0;
      p.completed++;
      this.emit("DungeonCompleted", { player: p });
    }
  }
}
