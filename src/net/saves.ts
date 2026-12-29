// Games kept in the host's browser, so a table can be reopened later under the same code.
import type { KvBackend } from "../cards/kv.ts";
import { indexedDbKv, memoryKv } from "../cards/kv.ts";
import { PRESETS } from "../game/presets.ts";
import { parseSaved } from "../game/session.ts";
import type { ConsentRequest, Delayed, Permit, GameCard, GameState, LogEntry, PlayerState, PresetId, StackItem, TableRules, Waiting } from "../game/types.ts";
import { PHASES } from "../game/types.ts";
import { viewFor } from "../game/view.ts";
import { sha256 } from "./hash.ts";
import type { Check, ShapeOf } from "./protocol.ts";
import { bool, cardDef, has, int, isCode, isRecord, list, newCode, oneOf, opt, str } from "./protocol.ts";
import type { LobbyChat, LobbyState, Room, RoomSeat } from "./room.ts";
import { OLD_CODES } from "./room.ts";

export interface SavedGame {
  readonly app: "decklab-game";
  readonly schema: 2;
  readonly savedAt: string;
  readonly room: Room;
  /** What the session's serialize() returned. Null while still in the lobby. */
  readonly session: string | null;
  readonly summary: SavedGameSummary;
}

export interface SavedGameSummary {
  readonly id: string;
  readonly code: string;
  readonly preset: PresetId;
  readonly status: LobbyState["status"];
  readonly turn: number;
  readonly players: readonly { readonly name: string; readonly deckName: string | null; readonly bot: boolean }[];
  readonly savedAt: string;
}

export const summarize = (room: Room, state: GameState | null, savedAt: string): SavedGameSummary => ({
  id: room.id,
  code: room.codes[0],
  preset: room.preset,
  status: !state ? "lobby" : state.status === "finished" ? "finished" : "playing",
  turn: state?.turn ?? 0,
  players: room.seats.filter((seat) => seat.kind !== "open").map((seat) => ({ name: seat.name, deckName: seat.deck?.name ?? null, bot: seat.kind === "bot" })),
  savedAt,
});

/* ---------- reading what was stored ---------- */

const orNull = (check: Check): Check => (value) => value === null || check(value);
const code: Check = (value) => typeof value === "string" && isCode(value);
const date: Check = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
/** Whole ids only: the store finds games by how their key starts. */
const id: Check = (value) => typeof value === "string" && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
const preset: Check = (value) => typeof value === "string" && Object.hasOwn(PRESETS, value);
const key: Check = (value) => typeof value === "string" && /^[\da-f]{64}$/.test(value);
const total = int(0, 1_000_000_000);

const summaryShape: ShapeOf<SavedGameSummary> = {
  id, code, preset, savedAt: date,
  status: oneOf("lobby", "playing", "finished"),
  turn: total,
  players: list(has({ name: str(200), deckName: orNull(str(200)), bot: bool }), 6),
};
const rules: ShapeOf<TableRules> = {
  life: total, poison: total, commanderDamage: total, startingHand: total, freeMulligan: bool, autoSteps: bool, consent: oneOf("ask", "trust"),
};
const cards = list(has({ card: has(cardDef), qty: int(1, 1_000) }), 5_000);
const seat: ShapeOf<RoomSeat> = {
  kind: oneOf("open", "human", "bot"),
  name: str(200),
  key: orNull(key),
  deck: orNull(has({ deckId: str(80), name: str(200), commanders: cards, main: cards, side: cards, warnings: list(str(2_000), 1_000) })),
  ready: bool,
  standIn: orNull(oneOf("bot", "player")),
};
const chat: ShapeOf<LobbyChat> = { seat: orNull(int(0, 5)), name: str(200), text: str(1_000) };
const roomShape: ShapeOf<Room> = {
  id, preset, rules: has(rules),
  codes: (value) => list(code, OLD_CODES + 1)(value) && (value as unknown[]).length > 0,
  seats: list(has(seat), 6),
  local: list(key, 6),
  locked: bool,
  gameId: orNull(str(80)),
  fastBots: bool,
  chat: list(has(chat), 50),
};

const any = str(10_000);
const each = (check: Check): Check => (value) => isRecord(value) && Object.values(value).every(check);
const number: Check = (value) => typeof value === "number";
const ids = list(any, 10_000);

/** The game itself, for this many players. A field of the wrong kind would only fail later, in the middle of a turn. */
function stateShape(players: number): Record<string, Check> {
  const seat = int(0, players - 1);
  const seats = list(seat, players);
  const card: ShapeOf<GameCard> = {
    id: any, defId: any, owner: seat, controller: seat, zone: oneOf("library", "hand", "battlefield", "graveyard", "exile", "command", "stack"),
    face: total, faceDown: bool, tapped: bool, counters: each(number), damage: number, sinceTurn: number, attachedTo: orNull(any), isCommander: bool, isToken: bool,
    commanderCasts: number, attacking: orNull(has({ kind: oneOf("seat", "card") })), blocking: orNull(any), blocked: opt(bool), pumpP: number, pumpT: number,
    revealedTo: list(int(-1, players - 1), 10), phasedOut: bool, blank: opt(any), gains: opt(list(any, 100)), uncreature: opt(bool), linked: opt(any), returns: opt(ids), previousController: opt(seat), chosenType: opt(str(40)), note: any, order: number,
  };
  const player: ShapeOf<PlayerState> = {
    seat, name: any, kind: oneOf("human", "bot"), team: orNull(number), deckName: any, houseRule: bool, life: number, poison: number, counters: each(number), mana: each(number), nextMainMana: opt(total),
    commanderDamage: each(number), landsPlayed: number, mulligans: number, kept: bool, eliminated: bool, drewEmpty: opt(bool), lostLife: opt(number), gainedLife: opt(number), drewCards: opt(number), cleanupPending: bool, connected: bool, delegate: orNull(seat),
    library: ids, hand: ids, graveyard: ids, exile: ids, command: ids, battlefield: ids,
  };
  const item: ShapeOf<StackItem> = {
    id: any, kind: oneOf("spell", "ability"), controller: seat, cardId: orNull(any), text: any, targets: list(has({ kind: oneOf("card", "seat", "stack") }), 100),
    x: opt(number), from: opt(any), kicked: opt(bool), bargained: opt(bool), defId: opt(any), face: opt(total), holds: seats, oks: seats,
  };
  const request: ShapeOf<ConsentRequest> = { id: any, from: seat, to: seat, summary: any, action: has({ type: any }) };
  const entry: ShapeOf<LogEntry> = {
    seq: number, seat: orNull(seat), turn: number, text: any, kind: oneOf("action", "turn", "chat", "notice", "override"), visibleTo: orNull(seats), publicText: opt(any), cardId: opt(any),
  };
  const waiting: ShapeOf<Waiting> = {
    id: any, seat, kind: oneOf("trigger", "discard", "sacrifice", "punish", "choose"), cardId: orNull(any), defId: any, face: total, text: any, player: opt(seat), amount: opt(number), subject: opt(any),
    how: opt(oneOf("returnLand", "creatureType", "payLife", "discardFor", "sacrificeFor", "imprint", "begin", "offer", "match", "revive", "regrow", "free", "castFound", "retarget", "seek", "counterTax", "inspect", "showHand", "attacking")), to: opt(oneOf("top", "cast", "exile", "hand", "battlefield", "tapped", "graveyard")), bargained: opt(bool),
    count: opt(number), what: opt(any), times: number, unsure: opt(bool), optional: opt(bool), privateHand: opt(ids), used: opt(list(number, 10)),
  };
  const delayed: ShapeOf<Delayed> = { seat: orNull(seat), cards: list(has({ id: any, to: seat }), 10_000), discard: seats, name: any };
  const permit: ShapeOf<Permit> = { seat, card: any, free: opt(bool), anyMana: opt(bool), untilNextTurn: opt(bool), turn: opt(number) };
  const outcome = opt(orNull(has({ kind: oneOf("win", "draw"), seats, text: any })));
  const state: ShapeOf<GameState> = {
    schema: oneOf(1), id: any, preset, rules: has(rules), status: oneOf("mulligan", "playing", "finished"), revision: total, turn: total, active: seat, phase: oneOf(...PHASES),
    combatStep: orNull(oneOf("attackers", "blockers", "damage")), blocksDone: seats, players: list(has(player), players), cards: each(has(card)),
    // Tokens get longer ids than the cards people bring.
    defs: each(has({ ...cardDef, id: any, oracleId: any })), stack: list(has(item), 10_000), requests: list(has(request), 1_000), log: list(has(entry), 100_000),
    outcome, decided: outcome, searching: orNull(seat), searchOf: opt(seat), organizer: seat, resolved: opt(orNull(has({ seat, defId: any, targets: list(has({}), 100), done: number, text: any, kicked: opt(bool), applied: opt(bool) }))), drawnTurn: opt(number),
    waiting: opt(list(has(waiting), 1_000)), handled: opt(list(any, 10_000)), drew: opt(seats), delayed: opt(list(has(delayed), 1_000)), permits: opt(list(has(permit), 1_000)), fromGrave: opt(seats), extraTurns: opt(list(seat, 10_000)), resumeAfter: opt(seat), events: opt(list(any, 0)), round: opt(total), first: opt(seat), rng: number,
  };
  return state;
}

/** Whether a game can be played on: right kinds of values, and everything it refers to exists. */
function playable(state: GameState): boolean {
  if (!has(stateShape(state.players.length))(state)) return false;
  try {
    return state.players.every(({ seat }, index) => seat === index && viewFor(state, seat)) && state.stack.every(({ kind, cardId }) => kind === "ability" || state.cards[cardId!]);
  } catch {
    return false;
  }
}

/** Schema 1 kept the seats' secrets themselves instead of their hashes. */
function upgrade(game: unknown): unknown {
  if (!isRecord(game) || game.schema !== 1) return game;
  const old = game as { room: { local: string[]; seats: { secret: string | null }[] } };
  const seats = old.room.seats.map(({ secret, ...rest }) => ({ ...rest, key: secret && sha256(secret) }));
  return { ...game, schema: 2, room: { ...old.room, seats, local: old.room.local.map(sha256) } };
}

/** Checks a save file from outside. Its summary is made anew, so the list shows what is really in it. */
function readFile(file: unknown): SavedGame | null {
  const { room, session, savedAt } = upgrade(file) as SavedGame;
  if (!has(roomShape)(room) || !date(savedAt)) return null;
  const { minSeats, maxSeats } = PRESETS[room.preset];
  if (room.seats.length < minSeats || room.seats.length > maxSeats) return null;
  if (!room.local.every((own) => room.seats.some((each) => each.key === own))) return null;
  const state = session === null ? null : parseSaved(session);
  if (session !== null && (!state || state.preset !== room.preset || state.players.length !== room.seats.length || !playable(state) || room.seats.some(({ kind }) => kind === "open"))) return null;
  return { app: "decklab-game", schema: 2, savedAt, room, session, summary: summarize(room, state, savedAt) };
}

/* ---------- storage ---------- */

export interface GameStore {
  list(): Promise<SavedGameSummary[]>;
  load(id: string): Promise<SavedGame | null>;
  save(game: SavedGame): Promise<void>;
  delete(id: string): Promise<void>;
}

const GAMES = "games";
const INDEX = "index";

export function gameStore(kv: Promise<KvBackend>): GameStore {
  return {
    async list() {
      // One damaged entry must not hide the others.
      const all = (await (await kv).all(INDEX)).filter(has(summaryShape)) as SavedGameSummary[];
      return all.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    },
    async load(id) {
      const [game] = await (await kv).all(GAMES, id);
      return (upgrade(game) as SavedGame | undefined) ?? null;
    },
    async save(game) {
      const key = game.room.id;
      await (await kv).write([
        { store: GAMES, key, value: game },
        { store: INDEX, key, value: game.summary },
      ]);
    },
    async delete(id) {
      await (await kv).write([
        { store: GAMES, key: id },
        { store: INDEX, key: id },
      ]);
    },
  };
}

let shared: GameStore | null = null;
/** This browser's saved games. Without IndexedDB they last until the page closes. */
export const defaultStore = (): GameStore =>
  (shared ??= gameStore(indexedDbKv("decklab-games", [GAMES, INDEX]).then((kv) => kv ?? memoryKv())));

/** How long a page that is closing or reloading gets to let go of its game. */
const HOLD_MS = 1_500;

/** Reserves a game for this tab until the returned function is called. Null when another tab has it open. */
export function holdGame(id: string): Promise<(() => void) | null> {
  const { locks } = navigator;
  if (!locks) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    locks.request(`decklab-game-${id}`, { signal: AbortSignal.timeout(HOLD_MS) }, () => new Promise<void>((release) => resolve(release))).catch(() => resolve(null));
  });
}

export const listSavedGames = (store = defaultStore()): Promise<SavedGameSummary[]> => store.list();
export const deleteGame = (id: string, store = defaultStore()): Promise<void> => store.delete(id);

/** The save file as text. It contains every hidden card: keep it private. */
export async function exportGame(id: string, store = defaultStore()): Promise<string> {
  const game = await store.load(id);
  if (!game) throw new Error("That game is no longer saved here.");
  return JSON.stringify(game);
}

/** Stores a save file and returns its game id for resumeGame. A game that is already here stays as it is. */
export async function importGame(text: string, store = defaultStore()): Promise<string> {
  let file: unknown;
  let game: SavedGame | null = null;
  try {
    file = JSON.parse(text);
    if (isRecord(file) && file.app === "decklab-game") game = readFile(file);
  } catch {
    // Reported below.
  }
  if (!isRecord(file) || file.app !== "decklab-game") throw new Error("This is not a DeckLab game file.");
  if (typeof file.schema === "number" && file.schema > 2) throw new Error("This game file is from a newer version of DeckLab.");
  if (!game) throw new Error("This game file is damaged.");
  if (await store.load(game.room.id)) {
    // A code of its own, so both can be open. Players still find their seat under the old one.
    const [id, code] = [crypto.randomUUID(), newCode()];
    game = { ...game, room: { ...game.room, id, codes: [code, ...game.room.codes].slice(0, OLD_CODES + 1) }, summary: { ...game.summary, id, code } };
  }
  await store.save(game);
  return game.room.id;
}
