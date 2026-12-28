// The table before and around a game: seats, people, decks. Plain data plus operations on it.
// Everything here is the host's own copy; lobbyOf() is what other people may see.
import type { Color } from "../cards/types.ts";
import { COLORS } from "../cards/types.ts";
import type { GameDeckCopy } from "../deck/types.ts";
import type { PresetId, Seat, TableRules } from "../game/types.ts";
import { defaultRules, PRESETS, teamOf } from "../game/presets.ts";
import type { Result } from "./protocol.ts";
import { fail, newCode, OK } from "./protocol.ts";

export interface LobbySeat {
  readonly index: Seat;
  readonly name: string;
  readonly kind: "open" | "human" | "bot";
  readonly team: number | null;
  readonly deckName: string | null;
  readonly commanders: readonly string[];
  /** A card whose art stands for the deck; null without a deck. */
  readonly cover: string | null;
  readonly colors: readonly Color[];
  readonly cardCount: number;
  /** Non-empty: a house-rule deck. */
  readonly warnings: readonly string[];
  readonly ready: boolean;
  readonly connected: boolean;
  /** Who plays this seat while its player is away. */
  readonly standIn: "bot" | "player" | null;
  readonly you?: boolean;
}

export interface LobbyChat {
  readonly seat: Seat | null;
  readonly name: string;
  readonly text: string;
}

export interface LobbyState {
  readonly code: string;
  readonly preset: PresetId;
  readonly rules: TableRules;
  readonly seats: readonly LobbySeat[];
  /** Null when the organizer is only watching. */
  readonly organizerSeat: Seat | null;
  readonly locked: boolean;
  /** Everyone here without a seat. */
  readonly spectators: readonly { readonly id: string; readonly name: string }[];
  readonly status: "lobby" | "playing" | "finished";
  readonly gameId: string | null;
  /** What still has to happen before the game can start. */
  readonly blockers: readonly string[];
  /** Chat outside a game, plus anything spectators say. Seated players chat in the game log. */
  readonly chat: readonly LobbyChat[];
  readonly fastBots: boolean;
  /** Who is being asked to take over as organizer right now. */
  readonly offer: Seat | null;
}

export interface RoomSeat {
  kind: "open" | "human" | "bot";
  name: string;
  /** Hash of the secret that proves who owns this seat. Null for open and bot seats, and after a kick. */
  key: string | null;
  deck: GameDeckCopy | null;
  ready: boolean;
  standIn: "bot" | "player" | null;
}

/** Replaced codes that still let seated players back in. */
export const OLD_CODES = 3;

export interface Room {
  readonly id: string;
  /** First is the current invitation. Older ones only let seated players back in. */
  codes: string[];
  preset: PresetId;
  rules: TableRules;
  seats: RoomSeat[];
  /** Keys of the seats played in the host's browser. The first is the organizer. */
  local: string[];
  locked: boolean;
  gameId: string | null;
  fastBots: boolean;
  chat: LobbyChat[];
}

const openSeat = (): RoomSeat => ({ kind: "open", name: "", key: null, deck: null, ready: false, standIn: null });

const clampSeats = (preset: PresetId, count: number): number =>
  Math.min(PRESETS[preset].maxSeats, Math.max(PRESETS[preset].minSeats, count));

export function createRoom(preset: PresetId, seatCount = PRESETS[preset].defaultSeats): Room {
  const count = clampSeats(preset, seatCount);
  return {
    id: crypto.randomUUID(),
    codes: [newCode()],
    preset,
    rules: defaultRules(preset, count),
    seats: Array.from({ length: count }, openSeat),
    local: [],
    locked: false,
    gameId: null,
    fastBots: false,
    chat: [],
  };
}

/** Null when there is no such seat, or no key. */
export function seatOf(room: Room, key: string | null): Seat | null {
  const index = key === null ? -1 : room.seats.findIndex((seat) => seat.key === key);
  return index < 0 ? null : index;
}

export const organizerSeat = (room: Room): Seat | null => seatOf(room, room.local[0] ?? null);
export const isBotSeat = (seat: RoomSeat): boolean => seat.kind === "bot" || seat.standIn === "bot";

export function setSeatCount(room: Room, count: number): Result {
  const { minSeats, maxSeats, label } = PRESETS[room.preset];
  if (!Number.isInteger(count) || count < minSeats || count > maxSeats) {
    return fail(minSeats === maxSeats ? `${label} needs ${minSeats} players.` : `${label} takes ${minSeats} to ${maxSeats} players.`);
  }
  const before = room.seats.length;
  const result = fitSeats(room, count);
  // The usual free mulligan depends on the player count; a deliberate choice stays.
  if (result.ok && room.rules.freeMulligan === defaultRules(room.preset, before).freeMulligan) {
    room.rules = { ...room.rules, freeMulligan: defaultRules(room.preset, count).freeMulligan };
  }
  return result;
}

/** Everyone keeps their place where possible. People move up before bots are dropped. */
function fitSeats(room: Room, count: number): Result {
  const people = room.seats.filter((seat) => seat.kind === "human").length;
  if (people > count) return fail(`Remove ${people - count} ${people - count === 1 ? "player" : "players"} first.`);
  const seats = room.seats.slice(0, count);
  while (seats.length < count) seats.push(openSeat());
  const free = (kind: RoomSeat["kind"]) => seats.findIndex((seat) => seat.kind === kind);
  for (const seat of room.seats.slice(count)) {
    const to = seat.kind === "open" ? -1 : free("open") >= 0 || seat.kind === "bot" ? free("open") : free("bot");
    if (to >= 0) seats[to] = seat;
  }
  room.seats = seats;
  return OK;
}

export function setPreset(room: Room, preset: PresetId): Result {
  const result = fitSeats(room, clampSeats(preset, room.seats.length));
  if (!result.ok) return result;
  room.preset = preset;
  room.rules = defaultRules(preset, room.seats.length);
  return OK;
}

/** Seats a new person, or moves whoever already has a seat with this key. False when it is taken. */
export function claimSeat(room: Room, index: Seat, name: string, key: string): boolean {
  if (room.seats[index]?.kind !== "open") return false;
  const from = seatOf(room, key);
  if (from !== null) moveSeat(room, from, index);
  else room.seats[index] = { ...openSeat(), kind: "human", name, key };
  return true;
}

/** Swaps two seats, people and decks included. */
export function moveSeat(room: Room, from: Seat, to: Seat): Result {
  const { seats } = room;
  if (!seats[from] || !seats[to]) return fail("There is no such seat.");
  [seats[from], seats[to]] = [seats[to], seats[from]];
  return OK;
}

export function addBot(room: Room, index: Seat, deck: GameDeckCopy, name: string): Result {
  const seat = room.seats[index];
  if (!seat || seat.kind === "human") return fail("That seat is taken.");
  room.seats[index] = { ...openSeat(), kind: "bot", name, deck, ready: true };
  return OK;
}

export function clearSeat(room: Room, index: Seat): void {
  const { key } = room.seats[index];
  room.local = room.local.filter((own) => own !== key);
  room.seats[index] = openSeat();
}

/** The same people with the same decks, ready to change something or go again. */
export function backToLobby(room: Room): void {
  room.gameId = null;
  room.seats = room.seats.map((seat) =>
    seat.kind === "human" && seat.key === null ? openSeat() : { ...seat, ready: seat.kind === "bot", standIn: null },
  );
}

const cardCount = (deck: GameDeckCopy): number => [...deck.commanders, ...deck.main].reduce((sum, { qty }) => sum + qty, 0);

export function startBlockers(room: Room): string[] {
  return room.seats.flatMap((seat, index) => {
    if (seat.kind === "open") return [`Seat ${index + 1} is empty.`];
    if (!seat.deck) return [`${seat.name} has not picked a deck.`];
    if (cardCount(seat.deck) === 0) return [`${seat.name}'s deck is empty.`];
    return seat.ready ? [] : [`${seat.name} is not ready.`];
  });
}

export function lobbyOf(
  room: Room,
  live: { status: LobbyState["status"]; spectators: LobbyState["spectators"]; offer: Seat | null; connected: (key: string) => boolean },
): LobbyState {
  return {
    code: room.codes[0],
    preset: room.preset,
    rules: room.rules,
    seats: room.seats.map((seat, index) => {
      const { deck } = seat;
      const lead = deck?.commanders.length ? deck.commanders : (deck?.main ?? []);
      return {
        index,
        name: seat.name,
        kind: seat.kind,
        team: teamOf(room.preset, index),
        deckName: deck?.name ?? null,
        commanders: deck?.commanders.map(({ card }) => card.name) ?? [],
        cover: lead[0]?.card.name ?? null,
        colors: COLORS.filter((color) => lead.some(({ card }) => card.colorIdentity.includes(color))),
        cardCount: deck ? cardCount(deck) : 0,
        warnings: deck?.warnings.slice(0, 20) ?? [],
        ready: seat.ready,
        connected: seat.kind === "bot" || (seat.key !== null && live.connected(seat.key)),
        standIn: seat.standIn,
      };
    }),
    organizerSeat: organizerSeat(room),
    locked: room.locked,
    spectators: live.spectators,
    status: live.status,
    gameId: room.gameId,
    blockers: live.status === "lobby" ? startBlockers(room) : [],
    chat: room.chat,
    fastBots: room.fastBots,
    offer: live.offer,
  };
}
