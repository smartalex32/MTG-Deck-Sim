// Forge 2.0.14 Mana and ManaReflected conventions (GPL-3.0).
import {
  payment,
  manaCapacity,
  type ManaSource,
  type ManaOption,
} from "../game/mana.ts";
import type { Rule, Script } from "./compile.ts";
import { Card, Seat, amount, condition, matches, type Board } from "./model.ts";

export function colors(def: Script, p: Seat) {
  let mask = def.basicMana;
  for (const r of def.rules)
    if (!r.blocked && r.op === "Mana")
      for (const unit of r.produce)
        mask |= unit === 64 ? p.deck.identity : unit;
  return mask;
}
export function sources(b: Board, p: Seat, spell?: Card, exclude?: Card) {
  const out: ManaSource[] = [];
  for (const c of b.field) {
    if (c.ctrl !== p || !c.ready || c === exclude) continue;
    const options: ManaOption[] = [];
    if (
      c.types.includes("Plains") &&
      c.types.includes("Forest") &&
      c.types.includes("Island") &&
      c.types.includes("Mountain") &&
      c.types.includes("Swamp")
    )
      options.push({ units: [31], life: 0, sacrifice: false, filter: false });
    else if (c.def.basicMana)
      options.push({
        units: [c.def.basicMana],
        life: 0,
        sacrifice: false,
        filter: false,
      });
    const ctx = { host: c, me: p };
    for (const r of c.def.rules) {
      if (
        (r.op !== "Mana" && r.op !== "ManaReflected") ||
        !r.args.AB ||
        r.price.invalid ||
        !condition(b, ctx, r)
      )
        continue;
      if (
        r.args.RestrictValid &&
        (!spell || !matches(spell, r.filters.RestrictValid, ctx))
      )
        continue;
      let units = r.produce.map((n) => (n === 64 ? p.deck.identity : n));
      if (r.op === "ManaReflected") {
        const mask = b.field.reduce(
          (n, x) =>
            x !== c && matches(x, r.filters.Valid, ctx)
              ? n | colors(x.def, x.ctrl)
              : n,
          0,
        );
        units = [r.args.ColorOrType === "Color" ? mask & 31 : mask];
      }
      if (!units.length || units.some((n) => !n)) continue;
      const n = Math.min(64, amount(b, ctx, r.nums.Amount, 1));
      if (n <= 0) continue;
      if (n > 1) units = Array.from({ length: n }, () => units).flat();
      const pain =
        r.next?.op === "DealDamage" ? amount(b, ctx, r.next.nums.NumDmg) : 0;
      options.push({
        units,
        life: r.price.life + pain,
        sacrifice: r.price.sac,
        filter: r.price.mana.generic === 1,
      });
    }
    if (options.length)
      out.push({
        card: c.id,
        options,
        weight:
          (options.some((x) => x.sacrifice) ? 100 : 0) +
          (c.creature ? 5 : 0) +
          options.length,
      });
  }
  return out.sort((a, b) => a.weight - b.weight);
}
export function quote(b: Board, p: Seat, c: Card, ability?: Rule) {
  const price =
    ability?.price ??
    c.def.rules.find((r) => r.args.SP && r.args.Cost)?.price ??
    c.def.cost;
  if (
    price.noCost ||
    price.invalid ||
    price.life >= p.life ||
    (price.tap && !c.ready)
  )
    return;
  if (
    price.loyalty &&
    ((c.counters.LOYALTY ?? 0) + price.loyalty < 0 ||
      [...c.used].some((v) => v.price.loyalty))
  )
    return;
  const victims = price.sacrifice
    ? b.field
        .filter(
          (x) =>
            x.ctrl === p &&
            x !== c &&
            matches(x, price.sacrifice!.filter, { host: c, me: p }),
        )
        .sort((a, b) => a.def.mv - b.def.mv)
        .slice(0, price.sacrifice.count)
    : [];
  if (price.sacrifice && victims.length !== price.sacrifice.count) return;
  const discard = price.discard
    ? p.Hand.filter((x) => x !== c).sort((a, b) => b.def.mv - a.def.mv)[0]
    : undefined;
  if (price.discard && !discard) return;
  let pool = sources(
    b,
    p,
    ability ? undefined : c,
    price.sac || price.tap ? c : undefined,
  );
  // A Treasure cannot both pay a sacrifice cost and sacrifice itself for mana.
  for (const source of pool)
    if (victims.some((c) => c.id === source.card)) {
      const i = pool.indexOf(source);
      pool[i] = {
        ...source,
        options: source.options.filter((o) => !o.sacrifice),
      };
    }
  pool = pool.filter((s) => s.options.length);
  let generic = price.mana.generic + (c.zone === "Command" ? 2 * c.casts : 0);
  if (!ability)
    for (const host of [...b.field, c]) {
      if (host.ctrl !== p) continue;
      for (const r of host.def.rules) {
        if (
          r.op !== "ReduceCost" ||
          r.args.Type !== "Spell" ||
          (host === c && r.args.EffectZone !== "All")
        )
          continue;
        const ctx = { host, me: p };
        if (condition(b, ctx, r) && matches(c, r.filters.ValidCard, ctx))
          generic -= amount(b, ctx, r.nums.Amount, 1);
      }
    }
  generic = Math.max(0, generic);
  const available =
    manaCapacity(p.pool, pool) - generic - price.mana.pips.length;
  const x = price.x ? Math.floor(available / price.x) : 0;
  if (price.x && x <= 0) return;
  const pay = payment(
    { mana: p.pool, life: p.life - price.life },
    { generic: generic + price.x * x, pips: price.mana.pips },
    pool,
  );
  if (pay) return { pay, price, x, victims, discard };
}
