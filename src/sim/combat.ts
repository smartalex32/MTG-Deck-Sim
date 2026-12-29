// Simplified declare and damage steps after Forge 2.0.14 forge-game (GPL-3.0).
import type { Game } from "./game.ts";
import { matches, type Card, type Seat } from "./model.ts";

export function canAttack(c: Card) {
  return c.creature && c.ready && (!c.has("Defender") || c.ignoreDefender);
}
export function canBlock(c: Card, a: Card) {
  return (
    c.creature &&
    !a.def.rules.some(
      (r) =>
        r.op === "CantBlockBy" &&
        !r.blocked &&
        matches(c, r.filters.ValidBlocker, { host: a, me: a.ctrl }),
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

export function declare(g: Game, attackers: Card[], defender: Seat) {
  for (const c of attackers) {
    if (c.ctrl !== g.active || !canAttack(c) || !g.field.includes(c)) continue;
    c.attacking = defender;
    c.attacks++;
    if (!c.has("Vigilance")) {
      c.tapped = true;
      g.emit("Taps", { card: c, player: c.ctrl });
    }
  }
  const declared = g.field.filter((c) => c.attacking);
  if (declared.length)
    g.emit("AttackersDeclared", { player: g.active, victim: defender });
  for (const c of declared) {
    g.emit("Attacks", { card: c, player: g.active, victim: defender });
    if (c.has("Myriad"))
      for (const other of g.opponents(c.ctrl)) {
        if (other === defender) continue;
        const copy = g.card(c.def, c.ctrl, "Battlefield");
        copy.attacking = other;
        copy.token = copy.tapped = true;
        copy.expires = "ExileCombat";
        g.enter(copy);
      }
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
        hits.push([a, a.attacking, power]);
    }
    for (const [source, target, n] of hits) g.hit(source, target, n, true);
    g.priority();
  }
}
export function endCombat(g: Game) {
  g.emit("Phase", { phase: "EndCombat", player: g.active });
  g.priority();
  g.die(
    g.field.filter((c) => c.expires === "ExileCombat"),
    "Exile",
  );
  for (const c of g.field) {
    c.attacking = undefined;
    c.blocking = undefined;
  }
  g.priority();
}
