// Simplified stack, state actions and effects following Forge 2.0.14
// forge-game (Card-Forge contributors, GPL-3.0). No script text at runtime.
import type { Rule, Script } from "./compile.ts";
import type { Deck } from "./deck.ts";
import {
  Card,
  Seat,
  amount,
  compare,
  condition,
  layers,
  matches,
  type Event,
  type Context,
  type Zone,
} from "./model.ts";
import { quote } from "./mana.ts";

export interface Item extends Context {
  rule?: Rule;
  spell?: boolean;
  trigger?: Rule;
}
export class Limit extends Error {}
export class Game {
  players: Seat[];
  field: Card[] = [];
  active: Seat;
  stack: Item[] = [];
  pending: Item[] = [];
  initiative?: Seat;
  monarch?: Seat;
  extra = 0;
  serial = 0;
  actions = 0;
  turn = 0;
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
  respond?: (item: Item) => boolean;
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
  budget(n = 1) {
    if (
      (this.actions += n) > 12000 ||
      this.field.length > 350 ||
      this.stack.length + this.pending.length > 500
    )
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
  opponents(p: Seat) {
    return this.players.filter((o) => o !== p && !o.lost);
  }
  draw(p: Seat, n = 1) {
    for (let i = 0; i < n && !p.lost; i++) {
      const c = p.Library.pop();
      if (!c) {
        p.lost = true;
        break;
      }
      c.zone = "Hand";
      p.Hand.push(c);
      this.seen(c);
      this.emit("Drawn", { player: p, card: c });
    }
  }
  gain(p: Seat, n: number) {
    if (n > 0) {
      p.life += n;
      p.gained += n;
      this.emit("LifeGained", { player: p, amount: n });
    }
  }
  hit(source: Card, target: Seat | Card, n: number, combat = false) {
    if (!Number.isFinite(n)) throw new Limit("invalid amount");
    if (n <= 0 || (target instanceof Card && target.protectsFrom(source)))
      return;
    if (target instanceof Seat) {
      target.life -= n;
      if (combat && source.commander)
        target.damage.set(source.def, (target.damage.get(source.def) ?? 0) + n);
      if (combat && target !== source.ctrl) {
        source.ctrl.stats.dmg.push([source.ctrl.stats.t, n]);
        if (this.initiative === target) this.take(source.ctrl);
        if (this.monarch === target) this.monarch = source.ctrl;
      }
    } else {
      if (target.is("Planeswalker")) target.counters.LOYALTY -= n;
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
  }
  emit(mode: string, event: Event, observers = this.field) {
    for (const host of observers)
      for (const r of host.def.rules) {
        if (
          r.kind !== "on" ||
          (r.op !== mode &&
            !(mode === "ChangesZone" && r.op === "ChangesZoneAll")) ||
          !r.run ||
          r.level > host.level
        )
          continue;
        const me = host.ctrl,
          ctx = { host, me, event },
          a = r.args,
          l = r.lists,
          f = r.filters;
        if (
          mode === "SpellCast" &&
          host === event.card &&
          !f.ValidCard?.some((group) => group.some((t) => t.key === "Self"))
        )
          continue;
        if (
          r.op === "ChangesZoneAll" &&
          (!event.card ||
            !matches(event.card, f.ValidCards, ctx) ||
            this.pending.some((i) => i.host === host && i.trigger === r))
        )
          continue;
        if (
          (a.ActivationLimit || a.ResolvedLimit || a.FirstTime) &&
          host.used.has(r)
        )
          continue;
        if (l.Phase && !l.Phase.includes(event.phase!)) continue;
        if (
          l.Origin &&
          !l.Origin.includes("Any") &&
          !l.Origin.includes(event.origin!)
        )
          continue;
        if (
          l.Destination &&
          !l.Destination.includes("Any") &&
          !l.Destination.includes(event.destination!)
        )
          continue;
        const who = a.ValidPlayer ?? a.ValidActivatingPlayer;
        if (
          (who === "You" && event.player !== me) ||
          (who === "Opponent" && event.player === me)
        )
          continue;
        if (
          (f.ValidCard || f.ValidSource) &&
          (!event.card ||
            !matches(event.card, f.ValidCard ?? f.ValidSource, ctx))
        )
          continue;
        if (
          f.ValidTarget &&
          (!event.victim || !matches(event.victim, f.ValidTarget, ctx))
        )
          continue;
        if (a.CombatDamage && !!event.combat !== (a.CombatDamage === "True"))
          continue;
        if (
          l.ValidResult &&
          !l.ValidResult.some((x, i) =>
            x === "Highest"
              ? event.amount === event.highest
              : r.results?.[i] === event.amount,
          )
        )
          continue;
        if (
          (a.FirstAttack && event.card?.attacks !== 1) ||
          (a.Alone && this.field.filter((c) => c.attacking).length !== 1)
        )
          continue;
        if (a.ClassLevel && host.level !== r.nums.ClassLevel) continue;
        if (!condition(this, ctx, r)) continue;
        if (a.ActivationLimit || a.ResolvedLimit || a.FirstTime)
          host.used.add(r);
        this.pending.push({ ...ctx, rule: r.run, trigger: r });
      }
  }
  playLand(c: Card) {
    const after = this.move(
      c,
      "Battlefield",
      c.ctrl,
      false,
      undefined,
      undefined,
      true,
    );
    if (!after) return;
    this.emit("LandPlayed", { card: after, player: c.ctrl, origin: c.zone });
    c.ctrl.stats.land.push(c.ctrl.stats.t);
    this.priority();
  }
  move(
    c: Card,
    to: Zone,
    ctrl = c.owner,
    tapped = false,
    observers?: Card[],
    attach?: Card,
    asLand = false,
  ) {
    if (c.finality && to === "Graveyard") to = "Exile";
    if (c.commander && to === "Library") to = "Command";
    const from = c.zone,
      who = c.owner;
    if (from === "Battlefield" && !observers) observers = this.field.slice();
    if (from !== "Stack") {
      const list = from === "Battlefield" ? this.field : who[from];
      const i = list.indexOf(c);
      if (i < 0) return;
      list.splice(i, 1);
    }
    const after = this.card(c.front ?? c.def, who, to);
    if (to === "Battlefield" && c.def.landFace && asLand) {
      after.front = c.def;
      after.def = c.def.landFace;
      after.types = after.def.types;
      after.keys = after.def.keywords;
    }
    after.commander = c.commander;
    after.casts = c.casts;
    if (from === "Stack") after.x = c.x;
    if (to === "Stack") after.castFrom = from;
    if (to === "Battlefield") {
      after.base = after.ctrl = ctrl;
      after.tapped = tapped;
      after.attached = attach;
      this.enter(after, from);
    } else if (to !== "Stack" && !c.token) {
      if (c.commander && to !== "Hand" && to !== "Library")
        after.zone = "Command";
      who[
        after.zone as "Command" | "Hand" | "Library" | "Graveyard" | "Exile"
      ].push(after);
      if (to === "Hand") this.seen(after);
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
    this.trace?.(c.def.name + " " + from + " -> " + after.zone);
    return after;
  }
  enter(c: Card, from: Zone = "Stack") {
    this.budget();
    const ctx = { host: c, me: c.ctrl };
    for (const r of c.def.rules) {
      if (r.level > c.level || !condition(this, ctx, r)) continue;
      if (r.kind === "replace" && r.op === "Moved" && r.run)
        this.effect(ctx, r.run);
      if (r.kind === "enter") this.effect(ctx, r);
    }
    this.field.push(c);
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
  die(cards: Card[], to: Zone = "Graveyard") {
    const observers = this.field.slice();
    for (const c of [...cards])
      if (this.field.includes(c)) this.move(c, to, c.owner, false, observers);
  }
  state() {
    for (;;) {
      this.budget();
      layers(this);
      for (const p of this.players)
        if (p.life <= 0 || [...p.damage.values()].some((v) => v >= 21))
          p.lost = true;
      const legends = new Map<Seat, Set<Script>>(),
        dead: Card[] = [];
      for (const c of this.field) {
        if (c.attached && !this.field.includes(c.attached))
          c.attached = undefined;
        if (
          (c.creature &&
            (c.toughness <= 0 ||
              (!c.has("Indestructible") &&
                (c.deadly || c.damage >= c.toughness)))) ||
          (c.is("Aura") && !c.attached) ||
          (c.is("Planeswalker") && !(c.counters.LOYALTY > 0))
        ) {
          dead.push(c);
          continue;
        }
        if (!c.is("Legendary")) continue;
        if (!legends.has(c.ctrl)) legends.set(c.ctrl, new Set());
        const seen = legends.get(c.ctrl)!;
        if (seen.has(c.def)) dead.push(c);
        seen.add(c.def);
      }
      if (!dead.length) return;
      this.die(dead);
    }
  }
  legal(ctx: Context, r: Rule) {
    const options: (Card | Seat)[] =
      r.op === "Counter"
        ? this.stack.filter((i) => i.spell).map((i) => i.host)
        : r.args.Origin === "Graveyard" || r.args.TgtZone === "Graveyard"
          ? this.players.flatMap((p) => p.Graveyard)
          : [...this.field, ...this.players.filter((p) => !p.lost)];
    return options.filter(
      (t) =>
        matches(t, r.filters.ValidTgts, ctx) &&
        (!(t instanceof Card) ||
          t.zone !== "Battlefield" ||
          (!t.protectsFrom(ctx.host) &&
            !t.has("Shroud") &&
            (t.ctrl === ctx.me || !t.has("Hexproof")))),
    );
  }
  aim(item: Item) {
    const r = item.rule;
    if (!r?.filters.ValidTgts) return true;
    item.target = this.choose(this.legal(item, r), r, item);
    return !!item.target;
  }
  play(c: Card, r?: Rule) {
    const p = c.ctrl,
      spell = !r;
    const rule = r ?? c.def.rules.find((a) => a.args.SP);
    if (
      r &&
      (c.zone !== "Battlefield" ||
        !this.field.includes(c) ||
        !r.args.AB ||
        !c.def.rules.includes(r) ||
        (r.op === "Level" && r.level !== c.level + 1) ||
        !condition(this, { host: c, me: p }, r))
    )
      return false;
    if (
      spell &&
      (!(p.Command.includes(c) || p.available.includes(c)) ||
        c.is("Land") ||
        c.def.missing.includes("script missing"))
    )
      return false;
    const item: Item = { host: c, me: p, rule, spell };
    if (!this.aim(item)) return false;
    const q = quote(this, p, c, r);
    if (!q) return false;
    const { x } = q;
    item.x = x;
    this.pay(p, c, q);
    if (spell) {
      if (c.zone === "Command") {
        c.casts++;
        p.commandCasts++;
      }
      item.host = this.move(c, "Stack")!;
      item.host.x = x;
      p.castThisTurn.push(item.host);
      p.stats.cast.push([p.stats.t, c.def.name]);
      this.emit("SpellCast", { card: item.host, player: p }, [
        ...this.field,
        item.host,
      ]);
    } else c.used.add(r!);
    this.stack.push(item);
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

    for (const tap of pay.taps) {
      const source = this.field.find((c) => c.id === tap.card)!;
      source.tapped = true;
      this.emit("Taps", { card: source, player: p });
      if (tap.sacrifice) this.die([source]);
    }
    p.pool = pay.pool;
    p.life -= pay.life + price.life;
    if (price.tap) {
      c.tapped = true;
      this.emit("Taps", { card: c, player: p });
    }
    if (price.sac) this.die([c]);

    if (price.loyalty) c.counters.LOYALTY += price.loyalty;
    if (discard) this.move(discard, "Graveyard");
    if (victims.length) this.die(victims);
  }
  priority() {
    for (;;) {
      this.state();
      if (this.players.filter((p) => !p.lost).length < 2) return;
      const pending = this.pending.splice(0);
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[(this.active.id + i) % this.players.length];
        for (const item of pending)
          if (item.me === p && this.aim(item)) this.stack.push(item);
      }
      if (!this.stack.length) return;
      if (this.respond?.(this.stack.at(-1)!)) continue;
      const item = this.stack.pop()!,
        { host, rule, spell, target } = item;
      const ok =
        (!rule?.filters.ValidTgts ||
          (!!target && this.legal(item, rule).includes(target))) &&
        (!item.trigger || condition(this, item, item.trigger));
      if (spell && ok && !host.is("Instant") && !host.is("Sorcery")) {
        this.move(
          host,
          "Battlefield",
          item.me,
          false,
          undefined,
          target instanceof Card ? target : undefined,
        );
      } else {
        if (ok && rule) {
          if (item.trigger && rule.args.AB && rule.args.Cost) {
            const q = quote(this, item.me, host, rule);
            if (!q || (q.price.tap && !this.field.includes(host))) continue;
            this.pay(item.me, host, q);
          }
          this.effect(item, rule);
        }
        if (spell) this.move(host, "Graveyard");
      }
    }
  }
  recipients(ctx: Context, defined?: string): (Seat | Card)[] {
    const { host, me, target, event } = ctx;
    switch (defined) {
      case "You":
        return [me];
      case "Player":
        return this.players.filter((p) => !p.lost);
      case "Player.Opponent":
      case "Opponent":
        return this.opponents(me);
      case "Self":
      case "ReplacedCard":
        return [host];
      case "Remembered":
        return ctx.remembered ?? [];
      case "TriggeredCardController":
      case "TriggeredSourceController":
        return [event?.card?.ctrl ?? me];
      case "TriggeredPlayer":
        return event?.player ? [event.player] : [];
      case "TriggeredTarget":
        return event?.victim ? [event.victim] : [];
      case "TriggeredNewCardLKICopy":
      case "TriggeredCard":
        return event?.after ? [event.after] : event?.card ? [event.card] : [];
      case "TriggeredCardLKICopy":
      case "TriggeredAttackerLKICopy":
        return event?.card ? [event.card] : [];
      case "TargetedController":
        return target instanceof Card ? [target.ctrl] : [];
      case "TargetedOwner":
        return target instanceof Card ? [target.owner] : [];
      case "TopOfLibrary":
        return me.Library.length ? [me.Library.at(-1)!] : [];
      default:
        return target ? [target] : [];
    }
  }
  effect(ctx: Context, r: Rule) {
    this.budget();
    if (!condition(this, ctx, r)) return;
    const { me, host, event } = ctx,
      { op, args: a, filters: f, lists: l } = r;
    const num = (key: string, d = 1) => {
      const result = amount(this, ctx, r.nums[key], d);
      if (!Number.isFinite(result)) throw new Limit("invalid amount");
      return result;
    };
    const targets = f.Defined
      ? this.field.filter((c) => matches(c, f.Defined, ctx))
      : this.recipients(ctx, a.Defined);
    const players = targets.filter((x): x is Seat => x instanceof Seat);
    if (!players.length && !a.Defined && !f.ValidTgts) players.push(me);
    const cards =
      f.ValidCards || f.Valid
        ? this.field.filter((c) => matches(c, f.ValidCards ?? f.Valid, ctx))
        : targets.filter((x): x is Card => x instanceof Card);
    const chosen =
      cards.length || f.ValidTgts || a.Defined || f.ValidCards || f.Valid
        ? cards
        : [host];
    const n = num("CounterNum");
    switch (op) {
      case "Explore":
        for (const c of cards) {
          const p = c.ctrl,
            top = p.Library.at(-1);
          if (top?.is("Land")) this.move(top, "Hand");
          else {
            c.counters.P1P1 = (c.counters.P1P1 ?? 0) + 1;
            if (
              top &&
              (top.def.mv >
                this.field.filter((x) => x.ctrl === p && x.is("Land")).length ||
                p.Hand.length >= 5)
            )
              this.move(top, "Graveyard");
          }
        }
        break;
      case "Effect":
        if (r.staticEffect?.args.MayPlay === "True")
          for (const c of ctx.remembered ?? [])
            if (c.zone === "Exile" && c.owner === me) {
              c.playUntil =
                a.Duration === "Permanent"
                  ? Infinity
                  : me.stats.t +
                    (a.Duration === "UntilTheEndOfYourNextTurn" ? 1 : 0);
              this.seen(c);
            }
        break;
      case "Draw":
        for (const p of players) this.draw(p, num("NumCards"));
        break;
      case "LoseLife":
        for (const p of players) p.life -= num("LifeAmount");
        break;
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
                      (p) => a.ValidPlayers !== "Opponent" || p !== me,
                    )
                  : []),
              ]
            : targets;
        for (const t of victims)
          this.hit(
            a.DamageSource === "TriggeredCard" && event?.card
              ? event.card
              : host,
            t,
            num("NumDmg"),
          );
        break;
      }
      case "DestroyAll":
      case "Destroy":
        this.die(cards.filter((c) => !c.has("Indestructible")));
        break;
      case "Sacrifice":
      case "SacrificeAll": {
        if (a.SacValid) {
          for (const p of players)
            this.die(
              this.field
                .filter((c) => c.ctrl === p && matches(c, f.SacValid, ctx))
                .slice(0, op === "SacrificeAll" ? Infinity : num("Amount")),
            );
        } else this.die(chosen);
        break;
      }
      case "GainControl":
        for (const c of cards) {
          c.base = c.ctrl = me;
          c.sick = true;
        }
        break;
      case "Pump":
      case "PumpAll":
        for (const c of chosen)
          c.buffs.push({
            power: num("NumAtt", 0),
            toughness: num("NumDef", 0),
            keys: l.KW ?? [],
          });
        break;
      case "Tap":
      case "TapAll":
      case "Untap":
      case "UntapAll":
        for (const c of chosen) {
          if (r.price.life && c.ctrl.life > r.price.life + 2) {
            c.ctrl.life -= r.price.life;
            continue;
          }
          c.tapped = op === "Tap" || op === "TapAll";
        }
        break;
      case "PutCounter":
      case "PutCounterAll":
        if (a.CounterType === "Experience")
          for (const p of players) p.experience += n;
        for (const c of chosen)
          c.counters[a.CounterType] = (c.counters[a.CounterType] ?? 0) + n;
        break;
      case "Proliferate":
        if (me.experience) me.experience++;
        for (const c of this.field)
          for (const k of Object.keys(c.counters))
            if ((k === "M1M1") !== (c.ctrl === me)) c.counters[k]++;
        break;
      case "Attach":
        if (cards[0] && this.field.includes(host)) host.attached = cards[0];
        break;
      case "Level":
        if (this.field.includes(host)) {
          host.level = r.level;
          this.emit("ClassLevelGained", { card: host, player: me });
        }
        break;
      case "ChooseType": {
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
        host.chosen = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
        break;
      }
      case "Token":
      case "CopyPermanent": {
        const defs =
          op === "Token"
            ? (l.TokenScript ?? []).map((id) => this.tokens.get(id))
            : (a.Populate
                ? this.field
                    .filter((c) => c.token && c.ctrl === me && c.creature)
                    .sort((a, b) => b.power - a.power)
                    .slice(0, 1)
                : cards
              ).map((c) => c.def);
        const owner = a.TokenOwner ? this.recipients(ctx, a.TokenOwner)[0] : me;
        for (const d of defs)
          if (d && owner instanceof Seat)
            for (
              let i = 0, total = num("TokenAmount", num("NumCopies"));
              i < total;
              i++
            ) {
              const def =
                a.NonLegendary || a.TokenPower || a.TokenToughness
                  ? {
                      ...d,
                      types: d.types.filter(
                        (t) => !a.NonLegendary || t !== "Legendary",
                      ),
                      power: num("TokenPower", d.power),
                      toughness: num("TokenToughness", d.toughness),
                    }
                  : d;
              const c = this.card(def, owner, "Battlefield");
              c.token = true;
              c.tapped = a.TokenTapped === "True";
              if (a.TokenAttacking && a.TokenAttacking !== "False")
                c.attacking = host.attacking ?? this.opponents(owner)[0];
              c.expires =
                a.AtEOT ?? (a.AddTriggers ? "ExileCombat" : undefined);
              this.enter(c);
            }
        break;
      }
      case "ChangeZone":
      case "ChangeZoneAll": {
        const dest = a.Destination as Zone;
        if (
          !["Library", "Battlefield", "Hand", "Exile", "Graveyard"].includes(
            dest,
          )
        )
          break;
        const searcher = a.DefinedPlayer
          ? this.recipients(ctx, a.DefinedPlayer)[0]
          : me;
        if (!(searcher instanceof Seat)) break;
        let list = cards;
        if (
          f.ChangeType ||
          op === "ChangeZoneAll" ||
          (!a.Defined && !f.ValidTgts && a.Origin === "Hand")
        ) {
          const source =
            a.Origin === "Library"
              ? searcher.Library
              : a.Origin === "Command"
                ? searcher.Command
                : a.Origin === "Hand"
                  ? searcher.Hand
                  : a.Origin === "Graveyard"
                    ? searcher.Graveyard
                    : this.field;
          list = source.filter((c) =>
            matches(c, f.ChangeType ?? f.ValidCards ?? f.Valid, ctx),
          );
          if (a.Origin === "Exile")
            list = searcher.Exile.filter((c) =>
              matches(c, f.ChangeType ?? f.ValidCards ?? f.Valid, ctx),
            );
          if (a.Origin === "Library" && dest !== "Library") {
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
          if (a.Origin === "Hand" && dest === "Battlefield")
            list.sort((a, b) => b.def.mv - a.def.mv);
          if (a.ShareLandType && list.length)
            list = list.filter((c) => c.def === list[0].def);
          if (op !== "ChangeZoneAll") list = list.slice(0, num("ChangeNum"));
        }
        const moved: Card[] = [];
        for (const c of list) {
          if (c.zone === dest) {
            moved.push(c);
            continue;
          }
          if (
            l.Origin &&
            !l.Origin.includes(c.zone) &&
            !l.Origin.includes("Any")
          )
            continue;
          const next = this.move(
            c,
            dest,
            a.GainControl ? me : c.owner,
            a.Tapped === "True",
          );
          if (next) {
            if (dest === "Library" && a.Shuffle === "True")
              this.shuffle(next.owner.Library);
            if (
              a.Attacking &&
              a.Attacking !== "False" &&
              dest === "Battlefield"
            )
              next.attacking = host.attacking ?? this.opponents(me)[0];
            if (a.WithCountersType === "FINALITY") next.finality = true;
            if (r.staticEffect) next.setBy = r.staticEffect;
            moved.push(next);
          }
        }
        if (a.Origin === "Library" && a.Shuffle !== "False")
          this.shuffle(searcher.Library);
        if (a.RememberChanged || a.RememberLKI) ctx.remembered = moved;
        break;
      }
      case "Cleanup":
        ctx.remembered = [];
        break;
      case "Discard":
      case "Mill":
      case "Scry":
      case "Surveil":
      case "Dig":
        for (const p of players) {
          if (op === "Discard") {
            for (const c of p.Hand.slice()
              .sort((x, y) => y.def.mv - x.def.mv)
              .slice(0, a.Mode === "Hand" ? p.Hand.length : num("NumCards")))
              this.move(c, "Graveyard");
            continue;
          }
          const count = num(
            op === "Dig"
              ? "DigNum"
              : op === "Mill"
                ? "NumCards"
                : op === "Surveil"
                  ? "SurveilNum"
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
          } else {
            let left = num("ChangeNum");
            for (const c of top) {
              const zone =
                op === "Mill"
                  ? "Graveyard"
                  : left > 0 && matches(c, f.ChangeValid, ctx)
                    ? (left--, a.DestinationZone ?? "Hand")
                    : (a.DestinationZone2 ?? "Library");
              if (zone === "Library") {
                p.Library.splice(p.Library.indexOf(c), 1);
                p.Library.unshift(c);
              } else if (
                ["Hand", "Exile", "Battlefield", "Graveyard"].includes(zone)
              ) {
                const moved = this.move(
                  c,
                  zone as Zone,
                  a.GainControl === "True" ? me : p,
                  a.Tapped === "True",
                );
                if (moved && (a.RememberChanged || a.RememberMilled))
                  (ctx.remembered ??= []).push(moved);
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
        if (a.Type === "Number")
          (ctx.vars ??= {})[a.SVar] = num("Expression", 0);
        break;
      case "Repeat": {
        let iterations = 0;
        if (r.run)
          do {
            this.effect(ctx, r.run);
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
      case "Counter": {
        const index = this.stack.findIndex(
          (i) => i.host === ctx.target && i.spell,
        );
        if (index >= 0)
          this.move(this.stack.splice(index, 1)[0].host, "Graveyard");
        break;
      }
      case "Charm": {
        let k = num("CharmNum");
        for (const option of r.choices)
          if (!option.blocked && this.branch(ctx, option) && --k <= 0) break;
        break;
      }
      case "AddPhase":
        this.extra++;
        break;
      case "BecomeMonarch":
        this.monarch = me;
        break;
      case "TakeInitiative":
        this.take(me);
        break;
      case "Venture":
        this.venture(me, false);
        break;
    }
    if (r.next) this.branch(ctx, r.next);
  }
  branch(ctx: Context, rule: Rule) {
    if (!rule.filters.ValidTgts) {
      this.effect(ctx, rule);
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
        const o = this.opponents(p)[0];
        if (o) o.life -= 5;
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
