// The table engine. createGame() builds a state; apply() is the only way to change it.
// It keeps the books (zones, mana, turns, combat math, permissions). Card effects are
// carried out by the players, so most rules here are about who may touch what.
import type { GameDeckCopy } from "../deck/types.ts";
import { attackTargets, cannotAttack, cannotBlock, defenderOf, defendingSeats, minBlockers, previewCombat, protectedFrom } from "./combat.ts";
import { counterName } from "./counter-names.ts";
import { ADVENTURE_NOTE, addUnits, castableFaces, castCost, castMarks, commanderTax, emptyPool, MANA_KINDS, manaFor, manaSources, parseCost, payment, reserving } from "./mana.ts";
import type { Cost } from "./mana.ts";
import { activeSeats, defaultRules, groupOf, livingOpponents, opponentsOf, PRESETS, teammatesOf, teamOf } from "./presets.ts";
import {
  addLog, changeController, releaseControl, clearCombat, cloneState, entered, moveCard, nameOf, newCard, notice, raise, randomId, randomInt, removeCard, seedRng, shuffleLibrary, toCardDef,
} from "./state.ts";
import { BARGAIN, attackingFromHand, beginsWith, castsFree, choicesFor, costOf, FROM_GRAVE, offerIn, onArrival, sacrificeable, searchedBy, sharedTypes, specialOf } from "./choices.ts";
import { activeHolds, battlefield, faceOf, handSize, isProtected, permitFor, PROTECTION, publicName, seesFace, shownTo } from "./table.ts";
import type { Table } from "./table.ts";
import type { Reminder } from "./text.ts";
import { FIGHT, answerActions, certainActions, cyclingCost, landcycling, outlastCost, effectsNow, additionalCost, kicker, parseEffects } from "./effects.ts";
import { countPhrase, effectivePT, entersTappedNow, entersWith, eventTriggers, faceInfo, hasKeyword, infoOf, isLandFace, isSick, isType, lossFactor, matchesFilter, measure, parseFilter, readNumber, restrictions, selfNames, settle as settleText, skipsDraw, startingCounters, stepKey, triggers } from "./text.ts";
import type {
  Action, ApplyResult, AttackTarget, CardDef, CardId, ConsentRequest, GameCard, GameState, Phase, PlayerState, PresetId, ResolvedItem, Seat, StackItem, TableRules, TargetRef, Waiting, Zone,
} from "./types.ts";
import { EVERYONE, PHASES } from "./types.ts";
import { clean, parseAction } from "./validate.ts";


/* ---------- setup ---------- */

interface NewPlayer {
  readonly name: string;
  readonly kind: "human" | "bot";
  readonly deck: GameDeckCopy;
}
interface NewGame {
  readonly id: string;
  readonly preset: PresetId;
  /** Any whole number up to 2^53. Use a random one for real games. */
  readonly seed: number;
  readonly rules?: Partial<TableRules>;
  readonly players: readonly NewPlayer[];
  readonly organizer: Seat;
}

const MAX_DECK = 1000;

export function createGame(options: NewGame): GameState {
  const preset = PRESETS[options.preset];
  const seats = options.players.length;
  if (seats < preset.minSeats || seats > preset.maxSeats) throw new Error(`${preset.label} needs ${preset.summary.toLowerCase()}`);
  const rules = { ...defaultRules(options.preset, seats), ...options.rules };
  const state: GameState = {
    schema: 1, id: options.id, preset: options.preset, rules, status: "mulligan", revision: 0, turn: 0, active: 0, phase: "untap", combatStep: null,
    blocksDone: [], players: [], cards: {}, defs: {}, stack: [], requests: [], log: [], outcome: null, searching: null,
    organizer: options.players[options.organizer] ? options.organizer : 0, resolved: null, drawnTurn: 0, rng: seedRng(options.seed),
  };
  options.players.forEach(({ name, kind, deck }, seat) => {
    const player: PlayerState = {
      seat, name: clean(name).slice(0, 40) || `Player ${seat + 1}`, kind, team: teamOf(options.preset, seat), deckName: deck.name, houseRule: deck.warnings.length > 0,
      life: rules.life, poison: 0, counters: {}, mana: emptyPool(), commanderDamage: {}, landsPlayed: 0, mulligans: 0, kept: false, eliminated: false,
      cleanupPending: false, connected: true, delegate: null, library: [], hand: [], graveyard: [], exile: [], command: [], battlefield: [],
    };
    state.players.push(player);
    let room = MAX_DECK;
    const add = (entries: GameDeckCopy["main"], zone: "library" | "command") => {
      for (const { card, qty } of entries) {
        if (card.faces.length === 0 || card.id in Object.prototype) continue;
        // Kept per seat: sharing ids would tell a guest with a doctored list which cards another deck holds.
        const defId = storeDef(state, { ...toCardDef(card), id: `${seat}:${card.id}` });
        const count = Math.min(room, Math.max(0, Math.floor(qty) || 0));
        room -= count;
        for (let i = 0; i < count; i++) player[zone].push(newCard(state, defId, seat, zone, { isCommander: zone === "command" }).id);
      }
    };
    add(deck.commanders, "command");
    add(deck.main, "library");
    shuffleLibrary(state, player);
    drawCards(state, player, Math.min(rules.startingHand, player.library.length));
  });
  state.active = randomInt(state, seats);
  if (preset.teamSize) state.active = groupOf(state, state.active).sort((a, b) => a - b)[0];
  addLog(state, null, `${turnName(state)} will go first`, { kind: "notice" });
  return state;
}

/** The connection layer reports who is online. Being offline is not elimination. */
export function setConnected(state: GameState, seat: Seat, connected: boolean): GameState {
  if (!state.players[seat] || state.players[seat].connected === connected) return state;
  const next = cloneState(state);
  next.players[seat].connected = connected;
  addLog(next, seat, `${nameOf(next, seat)} ${connected ? "is back" : "lost connection"}`, { kind: "notice" });
  next.revision++;
  return next;
}

/* ---------- helpers the interface can use too ---------- */

interface ThresholdNotice {
  readonly seat: Seat;
  readonly kind: "life" | "poison" | "commander" | "library";
  /** "lost": the threshold is reached; the player still confirms. */
  readonly level: "warning" | "lost";
  readonly text: string;
}

/** Totals that reached or are near a losing threshold. Nobody is ever eliminated automatically. */
export function thresholdNotices(table: Table): ThresholdNotice[] {
  const out: ThresholdNotice[] = [];
  for (const player of table.players) {
    if (player.eliminated) continue;
    const { seat, name } = player;
    // Giant teams share these totals: report them once, for the first living teammate.
    const speaksForTeam = teammatesOf(table, seat).every((other) => other > seat || table.players[other].eliminated);
    if (speaksForTeam) {
      const who = player.team === null ? name : `${name}'s team`;
      if (player.life <= 0) out.push({ seat, kind: "life", level: "lost", text: `${who} is at ${player.life} life` });
      const near = (amount: number, limit: number) => (limit <= 0 || amount * 10 < limit * 7 ? null : amount >= limit ? "lost" : "warning");
      const poison = near(player.poison, table.rules.poison);
      if (poison) out.push({ seat, kind: "poison", level: poison, text: `${who} has ${player.poison} of ${table.rules.poison} poison` });
      for (const [key, amount] of Object.entries(player.commanderDamage)) {
        const level = near(amount, table.rules.commanderDamage);
        if (level) out.push({ seat, kind: "commander", level, text: `${who} took ${amount} of ${table.rules.commanderDamage} commander damage from ${key.slice(key.indexOf(":") + 1)}` });
      }
    }
    if (player.drewEmpty) out.push({ seat, kind: "library", level: "lost", text: `${name} tried to draw from an empty library` });
  }
  return out;
}

/** Who loses by this: a team shares its totals, but an empty library is one player's own. */
export function losingSeats(table: Table, { seat, kind }: ThresholdNotice): Seat[] {
  return kind === "library" ? [seat] : groupOf(table, seat).filter((other) => !table.players[other].eliminated);
}

/** This player's commanders that went to the graveyard or exile and may return to the command zone. */
export function commanderReturnable(table: Table, seat: Seat): CardId[] {
  const { graveyard, exile } = table.players[seat];
  return [...graveyard, ...exile].filter((id) => table.cards[id]?.isCommander);
}

/** Sagas whose last chapter has come and is not waiting on the stack: they are sacrificed once it is carried out. */
export function finishedSagas(table: Table, seat: Seat): CardId[] {
  return table.players[seat].battlefield.filter((id) => {
    const card = table.cards[id];
    const { chapters } = infoOf(table, card);
    return chapters > 0 && (card.counters.Lore ?? 0) >= chapters && !table.stack.some((item) => item.cardId === id);
  });
}

type Outcome = NonNullable<GameState["outcome"]>;

/** The result the eliminations so far point to, or null while the game goes on. */
export function suggestedOutcome(table: Table): Outcome | null {
  if (table.decided) return table.decided;
  const outcome = outcomeNow(table);
  if (!outcome) return null;
  // Whoever is at a losing total by now goes out in the same blow, however quickly each of them confirms it.
  const falling = new Set(thresholdNotices(table).filter((n) => n.level === "lost").flatMap((n) => losingSeats(table, n)));
  return falling.size === 0 ? outcome : outcomeNow({ ...table, players: table.players.map((p) => (falling.has(p.seat) ? { ...p, eliminated: true } : p)) });
}

function outcomeNow(table: Table): Outcome | null {
  const living = table.players.filter((p) => !p.eliminated);
  if (living.length === 0) return { kind: "draw", seats: [], text: "Everyone is out. The game is a draw" };
  let winners: Seat[];
  if (table.preset === "pinnacle") {
    winners = living.filter((p) => opponentsOf(table, p.seat).every((seat) => table.players[seat].eliminated)).map((p) => p.seat);
    if (winners.length > 1) return { kind: "draw", seats: winners, text: `${names(table, winners)} qualified together. The game is a draw` };
  } else if (living.some((p) => p.seat !== living[0].seat && (p.team === null || p.team !== living[0].team))) winners = [];
  else winners = groupOf(table, living[0].seat).sort((a, b) => a - b);
  return winners.length === 0 ? null : { kind: "win", seats: winners, text: `${names(table, winners)} ${winners.length === 1 ? "wins" : "win"} the game` };
}

/* ---------- apply ---------- */

/** Added to payment errors: sending the action again with `free: true` skips the cost. */
export const FREE_CAST_HINT = "You can still do it without paying";

class Refusal extends Error {}
/** Someone has to be asked first, and there is a question open already. */
class Busy extends Refusal {}
function refuse(message: string): never { throw new Refusal(message); }

interface Context {
  readonly state: GameState;
  readonly seat: Seat;
  /** Set when the organizer acts for a player who is away. */
  readonly override: boolean;
  /** The card whose ability does this by itself. */
  readonly source?: Source;
}
type Source = Pick<ResolvedItem, "cardId" | "defId" | "face" | "text">;

/** Applies an action to a copy. The given state never changes. */
export function apply(state: GameState, seat: Seat, action: Action): ApplyResult {
  return applyInPlace(cloneState(state), seat, action);
}

/** Same, but edits the state. A refused action leaves it as it was. */
export function applyInPlace(state: GameState, seat: Seat, action: Action): ApplyResult {
  try {
    const player = Number.isInteger(seat) ? state.players[seat] : undefined;
    if (!player) return { ok: false, error: "You are not seated at this table" };
    const parsed = parseAction(action, state);
    if (!parsed) return { ok: false, error: "That action is not valid" };
    const before = state.resolved;
    const absent = TURN_ACTIONS.has(parsed.type) && standsIn(state, seat) ? turnName(state) : null;
    gate(state, player, parsed);
    const answered = parsed.type === "answerTrigger" ? state.waiting?.find((item) => item.id === parsed.id) : undefined;
    perform(state, seat, parsed);
    if (before && before === state.resolved && before.seat === seat && !answered) before.done++;
    react(state, answered && parsed.type === "answerTrigger" ? { cardId: answered.cardId, text: answered.text, targets: parsed.targets ?? [] } : undefined);
    if (absent) addLog(state, seat, `${player.name} moved the game on for ${absent}`, { kind: "override" });
    state.revision++;
    return { ok: true, state };
  } catch (error) {
    return { ok: false, error: error instanceof Refusal ? error.message : "That did not work" };
  } finally {
    delete state.events;
  }
}

const BEFORE_START = new Set<Action["type"]>(["mulligan", "keep", "chat", "random", "delegate", "reorder", "concede", "eliminate", "removeMyCards", "setRules", "passOrganizer", "declareOutcome"]);
const AFTER_END = new Set<Action["type"]>(["chat", "reopen", "passOrganizer", "removeMyCards"]);
const TURN_ACTIONS = new Set<Action["type"]>(["setPhase", "nextPhase", "endTurn", "combatDamage", "endCombat"]);
const ORGANIZER = new Set<Action["type"]>(["eliminate", "removeMyCards", "declareOutcome", "reopen", "setRules", "passOrganizer", "answer"]);

function gate(state: GameState, player: PlayerState, action: Action): void {
  const organizing = player.seat === state.organizer && ORGANIZER.has(action.type);
  if (player.eliminated && !organizing && !(action.type === "removeMyCards" && player.cleanupPending)) {
    refuse(player.cleanupPending ? "You are out of the game. Remove your cards to finish" : "You are watching this game");
  }
  if (state.status === "mulligan" && !BEFORE_START.has(action.type)) refuse("Everyone has to keep a hand first");
  if (state.status !== "mulligan" && (action.type === "mulligan" || action.type === "keep")) refuse("The game has already started");
  if (state.status === "finished" && !AFTER_END.has(action.type)) refuse("The game is over. Reopen it to keep playing");
}

/** Seat acts for itself, or for someone who chose it as their helper. */
export function mayActFor(table: Table, seat: Seat, other: Seat): boolean {
  return seat === other || (table.players[other].delegate === seat && !table.players[seat].eliminated && !table.players[other].eliminated);
}

const SHARED_TOTALS = new Set<Action["type"]>(["life", "poison", "commanderDamage"]);
const MAX_REQUESTS = 20;

function perform(state: GameState, seat: Seat, action: Action, source?: Source): void {
  const parts = splitByOwner(state, seat, action);
  const asked: [Seat, Action][] = [];
  const now: { action: Action; override: boolean }[] = [];
  for (const [other, part] of parts) {
    const player = state.players[other];
    if (player.eliminated && !clearsAway(state, seat, part)) refuse(`${player.name} is out of the game. Their cards leave with them`);
    const shared = SHARED_TOTALS.has(action.type) && teammatesOf(state, seat).includes(other);
    const trusted = state.rules.consent === "trust";
    if (mayActFor(state, seat, other) || shared || player.eliminated || player.kind === "bot") now.push({ action: part, override: false });
    else if (trusted || (!player.connected && seat === state.organizer)) {
      if (!player.connected) keepSecrets(state, part);
      now.push({ action: part, override: !trusted });
    }
    else asked.push([other, part]);
  }
  if (asked.length > 0 || now.length > 1) {
    // Try everything on a copy first, so a bad action asks nobody and changes nothing.
    const trial = cloneState(state);
    for (const [, part] of asked) run({ state: trial, seat, override: false, source }, part);
    for (const part of now) run({ state: trial, seat, override: part.override, source }, part.action);
    const mine = state.requests.filter((r) => r.from === seat);
    if (mine.length + asked.length > MAX_REQUESTS) throw new Busy("You already have many open requests");
    if (asked.some(([to, part]) => mine.some((r) => r.to === to && JSON.stringify(r.action) === JSON.stringify(part)))) throw new Busy("You already asked for that");
  }
  for (const part of now) run({ state, seat, override: part.override, source }, part.action);
  for (const [to, part] of asked) {
    const request: ConsentRequest = { id: randomId(state), from: seat, to, summary: summarize(state, seat, to, part), action: part };
    state.requests.push(request);
    addLog(state, seat, `${nameOf(state, seat)} asks ${nameOf(state, to)}: ${request.summary}`);
  }
}

/** What may still happen to cards of a player who is out: leaving the table, or going home. */
function clearsAway(state: GameState, seat: Seat, action: Action): boolean {
  if (action.type === "move") return action.cards.every((id) => state.cards[id].owner === seat || (action.to !== "battlefield" && !state.cards[id].faceDown));
  if (action.type === "giveControl") return state.cards[action.card].owner === action.to;
  return !("card" in action || "cards" in action);
}

/** Changes for someone who is away stick to what is public: they never turn up a hidden card. */
function keepSecrets(state: GameState, action: Action): void {
  const down = (id: CardId | null) => id !== null && state.cards[id]?.faceDown;
  const reveals = action.type === "mill" || (action.type === "redraw" && action.how === "discard") || (action.type === "demand" && action.kind === "discard") || (action.type === "counterItem" && down(stackItem(state, action.item).cardId))
    || ((action.type === "flip" || action.type === "giveControl") && down(action.card))
    || (action.type === "move" && action.cards.some(down) && action.to !== "hand" && action.to !== "library" && !(action.to === "exile" && action.faceDown));
  if (reveals) refuse("That would show a hidden card. Only its player can do it");
}

/** Which player each piece of this action touches. Pieces of other players may need their OK. */
function splitByOwner(state: GameState, seat: Seat, action: Action): [Seat, Action][] {
  switch (action.type) {
    case "life": case "poison": case "playerCounter": case "commanderDamage": case "redraw": case "setAside": case "exileGraveyard": case "demand": case "blank": return [[action.seat, action]];
    case "createToken": case "mill": case "draw": return [[action.seat ?? seat, action]];
    case "tap": case "move": case "grant": {
      if (action.cards.length === 0) refuse("Choose a card first");
      const groups = new Map<Seat, CardId[]>();
      for (const id of action.cards) {
        const { controller } = visibleCard(state, seat, id);
        groups.set(controller, [...(groups.get(controller) ?? []), id]);
      }
      // Naming a controller keeps the meaning when the action runs later or in parts.
      const fixed = action.type === "move" && action.to === "battlefield" ? { ...action, controller: action.controller ?? seat } : action;
      return [...groups].map(([owner, cards]) => [owner, { ...fixed, cards }]);
    }
    case "cast": case "activate": case "counters": case "damageCard": case "pump": case "attach": case "flip": case "phase": case "note": case "giveControl": case "playLand": {
      const card = visibleCard(state, seat, action.card);
      // Whether these work depends on what the card is, so even a refusal would tell.
      const depends = action.type === "cast" || action.type === "activate" || action.type === "playLand" || (action.type === "flip" && action.face !== undefined);
      if (depends && !seesFace(card, seat)) refuse("You cannot see what that card is");
      // A card they were allowed to play is theirs to play, whoever owns it.
      return [[(action.type === "cast" || action.type === "playLand") && permitFor(state, seat, card) ? seat : card.controller, action]];
    }
    case "counterItem": return [[stackItem(state, action.item).controller, action]];
    default: return [[seat, action]];
  }
}

function summarize(state: GameState, seat: Seat, to: Seat, action: Action): string {
  const name = (id: CardId) => publicName(state, state.cards[id]);
  const change = (delta: number) => (delta < 0 ? `${delta}` : `+${delta}`);
  switch (action.type) {
    case "life": return `${change(action.delta)} life for ${nameOf(state, to)}`;
    case "poison": return `${change(action.delta)} poison for ${nameOf(state, to)}`;
    case "playerCounter": return `${change(action.delta)} ${action.name} for ${nameOf(state, to)}`;
    case "commanderDamage": return `${change(action.delta)} commander damage for ${nameOf(state, to)}`;
    case "createToken": return `${nameOf(state, to)} creates ${plural(action.count, action.def.name + " token")}`;
    case "draw": return `${nameOf(state, to)} draws ${plural(action.count, "card")}`;
    case "redraw": return `${nameOf(state, to)} gives up their hand and draws again`;
    case "setAside": return `${nameOf(state, to)} exiles ${action.from === "hand" ? "their hand" : plural(action.count, "card")} face down for now`;
    case "exileGraveyard": return `exile ${nameOf(state, to)}'s graveyard`;
    case "demand": return `${nameOf(state, to)} ${action.kind === "punish" ? `loses ${action.count} life or gives something up` : `${action.kind}s ${action.kind === "discard" ? plural(action.count, "card") : plural(action.count, action.what?.replace(/^an? /, "") ?? "permanent")}`}`;
    case "mill": return `mill ${action.count} for ${nameOf(state, to)}`;
    case "tap": return `${action.tapped ? "tap" : "untap"} ${listNames(state, action.cards)}`;
    case "move": return `move ${listNames(state, action.cards)} to ${action.to === "battlefield" ? "the battlefield" : action.to}`;
    case "counters": return `${change(action.delta)} ${action.name} on ${name(action.card)}`;
    case "damageCard": return `${action.amount} damage to ${name(action.card)}`;
    case "pump": return `${change(action.power)}/${change(action.toughness)} on ${name(action.card)}`;
    case "giveControl": return `${action.to === seat ? "take control of" : `give ${nameOf(state, action.to)}`} ${name(action.card)}`;
    case "blank": return `${nameOf(state, to)}'s creatures become ${action.power}/${action.toughness} without abilities`;
    case "grant": return `give ${action.keywords.join(" and ")} to ${listNames(state, action.cards)}`;
    case "attach": return `${action.to ? "attach" : "detach"} ${name(action.card)}`;
    case "flip": return `turn over ${name(action.card)}`;
    case "phase": return `phase ${name(action.card)} ${action.out ? "out" : "in"}`;
    case "note": return `write a note on ${name(action.card)}`;
    case "cast": case "playLand": return `play ${name(action.card)}`;
    case "activate": return `use ${name(action.card)}`;
    case "counterItem": return `counter ${stackItem(state, action.item).text}`;
    default: return "change something of yours";
  }
}

/* ---------- lookups ---------- */

function findCard(state: GameState, id: CardId): GameCard {
  return Object.hasOwn(state.cards, id) ? state.cards[id] : refuse("That card is no longer there");
}

/** This seat is looking through the library this card is in. */
const searches = (state: GameState, seat: Seat, card: GameCard): boolean =>
  card.zone === "library" && state.searching === seat && (state.searchOf ?? seat) === card.owner;

/** The viewer is searching this library or was shown this card of their own. */
const knowsCard = (state: GameState, seat: Seat, card: GameCard): boolean =>
  searches(state, seat, card) || (card.owner === seat && shownTo(card, seat));

function stopSearching(state: GameState): void {
  state.searching = null;
  delete state.searchOf;
}

/** A card this seat may handle: public ones, their own hand, and library cards they are looking at. */
function visibleCard(state: GameState, seat: Seat, id: CardId): GameCard {
  const card = findCard(state, id);
  const hidden = card.zone === "library" ? !knowsCard(state, seat, card) : card.zone === "hand" && card.owner !== seat;
  return hidden ? refuse("You cannot use that hidden card") : card;
}

function ownCard(ctx: Context, id: CardId): GameCard {
  const card = visibleCard(ctx.state, ctx.seat, id);
  return mayActFor(ctx.state, ctx.seat, card.controller) ? card : refuse(`${nameOf(ctx.state, card.controller)} controls that card`);
}

const onBattlefield = (card: GameCard): GameCard => (card.zone === "battlefield" ? card : refuse("That card is not on the battlefield"));

function stackItem(state: GameState, id: string): StackItem {
  return state.stack.find((item) => item.id === id) ?? refuse("That is no longer on the stack");
}

function names(table: Table, seats: readonly Seat[]): string {
  const all = seats.map((seat) => table.players[seat].name);
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
}

function listNames(state: GameState, cards: readonly CardId[]): string {
  if (cards.length > 4) return `${cards.length} cards`;
  const all = cards.map((id) => publicName(state, state.cards[id]));
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
}

function targetName(state: GameState, target: TargetRef): string {
  if (target.kind === "seat") return nameOf(state, target.seat);
  if (target.kind === "stack") return stackItem(state, target.id).text;
  const card = findCard(state, target.id);
  return card.zone === "hand" || card.zone === "library" ? "a hidden card" : publicName(state, card);
}

const attackName = (state: GameState, target: AttackTarget): string => (target.kind === "seat" ? nameOf(state, target.seat) : publicName(state, state.cards[target.id]));

function checkTargets(state: GameState, seat: Seat, targets: readonly TargetRef[]): void {
  for (const target of targets) {
    if (target.kind === "card") visibleCard(state, seat, target.id);
    else if (target.kind === "stack") stackItem(state, target.id);
    else if (state.players[target.seat].eliminated) refuse("That player is out of the game");
    else if (isProtected(state, target.seat)) refuse(`${nameOf(state, target.seat)} has protection from everything and cannot be a target`);
  }
}

/** "Alex", "Alex for Sam", or marked as a correction by the organizer. */
function actor(ctx: Context, owner: Seat = ctx.seat): string {
  return owner === ctx.seat || !mayActFor(ctx.state, ctx.seat, owner) ? nameOf(ctx.state, ctx.seat) : `${nameOf(ctx.state, ctx.seat)} for ${nameOf(ctx.state, owner)}`;
}

function say(ctx: Context, text: string, more: Parameters<typeof addLog>[3] = {}): void {
  if (ctx.source) text = `${ctx.state.defs[ctx.source.defId]?.faces[ctx.source.face]?.name ?? "An ability"}: ${text}`;
  addLog(ctx.state, ctx.seat, text, ctx.override ? { kind: "override", ...more } : more);
}

const isPublic = (card: GameCard): boolean => !card.faceDown && card.zone !== "hand" && card.zone !== "library";
const automatic = (state: GameState, seat: Seat): boolean => state.rules.autoSteps || state.players[seat].kind === "bot";
const plural = (n: number, word: string): string => (n === 1 ? `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}` : `${n} ${word}s`);

/* ---------- totals ---------- */

const LIMIT = 1_000_000_000;
const bounded = (value: number, low = -LIMIT): number => Math.min(LIMIT, Math.max(low, value));

function crossed(before: number, after: number, limit: number): boolean {
  return limit > 0 && before < limit && after >= limit;
}

/** Changes a total `times` over and returns by how much in all. A loss can be doubled by a card like Bloodletter of Aclazotz. */
function changeLife(state: GameState, seat: Seat, each: number, times = 1): number {
  const player = state.players[seat];
  const before = player.life;
  const one = each < 0 ? each * lossFactor(state, seat) : each;
  const delta = one * times;
  for (const member of groupOf(state, seat)) state.players[member].life = bounded(before + delta);
  if (delta < 0) player.lostLife = (player.lostLife ?? 0) - delta;
  if (delta > 0) player.gainedLife = (player.gainedLife ?? 0) + delta;
  // Whoever is out of life is about to leave: nothing comes of losing more.
  if (delta > 0 || (delta < 0 && before > 0)) raise(state, { kind: delta > 0 ? "gains" : "loses", seat, amount: Math.abs(one), times });
  if (before > 0 && before + delta <= 0) notice(state, `${turnName(state, seat)} is at ${before + delta} life`);
  return delta;
}

function changePoison(state: GameState, seat: Seat, delta: number): void {
  const before = state.players[seat].poison;
  const after = bounded(before + delta, 0);
  for (const member of groupOf(state, seat)) state.players[member].poison = after;
  if (crossed(before, after, state.rules.poison)) notice(state, `${turnName(state, seat)} has ${after} poison`);
}

function changeCommanderDamage(state: GameState, seat: Seat, key: string, delta: number): void {
  const before = state.players[seat].commanderDamage[key] ?? 0;
  const after = bounded(before + delta, 0);
  for (const member of groupOf(state, seat)) state.players[member].commanderDamage = { ...state.players[member].commanderDamage, [key]: after };
  if (crossed(before, after, state.rules.commanderDamage)) notice(state, `${turnName(state, seat)} took ${after} commander damage from ${key.slice(key.indexOf(":") + 1)}`);
}

function addCounters(card: { counters: Record<string, number> }, rawName: string, delta: number): number {
  const name = counterName(rawName);
  const after = bounded((card.counters[name] ?? 0) + delta, 0);
  const counters = { ...card.counters, [name]: after };
  if (after === 0) delete counters[name];
  card.counters = counters;
  return after;
}

function drawCards(state: GameState, player: PlayerState, count: number): number {
  const drawn = player.library.splice(0, count);
  for (const id of drawn) {
    const card = state.cards[id];
    card.zone = "hand";
    card.revealedTo = [];
    player.hand.push(id);
  }
  if (drawn.length < count) {
    player.drewEmpty = true;
    notice(state, `${player.name} tried to draw from an empty library`);
  } else if (player.drewEmpty) player.drewEmpty = false;
  if (drawn.length > 0) {
    const regular = state.phase === "draw" && activeSeats(state).includes(player.seat) && !state.drew?.includes(player.seat);
    raise(state, { kind: "draws", seat: player.seat, amount: 1, times: drawn.length, before: player.drewCards ?? 0, regular });
    if (state.status === "playing") player.drewCards = (player.drewCards ?? 0) + drawn.length;
    if (regular) state.drew = [...(state.drew ?? []), player.seat];
  }
  return drawn.length;
}

function millCards(ctx: Context, seat: Seat, count: number): void {
  const { state } = ctx;
  const cards = state.players[seat].library.slice(0, count);
  const moved = cards.map((id) => moveCard(state, state.cards[id], "graveyard")!.id);
  if (moved.length === 0) refuse("That library is empty");
  say(ctx, `${nameOf(state, seat)} mills ${listNames(state, moved)}`);
}

/* ---------- turns ---------- */

function turnName(state: GameState, seat: Seat = state.active): string {
  const { team, name } = state.players[seat];
  return team === null ? name : names(state, groupOf(state, seat).filter((s) => !state.players[s].eliminated || s === seat).sort((a, b) => a - b));
}

/** The organizer keeps the game moving while everyone whose turn it is is away. */
function standsIn(state: GameState, seat: Seat): boolean {
  return seat === state.organizer && activeSeats(state).every((other) => !state.players[other].connected && !mayActFor(state, seat, other));
}

function requireTurn(ctx: Context): void {
  const { state, seat } = ctx;
  const active = activeSeats(state);
  if (active.some((other) => mayActFor(state, seat, other))) return;
  if (standsIn(state, seat)) return;
  refuse(`It is ${turnName(state)}'s turn`);
}

function requireEmptyStack(state: GameState): void {
  if (state.stack.length > 0) refuse("Resolve the stack first");
}

const PHASE_NAMES: Record<Phase, string> = { untap: "untap", upkeep: "upkeep", draw: "draw", main1: "first main phase", combat: "combat", main2: "second main phase", end: "end step" };

/** Enters a phase and does its automatic part. */
function enterPhase(state: GameState, phase: Phase): void {
  if (state.phase === "combat") {
    clearCombat(state);
    dropWaiting(state, (item) => item.how === "attacking");
  }
  for (const player of state.players) if (MANA_KINDS.some((kind) => player.mana[kind] > 0)) player.mana = emptyPool();
  state.phase = phase;
  state.combatStep = phase === "combat" ? "attackers" : null;
  state.resolved = null;
  delete state.drew;
  if (phase === "combat" && state.handled) state.handled = state.handled.filter((key) => !key.startsWith("combat:") && !key.startsWith("attack:"));
  if (phase === "draw" && state.drawnTurn !== state.turn) regularDraw(state);
  if (phase === "end") bringBack(state);
  if (phase === "main1" || phase === "main2") for (const seat of activeSeats(state)) {
    const player = state.players[seat];
    if (!player.nextMainMana) continue;
    player.mana.C = player.nextMainMana;
    delete player.nextMainMana;
    addLog(state, seat, `${player.name} adds ${player.mana.C} colorless mana`);
  }
  if (phase === "upkeep" || phase === "draw" || phase === "combat" || phase === "end") {
    for (const reminder of triggers(state, phase)) {
      if (!automatic(state, reminder.controller)) continue;
      const offer = offerIn(reminder.effect);
      if (offer) {
        state.handled = [...(state.handled ?? []), stepKey(phase, reminder)];
        ask(state, state.cards[reminder.cardId], { how: "offer", ...offer });
        continue;
      }
      const actions = planned(state, reminder);
      if (!actions) continue;
      state.handled = [...(state.handled ?? []), stepKey(phase, reminder)];
      carry(state, reminder, actions, 1);
    }
  }
  react(state);
}

/** Cards that were set aside until this end step. */
function bringBack(state: GameState): void {
  const active = activeSeats(state);
  const due = state.delayed?.filter(({ seat }) => seat === null || active.includes(seat)) ?? [];
  if (due.length === 0) return;
  state.delayed = state.delayed!.filter((each) => !due.includes(each));
  if (state.delayed.length === 0) delete state.delayed;
  for (const { cards, discard, name } of due) {
    for (const seat of discard) {
      const { hand, name: who, eliminated } = state.players[seat];
      if (eliminated || hand.length === 0) continue;
      addLog(state, seat, `${name}: ${who} discards ${plural(hand.length, "card")}`);
      for (const id of [...hand]) moveCard(state, state.cards[id], "graveyard");
    }
    for (const seat of new Set(cards.map(({ to }) => to))) {
      const back = cards.filter(({ id, to }) => to === seat && state.cards[id]?.zone === "exile");
      for (const { id } of back) moveCard(state, state.cards[id], "hand");
      if (back.length > 0) addLog(state, seat, `${name}: ${state.players[seat].name} puts ${plural(back.length, "exiled card")} into hand`);
    }
  }
}

function regularDraw(state: GameState): void {
  state.drawnTurn = state.turn;
  for (const seat of activeSeats(state)) {
    if (!automatic(state, seat)) continue;
    const player = state.players[seat];
    if (skipsDraw(state, seat)) addLog(state, seat, `${player.name} skips their draw step`);
    else if (state.turn === 1 && state.players.length === 2) addLog(state, seat, `${player.name} skips the first draw`);
    else if (drawCards(state, player, 1) > 0) addLog(state, seat, `${player.name} draws a card`);
    for (const id of player.battlefield) {
      const card = state.cards[id];
      const { chapters } = infoOf(state, card);
      if (isType(state, card, "saga") && (chapters === 0 || (card.counters.Lore ?? 0) < chapters)) addLog(state, seat, `${publicName(state, card)} goes to chapter ${addCounters(card, "Lore", 1)}`, { cardId: id });
    }
  }
}

/** Skips past beginning steps where nothing on the table triggers. */
function settle(state: GameState): void {
  if (!activeSeats(state).every((seat) => automatic(state, seat))) return;
  while (state.phase === "untap" || ((state.phase === "upkeep" || state.phase === "draw") && triggers(state, state.phase).length === 0)) {
    enterPhase(state, PHASES[PHASES.indexOf(state.phase) + 1]);
  }
}

function untapStep(state: GameState, player: PlayerState): void {
  for (const id of player.battlefield) {
    const card = state.cards[id];
    card.phasedOut = false;
    if (!card.tapped) continue;
    if (card.counters.Stun) addCounters(card, "Stun", -1);
    else if (!restrictions(state, card).staysTapped) card.tapped = false;
  }
}

/** Also ends the turn before it, however that turn stopped. */
function startTurn(state: GameState, seat: Seat, extra = false): void {
  if (state.phase === "combat") {
    clearCombat(state);
    dropWaiting(state, (item) => item.how === "attacking");
  }
  for (const card of battlefield(state)) {
    Object.assign(card, { damage: 0, pumpP: 0, pumpT: 0 });
    delete card.blank;
    delete card.gains;
  }
  stopSearching(state);
  delete state.fromGrave;
  // What was found but never cast goes to hand; the chance to begin with a card ends with that player's first turn.
  for (const { how, subject } of state.waiting ?? []) if (how === "castFound" && state.cards[subject!]) moveCard(state, state.cards[subject!], "hand");
  dropWaiting(state, ({ how, seat: whose }) => how === "begin" && state.turn > 0 && activeSeats(state).includes(whose));
  state.permits = state.permits?.filter(({ turn }) => turn === undefined || turn > state.turn);
  if (!state.permits?.length) delete state.permits;
  state.turn++;
  if (state.turn === 1) Object.assign(state, { first: seat, round: 1 });
  else if (!extra && state.round !== undefined && fromFirst(state, seat) <= fromFirst(state, state.resumeAfter ?? state.active)) state.round++;
  if (!extra) delete state.resumeAfter;
  state.active = seat;
  if (state.permits?.some((p) => p.untilNextTurn)) {
    const active = activeSeats(state);
    state.permits = state.permits.map((p) => p.untilNextTurn && active.includes(p.seat) ? { ...p, untilNextTurn: false, turn: state.turn } : p);
  }
  for (const player of state.players) {
    player.landsPlayed = 0;
    delete player.lostLife;
    delete player.gainedLife;
    delete player.drewCards;
  }
  for (const other of activeSeats(state)) if (isProtected(state, other)) { const { [PROTECTION]: _, ...counters } = state.players[other].counters; state.players[other].counters = counters; }
  delete state.handled;
  addLog(state, null, `Turn ${state.turn}: ${turnName(state)}`, { kind: "turn" });
  enterPhase(state, "untap");
  for (const active of activeSeats(state)) if (automatic(state, active)) untapStep(state, state.players[active]);
  settle(state);
}

/** How far round the table a seat is from whoever went first. */
const fromFirst = (state: GameState, seat: Seat): number => (seat - state.first! + state.players.length) % state.players.length;

/** First living seat of the next living player or team. */
function nextActive(state: GameState): Seat {
  const previous = state.resumeAfter ?? state.active;
  const { team } = state.players[previous];
  const count = state.players.length;
  for (let step = 1; step < count; step++) {
    const player = state.players[(previous + step) % count];
    if (player.eliminated || (team !== null && player.team === team)) continue;
    return Math.min(...groupOf(state, player.seat).filter((seat) => !state.players[seat].eliminated));
  }
  return state.active;
}

function passTurn(state: GameState): void {
  const [extra, ...rest] = (state.extraTurns ?? []).filter((seat) => !state.players[seat].eliminated);
  if (rest.length) state.extraTurns = rest;
  else delete state.extraTurns;
  if (extra === undefined) return startTurn(state, nextActive(state));
  state.resumeAfter ??= state.active;
  startTurn(state, extra, true);
}

function finishTurn(state: GameState): void {
  for (const seat of activeSeats(state)) {
    const player = state.players[seat];
    if (player.hand.length > 7) addLog(state, seat, `${player.name} is over maximum hand size (${player.hand.length} cards)`, { kind: "notice" });
    for (const id of player.library) if (state.cards[id].revealedTo.length === 1 && state.cards[id].revealedTo[0] === seat) state.cards[id].revealedTo = [];
  }
  passTurn(state);
}

function startIfReady(state: GameState): void {
  if (state.status !== "mulligan" || state.players.some((p) => !p.kept && !p.eliminated)) return;
  if (state.players.every((p) => p.eliminated)) return;
  state.status = "playing";
  const starting = activeSeats(state);
  for (const { seat, hand } of state.players) if (!starting.includes(seat) && automatic(state, seat)) for (const id of hand) if (beginsWith(state, state.cards[id])) ask(state, state.cards[id], { how: "begin", count: 1 });
  startTurn(state, state.players[state.active].eliminated ? nextActive(state) : state.active);
}

/** Cards to discard when the turn ends now. */
export function overHandLimit(table: Table, seat: Seat): number {
  const free = table.players[seat].battlefield.some((id) => infoOf(table, table.cards[id]).text.includes("no maximum hand size"));
  return free ? 0 : Math.max(0, handSize(table.players[seat]) - 7);
}

/** Cards to put on the bottom when keeping now. */
export function mulliganBottom(table: Table, seat: Seat): number {
  return Math.max(0, table.players[seat].mulligans - (table.rules.freeMulligan ? 1 : 0));
}

/* ---------- paying ---------- */

/** `source`: the card whose ability is paid for, when it cannot help. */
function pay(ctx: Context, seat: Seat, cost: Cost | null, what: string, { source, reserve = 0, victim, hint = `. ${FREE_CAST_HINT}` }: { source?: CardId; reserve?: number; victim?: CardId; hint?: string } = {}): void {
  const { state } = ctx;
  const player = state.players[seat];
  if (!cost) refuse(`${what} has no mana cost. ${FREE_CAST_HINT}`);
  const sources = manaSources(state, seat).filter((option) => option.card !== source);
  const paid = payment({ mana: player.mana, life: player.life - reserve }, cost, reserving(sources, victim));
  if (!paid) refuse(`Not enough mana for ${what}${hint}`);
  for (const { card, sacrifice: used } of paid.taps) {
    if (used) sacrifice(state, state.cards[card]);
    else state.cards[card].tapped = true;
  }
  player.mana = paid.pool;
  if (paid.life > 0) changeLife(state, seat, -paid.life);
}

interface ActivationCost {
  readonly mana: string;
  readonly tap: boolean;
  /** Where the source goes when it is sacrificed, discarded or exiled to pay. */
  readonly leavesTo: "graveyard" | "exile" | null;
  readonly life: number;
  /** Loyalty change of a planeswalker ability; null for other abilities. */
  readonly loyalty: number | null;
  /** Counters taken off the source. */
  readonly counters: { readonly name: string; readonly n: number } | null;
  /** What else is sacrificed: "a creature". */
  readonly sacrifice: string | null;
}

const KEYWORD_COST = /^(equip|fortify|reconfigure|(?:[a-z]+ )?[a-z]*cycling|transmute|level up|unearth|ninjutsu|embalm|eternalize|scavenge|encore|morph|megamorph|disguise)\b[^{:]*((?:\{[^}]+\})+)/i;

export function activationCost(text: string, name: string, x: number): ActivationCost {
  const none = { mana: "", tap: false, leavesTo: null, life: 0, loyalty: null, counters: null, sacrifice: null };
  const outlast = outlastCost(text);
  if (outlast) return { ...none, mana: outlast, tap: true };
  const keyword = text.match(KEYWORD_COST);
  if (keyword) return { ...none, mana: keyword[2], leavesTo: /cycling$|^transmute/i.test(keyword[1]) ? "graveyard" : /^(?:embalm|eternalize|scavenge|encore)/i.test(keyword[1]) ? "exile" : null };
  const cost = text.replace(/^[A-Z][A-Za-z' ]* — /, "").match(/^([^:"]+):/)?.[1];
  if (!cost) return none;
  const loyalty = cost.match(/^\[?([+−-]?)(\d+|X)\]?$/);
  if (loyalty) return { ...none, loyalty: (loyalty[2] === "X" ? x : Number(loyalty[2])) * (loyalty[1] === "+" || loyalty[1] === "" ? 1 : -1) };
  const parts = cost.split(/, (?:then )?/);
  const names = selfNames(name);
  const counters = cost.match(/remove (an?|one|two|three|four|five|\d+) ([a-z+/\d-]+) counters? from /i);
  const spends = (verb: RegExp) => parts.some((part) => verb.test(part) && (/^\w+ this /i.test(part) || names.includes(part.replace(/^\w+ /, ""))));
  return {
    ...none, mana: parts.filter((part) => /^(?:\{[^TQ}]+\})+$/.test(part)).join(""), tap: parts.includes("{T}"),
    leavesTo: spends(/^(?:sacrifice|discard) /i) ? "graveyard" : spends(/^exile /i) ? "exile" : null,
    life: Number(cost.match(/pay (\d+) life/i)?.[1] ?? 0),
    counters: counters ? { name: counters[2], n: readNumber(counters[1].toLowerCase()) } : null,
    sacrifice: parts.map((part) => part.match(/^sacrifice (an? .+)$/i)?.[1].toLowerCase()).find((what) => what && parseFilter(what)) ?? null,
  };
}

/* ---------- action handlers ---------- */

type Handlers = { [T in Action["type"]]: (ctx: Context, action: Extract<Action, { type: T }>) => void };

function run(ctx: Context, action: Action): void {
  (HANDLERS[action.type] as (ctx: Context, action: Action) => void)(ctx, action);
}

const PLACE: Record<Zone, string> = { library: "into the library", hand: "into hand", battlefield: "onto the battlefield", graveyard: "into the graveyard", exile: "into exile", command: "into the command zone", stack: "on the stack" };

function eliminate(ctx: Context, seat: Seat, reason: string): void {
  const { state } = ctx;
  const player = state.players[seat];
  if (player.eliminated) refuse(`${player.name} is already out`);
  Object.assign(player, { eliminated: true, cleanupPending: true, delegate: null, mana: emptyPool() });
  for (const other of state.players) if (other.delegate === seat) other.delegate = null;
  state.requests = state.requests.filter((r) => r.from !== seat && r.to !== seat);
  if (state.searching === seat || state.searchOf === seat) stopSearching(state);
  if (state.permits) state.permits = state.permits.filter((permit) => permit.seat !== seat);
  if (state.resolved?.seat === seat) state.resolved = null;
  dropWaiting(state, (item) => item.seat === seat || ((item.how === "seek" || item.how === "showHand" || item.how === "inspect") && item.player === seat));
  for (const item of state.stack.filter((i) => i.controller === seat)) dropItem(state, item, "graveyard", true);
  for (const item of state.stack) Object.assign(item, { holds: item.holds.filter((s) => s !== seat), oks: item.oks.filter((s) => s !== seat) });
  for (const card of battlefield(state)) {
    if (card.controller === seat || (card.attacking && defenderOf(state, card.attacking) === seat && teammatesOf(state, seat).every((s) => state.players[s].eliminated))) {
      Object.assign(card, { attacking: null, blocking: null, blocked: false });
    } else if (card.attacking?.kind === "seat" && card.attacking.seat === seat) {
      card.attacking = { kind: "seat", seat: teammatesOf(state, seat).find((s) => !state.players[s].eliminated)! };
    }
  }
  for (const card of battlefield(state)) if (card.blocking && !state.cards[card.blocking]?.attacking) card.blocking = null;
  const kind = seat === ctx.seat ? "notice" : "override";
  addLog(state, ctx.seat, `${player.name} is out of the game${reason ? `: ${reason}` : ""}`, { kind });
  // The first elimination that decides the game fixes its result; concessions during cleanup come too late.
  state.decided = suggestedOutcome(state);
  if (state.status === "mulligan") return startIfReady(state);
  if (state.decided) return;
  const team = activeSeats(state);
  if (team.length > 0) {
    state.active = team[0];
    if (state.combatStep) updateCombatStep(state);
  } else {
    // Whoever is still in goes on; spells left on the stack stay there to be resolved.
    passTurn(state);
  }
}

function finishIfDecided(state: GameState): void {
  if (state.status === "finished" || state.players.some((p) => p.cleanupPending)) return;
  const outcome = suggestedOutcome(state);
  if (outcome) declare(state, outcome);
}

function declare(state: GameState, outcome: Outcome): void {
  state.outcome = outcome;
  state.status = "finished";
  notice(state, outcome.text);
}

/** Takes an item off the stack; a spell's card goes to the given zone. `secret`: a face-down one is exiled face down instead. */
function dropItem(state: GameState, item: StackItem, to: Zone, secret = false): void {
  state.stack = state.stack.filter((other) => other.id !== item.id);
  const card = item.kind === "spell" && item.cardId ? state.cards[item.cardId] : undefined;
  if (card) moveCard(state, card, secret && card.faceDown ? "exile" : to, { faceDown: secret && card.faceDown });
}

/** Defenders with nothing that could block are done at once. */
function updateCombatStep(state: GameState): void {
  const defending = defendingSeats(state);
  if (defending.length === 0) {
    state.combatStep = "attackers";
    state.blocksDone = [];
    return;
  }
  const attackers = battlefield(state).filter((card) => card.attacking);
  const able = (seat: Seat) => state.players[seat].battlefield.some((id) => attackers.some((attacker) => cannotBlock(state, state.cards[id], attacker) === null));
  state.blocksDone = defending.filter((seat) => state.blocksDone.includes(seat) || !able(seat));
  state.combatStep = state.blocksDone.length === defending.length ? "damage" : "blockers";
}

/** False when the host hangs from this card, directly or through others. */
function canAttach(state: GameState, card: GameCard, host: GameCard): boolean {
  for (let at: GameCard | undefined = host; at; at = at.attachedTo ? state.cards[at.attachedTo] : undefined) if (at.id === card.id) return false;
  return true;
}

export const enchantWhat = (face: CardDef["faces"][number]): string => faceInfo(face).text.match(/(?:^|\n)enchant ([^\n]+)/)?.[1] ?? "";
export const attaches = (text: string): boolean => /^(?:equip|fortify|reconfigure)\b/i.test(text);

/** The permanent an Aura or Equipment should go on: its first target. "lost" when an Aura's target no longer fits. */
function hostFor(state: GameState, card: GameCard, item: StackItem): GameCard | "lost" | null {
  const target = item.targets[0];
  if (target?.kind !== "card") return null; // a Curse on a player, or nothing chosen
  const host: GameCard | undefined = state.cards[target.id];
  const there = host?.zone === "battlefield" && host.id !== card.id;
  if (isType(state, card, "equipment")) return there && isType(state, host, "creature") ? host : null;
  const enchant = enchantWhat(faceOf(state, card));
  if (enchant.includes("graveyard")) return null; // its player returns the card and attaches the Aura
  const filter = enchant ? parseFilter(enchant) : null;
  if (there && (host.phasedOut || hasKeyword(state, host, "shroud") || (!groupOf(state, item.controller).includes(host.controller) && hasKeyword(state, host, "hexproof")))) return "lost";
  if (there && protectedFrom(state, host, card)) return "lost";
  return there && (!filter || matchesFilter(state, item.controller, host, filter)) ? host : "lost";
}

/* ---------- abilities that watch for something ---------- */

/** A seat this ability already aimed at in the same chain of events. */
interface Aimed { readonly cardId: CardId | null; readonly text: string; readonly targets: readonly TargetRef[] }

/** Long enough to take anyone from a high life total to nothing one point at a time. */
const LONGEST_CHAIN = 1500;

/** Carries out, or asks about, every ability set off by what just happened, and by what those do. */
function react(state: GameState, aimed?: Aimed): void {
  let rounds = 0;
  while (state.events?.length && state.status === "playing") {
    const due: { reminder: Reminder; times: number }[] = [];
    const events = state.events.splice(0);
    for (const { died, card } of events) if (died) comeBack(state, card!.id);
    const gone = events.flatMap(({ kind, card }) => (kind === "leaves" && card ? [card] : []));
    for (const event of events) for (const reminder of eventTriggers(state, event, gone)) {
      const { cardId, text, player, amount, subject, effect, times = 1 } = reminder;
      const own = /\bthat card\b/.test(effect) || /life equal to (?:its|that creature's)/i.test(text);
      const same = due.find(({ reminder: other }) => other.cardId === cardId && other.text === text && other.player === player && other.amount === amount && (!own || other.subject === subject));
      if (same) {
        if (!(event.kind === "leavesGrave" && /one or more cards leave/i.test(text))) same.times += times;
      }
      else due.push({ reminder, times });
    }
    for (const { reminder, times } of due) {
      if (++rounds > LONGEST_CHAIN) {
        state.events.length = 0;
        return notice(state, "That goes round and round. The table stopped here, so settle the rest together");
      }
      const actions = automatic(state, reminder.controller) && !reminder.unsure ? planned(state, reminder, aimed) : null;
      if (!actions || !carry(state, reminder, actions, times)) wait(state, reminder, times);
    }
  }
}

/** A target an ability may choose while someone at 0 life has not left yet. */
const standing = (state: GameState, seat: Seat): Seat[] => livingOpponents(state, seat).filter((other) => state.players[other].life > 0 && !isProtected(state, other));

const itemFor = (state: GameState, { cardId, text, controller, player, amount, departed }: Reminder, targets: readonly TargetRef[]): ResolvedItem => {
  const { defId, face } = departed ?? state.cards[cardId];
  return { seat: controller, kind: "ability", cardId, defId: defId!, face, text, targets, x: 0, done: 0, ...(player !== undefined && { player }), ...(amount !== undefined && { amount }) };
};

/** What this ability does when nobody has to choose anything; null when somebody does. */
function planned(state: GameState, reminder: Reminder, aimed?: Aimed): Action[] | null {
  if (!state.cards[reminder.cardId] && !reminder.departed) return null;
  let targets: readonly TargetRef[] = [];
  if (/\btarget opponent\b/.test(reminder.effect)) {
    const foes = standing(state, reminder.controller);
    if (foes.length === 0) return [];
    const again = aimed?.cardId === reminder.cardId && aimed.text === reminder.text ? aimed.targets[0] : undefined;
    if (again?.kind === "seat" && foes.includes(again.seat)) targets = [again];
    else if (foes.length === 1) targets = [{ kind: "seat", seat: foes[0] }];
  }
  return certainActions(state, itemFor(state, reminder, targets), { subject: reminder.subject });
}

/** The same action `times` over, as one where that comes to the same. */
function repeated(action: Action, times: number): Action[] {
  if (times === 1) return [action];
  switch (action.type) {
    case "life": return [{ ...action, times }];
    case "draw": case "mill": return [{ ...action, count: Math.min(1000, action.count * times) }];
    case "createToken": return [{ ...action, count: Math.min(100, action.count * times) }];
    case "counters": case "mana": return [{ ...action, delta: action.delta * times }];
    default: return Array.from({ length: Math.min(times, 100) }, () => action);
  }
}

/** Performs the actions of an ability. False when it could not even ask the player it concerns. */
function carry(state: GameState, { cardId, text, controller, departed }: Pick<Reminder, "cardId" | "text" | "controller" | "departed">, actions: readonly Action[], times: number, from?: Source): boolean {
  const card = departed ?? state.cards[cardId];
  const source = from ?? { cardId, defId: card.defId!, face: card.face, text };
  for (const action of actions.flatMap((each) => repeated(each, times))) {
    const parsed = parseAction(action, state);
    try {
      if (parsed) perform(state, controller, parsed, source);
    } catch (error) {
      // An empty library cannot be milled: that part simply does nothing.
      if (!(error instanceof Refusal)) throw error;
      if (error instanceof Busy) return false;
    }
  }
  return true;
}

/** Enduring Tenacity and its kind: back as an enchantment that is no creature. */
function comeBack(state: GameState, id: CardId): void {
  const card = state.cards[id];
  if (card?.zone !== "graveyard" || !automatic(state, card.owner) || !/when ~ dies, if it was a creature, return it to the battlefield under its owner's control\. it's an enchantment/.test(infoOf(state, card).text)) return;
  const back = moveCard(state, card, "battlefield")!;
  back.uncreature = true;
  addLog(state, back.owner, `${publicName(state, back)} comes back as an enchantment`, { cardId: back.id });
}

const MOST_WAITING = 40;

function putInLine(state: GameState, item: Omit<Waiting, "id">): void {
  const same = (item.kind === "trigger" || item.kind === "punish") && state.waiting?.find((other) => (["seat", "kind", "cardId", "defId", "text", "player", "amount", "count"] as const).every((key) => other[key] === item[key]) && !other.used && (other.subject === item.subject || !/\bthat card\b/i.test(item.text)));
  if (same) same.times += item.times;
  else state.waiting = [...(state.waiting ?? []), { id: randomId(state), ...item }].slice(-MOST_WAITING);
}

/** Puts a question of this card to its controller, or to `seat`. */
function ask(state: GameState, card: GameCard, more: Partial<Waiting> & Pick<Waiting, "how">): void {
  putInLine(state, { seat: card.controller, kind: "choose", cardId: card.id, defId: card.defId, face: card.face, text: "", times: 1, ...more });
}

function dropWaiting(state: GameState, which: (item: Waiting) => boolean): void {
  if (!state.waiting) return;
  state.waiting = state.waiting.filter((item) => !which(item));
  if (state.waiting.length === 0) delete state.waiting;
}

/** Leaves the choice to the ability's player. */
function wait(state: GameState, { cardId, text, controller, player, amount, subject, effect, unsure, departed }: Reminder, times: number): void {
  // A token that died can still have something to choose.
  const card = state.cards[cardId] ?? departed;
  if (!card || (/\bput that card\b/.test(effect) && (!subject || state.cards[subject]?.zone !== "graveyard"))) return;
  if (!unsure && times === 1 && effect.startsWith("search your library") && searchedBy(state, controller) === null) {
    const [mode] = parseEffects(effect).modes;
    const [search] = mode.effects;
    if (!mode.unknown.length && mode.effects.length === 1 && !mode.conditional.length && search.kind === "search" && search.phrase && (search.to === "graveyard" || search.to === "battlefield")) {
      return seek(state, { cardId: state.cards[cardId] ? cardId : null, text, defId: card.defId!, face: card.face }, controller, { count: search.n, what: search.phrase, to: search.tapped ? "tapped" : search.to });
    }
  }
  putInLine(state, { seat: controller, kind: "trigger", cardId: state.cards[cardId] ? cardId : null, defId: card.defId!, face: card.face, text, times, ...(unsure && { unsure }), ...(player !== undefined && { player }), ...(amount !== undefined && { amount }), ...(subject && { subject }) });
}

/** Puts a permanent into the graveyard as a sacrifice. */
function sacrifice(state: GameState, card: GameCard): GameCard | null {
  const { controller } = card;
  const before = { ...card };
  const after = moveCard(state, card, "graveyard");
  raise(state, { kind: "sacrifices", seat: controller, amount: 1, times: 1, card: after ? { ...after } : before });
  return after;
}

function requireVictim(state: GameState, seat: Seat, what: string, hint = `. ${FREE_CAST_HINT}`): void {
  if (sacrificeable(state, seat, what).length === 0) refuse(`You have ${what.replace(/^an? /, "no ")} to sacrifice${hint}`);
}

/** Asks for a sacrifice that is part of a cost. */
function collect(ctx: Context, seat: Seat, what: string, source: Source): void {
  HANDLERS.demand({ ...ctx, source }, { type: "demand", seat, kind: "sacrifice", count: 1, what });
}

/** Numbers that would come out differently halfway through. */
const ALL_AT_ONCE = /\bcounter target\b|\bif (?!this spell was kicked)|\ball other\b|, where x is |\bits controller\b|\bfor each\b|\bequal to\b|\bthat (?:much|many)\b|\bhalf\b|\bunless\b|\bface down\b/i;

/** Carries out what just resolved when nothing about it is left to its player. Bots do most of theirs step by step. */
function carryOut(state: GameState): void {
  const item = state.resolved!;
  const words = item.text || state.defs[item.defId].faces[item.face]?.oracleText || "";
  if (state.players[item.seat].kind === "bot" ? !ALL_AT_ONCE.test(words) && !words.toLowerCase().startsWith(FIGHT) : !state.rules.autoSteps) return;
  const certain = certainActions(state, item);
  if (!certain) return;
  const actions = certain.map((action) => parseAction(action, state));
  const act = (on: GameState) => { for (const action of actions) perform(on, item.seat, action ?? refuse("That is too much at once")); };
  try {
    act(cloneState(state));
  } catch (error) {
    if (error instanceof Refusal) return;
    throw error;
  }
  act(state);
  item.applied = true;
}

/** What a permanent asks for as it enters. True when it asked, or could not stay. */
function arrive(state: GameState, card: GameCard | null): boolean {
  if (card?.zone !== "battlefield" || card.faceDown || !automatic(state, card.controller)) return false;
  const asks = onArrival(state, card);
  if (!asks) return false;
  const { tapped, ...question } = asks;
  if (tapped) card.tapped = true;
  if (question.how === "returnLand") {
    const lands = choicesFor(state, { seat: card.controller, cardId: card.id, kind: "choose", how: question.how });
    if (lands.length === 1) {
      addLog(state, card.controller, `${publicName(state, card)} returns ${publicName(state, state.cards[lands[0]])} to hand`);
      moveCard(state, state.cards[lands[0]], "hand");
    } else if (lands.length) ask(state, card, question);
    return true;
  }
  if (question.how === "creatureType") {
    ask(state, card, question);
    return true;
  }
  if (question.how === "payLife") {
    if (state.players[card.controller].life >= question.count!) ask(state, card, question);
    return true;
  }
  const options = choicesFor(state, { seat: card.controller, kind: "choose", cardId: card.id, ...question });
  if (options.length > 0) ask(state, card, question);
  else if (question.how !== "imprint") {
    addLog(state, card.controller, `${publicName(state, card)}: nothing to ${question.how === "discardFor" ? "discard" : "sacrifice"}, so it goes to the graveyard`, { cardId: card.id });
    moveCard(state, card, "graveyard");
  }
  return true;
}

const KEYWORD_NAMES = new Set(["can't be blocked", "flying", "first strike", "double strike", "deathtouch", "lifelink", "haste", "hexproof", "indestructible", "menace", "reach", "trample", "vigilance"]);

/** Who plays this card: whoever may act for its player, or the one who got permission. */
const player = (state: GameState, seat: Seat, card: GameCard): Seat => (!permitFor(state, seat, card) && mayActFor(state, seat, card.controller) ? card.controller : seat);

function requireNoSplitSecond(state: GameState): void {
  const quick = state.stack.map((item) => (item.kind === "spell" && item.cardId ? state.cards[item.cardId] : undefined)).find((card) => card && !card.faceDown && infoOf(state, card).keywords.has("split second"));
  if (quick) refuse(`${publicName(state, quick)} has split second: nobody can respond until it resolves`);
}

/** An opponent's Opposition Agent takes over this search. */
function stealSearch(state: GameState, seat: Seat, thief: Seat): void {
  const agent = state.cards[state.players[thief].battlefield.find((id) => infoOf(state, state.cards[id]).text.includes("you control your opponents while they're searching"))!];
  const item = state.resolved?.seat === seat ? state.resolved : null;
  const def = item && state.defs[item.defId];
  const wanted = def ? effectsNow(def, "resolve", { seat, table: state, face: item.face, x: item.x, ...(item.text && { text: item.text }) }).modes.flatMap((mode) => [...mode.effects, ...mode.conditional]).find((effect) => effect.kind === "search") : undefined;
  const what = def ? (item.text || def.faces[item.face].oracleText).toLowerCase().match(/search your library for (?:up to \w+ |an? )((?:[a-z]+,? )*?cards?)\b/)?.[1] : undefined;
  ask(state, agent, { how: "seek", to: "exile", player: seat, count: wanted?.kind === "search" ? wanted.n : 1, ...(what && { what }) });
  addLog(state, thief, `${publicName(state, agent)}: ${nameOf(state, thief)} searches ${nameOf(state, seat)}'s library instead`, { cardId: agent.id });
}

/** Carries out, or asks about, spells and abilities the table knows as a whole. False when this is not one. */
function special(ctx: Context): boolean {
  const { state } = ctx;
  const item = state.resolved!;
  if (!automatic(state, item.seat)) return false;
  const found = specialOf(state, item);
  if (!found || (found.how === "inspect" && item.kind !== "spell") || (item.kind === "spell" && additionalCost(state.defs[item.defId].faces[item.face]) === null)) return false;
  const { seat, cardId, defId, face } = item;
  const as = { ...ctx, seat, source: { cardId, defId, face, text: item.text } };
  const question = (more: Partial<Waiting> & Pick<Waiting, "how">, needs: Partial<Waiting> = {}) => {
    const full = { seat, kind: "choose" as const, cardId, defId, face, text: "", times: 1, ...more, ...needs };
    if (choicesFor(state, full).length > 0) putInLine(state, full);
    else say(as, "nothing to choose");
  };
  item.applied = true;
  switch (found.how) {
    case "extraTurn": case "inspect": {
      const [target] = item.targets;
      const aimed = found.how === "inspect" || found.target;
      if (aimed && (item.targets.length !== 1 || target?.kind !== "seat" || state.players[target.seat].eliminated || isProtected(state, target.seat) || (found.opponent && !livingOpponents(state, seat).includes(target.seat)))) return true;
      const other = aimed && target.kind === "seat" ? target.seat : seat;
      if (found.how === "extraTurn") {
        state.extraTurns = [other, ...(state.extraTurns ?? [])];
        say(as, `${nameOf(state, other)} takes an extra turn after this one`);
      } else {
        const choice = { kind: "choose" as const, cardId, defId, face, text: "", times: 1, count: 1, amount: found.life, what: found.what };
        if (state.rules.consent === "ask" && other !== seat && state.players[other].kind === "human") {
          putInLine(state, { ...choice, how: "showHand", seat: other, player: seat });
        } else putInLine(state, { ...choice, how: "inspect", seat, player: other, privateHand: [...state.players[other].hand] });
      }
      break;
    }
    case "fromGrave": break; // as it left the stack
    case "free": question({ how: "free", count: 1 }); break;
    case "revive": question({ how: "revive", what: found.what, amount: item.x }); break;
    case "regrow":
      if (state.players[seat].library.length > 0) millCards(as, seat, found.mill);
      if (found.all) {
        const cards = choicesFor(state, { seat, cardId, kind: "choose", how: "regrow", what: found.what });
        if (cards.length) HANDLERS.move(as, { type: "move", cards, to: found.to === "hand" ? "hand" : "battlefield", ...(found.to === "tapped" && { tapped: true }) });
      } else question({ how: "regrow", what: found.what, count: 1, to: found.to });
      break;
    case "castFound": seek(state, as.source, seat, { to: "cast", bargained: item.bargained }); break;
    case "eachSeeks": {
      const living = state.players.filter((each) => !each.eliminated).map((each) => each.seat);
      const chosen = item.targets.flatMap((target) => (target.kind === "seat" ? target.seat : []));
      // With two players there is nothing to choose.
      for (const other of chosen.length === 2 ? chosen : living.length === 2 ? living : chosen) seek(state, as.source, other, { to: "top" });
      break;
    }
    case "retarget": {
      const target = item.targets[0];
      const spell = target?.kind === "stack" ? state.stack.find((each) => each.id === target.id) : undefined;
      if (!spell?.cardId || spell.targets.length !== 1) { say(as, "there is no target to change"); break; }
      const cost = costOf(state, spell.cardId) + (spell.x ?? 0) * (faceOf(state, state.cards[spell.cardId]).manaCost.match(/\{X\}/g)?.length ?? 0);
      // The spell waits for its new target.
      spell.holds = [...new Set([...spell.holds, seat])];
      putInLine(state, { seat, kind: "choose", how: "retarget", subject: spell.id, cardId, defId, face, text: "", times: 1 });
      if (cost > 0) HANDLERS.life(as, { type: "life", seat, delta: -cost });
    }
  }
  return true;
}

/** A player looks through their library for a card. */
function seek(state: GameState, { cardId, defId, face }: Source, seat: Seat, more: Partial<Waiting>): void {
  if (state.players[seat].eliminated || state.players[seat].library.length === 0) return;
  const thief = searchedBy(state, seat);
  if (thief !== null) return stealSearch(state, seat, thief);
  putInLine(state, { seat, kind: "choose", how: "seek", player: seat, count: 1, cardId, defId, face, text: "", times: 1, ...more });
}

/** Carries out the answer to a "choose" question; null is no. */
function settleChoice(ctx: Context, item: Waiting, targets: readonly TargetRef[] | null, settled: () => void): void {
  const { state, seat } = ctx;
  const { how, cardId, count = 1, amount = 0 } = item;
  const own = cardId ? state.cards[cardId] : undefined;
  const move = (cards: CardId[], to: "hand" | "exile" | "battlefield" | "graveyard") => HANDLERS.move(ctx, { type: "move", cards, to, ...(to === "battlefield" && { controller: seat }) });
  if (how === "showHand") {
    settled();
    if (targets) {
      const { id: _, ...rest } = item;
      putInLine(state, { ...rest, how: "inspect", seat: item.player!, player: seat, privateHand: [...state.players[seat].hand] });
    }
    return;
  }
  if (how === "counterTax") {
    const spell = state.stack.find((each) => each.id === item.subject);
    if (spell && targets) pay(ctx, seat, parseCost(`{${amount}}`), spell.text, { hint: "" });
    settled();
    if (!spell) return;
    if (!targets) return HANDLERS.counterItem({ ...ctx, seat: item.player! }, { type: "counterItem", item: spell.id });
    return say(ctx, `${nameOf(state, seat)} pays {${amount}}`);
  }
  if (how === "retarget") {
    const spell = state.stack.find((each) => each.id === item.subject);
    if (targets && targets.length !== 1) refuse("Choose one new target");
    settled();
    if (!spell) return;
    spell.holds = spell.holds.filter((other) => other !== seat);
    if (!targets) return;
    spell.targets = [...targets];
    spell.oks = [];
    return say(ctx, `${spell.text} now targets ${targetName(state, targets[0])}`);
  }
  if (targets?.some((target) => target.kind !== "card")) refuse("Choose a card");
  const chosen = targets?.flatMap((target) => (target.kind === "card" ? target.id : [])) ?? null;
  if (how === "seek" && state.searching !== seat && chosen) refuse("Open the library first");
  const options = how === "payLife" || how === "castFound" ? [] : choicesFor(state, item);
  if (chosen && (!chosen.every((id) => options.includes(id)) || new Set(chosen).size !== chosen.length)) refuse("Choose one of those cards");
  const most = how === "revive" ? options.length : Math.min(count, options.length);
  if (chosen && (chosen.length > most || (chosen.length < Math.min(1, most)))) refuse(`Choose ${plural(most, "card")}`);
  const [first] = chosen ?? [];
  const here = own?.zone === "battlefield" ? own : undefined;
  switch (how) {
    case "attacking": {
      settled();
      if (!first || !state.combatStep || state.combatStep === "attackers" || state.players[item.player!].eliminated) return;
      const added = moveCard(state, state.cards[first], "battlefield", { tapped: true });
      if (!added) return;
      added.attacking = { kind: "seat", seat: item.player! };
      // Arriving in combat does not trigger "whenever this creature attacks".
      const marks = infoOf(state, added).triggers.filter((t) => t.moment === "attack").map((t) => stepKey("attack", { cardId: added.id, text: t.text }));
      if (marks.length) state.handled = [...(state.handled ?? []), ...marks];
      arrive(state, added);
      state.blocksDone = [];
      updateCombatStep(state);
      return say(ctx, `${publicName(state, added)} enters tapped and attacking ${nameOf(state, item.player!)}`);
    }
    case "inspect":
      if (!first && options.length) refuse("Choose a card from that hand");
      settled();
      if (first) {
        moveCard(state, state.cards[first], "graveyard");
        say(ctx, `${nameOf(state, item.player!)} discards a card`);
      }
      if (amount) changeLife(state, seat, -amount);
      return;
    case "payLife":
      settled();
      if (!chosen || !here) return;
      say(ctx, `${nameOf(state, seat)} pays ${-changeLife(state, seat, -count)} life`);
      here.tapped = false;
      return;
    case "discardFor": case "sacrificeFor":
      settled();
      if (!here) return;
      if (!chosen) {
        say(ctx, "it goes to the graveyard");
        moveCard(state, here, "graveyard");
        return;
      }
      say(ctx, `${nameOf(state, seat)} ${how === "discardFor" ? "discards" : "sacrifices"} ${state.defs[state.cards[first].defId].name}`);
      if (how === "discardFor") moveCard(state, state.cards[first], "graveyard"); else sacrifice(state, state.cards[first]);
      here.tapped = false;
      return;
    case "imprint":
      settled();
      if (!chosen || !here) return;
      move([first], "exile");
      here.linked = first;
      return;
    case "begin": {
      settled();
      if (!chosen || own?.zone !== "hand") return;
      const counter = beginsWith(state, own)!;
      const placed = moveCard(state, own, "battlefield")!;
      addCounters(placed, counter, 1);
      placed.sinceTurn = 0;
      say(ctx, `${nameOf(state, seat)} begins the game with it on the battlefield`, { cardId: placed.id });
      if (first) move([first], "exile");
      return;
    }
    case "offer": {
      settled();
      if (!chosen) return;
      const victim = state.cards[first];
      const what = sharedTypes(state, victim);
      say(ctx, `${nameOf(state, seat)} sacrifices ${publicName(state, victim)}`);
      sacrifice(state, victim);
      for (const other of livingOpponents(state, seat)) {
        const { id: _, ...rest } = item;
        const match = { ...rest, seat: other, how: "match" as const, what, amount, player: seat };
        if (choicesFor(state, match).length > 0) putInLine(state, match);
        else unmatched({ ...ctx, seat: other }, amount, seat);
      }
      return;
    }
    case "match":
      settled();
      if (!chosen) return unmatched(ctx, amount, item.player!);
      say(ctx, `${nameOf(state, seat)} sacrifices ${publicName(state, state.cards[first])}`);
      sacrifice(state, state.cards[first]);
      return;
    case "revive":
      if (chosen && new Set(chosen.map((id) => costOf(state, id))).size !== chosen.length) refuse("Each of them needs a different mana value");
      settled();
      if (chosen?.length) move(chosen, "battlefield");
      return;
    case "returnLand":
      settled();
      if (first) move([first], "hand");
      return;
    case "regrow":
      settled();
      if (first) {
        if (item.to === "tapped") HANDLERS.move(ctx, { type: "move", cards: [first], to: "battlefield", tapped: true });
        else move([first], item.to === "battlefield" ? "battlefield" : "hand");
      }
      return;
    case "free":
      settled();
      if (!chosen) return;
      state.permits = [...(state.permits ?? []), { seat, card: first, free: true, turn: state.turn }];
      return say(ctx, `${nameOf(state, seat)} may play ${publicName(state, state.cards[first])} this turn without paying`, { cardId: first });
    case "castFound": {
      if (chosen) refuse("Cast it, or put it into your hand");
      const card = state.cards[item.subject!];
      settled();
      if (card?.zone === "exile") moveCard(state, card, "hand");
      return say(ctx, `${nameOf(state, seat)} puts the exiled card into hand`);
    }
    case "seek": {
      const owner = state.players[item.player ?? seat];
      const picked = (chosen ?? []).map((id) => state.cards[id]);
      settled();
      const searched = state.searching === seat;
      if (searched) stopSearching(state);
      if (!chosen && item.optional && !searched) return say(ctx, `${owner.name} declines to search`);
      if (picked.length === 0) { shuffleLibrary(state, owner); return say(ctx, `${nameOf(state, seat)} finds nothing. ${owner.name} shuffles`); }
      if (item.to === "battlefield" || item.to === "tapped" || item.to === "graveyard") {
        for (const card of picked) {
          const to = item.to === "graveyard" ? "graveyard" : "battlefield";
          const tapped = to === "battlefield" && (item.to === "tapped" || entersTappedNow(faceOf(state, card), state, seat));
          const moved = moveCard(state, card, to, { tapped });
          if (to === "battlefield") arrive(state, moved);
        }
        shuffleLibrary(state, owner);
        return say(ctx, `${owner.name} finds ${listNames(state, picked.map((card) => card.id))} and shuffles`);
      }
      if (item.to === "top") {
        for (const card of picked) owner.library.splice(owner.library.indexOf(card.id), 1);
        shuffleLibrary(state, owner);
        for (const card of picked) { owner.library.unshift(card.id); moveCard(state, card, "library", { index: 0 }); }
        return say(ctx, `${owner.name} shuffles and puts ${plural(picked.length, "card")} on top`);
      }
      const moved = picked.map((card) => moveCard(state, card, "exile", { faceDown: item.to === "cast" })!);
      shuffleLibrary(state, owner);
      if (item.to === "exile") {
        state.permits = [...(state.permits ?? []), ...moved.map((card) => ({ seat, card: card.id, anyMana: true }))];
        return say(ctx, `${nameOf(state, seat)} exiles ${listNames(state, moved.map((card) => card.id))} and may play ${moved.length === 1 ? "it" : "them"}. ${owner.name} shuffles`, { cardId: moved[0].id });
      }
      const [card] = moved;
      card.revealedTo = [seat];
      if (castsFree(state, card.id, item.bargained)) {
        state.permits = [...(state.permits ?? []), { seat, card: card.id, free: true, turn: state.turn }];
        putInLine(state, { ...item, how: "castFound", subject: card.id });
        return say(ctx, `${nameOf(state, seat)} exiles a card face down and may cast it`);
      }
      moveCard(state, card, "hand");
      return say(ctx, `${nameOf(state, seat)} finds a card and puts it into hand`);
    }
  }
}

/** This opponent gave up nothing to match the sacrifice. */
function unmatched(ctx: Context, amount: number, drawer: Seat): void {
  const { state, seat } = ctx;
  HANDLERS.life(ctx, { type: "life", seat, delta: -amount });
  if (!state.players[drawer].eliminated) HANDLERS.draw(ctx, { type: "draw", count: 1, seat: drawer });
}

function resolveSpell(ctx: Context, item: StackItem): CardId | null {
  const { state } = ctx;
  const card = state.cards[item.cardId!];
  const face = faceOf(state, card);
  const info = faceInfo(face);
  const { defId, faceDown } = card;
  const faceIndex = card.face;
  const instant = !faceDown && (info.types.has("instant") || info.types.has("sorcery"));
  let after: GameCard | null;
  // It exiles itself as well.
  if (instant && automatic(state, item.controller) && FROM_GRAVE.test(info.text)) state.fromGrave = [...(state.fromGrave ?? []), item.controller];
  if (instant) {
    const adventure = state.defs[defId].layout === "adventure" && faceIndex > 0;
    const exiled = adventure || card.note === "Flashback" || /(?:^|[.\n] ?)exile ~\.(?:$|\n)/.test(info.text);
    after = moveCard(state, card, exiled ? "exile" : "graveyard");
    if (after && adventure) after.note = ADVENTURE_NOTE;
  } else {
    const aura = !faceDown && info.types.has("aura") && !info.types.has("creature");
    const host = !faceDown && (aura || info.types.has("equipment")) ? hostFor(state, card, item) : null;
    const lost = host === "lost";
    after = moveCard(state, card, lost ? "graveyard" : "battlefield", { controller: item.controller, faceDown, x: item.x, tapped: !faceDown && entersTappedNow(face, state, item.controller) });
    if (after && host && host !== "lost") {
      after.attachedTo = host.id;
      if (automatic(state, item.controller) && info.lines.includes("you control enchanted creature.") && host.controller !== item.controller) {
        perform(state, item.controller, { type: "giveControl", card: host.id, to: item.controller, aura: after.id });
      }
    }
    if (lost) say(ctx, `${face.name} has nothing to enchant and goes to the graveyard`);
  }
  if (faceDown) return after?.id ?? null;
  state.resolved = { seat: item.controller, kind: "spell", cardId: after?.id ?? null, defId, face: faceIndex, text: "", targets: item.targets, x: item.x ?? 0, done: 0, ...(item.kicked && { kicked: true }), ...(item.bargained && { bargained: true }) };
  if (instant || !after) return after?.id ?? null;
  if (automatic(state, item.controller) && /when ~ enters, if you cast it, you gain protection from everything until your next turn/.test(info.text)) {
    addCounters(state.players[item.controller], PROTECTION, 1);
    say(ctx, `${nameOf(state, item.controller)} has protection from everything until their next turn`);
    state.resolved.applied = true;
  }
  if (arrive(state, after)) state.resolved.applied = true;
  return after?.id ?? null;
}

const HANDLERS: Handlers = {
  mulligan(ctx) {
    const player = ctx.state.players[ctx.seat];
    if (player.kept) refuse("You already kept your hand");
    if (mulliganBottom(ctx.state, ctx.seat) >= ctx.state.rules.startingHand) refuse("You have to keep this hand");
    for (const id of player.hand) Object.assign(ctx.state.cards[id], { zone: "library", revealedTo: [] });
    player.library.push(...player.hand.splice(0));
    shuffleLibrary(ctx.state, player);
    drawCards(ctx.state, player, Math.min(ctx.state.rules.startingHand, player.library.length));
    player.mulligans++;
    say(ctx, `${player.name} takes a mulligan (${player.mulligans})`);
  },
  keep(ctx, { bottom }) {
    const { state, seat } = ctx;
    const player = state.players[seat];
    if (player.kept) refuse("You already kept your hand");
    const count = Math.min(player.hand.length, mulliganBottom(state, seat));
    if (bottom.length !== count) refuse(count === 0 ? "You do not have to put any cards back" : `Choose ${plural(count, "card")} to put on the bottom`);
    if (!bottom.every((id) => player.hand.includes(id))) refuse("Choose cards from your hand");
    for (const id of bottom) moveCard(state, state.cards[id], "library", { index: player.library.length });
    player.kept = true;
    say(ctx, `${player.name} keeps ${plural(player.hand.length, "card")}`);
    startIfReady(state);
  },

  setPhase(ctx, { phase }) {
    const { state } = ctx;
    requireTurn(ctx);
    requireEmptyStack(state);
    const from = PHASES.indexOf(state.phase);
    const to = PHASES.indexOf(phase);
    if (from === to && !(phase === "combat" && state.combatStep === null)) refuse(`It is already the ${PHASE_NAMES[phase]}`);
    if (to > from) for (let i = from + 1; i <= to; i++) enterPhase(state, PHASES[i]);
    else enterPhase(state, phase);
    say(ctx, `${actor(ctx)} moves to ${PHASE_NAMES[phase]}`, { kind: ctx.override ? "override" : "turn" });
  },
  nextPhase(ctx) {
    const { state } = ctx;
    requireTurn(ctx);
    requireEmptyStack(state);
    if (state.phase === "end") return finishTurn(state);
    enterPhase(state, PHASES[PHASES.indexOf(state.phase) + 1]);
    settle(state);
    say(ctx, `${turnName(state)}: ${PHASE_NAMES[state.phase]}`, { kind: "turn" });
  },
  endTurn(ctx) {
    requireTurn(ctx);
    requireEmptyStack(ctx.state);
    const before = ctx.state.phase;
    // The end step still comes, also when nobody stops there.
    if (ctx.state.phase !== "end" && activeSeats(ctx.state).some((seat) => automatic(ctx.state, seat))) enterPhase(ctx.state, "end");
    // Something to choose came up in that step: the turn ends once it is settled.
    if (before !== "end" && ctx.state.waiting?.some(({ how, seat }) => how === "offer" && activeSeats(ctx.state).includes(seat))) return;
    finishTurn(ctx.state);
  },

  playLand(ctx, { card: id, face: chosen }) {
    const { state } = ctx;
    const card = visibleCard(state, ctx.seat, id);
    if (card.zone === "battlefield" || card.zone === "stack") refuse("That card is already in play");
    const who = player(state, ctx.seat, card);
    const { faces } = state.defs[card.defId];
    const face = chosen ?? faces.findIndex(isLandFace);
    if (!faces[face] || !isLandFace(faces[face])) refuse("That is not a land");
    if (!activeSeats(state).includes(who)) refuse("You can play a land on your own turn. Move it to the battlefield if an effect allows it now");
    const { defId } = card;
    const { [who]: owner } = state.players;
    const from = card.zone;
    const moved = moveCard(state, card, "battlefield", { controller: who, face, tapped: entersTappedNow(faces[face], state, who) })!;
    owner.landsPlayed++;
    if (from === "exile") raise(state, { kind: "playExile", seat: who, card: moved, amount: 1, times: 1 });
    state.resolved = { seat: who, kind: "land", cardId: moved.id, defId, face, text: "", targets: [], x: 0, done: 0 };
    say(ctx, `${actor(ctx, who)} plays ${faces[face].name}${owner.landsPlayed > 1 ? " (extra land)" : ""}`, { cardId: moved.id });
    if (arrive(state, moved)) state.resolved.applied = true;
    else if (who === ctx.seat) carryOut(state);
  },
  cast(ctx, action) {
    const { state } = ctx;
    const card = visibleCard(state, ctx.seat, action.card);
    if (card.zone === "battlefield" || card.zone === "stack") refuse("That card is already in play");
    const who = player(state, ctx.seat, card);
    requireNoSplitSecond(state);
    const castable = castableFaces(state, card);
    const face = action.face ?? castable[0];
    const printed = state.defs[card.defId].faces[face];
    if (!printed || !castable.includes(face)) refuse(castable.length === 0 ? "Lands are played, not cast" : "That side cannot be cast");
    const targets = action.targets ?? [];
    checkTargets(state, ctx.seat, targets);
    const aimed = targets.map((t) => targetName(state, t)).join(", ");
    const name = action.faceDown ? "a face-down card" : printed.name;
    const extra = action.faceDown || !automatic(state, who) ? undefined : additionalCost(printed);
    const instead = action.free && !action.faceDown && automatic(state, who)
      ? settleText(state, faceInfo(printed).text, { seat: who, cardId: card.id, x: action.x })?.match(/^you may pay (\d+) life rather than pay ~'s mana cost\.$/m)
      : null;
    const life = (instead ? Number(instead[1]) : 0) + (extra?.life ? readNumber(extra.life, action.x) : action.payLife ? extra?.alternative ?? 0 : 0);
    if (action.payLife && !extra?.alternative) refuse("This cost cannot be paid with life");
    if (life > state.players[who].life && life > 0) refuse("Not enough life to pay that cost");
    const sacrifices = extra?.sacrifice ? sacrificeable(state, who, extra.sacrifice).filter((id) => id !== action.bargain) : [];
    const discards = extra?.discard && !action.payLife ? state.players[who].hand.filter((id) => id !== card.id) : [];
    const choices = [...sacrifices, ...discards];
    const chosen = action.paymentCard ?? (choices.length === 1 && !extra?.alternative ? choices[0] : undefined);
    if (chosen && !choices.includes(chosen)) refuse("Choose a card that can pay the additional cost");
    if (!chosen && extra?.sacrifice && !sacrifices.length && !extra.discard) requireVictim(state, who, extra.sacrifice, "");
    if (!chosen && (extra?.sacrifice || (extra?.discard && !action.payLife))) refuse("Choose the additional cost before casting");
    const victim = chosen && sacrifices.includes(chosen) ? chosen : undefined;
    const power = victim && faceInfo(printed).text.includes("the sacrificed creature's power") ? effectivePT(state, state.cards[victim])?.power : undefined;
    if (action.kicked && (action.faceDown || action.free || !kicker(printed))) refuse("That kicker cost cannot be paid this way");
    if (action.bargain && (action.faceDown || !/(?:^|\n)bargain\b/.test(faceInfo(printed).text) || !sacrificeable(state, who, BARGAIN).includes(action.bargain))) refuse("That cannot be sacrificed for this");
    if (!action.free && automatic(state, who)) pay(ctx, who, action.faceDown ? parseCost("{3}") : castCost(state, card, face, action.x, action.kicked), name, { source: action.bargain, reserve: life, victim });
    const tax = commanderTax(card);
    const from = card.zone;
    const flashback = card.zone === "graveyard" && !state.fromGrave?.includes(who) && faceInfo(printed).text.includes("flashback");
    if (card.isCommander && card.zone === "command") card.commanderCasts++;
    const onStack = moveCard(state, card, "stack", { controller: who, face, faceDown: action.faceDown })!;
    const marks = castMarks(state, onStack).filter((mark) => !state.handled?.includes(mark));
    // A spell counts even when countered. Record the value of the cast face,
    // including each X, without retaining any hidden characteristics.
    const types = infoOf(state, onStack).types;
    const category = types.has("instant") || types.has("sorcery") ? "instantOrSorcery" : "other";
    const value = action.faceDown ? 0 : state.defs[card.defId].faces.length > 1 ? "unknown"
      : state.defs[card.defId].cmc + (action.x ?? 0) * (printed.manaCost.match(/\{X\}/g)?.length ?? 0);
    state.handled = [...(state.handled ?? []), ...marks, `spellValue:${who}:${category}:${value}`];
    if (flashback) onStack.note = "Flashback";
    state.stack.push({ id: randomId(state), kind: "spell", controller: who, cardId: onStack.id, text: name, targets, holds: [], oks: [], x: power == null ? action.x ?? 0 : Math.max(0, power), from, ...(action.kicked && { kicked: true }), ...(action.bargain && { bargained: true }) });
    raise(state, { kind: "cast", seat: who, card: onStack, amount: 1, times: 1 });
    if (from === "exile") raise(state, { kind: "playExile", seat: who, card: onStack, amount: 1, times: 1 });
    const extras = [
      action.kicked ? " with kicker" : "",
      action.x !== undefined && (printed.manaCost.includes("{X}") || extra?.life === "x") ? ` with X = ${action.x}` : "",
      aimed ? ` targeting ${aimed}` : "", action.free ? " without paying" : tax ? ` (commander tax ${tax})` : "",
    ];
    say(ctx, `${actor(ctx, who)} casts ${name}${extras.join("")}`, { cardId: onStack.id });
    if (action.bargain) {
      say(ctx, `${nameOf(state, who)} sacrifices ${publicName(state, state.cards[action.bargain])} for ${name}`);
      sacrifice(state, state.cards[action.bargain]);
    }
    if (action.faceDown || !automatic(state, who)) return;
    if (life > 0) say(ctx, `${nameOf(state, who)} pays ${-changeLife(state, who, -life)} life for ${name}`);
    if (chosen) {
      say(ctx, `${nameOf(state, who)} ${victim ? "sacrifices" : "discards"} a card for ${name}`);
      if (victim) sacrifice(state, state.cards[victim]);
      else moveCard(state, state.cards[chosen], "graveyard");
    }
  },
  activate(ctx, action) {
    const { state } = ctx;
    const card = visibleCard(state, ctx.seat, action.card);
    if (card.zone === "stack" || card.zone === "library") refuse("That card cannot be used from there");
    if (!action.text) refuse("Choose an ability first");
    if (outlastCost(action.text) && !action.free && (card.zone !== "battlefield" || !activeSeats(state).includes(card.controller) || state.stack.length || !["main1", "main2"].includes(state.phase))) refuse("Outlast needs your main phase and an empty stack");
    if ((cyclingCost(action.text) || landcycling(action.text)) && card.zone !== "hand") refuse("Cycle a card from your hand");
    if (!action.free) requireNoSplitSecond(state);
    const who = mayActFor(state, ctx.seat, card.controller) ? card.controller : ctx.seat;
    const targets = action.targets ?? [];
    checkTargets(state, ctx.seat, targets);
    const aimed = targets.map((t) => targetName(state, t)).join(", ");
    const wasHidden = !isPublic(card);
    const name = card.faceDown ? "a face-down card" : wasHidden ? state.defs[card.defId].name : publicName(state, card);
    let source: CardId | null = card.id;
    const { defId, face } = card;
    if (!action.free && automatic(state, who)) {
      const cost = activationCost(action.text, name, action.x ?? 0);
      if (cost.tap && card.tapped) refuse(`${name} is tapped`);
      if (cost.tap && isSick(state, card)) refuse(`${name} just arrived and cannot use {T} yet. ${FREE_CAST_HINT}`);
      if (cost.loyalty !== null && cost.loyalty < 0 && (card.counters.Loyalty ?? 0) < -cost.loyalty) refuse(`${name} does not have enough loyalty`);
      if (cost.counters && (card.counters[counterName(cost.counters.name)] ?? 0) < cost.counters.n) refuse(`${name} has no ${cost.counters.name} counter left. ${FREE_CAST_HINT}`);
      if (cost.sacrifice) requireVictim(state, who, cost.sacrifice);
      if (cost.mana) {
        // The source cannot also pay for itself when it has to tap.
        const source = cost.tap || cost.leavesTo ? card.id : undefined;
        const price = parseCost(cost.mana, action.x);
        const saves = action.text.match(/this ability costs \{(\d+)\} less to activate for each ([^.]+)\./i);
        const less = saves ? Number(saves[1]) * (countPhrase(state, who, saves[2].toLowerCase()) ?? 0) : 0;
        pay(ctx, who, { ...price, generic: Math.max(0, price.generic - less) }, name, { source });
      }
      if (cost.tap) card.tapped = true;
      if (cost.loyalty !== null) addCounters(card, "Loyalty", cost.loyalty);
      if (cost.counters) addCounters(card, cost.counters.name, -cost.counters.n);
      if (cost.sacrifice) collect(ctx, who, cost.sacrifice, { cardId: card.id, defId, face, text: action.text });
      if (cost.life) changeLife(state, who, -cost.life);
      if (cost.leavesTo) source = (cost.leavesTo === "graveyard" && card.zone === "battlefield" ? sacrifice(state, card) : moveCard(state, card, cost.leavesTo))?.id ?? null;
    }
    const text = action.text.length > 160 ? `${action.text.slice(0, 157)}...` : action.text;
    const item: StackItem = { id: randomId(state), kind: "ability", controller: who, cardId: source, text: action.text, targets, holds: [], oks: [], x: action.x ?? 0, ...(!card.faceDown && { defId, face }) };
    state.stack.push(item);
    say(ctx, `${actor(ctx, who)} uses ${name}: ${text}${aimed ? ` (${aimed})` : ""}`, source ? { cardId: source } : {});
  },
  resolve(ctx, { item: id }) {
    const { state } = ctx;
    const item = stackItem(state, id);
    if (state.waiting?.some((choice) => choice.how === "counterTax" && choice.subject === id)) refuse("Choose whether to pay first");
    const organizer = ctx.seat === state.organizer;
    const away = !state.players[item.controller].connected;
    const holding = activeHolds(state, item);
    if (!mayActFor(state, ctx.seat, item.controller) && !(organizer && (away || holding.length > 0))) refuse(`${nameOf(state, item.controller)} resolves this`);
    if (state.stack[state.stack.length - 1] !== item) refuse("Resolve the top of the stack first");
    if (holding.length > 0 && !organizer) refuse(`${names(state, holding)} asked to wait`);
    const forced = holding.length > 0 || !mayActFor(state, ctx.seat, item.controller);
    const as = forced ? { ...ctx, override: true } : ctx;
    const earlier = state.resolved;
    let cardId = item.cardId;
    if (item.kind === "spell") {
      cardId = resolveSpell(as, item);
    } else {
      state.stack.pop();
      const source = cardId ? state.cards[cardId] : undefined;
      const target = item.targets[0];
      const host = target?.kind === "card" ? state.cards[target.id] : undefined;
      if (attaches(item.text) && source?.zone === "battlefield" && host?.zone === "battlefield" && canAttach(state, source, host)) source.attachedTo = host.id;
      if (item.defId) state.resolved = { seat: item.controller, kind: "ability", cardId: source ? source.id : null, defId: item.defId, face: item.face ?? 0, text: item.text, targets: item.targets, x: item.x ?? 0, done: 0 };
    }
    const label = item.text.length > 80 ? `${item.text.slice(0, 77)}...` : item.text;
    say(as, `${label} resolves`, cardId ? { cardId } : {});
    if (state.resolved !== earlier && !special({ ...as, seat: item.controller }) && !forced) carryOut(state);
  },
  counterItem(ctx, { item: id, tax, nextMainMana }) {
    const item = stackItem(ctx.state, id);
    if (nextMainMana) {
      const { state, seat } = ctx;
      const card = item.kind === "spell" && item.cardId ? state.cards[item.cardId] : undefined;
      if (tax !== undefined || !card || card.faceDown || state.defs[card.defId].faces.length !== 1) refuse("Choose a face-up, single-faced spell");
      const amount = measure(state, "that spell's mana value", "", { seat, targets: [{ kind: "stack", id }] });
      if (amount === null) refuse("Unknown mana value");
      const player = state.players[seat];
      if (amount > 0) player.nextMainMana = bounded((player.nextMainMana ?? 0) + amount);
    }
    if (tax !== undefined) {
      const { state, seat } = ctx;
      const source = ctx.source ?? state.resolved;
      if (!source || item.kind !== "spell") refuse("Choose a spell");
      const payer = state.players[item.controller];
      if (payment(payer, parseCost(`{${tax}}`), manaSources(state, payer.seat))) {
        putInLine(state, { seat: payer.seat, kind: "choose", how: "counterTax", player: seat, amount: tax, subject: id, cardId: source.cardId, defId: source.defId, face: source.face, text: "", times: 1 });
        return;
      }
    }
    dropItem(ctx.state, item, item.cardId && ctx.state.cards[item.cardId]?.note === "Flashback" ? "exile" : "graveyard");
    say(ctx, `${nameOf(ctx.state, ctx.seat)} counters ${item.text}`);
  },
  respond(ctx, { item: id, response }) {
    const { state, seat } = ctx;
    const item = stackItem(state, id);
    const had = item.holds.includes(seat) ? "hold" : item.oks.includes(seat) ? "ok" : "release";
    if (had === response) refuse(response === "hold" ? "You are already holding this" : response === "ok" ? "You already said OK" : "You are not holding this");
    item.holds = item.holds.filter((other) => other !== seat);
    item.oks = item.oks.filter((other) => other !== seat);
    if (response === "hold") item.holds = [...item.holds, seat];
    if (response === "ok") item.oks = [...item.oks, seat];
    say(ctx, `${nameOf(state, seat)} ${response === "hold" ? "asks to wait" : response === "ok" ? "has no response" : "stops waiting"}: ${item.text.slice(0, 80)}`);
  },
  setTargets(ctx, { item: id, targets }) {
    const item = stackItem(ctx.state, id);
    if (!mayActFor(ctx.state, ctx.seat, item.controller)) refuse(`${nameOf(ctx.state, item.controller)} chooses the targets`);
    checkTargets(ctx.state, ctx.seat, targets);
    item.targets = targets;
    say(ctx, `${item.text.slice(0, 80)} now targets ${targets.map((t) => targetName(ctx.state, t)).join(", ") || "nothing"}`);
  },

  tap(ctx, { cards, tapped }) {
    const found = cards.map((id) => onBattlefield(visibleCard(ctx.state, ctx.seat, id)));
    for (const card of found) card.tapped = tapped;
    say(ctx, `${actor(ctx, found[0].controller)} ${tapped ? "taps" : "untaps"} ${listNames(ctx.state, cards)}`);
  },
  tapForMana(ctx, { card: id, color }) {
    const { state } = ctx;
    const card = onBattlefield(ownCard(ctx, id));
    if (card.tapped) refuse(`${publicName(state, card)} is tapped`);
    if (isSick(state, card)) refuse(`${publicName(state, card)} just arrived and cannot tap for mana yet`);
    const option = manaFor(state, card, color);
    const name = publicName(state, card);
    const who = card.controller;
    if (option.gives && automatic(state, who)) requireVictim(state, who, option.gives, "");
    if (option.price && automatic(state, who)) pay(ctx, who, parseCost(option.price), name, { source: id, hint: "" });
    if (option.filter && automatic(state, who)) pay(ctx, who, parseCost("{1}"), name, { source: id, hint: "" });
    card.tapped = true;
    addUnits(state.players[who].mana, option.units);
    if (option.life) changeLife(state, who, -option.life);
    if (option.sacrifice) sacrifice(state, card);
    say(ctx, `${actor(ctx, who)} taps ${name} for mana`);
    if (option.gives && automatic(state, who)) collect(ctx, who, option.gives, { cardId: card.id, defId: card.defId, face: card.face, text: infoOf(state, card).text });
  },
  untapAll(ctx) {
    const player = ctx.state.players[ctx.seat];
    for (const id of player.battlefield) ctx.state.cards[id].tapped = false;
    say(ctx, `${player.name} untaps everything`);
  },
  move(ctx, action) {
    const { state, seat } = ctx;
    const { to, faceDown = false } = action;
    const found = action.cards.map((id) => visibleCard(state, seat, id));
    const searcher = action.basicSearch && found.length === 1 && found[0].zone === "battlefield" ? found[0].controller : undefined;
    const source = action.until ? onBattlefield(visibleCard(state, seat, action.until)) : null;
    if (source && (to !== "exile" || faceDown || found.some((c) => c.zone !== "battlefield" || c === source))) refuse("Choose another permanent to exile");
    const reorders = to === "library" || to === "graveyard";
    if (found.some((card) => card.zone === to && !reorders)) refuse("That card is already there");
    if (action.controller !== undefined && state.players[action.controller].eliminated) refuse("That player is out of the game");
    if (faceDown && to !== "battlefield" && to !== "exile") refuse("Cards can only be face down on the battlefield or in exile");
    if (action.face !== undefined) {
      if (to !== "battlefield" || faceDown) refuse("Only a card on the battlefield shows a side");
      if (!found.every((card) => seesFace(card, seat))) refuse("You cannot see what that card is");
      if (!found.every((card) => state.defs[card.defId].faces[action.face!])) refuse("That card has no such side");
    }
    const before = found.map((card) => ({ open: isPublic(card), name: isPublic(card) ? publicName(state, card) : state.defs[card.defId].name, faceDown: card.faceDown, from: card.zone }));
    // The first card listed ends up on top.
    const position = action.position ?? "top";
    const moved = (to === "library" && position !== "bottom" ? [...found].reverse() : found).map((card) => {
      const knew = !card.faceDown || card.controller === seat || card.revealedTo.includes(seat);
      const size = state.players[card.owner].library.length - (card.zone === "library" ? 1 : 0);
      const index = to !== "library" ? undefined : position === "bottom" ? size : position === "top" ? 0 : Math.min(size, position);
      if (action.sacrifice && to === "graveyard" && card.zone === "battlefield") return sacrifice(state, card);
      const placed = moveCard(state, card, to, {
        controller: action.controller ?? seat, index, faceDown, face: action.face, tapped: action.tapped ?? (to === "battlefield" && !faceDown && entersTappedNow(state.defs[card.defId].faces[action.face ?? 0], state, action.controller ?? seat)),
      });
      if (placed && faceDown && knew && to === "exile") placed.revealedTo = [seat];
      return placed;
    });
    if (searcher !== undefined && action.basicSearch) {
      const origin = ctx.source ?? state.resolved;
      if (origin) seek(state, origin, searcher, { what: "basic land card", to: action.basicSearch, optional: true });
    }
    if (source) source.returns = [...(source.returns ?? []), ...moved.flatMap((card) => card?.id ?? [])];
    if (to === "library" && position !== "bottom") moved.reverse();
    const open = before.map((card, i) => card.open || (moved[i] !== null && isPublic(moved[i]!)));
    const count = before.length;
    const describe = (shown: readonly boolean[]) => {
      const known = before.filter((_, i) => shown[i]).map((card) => card.name);
      if (known.length === count && count <= 4) return known.length < 2 ? known.join("") : `${known.slice(0, -1).join(", ")} and ${known[count - 1]}`;
      return faceDown || before.every((card) => card.faceDown) ? plural(count, "face-down card") : plural(count, "card");
    };
    const where = to === "library" ? (position === "bottom" ? "on the bottom of the library" : position === "top" ? "on top of the library" : "into the library") : PLACE[to];
    const text = (what: string) => `${actor(ctx, before.length ? found[0].owner : seat)} puts ${what} ${where}`;
    const all = open.map(() => true);
    if (open.every(Boolean)) say(ctx, text(describe(all)), count === 1 && moved[0] ? { cardId: moved[0].id } : {});
    // A face-down card of someone else: nobody learns its name from the log.
    else if (before.some((card, i) => card.faceDown && found[i].owner !== seat)) say(ctx, text(describe(all.map(() => false))));
    else say(ctx, text(describe(all)), { visibleTo: [seat], publicText: text(describe(all.map(() => false))) });
    if (to === "battlefield") for (const card of moved) arrive(state, card);
  },
  reorder(ctx, { card: id, index }) {
    const { state, seat } = ctx;
    const card = ownCard(ctx, id);
    if (card.zone !== "hand" && card.zone !== "battlefield") refuse("Only your hand and battlefield can be arranged");
    const player = state.players[card.zone === "hand" ? seat : card.controller];
    const list = card.zone === "hand" ? player.hand : player.battlefield;
    list.splice(list.indexOf(id), 1);
    list.splice(Math.min(index, list.length), 0, id);
    if (card.zone === "battlefield") list.forEach((other, i) => { state.cards[other].order = i; });
  },
  counters(ctx, { card: id, name, delta }) {
    const card = visibleCard(ctx.state, ctx.seat, id);
    if (card.zone === "hand" || card.zone === "library") refuse("Counters go on cards everyone can see");
    if (delta === 0) refuse("Nothing to change");
    const total = addCounters(card, name, delta);
    say(ctx, `${publicName(ctx.state, card)} now has ${total} ${name} ${total === 1 ? "counter" : "counters"}`, { cardId: id });
  },
  damageCard(ctx, { card: id, amount }) {
    const { state } = ctx;
    const card = onBattlefield(visibleCard(state, ctx.seat, id));
    const structure = isType(state, card, "planeswalker") && !isType(state, card, "creature") ? "Loyalty" : isType(state, card, "battle") ? "Defense" : null;
    if (structure) addCounters(card, structure, -amount);
    else card.damage = bounded(card.damage + amount, 0);
    say(ctx, `${publicName(state, card)} ${amount < 0 ? "recovers from" : "takes"} ${Math.abs(amount)} damage`, { cardId: id });
  },
  pump(ctx, { card: id, power, toughness }) {
    const card = onBattlefield(visibleCard(ctx.state, ctx.seat, id));
    card.pumpP = bounded(card.pumpP + power);
    card.pumpT = bounded(card.pumpT + toughness);
    const sign = (n: number) => (n < 0 ? `${n}` : `+${n}`);
    say(ctx, `${publicName(ctx.state, card)} gets ${sign(power)}/${sign(toughness)} until end of turn`, { cardId: id });
  },
  blank(ctx, { seat, power, toughness }) {
    const { state } = ctx;
    for (const id of state.players[seat].battlefield) {
      const card = state.cards[id];
      if (card.phasedOut || !isType(state, card, "creature")) continue;
      card.blank = `${power}/${toughness}`;
      delete card.gains;
    }
    say(ctx, `${nameOf(state, seat)}'s creatures are ${power}/${toughness} without abilities until end of turn`);
  },
  grant(ctx, { cards, keywords }) {
    const found = cards.map((id) => onBattlefield(visibleCard(ctx.state, ctx.seat, id)));
    if (!keywords.every((keyword) => KEYWORD_NAMES.has(keyword.toLowerCase()))) refuse("That is not a keyword");
    for (const card of found) card.gains = [...new Set([...(card.gains ?? []), ...keywords.map((keyword) => keyword.toLowerCase())])];
    if (keywords.length === 1 && keywords[0] === "can't be blocked") return say(ctx, `${listNames(ctx.state, cards)} can't be blocked this turn`);
    say(ctx, `${listNames(ctx.state, cards)} ${found.length === 1 ? "gains" : "gain"} ${keywords.join(" and ")} until end of turn`);
  },
  attach(ctx, { card: id, to }) {
    const { state } = ctx;
    const card = onBattlefield(visibleCard(state, ctx.seat, id));
    const host = to === null ? null : onBattlefield(findCard(state, to));
    if (host && !canAttach(state, card, host)) refuse("A card cannot be attached to itself");
    if (to !== card.attachedTo && card.previousController !== undefined) releaseControl(state, card);
    card.attachedTo = to;
    say(ctx, to === null ? `${publicName(state, card)} is detached` : `${publicName(state, card)} is attached to ${publicName(state, state.cards[to])}`, { cardId: id });
  },
  flip(ctx, { card: id, face, faceDown }) {
    const { state } = ctx;
    const card = visibleCard(state, ctx.seat, id);
    if (card.zone !== "battlefield" && card.zone !== "exile") refuse("Only cards on the battlefield or in exile can be turned over");
    const { faces } = state.defs[card.defId];
    if (face !== undefined && !faces[face]) refuse("That card has no such side");
    const down = faceDown ?? (card.faceDown ? false : undefined);
    if (down === undefined && faces.length < 2) refuse("That card has one side. Turn it face down instead");
    if (down !== undefined && down !== card.faceDown) {
      card.faceDown = down;
      card.revealedTo = [];
    }
    if (!card.faceDown && (face !== undefined || down === undefined)) card.face = face ?? (card.face + 1) % faces.length;
    if (!card.faceDown && card.zone === "battlefield") {
      const starting = entersWith(faceOf(state, card));
      for (const name of ["Loyalty", "Defense"]) if (starting[name] && !card.counters[name]) addCounters(card, name, starting[name]);
    }
    say(ctx, `${actor(ctx, card.controller)} turns ${card.faceDown ? "a card face down" : `up ${faceOf(state, card).name}`}`, { cardId: id });
  },
  phase(ctx, { card: id, out }) {
    const card = onBattlefield(visibleCard(ctx.state, ctx.seat, id));
    if (card.phasedOut === out) refuse(out ? "It is already phased out" : "It is not phased out");
    card.phasedOut = out;
    Object.assign(card, { attacking: null, blocking: null, blocked: false });
    say(ctx, `${publicName(ctx.state, card)} phases ${out ? "out" : "in"}`, { cardId: id });
  },
  note(ctx, { card: id, text }) {
    const card = visibleCard(ctx.state, ctx.seat, id);
    if (card.zone === "hand" || card.zone === "library") refuse("Notes go on cards everyone can see");
    card.note = text;
    say(ctx, text ? `${actor(ctx, card.controller)} notes on ${publicName(ctx.state, card)}: ${text}` : `${actor(ctx, card.controller)} clears the note on ${publicName(ctx.state, card)}`, { cardId: id });
  },
  giveControl(ctx, { card: id, to, aura }) {
    const { state } = ctx;
    const card = onBattlefield(visibleCard(state, ctx.seat, id));
    if (card.controller === to) refuse(`${nameOf(state, to)} already controls it`);
    if (state.players[to].eliminated) refuse("That player is out of the game");
    if (aura) {
      const source = onBattlefield(visibleCard(state, ctx.seat, aura));
      if (source.attachedTo !== id || source.controller !== to || !infoOf(state, source).lines.includes("you control enchanted creature.")) refuse("That Aura no longer controls this creature");
      source.previousController = card.controller;
    }
    changeController(state, card, to);
    card.revealedTo = [];
    say(ctx, `${nameOf(state, to)} now controls ${publicName(state, card)}`, { cardId: id });
  },
  reveal(ctx, { cards, to }) {
    const { state, seat } = ctx;
    const found = cards.map((id) => ownCard(ctx, id));
    if (found.length === 0) refuse("Choose a card first");
    if (found.some(isPublic)) refuse("Everyone can already see that card");
    const seats = to === "all" ? [...state.players.map((p) => p.seat), EVERYONE] : to;
    // An empty list takes the reveal back, but never what the player is looking at themselves.
    for (const card of found) card.revealedTo = seats.length ? [...new Set([...card.revealedTo, ...seats])] : card.revealedTo.filter((other) => other === seat);
    const known = found.map((card) => state.defs[card.defId].name).join(", ");
    const who = nameOf(state, seat);
    if (to === "all") say(ctx, `${who} reveals ${known}`);
    else if (seats.length === 0) say(ctx, `${who} stops revealing ${plural(found.length, "card")}`);
    else say(ctx, `${who} shows ${known} to ${names(state, seats)}`, { visibleTo: [...new Set([seat, ...seats])], publicText: `${who} shows ${plural(found.length, "card")} to ${names(state, seats)}` });
  },
  createToken(ctx, { def, count, tapped, seat = ctx.seat }) {
    requireRoom(ctx.state, count);
    makeTokens({ ...ctx, seat }, storeToken(ctx.state, def), 0, count, tapped ?? false);
    say(ctx, `${nameOf(ctx.state, seat)} creates ${plural(count, `${def.name} token`)}`);
  },
  copyCard(ctx, { card: id, count }) {
    const { state, seat } = ctx;
    const card = visibleCard(state, seat, id);
    if (!isPublic(card)) refuse("Only cards everyone can see can be copied");
    const name = publicName(state, card);
    const item = state.stack.find((other) => other.kind === "spell" && other.cardId === id);
    if (item) {
      if (count > 20) refuse("That is too many copies");
      requireRoom(state, count);
      for (let i = 0; i < count; i++) {
        const copy = newCard(state, card.defId, seat, "stack", { isToken: true, face: card.face });
        state.stack.push({ ...item, id: randomId(state), controller: seat, cardId: copy.id, holds: [], oks: [] });
      }
    } else {
      requireRoom(state, count);
      makeTokens(ctx, card.defId, card.face, count, false);
    }
    say(ctx, `${nameOf(state, seat)} copies ${name}${count > 1 ? ` ${count} times` : ""}`);
  },

  draw(ctx, { count, seat }) {
    const player = ctx.state.players[seat ?? ctx.seat];
    if (player.eliminated) refuse("That player is out of the game");
    const drawn = drawCards(ctx.state, player, count);
    say(ctx, `${player.name} draws ${plural(drawn, "card")}`);
  },
  mill(ctx, { count, seat }) {
    const who = seat ?? ctx.seat;
    if (ctx.state.players[who].eliminated) refuse("That player is out of the game");
    millCards(ctx, who, count);
  },
  redraw(ctx, { seat, how, less }) {
    const { state } = ctx;
    const player = state.players[seat];
    if (player.eliminated) refuse("That player is out of the game");
    const count = player.hand.length;
    for (const id of [...player.hand]) moveCard(state, state.cards[id], how === "bottom" ? "library" : "graveyard", how === "bottom" ? { index: player.library.length } : {});
    const drawn = count > less ? drawCards(state, player, count - less) : 0;
    say(ctx, `${player.name} ${how === "bottom" ? "puts their hand on the bottom of their library" : `discards their hand of ${count}`} and draws ${plural(drawn, "card")}`);
  },
  setAside(ctx, { seat, from, count, until, discard }) {
    const { state } = ctx;
    const player = state.players[seat];
    if (player.eliminated) refuse("That player is out of the game");
    const taken = (from === "hand" ? player.hand : player.library).slice(0, count);
    const cards = taken.map((id) => {
      const card = moveCard(state, state.cards[id], "exile", { faceDown: true })!;
      if (from === "hand") card.revealedTo = [seat];
      return { id: card.id, to: seat };
    });
    const source = ctx.source ?? state.resolved;
    const name = (source && state.defs[source.defId]?.faces[source.face]?.name) ?? "Set aside";
    const owner = until === "own" ? seat : null;
    const same = discard ? state.delayed?.find((other) => other.seat === owner && other.name === name && !other.discard.includes(seat)) : undefined;
    const entry = { seat: owner, name, cards: [...(same?.cards ?? []), ...cards], discard: [...(same?.discard ?? []), ...(discard ? [seat] : [])] };
    if (cards.length > 0 || discard) state.delayed = [...(state.delayed ?? []).filter((other) => other !== same), entry];
    say(ctx, `${player.name} exiles ${plural(cards.length, "card")} face down until ${until === "own" ? "their next" : "the next"} end step`);
  },
  exileGraveyard(ctx, { seat }) {
    const { state } = ctx;
    const { graveyard, name } = state.players[seat];
    const count = graveyard.length;
    for (const id of [...graveyard]) moveCard(state, state.cards[id], "exile");
    say(ctx, `${name}'s graveyard is exiled (${plural(count, "card")})`);
  },
  demand(ctx, { seat, kind, count, what, times = 1 }) {
    const { state } = ctx;
    const player = state.players[seat];
    if (player.eliminated) refuse("That player is out of the game");
    const options = choicesFor(state, { seat, kind, what, cardId: null });
    const giveUp = kind !== "punish" && options.length <= count;
    if (giveUp) {
      if (options.length === 0) return;
      const shown = listNames({ ...state, cards: Object.fromEntries(options.map((id) => [id, { ...state.cards[id], zone: "graveyard" }])) } as GameState, options);
      for (const id of options) if (kind === "discard") moveCard(state, state.cards[id], "graveyard"); else if (state.cards[id]) sacrifice(state, state.cards[id]);
      return say(ctx, `${player.name} ${kind}s ${shown}`);
    }
    if (kind === "punish" && options.length === 0) return say(ctx, `${player.name} loses ${-changeLife(state, seat, -count, times)} life`);
    const { cardId = null, defId = "", face = 0, text = "" } = ctx.source ?? state.resolved ?? {};
    putInLine(state, { seat, kind, cardId, defId, face, text, count, times, ...(what && { what }) });
  },
  answerTrigger(ctx, { id, targets = [], modes, skip, creatureType }) {
    const { state } = ctx;
    const item = state.waiting?.find((other) => other.id === id) ?? refuse("That is already settled");
    const { seat, kind, cardId, defId, face, text, count = 1, times } = item;
    const player = state.players[seat];
    if (!mayActFor(state, ctx.seat, seat) && !(ctx.seat === state.organizer && !player.connected)) refuse(`${player.name} chooses that`);
    const settled = (left: number) => {
      if (left > 0) item.times = left;
      else state.waiting = state.waiting!.filter((other) => other !== item);
      if (state.waiting!.length === 0) delete state.waiting;
    };
    if (item.how === "creatureType") {
      const card = cardId && state.cards[cardId];
      if (skip || !card || card.zone !== "battlefield") return settled(0);
      const type = creatureType?.trim().toLowerCase();
      if (!type || !/^[a-z]+(?:[' -][a-z]+)*$/.test(type)) refuse("Name a creature type");
      card.chosenType = type;
      settled(0);
      return say(ctx, `${player.name} chooses ${type} for ${publicName(state, card)}`, { cardId: card.id });
    }
    if (kind === "choose") {
      if ((item.how === "showHand" || item.how === "inspect") && ctx.seat !== seat) refuse("Only that player can answer a private choice");
      if (!skip && item.how !== "inspect") checkTargets(state, seat, targets);
      return settleChoice({ ...ctx, seat, source: { cardId, defId, face, text } }, item, skip ? null : targets, () => settled(0));
    }
    if (skip) return settled(0);
    const as = { ...ctx, source: { cardId, defId, face, text } };
    if (kind === "trigger") {
      checkTargets(state, ctx.seat, targets);
      const actions = answerActions(state, item, targets, modes);
      if (!actions) refuse("The table cannot do that one. Carry it out by hand");
      const single = targets.some((target) => target.kind === "card") || /\bany target\b/i.test(text);
      const { length: bullets } = text.match(/^•/gm) ?? [];
      item.used = modes && /choose any number/i.test(text) ? [...(item.used ?? []), ...modes] : undefined;
      if (!item.used) delete item.used;
      settled(item.used && item.used.length < bullets ? times : single ? times - 1 : 0);
      if (!carry(state, { cardId: cardId ?? "", text, controller: seat }, actions, single ? 1 : times, as.source)) putInLine(state, { ...item, times: single ? 1 : times });
      return;
    }
    if (targets.some((target) => target.kind !== "card")) refuse("Choose a card");
    const options = choicesFor(state, item);
    const chosen = targets.flatMap((target) => (target.kind === "card" ? target.id : []));
    if (!chosen.every((card) => options.includes(card)) || new Set(chosen).size !== chosen.length) refuse("Choose one of your own cards");
    const give = (card: GameCard) => (card.zone === "hand" ? moveCard(state, card, "graveyard") : sacrifice(state, card));
    const describe = (card: GameCard) => `${card.zone === "hand" ? "discards" : "sacrifices"} ${state.defs[card.defId].name}`;
    if (kind === "punish") {
      if (chosen.length > 1) refuse("Choose one card at a time");
      const [card] = chosen.map((each) => state.cards[each]);
      say(as, `${player.name} ${card ? describe(card) : `loses ${-changeLife(state, seat, -count)} life`}`);
      if (card) give(card);
      return settled(times - 1);
    }
    if (chosen.length !== Math.min(count, options.length)) refuse(`Choose ${plural(Math.min(count, options.length), "card")}`);
    for (const each of chosen) {
      const card = state.cards[each];
      if (!card) continue;
      say(as, `${player.name} ${describe(card)}`);
      give(card);
    }
    settled(0);
  },
  shuffle(ctx) {
    const player = ctx.state.players[ctx.seat];
    if (ctx.state.searching === ctx.seat) stopSearching(ctx.state);
    shuffleLibrary(ctx.state, player);
    say(ctx, `${player.name} shuffles`);
  },
  search(ctx, { open, of }) {
    const { state, seat } = ctx;
    const other = of !== undefined && of !== seat ? of : undefined;
    if (open && other !== undefined && !state.waiting?.some((item) => item.how === "seek" && item.seat === seat && item.player === other)) refuse("You may not look through that library");
    const thief = open && other === undefined && automatic(state, seat) ? searchedBy(state, seat) : null;
    if (thief !== null) return stealSearch(state, seat, thief);
    if (open && state.searching !== null) refuse(state.searching === seat ? "You are already searching" : `${nameOf(state, state.searching)} is searching right now`);
    if (!open && state.searching !== seat) refuse("You are not searching");
    stopSearching(state);
    if (open) Object.assign(state, { searching: seat, ...(other !== undefined && { searchOf: other }) });
    say(ctx, `${nameOf(state, seat)} ${open ? "searches" : "closes"} ${other === undefined ? "their" : `${nameOf(state, other)}'s`} library`);
  },
  extraLand(ctx) {
    const { state, seat } = ctx;
    state.handled = [...(state.handled ?? []), `extraLand:${seat}`];
    say(ctx, `${nameOf(state, seat)} may play another land this turn`);
  },
  exileTop(ctx, { count, untilNextTurn }) {
    const { state, seat } = ctx;
    const ids = state.players[seat].library.slice(0, count).map((id) => moveCard(state, state.cards[id], "exile")!.id);
    if (!ids.length) return;
    const permits = ids.map((card) => ({ seat, card, ...(untilNextTurn ? { untilNextTurn } : { turn: state.turn }) }));
    state.permits = [...(state.permits ?? []), ...permits];
    say(ctx, `${nameOf(state, seat)} exiles ${listNames(state, ids)} and may play ${ids.length === 1 ? "it" : "them"} until ${untilNextTurn ? "the end of their next turn" : "end of turn"}`);
  },
  lookTop(ctx, { count }) {
    const { state, seat } = ctx;
    const player = state.players[seat];
    if (player.library.length === 0) refuse("Your library is empty");
    player.library.forEach((id, i) => {
      const card = state.cards[id];
      const looking = shownTo(card, seat);
      if (i < count && !looking) card.revealedTo = [...card.revealedTo, seat];
      else if (i >= count && looking) card.revealedTo = card.revealedTo.filter((other) => other !== seat);
    });
    say(ctx, `${player.name} looks at the top ${plural(Math.min(count, player.library.length), "card").replace(/^a /, "")} of their library`);
  },
  arrange(ctx, { top, bottom, graveyard, hand }) {
    const { state, seat } = ctx;
    const player = state.players[seat];
    const looking = player.library.filter((id) => shownTo(state.cards[id], seat));
    const given = [...top, ...bottom, ...graveyard, ...hand];
    if (looking.length === 0) refuse("Look at the top of your library first");
    if (given.length !== looking.length || new Set(given).size !== given.length || !given.every((id) => looking.includes(id))) refuse("Place every card you looked at once");
    for (const id of bottom) moveCard(state, state.cards[id], "library", { index: player.library.length - 1 });
    for (const id of [...top].reverse()) moveCard(state, state.cards[id], "library", { index: 0 });
    for (const id of hand) moveCard(state, state.cards[id], "hand");
    const milled = graveyard.map((id) => moveCard(state, state.cards[id], "graveyard")!.id);
    const parts = [
      top.length ? `${top.length} on top` : "", bottom.length ? `${bottom.length} on the bottom` : "", hand.length ? `${hand.length} into hand` : "",
      milled.length ? `${listNames(state, milled)} into the graveyard` : "",
    ].filter(Boolean);
    say(ctx, `${player.name} puts ${parts.join(", ")}`);
  },

  life(ctx, { seat, delta, times }) {
    const { state } = ctx;
    if (state.players[seat].eliminated) refuse("That player is out of the game");
    if (delta === 0) refuse("Nothing to change");
    const loss = delta < 0 ? delta * lossFactor(state, seat) : delta;
    say(ctx, `${turnName(state, seat)} ${delta < 0 ? "loses" : "gains"} ${Math.abs(loss * (times ?? 1))} life (${bounded(state.players[seat].life + loss * (times ?? 1))})${seat === ctx.seat || ctx.source ? "" : `, by ${nameOf(state, ctx.seat)}`}${loss === delta ? "" : ", doubled"}`);
    changeLife(state, seat, delta, times);
  },
  poison(ctx, { seat, delta }) {
    if (ctx.state.players[seat].eliminated) refuse("That player is out of the game");
    if (delta === 0) refuse("Nothing to change");
    changePoison(ctx.state, seat, delta);
    say(ctx, `${turnName(ctx.state, seat)} now has ${ctx.state.players[seat].poison} poison`);
  },
  playerCounter(ctx, { seat, name, delta }) {
    const player = ctx.state.players[seat];
    if (player.eliminated) refuse("That player is out of the game");
    if (delta === 0) refuse("Nothing to change");
    const total = addCounters(player, name, delta);
    say(ctx, `${player.name} now has ${total} ${name}`);
  },
  commanderDamage(ctx, { seat, key, delta }) {
    const { state } = ctx;
    const player = state.players[seat];
    if (player.eliminated) refuse("That player is out of the game");
    if (delta === 0) refuse("Nothing to change");
    const known = Object.hasOwn(player.commanderDamage, key) || Object.values(state.cards).some((c) => c.isCommander && `${c.owner}:${state.defs[c.defId].name}` === key);
    if (!known) refuse("That commander is not in this game");
    changeCommanderDamage(state, seat, key, delta);
    say(ctx, `${turnName(state, seat)} has taken ${player.commanderDamage[key]} commander damage from ${key.slice(key.indexOf(":") + 1)}`);
  },
  mana(ctx, { color, delta }) {
    const { mana, name } = ctx.state.players[ctx.seat];
    if (delta === 0) return; // lets a bot pass over a step that turned out empty
    mana[color] = Math.min(1_000_000, Math.max(0, mana[color] + delta));
    say(ctx, `${name} ${delta < 0 ? "spends" : "adds"} ${`{${color}}`.repeat(Math.min(5, Math.abs(delta)))}${Math.abs(delta) > 5 ? ` (${Math.abs(delta)})` : ""}`);
  },
  emptyMana(ctx) {
    ctx.state.players[ctx.seat].mana = emptyPool();
    say(ctx, `${nameOf(ctx.state, ctx.seat)} empties their mana`);
  },

  declareAttackers(ctx, { attacks }) {
    const { state, seat } = ctx;
    const active = activeSeats(state);
    if (attacks.length === 0) requireTurn(ctx);
    requireEmptyStack(state);
    if (state.phase !== "main1" && state.phase !== "combat") refuse("Attacks happen in combat");
    if (state.phase === "combat" && state.combatStep === null) refuse("Combat is over. Start another combat phase first");
    if (battlefield(state).some((card) => card.blocking)) refuse("Blockers are already declared");
    if (new Set(attacks.map((a) => a.card)).size !== attacks.length) refuse("A creature can attack once");
    const seats = new Set(active.filter((other) => other === seat));
    const found = attacks.map(({ card: id, target }) => {
      const card = ownCard(ctx, id);
      if (!active.includes(card.controller)) refuse(`It is ${turnName(state)}'s turn`);
      const problem = cannotAttack(state, card);
      if (problem) refuse(problem);
      const allowed = attackTargets(state, card.controller).some((t) => (t.kind === "seat" ? target.kind === "seat" && t.seat === target.seat : target.kind === "card" && t.id === target.id));
      if (!allowed) refuse(target.kind === "seat" ? `You cannot attack ${nameOf(state, target.seat)}` : "You cannot attack that");
      seats.add(card.controller);
      return { card, target };
    });
    if (state.phase === "main1") enterPhase(state, "combat");
    for (const other of seats) {
      for (const id of state.players[other].battlefield) {
        const card = state.cards[id];
        if (!card.attacking) continue;
        card.attacking = null;
        if (!hasKeyword(state, card, "vigilance")) card.tapped = false;
      }
    }
    for (const { card, target } of found) {
      const mark = `attacked:${card.controller}`;
      if (!state.handled?.includes(mark)) state.handled = [...(state.handled ?? []), mark];
      card.attacking = target;
      if (target.kind === "seat" && automatic(state, card.controller)) {
        const what = attackingFromHand(state, card);
        if (what && !state.waiting?.some((item) => item.how === "attacking" && item.cardId === card.id)) ask(state, card, { how: "attacking", what, player: target.seat });
      }
      if (!hasKeyword(state, card, "vigilance")) card.tapped = true;
    }
    state.blocksDone = [];
    updateCombatStep(state);
    const groups = new Map<string, string[]>();
    for (const { card, target } of found) groups.set(attackName(state, target), [...(groups.get(attackName(state, target)) ?? []), publicName(state, card)]);
    if (groups.size === 0) say(ctx, `${nameOf(state, seat)} does not attack`);
    for (const [target, attackers] of groups) say(ctx, `${attackers.join(", ")} ${attackers.length === 1 ? "attacks" : "attack"} ${target}`);
  },
  declareBlockers(ctx, { blocks }) {
    const { state, seat } = ctx;
    if (state.phase !== "combat" || state.combatStep === "attackers" || state.combatStep === null) refuse("There is no attack to block");
    if (state.waiting?.some((item) => item.how === "attacking")) refuse("Finish putting attackers onto the battlefield first");
    const defending = defendingSeats(state);
    const mine = defending.filter((other) => mayActFor(state, seat, other));
    if (blocks.length === 0 && (mine.length === 0 || mine.every((other) => state.blocksDone.includes(other))) && seat === state.organizer) {
      const away = defending.filter((other) => !state.players[other].connected && !state.blocksDone.includes(other));
      if (away.length === 0) refuse("Nobody is waiting to block");
      state.blocksDone = [...state.blocksDone, ...away];
      updateCombatStep(state);
      return addLog(state, seat, `${nameOf(state, seat)} skips blocks for ${names(state, away)}`, { kind: "override" });
    }
    if (mine.length === 0) refuse("You are not being attacked");
    if (new Set(blocks.map((b) => b.blocker)).size !== blocks.length) refuse("A creature can block once");
    const seats = new Set(mine.filter((other) => other === seat));
    const pairs = blocks.map(({ blocker: blockerId, attacker: attackerId }) => {
      const blocker = ownCard(ctx, blockerId);
      const attacker = findCard(state, attackerId);
      if (!attacker.attacking) refuse("That creature is not attacking");
      if (!groupOf(state, defenderOf(state, attacker.attacking) ?? -1).includes(blocker.controller)) refuse("That creature is attacking someone else");
      const problem = cannotBlock(state, blocker, attacker);
      if (problem) refuse(problem);
      seats.add(blocker.controller);
      return { blocker, attacker };
    });
    if (seats.size === 0) for (const other of mine) seats.add(other);
    const kept = battlefield(state).filter((card) => card.blocking && !seats.has(card.controller)).map((card) => card.blocking!);
    for (const { attacker } of pairs) {
      const count = pairs.filter((pair) => pair.attacker === attacker).length + kept.filter((id) => id === attacker.id).length;
      if (count < minBlockers(state, attacker)) refuse(`${publicName(state, attacker)} needs two or more blockers`);
    }
    // An attacker stays blocked when its blocker is gone, but not when the block is taken back.
    const released = new Set<CardId>();
    for (const other of seats) for (const id of state.players[other].battlefield) {
      const blocker = state.cards[id];
      if (blocker.blocking) released.add(blocker.blocking);
      blocker.blocking = null;
    }
    for (const { blocker, attacker } of pairs) blocker.blocking = attacker.id;
    const blockedIds = new Set(battlefield(state).map((card) => card.blocking));
    for (const card of battlefield(state)) if (card.attacking) card.blocked = blockedIds.has(card.id) || (card.blocked === true && !released.has(card.id));
    state.blocksDone = [...new Set([...state.blocksDone, ...seats])];
    updateCombatStep(state);
    if (pairs.length === 0) say(ctx, `${names(state, [...seats])} ${seats.size === 1 ? "does" : "do"} not block`);
    for (const { blocker, attacker } of pairs) say(ctx, `${publicName(state, blocker)} blocks ${publicName(state, attacker)}`, { cardId: blocker.id });
  },
  combatDamage(ctx) {
    const { state } = ctx;
    requireTurn(ctx);
    requireEmptyStack(state);
    if (state.waiting?.some((item) => item.how === "attacking")) refuse("Finish putting attackers onto the battlefield first");
    if (state.phase !== "combat" || state.combatStep === null || state.combatStep === "attackers") refuse("Declare attackers first");
    const preview = previewCombat(state);
    if (preview.waitingFor.length > 0) refuse(`Waiting for ${names(state, preview.waitingFor)} to declare blocks`);
    applyCombat(ctx, preview);
    clearCombat(state);
    state.combatStep = null;
  },
  endCombat(ctx) {
    requireTurn(ctx);
    requireEmptyStack(ctx.state);
    if (ctx.state.phase !== "combat") refuse("There is no combat right now");
    enterPhase(ctx.state, "main2");
    say(ctx, `${turnName(ctx.state)}: ${PHASE_NAMES.main2}`, { kind: "turn" });
  },

  random(ctx, { kind }) {
    const { state, seat } = ctx;
    const who = nameOf(state, seat);
    if (kind === "coin") return say(ctx, `${who} flips a coin: ${randomInt(state, 2) ? "heads" : "tails"}`);
    if (kind === "opponent") {
      const choices = opponentsOf(state, seat).filter((other) => !state.players[other].eliminated);
      if (choices.length === 0) refuse("You have no opponents left");
      return say(ctx, `${who} picks an opponent at random: ${nameOf(state, choices[randomInt(state, choices.length)])}`);
    }
    const sides = kind === "d6" ? 6 : 20;
    say(ctx, `${who} rolls a d${sides}: ${randomInt(state, sides) + 1}`);
  },
  chat(ctx, { text }) {
    if (!text) refuse("Write a message first");
    addLog(ctx.state, ctx.seat, text, { kind: "chat" });
  },
  answer(ctx, { request: id, accept }) {
    const { state, seat } = ctx;
    const request = state.requests.find((r) => r.id === id) ?? refuse("That request is gone");
    const away = seat === state.organizer && !state.players[request.to].connected;
    const withdraws = seat === request.from && !accept;
    if (!mayActFor(state, seat, request.to) && !away && !withdraws) refuse(`${nameOf(state, request.to)} answers this`);
    const override = !mayActFor(state, seat, request.to) && !withdraws;
    if (accept) {
      if (override) keepSecrets(state, request.action);
      try {
        // Cards may have changed hands since: then it is no longer this player's to allow.
        if (splitByOwner(state, request.from, request.action).some(([owner]) => owner !== request.to)) refuse("Those cards changed hands");
        // Handlers check before they change anything, so a stale request has no half effect.
        run({ state, seat: request.from, override: false }, request.action);
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        state.requests = state.requests.filter((r) => r !== request);
        return notice(state, `A request no longer applies: ${request.summary}`);
      }
    }
    state.requests = state.requests.filter((r) => r !== request);
    addLog(state, seat, `${nameOf(state, seat)} ${withdraws ? "withdraws" : accept ? "allows" : "declines"}: ${request.summary}`, override ? { kind: "override" } : {});
  },
  delegate(ctx, { to }) {
    const { state, seat } = ctx;
    if (to === seat) refuse("Choose another player");
    if (to !== null && state.players[to].eliminated) refuse("That player is out of the game");
    if (state.players[seat].delegate === to) refuse("Nothing to change");
    state.players[seat].delegate = to;
    say(ctx, to === null ? `${nameOf(state, seat)} plays for themselves again` : `${nameOf(state, to)} may now act for ${nameOf(state, seat)}`);
  },
  concede(ctx) { eliminate(ctx, ctx.seat, "conceded"); },
  eliminate(ctx, { seat, reason }) {
    if (seat !== ctx.seat && ctx.seat !== ctx.state.organizer) refuse("Only the organizer can do that");
    eliminate(ctx, seat, reason);
  },
  removeMyCards(ctx, action) {
    const { state } = ctx;
    const seat = action.seat ?? ctx.seat;
    const player = state.players[seat];
    if (!player.cleanupPending) refuse(player.eliminated ? "Those cards are already gone" : `${player.name} is still in the game`);
    if (seat !== ctx.seat) {
      if (ctx.seat !== state.organizer) refuse("Only the organizer can do that");
      if (player.connected && player.kind === "human") refuse(`${player.name} is here and removes their own cards`);
    }
    for (const card of Object.values(state.cards)) if (card.owner === seat && state.cards[card.id] === card) removeCard(state, card);
    // What they had borrowed goes home.
    for (const id of [...player.battlefield]) changeController(state, state.cards[id], state.cards[id].owner);
    state.stack = state.stack.filter((item) => item.cardId === null || state.cards[item.cardId] || item.controller !== seat);
    player.cleanupPending = false;
    if (state.combatStep) updateCombatStep(state);
    addLog(state, ctx.seat, seat === ctx.seat ? `${player.name} removes all their cards` : `${nameOf(state, ctx.seat)} removes the cards of ${player.name}`, { kind: seat === ctx.seat ? "action" : "override" });
    finishIfDecided(state);
  },
  declareOutcome(ctx, { kind, seats }) {
    const { state, seat } = ctx;
    if (seat !== state.organizer) refuse("Only the organizer can do that");
    if (kind === "win" && seats.length === 0) refuse("Choose who won");
    declare(state, { kind, seats, text: kind === "win" ? `${names(state, seats)} ${seats.length === 1 ? "wins" : "win"} the game` : "The game is a draw" });
  },
  reopen(ctx) {
    const { state, seat } = ctx;
    if (seat !== state.organizer) refuse("Only the organizer can do that");
    if (!state.outcome) refuse("The game is still going");
    state.outcome = null;
    state.decided = null;
    state.status = state.turn === 0 ? "mulligan" : "playing";
    say(ctx, `${nameOf(state, seat)} reopens the game`, { kind: "override" });
    startIfReady(state);
    if (state.status === "playing" && activeSeats(state).length === 0 && state.players.some((p) => !p.eliminated)) startTurn(state, nextActive(state));
  },
  setRules(ctx, { rules }) {
    const { state, seat } = ctx;
    if (seat !== state.organizer) refuse("Only the organizer can do that");
    const changed = Object.entries(rules).filter(([name, value]) => state.rules[name as keyof TableRules] !== value);
    if (changed.length === 0) refuse("Nothing to change");
    Object.assign(state.rules, rules);
    if (rules.life !== undefined && state.status === "mulligan") for (const player of state.players) player.life = rules.life;
    say(ctx, `${nameOf(state, seat)} changes the table rules: ${changed.map(([name, value]) => `${RULE_NAMES[name as keyof TableRules]} ${value === true ? "on" : value === false ? "off" : value}`).join(", ")}`, { kind: "override" });
  },
  passOrganizer(ctx, { to }) {
    const { state, seat } = ctx;
    const claims = to === seat && !state.players[state.organizer].connected;
    if (seat !== state.organizer && !claims) refuse("Only the organizer can do that");
    if (to === state.organizer) refuse(`${nameOf(state, to)} is already the organizer`);
    if (state.players[to].kind === "bot") refuse("A bot cannot be the organizer");
    state.organizer = to;
    say(ctx, `${nameOf(state, to)} is now the organizer`, { kind: "override" });
  },
};

const RULE_NAMES: Record<keyof TableRules, string> = {
  life: "starting life", poison: "poison to lose", commanderDamage: "commander damage to lose", startingHand: "starting hand", freeMulligan: "free mulligan",
  autoSteps: "automatic steps", consent: "changes to other players",
};

/** Keeps a definition and returns its id. Different content under a taken id gets an id of its own, so nobody can redefine another player's card. */
function storeDef(state: GameState, def: CardDef): string {
  for (let i = 0; ; i++) {
    const stored = i ? { ...def, id: `${def.id}:${i}` } : def;
    if (!Object.hasOwn(state.defs, stored.id)) state.defs[stored.id] = stored;
    else if (JSON.stringify(state.defs[stored.id]) !== JSON.stringify(stored)) continue;
    return stored.id;
  }
}

/** Token definitions live apart from deck cards, so making a token never tells whether a card is in someone's deck. */
const storeToken = (state: GameState, def: CardDef): string => storeDef(state, { ...def, id: `token:${def.id}` });

const MAX_CARDS = 5000;

function requireRoom(state: GameState, count: number): void {
  if (Object.keys(state.cards).length + count > MAX_CARDS) refuse("The table is full. Use a counter or a note to track more tokens");
}

function makeTokens(ctx: Context, defId: string, face: number, count: number, tapped: boolean): void {
  const { state, seat } = ctx;
  const batch: GameCard[] = [];
  const list = state.players[seat].battlefield;
  for (let i = 0; i < count; i++) {
    const order = list.length ? state.cards[list[list.length - 1]].order + 1 : 0;
    const card = newCard(state, defId, seat, "battlefield", { isToken: true, face, order: order + i, tapped });
    card.counters = startingCounters(state, card);
    batch.push(card);
  }
  for (const card of batch) {
    list.push(card.id);
    entered(state, card);
  }
}

function applyCombat(ctx: Context, preview: ReturnType<typeof previewCombat>): void {
  const { state } = ctx;
  const nameById = (id: CardId) => publicName(state, state.cards[id]);
  for (const hit of preview.damageToPlayers) {
    const poison = hit.poison ? ` and ${hit.poison} poison` : "";
    say(ctx, `${nameById(hit.source)} deals ${hit.infect ? "" : `${hit.amount} damage`}${hit.infect ? poison.replace(" and ", "") : poison} to ${turnName(state, hit.seat)}`, { cardId: hit.source });
    if (!hit.infect) changeLife(state, hit.seat, -hit.amount);
    raise(state, { kind: "damages", seat: hit.seat, amount: hit.amount, times: 1, card: { ...state.cards[hit.source] } });
    if (hit.poison) changePoison(state, hit.seat, hit.poison);
    if (hit.commander) changeCommanderDamage(state, hit.seat, hit.commander, hit.amount);
  }
  for (const hit of preview.damageToCards) {
    const card = state.cards[hit.card];
    say(ctx, `${nameById(hit.source)} deals ${hit.amount} damage to ${nameById(hit.card)}`, { cardId: hit.source });
    if (card.counters.Loyalty && !isType(state, card, "creature")) addCounters(card, "Loyalty", -hit.amount);
    else if (card.counters.Defense) addCounters(card, "Defense", -hit.amount);
    else if (hit.counters) addCounters(card, "-1/-1", hit.amount);
    else card.damage += hit.amount;
  }
  for (const gain of preview.lifegain) {
    say(ctx, `${turnName(state, gain.seat)} gains ${gain.amount} life from ${nameById(gain.source)}`);
    changeLife(state, gain.seat, gain.amount);
  }
  for (const id of preview.deaths) {
    const card = state.cards[id];
    // An Aura that is also dying may already have fallen off.
    if (card?.zone !== "battlefield") continue;
    const name = publicName(state, card);
    moveCard(state, card, "graveyard");
    say(ctx, `${name} dies`, { cardId: id });
  }
}
