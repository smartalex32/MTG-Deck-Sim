// Low-level state: random numbers, cloning, the log, and moving cards between zones.
import type { CardData } from "../cards/types.ts";
import { opponentsOf, seatLabel } from "./presets.ts";
import { battlefield, faceOf } from "./table.ts";
import { entersTappedNow, GRAVE_GUARD, infoOf, isType, startingCounters } from "./text.ts";
import type { CardDef, CardId, GameCard, GameEvent, GameState, LogEntry, PlayerState, Seat, Zone } from "./types.ts";

/* ---------- random ---------- */

const HIGH_BITS = 2 ** 21;

/** A whole number state of 53 bits: outputs must not be easy to run backwards, ids are public. */
export const seedRng = (seed: number): number => (Number.isFinite(seed) ? Math.floor(Math.abs(seed)) % (HIGH_BITS * 2 ** 32) : 1);

function next(state: GameState): number {
  let low = state.rng >>> 0;
  let high = Math.floor(state.rng / 2 ** 32);
  const sum = low + 0x9e3779b9;
  low = sum >>> 0;
  if (sum > 0xffffffff) high = (high + 1) % HIGH_BITS;
  state.rng = high * 2 ** 32 + low;
  let h = Math.imul(low ^ (low >>> 16), 0x85ebca6b) ^ Math.imul(high + 0x3c6ef372, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) + Math.imul(high ^ 0x5bd1e995, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x9e3779b1);
  return (h ^ (h >>> 15)) >>> 0;
}

export const randomInt = (state: GameState, below: number): number => Math.floor((next(state) / 2 ** 32) * below);

export function randomId(state: GameState, taken?: object): string {
  for (;;) {
    const id = `${next(state).toString(36).padStart(7, "0")}${next(state).toString(36).padStart(7, "0")}`;
    if (!taken || !(id in taken)) return id;
  }
}

/* ---------- cloning and log ---------- */

/** Copies everything the engine mutates. Defs, log entries, counters and target lists are replaced, never edited. */
export function cloneState(state: GameState): GameState {
  const cards: Record<CardId, GameCard> = {};
  for (const id in state.cards) cards[id] = { ...state.cards[id] };
  return {
    ...state,
    rules: { ...state.rules },
    players: state.players.map((p) => ({
      ...p, mana: { ...p.mana }, library: p.library.slice(), hand: p.hand.slice(), graveyard: p.graveyard.slice(),
      exile: p.exile.slice(), command: p.command.slice(), battlefield: p.battlefield.slice(),
    })),
    cards,
    defs: { ...state.defs },
    stack: state.stack.map((item) => ({ ...item })),
    requests: state.requests.slice(),
    log: state.log.slice(),
    resolved: state.resolved && { ...state.resolved },
    ...(state.events && { events: state.events.slice() }),
    ...(state.permits && { permits: state.permits.slice() }),
    ...(state.waiting && { waiting: state.waiting.map((item) => ({ ...item })) }),
  };
}

/** Remembers what happened, for the abilities that watch for it. Nothing counts before the game starts. */
export function raise(state: GameState, event: GameEvent): void {
  if (state.status !== "playing") return;
  (state.events ??= []).push(event);
  // Only public characteristics at the time of the event survive a zone change.
  let mark: string | undefined;
  if (event.kind === "enters" && event.card && isType(state, event.card, "creature")) {
    mark = `entered:${event.seat}:${event.card.id}:${[...infoOf(state, event.card).types].join(":")}`;
  } else if (event.kind === "dies") mark = "creatureDied";
  else if (event.kind === "leaves") mark = `left:${event.seat}`;
  if (mark && !state.handled?.includes(mark)) state.handled = [...(state.handled ?? []), mark];
}

const LOG_LIMIT = 1000;

export function addLog(state: GameState, seat: Seat | null, text: string, more: Partial<Pick<LogEntry, "kind" | "visibleTo" | "publicText" | "cardId">> = {}): void {
  const last = state.log[state.log.length - 1];
  state.log.push({ seq: last ? last.seq + 1 : 1, seat, turn: state.turn, text, kind: "action", visibleTo: null, ...more });
  if (state.log.length > LOG_LIMIT + 100) state.log.splice(0, 100);
}

export const notice = (state: GameState, text: string): void => addLog(state, null, text, { kind: "notice" });
export const nameOf = (state: GameState, seat: Seat): string => seatLabel(state, seat);

/* ---------- definitions ---------- */

/** Pictures only come from Scryfall's card host, so a guest's deck cannot make you load anything else. */
export function safeImage(url: unknown): string {
  // The parser drops tabs and line breaks, so what it checks would not be what was given.
  if (typeof url !== "string" || url.length > 500 || /[\u0000-\u0020\u007f]/.test(url)) return "";
  const parsed = URL.canParse(url) ? new URL(url) : null;
  return parsed?.origin === "https://cards.scryfall.io" ? parsed.href : "";
}

// A simulation reuses the same immutable deck for many games. Keep the
// sanitized faces stable so the text and mana readers can reuse their work.
const definitions = new WeakMap<CardData, CardDef>();

export function toCardDef(card: CardData): CardDef {
  const saved = definitions.get(card);
  if (saved) return saved;
  const def = {
    id: card.id, oracleId: card.oracleId, name: card.name, layout: card.layout, cmc: card.cmc, colors: card.colors,
    colorIdentity: card.colorIdentity, producedMana: card.producedMana, keywords: card.keywords, tokens: card.tokens,
    faces: card.faces.map((face) => ({ ...face, image: safeImage(face.image), imageSmall: safeImage(face.imageSmall), art: safeImage(face.art) })),
  };
  definitions.set(card, def);
  return def;
}

/* ---------- zones ---------- */

export function newCard(state: GameState, defId: string, owner: Seat, zone: Zone, more: Partial<GameCard> = {}): GameCard {
  const card: GameCard = {
    id: randomId(state, state.cards), defId, owner, controller: owner, zone, face: 0, faceDown: false, tapped: false, counters: {}, damage: 0,
    sinceTurn: state.turn, attachedTo: null, isCommander: false, isToken: false, commanderCasts: 0, attacking: null, blocking: null, blocked: false,
    pumpP: 0, pumpT: 0, revealedTo: [], phasedOut: false, note: "", order: 0, ...more,
  };
  state.cards[card.id] = card;
  return card;
}

function zoneList(state: GameState, card: GameCard): CardId[] {
  if (card.zone === "stack") return [];
  return card.zone === "battlefield" ? state.players[card.controller].battlefield : state.players[card.owner][card.zone];
}

function renamed(state: GameState, card: GameCard): GameCard {
  delete state.cards[card.id];
  const copy = { ...card, id: randomId(state, state.cards) };
  state.cards[copy.id] = copy;
  return copy;
}

/** Shuffles and gives every card a new id, so nobody can follow a card through it. */
export function shuffleLibrary(state: GameState, player: PlayerState): void {
  const { library } = player;
  for (let i = library.length - 1; i > 0; i--) {
    const j = randomInt(state, i + 1);
    [library[i], library[j]] = [library[j], library[i]];
  }
  for (let i = 0; i < library.length; i++) {
    const card = renamed(state, state.cards[library[i]]);
    card.revealedTo = [];
    library[i] = card.id;
  }
}

export function clearCombat(state: GameState): void {
  for (const card of battlefield(state)) {
    card.attacking = null;
    card.blocking = null;
    card.blocked = false;
  }
  state.blocksDone = [];
}

interface Placement {
  readonly controller?: Seat;
  /** Position from the top for the library; default is the top there and the end elsewhere. */
  readonly index?: number;
  readonly faceDown?: boolean;
  readonly tapped?: boolean;
  readonly face?: number;
  readonly x?: number;
}

/** Takes a card out of its zone and forgets everything the zone gave it. */
function lift(state: GameState, card: GameCard): void {
  if (card.zone === "stack") state.stack = state.stack.filter((item) => !(item.kind === "spell" && item.cardId === card.id));
  else {
    const list = zoneList(state, card);
    list.splice(list.indexOf(card.id), 1);
  }
  const wasOnBattlefield = card.zone === "battlefield";
  if (card.zone === "exile") {
    forgetPermit(state, card.id);
    for (const source of battlefield(state)) if (source.returns?.includes(card.id)) source.returns = source.returns.filter((id) => id !== card.id);
  }
  if (wasOnBattlefield) {
    releaseControl(state, card);
    for (const id of card.returns ?? []) {
      const back = state.cards[id];
      if (back?.zone !== "exile" || state.players[back.owner].eliminated) continue;
      moveCard(state, back, "battlefield", { tapped: entersTappedNow(faceOf(state, back), state, back.owner) });
      addLog(state, null, `${faceOf(state, back).name} returns to the battlefield`, { cardId: id });
    }
  }
  delete card.returns;
  delete card.blank;
  delete card.gains;
  delete card.uncreature;
  delete card.linked;
  delete card.chosenType;
  Object.assign(card, {
    controller: card.owner, face: 0, faceDown: false, tapped: false, counters: {}, damage: 0, attachedTo: null, attacking: null, blocking: null,
    blocked: false, pumpP: 0, pumpT: 0, revealedTo: [], phasedOut: false, note: "", order: 0,
  } satisfies Partial<GameCard>);
  if (!wasOnBattlefield) return;
  const fallen: GameCard[] = [];
  for (const other of battlefield(state)) {
    if (other.blocking === card.id) other.blocking = null;
    if (other.attachedTo !== card.id) continue;
    other.attachedTo = null;
    if (isType(state, other, "aura") && !isType(state, other, "creature")) fallen.push(other);
  }
  for (const aura of fallen) moveCard(state, aura, "graveyard");
}

/** Nobody may play it any longer. A question about casting it goes with it. */
function forgetPermit(state: GameState, id: CardId): void {
  if (state.permits) state.permits = state.permits.filter((permit) => permit.card !== id);
  if (state.permits?.length === 0) delete state.permits;
  if (state.waiting) state.waiting = state.waiting.filter((item) => !(item.how === "castFound" && item.subject === id));
  if (state.waiting?.length === 0) delete state.waiting;
}

/** Removes a card from the game for good. */
export function removeCard(state: GameState, card: GameCard): void {
  lift(state, card);
  delete state.cards[card.id];
}

/** Moves a card and returns it, or null when it was a token that stops existing. */
export function moveCard(state: GameState, card: GameCard, to: Zone, place: Placement = {}): GameCard | null {
  // Its host may have left in the same move and taken this token along.
  if (state.cards[card.id] !== card) return null;
  const from = card.zone;
  const guard = to === "graveyard" && !card.isToken ? graveGuard(state, card.owner) : null;
  if (guard) {
    const discarded = from === "hand";
    const exiled = moveCard(state, card, "exile")!;
    exiled.counters = { Void: 1 };
    addLog(state, null, `${faceOf(state, guard).name}: ${state.defs[exiled.defId].name} goes to exile with a void counter instead`, { cardId: exiled.id });
    if (discarded) raise(state, { kind: "discards", seat: exiled.owner, amount: 1, times: 1, card: { ...exiled } });
    return exiled;
  }
  if (to === "graveyard" && !card.isToken && from !== "graveyard" && state.fromGrave?.includes(card.owner)) {
    const exiled = moveCard(state, card, "exile")!;
    if (from === "hand") raise(state, { kind: "discards", seat: exiled.owner, amount: 1, times: 1, card: { ...exiled } });
    return exiled;
  }
  const died = from === "battlefield" && !card.faceDown && !card.blank && isType(state, card, "creature");
  if (from === "battlefield" && to !== "battlefield" && !card.phasedOut) {
    const previous = { seat: card.controller, amount: 1, times: 1, card: { ...card } };
    raise(state, { kind: "leaves", ...previous });
    if (to === "graveyard" && isType(state, card, "creature")) raise(state, { kind: "dies", ...previous });
  }
  if (from === "graveyard" && to !== from) raise(state, { kind: "leavesGrave", seat: card.owner, amount: 1, times: 1 });
  const face = place.face ?? (card.zone === "stack" && to === "battlefield" ? card.face : 0);
  lift(state, card);
  if (card.isToken && to !== "battlefield" && to !== "stack") {
    delete state.cards[card.id];
    return null;
  }
  // A new id wherever the old one would tell people which hidden card this is.
  const moved = to === "library" || place.faceDown ? renamed(state, card) : card;
  moved.zone = to;
  moved.faceDown = place.faceDown ?? false;
  moved.face = face;
  if (to === "stack") {
    moved.controller = place.controller ?? moved.owner;
    return moved;
  }
  if (to === "battlefield") {
    moved.controller = place.controller ?? moved.owner;
    enter(state, moved, place);
  }
  const list = zoneList(state, moved);
  if (to === "library") list.splice(place.index ?? 0, 0, moved.id);
  else list.push(moved.id);
  if (to === "battlefield" && from !== to) entered(state, moved, from);
  if (to === "graveyard" && from !== "graveyard") {
    const event = { seat: moved.owner, amount: 1, times: 1, card: { ...moved }, from, ...(died && { died }) };
    if (from === "hand") raise(state, { kind: "discards", ...event });
    raise(state, { kind: "buried", ...event });
  }
  return moved;
}

export function entered(state: GameState, card: GameCard, from?: Zone): void {
  const event = { seat: card.controller, amount: 1, times: 1, card: { ...card } };
  raise(state, { kind: "enters", ...event });
  if (isType(state, card, "land")) raise(state, { kind: "landfall", ...event, from });
}

/** An opponent's permanent that exiles whatever would go to this player's graveyard. */
function graveGuard(state: GameState, owner: Seat): GameCard | null {
  if (state.status !== "playing") return null;
  for (const seat of opponentsOf(state, owner)) for (const id of state.players[seat].battlefield) {
    const card = state.cards[id];
    if (!card.faceDown && !card.phasedOut && infoOf(state, card).text.includes(GRAVE_GUARD)) return card;
  }
  return null;
}

function enter(state: GameState, card: GameCard, place: Placement): void {
  const others = state.players[card.controller].battlefield;
  card.order = others.length ? state.cards[others[others.length - 1]].order + 1 : 0;
  card.sinceTurn = state.turn;
  card.tapped = place.tapped ?? false;
  if (card.faceDown) return;
  card.counters = startingCounters(state, card, place.x);
}

export function releaseControl(state: GameState, aura: GameCard): void {
  const host = aura.attachedTo && state.cards[aura.attachedTo];
  const previous = aura.previousController;
  if (host && previous !== undefined && host.controller === aura.controller && host.controller !== previous && !state.players[previous].eliminated) changeController(state, host, previous);
  delete aura.previousController;
}

export function changeController(state: GameState, card: GameCard, to: Seat): void {
  const list = zoneList(state, card);
  list.splice(list.indexOf(card.id), 1);
  Object.assign(card, { controller: to, sinceTurn: state.turn, attacking: null, blocking: null, blocked: false });
  const target = state.players[to].battlefield;
  card.order = target.length ? state.cards[target[target.length - 1]].order + 1 : 0;
  target.push(card.id);
}
