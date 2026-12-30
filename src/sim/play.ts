// Headless priority windows for simplified Forge 2.0.14 AI games (GPL-3.0).
import { summarize } from "./insights.ts";
import { emptyPool } from "../game/mana.ts";
import type { Deck } from "./deck.ts";
import type { Script } from "./compile.ts";
import { type Card, amount, condition, matches } from "./model.ts";
import { Game, Limit } from "./game.ts";
import {
  chooseDefender,
  exploreDiscard,
  declineDraw,
  vote,
  afterAttack,
  beginCombat,
  castBeforeUntap,
  cycleAtEnd,
  modeValue,
  attack,
  block,
  land,
  main,
  mulligan,
  response,
  target,
  tricks,
  upkeep,
} from "./ai.ts";
import { damage, declare, endCombat } from "./combat.ts";

// Forge Untap.executeAt and StaticAbilityUntapOtherPlayer. Off-turn
// untaps neither clear summoning sickness nor consume the next-turn skip.
export function untapOthers(g: Game) {
  for (const host of g.field)
    for (const r of host.rules) {
      if (r.op !== "UntapOtherPlayer") continue;
      const ctx = { host, me: host.ctrl };
      if (
        (r.args.ValidPlayer === "You" && host.ctrl !== g.active) ||
        (r.args.ValidPlayer === "Opponent" && host.ctrl === g.active) ||
        !condition(g, ctx, r)
      )
        continue;
      for (const c of g.field)
        if (
          c.ctrl !== g.active &&
          c.tapped &&
          matches(c, r.filters.ValidCard, ctx)
        )
          c.tapped = false;
    }
}

export function play(
  decks: Deck[],
  tokens: Map<string, Script>,
  seed: number,
  trace?: (s: string) => void,
  checks = false,
  cardUse: Game["cardUse"] = "forge",
  // Offline diagnostics only. Observers do not participate in decisions.
  combat?: {
    setup?(g: Game): void;
    begin(g: Game): void;
    declared(cards: readonly Card[]): void;
    blocked(g: Game): void;
    end(g: Game): void;
  },
) {
  const g = new Game(decks, tokens, seed);
  g.cardUse = cardUse;
  if (checks) g.enableChecks();
  g.trace = trace;
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);
  g.modeScore = (r, ctx) => modeValue(g, r, ctx);
  g.respond = (item, priority) => response(g, item, priority);
  if (decks.length > 2) {
    g.exploreDiscard = (p, top) => exploreDiscard(g, p, top);
    g.declineOptionalDraw = (ctx, r) => declineDraw(g, ctx, r);
  }
  g.attackDestination = (p) => chooseDefender(g, p);
  g.vote = (p, options, r, first) => vote(g, p, options, r, first);
  combat?.setup?.(g);
  const first = g.active.id;
  const living = () => g.players.filter((p) => !p.lost);
  const phase = (phase: string) => {
    g.phase = phase;
    for (const p of g.players) p.pool = emptyPool();
    g.emit("Phase", { player: g.active, phase });
    // Mana empties here, but beginning combat, second main and the end
    // step otherwise only queue triggers in this interpreter. No second
    // layer pass is necessary if nothing happened since the last priority.
    if (
      decks.length === 2 ||
      g.pending.length ||
      g.stack.length ||
      phase === "Upkeep" ||
      phase === "Draw" ||
      phase === "Main1"
    )
      g.priority();
  };
  let status = "completed";
  try {
    for (const p of decks.length > 2 ? g.order() : g.players) mulligan(g, p);
    g.check?.();
    while (living().length > 1) {
      if (++g.turn > g.maxTurns) throw new Limit("turns");
      const p = g.active;
      p.stats.t++;
      g.expire("start");
      trace?.(
        "turn " +
          g.turn +
          " seat " +
          p.id +
          " life " +
          g.players.map((p) => p.life).join("/"),
      );
      for (const x of g.players) {
        x.gained = 0;
        x.attackersDeclared = 0;
        x.lastTurnCasts = x.castThisTurn.length;
        x.drawsThisTurn = 0;
        x.castThisTurn = [];
        x.transitions = [];
        for (const gy of x.Graveyard) gy.discardedThisTurn = false;
      }
      g.activated.clear();
      const skipUntap = g.field.some((c) =>
        c.rules.some(
          (r) =>
            r.kind === "replace" &&
            r.op === "BeginPhase" &&
            condition(g, { host: c, me: c.ctrl }, r),
        ),
      );
      for (const c of g.field) {
        c.enteredThisTurn = false;
        c.crewedByThisTurn.clear();
        c.saddledByThisTurn.clear();
        c.turnedUp = false;
        c.attacks = 0;
        c.used.clear();
        if (c.ctrl === p) {
          if (!skipUntap) {
            if (!c.skipUntap) c.tapped = false;
            c.skipUntap = false;
          }
          c.sick = false;
        }
      }
      if (!skipUntap) untapOthers(g);
      phase("Untap");
      if (g.initiative === p) g.venture(p, true);
      phase("Upkeep");
      if (!process.env.NOUPK && decks.length > 2 && !p.lost && living().length > 1) upkeep(g, p);
      if (living().length < 2) break;
      if (g.turn > 1 || decks.length > 2) g.draw(p);
      phase("Draw");
      if (living().length < 2) break;
      for (const c of g.field) if (c.ctrl === p && c.def.chapters) g.lore(c);
      phase("Main1");
      if (!p.lost) p.observations.main(g, p);
      let played = 0;
      const develop = (before: boolean) => {
        while (!p.lost) {
          g.budget();
          let drops = 1;
          for (const host of g.field)
            for (const r of host.rules)
              if (
                r.args.AdjustLandPlays &&
                (host.ctrl === p || r.args.Affected === "Player") &&
                condition(g, { host, me: host.ctrl }, r)
              )
                drops += amount(
                  g,
                  { host, me: host.ctrl },
                  r.nums.AdjustLandPlays,
                );
          const drop = played < drops ? land(g, p) : undefined;
          if (drop) {
            g.playLand(drop);
            played++;
            continue;
          }
          const start = g.actions;
          main(g, p, before);
          if (g.actions <= start + 1 || p.lost || !g.opponents(p).length) break;
        }
      };
      develop(true);
      do {
        phase("BeginCombat");
        // Additional combats can chain without end inside one turn.
        if (p.combatsThisTurn > 50) throw new Limit("combats");
        let o = chooseDefender(g, p);
        if (!o || p.lost) break;
        if (decks.length > 2) {
          beginCombat(g, p, o);
          if (p.lost) break;
          if (o.lost) o = chooseDefender(g, p);
          if (!o) break;
        }
        combat?.begin(g);
        const send = attack(g, p, o);
        declare(g, send, o, undefined, combat?.declared);
        if (g.field.some((c) => c.attacking)) {
          const blocked = new Set(
            g.opponents(p).flatMap((d) => [...block(g, d)]),
          );
          combat?.blocked(g);
          for (const c of g.field)
            if (c.blocking)
              g.emit("Blocks", { card: c, player: c.ctrl, victim: c.blocking });
          for (const c of blocked)
            g.emit("AttackerBlocked", {
              card: c,
              player: c.ctrl,
              victim: g.field.find((b) => b.blocking === c),
            });
          g.priority();
          trace?.(
            "attack " +
              g.field
                .filter((c) => c.attacking)
                .map(
                  (c) =>
                    c.def.name +
                    " " +
                    c.power +
                    "/" +
                    c.toughness +
                    (blocked.has(c) ? " blocked" : ""),
                )
                .join(", "),
          );
          for (const x of decks.length > 2 ? g.order() : living())
            if (!x.lost) tricks(g, x, blocked);
          damage(g, blocked);
        }
        combat?.end(g);
        endCombat(g);
        if (living().length < 2) break;
        phase("Main2");
        if (send.length && !p.lost) afterAttack(g, p);
        develop(false);
      } while (g.extra-- > 0);
      g.extra = 0;
      if (living().length < 2) break;
      phase("End of Turn");
      if (g.monarch === p) g.draw(p);
      if (decks.length > 2) castBeforeUntap(g);
      for (const other of decks.length > 2
        ? g.order().filter((o) => o !== p)
        : g.opponents(p))
        cycleAtEnd(g, other);
      g.die(g.field.filter((c) => c.expires === "Sacrifice"));
      g.die(
        g.field.filter((c) => c.expires === "Exile"),
        "Exile",
      );
      g.priority();
      if (
        !g.field.some(
          (c) =>
            c.ctrl === p &&
            c.def.rules.some((r) => r.args.SetMaxHandSize === "Unlimited"),
        )
      ) {
        while (p.Hand.length > 7) {
          const worst = p.Hand.slice().sort((x, y) => y.def.mv - x.def.mv)[0];
          g.discard(worst);
        }
      }
      if (!p.lost || decks.length === 2) {
        p.observations.end(g, p);
        p.stats.hand.push(p.Hand.length);
      }
      g.expire("cleanup");
      for (const c of g.field) {
        c.damage = 0;
        c.deadly = false;
      }
      g.priority();
      if (living().length > 1)
        do {
          g.active = g.players[(g.active.id + 1) % g.players.length];
          if (g.active.lost) g.expire("skipped");
        } while (g.active.lost);
    }
  } catch (e) {
    if (!(e instanceof Limit)) throw e;
    status = "limit " + e.message;
  }
  if (status === "completed") g.check?.();
  return {
    result: summarize(g, status),
    record: {
      a: decks[0].name,
      b: decks[1].name,
      win:
        status === "completed" && living().length === 1 ? living()[0].id : null,
      status,
      first,
      s: g.players.map((p) => p.stats),
    },
    misses: g.misses,
  };
}
