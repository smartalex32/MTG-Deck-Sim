// A small deterministic policy after Forge 2.0.14 ComputerUtil.scoreHand,
// PlayerControllerAi, AiController, AiAttackController and AiBlockController.
// Card-Forge contributors, GPL-3.0. No opponent hand or library inspection.
import { Card, Seat, amount, condition, matches, type Context } from "./model.ts";
import { canAttack, canBlock, first, lethal } from "./combat.ts";
import { colors, quote } from "./mana.ts";
import type { Game, Item } from "./game.ts";
import type { Rule } from "./compile.ts";

// AiController.chooseSpellAbilityToPlay filters the ordinary action list.
// Land drops, counters and casts during PlayEffect resolution use other paths.
const allowed = (g: Game, c: Card) =>
  g.cardUse === "all" || !(c.front ?? c.def).removedFromAI;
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
    p.mulligans++;
    if (g.players.length === 2 || p.mulligans > 1) bottom++;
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
    "Fight",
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
  if (r.filters.AITgts && g.cardUse === "forge") {
    const preferred = options.filter((t) => matches(t, r.filters.AITgts, ctx));
    if (preferred.length) options = preferred;
  }
  if (r.op === "ChoosePlayer") {
    const seats = options.filter((x): x is Seat => x instanceof Seat);
    switch (r.args.AILogic) {
      case "MostCardsInHand":
        return seats.reverse().sort((a, b) => b.Hand.length - a.Hand.length)[0];
      case "LeastCreatures": {
        const count = (p: Seat) =>
          g.field.filter((x) => x.ctrl === p && x.creature).length;
        return seats.reverse().sort((a, b) => count(a) - count(b))[0];
      }
      case "Curse":
        return (
          seats
            .filter((p) => p !== ctx.me)
            .sort((a, b) => board(g, b) - board(g, a))[0] ?? seats[0]
        );
      default:
        return seats.includes(ctx.me) ? ctx.me : seats[0];
    }
  }
  const pod = g.players.length > 2;
  const bad =
    removal(r) ||
    (pod &&
      (r.op === "Goad" || r.op === "DestroyAll" || r.op === "DamageAll")) ||
    r.op === "Reveal" ||
    (r.op === "Dig" && r.args.ValidTgts === "Opponent") ||
    r.args.IsCurse === "True" ||
    (r.op === "Pump" && amount(g, ctx, r.nums.NumDef) < 0);
  if (r.op === "Attach" && r.args.TgtZone === "Graveyard")
    return options
      .filter((x): x is Card => x instanceof Card)
      .sort((a, b) => value(b) - value(a))[0];
  if (r.op === "Counter")
    return options.find((t) => t instanceof Card && t.ctrl !== ctx.me);
  if (r.op === "CopySpellAbility") {
    // CopySpellAbilityAi excludes copy effects. Otherwise a storm copy
    // can retarget its still-pending original forever.
    const eligible = options.filter(
      (x) => x instanceof Card && spell(x)?.op !== "CopySpellAbility",
    );
    return (
      eligible.find((x) => x instanceof Card && x.ctrl === ctx.me) ??
      eligible[0]
    );
  }
  const damage = r.op === "DealDamage" ? amount(g, ctx, r.nums.NumDmg) : 0;
  // ComputerUtilCard.evaluateRemovalTargetPriority evaluates the controller
  // once per choice. DamageDealAi first looks for a lethal player target.
  const boards = new Map<Seat, number>();
  const score = (t: Card | Seat) => {
    if (t instanceof Seat) {
      if (!pod) return damage >= t.life ? 100 : 1;
      if (damage >= t.life) return Infinity;
      if (r.op === "Discard" && !t.Hand.length) return -1;
      return 1;
    }
    if (
      (r.op === "Tap" && t.tapped) ||
      (r.op === "Untap" && !t.tapped) ||
      (r.op === "Destroy" && t.has("Indestructible"))
    )
      return -1;
    if (r.op === "Regenerate" && t.regenerate) return -1;
    if (r.op === "Pump" && !bad && (t.attacking || t.blocking))
      return value(t) + Math.max(0, t.power);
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
    if (
      pod &&
      bad &&
      ["Destroy", "ChangeZone", "DealDamage", "GainControl", "Goad"].includes(
        r.op,
      )
    ) {
      if (!boards.has(t.ctrl)) boards.set(t.ctrl, board(g, t.ctrl, ctx.me));
      const base = t.creature
        ? podValue(t)
        : 50 + t.def.mv * 30 + (t.counters.LOYALTY ?? 0) * 10;
      return base + (t.token ? 30 : 0) + Math.trunc(boards.get(t.ctrl)! / 4);
    }
    return value(t);
  };
  if (pod) {
    let best: Card | Seat | undefined,
      high = -1;
    for (const t of options) {
      if (((t instanceof Seat ? t : t.ctrl) === ctx.me) === bad) continue;
      const n = score(t);
      if (
        n > high ||
        (n === high &&
          t instanceof Seat &&
          best instanceof Seat &&
          r.op !== "LoseLife" &&
          t.life < best.life)
      ) {
        high = n;
        best = t;
      }
    }
    return best;
  }
  return options
    .filter((t) => ((t instanceof Seat ? t : t.ctrl) === ctx.me) !== bad)
    .filter((t) => score(t) >= 0)
    .sort((x, y) => score(y) - score(x))[0];
}
// CharmAi considers useful modes before bonus life gain or a pump with no
// combat. Selection is scored here, but the resolver retains printed order.
export function modeValue(g: Game, r: Rule, ctx: Context) {
  const t = ctx.target;
  if (r.filters.ValidTgts && !t) return 0;
  if (
    t instanceof Seat &&
    r.op === "DealDamage" &&
    amount(g, ctx, r.nums.NumDmg) >= t.life
  )
    return Infinity;
  if (t instanceof Card && removal(r)) return value(t);
  if (
    r.op === "Draw" ||
    r.op === "Token" ||
    r.op === "ChangeZone" ||
    r.op === "CopyPermanent" ||
    r.args.AILogic === "Good"
  )
    return 2;
  if (
    r.op === "GainLife" ||
    (r.op === "Pump" && !(t instanceof Card && (t.attacking || t.blocking)))
  )
    return 0;
  return 1;
}
// ExploreAi.shouldPutInGraveyard and Default.ai. Count potential
// sources even when tapped, including mana sources still in hand.
export function exploreDiscard(g: Game, p: Seat, top: Card) {
  const mana = (c: Card) =>
    c.def.basicMana || c.rules.some((r) => r.op === "Mana" && !r.blocked);
  let sources = 0,
    lands = 0,
    held = false;
  for (const c of g.field)
    if (c.ctrl === p && mana(c)) {
      sources++;
      if (c.is("Land")) lands++;
    }
  for (const c of p.Hand)
    if (mana(c)) {
      sources++;
      if (c.is("Land")) held = true;
    }
  return (!held && lands <= 2) || top.def.mv - 2 >= sources;
}

// DrawAi.targetAI reserves three cards for voluntary draws. This never
// suppresses mandatory triggers or a spell making an opponent draw.
export function declineDraw(g: Game, ctx: Context, r: Rule) {
  if (
    r.op !== "Draw" ||
    r.filters.ValidTgts ||
    (r.args.Defined && r.args.Defined !== "You" && r.args.Defined !== "Player")
  )
    return false;
  const n = amount(g, ctx, r.nums.NumCards, 1);
  return n >= ctx.me.Library.length - 3;
}
// ComputerUtil.isWorseThanDraw, also used by DrawAi and ChangeZoneAi.
export function cycleAtEnd(g: Game, p: Seat) {
  if (p.lost || p.Library.length < 2) return;
  const lands = g.field.filter(
    (x) => x.ctrl === p && x.is("Land") && colors(x.def, p),
  ).length;
  for (const c of p.Hand.slice()) {
    if (!allowed(g, c) || !c.def.cycle || p.lost || !p.Hand.includes(c))
      continue;
    if (g.players.length > 2 && declineDraw(g, { me: p, host: c }, c.def.cycle)) continue;
    const inHand = p.Hand.filter((x) => x.is("Land")).length,
      spells = p.Hand.filter((x) => !x.is("Land"));
    const highest = Math.max(6, ...spells.map((x) => x.def.mv));
    const worse = c.is("Land")
      ? lands >= highest ||
        (lands + inHand > 6 && inHand > 1) ||
        (lands > 3 && !spells.length)
      : c.def.mv > lands + inHand + 2 ||
        (c.def.mv > lands + inHand &&
          c.def.mv > lands + 1 &&
          spells.length > 1) ||
        (lands > 5 && c.def.mv <= 1 && !c.def.cost.x);
    if (
      (worse ||
        (c.def.cycle.op === "ChangeZone" && !inHand && lands < highest)) &&
      g.cycle(c)
    )
      g.priority();
  }
}
export function land(g: Game, p: Seat) {
  const owned = g.field.filter((c) => c.ctrl === p);
  const have = owned.reduce((m, c) => m | colors(c.def, p), 0);
  const spells = [...g.available(p), ...p.Command].filter((c) => !c.is("Land"));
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
  const ordinary = g
    .available(p)
    .filter(
      (c) =>
        c.is("Land") && (!c.def.needsLand || owned.some((x) => x.is("Land"))),
    )
    .sort((a, b) => score(b) - score(a))[0];
  return ordinary ?? g.available(p).find((c) => c.def.landFace);
}
function worth(
  g: Game,
  p: Seat,
  c: Card,
  r: Rule | undefined,
  before: boolean,
) {
  if (
    !allowed(g, c) ||
    c.is("Land") ||
    (c.is("Legendary") && g.field.some((x) => x.ctrl === p && x.def === c.def))
  )
    return false;
  if ((c.is("Instant") || c.is("Sorcery")) && (!r || r.blocked)) return false;
  if (
    r?.op === "Counter" ||
    r?.op === "Regenerate" ||
    r?.op === "PreventDamage" ||
    r?.op === "CopySpellAbility"
  )
    return false;
  if (g.players.length > 2 && r && declineDraw(g, { me: p, host: c }, r)) return false;
  // PumpAllAi.checkApiLogic and ComputerUtilCard.shouldPumpCard:
  // a sorcery needs a likely attacker now. Only instants can wait for blocks.
  if (
    before &&
    c.is("Sorcery") &&
    (r?.op === "PumpAll" || (r?.op === "Pump" && r.filters.Defined)) &&
    r.args.IsCurse !== "True" &&
    !r.filters.ValidTgts
  ) {
    const ctx = { host: c, me: p },
      opponent = chooseDefender(g, p, true);
    const bonus = amount(g, ctx, r.nums.NumAtt, 0);
    if (!opponent || (bonus <= 0 && r.args.NumAtt !== "Double")) return false;
    const defense = amount(g, ctx, r.nums.NumDef, 0);
    return attackPlan(g, p, opponent, true, { host: c, r }).some(
      (x) =>
        x.toughness + defense > 0 &&
        matches(
          x,
          r.filters.ValidCards ?? r.filters.Valid ?? r.filters.Defined,
          ctx,
        ),
    );
  }
  if (c.is("Instant") && r && removal(r) && !before) return false;
  if (g.players.length > 2 && r?.op === "Vote") {
    return (
      r.args.AILogic === "Always" ||
      (r.args.AILogic === "Torture" && !before) ||
      (r.args.AILogic === "Judgment" &&
        g.field.some((x) => matches(x, r.filters.VoteCard, { me: p, host: c })))
    );
  }
  if (
    r?.op === "DestroyAll" ||
    r?.op === "DamageAll" ||
    r?.op === "ChangeZoneAll"
  ) {
    const ctx = { host: c, me: p };
    if (
      g.players.length > 2 &&
      (r.op === "DestroyAll" ||
        (r.op === "ChangeZoneAll" && r.args.Origin === "Battlefield"))
    ) {
      // DestroyAllAi.doMassRemovalLogic returns from its first opponent
      // comparison. Do not sum three opposing armies against one.
      const opponents = g.opponents(p),
        other = opponents[0];
      if (!other) return false;
      if (r.args.AILogic === "Always") return true;
      const hits = g.field.filter(
        (x) =>
          (x.ctrl === p || x.ctrl === other) &&
          matches(x, r.filters.ValidCards ?? r.filters.ChangeType, ctx) &&
          !(r.op === "DestroyAll" && x.has("Indestructible")),
      );
      if (!hits.some((x) => x.ctrl === other)) return false;
      const creatures = hits.every((x) => x.creature);
      const edge = hits.reduce(
        (n, x) =>
          n +
          (x.ctrl !== p ? 1 : r.filters.ValidTgts ? 0 : -1) *
            (creatures ? combatValue(x) : x.def.mv + 1),
        0,
      );
      if (
        edge <=
          (creatures
            ? Math.trunc(200 / (r.filters.ValidTgts ? 1 : opponents.length))
            : 3) &&
        !(creatures && !before && incoming(g, p, other) >= p.life)
      )
        return false;
    } else {
      const impact = g.field
        .filter((x) =>
          matches(x, r.filters.ValidCards ?? r.filters.ChangeType, ctx),
        )
        .reduce((sum, x) => sum + (x.ctrl === p ? -1 : 1) * value(x), 0);
      if (impact <= 0) return false;
    }
  }
  if (
    ((r?.op === "Pump" || r?.op === "PumpAll") && r.args.IsCurse !== "True") ||
    r?.op === "AddPhase" ||
    r?.next?.op === "AddPhase"
  )
    return false;
  // ComputerUtil.castPermanentInMain1 considers the spell's own hint.
  // An unrelated card in command does not accelerate every spell in hand.
  if (
    !before ||
    !c.def.mv ||
    c.has("Haste") ||
    c.has("Exalted") ||
    c.def.main1 === "ALWAYS"
  )
    return true;
  const mine = g.field.filter((x) => x.ctrl === p && x.creature);
  if (c.def.main1 === "OPPONENTCREATURES")
    return g.field.some((x) => x.ctrl !== p && x.creature);
  if (c.def.main1 && mine.length) return true;
  if (r && removal(r)) return mine.some(canAttack);
  if (c.is("Equipment"))
    return (
      mine.length > 0 &&
      !g.field.some((x) => x.ctrl === p && x.is("Equipment") && !x.attached)
    );
  return (
    (r?.op === "ChangeZone" && r.args.Origin === "Library") ||
    (!c.creature && mine.some((x) => x.has("Prowess")))
  );
}
export function main(g: Game, p: Seat, before: boolean) {
  for (;;) {
    g.budget();
    if (p.lost || !g.opponents(p).length) return;
    const options = [...g.available(p), ...p.Command].filter((c) =>
      worth(g, p, c, spell(c), before),
    );
    const score = (c: Card) =>
      c.def.mv +
      c.def.priority +
      (c.def.mv === 0 || (c.permission && c.zone === "Graveyard") ? 50 : 0) -
      (c.is("Equipment") && !g.field.some((x) => x.ctrl === p && x.creature)
        ? 9
        : 0) +
      (c.creature ? 1 : 0);
    options.sort((a, b) => score(b) - score(a));
    // An Adventure can provide value before committing the permanent.
    const alt = p.Hand.filter((c) => allowed(g, c) && c.def.otherFace).sort(
      (a, b) => b.def.otherFace!.mv - a.def.otherFace!.mv,
    );
    if (
      alt.some((c) => {
        const face = c.def.otherFace!,
          r = face.rules.find((r) => r.args.SP);
        if (r?.blocked || r?.op === "Counter" || r?.op === "CopySpellAbility")
          return false;
        if (
          before &&
          !(r && (removal(r) || r.op === "Pump" || r.op === "PumpAll")) &&
          !face.keywords.includes("Haste")
        )
          return false;
        if (
          (r?.op === "Pump" || r?.op === "PumpAll") &&
          !g.field.some((x) => x.ctrl === p && canAttack(x))
        )
          return false;
        return g.playOther(c);
      }) ||
      options.some((c) => g.play(c)) ||
      (!before &&
        p.Hand.some(
          (c) => allowed(g, c) && c.def.morph && g.playOther(c, true),
        )) ||
      (before &&
        p.Graveyard.some((c) => allowed(g, c) && c.def.unearth && g.unearth(c)))
    ) {
      g.priority();
      continue;
    }
    let used = false;
    const extras = [...p.Hand, ...p.Graveyard, ...p.Command, ...p.Exile].filter(
      (c) => c.rules.some((r) => r.args.AB && r.args.ActivationZone === c.zone),
    );
    for (const c of [...g.field, ...extras]) {
      if (c.ctrl !== p || !allowed(g, c)) continue;
      if ((c.front?.morph || c.manifested) && g.turnUp(c)) {
        used = true;
        break;
      }
      const loyalty = c.is("Planeswalker");
      const abilities = loyalty
        ? c.rules.slice().sort((a, b) => {
            const rank = (r: Rule) =>
              r.args.Ultimate
                ? 3
                : removal(r) && r.filters.ValidTgts
                  ? 2
                  : r.price.loyalty >= 0
                    ? 1
                    : 0;
            return rank(b) - rank(a);
          })
        : c.rules;
      for (const r of abilities) {
        if (
          !r.args.AB ||
          r.blocked ||
          (c.zone === "Battlefield" && c.used.has(r)) ||
          g.activated.get(r)?.has(c.physical) ||
          (r.op === "Mana" &&
            !r.price.isLoyalty &&
            !(
              r.manualMana &&
              options.some(
                (x) =>
                  x.def.cost.mana.pips.some((pip) =>
                    r.produce.some((unit) => unit & pip.mask),
                  ) ||
                  amount(g, { host: c, me: p }, r.nums.Amount, 1) >
                    r.price.mana.generic,
              )
            )) ||
          r.op === "ManaReflected" ||
          r.op === "Counter"
        )
          continue;
        if (
          (r.op === "Attach" && c.attached) ||
          r.op === "Regenerate" ||
          r.op === "PreventDamage" ||
          r.op === "CopySpellAbility" ||
          (r.price.crew && (!before || c.creature || c.sick)) ||
          (r.op === "Animate" && !before && !loyalty) ||
          (before && loyalty && !removal(r) && r.op !== "Mana") ||
          r.op === "Pump" ||
          r.op === "PumpAll"
        )
          continue;
        if (
          before &&
          !loyalty &&
          r.op !== "Animate" &&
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
        // Avoid spending a held answer on a low priority activation.
        if (
          !loyalty &&
          !before &&
          (r.price.mana.generic || r.price.mana.pips.length) &&
          p.Hand.some(
            (x) =>
              x.is("Instant") && spell(x)?.op === "Counter" && quote(g, p, x),
          )
        )
          continue;
        if (g.players.length > 2 && declineDraw(g, { me: p, host: c }, r)) continue;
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
export function response(g: Game, item: Item, priority?: Seat) {
  // After a cast the caster retains priority. After resolution or APNAP
  // trigger placement the active player receives it first.
  const order =
    g.players.length > 2
      ? g.order(
          priority ??
            (item.trigger || (!item.spell && !item.rule?.args.AB)
              ? g.active
              : item.me),
        )
      : [item.me, ...g.opponents(item.me)];
  // Counter abilities are uncommon. Scan the battlefield once per window,
  // not once per opponent, and preserve the battlefield-before-hand order.
  let counters: Card[] | undefined;
  for (const p of order) {
    if (p === item.me) {
      if (
        item.spell &&
        (item.host.is("Instant") || item.host.is("Sorcery")) &&
        !item.host.token
      ) {
        for (const c of item.me.Hand)
          if (
            allowed(g, c) &&
            c.is("Instant") &&
            spell(c)?.op === "CopySpellAbility" &&
            g.play(c)
          )
            return true;
      }
      continue;
    }

    if (
      item.rule?.op === "Destroy" &&
      item.target instanceof Card &&
      item.target.ctrl === p &&
      allowed(g, item.target) &&
      !item.target.regenerate &&
      !item.rule.args.NoRegen
    ) {
      const target = item.target;
      for (const r of target.rules)
        if (
          r.args.AB &&
          r.op === "Regenerate" &&
          !target.used.has(r) &&
          g.play(target, r)
        )
          return true;
    }
    counters ??= g.field.filter((c) => c.rules.some((r) => r.op === "Counter" && r.args.AB));
    for (const c of counters.length ? counters.concat(p.Hand) : p.Hand) {
      if (c.ctrl !== p) continue;
      for (const r of c.rules)
        if (
          r.op === "Counter" &&
          r.args.AB &&
          !r.blocked &&
          !c.used.has(r) &&
          g.stackTargets(r).includes(item) &&
          g.play(c, r)
        )
          return true;
    }
    for (const c of p.Hand) {
      if (!c.is("Instant")) continue;
      const r = spell(c);
      if (!r || r.blocked) continue;
      if (r.op === "Counter" && g.stackTargets(r).includes(item) && g.play(c))
        return true;
      if (!allowed(g, c)) continue;
      if (
        r.op === "PumpAll" &&
        r.lists.KW?.includes("Indestructible") &&
        item.rule &&
        ((["DestroyAll", "DamageAll"].includes(item.rule.op) &&
          g.field.some((x) => x.ctrl === p && x.creature)) ||
          (item.target instanceof Card &&
            item.target.ctrl === p &&
            ["Destroy", "DealDamage"].includes(item.rule.op))) &&
        g.play(c)
      )
        return true;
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
const power = (c: Card) =>
  Math.max(0, c.strength) * (c.has("Double Strike") ? 2 : 1);
// AiProps.AI_IN_DANGER_THRESHOLD and AI_IN_DANGER_MAX_THRESHOLD are both four.
const dangerLife = (p: Seat, n: number) => p.life - n < Math.min(4, p.life);
const kills = (a: Card, b: Card) =>
  !b.regenerate &&
  !b.protectsFrom(a) &&
  !b.has("Indestructible") &&
  a.strength * (a.has("Double Strike") ? 2 : 1) >= lethal(a, b) &&
  !(
    first(b) &&
    !first(a) &&
    b.strength >= lethal(b, a) &&
    !a.has("Indestructible")
  );
// CreatureEvaluator's scale is important here. AiBlockController measures
// the minimum profitable trade against twice the defender's remaining life.
function combatValue(c: Card) {
  const p = Math.max(0, c.strength),
    t = c.toughness;
  return (
    (c.token ? 80 : 100) +
    p * 15 +
    t * 10 +
    c.def.mv * 5 +
    (c.has("Flying") ? p * 10 : c.has("Reach") ? 5 : 0) +
    (c.has("Menace") ? p * 4 : 0) +
    (c.has("Fear") || c.has("Intimidate") ? p * 6 : 0) +
    (c.has("Indestructible") ? 70 : 0) +
    (c.has("Hexproof")
      ? 35
      : c.has("Shroud")
        ? 30
        : c.def.wards?.length
          ? 10
          : 0) +
    (p
      ? (c.has("Double Strike") ? 10 + p * 15 : first(c) ? 10 + p * 5 : 0) +
        (c.has("Deathtouch") ? 25 : 0) +
        (c.has("Lifelink") ? p * 10 : 0) +
        (c.has("Trample") ? (p - 1) * 5 : 0) +
        (c.has("Vigilance") ? (p + t) * 5 : 0)
      : 0)
  );
}
// Additional public CreatureEvaluator terms for multiplayer threat and
// trade decisions. Keep the previous duel valuation and seed stream.
function podValue(c: Card) {
  if ((c.tapped && c.skipUntap) || (c.cantAttack && c.cantBlock))
    return 50 + c.def.mv * 5;
  let v = combatValue(c) + Number(!c.tapped);
  if (c.has("Horsemanship") || c.has("Wither")) v += 10 * c.strength;
  if (c.has("Persist") && !c.token && !c.counters.M1M1) v += 30;
  if (c.def.protection?.length) v += 20;
  if (c.has("Exalted")) v += 15;
  if (c.has("Prowess")) v += 5;
  if (c.has("Defender") || c.cantAttack) v -= 9 * c.strength + 40;
  if (c.cantBlock) v -= 10;
  else if (c.goadedBy || c.goadSource) v -= 5;
  return v;
}

function projected(
  g: Game,
  attackers: Card[],
  defenders: Card[],
  protecting?: Seat,
) {
  // Simulate the best obvious blocks before declaring an all-out attack.
  // Attackers tied up by a blocker do not count toward a lethal race.
  // getLifeThreateningCommanders tests unblocked damage even before
  // considering whether a chump block would absorb it.
  if (
    protecting &&
    attackers.some(
      (a) =>
        a.commander &&
        (protecting.damage.get(a.physical) ?? 0) + power(a) >= 21,
    )
  )
    return Infinity;
  const remaining = defenders.slice();
  let face = 0;
  const order = attackers.slice().sort((a, b) => power(b) - power(a));
  if (g.players.length > 2) order.sort(byEvasion);
  let unassigned = protecting ? attackers.reduce((n, c) => n + power(c), 0) : 0;
  for (const a of order) {
    const options = remaining
      .filter((b) => canBlock(b, a, g.field))
      .sort((x, y) => y.toughness - x.toughness);
    const n = a.has("Menace") ? 2 : 1;
    // ComputerUtil.predictNextCombatsRemainingLife simulates the defending
    // AI, not a maximally chumping opponent. Never look at their hand here.
    if (protecting && !dangerLife(protecting, unassigned)) {
      const i = options.findIndex(
        (b) =>
          !kills(a, b) ||
          (kills(b, a) && podValue(b) + 2 * protecting.life - 5 < podValue(a)),
      );
      if (i < 0) options.length = 0;
      else if (i > 0) options.unshift(...options.splice(i, 1));
    }
    if (options.length < n) {
      face += power(a);
      continue;
    }
    const assigned = options.slice(0, n);
    const overflow = a.has("Trample")
      ? Math.max(
          0,
          power(a) - assigned.reduce((sum, b) => sum + lethal(a, b), 0),
        )
      : 0;
    face += overflow;
    unassigned -= power(a) - overflow;
    for (const b of assigned) remaining.splice(remaining.indexOf(b), 1);
  }
  return face;
}
const futureAttacker = (c: Card) =>
  c.creature &&
  !c.cantAttack &&
  (!c.has("Defender") || c.ignoreDefender) &&
  power(c) > 0;
function incoming(g: Game, p: Seat, o: Seat) {
  return projected(
    g,
    g.field.filter((c) => c.ctrl === o && futureAttacker(c) && !c.skipUntap),
    g.field.filter((c) => c.ctrl === p && c.creature && !c.tapped),
    p,
  );
}
// ComputerUtil.evaluateBoardPositionChanged. Use only public counts and
// model each possible counterattack separately, as in predictNextCombatsRemainingLife.
function board(g: Game, o: Seat, p?: Seat) {
  let rating = o.Hand.length * 15;
  for (const c of g.field) if (c.ctrl === o && c.is("Land")) rating += 8;
  if (o.Library.length < 3) rating = Math.trunc(rating / 5);
  for (const c of g.field)
    if (c.ctrl === o) {
      if (c.creature) rating += Math.trunc((g.players.length > 2 ? podValue(c) : combatValue(c)) / 2);
      else if (c.is("Planeswalker"))
        rating += 50 + c.def.mv * 20 + c.counters.LOYALTY * 10;
      else if (!c.is("Land")) rating += 25 + c.def.mv * 15;
    }
  if (!p) return rating + 3 * o.life;
  const loss = incoming(g, p, o);
  return rating + (loss >= p.life ? p.life + 20 : loss) ** 2;
}
function walkerScore(c: Card) {
  const loyalty = c.counters.LOYALTY;
  const ultimate = c.rules.find((r) => r.args.Ultimate);
  if (!ultimate) return -1;
  return (
    loyalty * 10 +
    (ultimate.price.loyalty < 0 && -ultimate.price.loyalty - loyalty <= 1
      ? 10000
      : 0)
  );
}
const byWalker = (a: Card, b: Card) =>
  walkerScore(b) - walkerScore(a) || b.def.mv - a.def.mv;
// AiAttackController.choosePreferredDefenderPlayer and chooseDefender.
// Forecasting a pump must not consume the random draw for actual combat.
export function chooseDefender(g: Game, p: Seat, forecast = false) {
  const opponents = g.opponents(p);
  if (opponents.length <= 1) return opponents[0];
  const scores = opponents.map(
    (o) =>
      board(g, o, p) +
      Math.max(0, 20 - o.life) ** 2 +
      (o === g.monarch ? 80 : 0) +
      (o === g.initiative ? 80 : 0),
  );
  const threshold = Math.max(...scores) - 10 - g.turn;
  const choices = opponents.filter((_, i) => scores[i] >= threshold);
  const preferred = forecast
    ? opponents[scores.indexOf(Math.max(...scores))]
    : choices[g.random(choices.length)];
  const walker = g.field
    .filter((c) => c.ctrl !== p && c.is("Planeswalker"))
    .sort(byWalker)[0];
  if (
    walker &&
    walker.ctrl !== preferred &&
    projected(
      g,
      g.field.filter((c) => c.ctrl === p && canAttack(c)),
      g.field.filter((c) => c.ctrl === preferred && c.creature && !c.tapped),
    ) < preferred.life
  )
    return walker.ctrl;
  return preferred;
}
// PlayerControllerAi.vote delegates to ComputerUtil.vote. The default
// without a voting hint is random. Judgment's later voters follow the first.
export function vote(
  g: Game,
  voter: Seat,
  options: (Rule | Card | Seat)[],
  r: Rule,
  first?: Rule | Card | Seat,
) {
  switch (r.args.AILogic) {
    case "Judgment": {
      if (first && options.includes(first)) return first;
      const cards = options.filter((t): t is Card => t instanceof Card);
      const rate = cards.every((c) => c.creature)
        ? combatValue
        : (c: Card) => c.def.mv;
      return cards.sort((a, b) => rate(b) - rate(a))[0] ?? options[0];
    }
    case "Torture":
      return options[1] ?? options[0];
    case "GraceOrCondemnation": {
      const cards = [
        ...g.field,
        ...g.players.flatMap((p) => p.Graveyard),
      ].filter((c) => c.creature);
      return (
        options[
          cards.filter((c) => c.ctrl === voter).length * 2 > cards.length
            ? 0
            : 1
        ] ?? options[0]
      );
    }
    default:
      return options[g.random(options.length)];
  }
}
// ComputerUtilCombat.categorizeAttackersByEvasion. Keep power order within
// each group. Menace changes the number of blockers, not the evasion group.
function evasive(c: Card) {
  return (
    !!c.def.protection?.length ||
    c.has("Flying") ||
    c.has("Horsemanship") ||
    c.has("Fear") ||
    c.has("Intimidate") ||
    c.has("Shadow") ||
    c.has("Skulk")
  );
}
const byEvasion = (x: Card, y: Card) => Number(evasive(y)) - Number(evasive(x));
const attackEffect = (c: Card) =>
  c.attackHint ||
  c.has("Myriad") ||
  c.rules.some((r) => r.op === "Attacks" && !r.blocked && !r.args.Alone);
const byPower = (x: Card, y: Card) => y.power - x.power;

// Match.prepareAllZones -> PlayerControllerAi.setupAutoProfile. Deck.getAverageCMC
// counts each nonland definition once and divides two Java integers. Ignore
// the additional deck-name shortcut. The deck object is shared across games.
const slowDeck = new WeakMap<Seat["deck"], boolean>();
function nonAggro(p: Seat) {
  const deck = p.deck;
  if (!slowDeck.has(deck)) {
    let total = 0,
      count = 0;
    for (const d of new Set([...deck.main, ...deck.commanders])) {
      if (
        d.types.includes("Land") ||
        !d.types.some((t) =>
          [
            "Creature",
            "Artifact",
            "Instant",
            "Sorcery",
            "Enchantment",
            "Planeswalker",
          ].includes(t),
        )
      )
        continue;
      count++;
      total += d.mv;
    }
    slowDeck.set(deck, count > 0 && Math.trunc(total / count) > 3);
  }
  return slowDeck.get(deck)!;
}

// AiAttackController.notNeededAsBlockers and ComputerUtil.predictNextCombatsRemainingLife.
// Try sending the strongest first. The same guard can cover several opponents'
// prospective combats. Java stops releasing blockers at the first unsafe attack.
function reserveGuards(
  g: Game,
  p: Seat,
  attackers: Card[],
  reserved: Set<string>,
  aggression: number,
) {
  const cautious = nonAggro(p);
  const guards = g.field.filter(
    (c) => c.ctrl === p && c.creature && !c.tapped && !c.cantBlock,
  );
  const waves = g
    .opponents(p)
    .map((o) =>
      g.field
        .filter((c) => c.ctrl === o && futureAttacker(c) && !c.skipUntap)
        .sort(byPower)
        .sort(byEvasion),
    )
    .filter(
      (wave) =>
        wave.length &&
        (cautious ||
          wave.some(
            (c) =>
              c.commander && (p.damage.get(c.physical) ?? 0) + power(c) >= 21,
          ) ||
          wave.reduce((sum, c) => sum + power(c), 0) >= p.life),
    );
  if (!waves.length) return;
  const untaps = g.field.flatMap((host) =>
    host.rules
      .filter(
        (r) =>
          r.op === "UntapOtherPlayer" &&
          r.args.ValidPlayer !== "You" &&
          condition(g, { host, me: host.ctrl }, r),
      )
      .map((r) => ({ host, r })),
  );
  const willUntap = (c: Card) =>
    untaps.some(({ host, r }) =>
      matches(c, r.filters.ValidCard, { host, me: host.ctrl }),
    );
  const candidates = attackers.filter(
    (c) =>
      !c.has("Vigilance") &&
      !willUntap(c) &&
      !reserved.has(c.id) &&
      waves.some((wave) => wave.some((a) => canBlock(c, a, g.field))),
  );
  const withdrawn = new Set<Card>();
  const risk = () => {
    let worst = 0;
    for (const wave of waves) {
      const available = guards.filter((c) => !withdrawn.has(c));
      let loss = 0;
      for (const a of wave) {
        let hit = power(a);
        const i = available.findIndex((b) => canBlock(b, a, g.field));
        if (i >= 0) {
          const j = a.has("Menace")
            ? available.findIndex((b, k) => k > i && canBlock(b, a, g.field))
            : -1;
          if (!a.has("Menace") || j >= 0) {
            const shield =
              lethal(a, available[i]) + (j < 0 ? 0 : lethal(a, available[j]));
            if (j >= 0) available.splice(j, 1);
            available.splice(i, 1);
            hit = a.has("Trample") ? Math.max(0, hit - shield) : 0;
          }
        }
        loss += hit;
        if (
          (a.commander && (p.damage.get(a.physical) ?? 0) + hit >= 21) ||
          loss >= p.life ||
          (cautious && dangerLife(p, loss))
        )
          return Infinity;
      }
      worst = Math.max(worst, loss);
    }
    return worst;
  };
  let baseline = cautious ? risk() : 0;
  const allowance = 3 - Math.min(3, p.Library.length) + Number(aggression > 4);
  for (const c of candidates) {
    withdrawn.add(c);
    const next = risk();
    if (!Number.isFinite(next)) {
      withdrawn.delete(c);
      break;
    }
    if (cautious && next - baseline > power(c) + allowance) withdrawn.delete(c);
    else baseline = next;
  }
  for (const c of candidates) if (!withdrawn.has(c)) reserved.add(c.id);
}

// AiAttackController.declareAttackers, lines 1066–1266. Default.ai overrides
// AiProps' 40% attack-into-trade chance with zero. No random roll here.
function aggression(
  g: Game,
  p: Seat,
  o: Seat,
  attackers: Card[],
  burn: number,
  forecast: Card[],
) {
  const army = g.field.filter((c) => c.ctrl === p && futureAttacker(c));
  const foes = g.field
    .filter((c) => c.ctrl === o && c.creature)
    .sort(byEvasion);
  let damage = army.reduce((sum, c) => sum + power(c), 0);
  if (forecast !== attackers)
    for (let i = 0; i < forecast.length; i++)
      damage += power(forecast[i]) - power(attackers[i]);
  let counter = 0,
    forces = 0,
    attrition = 0;
  const unpaired = army.slice();
  for (const b of foes) {
    if (futureAttacker(b)) {
      counter += b.strength;
      forces++;
    }
    const i = unpaired.findIndex((a) => canBlock(b, a, g.field, true));
    if (i !== -1) {
      unpaired.splice(i, 1);
      attrition++;
    }
  }
  const defense = counter ? p.life / counter : 1_000_000;
  const offense = damage ? (o.life - burn) / damage : 1_000_000;
  const lead = defense - offense,
    outnumber = army.length - forces;
  if (lead > 0 && attackers.length > forces) {
    // The strongest attackers get blocked first. Remove up to one attacker
    // per potential blocker each round, including walls and tapped creatures.
    const spare = attackers.slice(forces);
    let life = o.life,
      dealt = spare.reduce((n, c) => n + Math.max(0, c.strength), 0);
    for (let i = 0; i < spare.length && dealt > 0; i += attrition) {
      if ((life -= dealt) <= 0) return 5;
      if (!attrition) {
        if (life <= 97 * dealt) return 5; // Java caps attrition at 98 rounds.
        break;
      }
      for (let j = i; j < Math.min(i + attrition, spare.length); j++)
        dealt -= Math.max(0, spare[j].strength);
    }
  }
  if (lead >= 1 && attackers.length > 1 && (offense < 2 || outnumber > 0))
    return 4;
  if (lead >= 0 && attackers.length > 1) return 3;
  if (lead + outnumber >= -1 || defense > 1) return 2;
  const unblockable = attackers.reduce(
    (n, c) => n + (foes.some((b) => canBlock(b, c, g.field)) ? 0 : power(c)),
    0,
  );
  const next = foes.reduce(
    (n, c) =>
      n +
      (futureAttacker(c) && !army.some((b) => canBlock(b, c, g.field, true))
        ? power(c)
        : 0),
    0,
  );
  return unblockable && -lead < 1 + (o.life - unblockable) / next ? 2 : 1;
}

// AiAttackController.SpellAbilityFactors and shouldAttack. A profitable
// group block differs from merely adding up every blocker on the table.
function willing(
  g: Game,
  a: Card,
  defenders: Card[],
  level: number,
  exalted = 0,
) {
  const trigger = attackEffect(a) || a.has("Lifelink") || a.has("Wither");
  if (a.toughness + exalted <= 0 || (!power(a) && !trigger && !exalted))
    return false;
  if (level === 5) return true;
  const blocks = defenders.filter((b) => canBlock(b, a, g.field));
  if (!blocks.length || (a.has("Menace") && blocks.length < 2)) return true;
  const attackPower = power(a) + exalted * (a.has("Double Strike") ? 2 : 1);
  const defense = a.toughness + exalted - a.damage;
  let one = false,
    fair = true,
    all = true,
    dangerous = false,
    killDanger = true;
  let total = 0,
    firstDamage = 0,
    shield = 0,
    groupDamage = 0;
  for (const b of blocks) {
    const risk = b.has("Wither") || b.has("Lifelink");
    const dies = !exalted
      ? kills(a, b)
      : !b.has("Indestructible") &&
        !b.protectsFrom(a) &&
        attackPower >= lethal(a, b);
    const killsUs = kills(b, a) && (b.has("Deathtouch") || power(b) >= defense);
    if (killsUs) {
      one = true;
      if (podValue(b) <= podValue(a)) fair = false;
    }
    if (!dies) all = false;
    if (risk) {
      dangerous = true;
      if (!dies) killDanger = false;
    }
    total += b.power;
    if (first(b)) firstDamage += b.strength;
    shield += b.toughness;
    if (
      !a.protectsFrom(b) &&
      !(first(a) && !first(b) && dies) &&
      (!dies || combatValue(b) + 2 * b.ctrl.life - 5 < combatValue(a))
    )
      groupDamage += power(b);
  }
  if (!first(a) && firstDamage >= defense && !a.has("Indestructible"))
    return false;
  const fatal = one || (!a.has("Indestructible") && groupDamage >= defense);
  if (all && fair && a.cantBlock) return true;
  if (!fatal && !dangerous && a.has("Trample") && a.strength + exalted > shield)
    return true;
  switch (level) {
    case 6:
      return all && fair;
    case 4:
      return all || (dangerous && killDanger && !one) || total === 0;
    case 3:
      return (all && fair) || ((trigger || (dangerous && killDanger)) && !one);
    case 2:
      return (all || trigger) && !one && ((dangerous && killDanger) || !fatal);
    default:
      return blocks.length === 1 && all && !one;
  }
}

function availableBurn(g: Game, p: Seat, o: Seat) {
  if (o.hexproof || o.shroud) return 0;
  let best = 0;
  for (const c of [...p.Hand, ...g.field]) {
    if (c.ctrl !== p) continue;
    for (const r of c.rules) {
      if (
        r.op !== "DealDamage" ||
        r.blocked ||
        !r.filters.ValidTgts ||
        !(c.zone === "Hand" ? r.args.SP : r.args.AB) ||
        c.used.has(r)
      )
        continue;
      const ctx = { host: c, me: p };
      const n = amount(g, ctx, r.nums.NumDmg);
      if (
        n > best &&
        matches(o, r.filters.ValidTgts, ctx) &&
        quote(g, p, c, r.args.AB ? r : undefined)
      )
        best = n;
    }
  }
  return best;
}

type Pump = { host: Card; r: Rule };
// ComputerUtilCombat.predictPowerBonusOfAttacker and its toughness counterpart.
// Forecast on a copy only for affected creatures. Real triggers and layers
// still apply once, after declaration. Targeted tricks are not guaranteed.
function forecastAttackers(g: Game, o: Seat, attackers: Card[], spell?: Pump) {
  const effects: Pump[] = spell ? [spell] : [];
  for (const host of g.field)
    for (const r of host.rules) {
      if (r.blocked || r.level > host.level) continue;
      if (
        (r.op === "Continuous" &&
          r.args.Affected?.includes("attacking") &&
          (r.args.AddPower || r.args.AddToughness)) ||
        (r.op === "Attacks" &&
          !r.args.Alone &&
          r.run &&
          !r.run.blocked &&
          !r.run.filters.ValidTgts &&
          (r.run.op === "Pump" || r.run.op === "PumpAll"))
      )
        effects.push({ host, r });
    }
  if (!effects.length) return attackers;
  return attackers.map((a) => {
    const copy: Card = Object.assign(Object.create(Card.prototype), a, {
      attacking: o,
    });
    for (const { host, r } of effects) {
      const ctx = {
        host: host === a ? copy : host,
        me: host.ctrl,
        event: { card: copy, player: a.ctrl, defendingPlayer: o },
        affected: copy,
      };
      if (!condition(g, ctx, r)) continue;
      if (r.op === "Continuous") {
        if (!matches(copy, r.filters.Affected, ctx)) continue;
        copy.power += amount(g, ctx, r.nums.AddPower);
        copy.toughness += amount(g, ctx, r.nums.AddToughness);
        continue;
      }
      if (
        r.op === "Attacks" &&
        (!matches(copy, r.filters.ValidCard, ctx) ||
          (r.args.FirstAttack && a.attacks > 0) ||
          (r.args.AttackDifferentPlayers && attackers.length < 2))
      )
        continue;
      const fx = r.run ?? r;
      const filter =
        fx.filters.ValidCards ?? fx.filters.Valid ?? fx.filters.Defined;
      if (
        filter
          ? !matches(copy, filter, ctx)
          : !(fx.args.Defined?.startsWith("TriggeredAttacker") || host === a)
      )
        continue;
      copy.power +=
        fx.args.NumAtt === "Double" ? a.power : amount(g, ctx, fx.nums.NumAtt);
      copy.toughness += amount(g, ctx, fx.nums.NumDef);
    }
    return copy;
  });
}

function podAttack(
  g: Game,
  p: Seat,
  o: Seat,
  attackers: Card[],
  defenders: Card[],
  reserved: Set<string>,
  spell?: Pump,
) {
  attackers.sort(byPower);
  const forecast = forecastAttackers(g, o, attackers, spell);
  const burn = availableBurn(g, p, o);
  if (projected(g, forecast, defenders) + burn >= o.life)
    return attackers.filter(
      (c, i) =>
        power(forecast[i]) || attackEffect(c) || c.goadedBy || c.goadSource,
    );
  let exalted = 0;
  for (const c of g.field)
    if (c.ctrl === p) for (const k of c.keys) if (k === "Exalted") exalted++;
  const forced = (c: Card) =>
    !!(c.goadedBy || c.goadSource || c.expires === "Sacrifice");
  if (exalted > 2 && !attackers.some(forced)) {
    const single = attackers.find((_, i) =>
      willing(g, forecast[i], defenders, 6, exalted),
    );
    if (single) return [single];
  }
  const level = aggression(g, p, o, attackers, burn, forecast);
  reserveGuards(g, p, attackers, reserved, level);
  return attackers
    .filter(
      (c, i) =>
        forced(c) ||
        ((!reserved.has(c.id) || c.has("Vigilance")) &&
          willing(
            g,
            forecast[i],
            defenders,
            level,
            attackers.length === 1 ? exalted : 0,
          )),
    )
    .sort((a, b) => Number(attackEffect(b)) - Number(attackEffect(a)));
}
export function attack(g: Game, p: Seat, o: Seat) {
  return attackPlan(g, p, o, false);
}
function attackPlan(g: Game, p: Seat, o: Seat, forecast: boolean, pump?: Pump) {
  const attackers = g.field.filter((c) => c.ctrl === p && canAttack(c));
  if (!attackers.length) return [];
  const defenders = g.field.filter(
    (c) => c.ctrl === o && c.creature && !c.tapped,
  );
  // Reserve the mana creatures needed for the most expensive postcombat play.
  const reserved = new Set<string>();
  if (attackers.some((c) => c.rules.some((r) => r.op === "Mana"))) {
    for (const c of [...g.available(p), ...p.Command].sort(
      (a, b) => b.def.mv - a.def.mv,
    )) {
      if (!worth(g, p, c, spell(c), false)) continue;
      const q = quote(g, p, c);
      if (!q) continue;
      for (const t of q.pay.taps) reserved.add(t.card);
      break;
    }
  }
  if (g.players.length > 2) {
    const send = podAttack(g, p, o, attackers, defenders, reserved, pump);
    if (
      !forecast && send.length &&
      g.field.some((c) => c.ctrl === o && c.is("Planeswalker")) &&
      projected(g, send, defenders) + availableBurn(g, p, o) < o.life
    )
      assignWalkers(g, o, send);
    return send;
  }
  const face = projected(g, attackers, defenders);
  if (face >= o.life) return attackers;
  const threats = g.field
    .filter(
      (c) =>
        c.ctrl === o &&
        c.creature &&
        !c.cantAttack &&
        (!c.has("Defender") || c.ignoreDefender),
    )
    .sort((x, y) => power(y) - power(x));
  let exposure = threats.reduce((sum, x) => sum + power(x), 0);
  // AiAttackController compares next-turn damage on both sides before
  // deciding whether a race can justify trading down or losing an attacker.
  const army = g.field.filter(
    (x) =>
      x.ctrl === p &&
      x.creature &&
      !x.cantAttack &&
      (!x.has("Defender") || x.ignoreDefender) &&
      power(x) > 0,
  );
  const potential = army.reduce((sum, c) => sum + power(c), 0);
  const turnsToWin = potential ? o.life / potential : Infinity;
  const lead = (exposure ? p.life / exposure : Infinity) - turnsToWin;
  const opposition = threats.filter((x) => power(x) > 0).length;
  const race =
    lead >= 1 &&
    attackers.length > 1 &&
    (turnsToWin < 2 || army.length > opposition);
  let allOut = false;
  if (lead > 0 && attackers.length > opposition) {
    const surplus = attackers
      .map(power)
      .sort((a, b) => a - b)
      .slice(0, attackers.length - opposition);
    const attrition = defenders.filter((b) =>
      attackers.some((a) => canBlock(b, a, g.field)),
    ).length;
    let life = o.life;
    while (surplus.length) {
      const dealt = surplus.reduce((s, v) => s + v, 0);
      if ((!attrition && dealt) || (life -= dealt) <= 0) {
        allOut = true;
        break;
      }
      if (!attrition) break;
      surplus.length = Math.max(0, surplus.length - attrition);
    }
  }
  const allGuards = g.field
    .filter((c) => c.ctrl === p && c.creature && !c.tapped && !c.cantBlock)
    .sort(
      (x, y) =>
        Number(canAttack(x) && !x.has("Vigilance")) -
          Number(canAttack(y) && !y.has("Vigilance")) || value(x) - value(y),
    );
  for (const threat of threats) {
    if (!dangerLife(p, exposure)) break;
    const options = allGuards.filter((c) => canBlock(c, threat, g.field));
    const need = threat.has("Menace") ? 2 : 1;
    if (options.length < need) continue;
    const picked = options.slice(0, need);
    for (const c of picked) {
      reserved.add(c.id);
      allGuards.splice(allGuards.indexOf(c), 1);
    }
    exposure -= threat.has("Trample")
      ? Math.min(power(threat), picked.reduce((s, c) => s + lethal(threat, c), 0))
      : power(threat);
  }
  const send = attackers.filter((c) => {
    if (c.goadedBy || c.goadSource) return true;
    if (allOut) return true;
    if (reserved.has(c.id) && !c.has("Vigilance")) return false;
    const trigger =
      c.attackHint ||
      c.rules.some((r) => r.op === "Attacks" && !r.blocked);
    if (!power(c) && !trigger) return false;
    const blocks = defenders.filter((b) => canBlock(b, c, g.field));
    if (!blocks.length || (c.has("Menace") && blocks.length < 2)) return true;
    if (
      blocks.some(
        (b) =>
          kills(b, c) &&
          (!kills(c, b) || (!race && combatValue(c) >= combatValue(b))),
      )
    )
      return false;
    // With one attacker or a losing race Forge also anticipates a group block.
    const gang = blocks.filter(
      (b) => !c.protectsFrom(b) && !(first(c) && !first(b) && kills(c, b)),
    );
    if (
      !race &&
      !c.has("Indestructible") &&
      gang.length > 1 &&
      (attackers.length === 1 || lead < 0) &&
      gang.reduce((sum, b) => sum + power(b), 0) >= lethal(gang[0], c)
    )
      return false;
    if (trigger || c.has("Trample") || blocks.every((b) => kills(c, b)))
      return true;
    return !exposure || attackers.length > defenders.length;
  });
  if (!forecast) assignWalkers(g, o, send);
  return send;
}
function assignWalkers(g: Game, o: Seat, send: Card[]) {
  // AiAttackController prioritizes threatened ultimates unless the player dies.
  const walkers = g.field
    .filter((c) => c.ctrl === o && c.is("Planeswalker"))
    .sort(
      g.players.length > 2
        ? byWalker
        : (x, y) => y.counters.LOYALTY - x.counters.LOYALTY,
    );
  let assigned = 0;
  for (const a of send) {
    if (!walkers.length) break;
    a.walker = walkers[0];
    assigned += power(a);
    if (assigned >= walkers[0].counters.LOYALTY) {
      walkers.shift();
      assigned = 0;
    }
  }
}
// AiBlockController.wouldLikeToRandomlyTrade (1275–1361). Default.ai
// enables trades on defense, with Java integer division for the chance step.
function offerTrade(g: Game, a: Card, b: Card, counts: Map<Seat, number>) {
  if (
    b.power > a.power ||
    podValue(b) - 5 * b.def.mv > podValue(a) - 5 * a.def.mv + 1
  )
    return false;
  const useful = (p: Seat) => {
    if (!counts.has(p))
      counts.set(
        p,
        g.field.filter(
          (c) =>
            c.ctrl === p &&
            c.creature &&
            !(c.tapped && c.skipUntap) &&
            !(c.cantBlock && c.cantAttack),
        ).length,
      );
    return counts.get(p)!;
  };
  const deficit = useful(a.ctrl) - useful(b.ctrl);
  if (deficit > 1 || (deficit === 1 && !b.ctrl.Hand.some((c) => c.creature)))
    return false;
  const step = Math.trunc((70 - 30) / ((b.ctrl.deck.commander ? 40 : 20) - 5));
  const chance = Math.max(30, 70 - Math.max(5, b.ctrl.life - 5) * step);
  return g.random(100) < chance || (!!a.walker && g.random(100) < 70);
}
export function block(g: Game, defender: Seat) {
  const attackers = g.field
    .filter((c) => c.attacking === defender)
    .sort(
      (a, b) => Number(!!a.walker) - Number(!!b.walker) || power(b) - power(a),
    );
  if (!attackers.length) return new Set<Card>();
  const available = g.field
    .filter((c) => c.ctrl === defender && c.creature && !c.tapped)
    .sort((a, b) => value(a) - value(b));
  let incoming = attackers.reduce((s, c) => s + (c.walker ? 0 : power(c)), 0);
  const blocked = new Set<Card>();
  const counts = new Map<Seat, number>();
  for (const a of attackers) {
    const candidates = available.filter((b) => canBlock(b, a, g.field));
    if (candidates.length < (a.has("Menace") ? 2 : 1)) continue;
    const safe =
      candidates.find((b) => !kills(a, b) && kills(b, a)) ??
      candidates.find((b) => !kills(a, b));
    const margin = 2 * defender.life - 5;
    const threat =
      combatValue(a) +
      (a.rules.some(
        (r) =>
          r.op === "DamageDone" &&
          r.args.CombatDamage !== "False" &&
          matches(a, r.filters.ValidSource, { me: a.ctrl, host: a }) &&
          matches(defender, r.filters.ValidTarget, { me: a.ctrl, host: a }),
      )
        ? 50
        : 0);
    const trade = candidates.find(
      (b) => kills(b, a) && combatValue(b) + margin < threat,
    );
    const danger =
      (a.walker
        ? power(a) >= a.walker.counters.LOYALTY
        : dangerLife(defender, incoming)) ||
      (!a.walker &&
        a.commander &&
        (defender.damage.get(a.physical) ?? 0) + power(a) >= 21);
    // Consider a gang block when no individual blocker can kill the attacker.
    if (
      !trade &&
      (!safe || !kills(safe, a)) &&
      !first(a) &&
      !a.has("Indestructible") &&
      candidates.length > 1
    ) {
      const gang = candidates
        .filter(
          (b) =>
            b.strength > 0 &&
            (danger || !kills(a, b) || combatValue(b) + margin < threat),
        )
        .sort((x, y) => y.strength - x.strength);
      // Forge considers double and triple blocks, charging only for
      // blockers the attacker can actually kill with its remaining damage.
      const group: Card[] = [];
      let dealt = 0,
        left = power(a),
        loss = 0;
      for (const b of gang.slice(0, 3)) {
        group.push(b);
        if (!a.protectsFrom(b))
          dealt += b.has("Deathtouch") ? a.toughness : power(b);
        const n = lethal(a, b);
        if (left >= n && !b.has("Indestructible") && !b.protectsFrom(a))
          loss += value(b);
        left = Math.max(0, left - n);
        if (group.length >= 2 && dealt >= a.toughness - a.damage) {
          if (danger || loss <= value(a)) {
            for (const x of group) x.blocking = a;
            blocked.add(a);
            if (!a.walker) incoming -= power(a) - (a.has("Trample") ? left : 0);
          }
          break;
        }
      }
      if (blocked.has(a)) continue;
    }
    let best = safe ?? trade;
    if (!best && g.players.length > 2 && !a.has("Menace")) {
      const killer = candidates
        .filter((c) => kills(c, a))
        .sort((x, y) => podValue(x) - podValue(y))[0];
      if (killer && (danger || offerTrade(g, a, killer, counts))) best = killer;
    }
    best ??= danger ? candidates[0] : undefined;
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
    if (!a.walker)
      incoming -= a.has("Trample")
        ? Math.min(
            power(a),
            lethal(a, best) + (second?.blocking === a ? lethal(a, second) : 0),
          )
        : power(a);
  }
  return blocked;
}
export function tricks(g: Game, p: Seat) {
  for (const c of g.field.slice()) {
    if (c.ctrl !== p || !allowed(g, c)) continue;
    for (const r of c.rules)
      if (
        r.args.AB &&
        r.op === "SetState" &&
        !r.blocked &&
        !c.used.has(r) &&
        g.play(c, r)
      )
        g.priority();
  }
  for (const c of g.field.slice()) {
    if (!allowed(g, c) || c.ctrl !== p || (!c.attacking && !c.blocking))
      continue;
    const foe = c.blocking ?? g.field.find((b) => b.blocking === c);
    if (!foe || !kills(foe, c)) continue;
    for (const r of c.rules) {
      if (
        !r.args.AB ||
        r.blocked ||
        c.used.has(r) ||
        r.args.SorcerySpeed ||
        !["Regenerate", "Pump", "PreventDamage", "SetState"].includes(r.op)
      )
        continue;
      if (g.play(c, r)) {
        g.priority();
        break;
      }
    }
  }
  for (const c of p.Hand.slice()) {
    if (!allowed(g, c)) continue;
    const r = spell(c);
    if (!c.is("Instant") || !r || r.blocked) continue;
    if (r.op === "PreventDamage") {
      if (
        !g.field.some((c) => c.attacking === p || (c.ctrl === p && c.blocking))
      )
        continue;
    } else if (r.op === "Pump" || r.op === "PumpAll") {
      if (!g.field.some((x) => x.ctrl === p && (x.attacking || x.blocking)))
        continue;
      if (!(
        r.nums.NumAtt ||
        r.nums.NumDef ||
        r.lists.KW?.includes("Double Strike") ||
        (r.lists.KW?.includes("Indestructible") &&
          g.field.some(
            (x) =>
              x.ctrl === p &&
              g.field.some(
                (y) => (y.blocking === x || x.blocking === y) && kills(y, x),
              ),
          ))
      ))
        continue;
    } else if (p === g.active || !removal(r)) continue;
    if (g.play(c)) g.priority();
  }
}
export function afterAttack(g: Game, p: Seat) {
  for (const c of p.Hand.slice()) {
    if (!allowed(g, c)) continue;
    const r = spell(c);
    if ((r?.op === "AddPhase" || r?.next?.op === "AddPhase") && g.play(c))
      g.priority();
  }
}
