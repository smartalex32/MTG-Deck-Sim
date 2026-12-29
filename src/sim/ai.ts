// A small deterministic policy after Forge 2.0.14 ComputerUtil.scoreHand,
// PlayerControllerAi, AiController, AiAttackController and AiBlockController.
// Card-Forge contributors, GPL-3.0. No opponent hand or library inspection.
import { Card, Seat, amount, matches, type Context } from "./model.ts";
import { canAttack, canBlock, first, lethal } from "./combat.ts";
import { colors, quote } from "./mana.ts";
import type { Game, Item } from "./game.ts";
import type { Rule } from "./compile.ts";

export function mulligan(g: Game, p: Seat) {
  let bottom = 0;
  for (;;) {
    const hand = p.Library.splice(-7);
    const lands = hand.filter(
      (c) =>
        !c.def.needsLand && (c.is("Land") || (c.is("Artifact") && !c.def.mv)),
    ).length;
    const remaining =
      p.deck.main.filter((d) => d.types.includes("Land")).length -
      hand.filter((c) => c.is("Land")).length;
    const ratio = remaining
      ? Math.floor(p.Library.length / remaining)
      : Infinity;
    if (
      hand.length - bottom < 5 ||
      !remaining ||
      (lands >= 2 && lands <= 5) ||
      (lands < 2 && ratio > 6) ||
      (lands >= 6 && ratio < 2)
    ) {
      p.Hand = hand;
      while (bottom-- > 0) {
        const excess =
          p.Hand.filter((c) => c.is("Land")).length >
          Math.floor((hand.length - bottom - 1) / 2);
        const sorted = p.Hand.filter((c) => c.is("Land") === excess).sort(
          (a, b) => b.def.mv - a.def.mv,
        );
        const c = sorted[0] ?? p.Hand[0];
        p.Hand.splice(p.Hand.indexOf(c), 1);
        p.Library.unshift(c);
      }
      for (const c of p.Hand) {
        c.zone = "Hand";
        g.seen(c);
      }
      p.stats.keep = p.Hand.length;
      return;
    }
    p.Library.push(...hand);
    g.shuffle(p.Library);
    bottom++;
  }
}
export function value(c: Card) {
  return c.creature
    ? c.def.mv +
        Math.max(0, c.power) * (c.has("Double Strike") ? 2 : 1) +
        c.toughness +
        (c.has("Flying") ? 2 : 0) +
        (c.has("Deathtouch") ? 2 : 0)
    : c.def.mv + (c.is("Land") ? 0 : 1);
}
const removal = (r: Rule) =>
  [
    "Destroy",
    "GainControl",
    "DealDamage",
    "Tap",
    "LoseLife",
    "Discard",
    "Counter",
    "Sacrifice",
  ].includes(r.op) ||
  (r.op === "ChangeZone" && r.args.Origin === "Battlefield") ||
  (r.op === "Pump" && Number(r.nums.NumDef) < 0);
const spell = (c: Card) => c.rules.find((r) => r.args.SP);
export function target(
  g: Game,
  options: (Card | Seat)[],
  r: Rule,
  ctx: Context,
) {
  const bad = removal(r) || r.args.IsCurse === "True";
  const damage = r.op === "DealDamage" ? amount(g, ctx, r.nums.NumDmg) : 0;
  const score = (t: Card | Seat) => {
    if (t instanceof Seat) return damage >= t.life ? 100 : 1;
    if (r.op === "Attach" && ctx.host.is("Equipment"))
      return (
        t.power +
        (t.has("Flying") ? 3 : 0) +
        (t.commander ? 3 : 0) +
        (canAttack(t) ? 2 : 0)
      );
    if (
      damage > 0 &&
      t.toughness - t.damage > damage &&
      !ctx.host.has("Deathtouch")
    )
      return -1;
    return value(t);
  };
  return options
    .filter((t) => ((t instanceof Seat ? t : t.ctrl) === ctx.me) !== bad)
    .sort((x, y) => score(y) - score(x))[0];
}
export function land(g: Game, p: Seat) {
  const owned = g.field.filter((c) => c.ctrl === p);
  const have = owned.reduce((m, c) => m | colors(c.def, p), 0);
  const spells = [...p.available, ...p.Command].filter((c) => !c.is("Land"));
  const need = spells.reduce((m, c) => m | c.def.colors, 0) & ~have;
  const score = (c: Card) => {
    const mask = colors(c.def, p);
    const slow = c.rules.some(
      (r) => r.kind === "replace" && r.run?.op === "Tap",
    );
    const onCurve = spells.some(
      (s) =>
        s.def.mv === owned.filter((x) => x.is("Land")).length + 1 &&
        !(s.def.colors & ~(have | mask)),
    );
    return (
      (mask & need ? 6 : 0) +
      (slow ? (onCurve ? -5 : 2) : 0) +
      (mask & ~have ? 2 : 0) +
      (mask ? 1 : 0)
    );
  };
  const ordinary = p.available
    .filter(
      (c) =>
        c.is("Land") && (!c.def.needsLand || owned.some((x) => x.is("Land"))),
    )
    .sort((a, b) => score(b) - score(a))[0];
  return ordinary ?? p.available.find((c) => c.def.landFace);
}
function worth(
  g: Game,
  p: Seat,
  c: Card,
  r: Rule | undefined,
  before: boolean,
) {
  if (
    c.is("Land") ||
    (c.is("Legendary") && g.field.some((x) => x.ctrl === p && x.def === c.def))
  )
    return false;
  if ((c.is("Instant") || c.is("Sorcery")) && (!r || r.blocked)) return false;
  if (r?.op === "Counter") return false;
  if (
    r?.op === "DestroyAll" ||
    r?.op === "DamageAll" ||
    r?.op === "ChangeZoneAll"
  ) {
    const ctx = { host: c, me: p };
    const impact = g.field
      .filter((x) =>
        matches(x, r.filters.ValidCards ?? r.filters.ChangeType, ctx),
      )
      .reduce((sum, x) => sum + (x.ctrl === p ? -1 : 1) * value(x), 0);
    if (impact <= 0) return false;
  }
  if (
    r?.op === "Pump" ||
    r?.op === "PumpAll" ||
    r?.op === "AddPhase" ||
    r?.next?.op === "AddPhase"
  )
    return false;
  if (
    !before ||
    c.def.main1 ||
    p.Command.some((x) => x.def.main1) ||
    g.field.some((x) => x.ctrl === p && x.def.main1)
  )
    return true;
  if (r && removal(r)) return g.field.some((x) => x.ctrl === p && canAttack(x));
  return (
    c.has("Haste") ||
    c.rules.some(
      (x) =>
        x.op === "Mana" ||
        x.op === "Attacks" ||
        x.op === "Continuous" ||
        x.op === "Attach",
    ) ||
    (r?.op === "ChangeZone" && r.args.Origin === "Library")
  );
}
export function main(g: Game, p: Seat, before: boolean) {
  for (;;) {
    g.budget();
    if (p.lost || !g.opponents(p).length) return;
    const options = [...p.available, ...p.Command].filter((c) =>
      worth(g, p, c, spell(c), before),
    );
    const score = (c: Card) =>
      c.def.mv +
      (c.commander ? 1 : 0) +
      (c.rules.some((r) => r.op === "Mana") ? 2 : 0) +
      (c.creature ? 1 : 0);
    options.sort((a, b) => score(b) - score(a));
    if (options.some((c) => g.play(c))) {
      g.priority();
      continue;
    }
    let used = false;
    for (const c of g.field) {
      if (c.ctrl !== p) continue;
      for (const r of c.rules) {
        if (
          !r.args.AB ||
          r.blocked ||
          c.used.has(r) ||
          g.activated.get(r)?.has(c.physical) ||
          r.op === "Mana" ||
          r.op === "ManaReflected" ||
          r.op === "Counter"
        )
          continue;
        if (
          (r.op === "Attach" && c.attached) ||
          r.op === "Pump" ||
          r.op === "PumpAll"
        )
          continue;
        if (
          before &&
          r.op !== "Attach" &&
          r.op !== "Level" &&
          r.op !== "ChangeZone"
        )
          continue;
        if (
          c.is("Land") &&
          r.price.sac &&
          r.args.Origin !== "Library" &&
          p.Hand.length
        )
          continue;
        if (
          c.creature &&
          r.price.sac &&
          !c.damage &&
          r.args.Origin !== "Library"
        )
          continue;
        if (g.play(c, r)) {
          used = true;
          break;
        }
      }
      if (used) break;
    }
    if (!used) return;
    g.priority();
  }
}
export function response(g: Game, item: Item) {
  for (const p of g.opponents(item.me)) {
    for (const c of p.Hand) {
      if (!c.is("Instant")) continue;
      const r = spell(c);
      if (!r || r.blocked) continue;
      if (r.op === "Counter" && item.spell && g.play(c)) return true;
      if (
        item.target instanceof Card &&
        item.target.ctrl === p &&
        item.rule &&
        removal(item.rule) &&
        r.op === "Pump" &&
        r.lists.KW?.some((k) => k === "Hexproof" || k === "Indestructible")
      ) {
        const choice = target(g, g.legal({ host: c, me: p }, r), r, {
          host: c,
          me: p,
        });
        if (choice === item.target && g.play(c)) return true;
      }
    }
  }
  return false;
}
const kills = (a: Card, b: Card) =>
  !b.has("Indestructible") &&
  a.strength * (a.has("Double Strike") ? 2 : 1) >= lethal(a, b) &&
  !(
    first(b) &&
    !first(a) &&
    b.strength >= lethal(b, a) &&
    !a.has("Indestructible")
  );
export function attack(g: Game, p: Seat, o: Seat) {
  const attackers = g.field.filter((c) => c.ctrl === p && canAttack(c));
  const defenders = g.field.filter(
    (c) => c.ctrl === o && c.creature && !c.tapped,
  );
  // Reserve the mana creatures needed for the most expensive postcombat play.
  const reserved = new Set<string>();
  if (attackers.some((c) => c.rules.some((r) => r.op === "Mana"))) {
    for (const c of [...p.available, ...p.Command].sort(
      (a, b) => b.def.mv - a.def.mv,
    )) {
      if (!worth(g, p, c, spell(c), false)) continue;
      const q = quote(g, p, c);
      if (!q) continue;
      for (const t of q.pay.taps) reserved.add(t.card);
      break;
    }
  }
  const force = attackers.reduce((s, c) => s + c.strength, 0);
  const crackback = defenders.reduce((s, c) => s + c.strength, 0);
  const race = force >= o.life && attackers.length > defenders.length;
  return attackers.filter((c) => {
    if (!race && reserved.has(c.id) && !c.has("Vigilance")) return false;
    const trigger = c.rules.some((r) => r.op === "Attacks");
    if (c.strength <= 0 && !trigger) return false;
    const blocks = defenders.filter((b) => canBlock(b, c, g.field));
    if (!blocks.length || (c.has("Menace") && blocks.length < 2) || race)
      return true;
    if (crackback >= p.life && !c.has("Vigilance")) return false;
    return (
      !blocks.some(
        (b) => kills(b, c) && (!kills(c, b) || value(c) > value(b)),
      ) ||
      (trigger && attackers.length > defenders.length)
    );
  });
}
export function block(g: Game, defender: Seat) {
  const attackers = g.field
    .filter((c) => c.attacking === defender)
    .sort((a, b) => b.strength - a.strength);
  const available = g.field
    .filter((c) => c.ctrl === defender && c.creature && !c.tapped)
    .sort((a, b) => value(a) - value(b));
  let incoming = attackers.reduce(
    (s, c) => s + c.strength * (c.has("Double Strike") ? 2 : 1),
    0,
  );
  const blocked = new Set<Card>();
  for (const a of attackers) {
    const candidates = available.filter((b) => canBlock(b, a, g.field));
    if (candidates.length < (a.has("Menace") ? 2 : 1)) continue;
    const safe =
      candidates.find((b) => !kills(a, b) && kills(b, a)) ??
      candidates.find((b) => !kills(a, b));
    const trade = candidates.find((b) => kills(b, a) && value(b) <= value(a));
    const danger =
      incoming >= defender.life ||
      (a.commander && (defender.damage.get(a.def) ?? 0) + a.strength >= 21);
    // Consider a gang block when no individual blocker can kill the attacker.
    if (
      !trade &&
      (!safe || !kills(safe, a)) &&
      !first(a) &&
      !a.has("Indestructible") &&
      candidates.length > 1
    ) {
      const gang = candidates
        .filter((b) => b.strength > 0)
        .sort((x, y) => y.strength - x.strength);
      const pair = gang.slice(0, 2);
      if (
        pair.length === 2 &&
        pair[0].strength + pair[1].strength >= a.toughness - a.damage &&
        pair.reduce((s, b) => s + (kills(a, b) ? value(b) : 0), 0) <= value(a)
      ) {
        for (const c of pair) c.blocking = a;
        blocked.add(a);
        incoming -= a.strength;
        continue;
      }
    }
    const best = safe ?? trade ?? (danger ? candidates[0] : undefined);
    if (!best) continue;
    const second = candidates.find((b) => b !== best);
    if (
      a.has("Menace") &&
      !danger &&
      (!second || (kills(a, second) && !kills(second, a)))
    )
      continue;
    best.blocking = a;
    if (a.has("Menace") && second) second.blocking = a;
    blocked.add(a);
    incoming -= a.strength * (a.has("Double Strike") ? 2 : 1);
  }
  return blocked;
}
export function tricks(g: Game, p: Seat) {
  for (const c of p.Hand.slice()) {
    const r = spell(c);
    if (!c.is("Instant") || !r || r.blocked) continue;
    if (r.op === "Pump" || r.op === "PumpAll") {
      if (!g.field.some((x) => x.ctrl === p && (x.attacking || x.blocking)))
        continue;
      if (!(
        r.nums.NumAtt ||
        r.nums.NumDef ||
        r.lists.KW?.includes("Double Strike")
      ))
        continue;
    } else if (p === g.active || !removal(r)) continue;
    if (g.play(c)) g.priority();
  }
}
export function afterAttack(g: Game, p: Seat) {
  for (const c of p.Hand.slice()) {
    const r = spell(c);
    if ((r?.op === "AddPhase" || r?.next?.op === "AddPhase") && g.play(c))
      g.priority();
  }
}
