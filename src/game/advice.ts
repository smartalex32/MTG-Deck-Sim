// Tells a player what the bot would do in their place, and why. The bot makes the choice;
// this file reads the reasons off the same view, so a hint never knows more than its player.
import type { CardFace } from "../cards/types.ts";
import { plural } from "../format.ts";
import {
  activation, advance, aim, bestModes, castPlay, chooseAttacks, chooseBlocks, chooseLand, counterspell, creaturesOf, duels, extraLegend, isKeepable, mulligan, PASS_STEP, plannedSpells, powerOf, protect, resolvedStep, unitsMask, worstCards,
} from "./bot.ts";
import type { Play } from "./bot.ts";
import { canBlock, cannotAttack, currentPlan, defenderOf, defendingSeats, previewCombat } from "./combat.ts";
import type { CombatPreview } from "./combat.ts";
import { abilityEffect, effectText, kicker } from "./effects.ts";
import type { Effect } from "./effects.ts";
import { mulliganBottom, overHandLimit } from "./engine.ts";
import { castableFaces, castCost, costSize, isPlayable, manaAbilities, manaCapacity, manaSources, parseCost, payment } from "./mana.ts";
import { activeSeats, groupOf, livingOpponents } from "./presets.ts";
import { activeHolds, battlefield, defOf, faceOf, publicName } from "./table.ts";
import { entersTappedNow, faceInfo, isLandFace } from "./text.ts";
import type { Action, AttackTarget, CardId, GameView, Seat, TargetRef } from "./types.ts";

export interface Advice {
  readonly title: string;
  readonly why: readonly string[];
  /** Missing when the advice is to wait, or to decide by hand. */
  readonly action?: Action;
}

/* ---------- words ---------- */

const joined = (items: readonly string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** "Forest, 2 × Bear and Elf". */
function listed(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return joined([...counts].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)));
}

const called = (view: GameView, id: CardId, face?: number): string => {
  const card = view.cards[id];
  if (!card) return "a card";
  return card.faceDown ? publicName(view, card) : defOf(view, card)?.faces[face ?? card.face]?.name ?? publicName(view, card);
};
const cardList = (view: GameView, ids: readonly CardId[]) => listed(ids.map((id) => called(view, id)));
const who = (view: GameView, seat: Seat) => view.players[seat].name;
const targetName = (view: GameView, seat: Seat, target: TargetRef): string => {
  if (target.kind === "seat") return target.seat === seat ? "yourself" : who(view, target.seat);
  if (target.kind === "card") return called(view, target.id);
  return view.stack.find((item) => item.id === target.id)?.cardId ? called(view, view.stack.find((item) => item.id === target.id)!.cardId!) : "the top of the stack";
};
const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);

const COLORS: readonly (readonly [symbol: string, name: string])[] = [["W", "white"], ["U", "blue"], ["B", "black"], ["R", "red"], ["G", "green"], ["C", "colorless"]];
const COLOR_BITS = COLORS.map(([symbol, name]) => ({ name, bit: parseCost(`{${symbol}}`).pips[0].mask }));

/** Colors a cost asks for that these sources cannot make. */
const missingColors = (face: CardFace, mask: number): string[] =>
  COLOR_BITS.filter(({ bit }) => parseCost(face.manaCost).pips.some((pip) => pip.mask === bit && !pip.generic && !pip.life) && !(mask & bit)).map(({ name }) => name);

/* ---------- opening hand ---------- */

/** Keep or mulligan, and why. */
export function adviseOpening(view: GameView, seat: Seat): Advice {
  const me = view.players[seat];
  const action = mulligan(view, seat);
  const hand = me.hand.map((id) => view.cards[id]);
  const faces = hand.map((card) => faceOf(view, card));
  const lands = hand.filter((_, i) => isLandFace(faces[i]));
  const spells = hand.filter((_, i) => !isLandFace(faces[i]));
  const early = spells.filter((card) => (defOf(view, card)?.cmc ?? 0) <= 3);
  const size = view.rules.startingHand;
  const why: string[] = [];

  if (action.type === "mulligan") {
    if (lands.length === 0) why.push("There are no lands here, so you could not cast anything.");
    else if (lands.length === 1) why.push("There is only 1 land here. Decks usually need three or four lands in the first turns, and you could wait a long time to draw them.");
    else if (lands.length > 5) why.push(`${lands.length} of these cards are lands. That leaves too little to cast.`);
    else if (lands.length === 5) why.push("5 lands and nothing that costs 3 or less: you would do nothing in the first turns.");
    else why.push(`Only ${lands.length} lands, and ${early.length ? `just ${plural(early.length, "card")} that ${early.length === 1 ? "costs" : "cost"}` : "no cards that cost"} 3 or less. You would probably be stuck early on.`);
    const next = size - mulliganBottom(view, seat) - 1;
    why.push(view.rules.freeMulligan && me.mulligans === 0 ? `This mulligan is free: you draw ${size} new cards and lose nothing.` : `You draw ${size} new cards and keep ${next}. A working hand of ${next} beats a full hand that does nothing.`);
    return { title: "Mulligan this hand", why, action };
  }

  const bottom = action.type === "keep" ? action.bottom : [];
  // An empty hand is only kept when going lower costs too much.
  if (isKeepable([], me.mulligans, hand.length - bottom.length)) why.push("You are already low on cards. Another mulligan costs more than a weak hand does.");
  else if (lands.length === 2) why.push(`2 lands is a little low, but ${early.length} cards that cost 3 or less make up for it.`);
  else if (lands.length === 5) why.push(`5 lands is a lot, but ${cardList(view, early.map((card) => card.id))} ${early.length === 1 ? "gives" : "give"} you something to do early.`);
  else why.push(`${lands.length} lands and ${plural(spells.length, "other card")} is a good mix: enough mana, and enough to spend it on.`);

  const mask = lands.reduce((all, card) => all | unitsMask(faceOf(view, card), defOf(view, card)), 0);
  const stuck = spells.flatMap((card) => { const colors = missingColors(faceOf(view, card), mask); return colors.length ? [{ card, colors }] : []; });
  const ready = early.filter((card) => !stuck.some((other) => other.card === card));
  if (lands.length && ready.length) why.push(`Your lands can pay for ${cardList(view, ready.map((card) => card.id))} in the first turns.`);
  else if (lands.length && spells.length && !early.length) why.push("Nothing here costs 3 or less, so expect a slow start.");
  if (lands.length && stuck.length) why.push(`Watch out: no land here makes ${joined([...new Set(stuck.flatMap(({ colors }) => colors))])}, which you need for ${cardList(view, stuck.map(({ card }) => card.id))}.`);
  if (bottom.length) {
    const extra = bottom.filter((id) => isLandFace(faceOf(view, view.cards[id])));
    const costly = bottom.filter((id) => !extra.includes(id));
    if (extra.length) why.push(`Put back ${cardList(view, extra)}: you have more lands than you need.`);
    if (costly.length) why.push(`Put back ${cardList(view, costly)}: the most expensive cards are the last ones you could cast.`);
  }
  return { title: bottom.length ? `Keep, and put ${cardList(view, bottom)} on the bottom` : "Keep this hand", why, action };
}

/* ---------- the game ---------- */

/** What to do now. Triggers and rules questions are asked by the table itself; see hint.ts. */
export function advise(view: GameView, seat: Seat): Advice {
  const top = view.stack.at(-1);
  if ((top && top.controller !== seat) || (!top && view.combatStep === "damage")) {
    const save = protect(view, seat);
    if (save?.type === "cast") return { title: `Cast ${called(view, save.card)}`, why: ["It can save a permanent you would otherwise lose."], action: save };
  }
  if (top) return adviseStack(view, seat);
  if (view.combatStep === "blockers" && defendingSeats(view).includes(seat) && !view.blocksDone.includes(seat)) return adviseBlocks(view, seat);
  if (!activeSeats(view).includes(seat)) return waitForTurn(view, seat);

  const legend = extraLegend(view, seat);
  if (legend) return { title: `Put one ${called(view, legend)} into the graveyard`, why: ["You may only keep one legendary permanent with the same name."], action: { type: "move", cards: [legend], to: "graveyard" } };

  if (view.phase === "main1" || view.phase === "main2") {
    const sources = manaSources(view, seat);
    const land = chooseLand(view, seat, manaCapacity(view.players[seat].mana, sources));
    if (land) return { ...explainLand(view, seat, land.card, land.face ?? 0), action: land };
    const [play, ...later] = plannedSpells(view, seat);
    if (play) return explainCast(view, seat, play, later);
    const use = activation(view, seat, sources);
    if (use?.type === "activate") return explainAbility(view, seat, use);
  }
  if (view.phase === "combat" && view.combatStep !== null && !battlefield(view).some((card) => card.blocking || (card.attacking && card.controller === seat))) {
    const attacks = chooseAttacks(view, seat, "normal");
    if (attacks.length) return { title: attackTitle(view, attacks), why: attackReasons(view, seat, attacks), action: { type: "declareAttackers", attacks } };
    if (view.combatStep === "attackers") return { title: "Don't attack", why: stayReasons(view, seat), action: { type: "endCombat" } };
  }
  return moveOn(view, seat);
}

/** The best target for a card this player is about to cast, or null when the bot would not cast it. */
export function bestTargets(view: GameView, seat: Seat, id: CardId): { readonly names: string; readonly why: readonly string[] } | null {
  const sources = manaSources(view, seat);
  const card = view.cards[id];
  const play = card && ["hand", "command"].includes(card.zone) ? castPlay(view, seat, card, sources, manaCapacity(view.players[seat].mana, sources)) : null;
  if (play?.action.type !== "cast" || !play.action.targets?.length) return null;
  return { names: joined(play.action.targets.map((target) => targetName(view, seat, target))), why: spellReasons(view, seat, id, play.action.face ?? 0, play.action.x ?? 0, play.action.targets, play.action.kicked) };
}

/** The next thing to do for the card that just resolved, or null when the table's own words say it better. */
export function adviseResolving(view: GameView, seat: Seat): Advice | null {
  const action = resolvedStep(view, seat);
  const item = view.resolved;
  if (!action || !item || action === PASS_STEP) return null;
  const title = stepTitle(view, seat, action);
  const face = view.defs[item.defId]?.faces[item.face];
  return title && face ? { title, why: [`${face.name} says so: “${item.text || face.oracleText}”`], action } : null;
}

function stepTitle(view: GameView, seat: Seat, action: Action): string | null {
  switch (action.type) {
    case "move": {
      const cards = cardList(view, action.cards);
      const from = view.cards[action.cards[0]]?.zone;
      if (action.to === "graveyard") return from === "hand" ? `Discard ${cards}` : `Put ${cards} into the graveyard`;
      if (action.to === "hand") return from === "battlefield" ? `Return ${cards} to its owner's hand` : `Put ${cards} into your hand`;
      if (action.to === "battlefield") return `Put ${cards} onto the battlefield`;
      return action.to === "exile" ? `Exile ${cards}` : null;
    }
    case "draw": return `Draw ${plural(action.count, "card")}`;
    case "life": return action.seat === seat ? `${action.delta > 0 ? "Gain" : "Lose"} ${Math.abs(action.delta)} life` : action.delta < 0 ? `Take ${-action.delta} life from ${who(view, action.seat)}` : `Give ${who(view, action.seat)} ${action.delta} life`;
    case "damageCard": return `Deal ${action.amount} damage to ${called(view, action.card)}`;
    case "createToken": return `Create ${plural(action.count, `${action.def.name} token`)}`;
    case "counters": return action.delta > 0 ? `Put ${plural(action.delta, `${action.name} counter`)} on ${called(view, action.card)}` : null;
    case "pump": return `Give ${called(view, action.card)} ${action.power < 0 ? "" : "+"}${action.power}/${action.toughness < 0 ? "" : "+"}${action.toughness}`;
    case "tap": return `${action.tapped ? "Tap" : "Untap"} ${cardList(view, action.cards)}`;
    case "giveControl": return `Take control of ${called(view, action.card)}`;
    case "search": return action.open ? "Search your library" : null;
    case "lookTop": return `Look at the top ${action.count === 1 ? "card" : `${action.count} cards`} of your library`;
    default: return null;
  }
}

/* ---------- lands, spells and abilities ---------- */

function explainLand(view: GameView, seat: Seat, id: CardId, index: number): Advice {
  const me = view.players[seat];
  const card = view.cards[id];
  const face = defOf(view, card)!.faces[index];
  const why = ["You can play one land each turn, and every land is more mana for the rest of the game."];
  const mask = unitsMask(face, defOf(view, card));
  const before = me.battlefield.reduce((all, other) => all | unitsMask(faceOf(view, view.cards[other]), defOf(view, view.cards[other])), 0);
  const waiting = [...me.hand, ...me.command].filter((other) => other !== id && !isLandFace(faceOf(view, view.cards[other])));
  const fresh = COLOR_BITS.flatMap(({ name, bit }) => {
    if (!(mask & bit) || before & bit) return [];
    const needs = waiting.filter((other) => missingColors(faceOf(view, view.cards[other]), 63 & ~bit).length > 0);
    return needs.length ? [`It makes ${name} mana, which you need for ${cardList(view, needs)}.`] : [];
  });
  why.push(...fresh);
  if (entersTappedNow(face, view, seat)) why.push("It enters tapped, so its mana is there from your next turn on.");
  else {
    // The same table with the land already in play.
    const after: GameView = {
      ...view, cards: { ...view.cards, [id]: { ...card, zone: "battlefield", face: index } },
      players: view.players.map((player) => (player.seat === seat ? { ...player, hand: player.hand.filter((other) => other !== id), battlefield: [...player.battlefield, id] } : player)),
    };
    const opened = waiting.filter((other) => !affordable(view, seat, other) && affordable(after, seat, other));
    if (opened.length) why.push(`With it you can pay for ${opened.length > 1 ? "one of these this turn: " : ""}${cardList(view, opened)}${opened.length > 1 ? "" : " this turn"}.`);
  }
  return { title: `Play ${face.name}`, why };
}

function affordable(view: GameView, seat: Seat, id: CardId): boolean {
  const card = view.cards[id];
  return castableFaces(view, card).some((face) => { const cost = castCost(view, card, face); return cost !== null && payment(view.players[seat], cost, manaSources(view, seat)) !== null; });
}

function explainCast(view: GameView, seat: Seat, play: Play, later: readonly Play[]): Advice {
  const action = play.action as Extract<Action, { type: "cast" }>;
  const { card: id, face = 0, targets = [], x } = action;
  const have = manaCapacity(view.players[seat].mana, manaSources(view, seat));
  const why = spellReasons(view, seat, id, face, x ?? 0, targets, action.kicked);
  if (action.kicked) why.push("You can pay the kicker cost for the extra effect.");
  why.push(play.cost === have ? "It uses all the mana you have now." : `It costs ${play.cost} of your ${have} mana.`);
  if (later.length) why.push(`You can still cast ${listed(later.flatMap((other) => (other.action.type === "cast" ? [called(view, other.action.card, other.action.face)] : [])))} after it.`);
  return { title: `Cast ${called(view, id, face)}${x ? ` with X = ${x}` : ""}${targets.length ? ` on ${joined(targets.map((target) => targetName(view, seat, target)))}` : ""}`, why, action };
}

function spellReasons(view: GameView, seat: Seat, id: CardId, index: number, x: number, targets: readonly TargetRef[], kicked = false): string[] {
  const card = view.cards[id];
  const def = defOf(view, card)!;
  const face = def.faces[index];
  const { types, keywords } = faceInfo(face, def);
  const spell = types.has("instant") || types.has("sorcery");
  const why: string[] = [];
  if (types.has("creature")) {
    const size = face.power !== undefined && face.toughness !== undefined && !/[*x]/i.test(face.power + face.toughness) && !x ? `a ${face.power}/${face.toughness}` : "a";
    why.push(`It gives you ${size} creature${keywords.size ? ` with ${joined([...keywords])}` : ""} to attack and block with.`);
  }
  if (card.isCommander && card.zone === "command") why.push("It is your commander, so casting it costs you no card from your hand.");
  if (types.has("planeswalker")) why.push("A planeswalker gives you an ability to use every turn.");
  if (!spell && manaAbilities(face, def.producedMana).length) why.push("It makes mana, so you can cast bigger spells sooner.");
  if (types.has("equipment")) why.push("It makes a creature that carries it better, and it stays when that creature dies.");
  const [host] = targets;
  if (types.has("aura") && host?.kind === "card") {
    const { controller } = view.cards[host.id];
    why.push(groupOf(view, seat).includes(controller) ? `It makes ${called(view, host.id)} better.` : `It holds back ${called(view, host.id)}, the strongest card of ${who(view, controller)} that it can go on.`);
  } else why.push(...effectReasons(view, seat, effectText(def, index, spell ? "resolve" : kicked && kicker(face)?.moment === "cast" ? "cast" : "enters", kicked), id, x));
  if (!why.length) why.push("It is the most useful thing your mana can buy right now. Read its text to see what it does.");
  return why;
}

function explainAbility(view: GameView, seat: Seat, action: Extract<Action, { type: "activate" }>): Advice {
  const def = defOf(view, view.cards[action.card])!;
  const equip = /^Equip/.test(action.text);
  const why = equip ? [`Equipment does nothing until a creature carries it.${view.phase === "main1" ? " Do it before combat, so it counts when you attack." : ""}`] : effectReasons(view, seat, abilityEffect(action.text, def), action.card, 0);
  why.push(`You have the mana and nothing better to spend it on: “${action.text}”`);
  if (/^\[?[+−-]?\d+\]?:/.test(action.text)) why[why.length - 1] = `Each planeswalker can use one ability per turn, so use it every turn: “${action.text}”`;
  return { title: `Use ${called(view, action.card)}${action.targets?.length ? ` on ${joined(action.targets.map((target) => targetName(view, seat, target)))}` : ""}`, why, action };
}

function effectReasons(view: GameView, seat: Seat, text: string, id: CardId, x: number): string[] {
  const source = { cardId: id, def: defOf(view, view.cards[id])!, targets: [] };
  const best = bestModes(view, seat, text, source, x);
  if (!best) return [];
  const why = best.modes.flatMap((mode) => mode.effects.flatMap((effect) => effectReason(view, seat, effect, aim(view, seat, effect, source)?.target ?? null) ?? []));
  if (best.modes.some((mode) => mode.unknown.length > 0)) why.push("Read the card too: this hint does not understand all of its text.");
  return [...new Set(why)];
}

function effectReason(view: GameView, seat: Seat, effect: Effect, target: TargetRef | null): string | null {
  const card = target?.kind === "card" ? view.cards[target.id] : undefined;
  const name = card && called(view, card.id);
  const owner = card && who(view, card.controller);
  switch (effect.kind) {
    case "draw": return effect.who === "controller" ? "Its controller draws cards in return." : effect.who === "opponents" ? null : `You draw ${plural(effect.n, "card")}, so you have more to play later.`;
    case "damage": {
      if (card) return `${effect.n} damage kills ${name}.`;
      if (target?.kind !== "seat") return effect.what ? "The damage hurts your opponents' side more than yours." : `It deals ${effect.n} damage to each opponent.`;
      const { life } = view.players[target.seat];
      return life <= effect.n ? `${effect.n} damage takes ${who(view, target.seat)} out: they are at ${life} life.` : `It deals ${effect.n} damage to ${who(view, target.seat)}, who is at ${life} life.`;
    }
    case "destroy": case "exile": return card ? `It gets rid of ${name}, the most valuable card it can hit.` : "It clears away more on your opponents' side than on yours.";
    case "bounce": return card ? `It sends ${name} back to hand, so ${owner} has to spend the mana again.` : "It sends back more on your opponents' side than on yours.";
    case "steal": return card ? `You get ${name}, and ${owner} loses it.` : null;
    case "return": return card ? `It brings back ${name}, the best card it can find in a graveyard.` : null;
    case "counters": case "pump": return card ? (groupOf(view, seat).includes(card.controller) ? `It makes ${name} stronger.` : `It shrinks ${name} enough to kill it.`) : effect.on === "all" ? "It makes your whole team stronger." : null;
    case "token": return `${effect.who ? "Its controller gets" : "You get"} ${plural(effect.n, `${effect.token.power !== undefined ? `${effect.token.power}/${effect.token.toughness} ` : ""}${effect.token.name} token`)}.`;
    case "search": {
      if (effect.to === "graveyard") return "It puts cards from your library into your graveyard for later use.";
      const land = effect.what.anyOf.some((words) => words.includes("land"));
      return effect.to === "battlefield" ? (land ? "It puts an extra land into play, so you can cast bigger spells sooner." : "It puts a card from your library straight into play.") : "It finds you a card you need.";
    }
    case "life": return effect.n > 0 && (effect.who === "you" || effect.who === "each") ? `You gain ${effect.n} life.` : null;
    case "select": return `You see ${effect.n} cards and keep ${effect.take}.`;
    case "scry": case "surveil": return "It lets you improve your next draw.";
    case "tap": return card ? `It taps ${name}, so it can't block this turn.` : null;
    default: return null;
  }
}

/* ---------- the stack ---------- */

const instants = (view: GameView, seat: Seat): CardId[] => [...view.players[seat].hand, ...view.players[seat].command].filter((id) => !isLandFace(faceOf(view, view.cards[id])) && isPlayable(view, seat, id));

function adviseStack(view: GameView, seat: Seat): Advice {
  const top = view.stack.at(-1)!;
  const name = top.cardId && view.cards[top.cardId] ? called(view, top.cardId) : "the ability";
  const holding = activeHolds(view, top);
  if (top.controller === seat) {
    if (holding.length) return { title: "Wait", why: [`${joined(holding.map((other) => who(view, other)))} asked for time to respond to ${name}.`] };
    return { title: `Resolve ${name}`, why: ["Nobody is stopping it. It only takes effect once it resolves."], action: { type: "resolve", item: top.id } };
  }
  const answer = counterspell(view, seat);
  if (answer?.type === "cast") return { title: `Counter ${name} with ${called(view, answer.card)}`, why: [`${name} is a real spell, with a mana value of ${defOf(view, view.cards[top.cardId!])?.cmc}. This is your only chance to stop it: once it resolves, a counterspell no longer helps.`], action: answer };
  if (top.oks.includes(seat)) return { title: "Wait", why: [`${who(view, top.controller)} still has to resolve ${name}.`] };
  const could = instants(view, seat);
  return {
    title: `Let ${name} resolve`,
    why: could.length ? [`You could respond with ${cardList(view, could)}, but it is usually better to save that for a bigger threat or a better moment.`, "If one of them stops something that would really hurt you, press Hold on and cast it."] : ["You have nothing that can answer it right now."],
    action: { type: "respond", item: top.id, response: "ok" },
  };
}

function waitForTurn(view: GameView, seat: Seat): Advice {
  const could = instants(view, seat);
  return {
    title: `Wait for ${joined(activeSeats(view).map((other) => who(view, other)))}`,
    why: ["It is not your turn. You only need to act when you are attacked or want to respond.", ...(could.length ? [`You have the mana to cast ${cardList(view, could)} now. Keep it until something is worth answering.`] : [])],
  };
}

/* ---------- combat ---------- */

function attackTitle(view: GameView, attacks: readonly { readonly card: CardId; readonly target: AttackTarget }[]): string {
  const at = new Map<string, CardId[]>();
  for (const { card, target } of attacks) {
    const name = target.kind === "seat" ? who(view, target.seat) : called(view, target.id);
    at.set(name, [...(at.get(name) ?? []), card]);
  }
  return `Attack ${[...at].map(([name, cards]) => `${name} with ${cardList(view, cards)}`).join(", and ")}`;
}

function attackReasons(view: GameView, seat: Seat, attacks: readonly { readonly card: CardId; readonly target: AttackTarget }[]): string[] {
  const why: string[] = [];
  const cards = attacks.map(({ card }) => view.cards[card]);
  const foe = defenderOf(view, attacks[0].target);
  if (foe === null || foe === undefined) return why;
  const { life } = view.players[foe];
  const blockers = creaturesOf(view, groupOf(view, foe)).filter((card) => !card.tapped && cards.some((attacker) => canBlock(view, card, attacker)));
  const atPlayer = total(attacks.filter(({ target }) => target.kind === "seat").map(({ card }) => powerOf(view, view.cards[card])));
  const name = who(view, foe);
  if (!blockers.length) {
    if (atPlayer >= life) why.push(`${name} has nothing that can block, and ${atPlayer} damage is enough to take them from ${life} life to 0.`);
    else if (atPlayer) why.push(`${name} has nothing that can block, so all ${atPlayer} damage gets through: from ${life} life to ${life - atPlayer}.`);
  } else {
    if (atPlayer) why.push(`This threatens ${atPlayer} damage, and ${name} is at ${life} life.`);
    why.push(`${name} could block with ${cardList(view, blockers.map((card) => card.id))}, but even the best blocks should leave you ahead.`);
  }
  const walkers = attacks.flatMap(({ target }) => (target.kind === "card" ? [target.id] : []));
  if (walkers.length) why.push(`Taking down ${cardList(view, [...new Set(walkers)])} stops it from giving value every turn.`);
  const home = creaturesOf(view, [seat]).filter((card) => !cards.includes(card) && powerOf(view, card) > 0 && cannotAttack(view, card) === null);
  if (home.length) why.push(`Keep ${cardList(view, home.map((card) => card.id))} home: attacking with more risks a bad block, or leaves you open to an attack back.`);
  return why;
}

/** Why the creatures that could attack should not. */
function stayReasons(view: GameView, seat: Seat): string[] {
  const own = creaturesOf(view, [seat]);
  if (!own.length) return ["You have no creatures to attack with."];
  const ready = own.filter((card) => powerOf(view, card) > 0 && cannotAttack(view, card) === null);
  if (!ready.length) return [own.some((card) => card.sinceTurn >= view.turn) ? "Your creatures can't attack this turn. A creature that just arrived has to wait a turn, unless it has haste." : "None of your creatures can attack right now."];
  const why: string[] = [];
  const duel = duels(view);
  const foes = livingOpponents(view, seat);
  const walls = creaturesOf(view, foes).filter((card) => !card.tapped);
  for (const attacker of [...ready].sort((a, b) => powerOf(view, b) - powerOf(view, a))) {
    const wall = walls.find((card) => { if (!canBlock(view, card, attacker)) return false; const { attackerDies, blockerDies } = duel(attacker, card); return attackerDies && !blockerDies; });
    if (!wall) continue;
    why.push(`${who(view, wall.controller)} could block ${called(view, attacker.id)} with ${called(view, wall.id)}, and you would lose it for nothing.`);
    break;
  }
  const worst = foes.map((foe) => ({ foe, power: total(creaturesOf(view, [foe]).map((card) => powerOf(view, card))) })).sort((a, b) => b.power - a.power)[0];
  const { life } = view.players[seat];
  if (worst && worst.power * 3 >= life) why.push(`You need blockers at home: ${who(view, worst.foe)} can attack back for ${worst.power}, and you are at ${life} life.`);
  return why.length ? why : ["The damage you could deal is not worth what you could lose."];
}

const lifeLost = (view: GameView, seat: Seat, preview: CombatPreview) => total(preview.damageToPlayers.filter((hit) => groupOf(view, seat).includes(hit.seat) && !hit.infect).map((hit) => hit.amount));

function adviseBlocks(view: GameView, seat: Seat): Advice {
  const blocks = chooseBlocks(view, seat);
  const action: Action = { type: "declareBlockers", blocks };
  const declared = currentPlan(view);
  const open = previewCombat(view, declared);
  const plan = previewCombat(view, { attacks: declared.attacks, blocks: [...declared.blocks, ...blocks] });
  const { life } = view.players[seat];
  const taken = lifeLost(view, seat, plan);
  const without = lifeLost(view, seat, open);
  const after = taken ? `You take ${taken} damage and go from ${life} to ${life - taken} life.` : "No damage gets through to you.";
  if (!blocks.length) {
    const free = creaturesOf(view, [seat]).filter((card) => !card.tapped);
    const able = free.filter((card) => declared.attacks.some(({ card: attacker }) => canBlock(view, card, view.cards[attacker])));
    return { title: "Don't block", why: [able.length ? "Any block you could make would lose you more than it saves." : free.length ? "None of your creatures can block these attackers." : "You have no untapped creature to block with.", taken >= life ? `You can't stop enough of it: ${taken} damage, and you are at ${life} life.` : after], action };
  }
  const why: string[] = [];
  const byAttacker = new Map<CardId, CardId[]>();
  for (const { blocker, attacker } of blocks) byAttacker.set(attacker, [...(byAttacker.get(attacker) ?? []), blocker]);
  for (const [attacker, blockers] of byAttacker) {
    const kills = plan.deaths.includes(attacker);
    const lost = blockers.filter((id) => plan.deaths.includes(id));
    const foe = called(view, attacker);
    const mine = cardList(view, blockers);
    if (kills) why.push(lost.length ? `${mine} and ${foe} fight, and you trade ${cardList(view, lost)} for it.` : `${mine} ${blockers.length > 1 ? "kill" : "kills"} ${foe} and ${blockers.length > 1 ? "survive" : "survives"}.`);
    else why.push(lost.length ? `${cardList(view, lost)} dies to ${foe}, but you need to stop that damage.` : `${mine} ${blockers.length > 1 ? "stop" : "stops"} ${foe} and ${blockers.length > 1 ? "survive" : "survives"}.`);
  }
  if (without >= life) why.push(`Without blocks you would take ${without} damage, and you are at ${life} life.`);
  why.push(after);
  return { title: `Block ${[...byAttacker].map(([attacker, blockers]) => `${called(view, attacker)} with ${cardList(view, blockers)}`).join(", and ")}`, why, action };
}

/* ---------- moving on ---------- */

function moveOn(view: GameView, seat: Seat): Advice {
  const action = advance(view) ?? undefined;
  switch (view.phase) {
    case "untap": case "upkeep": return { title: "Go to your draw step", why: ["There is nothing left to do in this step."], action };
    case "draw": return { title: "Go to your main phase", why: ["That is where you play lands and cast spells."], action };
    case "main1": {
      if (action?.type !== "nextPhase") break;
      const attacks = chooseAttacks(view, seat, "normal");
      return { title: "Go to combat", why: attacks.length ? [`You have a good attack: ${attackTitle(view, attacks).replace(/^A/, "a")}.`, ...attackReasons(view, seat, attacks)] : ["A teammate can attack, or one of your cards does something in combat."], action };
    }
    case "combat": {
      if (view.combatStep === "blockers") return { title: "Wait for blocks", why: ["The defending player decides how to block first."] };
      if (view.combatStep === "damage") {
        const { damageToPlayers, deaths } = previewCombat(view);
        const dealt = total(damageToPlayers.map((hit) => hit.amount));
        return { title: "Deal the damage", why: ["Attackers and blockers are set.", dealt ? `${dealt} damage gets through.` : "No damage gets through to a player.", ...(deaths.length ? [`These die: ${cardList(view, deaths)}.`] : [])], action };
      }
      return { title: "Go to your second main phase", why: ["Combat is over. You can still play a land or cast spells before you end your turn."], action };
    }
  }
  const over = overHandLimit(view, seat);
  const { hand } = view.players[seat];
  const discard = over ? [`You have ${hand.length} cards and may keep 7. Discard ${cardList(view, worstCards(view, hand.map((id) => view.cards[id]), over))}: you need ${over > 1 ? "those" : "that"} least.`] : [];
  return { title: "End your turn", why: [...leftovers(view, seat), ...(view.phase === "main1" ? stayReasons(view, seat) : []), ...discard], action: { type: "endTurn" } };
}

/** Why the cards still in hand stay there. */
function leftovers(view: GameView, seat: Seat): string[] {
  const { hand, command, mana } = view.players[seat];
  if (!hand.length && !command.length) return ["You have no cards left to play."];
  const have = manaCapacity(mana, manaSources(view, seat));
  const spells = [...hand, ...command].filter((id) => !isLandFace(faceOf(view, view.cards[id])));
  const groups = { dear: [] as CardId[], color: [] as CardId[], save: [] as CardId[], poor: [] as CardId[] };
  for (const id of spells) {
    const card = view.cards[id];
    const cost = castCost(view, card);
    if (!cost) groups.poor.push(id);
    else if (affordable(view, seat, id)) groups[faceInfo(faceOf(view, card)).text.includes("counter target") ? "save" : "poor"].push(id);
    else groups[costSize(cost) > have ? "dear" : "color"].push(id);
  }
  const why: string[] = [];
  if (groups.dear.length) why.push(`You have ${have} mana left, which is not enough for ${cardList(view, groups.dear)}.`);
  if (groups.color.length) why.push(`You don't have the right colors of mana for ${cardList(view, groups.color)}.`);
  if (groups.save.length) why.push(`Keep ${cardList(view, groups.save)} and the mana for it ready: it can stop a spell on an opponent's turn.`);
  if (groups.poor.length) why.push(`You could cast ${cardList(view, groups.poor)}, but it would do little now. Save it for a better target or moment.`);
  return why.length ? why : ["You have only lands in hand, and you already played one this turn."];
}

