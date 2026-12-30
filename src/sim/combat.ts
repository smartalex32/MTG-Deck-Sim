// Simplified declare and damage steps after Forge 2.0.14 forge-game (GPL-3.0).
import type { Game } from "./game.ts";
import { amount, condition, matches, type Card, type Seat } from "./model.ts";

import { quote } from "./mana.ts";
import type { Rule } from "./compile.ts";

// AiAttackController.doAssault budgets attack costs before committing.
// Attackers used to pay one tax must not be available to attack or pay twice.
function payToAttack(
  g: Game,
  requested: Card[],
  defender: Seat,
  reserved: Set<string>,
) {
  const taxes: { host: Card; r: Rule }[] = [];
  for (const host of g.field)
    if (host.ctrl === defender)
      for (const r of host.rules)
        if (
          r.op === "CantAttackUnless" &&
          condition(g, { host, me: defender }, r)
        )
          taxes.push({ host, r });
  if (!taxes.length) return requested;
  const result: Card[] = [];
  for (const a of requested.slice().sort((a, b) => b.strength - a.strength)) {
    if (!canAttack(a) || a.ctrl !== g.active) continue;
    let cost = 0;
    const pips = [];
    for (const { host, r } of taxes) {
      const ctx = { me: defender, host };
      if (
        (a.walker && r.args.Target === "You") ||
        !matches(a, r.filters.ValidCard, ctx)
      )
        continue;
      cost +=
        r.nums.AttackCost === undefined
          ? r.price.mana.generic
          : amount(g, ctx, r.nums.AttackCost);
      pips.push(...r.price.mana.pips);
    }
    if (cost || pips.length) {
      const r = taxes[0].r;
      const q = quote(
        g,
        g.active,
        a,
        r,
        undefined,
        false,
        { ...r.price, x: 0, mana: { generic: cost, pips } },
        reserved,
      );
      if (!q) {
        reserved.delete(a.id);
        continue;
      }
      g.pay(g.active, a, q);
    }
    result.push(a);
  }
  return result;
}
export function canAttack(c: Card) {
  return (
    c.creature &&
    !c.cantAttack &&
    c.ready &&
    (!c.has("Defender") || c.ignoreDefender)
  );
}
export function canBlock(c: Card, a: Card, field: Card[] = []) {
  return (
    c.creature &&
    !c.cantBlock &&
    !c.has("Decayed") &&
    (!a.has("Horsemanship") || c.has("Horsemanship")) &&
    !a.blockedBy.some(({ filter, ctx }) => matches(c, filter, ctx)) &&
    (!a.has("Fear") || c.is("Artifact") || !!(c.def.colors & 4)) &&
    (!a.has("Intimidate") ||
      c.is("Artifact") ||
      !!(c.def.colors & a.def.colors)) &&
    !a.def.landwalk?.some((f) =>
      field.some(
        (x) =>
          x.ctrl === c.ctrl &&
          x.is("Land") &&
          matches(x, f, { host: a, me: a.ctrl }),
      ),
    ) &&
    !c.tapped &&
    !c.blocking &&
    !a.protectsFrom(c) &&
    (!a.has("Flying") || c.has("Flying") || c.has("Reach"))
  );
}
export const first = (c: Card) =>
  c.has("First Strike") || c.has("Double Strike");
export const lethal = (a: Card, b: Card) =>
  a.has("Deathtouch") ? 1 : Math.max(0, b.toughness - b.damage);

// Goad imposes one additional requirement per goading player. Satisfy
// the most possible, preferring the designated player, then lowest life
// (Forge AttackRequirement and AiAttackController.declareAttackers).
export function goadDefender(g: Game, c: Card, preferred: Seat) {
  // A requirement never forces payment. Forge's forced attack pass
  // skips a taxed defender even if the controller could afford the tax.
  const opponents = g.opponents(c.ctrl).filter(
    (p) =>
      !g.field.some(
        (host) =>
          host.ctrl === p &&
          host.rules.some((r) => {
            if (r.op !== "CantAttackUnless") return false;
            const ctx = { host, me: p };
            if (!condition(g, ctx, r) || !matches(c, r.filters.ValidCard, ctx))
              return false;
            return (
              r.price.mana.pips.length > 0 ||
              amount(g, ctx, r.nums.AttackCost, r.price.mana.generic) > 0
            );
          }),
      ),
  );
  const alternatives = opponents.filter(
    (p) =>
      p !== c.goadedBy &&
      p !== c.goadSource &&
      !c.goaders?.has(p) &&
      !c.staticGoaders?.has(p),
  );
  const choices = alternatives.length ? alternatives : opponents;
  return choices.includes(preferred)
    ? preferred
    : choices.sort((a, b) => a.life - b.life)[0];
}
export function declare(
  g: Game,
  attackers: Card[],
  defender: Seat,
  assignments?: ReadonlyMap<Card, Seat>,
  onDeclare?: (cards: readonly Card[]) => void,
) {
  const groups = new Map<Seat, Card[]>();
  const reserved = new Set(attackers.map((c) => c.id));
  for (const c of attackers) {
    let player = c.walker?.ctrl ?? assignments?.get(c) ?? defender;
    if (c.mustAttack && !c.mustAttack.lost && c.mustAttack !== c.ctrl) {
      player = c.mustAttack;
      c.walker = undefined;
    } else if (g.players.length > 2 && (c.goadedBy || c.goadSource)) {
      player = goadDefender(g, c, player);
      c.walker = undefined;
    }
    if (!player || player.lost || player === c.ctrl) continue;
    if (!groups.has(player)) groups.set(player, []);
    groups.get(player)!.push(c);
  }
  for (const [player, group] of groups)
    for (const c of payToAttack(g, group, player, reserved)) {
      if (c.ctrl !== g.active || !canAttack(c) || !g.field.includes(c))
        continue;
      c.attacking = player;
      c.attacks++;
      if (c.has("Decayed")) c.expires = "Decay";
      if (!c.has("Vigilance")) {
        c.tapped = true;
        g.emit("Taps", { card: c, player: c.ctrl });
      }
    }
  const declared = g.field.filter((c) => c.attacking);
  g.active.attackersDeclared += declared.length;
  onDeclare?.(declared);
  if (!declared.length) {
    if (g.players.length === 2 || g.pending.length || g.stack.length)
      g.priority();
    return;
  }
  const defenders = [...new Set(declared.map((c) => c.walker ?? c.attacking!))];
  // Keep the legacy duel declaration policy. In pods, PhaseHandler
  // reports each attacked player or walker before the whole combat.
  if (g.players.length > 2)
    for (const victim of defenders)
      g.emit("AttackersDeclaredOneTarget", {
        player: g.active,
        victim,
        changed:
          defenders.length === 1
            ? declared
            : declared.filter((c) => (c.walker ?? c.attacking) === victim),
        defenders: [victim],
      });
  g.emit("AttackersDeclared", {
    player: g.active,
    victim: defenders[0],
    changed: declared,
    defenders,
  });
  for (const c of declared)
    g.emit("Attacks", {
      card: c,
      player: g.active,
      victim: c.walker ?? c.attacking,
      defendingPlayer: c.attacking,
      defenders,
    });
  // Copies enter attacking. They were never declared and cannot affect Alone.
  for (const c of declared)
    if (c.has("Myriad"))
      for (const other of g.opponents(c.ctrl)) {
        if (other === c.attacking) continue;
        const copy = g.card(c.def, c.ctrl, "Battlefield");
        copy.attacking = other;
        copy.token = copy.tapped = true;
        copy.expires = "ExileCombat";
        g.enter(copy);
      }
  g.priority();
}
export function damage(g: Game, blocked: Set<Card>) {
  const combatants = g.field.filter((c) => c.attacking || c.blocking);
  const early = new Set(combatants.filter(first));
  for (const step of early.size ? [true, false] : [false]) {
    const deals = (c: Card) =>
      step ? early.has(c) : !early.has(c) || c.has("Double Strike");
    const hits: [Card, Seat | Card, number][] = [];
    for (const a of g.field) {
      if (!a.attacking || !a.creature) continue;
      const blockers = g.field.filter((c) => c.blocking === a && c.creature);
      let power = Math.max(0, a.strength);
      for (const [i, c] of blockers.entries()) {
        if (deals(c)) hits.push([c, a, c.strength]);
        const n =
          i === blockers.length - 1 && !a.has("Trample")
            ? power
            : Math.min(power, lethal(a, c));
        if (deals(a)) hits.push([a, c, n]);
        power -= n;
      }
      if (deals(a) && (!blocked.has(a) || a.has("Trample")))
        if (!a.walker || g.field.includes(a.walker))
          hits.push([a, a.walker ?? a.attacking, power]);
    }
    g.damageBatch = new Map();
    for (const [source, target, n] of hits) g.hit(source, target, n, true);
    for (const [victim, map] of g.damageBatch)
      for (const [card, amount] of map)
        g.emit("DamageDoneOnce", {
          card,
          player: card.ctrl,
          victim,
          amount,
          combat: true,
        });
    if (g.damageBatch.size) g.emit("DamageAll", { combat: true });
    g.damageBatch = undefined;
    g.priority();
  }
}
export function endCombat(g: Game) {
  g.emit("Phase", { phase: "EndCombat", player: g.active });
  if (g.players.length === 2 || g.pending.length || g.stack.length)
    g.priority();
  g.expire("combat");
  g.sacrifice(g.field.filter((c) => c.expires === "Decay"));
  g.die(
    g.field.filter((c) => c.expires === "ExileCombat"),
    "Exile",
  );
  for (const c of g.field) {
    c.walker = undefined;
    c.attacking = undefined;
    c.blocking = undefined;
  }
  g.priority();
}
