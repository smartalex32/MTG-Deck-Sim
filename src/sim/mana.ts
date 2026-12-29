// Forge 2.0.14 Mana and ManaReflected conventions (GPL-3.0).
import {
  payment,
  manaCapacity,
  type ManaSource,
  type ManaOption,
} from "../game/mana.ts";
import type { Price, Rule, Script } from "./compile.ts";
import { Card, Seat, amount, condition, matches, type Board } from "./model.ts";

export function colors(def: Script, p: Seat) {
  let mask = def.basicMana;
  for (const r of def.rules)
    if (!r.blocked && r.op === "Mana")
      for (const unit of r.produce)
        mask |= unit === 64 ? p.deck.identity : unit === 128 ? 31 : unit;
  return mask;
}
export function sources(
  b: Board,
  p: Seat,
  spell?: Card,
  exclude?: Card,
  activation?: Card,
) {
  const out: ManaSource[] = [];
  for (const c of b.field) {
    if (c.ctrl !== p || c === exclude) continue;
    const improvise = spell?.has("Improvise") && c.is("Artifact") && !c.tapped;
    const convoke = spell?.has("Convoke") && c.creature && !c.tapped;
    if (
      !c.ready &&
      !convoke &&
      !improvise &&
      !c.rules.some((r) => r.op === "Mana" && r.price.sac && !r.price.tap)
    )
      continue;
    const options: ManaOption[] = [];
    if (
      c.ready &&
      c.types.includes("Plains") &&
      c.types.includes("Forest") &&
      c.types.includes("Island") &&
      c.types.includes("Mountain") &&
      c.types.includes("Swamp")
    )
      options.push({ units: [31], life: 0, sacrifice: false, filter: false });
    else if (c.ready && c.def.basicMana)
      options.push({
        units: [c.def.basicMana],
        life: 0,
        sacrifice: false,
        filter: false,
      });
    const ctx = { host: c, me: p };
    for (const r of c.rules) {
      if (
        (r.op !== "Mana" && r.op !== "ManaReflected") ||
        !r.args.AB ||
        r.price.isLoyalty ||
        r.manualMana ||
        (r.args.ActivationZone && r.args.ActivationZone !== "Battlefield") ||
        (r.price.tap && !c.ready) ||
        r.price.invalid ||
        !condition(b, ctx, r)
      )
        continue;
      if (
        r.args.RestrictValid &&
        !(spell
          ? r.filters.Spell && matches(spell, r.filters.Spell, ctx)
          : activation &&
            r.filters.Activated &&
            matches(activation, r.filters.Activated, ctx))
      )
        continue;
      let units = r.produce.map((n) =>
        n === 64 ? p.deck.identity : n === 128 ? c.chosenColor : n,
      );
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
      // "Any" chooses one color for the entire amount. Separate options
      // keep the planner from spending a single activation as two colors.
      const pain =
        r.next?.op === "DealDamage" ? amount(b, ctx, r.next.nums.NumDmg) : 0;
      const choices =
        r.args.Produced === "Any" && n > 1
          ? [1, 2, 4, 8, 16].map((mask) => Array(n).fill(mask))
          : [units];
      for (const units of choices)
        options.push({
          units,
          life: r.price.life + pain,
          sacrifice: r.price.sac,
          filter: r.price.mana.generic === 1,
        });
    }
    // A colorless creature can pay generic, never a colorless pip.
    if (improvise)
      options.push({ units: [64], life: 0, sacrifice: false, filter: false });
    if (convoke)
      options.push({
        units: [c.def.colors || 64],
        life: 0,
        sacrifice: false,
        filter: false,
      });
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
export function quote(
  b: Board,
  p: Seat,
  c: Card,
  ability?: Rule,
  extra?: Price,
  free = false,
  alternative?: Price,
  reserved?: Set<string>,
) {
  const price =
    alternative ??
    ability?.price ??
    (c.zone === "Graveyard" ? c.def.flashback : undefined) ??
    c.def.rules.find((r) => r.args.SP && r.args.Cost)?.price ??
    c.def.cost;
  if (
    (price.noCost && !free) ||
    extra?.invalid ||
    price.invalid ||
    price.life >= p.life ||
    (price.tap && !c.ready)
  )
    return;
  if (
    (price.isLoyalty || ability?.args.Planeswalker) &&
    ((c.counters.LOYALTY ?? 0) + price.loyalty < 0 ||
      [...c.used].some((v) => v.price.isLoyalty || v.args.Planeswalker))
  )
    return;
  if (
    price.counter &&
    (c.counters[price.counter.name] ?? 0) + price.counter.delta < 0
  )
    return;
  const ctx = { host: c, me: p };
  const helpers: Card[] = [];
  if (price.crew || price.tapOthers) {
    const candidates = b.field
      .filter(
        (x) =>
          x.ctrl === p &&
          !x.tapped &&
          (price.crew
            ? x !== c && x.creature && x.power > 0
            : (!price.tap || x !== c) &&
              matches(x, price.tapOthers?.filter, ctx)),
      )
      .sort((x, y) => Number(y.sick) - Number(x.sick) || x.power - y.power);
    let left = price.crew ?? price.tapOthers!.count;
    for (const candidate of candidates) {
      if (left <= 0) break;
      helpers.push(candidate);
      left -= price.crew ? candidate.power : 1;
    }
    if (left > 0) return;
  }
  const victims = price.sacrifice
    ? b.field
        .filter(
          (x) =>
            x.ctrl === p &&
            (!price.sac || x !== c) &&
            matches(x, price.sacrifice!.filter, { host: c, me: p }),
        )
        .sort((a, b) => sacrificeCost(a, c) - sacrificeCost(b, c))
        .slice(0, price.sacrifice.count)
    : [];
  if (price.sacrifice && victims.length !== price.sacrifice.count) return;
  const exile = price.exile
    ? (price.exile.hand ? p.Hand : p.Graveyard)
        .filter(
          (x) => matches(x, price.exile!.filter, ctx) && (!!ability || x !== c),
        )
        .sort((a, b) => a.def.mv - b.def.mv)
        .slice(0, price.exile.count)
    : [];
  if (price.exile && exile.length !== price.exile.count) return;
  if (price.discardSelf && (!p.Hand.includes(c) || exile.includes(c))) return;
  const discard = price.discard
    ? p.Hand.filter(
        (x) =>
          x !== c &&
          !exile.includes(x) &&
          matches(x, price.discard!.filter, ctx),
      )
        .sort((a, b) => b.def.mv - a.def.mv)
        .slice(0, price.discard.count)
    : [];
  if (price.discard && discard.length !== price.discard.count) return;
  let pool = sources(
    b,
    p,
    ability ? undefined : c,
    price.sac || price.tap ? c : undefined,
    ability?.args.AB ? c : undefined,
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
  pool = pool.filter(
    (s) =>
      !reserved?.has(s.card) &&
      s.options.length &&
      !helpers.some((c) => c.id === s.card),
  );
  const pips = [...(free ? [] : price.mana.pips), ...(extra?.mana.pips ?? [])];
  let generic =
    (free ? 0 : price.mana.generic) +
    (extra?.mana.generic ?? 0) +
    (!ability && c.zone === "Command" ? 2 * c.casts : 0);
  if (!ability && c.ignoreColors) {
    generic += pips.length;
    pips.length = 0;
  }
  if (!ability)
    for (const f of c.def.affinity ?? [])
      generic -= b.field.filter(
        (x) => x.ctrl === p && matches(x, f, ctx),
      ).length;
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
  if (ability?.nums.ReduceCost !== undefined)
    generic -= amount(b, ctx, ability.nums.ReduceCost);
  generic = Math.max(0, generic);
  const available = manaCapacity(p.pool, pool) - generic - pips.length;
  const x = price.x && !free ? Math.floor(available / price.x) : 0;
  if (price.x && !free && x <= 0) return;
  const pay = payment(
    { mana: p.pool, life: p.life - price.life },
    { generic: generic + price.x * x, pips },
    pool,
  );
  if (pay)
    return {
      pay,
      manaSpent: generic + price.x * x + pips.length,
      price,
      x,
      victims,
      discard,
      helpers,
      exile,
    };
}

export function sacrificeCost(x: Card, host: Card) {
  return (
    (x.commander ? 20 : 0) +
    (x === host ? 1 : 0) +
    x.def.mv +
    (x.creature ? Math.max(0, x.power) + x.toughness : 0) +
    (x.is("Land") ? 3 : 0)
  );
}
