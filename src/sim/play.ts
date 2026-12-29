// Headless priority windows for simplified Forge 2.0.14 AI games (GPL-3.0).
import { emptyPool } from "../game/mana.ts";
import type { Deck } from "./deck.ts";
import type { Script } from "./compile.ts";
import { amount, condition } from "./model.ts";
import { Game, Limit } from "./game.ts";
import {
  afterAttack,
  attack,
  block,
  land,
  main,
  mulligan,
  response,
  target,
  tricks,
} from "./ai.ts";
import { damage, declare, endCombat } from "./combat.ts";

export function play(
  decks: Deck[],
  tokens: Map<string, Script>,
  seed: number,
  trace?: (s: string) => void,
) {
  const g = new Game(decks, tokens, seed);
  g.trace = trace;
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);
  g.respond = (item) => response(g, item);
  const first = g.active.id;
  const living = () => g.players.filter((p) => !p.lost);
  const phase = (phase: string) => {
    for (const p of g.players) p.pool = emptyPool();
    g.emit("Phase", { player: g.active, phase });
    g.priority();
  };
  let status = "completed";
  try {
    for (const p of g.players) mulligan(g, p);
    while (living().length > 1) {
      if (++g.turn > 120) throw new Limit("turns");
      const p = g.active;
      p.stats.t++;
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
        x.castThisTurn = [];
      }
      for (const c of g.field) {
        c.attacks = 0;
        c.used.clear();
        if (c.ctrl === p) {
          c.tapped = false;
          c.sick = false;
        }
      }
      if (g.initiative === p) g.venture(p, true);
      phase("Upkeep");
      if (g.turn > 1 || decks.length > 2) g.draw(p);
      phase("Draw");
      if (living().length < 2) break;
      phase("Main1");
      let drops = 1;
      for (const host of g.field)
        for (const r of host.def.rules)
          if (
            r.args.AdjustLandPlays &&
            (host.ctrl === p || r.args.Affected === "Player") &&
            condition(g, { host, me: p }, r)
          )
            drops += amount(g, { host, me: p }, r.nums.AdjustLandPlays);
      for (let i = 0; i < drops; i++) {
        const drop = land(g, p);
        if (!drop) break;
        g.playLand(drop);
      }
      main(g, p, true);
      do {
        phase("BeginCombat");
        const o = g.opponents(p).sort((a, b) => a.life - b.life)[0];
        if (!o || p.lost) break;
        const send = attack(g, p, o);
        declare(g, send, o);
        if (g.field.some((c) => c.attacking)) {
          const blocked = new Set(
            g.opponents(p).flatMap((d) => [...block(g, d)]),
          );
          for (const c of g.field)
            if (c.blocking)
              g.emit("Blocks", { card: c, player: c.ctrl, victim: c.blocking });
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
          for (const x of living()) tricks(g, x);
          damage(g, blocked);
        }
        endCombat(g);
        if (living().length < 2) break;
        phase("Main2");
        if (send.length) afterAttack(g, p);
        main(g, p, false);
      } while (g.extra-- > 0);
      g.extra = 0;
      if (living().length < 2) break;
      phase("End of Turn");
      if (g.monarch === p) g.draw(p);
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
          g.move(worst, "Graveyard");
        }
      }
      p.stats.hand.push(p.Hand.length);
      for (const c of g.field) {
        c.damage = 0;
        c.deadly = false;
        c.buffs = [];
      }
      g.priority();
      if (living().length > 1)
        do {
          g.active = g.players[(g.active.id + 1) % g.players.length];
        } while (g.active.lost);
    }
  } catch (e) {
    if (!(e instanceof Limit)) throw e;
    status = "limit " + e.message;
  }
  return {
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
