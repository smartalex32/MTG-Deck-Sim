// A small deterministic policy after Forge 2.0.14 ComputerUtil.scoreHand,
// PlayerControllerAi, AiController, AiAttackController and AiBlockController.
// Card-Forge contributors, GPL-3.0. No opponent hand or library inspection.
import {
  Card,
  Seat,
  amount,
  compare,
  condition,
  matches,
  type Context,
} from "./model.ts";
import { canAttack, canBlock, first, lethal } from "./combat.ts";
import { manaCapacity } from "../game/mana.ts";
import { colors, preferredSacrifices, quote, sources } from "./mana.ts";
import type { Deck } from "./deck.ts";
import type { Game, Item } from "./game.ts";
import type { Price, Rule } from "./compile.ts";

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
      // Default.ai sets the scoreHand cutoff to four. A London redraw
      // still evaluates all seven cards before returning the excess.
      hand.length - bottom < (g.players.length > 2 ? 4 : 5) ||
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
      for (const c of p.Hand.slice())
        if (c.def.openingHand && p.Hand.includes(c))
          g.effect({ host: c, me: p }, c.def.openingHand);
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
    "DestroyAll",
    "Fight",
    "GainControl",
    "DealDamage",
    "DamageAll",
    "Tap",
    "LoseLife",
    "Discard",
    "Mill",
    "Radiation",
    "Counter",
    "Sacrifice",
    "SacrificeAll",
  ].includes(r.op) ||
  (r.op === "ChangeZone" && r.args.Origin === "Battlefield") ||
  (r.op === "Pump" && Number(r.nums.NumDef) < 0) ||
  ((r.op === "Animate" || r.op === "AnimateAll") &&
    r.args.RemoveAllAbilities === "True") ||
  (r.op === "AnimateAll" &&
    r.args.Power !== undefined &&
    Number(r.nums.Power) <= 1);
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
  const markHarmful =
    r.op === "Pump" &&
    !r.args.NumAtt &&
    !r.args.NumDef &&
    !r.args.KW &&
    (() => {
      for (let sub = r.next; sub; sub = sub.next)
        if (
          (sub.args.Defined === "Targeted" ||
            sub.args.Defined === "ParentTarget") &&
          (removal(sub) ||
            (sub.op === "ChangeZone" &&
              (sub.args.Destination === "Exile" ||
                sub.args.Destination === "Graveyard")))
        )
          return true;
      return false;
    })();
  const pod = g.players.length > 2;
  const bad =
    removal(r) ||
    markHarmful ||
    (pod &&
      (r.op === "Goad" || r.op === "DestroyAll" || r.op === "DamageAll")) ||
    r.op === "Reveal" ||
    (r.op === "Dig" && r.args.ValidTgts === "Opponent") ||
    (r.op === "Attach" &&
      (!!ctx.host.def.curseAura || r.args.ValidTgts === "Opponent")) ||
    r.args.IsCurse === "True" ||
    (r.op === "Pump" && amount(g, ctx, r.nums.NumDef) < 0);
  if (
    r.args.Defined === "TargetedAndYou" &&
    !bad &&
    options.every((t) => t instanceof Seat && t !== ctx.me)
  )
    return pod
      ? options
          .filter((t): t is Seat => t instanceof Seat)
          .sort((a, b) => board(g, a) - board(g, b))[0]
      : options[0];
  if (
    (r.op === "Attach" && r.args.TgtZone === "Graveyard") ||
    (r.op === "ChangeZone" &&
      r.args.Destination === "Battlefield" &&
      r.args.GainControl === "True") ||
    (r.op === "ChangeZone" &&
      r.args.Origin === "Graveyard" &&
      r.args.Destination === "Exile" &&
      r.next?.op === "CopyPermanent")
  )
    return options
      .filter((x): x is Card => x instanceof Card)
      .sort((a, b) => value(b) - value(a))[0];
  if (r.op === "Counter")
    return options.find((t) => {
      if (!(t instanceof Card) || t.ctrl === ctx.me) return false;
      const entry = g.stackTargets(r).find((i) => i.host === t);
      return !entry || !g.cantBeCountered(entry, ctx.host);
    });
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
      if (r.op === "Attach") return bad ? 1000 - t.life : t === ctx.me ? 100 : 1;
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
    if (
      r.op === "CopyPermanent" &&
      !r.args.NonLegendary &&
      !r.args.NewName &&
      t.is("Legendary") &&
      t.ctrl === ctx.me
    )
      return 0;
    if (r.price.sac && !bad && t === ctx.host) return -1;
    if (
      r.op === "PutCounter" &&
      !bad &&
      r.args.CounterType &&
      t.has(r.args.CounterType)
    )
      return 0;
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
        ? combatValue(t)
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
    r.op === "ChangeZone" &&
    !r.filters.ValidTgts &&
    r.args.Origin === "Battlefield" &&
    (!r.args.Defined || r.args.Defined === "Self")
  )
    return 0;
  if (
    r.op === "Draw" ||
    r.op === "Token" ||
    r.op === "ChangeZone" ||
    r.op === "CopyPermanent" ||
    r.op === "CopySpellAbility" ||
    (r.op === "DealDamage" && r.args.Defined === "Opponent") ||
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
    if (g.players.length > 2 && declineDraw(g, { me: p, host: c }, c.def.cycle))
      continue;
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
// AiController.chooseBestLandToPlay and GameStateEvaluator.evaluateLand.
// Count literal pips, including the colors in Combo ColorIdentity. "Any"
// gets flexibility credit but is not five separate printed mana symbols.
const landColors = [1, 2, 4, 8, 16, 32];
function landPips(c: Card, p: Seat) {
  const pips = landColors.map((bit) => Number(!!(c.def.basicMana & bit)));
  for (const r of c.rules) {
    if (r.op !== "Mana" || !r.args.AB || r.args.Produced === "Any") continue;
    for (const m of r.produce) {
      const mask = m === 64 ? p.deck.identity : m;
      for (let i = 0; i < pips.length; i++) if (mask & landColors[i]) pips[i]++;
    }
  }
  return pips;
}
function podLand(g: Game, p: Seat, owned: Card[], choices: Card[]) {
  if (choices.length < 2) return choices[0];
  const direct = choices.filter(
    (c) => !c.rules.some((r) => r.op === "ManaReflected"),
  );
  if (direct.length) choices = direct;
  const spells = p.Hand.filter((c) => !c.is("Land"));
  const options = choices.map((c) => {
    const ctx = { host: c, me: p };
    let output = Number(!!c.def.basicMana);
    let net = output;
    let utility = 0;
    let slow = false;
    let any = false;
    for (const r of c.rules) {
      if (
        r.kind === "replace" &&
        r.run?.op === "Tap" &&
        condition(g, ctx, r) &&
        condition(g, ctx, r.run)
      )
        slow = true;
      if (r.kind === "static") utility += 6;
      if (!r.args.AB) continue;
      if (r.op === "Mana" || r.op === "ManaReflected") {
        const n =
          amount(g, ctx, r.nums.Amount, 1) * Math.max(1, r.produce.length);
        output = Math.max(output, n);
        net = Math.max(
          net,
          n - r.price.mana.generic - r.price.mana.pips.length,
        );
        any ||= r.args.Produced === "Any";
      } else
        utility += !r.price.tap
          ? 25
          : r.price.sac || r.price.sacrifice
            ? 10
            : 50;
    }
    const pips = landPips(c, p);
    const variety = Math.max(any ? 5 : 0, pips.filter(Boolean).length);
    return {
      c,
      pips,
      output,
      slow,
      score: 3 + 100 * net + 3 * variety + utility,
    };
  });
  let pool = options;
  if (spells.length && options.some((x) => x.slow)) {
    const untapped = options.filter((x) => !x.slow);
    if (untapped.length) {
      const mana = manaCapacity(p.pool, sources(g, p));
      const gain = Math.max(...untapped.map((x) => x.output));
      if (
        mana > 6 ||
        (gain &&
          spells.some(
            ({ def }) =>
              (def.mv > mana && def.mv <= mana + gain) ||
              (def.cost.x && def.mv >= mana),
          ))
      )
        pool = untapped;
    }
  }
  if (pool.length === 1) return pool[0].c;
  if (!owned.some((c) => c.is("Land"))) {
    for (const bit of [1, 2, 4, 8, 16]) {
      if (!spells.some((c) => c.def.mv === 1 && c.def.colors & bit)) continue;
      const match = pool.find(({ c }) => colors(c.def, p) & bit);
      if (match) return match.c;
    }
  }
  const counts = landColors.map(() => 0);
  let basics = 0;
  for (const c of owned) {
    basics |= c.def.basicMana;
    if (c.def.basicMana || c.def.hasMana || c.rules !== c.def.rules)
      landPips(c, p).forEach((n, i) => (counts[i] += n));
  }
  for (const option of pool) {
    for (let i = 0; i < counts.length; i++) {
      if (option.c.def.basicMana & ~basics & landColors[i]) option.score += 25;
      option.score += Math.floor((option.pips[i] * 50) / (counts[i] + 1));
    }
  }
  return pool.reduce((best, x) => (x.score > best.score ? x : best)).c;
}
export function land(g: Game, p: Seat) {
  const owned = g.field.filter((c) => c.ctrl === p);
  const available = g.available(p);
  const lands = owned.filter((c) => c.is("Land")).length;
  let choices = available.filter(
    (c) =>
      ((c.is("Land") && (!c.def.needsLand || lands)) || c.def.landFace) &&
      !g.cantPlayLand(p, c),
  );
  if (!choices.length) return;
  if (g.players.length > 2) {
    // AiController.filterLandsToPlay checks the hand (not the command
    // zone) for the highest mana value and potential discard fodder.
    const enough = Math.max(6, ...p.Hand.map((c) => c.def.mv));
    const held = p.Hand.filter((c) => c.is("Land")).length;
    if (
      choices.length === 1 &&
      p.Hand.length - held < 3 &&
      lands >= enough &&
      [...owned, ...p.Graveyard, ...p.Command].some(
        (c) =>
          c.def.cycle ||
          c.rules.some(
            (r) =>
              r.args.AB &&
              (r.price.discard || r.price.discardHand || r.price.discardSelf),
          ),
      )
    )
      return;
    // Save cycling lands and the spell side of a modal card once the
    // available lands already cover the most expensive card in hand.
    if (lands + held >= enough)
      choices = choices.filter((c) => c.is("Land") && !c.has("Cycling"));
    const ordinary = choices.filter((c) => c.is("Land"));
    return (
      podLand(g, p, owned, ordinary) ?? choices.find((c) => c.def.landFace)
    );
  }
  const have = owned.reduce((m, c) => m | colors(c.def, p), 0);
  const spells = [...available, ...p.Command].filter((c) => !c.is("Land"));
  const need = spells.reduce((m, c) => m | c.def.colors, 0) & ~have;
  const score = (c: Card) => {
    const mask = colors(c.def, p);
    const slow = c.rules.some(
      (r) => r.kind === "replace" && r.run?.op === "Tap",
    );
    const onCurve = spells.some(
      (s) =>
        s.def.mv === lands + 1 &&
        !(s.def.colors & ~(have | mask)),
    );
    return (
      (mask & need ? 6 : 0) +
      (slow ? (onCurve ? -5 : 2) : 0) +
      (mask & ~have ? 2 : 0) +
      (mask ? 1 : 0)
    );
  };
  const ordinary = choices
    .filter((c) => c.is("Land"))
    .sort((a, b) => score(b) - score(a))[0];
  return ordinary ?? choices.find((c) => c.def.landFace);
}
// ComputerUtil.castPermanentInMain1 and hasACardGivingHaste. A permanent
// already in play can make this spell useful before declaring attackers.
function helpsCombat(g: Game, p: Seat, spell: Card) {
  const canUseHaste = spell.creature && !spell.has("Defender");
  for (const host of g.field) {
    if (host.ctrl !== p) continue;
    if (
      host.def.buffedBy &&
      matches(spell, host.def.buffedBy, { host, me: p }, g)
    )
      return true;
    if (
      spell.creature &&
      host.has("Evolve") &&
      (host.power < spell.power || host.toughness < spell.toughness)
    )
      return true;
    if (!canUseHaste) continue;
    for (const r of host.rules) {
      if (r.blocked || r.level > host.level) continue;
      if (
        r.op === "Continuous" &&
        r.lists.AddKeyword?.includes("Haste") &&
        ((host.is("Equipment") && !host.attached) ||
          (r.args.Affected?.startsWith("Creature") &&
            (r.args.Affected.includes("YouCtrl") ||
              r.args.Affected === "Creature")))
      )
        return true;
    }
  }
  return false;
}
// DrawAi, DigAi and PermanentCreatureAi wait until the last end step
// before untapping. Keep spell-specific timing and enter triggers separate.
function endStepSpell(c: Card, r: Rule | undefined) {
  if (c.zone !== "Hand" || c.commander) return false;
  if (c.is("Instant"))
    return (
      (r?.op === "Draw" || r?.op === "Dig") &&
      !r.args.PlayerTurn &&
      !r.args.ActivationPhases &&
      !r.args.AILogic
    );
  return (
    c.creature &&
    c.has("Flash") &&
    !c.has("Haste") &&
    !c.def.main1 &&
    !c.rules.some(
      (t) => t.op === "ChangesZone" && t.args.Destination === "Battlefield",
    )
  );
}
export function castBeforeUntap(g: Game) {
  const next = g.order().find((p) => p !== g.active);
  if (!next) return;
  for (const c of next.Hand.slice()) {
    if (next.lost || !g.opponents(next).length) return;
    const r = spell(c);
    if (endStepSpell(c, r) && worth(g, next, c, r, false) && g.play(c))
      g.priority();
  }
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
  // ComputerUtilCard.checkNeedsToPlayReqs gates spells with NeedsToPlayVar.
  if (g.cardUse === "forge" && c.def.needsToPlayVar) {
    const { left, op, right } = c.def.needsToPlayVar;
    const reqCtx = { host: c, me: p };
    if (
      !compare(amount(g, reqCtx, left), [op, amount(g, reqCtx, right)])
    )
      return false;
  }
  if (
    g.players.length > 2 &&
    g.cardUse === "forge" &&
    !willSacrifice(g, p, c, r, r?.args.Cost ? r.price : c.def.cost)
  )
    return false;
  // AiController.checkETBEffectsPreparedCard walks ETB replacement abilities
  // and their subabilities via SpellAbilityAi.chkDrawbackWithSubs; ChooseCardAi
  // evaluates AILogic against the current game state before casting.
  if (g.cardUse === "forge") {
    const reqCtx = { host: c, me: p };
    for (const enter of c.rules) {
      if (enter.kind !== "enter") continue;
      for (let step: Rule | undefined = enter; step; step = step.next) {
        if (step.op !== "ChooseCard" || !step.args.AILogic) continue;
        const logic = step.args.AILogic;
        if (logic === "Never") return false;
        if (
          logic !== "Clone" &&
          logic !== "AtLeast1" &&
          logic !== "OppPreferred" &&
          logic !== "AtLeast2" &&
          logic !== "BestBlocker"
        )
          continue;
        const zones = (step.args.ChoiceZone ?? "Battlefield")
          .split(",")
          .map((z) => z.trim());
        const pool: Card[] = [];
        for (const z of zones) {
          if (z === "Battlefield") pool.push(...g.field);
          else if (z === "Graveyard")
            for (const pl of g.players) pool.push(...pl.Graveyard);
          else if (z === "Exile")
            for (const pl of g.players) pool.push(...pl.Exile);
          else if (z === "Hand")
            for (const pl of g.players) pool.push(...pl.Hand);
        }
        const choices = pool.filter(
          (x) =>
            (!step.filters.Choices ||
              matches(x, step.filters.Choices, reqCtx, g)) &&
            (logic !== "Clone" ||
              (!x.is("Instant") &&
                !x.is("Sorcery") &&
                (x.ctrl !== p || !x.is("Legendary")))),
        );
        const need = logic === "AtLeast2" || logic === "BestBlocker" ? 2 : 1;
        if (choices.length < need) return false;
      }
    }
  }
  // AiController.checkETBEffectsPreparedCard asks ChangeZoneAi to
  // evaluate mandatory entry triggers as optional. Its exile search
  // keeps opponents' cards only, even for "up to one". With minimum
  // zero the emergency exception for insufficient targets cannot apply.
  if (
    g.players.length > 2 &&
    g.cardUse === "forge" &&
    c.rules.some((trigger) => {
      const effect = trigger.run;
      return (
        trigger.op === "ChangesZone" &&
        trigger.args.Destination === "Battlefield" &&
        trigger.args.ValidCard === "Card.Self" &&
        !trigger.args.OptionalDecider &&
        !trigger.hasCondition &&
        effect?.op === "ChangeZone" &&
        effect.args.Origin === "Graveyard" &&
        effect.args.Destination === "Exile" &&
        !effect.args.AITgtOwnCards &&
        effect.nums.TargetMin === 0 &&
        effect.filters.ValidTgts &&
        !g
          .legal({ host: c, me: p }, effect)
          .some((option) => option instanceof Card && option.ctrl !== p)
      );
    })
  )
    return false;
  // PermanentAi declines a zero-cost permanent without a paid multikicker.
  if (
    g.players.length > 2 &&
    !c.def.mv &&
    c.def.kicker &&
    c.has("Multikicker") &&
    !quote(g, p, c, undefined, c.def.kicker)
  )
    return false;
  if (
    r?.op === "Counter" ||
    r?.op === "ChangeTargets" ||
    r?.op === "Regenerate" ||
    r?.op === "PreventDamage" ||
    r?.op === "CopySpellAbility"
  )
    return false;
  if (
    g.players.length > 2 &&
    g.active === p &&
    (c.creature ? p.Hand.length <= 7 : p.Hand.length > 1) &&
    endStepSpell(c, r)
  )
    return false;
  if (g.players.length > 2 && r && declineDraw(g, { me: p, host: c }, r))
    return false;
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
    return attackPlan(g, p, opponent, true).some(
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
  if (
    g.players.length > 2 &&
    !c.is("Instant") &&
    !c.is("Sorcery") &&
    helpsCombat(g, p, c)
  )
    return true;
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
    const extras: Card[] = [];
    for (const zone of [p.Hand, p.Graveyard, p.Command, p.Exile])
      for (const c of zone)
        if (
          (c.def.hasOffZoneAB || c.rules !== c.def.rules) &&
          c.rules.some((r) => r.args.AB && r.args.ActivationZone === c.zone)
        )
          extras.push(c);
    for (const c of [...g.field, ...extras]) {
      if (
        c.ctrl !== p ||
        !allowed(g, c) ||
        (c.zone === "Battlefield" &&
          !c.def.hasActiveAbility &&
          c.rules === c.def.rules &&
          !c.front?.morph &&
          !c.manifested)
      )
        continue;
      if ((c.front?.morph || c.manifested) && g.turnUp(c)) {
        used = true;
        break;
      }
      const loyalty = c.is("Planeswalker");
      const abilities = loyalty
        ? c.rules.slice().sort((a, b) => {
            // ComputerUtilAbility.getSpellAbilityPriority adds loyalty
            // spent, subtracts loyalty gained and adds nine for ultimates.
            const rank = (r: Rule) =>
              g.players.length > 2
                ? (r.args.Ultimate ? 9 : 0) - r.price.loyalty
                : r.args.Ultimate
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
        const repeatTap = Boolean(
          r.price.tapOthers &&
            !r.price.tap &&
            !r.price.isLoyalty &&
            !r.price.crew &&
            !r.args.ActivationLimit &&
            !r.args.Exhaust &&
            r.op !== "Mana" &&
            r.op !== "ManaReflected" &&
            r.op !== "Untap" &&
            r.op !== "UntapAll" &&
            r.op !== "TapOrUntap",
        );
        const uses = g.activated.get(r)?.get(c.physical) ?? 0;
        const repeatMana = Boolean(
          g.players.length > 2 &&
            (r.price.mana.generic || r.price.mana.pips.length) &&
            !r.price.isLoyalty &&
            !r.args.ActivationLimit &&
            r.args.Exhaust !== "True" &&
            r.op !== "Animate" &&
            r.op !== "Attach" &&
            r.op !== "SetState" &&
            r.op !== "Level",
        );
        if (
          !r.args.AB ||
          r.blocked ||
          (repeatTap
            ? uses >= 20
            : repeatMana
              ? uses >= 10
              : (c.zone === "Battlefield" && c.used.has(r)) || uses > 0) ||
          (r.op === "Mana" &&
            !r.price.isLoyalty &&
            !(
              r.manualMana &&
              // ManaAi.checkApiLogic refuses mana-costed AB$ Mana without an AILogic.
              !(
                g.cardUse === "forge" &&
                (r.price.mana.generic > 0 ||
                  r.price.mana.pips.length > 0 ||
                  r.price.x) &&
                !r.args.AILogic
              ) &&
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
        const loyaltyPump =
          g.players.length > 2 &&
          loyalty &&
          r.price.isLoyalty &&
          r.op === "Pump";
        if (
          (r.op === "Attach" && c.attached) ||
          (r.args.Monstrosity && c.monstrous) ||
          r.op === "Regenerate" ||
          r.op === "PreventDamage" ||
          r.op === "CopySpellAbility" ||
          (r.price.crew &&
            (g.players.length > 2 || !before || c.creature || c.sick)) ||
          (r.op === "Animate" &&
            (g.players.length > 2
              ? (!before &&
                  !loyalty &&
                  r.args.Duration !== "Permanent" &&
                  r.args.Duration !== "UntilYourNextTurn") ||
                (before &&
                  !isSorcerySpeed(r) &&
                  !r.lists.ActivationPhases &&
                  r.args.Duration !== "Permanent") ||
                !canAnimate(g, p, c, r, chooseDefender(g, p, true))
              : !before && !loyalty)) ||
          // CopyPermanentAi only activates AtEOT copy abilities (e.g. Encore) in Main1.
          (r.op === "CopyPermanent" && !!r.args.AtEOT && !before) ||
          // CountersPutAi allows +1/+1 counters before combat. Spend
          // loyalty on a useful attack before considering main-two plays.
          (before &&
            loyalty &&
            !removal(r) &&
            r.op !== "Mana" &&
            !(
              g.players.length > 2 &&
              ((r.op === "PutCounter" && r.args.CounterType === "P1P1") ||
                // ComputerUtilCard.shouldPumpCard only gives an automatic
                // precombat yes to a power increase on a likely attacker.
                // Leave keyword-only buffs for the second main priority.
                (loyaltyPump &&
                  amount(g, { host: c, me: p }, r.nums.NumAtt) > 0)) &&
              r.filters.ValidTgts &&
              g.field.some(
                (x) =>
                  x.ctrl === p &&
                  canAttack(x) &&
                  matches(x, r.filters.ValidTgts, { host: c, me: p }, g),
              )
            )) ||
          // PumpAi permits a lasting pump after combat too. A zero-target
          // plus ability can still build loyalty (ComputerUtil.activateForCost).
          (r.op === "Pump" &&
            (!loyaltyPump ||
              (!before && r.args.Duration !== "UntilYourNextTurn")) &&
            !(g.players.length > 2 && r.args.IsCurse === "True")) ||
          r.op === "PumpAll"
        )
          continue;
        if (g.players.length > 2 && !loyalty && !podAbilityCheck(g, p, c, r))
          continue;
        // UntapAi requires a useful tapped permanent before spending
        // loyalty, even when the printed minimum target count is zero.
        if (
          g.players.length > 2 &&
          loyalty &&
          r.op === "Untap" &&
          r.price.loyalty < 0 &&
          r.filters.ValidTgts &&
          !g
            .legal({ host: c, me: p }, r)
            .some(
              (t) =>
                t instanceof Card &&
                t.ctrl === p &&
                t.tapped &&
                (t.creature || t.is("Land") || t.is("Artifact")),
            )
        )
          continue;
        if (
          before &&
          !loyalty &&
          r.op !== "Animate" &&
          r.op !== "Attach" &&
          r.op !== "Level" &&
          r.op !== "ChangeZone" &&
          !(r.op === "CopyPermanent" && r.args.AtEOT)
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
        if (g.players.length > 2 && declineDraw(g, { me: p, host: c }, r))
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
    counters ??= g.field.filter((c) =>
      c.rules.some((r) => r.op === "Counter" && r.args.AB),
    );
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
      if (!g.hasFlash(p, c)) continue;
      const r = spell(c);
      if (!r || r.blocked) continue;
      if (r.op === "Counter" && g.stackTargets(r).includes(item) && g.play(c))
        return true;
      if (
        r.op === "ChangeTargets" &&
        item.rule &&
        removal(item.rule) &&
        ((item.target instanceof Card && item.target.ctrl === p) ||
          item.target === p) &&
        g.stackTargets(r).includes(item) &&
        g.play(c)
      )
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
function projected(
  g: Game,
  attackers: Card[],
  defenders: Card[],
  guarding?: Seat,
) {
  // Simulate the best obvious blocks before declaring an all-out attack.
  // Attackers tied up by a blocker do not count toward a lethal race.
  const remaining = defenders.slice();
  // predictNextCombatsRemainingLife asks AiBlockController to assign
  // guards. Away from danger it declines chumps and unfavorable trades.
  const safe =
    guarding && !dangerLife(guarding, attackers.reduce((n, a) => n + power(a), 0));
  let face = 0;
  for (const a of attackers.slice().sort((a, b) => power(b) - power(a))) {
    const options = remaining
      .filter(
        (b) =>
          canBlock(b, a, g.field) &&
          (!safe ||
            !kills(a, b) ||
            (kills(b, a) &&
              combatValue(b) + 2 * guarding.life - 5 < blockThreat(a, guarding))),
      )
      .sort((x, y) => y.toughness - x.toughness);
    const n = a.has("Menace") ? 2 : 1;
    if (options.length < n) {
      face += power(a);
      continue;
    }
    const assigned = options.slice(0, n);
    if (a.has("Trample"))
      face += Math.max(
        0,
        power(a) - assigned.reduce((sum, b) => sum + lethal(a, b), 0),
      );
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
    g.field.filter((c) => c.ctrl === o && futureAttacker(c)),
    g.field.filter((c) => c.ctrl === p && c.creature && !c.tapped),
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
      if (c.creature) rating += Math.trunc(combatValue(c) / 2);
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
// ComputerUtilCombat.predictPowerBonusOfAttacker and its toughness
// counterpart. Consider automatic bonuses when judging a possible block.
// This is a read-only view. Real triggers still resolve after declaration.
function attackBonuses(g: Game, o: Seat) {
  const bonuses: { host: Card; r: Rule }[] = [];
  for (const host of g.field)
    for (const r of host.rules) {
      if (r.blocked || r.level > host.level) continue;
      if (
        (r.op === "Continuous" &&
          r.args.Affected?.includes("attacking") &&
          (r.args.AddPower || r.args.AddToughness)) ||
        (r.op === "Attacks" &&
          !r.args.Alone &&
          !r.args.AttackDifferentPlayers &&
          r.run &&
          !r.run.blocked &&
          !r.run.filters.ValidTgts &&
          !r.run.args.Cost &&
          (r.run.op === "Pump" || r.run.op === "PumpAll"))
      )
        bonuses.push({ host, r });
    }
  if (!bonuses.length) return;
  return (attacker: Card) => {
    // Share a prototype across forecasts. Using each attacker as a prototype
    // creates a different object shape for every combat in a long batch.
    const view: Card = Object.assign(Object.create(Card.prototype), attacker, {
      attacking: o,
    });
    for (const { host, r } of bonuses) {
      const ctx = {
        host: host === attacker ? view : host,
        me: host.ctrl,
        event: {
          card: view,
          player: attacker.ctrl,
          defendingPlayer: o,
          defenders: [o],
          victim: o,
        },
        affected: view,
      };
      if (!condition(g, ctx, r)) continue;
      if (r.op === "Continuous") {
        if (!matches(view, r.filters.Affected, ctx, g)) continue;
        view.power += amount(g, ctx, r.nums.AddPower);
        view.toughness += amount(g, ctx, r.nums.AddToughness);
        continue;
      }
      const pump = r.run!;
      if (
        !matches(view, r.filters.ValidCard, ctx, g) ||
        !matches(o, r.filters.Attacked, ctx, g) ||
        (r.args.FirstAttack && attacker.attacks > 0) ||
        !condition(g, ctx, pump)
      )
        continue;
      const filter =
        pump.filters.ValidCards ?? pump.filters.Valid ?? pump.filters.Defined;
      if (
        filter
          ? !matches(view, filter, ctx, g)
          : !(
              pump.args.Defined?.startsWith("TriggeredAttacker") ||
              (pump.args.Defined === "Self" && host === attacker)
            )
      )
        continue;
      view.power +=
        pump.args.NumAtt === "Double"
          ? attacker.power
          : amount(g, ctx, pump.nums.NumAtt);
      view.toughness += amount(g, ctx, pump.nums.NumDef);
    }
    return view;
  };
}
export function attack(g: Game, p: Seat, o: Seat) {
  return attackPlan(g, p, o, false);
}
// PlayerControllerAi.setupAutoProfile uses Deck.getAverageCMC, which
// counts distinct nonland entries and divides integers before rounding.
function defensiveProfile(deck: Deck) {
  if (deck.name.includes("Control")) return true;
  let sum = 0;
  let count = 0;
  for (const d of new Set([...deck.main, ...deck.commanders])) {
    if (
      d.types.includes("Land") ||
      !d.types.some((t) =>
        [
          "Artifact",
          "Creature",
          "Enchantment",
          "Planeswalker",
          "Instant",
          "Sorcery",
        ].includes(t),
      )
    )
      continue;
    sum += d.mv;
    count++;
  }
  return count > 0 && Math.floor(sum / count) > 3;
}
// AiAttackController.notNeededAsBlockers releases the strongest guards
// first. A defensive deck compares each incremental loss against the
// worst single counterattack, using the last accepted defense as baseline.
function retainGuards(
  g: Game,
  p: Seat,
  guards: Card[],
  reserved: Set<string>,
  allOut: boolean,
) {
  const waves = g
    .opponents(p)
    .map((o) => g.field.filter((c) => c.ctrl === o && futureAttacker(c)));
  const worst = (home: Card[]) =>
    Math.max(0, ...waves.map((wave) => projected(g, wave, home, p)));
  const allowance = 3 - Math.min(p.Library.length, 3) + Number(allOut);
  let home = guards.filter(
    (c) =>
      !c.goadedBy &&
      !c.goadSource &&
      !c.mustAttack &&
      !c.def.forceAttack,
  );
  let risk = worst(home);
  for (const c of home.slice().sort((a, b) => power(b) - power(a))) {
    if (!canAttack(c) || c.has("Vigilance") || reserved.has(c.id)) continue;
    const remaining = home.filter((x) => x !== c);
    const exposed = worst(remaining);
    if (exposed - risk > power(c) + allowance) reserved.add(c.id);
    else {
      home = remaining;
      risk = exposed;
    }
  }
}
const PHASE_RANK: Record<string, number> = {
  Untap: 0,
  Upkeep: 1,
  Draw: 2,
  Main1: 3,
  BeginCombat: 4,
  "Declare Attackers": 5,
  "Declare Blockers": 6,
  "Combat Damage": 7,
  EndCombat: 8,
  Main2: 9,
  "End of Turn": 10,
};
const phaseBefore = (cur: string, target: string) =>
  (PHASE_RANK[cur] ?? 9) < (PHASE_RANK[target] ?? 9);
const phaseAfter = (cur: string, target: string) =>
  (PHASE_RANK[cur] ?? 9) > (PHASE_RANK[target] ?? 9);
const isNextTurn = (g: Game, p: Seat) =>
  g.order().find((x) => x !== g.active) === p;
// ComputerUtil.waitForBlocking: creatures with tap costs wait before Declare Blockers.
function waitForBlocking(g: Game, p: Seat, c: Card, r: Rule) {
  return Boolean(
    c.creature &&
      r.price.tap &&
      phaseBefore(g.phase, "Declare Blockers") &&
      !isNextTurn(g, p) &&
      !r.lists.ActivationPhases,
  );
}
// ComputerUtil.castSpellInMain1 (PlayMain1$ ALWAYS or battlefield BuffedBy).
function castAbilityEarly(g: Game, p: Seat, c: Card) {
  if (c.def.main1 === "ALWAYS") return true;
  for (const h of g.field)
    if (
      h.ctrl === p &&
      h.def.buffedBy &&
      matches(c, h.def.buffedBy, { host: h, me: p }, g)
    )
      return true;
  return false;
}
// CountersProliferateAi.checkApiLogic requires at least one useful counter.
function hasProliferateTarget(g: Game, p: Seat) {
  if (p.experience || p.energy) return true;
  if (g.opponents(p).some((o) => o.poison > 0)) return true;
  for (const c of g.field) {
    for (const k of Object.keys(c.counters))
      if (c.counters[k] > 0 && (k === "M1M1") !== (c.ctrl === p)) return true;
  }
  return false;
}
// SetStateAi.shouldTransformCard and isSafeToTransformIntoLegendary.
function canSetState(g: Game, p: Seat, c: Card, r: Rule) {
  if (r.args.Mode === "TurnFaceUp") return Boolean(c.front?.morph || c.manifested);
  if (r.args.Mode !== "Transform" && r.args.Mode !== "Flip") return false;
  const other =
    r.args.Mode === "Flip"
      ? !c.front
        ? c.def.transform
        : undefined
      : c.front && c.front.mode !== "Flip" && c.front.transform === c.def
        ? c.front
        : !c.front
          ? c.def.transform
          : undefined;
  if (!other) return false;
  if (
    other.types.includes("Legendary") &&
    g.field.some((x) => x !== c && x.ctrl === p && x.def.name === other.name)
  )
    return false;
  const p1 = (c.counters.P1P1 ?? 0) - (c.counters.M1M1 ?? 0);
  if (other.types.includes("Creature") && other.toughness + p1 <= 0)
    return false;
  if (c.creature && !other.types.includes("Creature")) return false;
  if (c.creature && other.types.includes("Creature")) {
    const cur = Math.max(0, c.power) * 15 + c.toughness * 10;
    const next = Math.max(0, other.power + p1) * 15 + (other.toughness + p1) * 10;
    if (next < cur) return false;
  }
  return true;
}
// SpellAbilityAi.willPayCosts and its overrides, for costs that sacrifice cards.
// Nothing is threatened outside combat or a stack response, so a creature
// is not worth sacrificing to its own ability here.
export function willSacrifice(g: Game, p: Seat, c: Card, r: Rule | undefined, price: Price) {
  if (process.env.NOSAC || (!price.sac && !price.sacrifice)) return true;
  const op = r?.op;
  if (op === "Untap") return true;
  if (
    op === "ChangeZone" &&
    (r!.args.Origin === "Library" || r!.args.Origin === "Hand") &&
    (r!.args.Destination === "Battlefield" || c.is("Land"))
  )
    return true;
  if (price.sac) {
    if (c.creature) return false;
    if (op === "Draw") {
      // DrawAi: only with an empty hand, or a land once five lands are out.
      if (
        p.Hand.length &&
        !(
          c.is("Land") &&
          g.field.filter((x) => x.ctrl === p && x.is("Land")).length >= 5
        )
      )
        return false;
    } else if (op === "PutCounter") return false;
    else if (op === "GainLife" && p.life > 5) return false;
    if (op !== "Draw" && g.field.some((x) => x.attached === c && x.ctrl === p && x.is("Aura")))
      return false;
  }
  return (
    !price.sacrifice ||
    preferredSacrifices(g, p, c, price.sacrifice, price.sac).length ===
      price.sacrifice.count
  );
}
// Shared pod checks for activated abilities across Upkeep and main phases
// (Forge SpellAbilityAi.checkPhaseRestrictions and per-API AI classes).
function podAbilityCheck(g: Game, p: Seat, c: Card, r: Rule): boolean {
  if (g.cardUse === "forge" && !willSacrifice(g, p, c, r, r.price)) return false;
  const logic = r.args.AILogic ?? "";
  if (logic === "Never") return false;
  if (logic === "Once" && (g.activated.get(r)?.get(c.physical) ?? 0) > 0)
    return false;
  if (logic === "AtOppEOT")
    return g.phase === "End of Turn" && isNextTurn(g, p);
  const ph = g.phase;
  const inUpkeep = ph === "Upkeep";
  const hasMana = r.price.mana.generic > 0 || r.price.mana.pips.length > 0;
  switch (r.op) {
    case "Animate":
      return !inUpkeep || r.args.Duration === "Permanent";
    case "Attach":
    case "Level":
    case "Regenerate":
    case "PreventDamage":
    case "CopySpellAbility":
      return !inUpkeep;
    case "CopyPermanent":
      if (r.args.AtEOT && ph !== "Main1") return false;
      if (
        r.args.Populate &&
        !g.field.some(
          (x) =>
            x.ctrl === p &&
            x.token &&
            x.creature &&
            (!x.is("Legendary") || !!r.args.NonLegendary),
        )
      )
        return false;
      return true;
    case "Proliferate":
      return hasProliferateTarget(g, p);
    case "SetState":
      return canSetState(g, p, c, r);
    case "Untap":
      if (!r.filters.ValidTgts) return c.tapped;
      return g
        .legal({ host: c, me: p }, r)
        .some(
          (t) =>
            t instanceof Card &&
            t.ctrl === p &&
            t.tapped &&
            (t.creature || t.is("Land") || t.is("Artifact")),
        );
    case "ChangeZone": {
      if (logic === "BeforeCombat") return !phaseAfter(ph, "BeginCombat");
      if (logic === "TheScarabGod") return true;
      const origin = r.args.Origin ?? "";
      const dest = r.args.Destination ?? "";
      if (origin === "Library") {
        if (waitForBlocking(g, p, c, r)) return false;
        if (phaseBefore(ph, "Main2") && !r.lists.ActivationPhases) {
          if (dest !== "Battlefield" && dest !== "Hand") return false;
          if (dest === "Hand" && p.Hand.length > 1 && logic !== "AnyMainPhase")
            return false;
        }
        return true;
      }
      if (origin === "Graveyard") {
        if (dest === "Battlefield") return true;
        if (dest === "Hand") {
          if (phaseBefore(ph, "Main1")) return false;
          if (phaseBefore(ph, "Main2") && p.Hand.length > 1) return false;
          if (g.active === p && p.Hand.length >= 7) return false;
          return true;
        }
        if (dest === "Library" || dest === "Exile") {
          if (
            phaseBefore(ph, "Main2") &&
            !r.lists.ActivationPhases &&
            !castAbilityEarly(g, p, c)
          )
            return false;
          if (dest === "Library" && waitForBlocking(g, p, c, r)) return false;
          return true;
        }
      }
      if (origin === "Battlefield") {
        if (
          phaseBefore(ph, "Main2") &&
          g.active === p &&
          !g.field.some((x) => x.ctrl === p && x.creature)
        )
          return false;
        if (
          dest === "Exile" &&
          r.next &&
          (r.next.op === "DelayedTrigger" || r.next.op === "ChangeZone") &&
          phaseBefore(ph, "Main2")
        )
          return false;
      }
      return true;
    }
    case "Draw":
      if (waitForBlocking(g, p, c, r) || declineDraw(g, { host: c, me: p }, r))
        return false;
      if (
        phaseBefore(ph, "Main2") &&
        !r.lists.ActivationPhases &&
        !castAbilityEarly(g, p, c) &&
        !r.price.sac &&
        !r.price.sacrifice
      )
        return false;
      return true;
    case "Dig":
      return !inUpkeep;
    case "DigUntil":
      return true;
    case "Destroy":
      return true;
    case "DealDamage":
      if (!inUpkeep) return true;
      // DamageDealAi.java:800: in Upkeep only fire for creature kills or lethal player damage.
      return (
        !r.filters.ValidTgts ||
        g.legal({ host: c, me: p }, r).some((t) => {
          const dmg = amount(g, { host: c, me: p }, r.nums.NumDmg);
          if (t instanceof Seat) return t !== p && dmg >= t.life;
          return (
            t.ctrl !== p &&
            t.creature &&
            (dmg >= t.toughness - t.damage || c.has("Deathtouch"))
          );
        })
      );
    case "Pump":
      if (r.args.IsCurse === "True") return true;
      return !inUpkeep;
    case "PumpAll":
      return !inUpkeep;
    case "PutCounterAll":
      if (logic === "AtEOTOrBlock")
        return ph === "End of Turn" || ph === "Declare Blockers";
      return !inUpkeep;
    case "PutCounter":
      if (waitForBlocking(g, p, c, r)) return false;
      if (
        r.args.CounterType !== "P1P1" &&
        r.args.CounterType !== "M1M1" &&
        phaseBefore(ph, "Main2") &&
        !r.lists.ActivationPhases &&
        !castAbilityEarly(g, p, c)
      )
        return false;
      if (
        inUpkeep &&
        r.args.CounterType === "P1P1" &&
        !r.filters.ValidTgts &&
        !r.price.sac &&
        !r.price.sacrifice
      )
        return false;
      return true;
    case "Scry":
    case "Surveil":
      if (
        r.price.tap &&
        (hasMana || c.creature) &&
        !isSorcerySpeed(r) &&
        inUpkeep
      )
        return false;
      return true;
    case "Play":
      return !c.has("Hideaway") || c.exiled.some((x) => !x.is("Land") && !x.is("Instant") && !x.is("Sorcery"));
    case "Charm":
      if (!inUpkeep) return true;
      return r.choices.some(
        (m) =>
          (m.op === "Destroy" ||
            (m.op === "Pump" && m.args.IsCurse === "True") ||
            m.op === "DealDamage") &&
          podAbilityCheck(g, p, c, m),
      );
    case "Token":
    case "RollDice":
    case "Tap":
    case "Effect":
    case "Investigate":
    case "Discard":
    case "LoseLife":
    case "GainLife":
    case "Mill":
    case "ChooseCard":
      return !inUpkeep;
    default:
      return !inUpkeep;
  }
}
// ComputerUtilAbility.saEvaluator ordering for activated abilities.
function abilityScore(c: Card, r: Rule) {
  const mana = r.price.mana.generic + r.price.mana.pips.length;
  let score = mana === 0 ? 50 : mana;
  if (c.creature) score += 1;
  score += c.def.priority;
  if (r.op === "DestroyAll") score += 4;
  if (r.args.AIActivateLast) score -= 100;
  return score;
}
// PhaseHandler.mainLoopStep priority window during the active player's Upkeep.
export function upkeep(g: Game, p: Seat) {
  for (;;) {
    g.budget();
    if (p.lost || !g.opponents(p).length) return;
    const candidates: { c: Card; r: Rule; score: number }[] = [];
    const scan = (c: Card) => {
      if (c.ctrl !== p || !allowed(g, c)) return;
      if (
        c.zone === "Battlefield" &&
        !c.def.hasActiveAbility &&
        c.rules === c.def.rules
      )
        return;
      if (
        c.zone !== "Battlefield" &&
        !c.def.hasOffZoneAB &&
        c.rules === c.def.rules
      )
        return;
      for (const r of c.rules) {
        if (
          !r.args.AB ||
          r.blocked ||
          r.op === "Mana" ||
          r.op === "ManaReflected" ||
          r.op === "Counter" ||
          isSorcerySpeed(r) ||
          (r.args.ActivationZone ?? "Battlefield") !== c.zone
        )
          continue;
        const uses = g.activated.get(r)?.get(c.physical) ?? 0;
        const hasMana = r.price.mana.generic > 0 || r.price.mana.pips.length > 0;
        const repeat =
          hasMana && !r.args.ActivationLimit && r.args.Exhaust !== "True" && r.op !== "SetState";
        if (repeat ? uses >= 10 : (c.zone === "Battlefield" && c.used.has(r)) || uses > 0)
          continue;
        if (!podAbilityCheck(g, p, c, r)) continue;
        candidates.push({ c, r, score: abilityScore(c, r) });
      }
    };
    for (const c of g.field) scan(c);
    for (const zone of [p.Hand, p.Graveyard, p.Command, p.Exile])
      for (const c of zone) scan(c);
    if (!candidates.length) return;
    candidates.sort((a, b) => b.score - a.score);
    let used = false;
    for (const { c, r } of candidates) {
      if (g.play(c, r)) {
        used = true;
        break;
      }
    }
    if (!used) return;
    g.priority();
  }
}
function isSorcerySpeed(r: Rule) {
  return Boolean(
    r.args.SorcerySpeed === "True" || r.price.isLoyalty || r.args.Planeswalker,
  );
}
// AnimateAi.becomeAnimated builds a lightweight view so attackPlan can
// evaluate whether an unanimated manland or Vehicle would actually attack.
function becomeAnimated(g: Game, p: Seat, c: Card, r: Rule) {
  const ctx = { host: c, me: p };
  const p1 = (c.counters.P1P1 ?? 0) - (c.counters.M1M1 ?? 0);
  const power = r.args.Power ? amount(g, ctx, r.nums.Power) + p1 : c.power;
  const toughness = r.args.Toughness
    ? amount(g, ctx, r.nums.Toughness) + p1
    : c.toughness;
  const types = r.lists.Types?.length ? [...c.types, ...r.lists.Types] : c.types;
  const keys = r.lists.Keywords?.length
    ? [...c.keys, ...r.lists.Keywords]
    : [...c.keys];
  if (r.grants)
    for (const st of r.grants)
      if (
        st.op === "Continuous" &&
        st.lists.AddKeyword &&
        condition(g, ctx, st)
      )
        keys.push(...st.lists.AddKeyword);
  const rules = r.grants?.length ? [...c.rules, ...r.grants] : c.rules;
  const blockedBy =
    r.next?.op === "Effect" &&
    r.next.grants?.some((st) => st.op === "CantBlockBy")
      ? [
          ...c.blockedBy,
          ...r.next.grants
            .filter((st) => st.op === "CantBlockBy")
            .map((st) => ({ filter: st.filters.ValidBlocker, ctx })),
        ]
      : c.blockedBy;
  return Object.assign(Object.create(Card.prototype), c, {
    power,
    toughness,
    types,
    keys,
    rules,
    blockedBy,
  }) as Card;
}
// AnimateAi.checkPhaseRestrictions and checkApiLogic.
function canAnimate(
  g: Game,
  p: Seat,
  c: Card,
  r: Rule,
  defender?: Seat,
): boolean {
  const perm = r.args.Duration === "Permanent";
  const untilNext = r.args.Duration === "UntilYourNextTurn";
  const sorcery = isSorcerySpeed(r);
  const ownTurn = g.active === p;
  if (ownTurn) {
    if (
      g.phase !== "BeginCombat" &&
      !sorcery &&
      !r.lists.ActivationPhases &&
      !perm
    )
      return false;
    if (g.phase === "Main2" && !perm && !untilNext) return false;
    const weakest = g.opponents(p).sort((a, b) => a.life - b.life)[0];
    if (
      weakest &&
      p.life < 6 &&
      weakest.life > 6 &&
      g.field.some((x) => x.ctrl === weakest && x.creature) &&
      !r.args.AILogic &&
      !perm &&
      !untilNext
    )
      return false;
  }
  if (r.filters.ValidTgts || (r.args.Defined && r.args.Defined !== "Self"))
    return true;
  if (r.price.crew && c.creature) return false;
  const givesHaste = !!r.lists.Keywords?.includes("Haste");
  if (c.tapped || c.attached || (!c.creature && c.sick && !givesHaste && ownTurn))
    return false;
  const view = becomeAnimated(g, p, c, r);
  if (view.toughness <= 0) return false;
  if (c.creature) {
    if (!perm && (c.tapped || c.sick)) return false;
    const better =
      view.power + view.toughness > c.power + c.toughness ||
      view.keys.some((k) => !c.has(k));
    if (!better) return false;
  }
  if (!sorcery && !perm && ownTurn) {
    if (!defender || !canAttack(view)) return false;
    return attackPlan(g, p, defender, true, { orig: c, view }).includes(view);
  }
  return true;
}
// Priority window at Beginning of Combat for instant-speed Animate abilities
// (AnimateAi.checkPhaseRestrictions allows COMBAT_BEGIN, not MAIN1).
export function beginCombat(g: Game, p: Seat, defender: Seat) {
  for (;;) {
    g.budget();
    if (p.lost || defender.lost || !g.opponents(p).length) return;
    let used = false;
    for (const c of g.field) {
      if (
        c.ctrl !== p ||
        !allowed(g, c) ||
        (!c.def.hasActiveAbility && c.rules === c.def.rules)
      )
        continue;
      for (const r of c.rules) {
        if (
          !r.args.AB ||
          r.blocked ||
          r.op !== "Animate" ||
          c.used.has(r) ||
          (g.activated.get(r)?.get(c.physical) ?? 0) > 0 ||
          isSorcerySpeed(r)
        )
          continue;
        if (!canAnimate(g, p, c, r, defender)) continue;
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
function attackPlan(
  g: Game,
  p: Seat,
  o: Seat,
  forecast: boolean,
  virtual?: { orig: Card; view: Card },
) {
  const fieldCard = (c: Card) => (virtual && c === virtual.orig ? virtual.view : c);
  const attackers = g.field
    .map(fieldCard)
    .filter((c) => c.ctrl === p && canAttack(c));
  if (!attackers.length) return [];
  const defenders = g.field.filter(
    (c) => c.ctrl === o && c.creature && !c.tapped,
  );
  // Reserve the mana creatures needed for the most expensive postcombat play.
  const reserved = new Set<string>();
  if (
    attackers.some((c) => c !== virtual?.view && c.rules.some((r) => r.op === "Mana"))
  ) {
    for (const c of [...g.available(p), ...p.Command].sort(
      (a, b) => b.def.mv - a.def.mv,
    )) {
      if (!worth(g, p, c, spell(c), false)) continue;
      const q = quote(g, p, c);
      if (!q) continue;
      for (const t of q.pay.taps)
        if (!virtual || t.card !== virtual.orig.id) reserved.add(t.card);
      break;
    }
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
  const army = g.field
    .map(fieldCard)
    .filter(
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
    .map(fieldCard)
    .filter((c) => c.ctrl === p && c.creature && !c.tapped && !c.cantBlock)
    .sort(
      (x, y) =>
        Number(canAttack(x) && !x.has("Vigilance")) -
          Number(canAttack(y) && !y.has("Vigilance")) || value(x) - value(y),
    );
  // notNeededAsBlockers checks every opponent. A guard can be available
  // in each hypothetical combat. Never add all opponent damage together.
  for (const opponent of g.opponents(p)) {
    const wave =
      opponent === o
        ? threats
        : g.field
            .filter((c) => c.ctrl === opponent && futureAttacker(c))
            .sort((a, b) => power(b) - power(a));
    let risk = wave.reduce((s, c) => s + power(c), 0);
    const guards = allGuards.slice();
    for (const threat of wave) {
      const commanderDanger =
        g.players.length > 2 &&
        threat.commander &&
        (p.damage.get(threat.physical) ?? 0) + power(threat) >= 21;
      if (!dangerLife(p, risk) && !commanderDanger) continue;
      const options = guards.filter((c) => canBlock(c, threat, g.field));
      const need = threat.has("Menace") ? 2 : 1;
      if (options.length < need) continue;
      const picked = options.slice(0, need);
      for (const c of picked) {
        reserved.add(c.id);
        guards.splice(guards.indexOf(c), 1);
      }
      risk -= threat.has("Trample")
        ? Math.min(
            power(threat),
            picked.reduce((s, c) => s + lethal(threat, c), 0),
          )
        : power(threat);
    }
    if (opponent === o) exposure = risk;
  }
  if (
    g.players.length > 2 &&
    allGuards.length &&
    (p.defensiveProfile ??= defensiveProfile(p.deck))
  )
    retainGuards(g, p, allGuards, reserved, allOut);
  const predict =
    g.players.length > 2 && defenders.length ? attackBonuses(g, o) : undefined;
  const send = attackers.filter((c) => {
    // AiAttackController.declareAttackers handles forced attacks first.
    if (
      c.goadedBy ||
      c.goadSource ||
      (c.mustAttack && !c.mustAttack.lost) ||
      (g.players.length > 2 && c.def.forceAttack)
    )
      return true;
    if (allOut && (g.players.length === 2 || !reserved.has(c.id))) return true;
    if (reserved.has(c.id) && !c.has("Vigilance")) return false;
    const trigger =
      c.attackHint ||
      c.rules.some((r) => r.op === "Attacks" && !r.blocked) ||
      (g.players.length > 2 &&
        (c.def.combatEffect ||
          c.has("Myriad") ||
          c.has("Lifelink") ||
          c.has("Wither")));
    const projectedAttacker = predict?.(c) ?? c;
    if (!power(projectedAttacker) && !trigger) return false;
    const blocks = defenders.filter((b) => canBlock(b, c, g.field));
    if (!blocks.length || (c.has("Menace") && blocks.length < 2)) return true;
    // shouldAttack at aggression 2 requires survival against every
    // single blocker, even if trading up would otherwise be attractive.
    const cautious =
      g.players.length > 2 && (attackers.length === 1 || lead < 0);
    if (
      blocks.some(
        (b) =>
          kills(b, projectedAttacker) &&
          (cautious ||
            !kills(projectedAttacker, b) ||
            (!race && combatValue(c) >= combatValue(b))),
      )
    )
      return false;
    if (
      !race &&
      !c.has("Indestructible") &&
      blocks.length > 1 &&
      (attackers.length === 1 || lead < 0)
    ) {
      if (g.players.length > 2) {
        // ComputerUtilCard.canBeBlockedProfitably asks the block AI about
        // this attacker alone. Merely having enough combined power does
        // not mean the defender would spend those creatures.
        if (
          !first(c) &&
          gangBlock(
            projectedAttacker,
            blocks.sort((x, y) => value(x) - value(y)),
            dangerLife(o, power(projectedAttacker)),
            2 * o.life - 5,
            blockThreat(projectedAttacker, o),
          )
        )
          return false;
      } else {
        const gang = blocks.filter(
          (b) =>
            !c.protectsFrom(b) &&
            !(first(c) && !first(b) && kills(projectedAttacker, b)),
        );
        if (
          gang.length > 1 &&
          gang.reduce((sum, b) => sum + power(b), 0) >=
            lethal(gang[0], projectedAttacker)
        )
          return false;
      }
    }
    if (
      trigger ||
      c.has("Trample") ||
      blocks.every((b) => kills(projectedAttacker, b))
    )
      return true;
    return !cautious && (!exposure || attackers.length > defenders.length);
  });
  if (forecast) return send;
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
  return send;
}
function blockThreat(a: Card, defender: Seat) {
  return (
    combatValue(a) +
    (a.rules.some(
      (r) =>
        r.op === "DamageDone" &&
        r.args.CombatDamage !== "False" &&
        matches(a, r.filters.ValidSource, { me: a.ctrl, host: a }) &&
        matches(defender, r.filters.ValidTarget, { me: a.ctrl, host: a }),
    )
      ? 50
      : 0)
  );
}

// AiBlockController.makeGangBlocks, shared by the forecast and declaration.
function gangBlock(
  a: Card,
  candidates: Card[],
  danger: boolean,
  margin: number,
  threat: number,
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
      if (danger || loss <= value(a)) return { group, left };
      break;
    }
  }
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
  for (const a of attackers) {
    const candidates = available.filter((b) => canBlock(b, a, g.field));
    if (candidates.length < (a.has("Menace") ? 2 : 1)) continue;
    const safe =
      candidates.find((b) => !kills(a, b) && kills(b, a)) ??
      candidates.find((b) => !kills(a, b));
    const margin = 2 * defender.life - 5;
    const threat = blockThreat(a, defender);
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
      const plan = gangBlock(a, candidates, danger, margin, threat);
      if (plan) {
        for (const x of plan.group) x.blocking = a;
        blocked.add(a);
        if (!a.walker) incoming -= power(a) - (a.has("Trample") ? plan.left : 0);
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
// ComputerUtilCard.shouldPumpCard values extra unblocked damage from a
// self-pump by its power gain per mana. Reconsider after each resolution.
function pumpUnblocked(g: Game, p: Seat, c: Card, blocked: Set<Card>) {
  for (const r of c.rules) {
    if (
      !r.args.AB ||
      r.op !== "Pump" ||
      r.args.Defined !== "Self" ||
      r.blocked ||
      r.args.SorcerySpeed ||
      r.next ||
      !r.nums.NumAtt ||
      !/^[0-9WUBRGC ]+$/.test(r.args.Cost)
    )
      continue;
    const cost = r.price.mana.generic + r.price.mana.pips.length;
    if (!cost) continue;
    // Even a cost reducer making this free must not create an endless loop.
    let budget = manaCapacity(p.pool, sources(g, p));
    while (budget-- > 0 && c.attacking && c.ctrl === p && !p.lost) {
      const bonus = amount(g, { host: c, me: p }, r.nums.NumAtt);
      if (bonus <= 0) break;
      const gain = bonus * (c.has("Double Strike") ? 2 : 1);
      if (gain * bonus < cost) {
        const face = g.field.reduce(
          (n, x) =>
            n + (x.attacking === c.attacking && !blocked.has(x) ? power(x) : 0),
          0,
        );
        if (face + gain < c.attacking.life && g.random(cost) >= gain * bonus)
          break;
      }
      if (!g.play(c, r)) break;
      g.priority();
    }
  }
}
export function tricks(g: Game, p: Seat, blocked: Set<Card>) {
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
    if (g.players.length > 2 && c.attacking && !blocked.has(c))
      pumpUnblocked(g, p, c, blocked);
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
