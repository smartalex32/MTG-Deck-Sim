// A sparring partner. It sees only its own GameView and answers with one ordinary
// action at a time. It keeps no memory: what it already did is read from the view
// (`resolved.done` and the log), so any host can call it at any moment.
import type { CardFace } from "../cards/types.ts";
import { counterName } from "./counter-names.ts";
import { attackTargets, canBlock, cannotAttack, commanderKey, defenderOf, defendingSeats, lethalCards, minBlockers, previewCombat, protectedFrom } from "./combat.ts";
import { FIGHT, fightDamage, abilityEffect, additionalCost, answerActions, cyclingCost, landcycling, outlastCost, effectActions, effectsNow, effectText, graveCards, kicker, parseEffects } from "./effects.ts";
import type { Effect, EffectContext, Mode, ParsedText } from "./effects.ts";
import { castableFaces, castCost, commanderFree, reserving, costSize, costText, instantSpeed, manaAbilities, manaCapacity, manaSources, parseCost, payment, reductions, commanderTax } from "./mana.ts";
import type { ManaSource } from "./mana.ts";
import { BARGAIN, attackingFromHand, choicesFor, costOf, onArrival, sacrificeable, specialOf, specialText } from "./choices.ts";
import { activationCost, commanderReturnable, finishedSagas, losingSeats, mulliganBottom, thresholdNotices } from "./engine.ts";
import { activeSeats, groupOf, livingOpponents, teammatesOf } from "./presets.ts";
import { activeHolds, battlefield, cardAt, defOf, faceOf, isProtected, landRules, permitFor, permitted } from "./table.ts";
import type { TableCard } from "./table.ts";
import { placedCounters, creatureTypes, effectivePT, entersTappedNow, faceInfo, hasKeyword, infoOf, isLandFace, isSick, isType, interferes, keywordsOf, matchesFilter, parseFilter, restrictions, settle, triggers } from "./text.ts";
import type { CardFilter, Moment } from "./text.ts";
import type { Action, ApplyResult, AttackTarget, CardDef, CardId, GameState, GameView, ResolvedItem, Seat, TargetRef, Waiting } from "./types.ts";
import { viewFor } from "./view.ts";

type BotSkill = "easy" | "normal";

/** Does nothing on purpose: marks a step of a resolving card as done. */
export const PASS_STEP: Action = { type: "mana", color: "C", delta: 0 };
const PLAYS_PER_TURN = 60;
/** The table makes this many tokens in one go. */
const MOST_AT_ONCE = 100;

/**
 * The bot's next action, or null when it has nothing to do or waits for someone.
 * Hosts should pause before applying a "resolve", so people get time to respond.
 */
export function chooseAction(view: GameView, seat: Seat, rng: () => number, skill: BotSkill = "normal"): Action | null {
  const me = view.players[seat];
  if (view.status === "finished") return null;
  if (me.eliminated) return me.cleanupPending ? { type: "removeMyCards" } : null;
  if (view.status === "mulligan") return me.kept ? null : mulligan(view, seat);
  if (view.requests.some((r) => r.from === seat)) return null;

  const asked = view.waiting?.find((item) => item.seat === seat);
  if (asked) return settleWaiting(view, seat, asked);
  if (view.waiting?.some((item) => item.how === "attacking" || item.how === "inspect" || item.how === "showHand" || item.how === "counterTax")) return null;
  const step = resolvedStep(view, seat);
  if (step) return step;
  const top = view.stack[view.stack.length - 1];
  if (top) {
    if (top.controller === seat) return activeHolds(view, top).length > 0 ? null : { type: "resolve", item: top.id };
    const counter = protect(view, seat) ?? counterspell(view, seat);
    if (counter) return counter;
    return top.oks.includes(seat) || top.holds.includes(seat) ? null : { type: "respond", item: top.id, response: "ok" };
  }
  const lost = losingReason(view, seat);
  if (lost) return { type: "eliminate", seat, reason: lost };
  const tidy = housekeeping(view, seat);
  if (tidy) return tidy;
  if (view.combatStep === "blockers" && defendingSeats(view).includes(seat) && !view.blocksDone.includes(seat)) {
    return { type: "declareBlockers", blocks: chooseBlocks(view, seat) };
  }
  const triggersNow = view.combatStep === "blockers" || view.combatStep === "damage" ? triggered(view, seat, "block") : null;
  if (triggersNow) return triggersNow;
  if (view.combatStep === "damage") {
    const save = protect(view, seat);
    if (save) return save;
  }
  const team = activeSeats(view);
  if (!team.includes(seat)) return view.phase === "upkeep" || view.phase === "draw" || view.phase === "end" ? triggered(view, seat, view.phase) : null;
  if (ownPlaysThisTurn(view, seat) < PLAYS_PER_TURN) {
    const own = turnAction(view, seat, rng, skill);
    if (own) return own;
    // The leading bot moves the turn along, once its bot teammates are done.
    if (team.some((other) => other !== seat && view.players[other].kind === "bot" && turnAction(view, other, rng, skill))) return null;
  }
  const leader = team.find((other) => view.players[other].kind === "human") ?? team[0];
  return leader === seat ? advance(view) : null;
}

/** Answers a question about one of its triggers, or gives up what it has to. */
function settleWaiting(view: GameView, seat: Seat, item: Waiting): Action | null {
  const me = view.players[seat];
  const answer = (more: Partial<Extract<Action, { type: "answerTrigger" }>>): Action => ({ type: "answerTrigger", id: item.id, ...more });
  const cards = (ids: readonly CardId[]) => answer({ targets: ids.map((id) => ({ kind: "card", id })) });
  const cheapest = (what: string) => sacrificeable(view, seat, what).sort((a, b) => cardWorth(view, view.cards[a]) - cardWorth(view, view.cards[b]));
  const worst = (count: number) => worstCards(view, me.hand.map((id) => view.cards[id]), count);
  const { count = 1 } = item;
  if (item.unsure) return answer({ skip: true });
  if (item.kind === "discard") return cards(worst(count));
  if (item.kind === "sacrifice") return cards(cheapest(item.what ?? "permanent").slice(0, count));
  if (item.kind === "choose") {
    const options = choicesFor(view, item).map((id) => view.cards[id]);
    const no = answer({ skip: true });
    const least = [...options].sort((a, b) => cardWorth(view, a) - cardWorth(view, b))[0];
    const best = rankFinds(view, seat, options, item.to === "graveyard");
    switch (item.how) {
      case "returnLand": {
        const others = options.filter((card) => card.id !== item.cardId);
        const land = others.find((card) => card.tapped) ?? others[0] ?? options[0];
        return land ? cards([land.id]) : no;
      }
      case "creatureType": {
        const counts = new Map<string, number>();
        for (const id of [...me.battlefield, ...me.command, ...me.hand]) {
          const card = view.cards[id];
          if (card.faceDown || card.phasedOut) continue;
          for (const type of creatureTypes(faceOf(view, card))) counts.set(type, (counts.get(type) ?? 0) + 1);
        }
        const [type] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
        return type ? answer({ creatureType: type }) : no;
      }
      case "showHand": return answer({});
      case "attacking": case "inspect": {
        const picked = options.sort((a, b) => cardWorth(view, b) - cardWorth(view, a))[0];
        return picked ? cards([picked.id]) : no;
      }
      case "counterTax": return payment(me, parseCost(`{${item.amount}}`), manaSources(view, seat)) ? answer({}) : no;
      case "payLife": return me.life > count + 12 ? answer({}) : no;
      case "discardFor": case "begin": case "imprint": return options.length ? cards(worstCards(view, options, 1)) : no;
      case "sacrificeFor": return least ? cards([least.id]) : no;
      case "offer": return least && cardWorth(view, least) <= 1 ? cards([least.id]) : no;
      case "match": return least && cardWorth(view, least) <= (me.life <= 8 ? 4 : 2) ? cards([least.id]) : no;
      case "revive": {
        const byCost = new Map<number, CardId>();
        for (const card of [...options].sort((a, b) => cardWorth(view, a) - cardWorth(view, b))) byCost.set(costOf(view, card.id), card.id);
        return byCost.size ? cards([...byCost.values()]) : no;
      }
      case "regrow": case "free": return best.length ? cards([best[0].id]) : no;
      case "castFound": {
        const card = view.cards[item.subject!];
        const def = card && defOf(view, card);
        const value = def && spellWorth(view, seat, card, def, 0, 0);
        return value ? { type: "cast", card: card.id, face: 0, targets: value.targets } : no;
      }
      case "seek":
        if (view.searching !== seat) return view.searching === null ? { type: "search", open: true, of: item.player ?? seat } : null;
        return best.length ? cards(best.slice(0, count).map((card) => card.id)) : no;
      default: return no;
    }
  }
  if (item.kind === "punish") {
    const [least] = cheapest("nonland permanent");
    const worth = least === undefined ? Infinity : cardWorth(view, view.cards[least]);
    const safe = me.life > count * item.times + 8;
    if (me.hand.length > (safe ? 4 : 0)) return cards(worst(1));
    return least !== undefined && (worth < 1 || !safe) ? cards([least]) : answer({});
  }
  const def = view.defs[item.defId];
  const context: EffectContext = { seat, table: view, cardId: item.cardId, face: item.face, text: item.text, player: item.player, amount: item.amount, subject: item.subject };
  const { modes, choose } = effectsNow(def, "resolve", context);
  const source: Source = { cardId: item.cardId, def, targets: [], player: item.player, amount: item.amount, subject: item.subject };
  const rated = modes.flatMap((mode, index) => {
    const value = item.used?.includes(index) || mode.unknown.length || mode.conditional.length ? null : appraise(view, seat, mode, source);
    return value ? [{ index, ...value }] : [];
  }).filter(({ worth }) => worth > 0 || modes.length === 1).sort((a, b) => b.worth - a.worth).slice(0, choose);
  if (rated.length === 0 || (rated[0].worth <= 0 && /\byou may\b/i.test(item.text))) return answer({ skip: true });
  for (const choice of rated) {
    const targets = /\btarget\b/i.test(item.text) ? choice.targets.slice(0, 1) : [];
    const picked = modes.length > 1 ? [choice.index] : undefined;
    // A readable effect can still require manual play, e.g. a replacement on the board.
    if (answerActions(view, item, targets, picked)) return answer({ ...(targets.length && { targets }), ...(picked && { modes: picked }) });
  }
  return answer({ skip: true });
}

const isLinked = (view: GameView, { cardId }: Source): boolean => { const card = cardAt(view, cardId); return card?.zone === "battlefield" && hasKeyword(view, card, "lifelink"); };

/** What to do when the table refused the bot's choice, so a game never gets stuck on it. */
export function fallbackAction(view: GameView, seat: Seat): Action | null {
  const asked = view.waiting?.find((item) => item.seat === seat);
  if (asked) return { type: "answerTrigger", id: asked.id, skip: true };
  if (view.resolved?.seat === seat && view.resolved.done < resolvedPlan(view, seat).length) return PASS_STEP;
  const top = view.stack[view.stack.length - 1];
  if (top) return top.controller === seat && activeHolds(view, top).length === 0 ? { type: "resolve", item: top.id } : null;
  if (view.combatStep === "blockers" && defendingSeats(view).includes(seat) && !view.blocksDone.includes(seat)) return { type: "declareBlockers", blocks: [] };
  return activeSeats(view).includes(seat) ? { type: "endTurn" } : null;
}

/** Living seats that may have something to do, most urgent first. */
function whoActs(state: GameState): Seat[] {
  const { players } = state;
  const cleaning = players.filter((p) => p.cleanupPending);
  if (cleaning.length > 0) return cleaning.map((p) => p.seat);
  if (state.status === "mulligan") return players.filter((p) => !p.kept && !p.eliminated).map((p) => p.seat);
  const order: Seat[] = (state.waiting ?? []).map((item) => item.seat);
  const top = state.stack[state.stack.length - 1];
  if (top) {
    if (state.resolved) order.push(state.resolved.seat);
    order.push(...players.filter((p) => p.seat !== top.controller).map((p) => p.seat), top.controller);
  } else {
    // Losing totals and dying creatures first, then the turn itself. A team loses together.
    for (const notice of thresholdNotices(state)) if (notice.level === "lost") order.push(...losingSeats(state, notice));
    for (const id of lethalCards(state)) order.push(state.cards[id].controller);
    if (state.resolved) order.push(state.resolved.seat);
    const active = activeSeats(state);
    if (state.combatStep === "blockers") {
      // Resolve the attacking side's triggers before a defender chooses blocks,
      // even when the defending seat comes first around the table.
      order.push(...active);
      for (const p of players) if (!state.blocksDone.includes(p.seat)) order.push(p.seat);
    }
    if (state.combatStep === "damage") order.push(...defendingSeats(state).filter((seat) => holdsResponse(state, seat)));
    // Blocks and other players' steps can set off something of anyone's.
    if (state.combatStep === "blockers" || state.combatStep === "damage") order.push(...triggers(state, "block").map((t) => t.controller));
    if (state.phase === "upkeep" || state.phase === "draw" || state.phase === "end") order.push(...triggers(state, state.phase).map((t) => t.controller).filter((seat) => !active.includes(seat)));
    order.push(...active.slice(1), ...active.slice(0, 1));
  }
  return [...new Set(order)].filter((seat) => !players[seat].eliminated);
}

interface BotStep {
  readonly seat: Seat;
  readonly action: Action;
  /** Choices the table did not accept before this one. */
  readonly refused: number;
}

/**
 * Lets the bots at the table do one thing through `perform`, and returns it, or null
 * when they all wait. With a session, pass (_, seat, action) => session.dispatch(seat, action).
 */
export function playBotStep(
  state: GameState, perform: (state: GameState, seat: Seat, action: Action) => ApplyResult, rng: () => number,
  { seats = state.players.filter((p) => p.kind === "bot").map((p) => p.seat), skill = "normal" }: { seats?: readonly Seat[]; skill?: BotSkill } = {},
): BotStep | null {
  const crowd = state.players.some((p) => p.kind === "human");
  let refused = 0;
  for (const seat of whoActs(state)) {
    if (!seats.includes(seat)) continue;
    // Without people watching, only a seat holding a response needs to look at the stack.
    const top = state.stack[state.stack.length - 1];
    if (!crowd && top && top.controller !== seat && state.resolved?.seat !== seat && !state.waiting?.some((item) => item.seat === seat) && !holdsResponse(state, seat)) continue;
    const view = viewFor(state, seat, { thisTurn: true });
    const action = chooseAction(view, seat, rng, skill);
    if (!action || (!crowd && action.type === "respond")) continue;
    if (perform(state, seat, action).ok) return { seat, action, refused };
    refused++;
    const instead = fallbackAction(view, seat);
    if (instead && perform(state, seat, instead).ok) return { seat, action: instead, refused };
  }
  return null;
}

const holdsResponse = (state: GameState, seat: Seat): boolean =>
  state.players[seat].hand.some((id) => /counter target|hexproof|indestructible/.test(faceInfo(state.defs[state.cards[id].defId].faces[0]).text));

/** Spells and abilities it started, not the many steps one of them can take to carry out. */
function ownPlaysThisTurn(view: GameView, seat: Seat): number {
  let count = 0;
  for (let i = view.log.length - 1; i >= 0 && view.log[i].turn === view.turn; i--) if (view.log[i].seat === seat && / (?:casts|uses) /.test(view.log[i].text)) count++;
  return count;
}

/** This ability of this card was already put on the stack this turn. */
function usedThisTurn(view: GameView, seat: Seat, card: CardId, text?: string): boolean {
  for (let i = view.log.length - 1; i >= 0 && view.log[i].turn === view.turn; i--) {
    const entry = view.log[i];
    if (entry.seat === seat && entry.cardId === card && entry.text.includes(" uses ") && (!text || entry.text.includes(text.slice(0, 100)))) return true;
  }
  return false;
}

/* ---------- opening hand ---------- */

/** Whether a sensible player keeps these cards. */
export function isKeepable(hand: readonly CardDef[], mulligans: number, size = 7): boolean {
  const lands = hand.filter((def) => isLandFace(def.faces[0]));
  if (size <= 5 || mulligans >= 3) return true;
  if (lands.length < 2 || lands.length > 5) return false;
  const cheap = hand.filter((def) => !isLandFace(def.faces[0]) && def.cmc <= 3).length;
  if (lands.length === 5) return cheap >= 1;
  return lands.length > 2 || cheap >= 2;
}

export function mulligan(view: GameView, seat: Seat): Action {
  const me = view.players[seat];
  const hand = me.hand.map((id) => view.cards[id]);
  const back = Math.min(hand.length, mulliganBottom(view, seat));
  if (hand.length > 0 && !isKeepable(hand.flatMap((card) => defOf(view, card) ?? []), me.mulligans, hand.length - back)) return { type: "mulligan" };
  return { type: "keep", bottom: worstCards(view, hand, back) };
}

/** Cards to discard or put back: surplus lands first, then the most expensive spells. */
export function worstCards(view: GameView, cards: readonly TableCard[], count: number): CardId[] {
  const rest = [...cards];
  const out: CardId[] = [];
  const isLand = (card: TableCard) => isLandFace(faceOf(view, card));
  const inPlay = cards.length ? view.players[cards[0].owner].battlefield.filter((id) => isType(view, view.cards[id], "land")).length : 0;
  while (out.length < count && rest.length > 0) {
    const lands = rest.filter(isLand);
    const spells = rest.filter((card) => !isLand(card)).sort((a, b) => (defOf(view, b)?.cmc ?? 0) - (defOf(view, a)?.cmc ?? 0));
    const pick = lands.length > 0 && (spells.length === 0 || lands.length + inPlay > 5 || lands.length > 4) ? lands[lands.length - 1] : spells[0] ?? lands[0];
    out.push(pick.id);
    rest.splice(rest.indexOf(pick), 1);
  }
  return out;
}

/* ---------- upkeep of its own board ---------- */

function losingReason(view: GameView, seat: Seat): string | null {
  const me = view.players[seat];
  // A shared total is for the people on the team to concede.
  const alone = teammatesOf(view, seat).every((other) => view.players[other].eliminated || view.players[other].kind === "bot");
  if (alone && me.life <= 0) return "no life left";
  if (alone && view.rules.poison > 0 && me.poison >= view.rules.poison) return "poisoned";
  if (alone && view.rules.commanderDamage > 0 && Object.values(me.commanderDamage).some((n) => n >= view.rules.commanderDamage)) return "commander damage";
  return me.drewEmpty ? "drew from an empty library" : null;
}

function housekeeping(view: GameView, seat: Seat): Action | null {
  const dead = lethalCards(view, seat);
  if (dead.length > 0) return { type: "move", cards: dead, to: "graveyard" };
  const commanders = commanderReturnable(view, seat);
  if (commanders.length > 0) return { type: "move", cards: commanders, to: "command" };
  const extra = extraLegend(view, seat);
  return extra === null ? null : { type: "move", cards: [extra], to: "graveyard" };
}

/** The newer of two legendary permanents with the same name: only one may stay. */
export function extraLegend(view: GameView, seat: Seat): CardId | null {
  const legends = new Set<string>();
  for (const id of view.players[seat].battlefield) {
    const card = view.cards[id];
    if (card.faceDown || !isType(view, card, "legendary")) continue;
    const { name } = faceOf(view, card);
    if (legends.has(name)) return id;
    legends.add(name);
  }
  return null;
}

/* ---------- values ---------- */

const KEYWORD_WORTH: Readonly<Record<string, number>> = {
  flying: 1.5, "double strike": 2, "first strike": 0.7, deathtouch: 1.5, lifelink: 1.2, trample: 0.7, vigilance: 0.5, menace: 0.7, hexproof: 1, indestructible: 2.5, infect: 2, haste: 0.3, defender: -1.5,
};

/** Rough worth of a permanent; about 1 per mana spent on a fair card. */
function cardWorth(view: GameView, card: TableCard): number {
  const cost = defOf(view, card)?.cmc ?? 0;
  if (isType(view, card, "creature")) {
    const pt = effectivePT(view, card);
    let worth = (pt?.power ?? 2) * 0.8 + Math.min(20, pt?.toughness ?? 2) * 0.4 + cost * 0.3 + (card.isCommander ? 1 : 0);
    for (const keyword of keywordsOf(view, card)) worth += KEYWORD_WORTH[keyword] ?? 0;
    return Math.max(0.3, worth);
  }
  if (isType(view, card, "planeswalker")) return cost + (card.counters.Loyalty ?? 0) * 0.5;
  return isType(view, card, "land") ? 1.5 : card.isToken ? 0.7 : cost + 1;
}

function targetable(view: GameView, seat: Seat, card: TableCard): boolean {
  return !card.phasedOut && !hasKeyword(view, card, "shroud") && (groupOf(view, seat).includes(card.controller) || !hasKeyword(view, card, "hexproof"));
}

function candidates(view: GameView, seat: Seat, what: CardFilter, side: "own" | "foe"): TableCard[] {
  const opponents = livingOpponents(view, seat);
  const seats = side === "own" ? [seat] : opponents;
  return seats.flatMap((other) => view.players[other].battlefield.map((id) => view.cards[id]))
    .filter((card) => targetable(view, seat, card) && matchesFilter(view, seat, card, what))
    .sort((a, b) => cardWorth(view, b) - cardWorth(view, a));
}

/** The opponent to hurt: whoever is closest to losing, then the biggest board. */
function mainOpponent(view: GameView, seat: Seat): Seat | null {
  const threat = (other: Seat) => {
    const player = view.players[other];
    const board = player.battlefield.reduce((sum, id) => sum + (isType(view, view.cards[id], "land") ? 0 : cardWorth(view, view.cards[id])), 0);
    return board - player.life * (player.life <= 10 ? 1.5 : 0.4);
  };
  return livingOpponents(view, seat).filter((other) => !isProtected(view, other)).sort((a, b) => threat(b) - threat(a))[0] ?? null;
}

/** Worth of taking a player from full to dead, in the same measure as cardWorth: a burn spell also costs a card, an attack does not. */
const BURN = 5;
const ATTACK = 8;

/** What 1 damage to this player is worth: the closer they are to losing, also to what is already on the table, the more. */
function hurtWorth(view: GameView, seat: Seat, other: Seat, game: number): number {
  const clock = view.players[seat].battlefield.reduce((total, id) => total + (isType(view, view.cards[id], "creature") ? powerOf(view, view.cards[id]) : 0), 0);
  return game / Math.max(3, view.players[other].life - clock);
}

/** The most damage the spells in hand can deal to one player with the mana at hand. */
function burnInHand(view: GameView, seat: Seat): number {
  const me = view.players[seat];
  const capacity = manaCapacity(me.mana, manaSources(view, seat));
  const dealt: number[] = Array(capacity + 1).fill(0);
  for (const id of me.hand) {
    const card = view.cards[id];
    const def = defOf(view, card);
    const types = def && faceInfo(def.faces[0], def).types;
    if (!def || !types || !(types.has("instant") || types.has("sorcery"))) continue;
    const base = castCost(view, card, 0, 0);
    if (!base || costSize(base) > capacity) continue;
    const x = def.faces[0].manaCost.includes("{X}") ? capacity - costSize(base) : 0;
    const damage = Math.max(0, ...parseEffects(effectText(def, 0, "resolve"), x).modes.map((mode) => sum(mode.effects.map((e) => (e.kind === "damage" && e.who && e.who !== "you" ? e.n : 0)))));
    for (let budget = capacity; damage > 0 && budget >= costSize(base) + x; budget--) dealt[budget] = Math.max(dealt[budget], dealt[budget - costSize(base) - x] + damage);
  }
  return dealt[capacity];
}

/* ---------- effects: how good, at what, and how to do them ---------- */

interface Source {
  readonly cardId: CardId | null;
  readonly def: CardDef;
  readonly targets: readonly TargetRef[];
  /** Who "that player" is, when a trigger names one. */
  readonly player?: Seat;
  readonly amount?: number;
  readonly subject?: CardId;
}

const thatSeat = ({ targets, player }: Source): Seat | undefined => player ?? targets.flatMap((t) => (t.kind === "seat" ? t.seat : []))[0];

/** Picks the targets for one effect: the ones chosen on casting when they still fit, otherwise the best now. */
export function aim(view: GameView, seat: Seat, effect: Effect, source: Source): { worth: number; target: TargetRef | null } | null {
  const origin = cardAt(view, source.cardId);
  const allowed = (card: TableCard) => !origin || !protectedFrom(view, card, origin);
  const chosen = (what: CardFilter) => source.targets.flatMap((t) => (t.kind === "card" ? cardAt(view, t.id) ?? [] : [])).find((c) => c.zone === "battlefield" && targetable(view, seat, c) && allowed(c) && matchesFilter(view, seat, c, what));
  const one = (what: CardFilter, side: "own" | "foe", worth: (card: TableCard) => number, accept: (card: TableCard) => boolean = () => true) => {
    const card = source.targets.length ? chosen(what) : candidates(view, seat, what, side).find((c) => (c.id !== source.cardId || (!what.other && side === "own" && effect.kind === "counters")) && allowed(c) && accept(c));
    return card ? { worth: worth(card), target: { kind: "card", id: card.id } as const } : null;
  };
  const every = (what: CardFilter, worth: (card: TableCard) => number) => {
    let sum = 0;
    for (const card of battlefield(view)) if (!card.phasedOut && matchesFilter(view, seat, card, what, source.cardId ?? undefined)) sum += groupOf(view, seat).includes(card.controller) ? -worth(card) : worth(card);
    return { worth: sum, target: null };
  };
  const player = (worth: number, self: boolean) => {
    const seated = source.targets.find((t) => t.kind === "seat");
    const other = seated?.kind === "seat" ? seated.seat : self ? seat : mainOpponent(view, seat);
    return other === null ? null : { worth, target: { kind: "seat", seat: other } as const };
  };
  const me = view.players[seat];

  if ("who" in effect && effect.who === "that") {
    const that = thatSeat(source);
    if (that === undefined) return null;
    const target = { kind: "seat", seat: that } as const;
    const aimed = aim(view, seat, { ...effect, who: that === seat ? "you" : "target" }, { ...source, targets: [target] });
    return aimed && { worth: groupOf(view, seat).includes(that) && that !== seat ? -aimed.worth : aimed.worth, target };
  }
  switch (effect.kind) {
    case "draw":
      if (effect.who === "opponents" || effect.who === "targetOpponent" || effect.who === "controller") return { worth: -effect.n * 1.2, target: null };
      if (me.libraryCount <= effect.n) return { worth: -50, target: null };
      return effect.who === "target" ? player(effect.n * 2.2, true) : { worth: effect.n * (effect.who === "each" ? 1 : 2.2), target: null };
    case "discard": {
      const held = (other: Seat) => Math.min(effect.n, view.players[other].handCount) * 1.2;
      if (effect.who === "you") return { worth: -Math.min(effect.n, me.handCount), target: null };
      if (effect.who === "each" || effect.who === "opponents") return { worth: sum(livingOpponents(view, seat).map(held)) - (effect.who === "each" ? Math.min(effect.n, me.handCount) : 0), target: null };
      const foe = mainOpponent(view, seat);
      return player(foe === null ? 0 : held(foe), false);
    }
    case "mill": return effect.who === "you" ? { worth: me.libraryCount > 20 ? 0.2 : -effect.n, target: null } : player(effect.n * 0.15, false);
    case "life": {
      const good = effect.n > 0;
      if (effect.who === "controller") return { worth: -effect.n * 0.25, target: null };
      if (effect.who === "you" || effect.who === "each") return { worth: effect.n * (me.life + effect.n <= 0 ? 50 : 0.25), target: null };
      return player(good ? effect.n * 0.25 : -effect.n * 0.5 * (effect.who === "opponents" ? livingOpponents(view, seat).length : 1), good && effect.who === "target");
    }
    case "damage": {
      if (effect.n <= 0) return null;
      if (effect.who === "you") return { worth: -effect.n * (me.life <= effect.n ? 50 : 0.25), target: null };
      const kills = (card: TableCard) => {
        const toughness = effectivePT(view, card)?.toughness ?? card.counters.Loyalty ?? 99;
        return toughness - card.damage <= effect.n && !hasKeyword(view, card, "indestructible");
      };
      const face = (other: Seat) => effect.n * hurtWorth(view, seat, other, BURN);
      if (effect.all) return effect.what ? every(effect.what, (card) => (kills(card) ? cardWorth(view, card) : 0)) : { worth: sum(livingOpponents(view, seat).map(face)), target: null };
      const seated = source.targets[0];
      if (seated?.kind === "seat" && effect.who) return { worth: face(seated.seat), target: seated };
      if (seated?.kind === "card") return effect.what && one(effect.what, "foe", (card) => cardWorth(view, card));
      const doomed = effect.who ? livingOpponents(view, seat).find((other) => !isProtected(view, other) && view.players[other].life <= Math.max(effect.n, burnInHand(view, seat))) : undefined;
      if (doomed !== undefined) return { worth: 100, target: { kind: "seat", seat: doomed } };
      const creature = effect.what && one(effect.what, "foe", (card) => cardWorth(view, card), kills);
      const foe = effect.who ? mainOpponent(view, seat) : null;
      // With a full hand it is thrown rather than discarded.
      const thrown = foe === null ? 0 : face(foe) + (me.handCount >= 7 ? 0.5 : 0);
      return creature && creature.worth >= thrown ? creature : foe === null ? null : player(thrown, false);
    }
    case "destroy": case "exile": case "bounce": {
      const share = effect.kind === "bounce" ? 0.5 : 1;
      const lasting = (card: TableCard) => effect.kind !== "destroy" || !hasKeyword(view, card, "indestructible");
      const worth = (card: TableCard) => (lasting(card) ? cardWorth(view, card) * share : 0);
      return effect.all ? every(effect.what, worth) : one(effect.what, "foe", worth, lasting);
    }
    case "populate": {
      const token = toPopulate(view, seat);
      return token ? { worth: cardWorth(view, token), target: null } : null;
    }
    case "copy": {
      const pool = source.targets.length ? [chosen(effect.what)] : [...candidates(view, seat, effect.what, "own"), ...candidates(view, seat, effect.what, "foe")];
      const best = pool.filter((c): c is TableCard => !!c && !c.faceDown && !isType(view, c, "legendary")).sort((a, b) => cardWorth(view, b) - cardWorth(view, a))[0];
      return best ? { worth: cardWorth(view, best) * effect.n, target: { kind: "card", id: best.id } } : null;
    }
    case "steal": return one(effect.what, "foe", (card) => cardWorth(view, card) * 1.6);
    case "tap": return effect.all ? every(effect.what, () => 0.5) : one(effect.what, "foe", () => 0.6, (card) => !card.tapped);
    case "untap": return effect.all ? { worth: 0.5, target: null } : one(effect.what, "own", () => 0.5, (card) => card.tapped);
    case "return": {
      const cards = returnsFor(view, seat, effect, source);
      return cards.length || effect.all ? { worth: sum(cards.map((id) => costOf(view, id) * (effect.to === "battlefield" ? 1.3 : 0.5) + 1)), target: effect.all || !cards.length ? null : { kind: "card", id: cards[0] } } : null;
    }
    case "extraLand": return { worth: 1, target: null };
    case "exileTop": return { worth: Math.min(me.libraryCount, effect.n) * (effect.untilNextTurn ? 1.6 : 1), target: null };
    case "explore": return effect.on === "target" ? one(effect.what!, "own", () => 1.5) : { worth: 1.5, target: null };
    case "experience": return { worth: effect.n, target: null };
    case "counters": case "pump": {
      const size = effect.kind === "pump" ? (effect.power + effect.toughness) * 0.3 : effect.name.startsWith("-") ? -effect.n * 2 : effect.n;
      if (effect.on === "self") return { worth: size, target: null };
      if (effect.on === "all") return every(effect.what!, (card) => {
        const toughness = effectivePT(view, card)?.toughness;
        if (effect.kind === "pump" && typeof toughness === "number" && toughness + effect.toughness <= (hasKeyword(view, card, "indestructible") ? 0 : card.damage)) return cardWorth(view, card);
        return size < 0 ? 0 : -size;
      });
      if (size >= 0) return one(effect.what!, "own", () => size, (card) => isType(view, card, "creature"));
      const loss = effect.kind === "pump" ? -effect.toughness : effect.n;
      return one(effect.what!, "foe", (card) => cardWorth(view, card), (card) => (effectivePT(view, card)?.toughness ?? 99) - card.damage <= loss);
    }
    case "token": return { worth: (effect.who ? -1 : 1) * effect.n * (effect.token.power ? (Number(effect.token.power) + Number(effect.token.toughness)) * 0.6 : 1), target: null };
    case "search": return me.libraryCount > 0 && view.searching === null || view.searching === seat ? { worth: effect.to === "battlefield" ? 3 : 2.4, target: null } : null;
    case "select": return { worth: Math.min(me.libraryCount, effect.take) * 2.2 + 0.4, target: null };
    case "scry": case "surveil": return { worth: 0.4 * Math.min(3, effect.n), target: null };
    case "shuffle": return { worth: 0, target: null };
    case "proliferate": return { worth: me.battlefield.flatMap((id) => Object.keys(view.cards[id].counters)).length * 0.6, target: null };
    case "transform": return { worth: 2, target: null };
    case "amass": return { worth: effect.n * 1.2, target: null };
    case "sacrifice": case "punish": {
      const foes = effect.who === "you" ? 0 : effect.who === "each" || effect.who === "opponents" ? livingOpponents(view, seat).length : 1;
      const worth = effect.kind === "punish" ? effect.n * effect.times * 0.4 : effect.n * 1.5;
      return effect.who === "target" || effect.who === "targetOpponent" ? player(worth, false) : { worth: worth * foes - (effect.who === "each" ? worth : 0), target: null };
    }
    case "redraw": return { worth: effect.who === "opponents" ? 0 : 4 - me.handCount, target: null };
    case "setAside": return { worth: effect.from === "hand" ? 7 - me.handCount : 1, target: null };
    case "exileGrave": return effect.who === "target" || effect.who === "targetOpponent" ? player(0.5, false) : { worth: 0.3, target: null };
    case "claim": return { worth: effect.to === "battlefield" ? 3 : 0, target: null };
    case "tapSelf": return { worth: effect.tapped ? 0 : 1, target: null };
    case "give": return { worth: -1, target: null };
    // Only worth it in the middle of a fight, which is not when the bot casts spells.
    case "blank": return null;
    case "grant": {
      if (effect.keywords.includes("can't be blocked")) {
        const ready = (c: TableCard) => view.phase === "main1" && cannotAttack(view, c) === null && !restrictions(view, c).unblockable && powerOf(view, c) > 0;
        if (effect.on === "self") return origin && ready(origin) ? { worth: 1, target: null } : null;
        return one(effect.what!, "own", (c) => powerOf(view, c), ready);
      }
      return effect.on === "target" ? one(effect.what!, "own", () => 0.4, (card) => isType(view, card, "creature")) : { worth: 0.4, target: null };
    }
    case "mana": case "counterSpell": return null;
  }
}

function returnsFor(view: GameView, seat: Seat, effect: Extract<Effect, { kind: "return" }>, source: Source): CardId[] {
  const legal = graveCards(view, seat, effect).filter((id) => id !== source.cardId);
  if (effect.all) return legal;
  if (source.targets.length) return source.targets.flatMap((t) => t.kind === "card" && legal.includes(t.id) ? t.id : []).slice(0, effect.upTo ?? 1);
  return legal.sort((a, b) => costOf(view, b) - costOf(view, a)).slice(0, effect.upTo ?? 1);
}

/** Value and targets of a whole mode; null when the bot cannot or should not do it. */
function appraise(view: GameView, seat: Seat, mode: Mode, source: Source): { worth: number; targets: TargetRef[] } | null {
  if (mode.effects.length === 0 || mode.unknown.some((text) => text.startsWith("as an additional cost"))) return null;
  let worth = -mode.unknown.length * 0.5;
  const targets: TargetRef[] = [];
  for (const effect of mode.effects) {
    const samePlayer = targets.length === 1 && targets[0].kind === "seat" && "who" in effect && (effect.who === "that" || effect.who === "target");
    const aimed = aim(view, seat, effect, samePlayer ? { ...source, targets } : source);
    if (!aimed) return null;
    if (samePlayer && targets[0].kind === "seat" && targets[0].seat === seat && effect.kind === "life" && effect.n < 0) {
      if (view.players[seat].life + effect.n <= 0) return null;
      worth += effect.n * 0.25;
    } else worth += aimed.worth;
    if (effect.kind === "return" && effect.upTo) {
      targets.push(...returnsFor(view, seat, effect, source).map((id) => ({ kind: "card" as const, id })));
      continue;
    }
    if (aimed.target && !targets.some((t) => JSON.stringify(t) === JSON.stringify(aimed.target))) targets.push(aimed.target);
  }
  return { worth, targets };
}

/** Fills in "where X is the number of Goblins you control" as it stands now. */
function parseCounted(view: GameView, seat: Seat, text: string, source: Source, x: number): ParsedText {
  const now = settle(view, text, { ...source, seat, x }) ?? "";
  // The condition after "then" sees the counter or tokens already in play.
  // This plan is rebuilt after each action. The human table keeps the
  // sequence manual instead of precomputing a draw from the old board.
  const follow = now.match(/^((?:put (?:a|one) \+1\/\+1 counter on (?:up to one )?target creature you control|create [^.]+ creature tokens?(?: with [a-z ,]+)?)\.) then (if you control (?:three or more creatures with different powers|\w+ or more [a-z-]+), draw a card\.)$/);
  if (follow) {
    const draw = settle(view, follow[2], { seat, triggered: true });
    if (draw === null || draw === "draw a card.") return parseEffects(follow[1] + (draw ? " " + draw : ""), x);
  }
  return parseEffects(now, x);
}

export function bestModes(view: GameView, seat: Seat, text: string, source: Source, x = 0): { worth: number; targets: TargetRef[]; modes: Mode[] } | null {
  const parsed = parseCounted(view, seat, text, source, x);
  const rated = parsed.modes.flatMap((mode) => { const value = appraise(view, seat, mode, source); return value ? [{ mode, ...value }] : []; })
    .sort((a, b) => b.worth - a.worth).slice(0, parsed.choose);
  if (rated.length === 0) return null;
  return { worth: rated.reduce((sum, r) => sum + r.worth, 0), targets: rated.flatMap((r) => r.targets), modes: rated.map((r) => r.mode) };
}

/** Populate chooses a token on resolution. It never targets, even with shroud. */
function toPopulate(view: GameView, seat: Seat) {
  return view.players[seat].battlefield.map((id) => view.cards[id]).filter((c) => c.isToken && !c.faceDown && !c.phasedOut
    && isType(view, c, "creature") && !isType(view, c, "legendary")).sort((a, b) => cardWorth(view, b) - cardWorth(view, a))[0];
}

/** Every effect becomes a fixed number of steps, so `resolved.done` always points at the next one. */
function stepsFor(view: GameView, seat: Seat, effect: Effect, source: Source): (() => Action | null)[] {
  const me = view.players[seat];
  const hand = () => me.hand.map((id) => view.cards[id]);
  switch (effect.kind) {
    case "give": return [() => {
      const card = cardAt(view, source.cardId);
      const to = livingOpponents(view, seat)[0];
      return card?.zone === "battlefield" && to !== undefined ? { type: "giveControl", card: card.id, to } : null;
    }];
    case "populate": return [() => {
      const token = toPopulate(view, seat);
      return token ? { type: "copyCard", card: token.id, count: 1 } : null;
    }];
    case "explore": {
      const target = effect.on === "target" ? aim(view, seat, effect, source)?.target : undefined;
      const explorers = me.battlefield.map((id) => view.cards[id]).filter((card) => !card.phasedOut && isType(view, card, "creature")
        && (effect.on === "self" ? card.id === source.cardId : effect.on === "target" ? target?.kind === "card" && target.id === card.id : matchesFilter(view, seat, card, effect.what!)));
      const doubles = me.battlefield.filter((id) => !view.cards[id].phasedOut && infoOf(view, view.cards[id]).lines.includes("if a creature you control would explore, instead it explores, then it explores again.")).length;
      // Each explorer finishes before the next sees the top card. Never
      // inspect the hidden library or reuse a previous explorer's result.
      return explorers.flatMap((card) => Array.from({ length: 2 ** Math.min(6, doubles) }, () => [
        (): Action | null => me.libraryCount ? { type: "lookTop", count: 1 } : null,
        (): Action | null => me.library?.length === 1 ? { type: "reveal", cards: [me.library[0]], to: "all" } : null,
        (): Action | null => {
          if (me.libraryCount && (me.library?.length !== 1 || isType(view, view.cards[me.library[0]], "land"))) return null;
          return { type: "counters", card: card.id, name: "+1/+1", delta: placedCounters(view, card, "+1/+1", 1) };
        },
        (): Action | null => {
          if (me.library?.length !== 1) return null;
          const id = me.library[0];
          const land = isType(view, view.cards[id], "land");
          const keep = !land && findWorth(view, seat, view.cards[id]) >= 5;
          return { type: "arrange", top: keep ? [id] : [], bottom: [], hand: land ? [id] : [], graveyard: land || keep ? [] : [id] };
        },
      ]).flat());
    }
    case "discard": if (effect.who === "you") return [() => (me.hand.length ? { type: "move", cards: worstCards(view, hand(), effect.n), to: "graveyard" } : null)];
      break;
    case "search": {
      const pick = () => {
        const options = (me.library ?? []).map((id) => view.cards[id]).filter((card) => matchesFilter(view, seat, card, effect.what, undefined, true));
        const ranked = rankFinds(view, seat, options, effect.to === "graveyard");
        if (effect.pair) {
          // Try both orders so a dual land does not use up the only match.
          const types = ["plains", "island", "swamp", "mountain", "forest"];
          for (const a of ranked) for (const b of ranked) {
            if (a === b) continue;
            if (effect.pair === "shared" ? types.some((t) => isType(view, a, t) && isType(view, b, t))
              : isType(view, a, effect.pair[0]) && isType(view, b, effect.pair[1])) return [a.id, b.id];
          }
          return ranked.slice(0, 1).map((c) => c.id);
        }
        return ranked.slice(0, effect.n).map((card) => card.id);
      };
      const put = (cards: CardId[], to: "hand" | "battlefield" | "library" | "graveyard"): Action | null => (cards.length ? { type: "move", cards, to, ...(effect.tapped && to === "battlefield" && { tapped: true }) } : null);
      const first = effect.rest ? () => put(pick().slice(0, 1), effect.to) : () => (effect.to === "library" ? null : put(pick(), effect.to));
      return [
        () => ({ type: "search", open: true }),
        ...(effect.reveal ? [(): Action | null => {
          const cards = view.searching === seat ? pick() : [];
          return cards.length ? { type: "reveal", cards, to: "all" } : null;
        }] : []),
        first, ...(effect.rest ? [() => put(pick().slice(0, 1), "hand")] : []), () => ({ type: "shuffle" }),
      ];
    }
    case "select": case "scry": case "surveil": return [
      () => (me.libraryCount ? { type: "lookTop", count: effect.n } : null),
      ...(effect.kind === "select" && effect.reveal ? [(): Action | null =>
        me.library?.length ? { type: "reveal", cards: [...me.library], to: "all" } : null] : []),
      () => {
        const seen = me.library ?? [];
        if (seen.length === 0) return null;
        if (effect.kind === "select") {
          const sorted = [...seen].sort((a, b) => findWorth(view, seat, view.cards[b]) - findWorth(view, seat, view.cards[a]));
          const hand = sorted.filter((id) => !effect.reveal || matchesFilter(view, seat, view.cards[id], effect.reveal, undefined, true)).slice(0, effect.take);
          const rest = sorted.filter((id) => !hand.includes(id));
          return { type: "arrange", top: [], hand, bottom: effect.rest === "bottom" ? rest : [], graveyard: effect.rest === "graveyard" ? rest : [] };
        }
        const lands = me.battlefield.filter((id) => isType(view, view.cards[id], "land")).length + hand().filter((c) => isType(view, c, "land")).length;
        const wanted = (id: CardId) => (isType(view, view.cards[id], "land") ? lands < 5 : lands >= 3 || (defOf(view, view.cards[id])?.cmc ?? 0) <= 3);
        const away = seen.filter((id) => !wanted(id));
        return { type: "arrange", top: seen.filter(wanted), bottom: effect.kind === "scry" ? away : [], graveyard: effect.kind === "surveil" ? away : [], hand: [] };
      },
    ];
  }
  const all = "all" in effect ? effect.all : "on" in effect ? effect.on === "all" : false;
  const many = all || effect.kind === "proliferate" || effect.kind === "transform" || effect.kind === "mana" || ("who" in effect && (effect.who === "each" || effect.who === "opponents"));
  const context = (): EffectContext => {
    if (effect.kind === "return") return { seat, table: view, targets: returnsFor(view, seat, effect, source).map((id) => ({ kind: "card", id })) };
    const target = many ? null : aim(view, seat, effect, source)?.target;
    return { seat, table: view, targets: target ? [target] : effect.kind === "counterSpell" || ("who" in effect && effect.who === "controller") ? source.targets : [], cardId: source.cardId, player: source.player, amount: source.amount, subject: source.subject };
  };
  const run = () => effectActions(effect, context(), source.def).filter((action) => !unfinished(action) && !pointless(view, effect, action))
    .map((action) => (action.type === "createToken" ? { ...action, count: Math.min(action.count, MOST_AT_ONCE) } : action));
  return many || (effect.kind === "pump" && effect.keywords) || (effect.kind === "damage" && isLinked(view, source)) ? run().map((_, i) => () => run()[i] ?? null) : [() => run()[0] ?? null];
}

/** Still has an open choice, because nothing fits any more. */
function unfinished(action: Action): boolean {
  if (action.type === "move" || action.type === "tap" || action.type === "grant") return action.cards.length === 0 || action.cards.includes("");
  return ("card" in action && action.card === "") || ("seat" in action && action.seat === -1) || (action.type === "counterItem" && action.item === "");
}

function pointless(view: GameView, effect: Effect, action: Action): boolean {
  if (action.type === "mill") return !view.players[action.seat ?? view.viewer!].libraryCount;
  if (action.type === "life" || action.type === "poison") return action.delta === 0;
  if (action.type === "counters") return action.delta === 0 || view.cards[action.card]?.zone !== "battlefield";
  if (action.type === "pump") return view.cards[action.card]?.zone !== "battlefield";
  return effect.kind === "destroy" && action.type === "move" && action.cards.every((id) => hasKeyword(view, view.cards[id], "indestructible"));
}

/** Evaluate each candidate once. For a graveyard tutor prefer a spell
 * that can be cast from there, then expensive creatures to bring back. */
function rankFinds(view: GameView, seat: Seat, options: readonly TableCard[], bury: boolean): TableCard[] {
  const score = (card: TableCard) => {
    if (!bury) return findWorth(view, seat, card);
    if (infoOf(view, card).lines.some((line) => line.startsWith("flashback "))) return 20;
    return isType(view, card, "creature") ? 1 + (defOf(view, card)?.cmc ?? 0) : 0;
  };
  return options.map((card) => ({ card, score: score(card) })).sort((a, b) => b.score - a.score).map(({ card }) => card);
}

function findWorth(view: GameView, seat: Seat, card: TableCard): number {
  const face = faceOf(view, card);
  if (isLandFace(face)) return landWorth(view, seat, card);
  const lands = view.players[seat].battlefield.filter((id) => isType(view, view.cards[id], "land")).length;
  const cost = defOf(view, card)?.cmc ?? 0;
  return cost <= lands + 1 ? 5 + cost : 5 - (cost - lands);
}

function resolvedPlan(view: GameView, seat: Seat): (() => Action | null)[] {
  const item = view.resolved;
  if (!item || item.applied || item.seat !== seat || !view.defs[item.defId]) return [];
  const source: Source = { cardId: item.cardId, def: view.defs[item.defId], targets: item.targets, player: item.player, amount: item.amount };
  const text = resolvedText(item, source.def);
  const sacrifice = item.kind === "ability" && item.text.match(ANNIHILATOR);
  if (sacrifice) {
    const attack = cardAt(view, item.cardId)?.attacking;
    // A battle can have a separate protector that this table does not track.
    if (attack?.kind === "card" && (!view.cards[attack.id] || !isType(view, view.cards[attack.id], "planeswalker"))) return [];
    const defender = attack && defenderOf(view, attack);
    if (defender == null || view.players[defender].eliminated || battlefield(view).some((card) => interferes(view, card))) return [];
    return [() => ({ type: "demand", seat: defender, kind: "sacrifice", count: Number(sacrifice[1]), what: "permanent" })];
  }
  // The controller must be determined before anything moves. Never replay
  // just the removal when automatic resolution declined the whole exchange.
  if (!text || /\bits controller\b|\bcounter target\b/.test(text)) return [];
  if (/^if /.test(text) && (item.text || cardAt(view, item.cardId)?.zone === "battlefield")) {
    const checked = settle(view, text, { ...source, seat, x: item.x, triggered: true });
    if (!checked || checked.startsWith("if ")) return [];
  }
  // A sweep after making tokens must use the board from before the spell.
  if (/\bcreate\b.*\ball other\b/s.test(text) || /\b(?:if|when) you do,/.test(text)) return [];
  const { modes, choose } = parseCounted(view, seat, text, source, item.x);
  let chosen: readonly Mode[] = modes;
  if (modes.length > choose) {
    // Midway through a choice, only a search or scry can still be unfinished.
    chosen = item.done === 0 ? bestModes(view, seat, text, source, item.x)?.modes ?? []
      : view.searching === seat || view.players[seat].library ? modes.filter((mode) => mode.effects.some((e) => e.kind === "search" || e.kind === "scry" || e.kind === "surveil" || e.kind === "select")).slice(0, 1) : [];
  }
  return chosen.flatMap((mode) => mode.effects).flatMap((effect) => stepsFor(view, seat, effect, source));
}

function resolvedText(item: ResolvedItem, def: CardDef): string {
  if (item.text) return abilityEffect(item.text, def);
  const { types } = faceInfo(def.faces[item.face], def);
  return effectText(def, item.face, types.has("instant") || types.has("sorcery") ? "resolve" : "enters", item.kicked);
}

export function resolvedStep(view: GameView, seat: Seat): Action | null {
  if (view.resolved?.seat !== seat) return null;
  const plan = resolvedPlan(view, seat);
  const { done } = view.resolved;
  return done < plan.length ? plan[done]() ?? PASS_STEP : null;
}

/* ---------- its own turn ---------- */

function turnAction(view: GameView, seat: Seat, rng: () => number, skill: BotSkill): Action | null {
  const me = view.players[seat];
  switch (view.phase) {
    case "upkeep": case "draw": return triggered(view, seat, view.phase);
    case "main1": case "main2": {
      const chapter = triggered(view, seat, "chapter");
      if (chapter) return chapter;
      const over = finishedSagas(view, seat);
      return over.length ? { type: "move", cards: over, to: "graveyard" } : mainAction(view, seat, rng, skill);
    }
    case "combat": {
      if (view.combatStep === null) return null;
      const attacking = me.battlefield.some((id) => view.cards[id].attacking);
      if (attacking) return triggered(view, seat, "attack");
      if (battlefield(view).some((card) => card.blocking)) return null;
      const begin = triggered(view, seat, "combat");
      if (begin) return begin;
      const attacks = chooseAttacks(view, seat, skill);
      return attacks.length ? { type: "declareAttackers", attacks } : null;
    }
    case "end": {
      const trigger = triggered(view, seat, "end");
      if (trigger) return trigger;
      return me.hand.length > 7 ? { type: "move", cards: worstCards(view, me.hand.map((id) => view.cards[id]), me.hand.length - 7), to: "graveyard" } : null;
    }
    default: return null;
  }
}

export function advance(view: GameView): Action | null {
  switch (view.phase) {
    case "main1": return activeSeats(view).some((other) => chooseAttacks(view, other, "normal").length > 0 || triggers(view, "combat").some((t) => t.controller === other)) ? { type: "nextPhase" } : { type: "setPhase", phase: "end" };
    case "combat": {
      if (view.combatStep === "blockers") return defendingSeats(view).every((other) => view.blocksDone.includes(other)) ? { type: "combatDamage" } : null;
      return view.combatStep === "damage" ? { type: "combatDamage" } : { type: "setPhase", phase: "main2" };
    }
    case "main2": return { type: "setPhase", phase: "end" };
    case "end": return { type: "endTurn" };
    default: return { type: "nextPhase" };
  }
}

// Match the whole trigger. An attack with an extra condition needs a ruling.
const ANNIHILATOR = /^Whenever this creature attacks, defending player sacrifices ([1-9]\d?) permanents? of their choice\.$/;

/** Puts its own triggers on the stack, one at a time, when it knows how to carry them out. */
function triggered(view: GameView, seat: Seat, moment: Moment): Action | null {
  for (const trigger of triggers(view, moment)) {
    if (trigger.controller !== seat || usedThisTurn(view, seat, trigger.cardId, trigger.text)) continue;
    if (moment === "attack" && ANNIHILATOR.test(trigger.text)) {
      if (!view.cards[trigger.cardId].attacking || battlefield(view).some((card) => interferes(view, card))) continue;
      return { type: "activate", card: trigger.cardId, text: trigger.text, free: true };
    }
    const def = defOf(view, view.cards[trigger.cardId]);
    const best = def && bestModes(view, seat, trigger.effect, { cardId: trigger.cardId, def, targets: [], player: trigger.player });
    if (specialText(trigger.effect)?.how === "regrow") return { type: "activate", card: trigger.cardId, text: trigger.text, free: true };
    if (!best || best.modes.some((mode) => mode.unknown.length > 0) || (best.worth <= 0 && trigger.effect.includes("you may"))) continue;
    return { type: "activate", card: trigger.cardId, text: trigger.text, targets: best.targets, free: true };
  }
  return null;
}

export interface Play {
  readonly action: Action;
  readonly cost: number;
  readonly worth: number;
  /** Higher goes first among the plays that fit together. */
  readonly rank: number;
}

function mainAction(view: GameView, seat: Seat, rng: () => number, skill: BotSkill): Action | null {
  const sources = manaSources(view, seat);
  const land = chooseLand(view, seat, manaCapacity(view.players[seat].mana, sources));
  if (land) return land;
  return plannedSpells(view, seat, skill === "easy" ? () => rng() * 4 : undefined, sources)[0]?.action ?? activation(view, seat, sources, skill);
}

/** The spells to cast with this turn's mana, in order. */
export function plannedSpells(view: GameView, seat: Seat, wobble: () => number = () => 0, sources = manaSources(view, seat)): Play[] {
  const me = view.players[seat];
  const capacity = manaCapacity(me.mana, sources);
  const plays = [...me.hand, ...me.command, ...permitted(view, seat)].flatMap((id) => castPlay(view, seat, view.cards[id], sources, capacity) ?? []);
  return bestSet(plays.map((play) => ({ ...play, worth: play.worth + wobble() })), capacity).sort((a, b) => b.rank - a.rank);
}

/** The most valuable plays that fit in this turn's mana together. */
function bestSet(plays: readonly Play[], mana: number): Play[] {
  let sets: { worth: number; plays: Play[] }[] = Array.from({ length: mana + 1 }, () => ({ worth: 0, plays: [] }));
  for (const play of plays.slice(0, 14)) {
    sets = sets.map((set, budget) => {
      const before = play.cost <= budget ? sets[budget - play.cost] : null;
      return before && before.worth + play.worth > set.worth ? { worth: before.worth + play.worth, plays: [...before.plays, play] } : set;
    });
  }
  return sets[mana].plays;
}

/** Weigh the cards or life spent in addition to mana, remembering which choice to send. */
function paymentsFor(view: GameView, seat: Seat, card: TableCard, face: CardFace, extraCost: ReturnType<typeof additionalCost>, max: number, capacity: number) {
  const me = view.players[seat];
  const options: { x: number; life: number; loss: number; paymentCard?: CardId; payLife?: boolean }[] = [];
  const lifeWorth = (n: number) => n * (me.life - n <= 8 ? 0.8 : 0.25);
  if (extraCost?.sacrifice) for (const id of sacrificeable(view, seat, extraCost.sacrifice)) {
    const victim = view.cards[id];
    const x = faceInfo(face).text.includes("the sacrificed creature's power") ? effectivePT(view, victim)?.power : max;
    if (x == null || x < 0) continue;
    options.push({ x, life: 0, paymentCard: id, loss: cardWorth(view, victim) + (victim.tapped ? 0 : 0.1) });
  }
  if (extraCost?.discard) {
    const [id] = worstCards(view, me.hand.filter((other) => other !== card.id).map((other) => view.cards[other]), 1);
    if (id) options.push({ x: max, life: 0, paymentCard: id, loss: isType(view, view.cards[id], "land") && capacity >= 5 ? 0.4 : 1.6 });
    const life = extraCost.alternative;
    if (life) options.push({ x: max, life, payLife: true, loss: lifeWorth(life) });
  }
  if (extraCost?.life === "x" && !max && faceInfo(face).text.includes("get -x/-x")) {
    // Only a change in which creatures die can justify paying more life.
    const sizes = battlefield(view).flatMap((c) => !c.phasedOut && isType(view, c, "creature") ? [(effectivePT(view, c)?.toughness ?? 0) - (hasKeyword(view, c, "indestructible") ? 0 : c.damage)] : []);
    for (const x of new Set(sizes)) if (x > 0 && x < me.life) options.push({ x, life: x, loss: lifeWorth(x) });
  } else if (!extraCost || extraCost.life) {
    const life = extraCost?.life === "x" ? max : Number(extraCost?.life ?? 0);
    options.push({ x: max, life, loss: lifeWorth(life) });
  }
  return options;
}

export function castPlay(view: GameView, seat: Seat, card: TableCard, sources: readonly ManaSource[], capacity: number): Play | null {
  const def = defOf(view, card);
  if (!def) return null;
  let best: Play | null = null;
  for (const index of castableFaces(view, card)) {
    const text = costText(view, card, index);
    if (!text) continue;
    const face = def.faces[index];
    const extraCost = additionalCost(face);
    if (extraCost === null) continue;
    const alternative = commanderFree(view, card, index);
    const free = alternative || permitFor(view, seat, card)?.free === true;
    const base = alternative ? parseCost("") : castCost(view, card, index)!;
    const xs = free ? 0 : [...text.matchAll(/\{X\}/g)].length;
    const max = xs ? Math.floor((capacity - costSize(base)) / xs) : 0;
    if (xs && max < 1) continue;
    const me = view.players[seat];
    const options = paymentsFor(view, seat, card, face, extraCost, max, capacity);
    for (const { x, life, paymentCard, payLife, loss } of options) {
      let cost = xs ? castCost(view, card, index, x)! : base;
      if (costSize(cost) - cost.pips.filter((pip) => pip.life).length > capacity) continue;
      let value = spellWorth(view, seat, card, def, index, x);
      let kicked = false;
      const extra = kicker(def.faces[index]);
      if (extra && !free) {
        const total = castCost(view, card, index, x, true)!;
        const better = payment(view.players[seat], total, sources) && spellWorth(view, seat, card, def, index, x, true);
        if (better && (!value || better.worth > value.worth)) {
          value = better;
          cost = total;
          kicked = true;
        }
      }
      if (!value || value.worth - loss <= 0.5 || (best && value.worth - loss <= best.worth)) continue;
      const paid = payment(me, cost, reserving(sources, paymentCard));
      if (!paid || (paid.life + life > 0 && paid.life + life >= me.life - 2)) continue;
      const spare = /(?:^|\n)bargain\b/.test(faceInfo(face).text) ? sacrificeable(view, seat, BARGAIN).find((id) => id !== paymentCard && !paid.taps.some((tap) => tap.card === id) && cardWorth(view, view.cards[id]) < 1) : undefined;
      best = {
        cost: Math.min(capacity, costSize(cost)), worth: value.worth - loss, rank: value.rank,
        action: { type: "cast", card: card.id, face: index, ...(value.targets.length && { targets: value.targets }), ...((xs || extraCost?.life === "x") && { x }), ...(alternative && { free: true }), ...(paymentCard && { paymentCard }), ...(payLife && { payLife }), ...(kicked && { kicked }), ...(spare && { bargain: spare }) } as Action,
      };
    }
  }
  return best;
}

function spellWorth(view: GameView, seat: Seat, card: TableCard, def: CardDef, index: number, x: number, kicked = false): { worth: number; rank: number; targets: TargetRef[] } | null {
  const me = view.players[seat];
  const face = def.faces[index];
  const info = faceInfo(face, def);
  const source: Source = { cardId: card.id, def, targets: [] };
  const mana = me.battlefield.filter((id) => manaAbilities(faceOf(view, view.cards[id])).length > 0 || isType(view, view.cards[id], "land")).length;
  if (info.types.has("instant") || info.types.has("sorcery")) {
    if (info.lines.includes("spree")) return null;
    const whole = specialOf(view, { defId: def.id, face: index, text: "" });
    if (whole?.how === "extraTurn") return whole.opponent ? null : { worth: 10, rank: 9, targets: whole.target ? [{ kind: "seat", seat }] : [] };
    if (whole?.how === "inspect") {
      const foe = mainOpponent(view, seat);
      return foe === null || !view.players[foe].handCount || me.life <= whole.life + 2 ? null : { worth: 2.5, rank: 9, targets: [{ kind: "seat", seat: foe }] };
    }
    if (whole?.how === "regrow") return { worth: whole.to === "hand" ? 2 : 4, rank: 8, targets: [] };
    if (whole?.how === "castFound") return { worth: 6, rank: 9, targets: [] };
    if (whole?.how === "revive") {
      const costs = new Set(choicesFor(view, { seat, kind: "choose", how: "revive", what: whole.what, amount: x, cardId: null }).map((id) => costOf(view, id)));
      return { worth: sum([...costs]) * 1.2, rank: 9, targets: [] };
    }
    const text = effectText(def, index, "resolve", kicked);
    if (text === FIGHT) {
      if (battlefield(view).some((c) => interferes(view, c))) return null;
      const creature = parseFilter("creature")!;
      const mine = candidates(view, seat, creature, "own");
      for (const foe of candidates(view, seat, creature, "foe")) {
        if (hasKeyword(view, foe, "indestructible")) continue;
        for (const own of mine) {
          const damage = fightDamage(view, seat, own, foe);
          if (!damage || damage[1] + foe.damage < (effectivePT(view, foe)?.toughness ?? Infinity)) continue;
          if (damage[0] + own.damage >= (effectivePT(view, own)?.toughness ?? 0) && !hasKeyword(view, own, "indestructible")) continue;
          return { worth: cardWorth(view, foe), rank: 8, targets: [own, foe].map((c) => ({ kind: "card", id: c.id })) };
        }
      }
      return null;
    }
    let best = bestModes(view, seat, text, source, x);
    if (best?.targets.length && text.includes("equal to")) best = bestModes(view, seat, text, { ...source, targets: best.targets }, x);
    if (best?.modes.some((mode) => mode.effects.some((effect) => (effect.kind === "grant" || effect.kind === "pump") && effect.keywords?.some((word) => word === "hexproof" || word === "indestructible")))) return null;
    if (!best) return null;
    const ramp = best.modes.some((mode) => mode.effects.some((e) => e.kind === "search" && e.to === "battlefield"));
    return { worth: best.worth + (ramp && mana < 7 ? 3 : 0), rank: ramp ? 10 : best.worth >= 100 ? 20 : best.targets.length ? 8 : 5, targets: best.targets };
  }
  if (info.types.has("legendary") && me.battlefield.some((id) => faceOf(view, view.cards[id]).name === face.name)) return null;
  if (info.types.has("aura") && !info.types.has("creature")) {
    const host = auraHost(view, seat, face, info.text);
    return host && { worth: host.worth, rank: 7, targets: [{ kind: "card", id: host.card.id }] };
  }
  const entering = bestModes(view, seat, effectText(def, index, kicked && kicker(face)?.moment === "cast" ? "cast" : "enters", kicked), source, x);
  let worth = def.cmc * 1.2 + 1 + x + (card.isCommander ? 2 : 0) + Math.max(-3, entering?.worth ?? 0);
  if (info.types.has("creature") && !Number(face.toughness) && x === 0 && Number(face.toughness) === 0 && !/enters with/.test(info.text)) worth -= 10;
  const ramp = manaAbilities(face).length > 0 || reductions(face).some((rule) => rule.filter);
  if (ramp) worth += mana < 6 ? 4 : -1;
  if (info.types.has("planeswalker")) worth += 2;
  return { worth, rank: ramp && mana < 6 ? 10 : info.keywords.has("haste") ? 7 : 6, targets: [] };
}

function auraHost(view: GameView, seat: Seat, face: CardFace, text: string): { card: TableCard; worth: number } | null {
  const enchant = text.match(/(?:^|\n)enchant ([^\n]+)/)?.[1];
  const filter = enchant ? parseFilter(enchant) : null;
  if (!filter) return null;
  const boost = faceInfo(face).attached;
  const harmful = text.includes("you control enchanted creature.") || (boost ? boost.cantAttack || boost.cantBlock || boost.staysTapped || boost.power + boost.toughness < 0 || (boost.base !== null && boost.base[0] <= 1) : false);
  const shackled = (card: TableCard) => battlefield(view).some((other) => other.attachedTo === card.id && infoOf(view, other).attached?.cantAttack);
  const card = candidates(view, seat, filter, harmful ? "foe" : "own").find((c) => !harmful || !shackled(c));
  if (!card) return null;
  const gain = boost ? (boost.power + boost.toughness) * 0.6 + boost.keywords.length : 1;
  return { card, worth: harmful ? cardWorth(view, card) * 0.9 : gain };
}

/* ---------- lands and abilities ---------- */

export const unitsMask = (face: CardFace, def?: CardDef): number => manaAbilities(face, def?.producedMana).reduce((mask, option) => option.units.reduce((m, unit) => m | unit, mask), 0);

function landWorth(view: GameView, seat: Seat, card: TableCard, faceIndex?: number): number {
  const me = view.players[seat];
  const def = defOf(view, card);
  const face = def?.faces[faceIndex ?? card.face];
  if (!face) return 0;
  const mask = unitsMask(face, def);
  let worth = mask ? 1 : 0.2;
  for (let bit = 1; bit <= 32; bit <<= 1) {
    if (!(mask & bit)) continue;
    let need = 0;
    for (const id of [...me.hand, ...me.command]) {
      const cost = defOf(view, view.cards[id])?.faces[0].manaCost;
      if (cost) need = Math.max(need, parseCost(cost).pips.filter((pip) => pip.mask === bit).length);
    }
    const have = me.battlefield.filter((id) => unitsMask(faceOf(view, view.cards[id]), defOf(view, view.cards[id])) & bit).length;
    worth += need > have ? 3 : need > 0 ? 0.5 / (have + 1) : 0.1;
  }
  return worth;
}

export function chooseLand(view: GameView, seat: Seat, capacity: number): Extract<Action, { type: "playLand" }> | null {
  const me = view.players[seat];
  if (me.landsPlayed >= landRules(view, seat).drops) return null;
  const costs = [...me.hand, ...me.command].map((id) => view.cards[id]).filter((card) => !isType(view, card, "land")).map((card) => (defOf(view, card)?.cmc ?? 0) + commanderTax(card));
  const wantsUntapped = costs.includes(capacity + 1);
  let best: { card: CardId; face: number; worth: number } | null = null;
  for (const id of [...me.hand, ...permitted(view, seat)]) {
    const card = view.cards[id];
    const def = defOf(view, card);
    if (!def) continue;
    def.faces.forEach((face, index) => {
      if (!isLandFace(face)) return;
      if (onArrival(view, card)?.how === "returnLand" && !me.battlefield.some((other) => !view.cards[other].phasedOut && isType(view, view.cards[other], "land"))) return;
      // A land on the back of a spell is the last choice.
      const worth = landWorth(view, seat, card, index) + (entersTappedNow(face, view, seat) ? (wantsUntapped ? -2.5 : 0.8) : 0) - (index > 0 || def.faces.length > 1 ? 2 : 0);
      if (!best || worth > best.worth) best = { card: id, face: index, worth };
    });
  }
  const chosen = best as { card: CardId; face: number } | null;
  return chosen && { type: "playLand", card: chosen.card, face: chosen.face };
}

/** Planeswalkers, equipment and other activated abilities, once each per turn. */
export function activation(view: GameView, seat: Seat, sources: readonly ManaSource[], skill: BotSkill = "normal"): Action | null {
  const me = view.players[seat];
  let best: { action: Action; worth: number } | null = null;
  const offer = (action: Action, worth: number) => { if (worth > 0.5 && (!best || worth > best.worth)) best = { action, worth }; };
  for (const id of me.battlefield) {
    const card = view.cards[id];
    const def = defOf(view, card);
    if (!def || card.faceDown || card.phasedOut) continue;
    const info = infoOf(view, card);
    if (usedThisTurn(view, seat, id)) continue;
    info.printed.forEach((text, i) => {
      const equip = text.match(/^Equip ((?:\{[^}]+\})+)$/);
      if (equip) {
        const hosts = candidates(view, seat, parseFilter("creature")!, "own");
        const haste = info.attached?.keywords.includes("haste") && view.phase === "main1";
        const ready = haste && hosts.find((c) => isSick(view, c) && !c.tapped && !restrictions(view, c).cantAttack);
        const host = ready || (!card.attachedTo && hosts.find((c) => cannotAttack(view, c) === null));
        if (host && payment(me, parseCost(equip[1]), sources)) offer({ type: "activate", card: id, text, targets: [{ kind: "card", id: host.id }] }, 2);
        return;
      }
      const outlast = outlastCost(text);
      if (outlast) {
        if (!card.tapped && !isSick(view, card) && payment(me, parseCost(outlast), sources.filter((s) => s.card !== id))
            && (view.phase === "main2" || !chooseAttacks(view, seat, skill).some((a) => a.card === id))) offer({ type: "activate", card: id, text }, 1);
        return;
      }
      const cost = text.match(/^([^:"]+): /)?.[1];
      if (!cost || /: add |activate only if/.test(info.lines[i]) || (view.resolved && view.resolved.cardId === id && view.resolved.text === text)) return;
      const loyalty = cost.match(/^\[?([+−-]?)(\d+)\]?$/);
      const parts = cost.split(", ");
      const fetches = /search your library/i.test(text);
      const draw = /: draw (?:a|two) cards?\.$/.test(info.lines[i]);
      const trade = draw && me.libraryCount > 2 && (me.handCount < 3 || sources.length >= 6);
      const cheapParts = parts.every((part) => {
        if (/^(?:\{[^}]+\})+$/.test(part)) return true;
        if (/^Sacrifice this /.test(part)) return fetches || card.isToken || trade;
        if (/^Pay 1 life$/.test(part)) return fetches && me.life > 5;
        if (/^Remove (?:a|one) [a-z+\d/-]+ counter from this /i.test(part)) {
          const remove = activationCost(text, faceOf(view, card).name, 0).counters;
          return !!remove && (card.counters[counterName(remove.name)] ?? 0) >= remove.n && (remove.name !== "+1/+1" || (effectivePT(view, card)?.toughness ?? 0) > card.damage + 1);
        }
        return false;
      });
      if (loyalty ? loyalty[1] !== "+" && Number(loyalty[2]) > (card.counters.Loyalty ?? 0) : !cheapParts) return;
      if (parts.includes("{T}") && (card.tapped || (isType(view, card, "creature") && card.sinceTurn >= view.turn && !hasKeyword(view, card, "haste")))) return;
      const value = bestModes(view, seat, abilityEffect(text, def), { cardId: id, def, targets: [] });
      // An ability it can only half carry out would be cheating.
      if (!value || value.modes.some((mode) => mode.unknown.length > 0)) return;
      // A tap ability that only builds the next turn's board can wait until
      // after combat. Give a profitable attack (including commander damage)
      // priority, then use the ability in main two if we stayed home.
      if (view.phase === "main1" && parts.includes("{T}") && isType(view, card, "creature")
          && !hasKeyword(view, card, "vigilance") && value.modes.every((mode) => mode.effects.every((effect) =>
            effect.kind === "token" && effect.token.power !== undefined && !/\bhaste\b/i.test(effect.token.text)))
          && chooseAttacks(view, seat, skill).some((a) => a.card === id)) return;
      if (!card.tapped && abilityEffect(text, def) === "untap ~.") return;
      const mana = parts.filter((part) => /^(?:\{[^TQ}]+\})+$/.test(part)).join("");
      if (mana && (mana.includes("{X}") || !payment(me, parseCost(mana), parts.includes("{T}") || cost.includes("Sacrifice") ? sources.filter((s) => s.card !== id) : sources))) return;
      const loyaltyWorth = loyalty ? (loyalty[1] === "+" ? 1 : -Number(loyalty[2]) * 0.4) : 0;
      offer({ type: "activate", card: id, text, ...(value.targets.length && { targets: value.targets }) } as Action, value.worth + loyaltyWorth);
    });
  }
  // Once our ordinary plays are exhausted, trade a surplus land or a
  // spell still far out of reach for a fresh draw.
  if (!best && me.libraryCount > 1) for (const id of me.hand) {
    const card = view.cards[id];
    const info = infoOf(view, card);
    if (!info.text.includes("cycling ")) continue;
    const find = info.printed.find((line) => landcycling(line));
    if (find && view.searching === null && !me.hand.some((other) => other !== id && isType(view, view.cards[other], "land"))
        && me.battlefield.filter((other) => isType(view, view.cards[other], "land")).length < 5
        && payment(me, parseCost(landcycling(find)!.cost), sources)) return { type: "activate", card: id, text: find };
    const text = info.printed.find((line) => cyclingCost(line));
    if (!text) continue;
    const lands = me.battlefield.filter((other) => isType(view, view.cards[other], "land")).length;
    if (info.types.has("land") ? lands < 5 : (defOf(view, card)?.cmc ?? 0) <= lands + 1) continue;
    if (payment(me, parseCost(cyclingCost(text)!), sources)) return { type: "activate", card: id, text };
  }
  return (best as { action: Action } | null)?.action ?? null;
}

/* ---------- responses ---------- */

/** Only spend a trick when its keywords can prevent an actual loss. */
export function protect(view: GameView, seat: Seat): Action | null {
  const top = view.stack.at(-1);
  if (top && groupOf(view, seat).includes(top.controller)) return null;
  const me = view.players[seat];
  const tricks = me.hand.map((id) => view.cards[id]).filter((card) => /hexproof|indestructible/.test(infoOf(view, card).text) && instantSpeed(view, card, 0));
  if (!tricks.length) return null;
  const risks = new Map<TableCard, { targeted: boolean; destroys: boolean }>();
  if (top) {
    const spell = top.kind === "spell" && cardAt(view, top.cardId);
    if (!spell || spell.faceDown || hasKeyword(view, spell, "split second")) return null;
    const def = defOf(view, spell)!;
    const effects = effectsNow(def, "resolve", { seat: top.controller, table: view, cardId: spell.id, face: spell.face, targets: top.targets, x: top.x, kicked: top.kicked }).modes[0].effects;
    for (const e of effects) {
      if (e.kind !== "destroy" && e.kind !== "exile" && e.kind !== "damage" && e.kind !== "steal" && e.kind !== "bounce") continue;
      for (const id of me.battlefield) {
        const card = view.cards[id];
        if (!e.what || card.phasedOut || !matchesFilter(view, top.controller, card, e.what)) continue;
        if (!e.all && (protectedFrom(view, card, spell) || !top.targets.some((t) => t.kind === "card" && t.id === id) || !targetable(view, top.controller, card))) continue;
        const destroys = e.kind === "destroy" || e.kind === "damage";
        if (destroys && hasKeyword(view, card, "indestructible")) continue;
        if (e.kind === "damage" && (effectivePT(view, card)?.toughness ?? 999) > card.damage + e.n) continue;
        risks.set(card, { targeted: !e.all, destroys });
      }
    }
  } else {
    const combat = previewCombat(view);
    for (const id of combat.deaths) {
      const card = view.cards[id];
      if (card.controller !== seat || !isType(view, card, "creature")) continue;
      if (!combat.damageToCards.some((hit) => hit.card === id && hit.counters)) risks.set(card, { targeted: false, destroys: true });
    }
  }
  if (!risks.size) return null;
  for (const card of tricks) {
    const def = defOf(view, card)!;
    const [mode, other] = parseEffects(effectText(def, 0, "resolve")).modes;
    const [e] = mode.effects;
    if (other || mode.effects.length !== 1 || mode.unknown.length || mode.conditional.length || additionalCost(def.faces[0]) !== undefined) continue;
    if ((e.kind !== "grant" && e.kind !== "pump") || !e.what || !e.keywords) continue;
    // A larger blocker can be assigned more trample damage. Replay the block at its new size.
    const survives = (victim: TableCard) => {
      if (top || e.kind !== "pump" || e.toughness <= 0) return false;
      const pumped = { ...victim, pumpP: victim.pumpP + e.power, pumpT: victim.pumpT + e.toughness };
      return !previewCombat({ ...view, cards: { ...view.cards, [victim.id]: pumped } }).deaths.includes(victim.id);
    };
    const saved = [...risks].filter(([victim, { targeted, destroys }]) =>
      matchesFilter(view, seat, victim, e.what!) && (e.on === "all" || (targetable(view, seat, victim) && !protectedFrom(view, victim, card)))
      && ((targeted && e.keywords!.includes("hexproof")) || (destroys && e.keywords!.includes("indestructible"))
        || survives(victim)))
      .map(([victim]) => victim).sort((a, b) => cardWorth(view, b) - cardWorth(view, a));
    const value = sum(saved.slice(0, e.on === "all" ? undefined : 1).map((c) => cardWorth(view, c)));
    if (value < 2) continue;
    const cost = castCost(view, card);
    const free = commanderFree(view, card);
    if (free || (cost && payment(me, cost, manaSources(view, seat)))) return { type: "cast", card: card.id, ...(free && { free }), ...(e.on === "target" && { targets: [{ kind: "card" as const, id: saved[0].id }] }) };
  }
  return null;
}

export function counterspell(view: GameView, seat: Seat): Action | null {
  const top = view.stack.at(-1);
  if (!top || top.kind !== "spell" || groupOf(view, seat).includes(top.controller)) return null;
  const spell = cardAt(view, top.cardId);
  if (!spell || spell.faceDown || infoOf(view, spell).text.includes("can't be countered") || hasKeyword(view, spell, "split second")) return null;
  for (const id of view.players[seat].hand) {
    const card = view.cards[id];
    if (!infoOf(view, card).text.includes("counter target") || !instantSpeed(view, card, 0)) continue;
    const def = defOf(view, card)!;
    const text = effectText(def, 0, "resolve");
    const variable = text.includes("unless its controller pays {x}") && def.faces[0].manaCost.includes("{X}");
    const x = variable ? manaCapacity(view.players[top.controller].mana, manaSources(view, top.controller)) + 1 : 0;
    const [mode, other] = parseEffects(text, x).modes;
    const [effect, ...riders] = mode.effects;
    if (other || mode.unknown.length || mode.conditional.length || additionalCost(def.faces[0]) !== undefined || effect?.kind !== "counterSpell" || !matchesFilter(view, seat, spell, effect.what, undefined, true)) continue;
    if (effect.nextMainMana && defOf(view, spell)?.faces.length !== 1) continue;
    if (effect.tax !== undefined && payment(view.players[top.controller], parseCost(`{${effect.tax}}`), manaSources(view, top.controller))) continue;
    const cost = castCost(view, card, 0, x);
    const free = !variable && commanderFree(view, card);
    if (!free && !(cost && payment(view.players[seat], cost, manaSources(view, seat)))) continue;
    const incoming = defOf(view, spell)!;
    const actual = top.targets.length && effectText(incoming, spell.face, "resolve", top.kicked);
    const threat = actual ? bestModes(view, top.controller, actual, { cardId: spell.id, def: incoming, targets: top.targets }, top.x)
      : spellWorth(view, top.controller, spell, incoming, spell.face, top.x ?? 0, top.kicked);
    const protecting = top.targets.some((t) => t.kind === "stack" && view.stack.some((item) => item.id === t.id && item.controller === seat));
    const worth = Math.max(threat?.worth ?? 0, costOf(view, spell.id) + (top.x ?? 0), protecting ? 6 : 0);
    const price = sum(riders.map((e) => "who" in e && e.who === "controller" && "n" in e ? e.n : 0));
    if (worth >= 3 + price) return { type: "cast", card: id, ...(free && { free }), ...(variable && { x }), targets: [{ kind: "stack", id: top.id }] };
  }
  return null;
}

/* ---------- combat ---------- */

type Duel = (attacker: TableCard, blocker: TableCard) => { attackerDies: boolean; blockerDies: boolean };

/** One attacker against one blocker, worked out by the same code that deals the real damage. */
export function duels(view: GameView): Duel {
  const cache = new Map<string, { attackerDies: boolean; blockerDies: boolean }>();
  const signature = (card: TableCard) => (card.attachedTo === null && !card.isCommander ? `${card.defId}/${JSON.stringify(card.counters)}/${card.pumpP}/${card.pumpT}/${card.damage}/${card.controller}/${card.blank ?? ""}/${card.gains ?? ""}` : card.id);
  // Attached cards make otherwise equal creatures differ.
  const hosts = new Set(battlefield(view).flatMap((card) => card.attachedTo ?? []));
  const key = (card: TableCard) => (hosts.has(card.id) ? card.id : signature(card));
  return (attacker, blocker) => {
    const pair = `${key(attacker)}|${key(blocker)}`;
    let result = cache.get(pair);
    if (!result) {
      const { deaths } = previewCombat(view, { attacks: [{ card: attacker.id, target: { kind: "seat", seat: blocker.controller } }], blocks: [{ blocker: blocker.id, attacker: attacker.id }] });
      cache.set(pair, (result = { attackerDies: deaths.includes(attacker.id), blockerDies: deaths.includes(blocker.id) }));
    }
    return result;
  };
}

export const powerOf = (view: GameView, card: TableCard): number => {
  const power = Math.max(0, effectivePT(view, card)?.[restrictions(view, card).toughnessDamage ? "toughness" : "power"] ?? 0);
  return hasKeyword(view, card, "double strike") ? power * 2 : power;
};

export const creaturesOf = (view: GameView, seats: readonly Seat[]): TableCard[] =>
  seats.flatMap((other) => view.players[other].battlefield.map((id) => view.cards[id])).filter((card) => isType(view, card, "creature") && !card.phasedOut);

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** Damage left when the defender blocks the hardest hitters. */
function damageThrough(powers: readonly number[], blockers: number): number {
  return sum([...powers].sort((a, b) => b - a).slice(blockers));
}

/** What gets through when blockers stand in the way of the hardest hitters they can stop. */
function unstopped(powers: readonly number[], blockers: number, stops: (attacker: number, blocker: number) => boolean): number {
  const free = new Set(Array.from({ length: blockers }, (_, i) => i));
  let total = 0;
  powers.forEach((power, i) => {
    for (const b of free) if (stops(i, b)) { free.delete(b); return; }
    total += power;
  });
  return total;
}

/**
 * Tries groups of attackers, the safest first, against the blocks that hurt most (each blocker once),
 * and weighs the damage that gets through against losses and the swing back at whoever stays home.
 */
export function chooseAttacks(view: GameView, seat: Seat, skill: BotSkill): { card: CardId; target: AttackTarget }[] {
  const ready = creaturesOf(view, [seat]).filter((card) => powerOf(view, card) > 0 && cannotAttack(view, card) === null);
  if (ready.length === 0) return [];
  const duel = duels(view);
  const remaining = (card: TableCard, defender: Seat) => card.isCommander && !card.faceDown && view.rules.commanderDamage > 0
    ? view.rules.commanderDamage - (view.players[defender].commanderDamage[commanderKey(view, card)] ?? 0) : Infinity;
  const byPower = (a: TableCard, b: TableCard) => powerOf(view, b) - powerOf(view, a);
  const own = creaturesOf(view, groupOf(view, seat)).filter((card) => !card.tapped);
  const { life: myLife } = view.players[seat];
  const swings = livingOpponents(view, seat).map((other) => {
    const enemies = creaturesOf(view, [other]).filter((card) => !restrictions(view, card).cantAttack);
    // Reserve blockers for a lethal commander even if another creature is larger.
    const threats = enemies.map((card) => {
      const power = powerOf(view, card);
      return { card, damage: power >= remaining(card, seat) ? Math.max(myLife, power) : power };
    }).sort((a, b) => b.damage - a.damage);
    const powers = threats.map((threat) => threat.damage);
    const stops = threats.map(({ card }) => new Set(own.filter((blocker) => canBlock(view, blocker, card))));
    return { powers, stops };
  });
  /** Damage the worst opponent deals back while these are away. */
  const swingBack = (away: ReadonlySet<TableCard>) => {
    const home = own.filter((card) => !away.has(card) || hasKeyword(view, card, "vigilance"));
    return Math.max(0, ...swings.map(({ powers, stops }) => unstopped(powers, home.length, (i, b) => stops[i].has(home[b]))));
  };
  const calm = swingBack(new Set());

  let best: { score: number; attackers: TableCard[]; opponent: Seat } | null = null;
  for (const opponent of livingOpponents(view, seat)) {
    if (isProtected(view, opponent)) continue; // no damage gets through
    const { life } = view.players[opponent];
    const value = ATTACK * (skill === "easy" ? 0.4 : 1);
    const hurt = hurtWorth(view, seat, opponent, value);
    const blockers = creaturesOf(view, groupOf(view, opponent).filter((s) => !view.players[s].eliminated)).filter((card) => !card.tapped);
    const lines = [...ready].sort(byPower).map((card) => {
      const need = minBlockers(view, card);
      const power = powerOf(view, card);
      const clock = remaining(card, opponent);
      const damageWorth = Math.max(hurt, value / Math.max(3, clock));
      const able = blockers.filter((blocker) => canBlock(view, blocker, card));
      const trample = hasKeyword(view, card, "trample");
      const blocks = able.length < need ? [] : able.map((blocker) => {
        const { attackerDies, blockerDies } = duel(card, blocker);
        const stopped = trample ? Math.min(power, Math.max(0, effectivePT(view, blocker)?.toughness ?? 0)) : power;
        return { blocker, stopped, swing: (attackerDies ? cardWorth(view, card) : 0) - (blockerDies ? cardWorth(view, blocker) : 0) };
      });
      // A profitable attack trigger can justify attacking even into a blocker.
      const what = attackingFromHand(view, card);
      const options = what ? choicesFor(view, { kind: "choose", how: "attacking", seat, cardId: card.id, what }) : [];
      const sacrifices = infoOf(view, card).triggers.find((t) => t.moment === "attack" && ANNIHILATOR.test(t.text))?.text.match(ANNIHILATOR);
      const reward = sacrifices ? Math.min(Number(sacrifices[1]), view.players[opponent].battlefield.length) * 1.5
        : Math.max(0, ...options.map((id) => cardWorth(view, view.cards[id])));
      return { card, need, power, blocks, reward, damageWorth, risk: Math.max(0, ...blocks.map((b) => b.swing + b.stopped * damageWorth)) - reward };
    });
    const contested = lines.filter((line) => line.blocks.length > 0);
    if (lines.some((line) => !line.blocks.length && line.power >= remaining(line.card, opponent))
        || sum(lines.map((line) => line.power)) - sum(contested.map((line) => line.power)) + damageThrough(contested.map((line) => line.power), blockers.length) >= life) {
      return assignTargets(view, seat, ready, opponent, true);
    }
    lines.sort((a, b) => a.risk - b.risk);
    const pairs = lines.flatMap((line, index) => line.blocks.map((b) => ({ ...b, line, index, gain: b.swing + b.stopped * line.damageWorth }))).filter((pair) => pair.gain > 0).sort((a, b) => b.gain - a.gain);
    const bonus = opponent === mainOpponent(view, seat) ? 5 : 0;
    for (let count = 1; count <= lines.length; count++) {
      const busy = new Set<TableCard>();
      const stopped = new Set<number>();
      let score = sum(lines.slice(0, count).map((line) => line.power * line.damageWorth + line.reward));
      for (const pair of pairs) {
        if (pair.index >= count || stopped.has(pair.index) || busy.has(pair.blocker)) continue;
        const helpers = pair.line.need > 1 ? pair.line.blocks.filter((b) => b.blocker !== pair.blocker && !busy.has(b.blocker)).slice(0, pair.line.need - 1) : [];
        if (helpers.length < pair.line.need - 1) continue;
        for (const { blocker } of [pair, ...helpers]) busy.add(blocker);
        stopped.add(pair.index);
        score -= pair.gain;
      }
      const attackers = lines.slice(0, count).map((line) => line.card);
      const back = swingBack(new Set(attackers));
      if (back >= myLife && back > calm) continue;
      score -= ((back - calm) * ATTACK) / Math.max(3, myLife);
      if (score > 0 && score + bonus > (best?.score ?? 0)) best = { score: score + bonus, attackers, opponent };
    }
  }
  return best ? assignTargets(view, seat, best.attackers, best.opponent, false) : [];
}

/** Sends just enough attackers at planeswalkers and the rest at the player. */
function assignTargets(view: GameView, seat: Seat, attackers: readonly TableCard[], opponent: Seat, lethal: boolean): { card: CardId; target: AttackTarget }[] {
  const left = [...attackers].sort((a, b) => powerOf(view, a) - powerOf(view, b));
  const out: { card: CardId; target: AttackTarget }[] = [];
  if (!lethal) {
    for (const target of attackTargets(view, seat)) {
      if (target.kind !== "card" || defenderOf(view, target) !== opponent) continue;
      let need = view.cards[target.id].counters.Loyalty ?? view.cards[target.id].counters.Defense ?? 0;
      if (need > sum(left.map((card) => powerOf(view, card)))) continue;
      while (need > 0) {
        const card = left.find((c) => powerOf(view, c) >= need) ?? left.pop()!;
        if (left.includes(card)) left.splice(left.indexOf(card), 1);
        need -= powerOf(view, card);
        out.push({ card: card.id, target });
      }
    }
  }
  return [...out, ...left.map((card) => ({ card: card.id, target: { kind: "seat" as const, seat: opponent } }))];
}

export function chooseBlocks(view: GameView, seat: Seat): { blocker: CardId; attacker: CardId }[] {
  const team = groupOf(view, seat);
  const attackers = battlefield(view).filter((card) => card.attacking && team.includes(defenderOf(view, card.attacking) ?? -1)).sort((a, b) => cardWorth(view, b) - cardWorth(view, a));
  const free = creaturesOf(view, [seat]).filter((card) => !card.tapped).sort((a, b) => cardWorth(view, a) - cardWorth(view, b));
  const duel = duels(view);
  const blocks: { blocker: CardId; attacker: CardId }[] = [];
  const blocked = new Set<CardId>(attackers.filter((card) => card.blocked).map((card) => card.id));
  const assign = (attacker: TableCard, blockers: readonly TableCard[]) => {
    for (const blocker of blockers) {
      blocks.push({ blocker: blocker.id, attacker: attacker.id });
      free.splice(free.indexOf(blocker), 1);
    }
    blocked.add(attacker.id);
  };
  for (const attacker of attackers) {
    if (blocked.has(attacker.id) || minBlockers(view, attacker) > 1) continue;
    const able = free.filter((b) => canBlock(view, b, attacker)).map((blocker) => ({ blocker, ...duel(attacker, blocker) }));
    const pick = able.find((o) => o.attackerDies && !o.blockerDies)
      ?? able.find((o) => !o.blockerDies && !o.attackerDies)
      ?? able.find((o) => o.attackerDies && cardWorth(view, o.blocker) <= cardWorth(view, attacker));
    if (pick) { assign(attacker, [pick.blocker]); continue; }
    // Two together, when that kills it and costs no more than one of them.
    const pair = able.slice(0, 6).flatMap(({ blocker: a }, i, some) => some.slice(i + 1, 6).map(({ blocker: b }) => [a, b])).find((both) => {
      const plan = { attacks: [{ card: attacker.id, target: attacker.attacking! }], blocks: both.map((b) => ({ blocker: b.id, attacker: attacker.id })) };
      const { deaths } = previewCombat(view, plan);
      return deaths.includes(attacker.id) && sum(both.map((b) => (deaths.includes(b.id) ? cardWorth(view, b) : 0))) <= cardWorth(view, attacker);
    });
    if (pair) assign(attacker, pair);
  }
  // Still dying: throw blockers in front of the hardest hitters.
  const threats = attackers.filter((card) => card.attacking!.kind === "seat").sort((a, b) => powerOf(view, b) - powerOf(view, a));
  for (const attacker of threats) {
    if (blocked.has(attacker.id)) continue;
    const plan = { attacks: threats.map((card) => ({ card: card.id, target: card.attacking! })), blocks };
    if (!wouldLose(view, team, plan)) break;
    const able = free.filter((b) => canBlock(view, b, attacker));
    const count = minBlockers(view, attacker);
    if (able.length >= count) assign(attacker, able.slice(0, count));
  }
  return blocks;
}

function wouldLose(view: GameView, team: readonly Seat[], plan: Parameters<typeof previewCombat>[1]): boolean {
  const { life, poison, commanderDamage } = view.players[team[0]];
  const hits = previewCombat(view, plan).damageToPlayers;
  const byCommander = new Map(Object.entries(commanderDamage));
  for (const hit of hits) if (hit.commander) byCommander.set(hit.commander, (byCommander.get(hit.commander) ?? 0) + hit.amount);
  const { rules } = view;
  return sum(hits.map((hit) => (hit.infect ? 0 : hit.amount))) >= life
    || (rules.poison > 0 && poison + sum(hits.map((hit) => hit.poison)) >= rules.poison)
    || (rules.commanderDamage > 0 && [...byCommander.values()].some((amount) => amount >= rules.commanderDamage));
}
