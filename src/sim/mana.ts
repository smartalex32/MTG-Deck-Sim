// Forge 2.0.14 Mana and ManaReflected conventions (GPL-3.0).
import {
  payment,
  manaCapacity,
  type ManaSource,
  type ManaOption,
} from "../game/mana.ts";
import { filter, bits, type Price, type Rule, type Script } from "./compile.ts";
import {
  Card,
  Seat,
  amount,
  cantBeActivated,
  condition,
  matches,
  matchesAbility,
  matchesPlayer,
  type Board,
  type Context,
} from "./model.ts";

export function colors(def: Script, p: Seat) {
  let mask = def.basicMana;
  for (const r of def.rules)
    if (!r.blocked && r.op === "Mana")
      for (const unit of r.produce)
        mask |= unit === 64 ? p.deck.identity : unit === 128 ? 31 : unit;
  return mask;
}
function stackKeywords(b: Board, spell: Card): string[] {
  const out: string[] = [];
  let hasAny = false;
  for (let i = 0; i < b.field.length; i++) {
    const h = b.field[i];
    if (h.def.hasStackStatic || h.rules !== h.def.rules) {
      hasAny = true;
      break;
    }
  }
  if (!hasAny && !b.effects?.length) return out;
  const prevCastFrom = spell.castFrom;
  if (!prevCastFrom) spell.castFrom = spell.zone;
  try {
    const check = (host: Card, r: Rule, me: Seat, remembered?: Card[]) => {
      if (
        r.kind !== "static" ||
        r.op !== "Continuous" ||
        r.args.AffectedZone !== "Stack" ||
        !r.lists.AddKeyword ||
        r.blocked ||
        r.level > host.level
      )
        return;
      const ctx = { host, me, remembered };
      if (
        condition(b, ctx, r) &&
        (!r.filters.Affected || matches(spell, r.filters.Affected, ctx))
      )
        out.push(...r.lists.AddKeyword);
    };
    for (let i = 0; i < b.field.length; i++) {
      const host = b.field[i];
      if (!host.def.hasStackStatic && host.rules === host.def.rules) continue;
      for (const r of host.rules) check(host, r, host.ctrl);
    }
    for (const e of b.effects ?? [])
      check(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
  } finally {
    spell.castFrom = prevCastFrom;
  }
  return out;
}
export function sources(
  b: Board,
  p: Seat,
  spell?: Card,
  exclude?: Card,
  activation?: Card,
  forCumulativeUpkeep = false,
  hasX = false,
) {
  const out: ManaSource[] = [];
  let hasCBA = false;
  let tapsForMana:
    | { host: Card; tr: Rule; me: Seat; remembered?: Card[] }[]
    | undefined;
  for (let i = 0; i < b.field.length; i++) {
    const h = b.field[i];
    const granted = h.rules !== h.def.rules;
    if (!hasCBA && (h.def.hasCantBeActivated || granted)) {
      const rules = h.rules;
      for (let j = 0; j < rules.length; j++)
        if (rules[j].op === "CantBeActivated") {
          hasCBA = true;
          break;
        }
    }
    if (h.def.hasTapsForMana || granted) {
      const rules = h.rules;
      for (let j = 0; j < rules.length; j++) {
        const tr = rules[j];
        if (
          tr.kind === "on" &&
          tr.op === "TapsForMana" &&
          tr.args.Static === "True" &&
          !tr.blocked &&
          tr.level <= h.level &&
          tr.run
        ) {
          tapsForMana ??= [];
          tapsForMana.push({ host: h, tr, me: h.ctrl });
        }
      }
    }
  }
  if (b.effects)
    for (let i = 0; i < b.effects.length; i++) {
      const e = b.effects[i];
      if (!hasCBA && e.r.op === "CantBeActivated") hasCBA = true;
      if (
        e.r.kind === "on" &&
        e.r.op === "TapsForMana" &&
        e.r.args.Static === "True" &&
        !e.r.blocked &&
        e.r.level <= e.host.level &&
        e.r.run
      ) {
        tapsForMana ??= [];
        tapsForMana.push({
          host: e.host,
          tr: e.r,
          me: e.me ?? e.host.ctrl,
          remembered: e.remembered,
        });
      }
    }
  const granted = spell ? stackKeywords(b, spell) : [];
  for (let fi = 0; fi < b.field.length; fi++) {
    const c = b.field[fi];
    if (c.ctrl !== p || c === exclude) continue;
    const improvise =
      (spell?.has("Improvise") || granted.includes("Improvise")) &&
      c.is("Artifact") &&
      !c.tapped;
    const convoke =
      (spell?.has("Convoke") || granted.includes("Convoke")) &&
      c.creature &&
      !c.tapped;
    if (
      !c.ready &&
      !convoke &&
      !improvise &&
      !(
        (c.def.hasSacMana || c.rules !== c.def.rules) &&
        c.rules.some((r) => r.op === "Mana" && r.price.sac && !r.price.tap)
      )
    )
      continue;
    const options: ManaOption[] = [];
    const liveBasic =
      c.types === c.def.types
        ? c.def.basicMana
        : (c.types.includes("Plains") ? 1 : 0) |
          (c.types.includes("Island") ? 2 : 0) |
          (c.types.includes("Swamp") ? 4 : 0) |
          (c.types.includes("Mountain") ? 8 : 0) |
          (c.types.includes("Forest") ? 16 : 0);
    if (c.ready && liveBasic)
      options.push({
        units: [liveBasic],
        life: 0,
        sacrifice: false,
        filter: false,
      });
    if (c.def.hasMana || c.rules !== c.def.rules) {
      const ctx = { host: c, me: p };
      for (const r of c.rules) {
      if (
        (r.op !== "Mana" && r.op !== "ManaReflected") ||
        !r.args.AB ||
        r.price.isLoyalty ||
        r.manualMana ||
        // ComputerUtilMana.getAIPlayableMana skips every mana ability with a mana cost.
        (b.cardUse === "forge" &&
          (r.price.mana.generic > 0 ||
            r.price.mana.pips.length > 0 ||
            r.price.x)) ||
        (r.args.ActivationZone && r.args.ActivationZone !== "Battlefield") ||
        (r.price.tap && !c.ready) ||
        r.price.invalid ||
        !condition(b, ctx, r) ||
        (hasCBA && cantBeActivated(b, p, c, r))
      )
        continue;
      if (r.args.RestrictValid) {
        const rv = r.args.RestrictValid;
        if (rv === "CantCastNonArtifactSpells") {
          if (spell && !spell.is("Artifact")) continue;
        } else if (rv === "CumulativeUpkeep") {
          if (!forCumulativeUpkeep) continue;
        } else if (rv === "CostContainsX") {
          if (!hasX) continue;
        } else if (
          !(spell
            ? r.filters.Spell && matches(spell, r.filters.Spell, ctx)
            : activation &&
              r.filters.Activated &&
              matches(activation, r.filters.Activated, ctx))
        )
          continue;
      }
      let units = r.produce.map((n) =>
        n === 64 ? p.deck.identity : n === 128 ? c.chosenColor : n,
      );
      if (r.op === "ManaReflected") {
        const mask =
          r.args.ReflectProperty === "Is"
            ? r.args.Valid === "Defined.Imprinted"
              ? c.imprinted.reduce((n, x) => n | x.def.colors, 0)
              : b.field.reduce(
                  (n, x) =>
                    matches(x, r.filters.Valid, ctx, b) ? n | x.colors : n,
                  0,
                )
            : b.field.reduce(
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
    }
    // Static TapsForMana triggers (Wild Growth, Mirari's Wake, Fertile Ground, etc.)
    // add bonus mana when this permanent is tapped for mana.
    if (options.length && tapsForMana) {
      const bonusUnits: number[] = [];
      let reflectCount = 0;
      for (let ti = 0; ti < tapsForMana.length; ti++) {
        const { host, tr, me, remembered } = tapsForMana[ti];
        const tctx = { host, me, remembered };
        if (
          !matchesPlayer(p, tr.args.Activator, tctx, b) ||
          (tr.filters.ValidCard && !matches(c, tr.filters.ValidCard, tctx)) ||
          (tr.hasCondition !== false && !condition(b, tctx, tr))
        )
          continue;
        const eff = tr.run!;
        if (eff.op === "Mana") {
          const cnt = Math.min(16, amount(b, tctx, eff.nums.Amount, 1));
          if (cnt <= 0) continue;
          const u = eff.produce.map((n) =>
            n === 64 ? p.deck.identity : n === 128 ? host.chosenColor : n,
          );
          if (u.length && u.every((n) => n > 0))
            for (let i = 0; i < cnt; i++) bonusUnits.push(...u);
        } else if (
          eff.op === "ManaReflected" &&
          eff.args.ReflectProperty === "Produced"
        ) {
          reflectCount += Math.max(0, amount(b, tctx, eff.nums.Amount, 1));
        }
      }
      if (bonusUnits.length || reflectCount > 0)
        for (let idx = 0; idx < options.length; idx++) {
          const opt = options[idx];
          if (opt.sacrifice && !c.ready) continue;
          const extra: number[] = [...bonusUnits];
          for (let i = 0; i < reflectCount && opt.units.length; i++)
            extra.push(opt.units[0]);
          if (extra.length)
            options[idx] = { ...opt, units: opt.units.concat(extra) };
        }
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
  forCumulativeUpkeep = false,
  targets?: (Card | Seat)[],
  event?: Context["event"],
) {
  const price =
    alternative ??
    ability?.price ??
    (c.zone === "Graveyard"
      ? c.tempFlashback
        ? c.def.cost
        : c.def.flashback
      : undefined) ??
    c.def.rules.find((r) => r.args.SP && r.args.Cost)?.price ??
    c.def.cost;
  const baseLife =
    price.life +
    (price.lifeCMC ? c.def.mv : 0) +
    (extra?.life ?? 0) +
    (extra?.lifeCMC ? c.def.mv : 0);
  const needEnergy = (price.energy ?? 0) + (extra?.energy ?? 0);
  if (
    (price.noCost && !free) ||
    extra?.invalid ||
    price.invalid ||
    baseLife >= p.life ||
    needEnergy > p.energy ||
    (price.tap && !c.ready)
  )
    return;
  const effReturnSelf = !!(price.returnSelf || extra?.returnSelf);
  const effExileSelf = !!(price.exileSelf || extra?.exileSelf);
  if ((effReturnSelf || effExileSelf) && !b.field.includes(c)) return;
  const effSacrifice = price.sacrifice ?? extra?.sacrifice;
  const effDiscard = price.discard ?? extra?.discard;
  const effExile = price.exile ?? extra?.exile;
  const effReturnPerm = price.returnPerm ?? extra?.returnPerm;
  const effExilePerm = price.exilePerm ?? extra?.exilePerm;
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
  const effRemoveAny = price.removeAnyCounter ?? extra?.removeAnyCounter;
  const ctx = { host: c, me: p };
  if (effRemoveAny) {
    const cands = effRemoveAny.self
      ? [c]
      : b.field.filter(
          (x) =>
            x.ctrl === p &&
            (!effRemoveAny.filter || matches(x, effRemoveAny.filter, ctx, b)),
        );
    const avail = cands.reduce(
      (s, x) =>
        s +
        (effRemoveAny.name
          ? (x.counters[effRemoveAny.name] ?? 0)
          : Object.values(x.counters).reduce((a, v) => a + (v > 0 ? v : 0), 0)),
      0,
    );
    if (avail < effRemoveAny.count) return;
  }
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
      .sort(
        (x, y) =>
          Number(y.sick) - Number(x.sick) ||
          (ability?.args.StationPower ? y.power - x.power : x.power - y.power),
      );
    let left = price.crew ?? price.tapOthers!.count;
    for (const candidate of candidates) {
      if (left <= 0) break;
      helpers.push(candidate);
      left -= price.crew ? candidate.power : 1;
    }
    if (left > 0) return;
  }
  const victims = effSacrifice
    ? b.field
        .filter(
          (x) =>
            x.ctrl === p &&
            (!price.sac || x !== c) &&
            matches(x, effSacrifice.filter, { host: c, me: p }),
        )
        .sort((a, b) => sacrificeCost(a, c) - sacrificeCost(b, c))
        .slice(0, effSacrifice.count)
    : [];
  if (effSacrifice && victims.length !== effSacrifice.count) return;
  if (effSacrifice && b.players.length > 2 && b.cardUse === "forge") {
    // The AI pays with its preferred cards first (ComputerUtil.getCardPreference).
    const wanted = preferredSacrifices(b, p, c, effSacrifice, !!price.sac);
    if (wanted.length)
      victims.splice(
        0,
        victims.length,
        ...[...wanted, ...victims.filter((x) => !wanted.includes(x))].slice(
          0,
          effSacrifice.count,
        ),
      );
  }
  const returned = effReturnPerm
    ? b.field
        .filter(
          (x) =>
            x.ctrl === p &&
            ((!price.sac && !effReturnSelf && !effExileSelf) || x !== c) &&
            !victims.includes(x) &&
            matches(x, effReturnPerm.filter, ctx),
        )
        .sort((a, b) => sacrificeCost(a, c) - sacrificeCost(b, c))
        .slice(0, effReturnPerm.count)
    : [];
  if (effReturnPerm && returned.length !== effReturnPerm.count) return;
  const exiledPerm = effExilePerm
    ? b.field
        .filter(
          (x) =>
            x.ctrl === p &&
            ((!price.sac && !effReturnSelf && !effExileSelf) || x !== c) &&
            !victims.includes(x) &&
            !returned.includes(x) &&
            matches(x, effExilePerm.filter, ctx),
        )
        .sort((a, b) => sacrificeCost(a, c) - sacrificeCost(b, c))
        .slice(0, effExilePerm.count)
    : [];
  if (effExilePerm && exiledPerm.length !== effExilePerm.count) return;
  const exile = effExile
    ? (effExile.hand ? p.Hand : p.Graveyard)
        .filter(
          (x) => matches(x, effExile.filter, ctx) && (!!ability || x !== c),
        )
        .sort((a, b) => a.def.mv - b.def.mv)
        .slice(0, effExile.count)
    : [];
  if (effExile && exile.length !== effExile.count) return;
  if (price.discardSelf && (!p.Hand.includes(c) || exile.includes(c))) return;
  const discard = effDiscard
    ? p.Hand.filter(
        (x) =>
          x !== c &&
          !exile.includes(x) &&
          matches(x, effDiscard.filter, ctx),
      )
        .sort((a, b) => b.def.mv - a.def.mv)
        .slice(0, effDiscard.count)
    : [];
  if (effDiscard && discard.length !== effDiscard.count) return;
  let pool = sources(
    b,
    p,
    ability ? undefined : c,
    // ComputerUtilMana.chooseManaAbility skips mana abilities on the host of the activated ability.
    price.sac ||
      price.tap ||
      (b.players.length > 2 &&
        ability?.args.AB &&
        ability.op !== "Mana" &&
        ability.op !== "ManaReflected")
      ? c
      : undefined,
    ability?.args.AB ? c : undefined,
    forCumulativeUpkeep,
    price.x > 0,
  );
  // A Treasure cannot both pay a sacrifice cost and sacrifice itself for mana.
  for (const source of pool)
    if (
      victims.some((v) => v.id === source.card) ||
      returned.some((v) => v.id === source.card) ||
      exiledPerm.some((v) => v.id === source.card)
    ) {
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
  let extraLife = 0;
  const costMods: {
    host: Card;
    r: Rule;
    me: Seat;
    remembered?: Card[];
  }[] = [];
  const collectCostMod = (
    host: Card,
    r: Rule,
    me: Seat,
    remembered?: Card[],
  ) => {
    if (
      r.kind !== "static" ||
      (r.op !== "RaiseCost" && r.op !== "ReduceCost") ||
      r.blocked ||
      r.level > host.level
    )
      return;
    if (host === c && r.args.EffectZone !== "All") return;
    if (r.args.Type === "Spell" && ability) return;
    if (r.args.Type === "Ability" && !ability) return;
    const modCtx = { host, me, remembered };
    if (!matchesPlayer(p, r.args.Activator, modCtx, b)) return;
    if (r.lists.AffectedZone && !r.lists.AffectedZone.includes(c.zone)) return;
    if (r.filters.ValidCard && !matches(c, r.filters.ValidCard, modCtx)) return;
    if (
      r.args.ValidSpell &&
      !matchesAbility(r.args.ValidSpell, c, ability, modCtx, r.filters.ValidSpell)
    )
      return;
    if (r.args.ValidTarget) {
      if (!targets?.length) return;
      const hit = targets.some((t) =>
        t instanceof Card
          ? matches(t, r.filters.ValidTarget, modCtx, b)
          : matchesPlayer(t, r.args.ValidTarget, modCtx, b),
      );
      if (!hit) return;
    }
    if (condition(b, modCtx, r)) costMods.push({ host, r, me, remembered });
  };
  for (let i = 0; i < b.field.length; i++) {
    const host = b.field[i];
    if (!host.def.hasCostMod && host.rules === host.def.rules) continue;
    for (const r of host.rules) collectCostMod(host, r, host.ctrl);
  }
  for (const e of b.effects ?? [])
    collectCostMod(e.host, e.r, e.me ?? e.host.ctrl, e.remembered);
  if ((c.def.hasCostMod || c.rules !== c.def.rules) && !b.field.includes(c))
    for (const r of c.rules) collectCostMod(c, r, p);
  // Forge CostAdjustment: apply RaiseCost before ReduceCost.
  for (const { host, r, me, remembered } of costMods) {
    if (r.op !== "RaiseCost") continue;
    const n = amount(b, { host, me, remembered }, r.nums.Amount, 1);
    if (n <= 0) continue;
    if (r.args.Cost) {
      generic += r.price.mana.generic * n;
      for (let i = 0; i < n; i++) pips.push(...r.price.mana.pips);
      extraLife += r.price.life * n;
    } else generic += n;
  }
  if (baseLife + extraLife >= p.life) return;
  if (!ability) {
    const affinities = [...(c.def.affinity ?? [])];
    for (const kw of stackKeywords(b, c))
      if (kw.startsWith("Affinity:")) affinities.push(filter(kw.slice(9)));
    for (const f of affinities)
      generic -= b.field.filter(
        (x) => x.ctrl === p && matches(x, f, ctx),
      ).length;
  }
  for (const { host, r, me, remembered } of costMods) {
    if (r.op !== "ReduceCost") continue;
    const modCtx = { host, me, remembered };
    if (
      r.args.OnlyFirstSpell === "True" &&
      p.castThisTurn.some(
        (x) => !r.filters.ValidCard || matches(x, r.filters.ValidCard, modCtx),
      )
    )
      continue;
    const n = amount(b, modCtx, r.nums.Amount, 1);
    if (n <= 0) continue;
    const minMana = amount(b, modCtx, r.nums.MinMana, 0);
    if (r.args.Color) {
      for (const token of r.args.Color.split(/\s+/)) {
        if (/^\d+$/.test(token)) {
          const amt = Number(token) * n;
          if (minMana > 0 && !price.x) {
            const cap = Math.max(0, generic + pips.length - minMana);
            generic -= Math.min(amt, cap);
          } else generic -= amt;
        } else {
          const mask = bits[token] ?? 0;
          let left = n;
          for (let i = pips.length - 1; i >= 0 && left > 0; i--) {
            if (pips[i].mask & mask && generic + pips.length > minMana) {
              pips.splice(i, 1);
              left--;
            }
          }
          if (left > 0 && r.args.IgnoreGeneric !== "True") {
            if (minMana > 0 && !price.x) {
              const cap = Math.max(0, generic + pips.length - minMana);
              generic -= Math.min(left, cap);
            } else generic -= left;
          }
        }
      }
    } else {
      if (minMana > 0 && !price.x) {
        const cap = Math.max(0, generic + pips.length - minMana);
        generic -= Math.min(n, cap);
      } else generic -= n;
    }
  }
  if (ability?.nums.ReduceCost !== undefined)
    generic -= amount(b, ctx, ability.nums.ReduceCost);
  if (!ability && c.ignoreColors) {
    generic += pips.length;
    pips.length = 0;
  } else if (!ability && c.ignoreColorOnly) {
    const colorless = pips.filter((pip) => pip.mask === 32);
    generic += pips.length - colorless.length;
    pips.length = 0;
    pips.push(...colorless);
  }
  const extraReduction = Math.max(0, -generic);
  generic = Math.max(0, generic);
  const delve: Card[] = [];
  if (!ability && !free && c.has("Delve") && generic > 0) {
    const gyPool = p.Graveyard.filter(
      (x) => x !== c && !exile.includes(x),
    ).sort((a, b) => a.def.mv - b.def.mv);
    const take = Math.min(generic, gyPool.length);
    delve.push(...gyPool.slice(0, take));
    generic -= take;
  }
  const lifeX = !!(price.lifeX || extra?.lifeX);
  let totalLife = baseLife + extraLife;
  const available =
    manaCapacity(p.pool, pool) +
    (price.x ? extraReduction : 0) -
    generic -
    pips.length;
  let x = 0;
  if (price.x && !free) {
    x = Math.floor(available / price.x);
    if (lifeX) x = Math.min(x, Math.max(0, p.life - totalLife - 1));
    if (x <= 0) return;
    if (lifeX) totalLife += x;
  } else if (lifeX && !free) {
    if (ability?.nums.LifeX !== undefined) {
      x = Math.max(
        0,
        amount(b, { host: c, me: p, event }, ability.nums.LifeX, 0),
      );
      if (totalLife + x >= p.life) return;
      totalLife += x;
    } else {
      const safeLife = p.life - totalLife;
      x = safeLife > 5 ? Math.min(4, safeLife - 4) : Math.min(3, safeLife - 1);
      if (x <= 0) return;
      totalLife += x;
    }
  }
  const totalGeneric = Math.max(
    0,
    generic + price.x * x - (price.x ? extraReduction : 0),
  );
  const pay = payment(
    { mana: p.pool, life: p.life - totalLife },
    { generic: totalGeneric, pips },
    pool,
  );
  if (pay)
    return {
      pay,
      manaSpent: totalGeneric + pips.length,
      price:
        totalLife !== price.life ||
        needEnergy !== (price.energy ?? 0) ||
        effReturnSelf !== !!price.returnSelf ||
        effExileSelf !== !!price.exileSelf ||
        effRemoveAny !== price.removeAnyCounter
          ? {
              ...price,
              life: totalLife,
              energy: needEnergy || undefined,
              returnSelf: effReturnSelf || undefined,
              exileSelf: effExileSelf || undefined,
              removeAnyCounter: effRemoveAny,
            }
          : price,
      x,
      victims,
      returned,
      discard,
      helpers,
      exile: [
        ...exile,
        ...delve,
        ...exiledPerm,
      ],
      extra,
      alternative,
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

// ComputerUtil.getCardPreference for "SacCost" with Default.ai, where
// SACRIFICE_DEFAULT_PREF_ENABLE is false: the card's own AIPreference list, then
// SacMe cards, then a spare land. Shorter than cost.count when the AI declines.
export function preferredSacrifices(
  b: Board,
  p: Seat,
  c: Card,
  cost: NonNullable<Price["sacrifice"]>,
  sacrificesSelf: boolean,
) {
  const ctx = { host: c, me: p };
  b.scanLayer?.(b.field.length);
  const left = b.field
    .filter(
      (x) =>
        x.ctrl === p &&
        (!sacrificesSelf || x !== c) &&
        matches(x, cost.filter, ctx, b),
    )
    .sort((x, y) => sacrificeCost(x, c) - sacrificeCost(y, c));
  const out: Card[] = [];
  while (out.length < cost.count) {
    let pick: Card | undefined;
    for (const wanted of c.def.sacPrefs ?? []) {
      pick = left.find((x) => matches(x, wanted, ctx, b));
      if (pick) break;
    }
    if (!pick)
      for (const x of left)
        if (x.def.sacMe && x.def.sacMe > (pick?.def.sacMe ?? 0)) pick = x;
    if (!pick) {
      const lands = left.filter((x) => x.is("Land"));
      if (lands.length) {
        let top = 6;
        for (const x of p.Hand) if (!x.is("Land")) top = Math.max(top, x.def.mv);
        for (const x of p.Library) top = Math.max(top, x.def.mv);
        const held = p.Hand.filter((x) => x.is("Land")).length;
        if (lands.length + Math.min(2, held) >= top) pick = lands[0];
      }
    }
    if (!pick) break;
    out.push(pick);
    left.splice(left.indexOf(pick), 1);
  }
  return out;
}
