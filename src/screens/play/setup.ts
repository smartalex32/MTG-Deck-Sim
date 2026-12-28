// What to play: remembered between visits, and turned into a room.
import { preloadDeck } from "../../cards/preload.ts";
import { closeRoom, getRoom, openRoom, remember, rememberHost } from "../../app/room.ts";
import { navigate } from "../../app/router.ts";
import { getSettings } from "../../app/settings.ts";
import { PRESETS } from "../../game/presets.ts";
import type { PresetId } from "../../game/types.ts";
import { createHost, defaultTransport, joinRoom, type Result, type RoomClient } from "../../net/index.ts";
import { allDecks, defaultOpponents, findDeck, kindOf, loadGameDeck, pickRandom, RANDOM, type DeckInfo, type DeckKind } from "../shared/decks.ts";

export type Against = "bots" | "friends" | "self";
export interface Setup {
  readonly against: Against;
  readonly preset: PresetId;
  /** Player count for free-for-all; other modes have a fixed one. */
  readonly seats: number;
  readonly deck: string | null;
  /** One per other seat; null follows the suggestion for your deck. */
  readonly others: readonly (string | null)[];
  /** What was chosen for the other kind of deck, to come back to. */
  readonly parked?: Partial<Record<DeckKind, { readonly deck: string; readonly others: Setup["others"] }>>;
}

const KEY = "decklab.play.v1";
const FRESH: Setup = { against: "bots", preset: "ffa", seats: 4, deck: null, others: [] };

export function readSetup(): Setup {
  try {
    const saved = { ...FRESH, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") } as Setup;
    return saved.preset in PRESETS && Array.isArray(saved.others) ? saved : FRESH;
  } catch {
    return FRESH;
  }
}
export function writeSetup(setup: Setup) {
  try { localStorage.setItem(KEY, JSON.stringify(setup)); } catch { /* only costs the shortcut next time */ }
}

/** The decks a mode is made for. Team games and Pinnacle take either. */
export const modeKind = (preset: PresetId): DeckKind | null => (preset === "duel" ? "sixty" : preset === "ffa" ? "commander" : null);
/** Says so when a deck was picked that the mode is not made for. */
export const oddDeck = (preset: PresetId, deck: Pick<DeckInfo, "format">) =>
  kindOf(deck) === (modeKind(preset) ?? kindOf(deck)) ? null : kindOf(deck) === "commander" ? "Commander deck" : "60-card deck";

const usable = (id: string | null | undefined) => { const deck = findDeck(id); return deck && !deck.problem ? deck : undefined; };

/** Another deck, with the mode it is normally played in. */
export function withDeck(setup: Setup, id: string): Setup {
  const kind = kindOf(findDeck(id)!);
  const before = findDeck(setup.deck);
  const preset = kind === (modeKind(setup.preset) ?? kind) ? setup.preset : kind === "commander" ? "ffa" : "duel";
  if (before && kindOf(before) === kind) return { ...setup, deck: id, preset };
  const parked = before ? { ...setup.parked, [kindOf(before)]: { deck: before.id, others: setup.others } } : setup.parked;
  return { ...setup, deck: id, preset, others: parked?.[kind]?.others ?? [], parked };
}

/** Another mode, with a deck that fits it: the one last played there, or your newest. */
export function withMode(setup: Setup, preset: PresetId, seats: number): Setup {
  const next = { ...setup, preset, seats };
  const mine = findDeck(setup.deck);
  const kind = modeKind(preset) ?? (setup.preset === "duel" ? "commander" : null);
  if (!mine || !kind || kindOf(mine) === kind) return next;
  const deck = usable(setup.parked?.[kind]?.deck) ?? allDecks().find((item) => kindOf(item) === kind && !item.problem);
  return deck ? withDeck(next, deck.id) : next;
}

interface Plan { readonly preset: PresetId; readonly mine: DeckInfo; readonly others: readonly string[] }

/** The last setup, with a playable deck in it: the one asked for, the last one, or the newest. */
export function startingSetup(deckId?: string): Setup {
  const saved = readSetup();
  const wanted = usable(deckId) ?? usable(saved.deck) ?? allDecks().find((deck) => !deck.problem)!;
  return withDeck(saved, wanted.id);
}

/** Fills every gap in a setup: which deck, which mode, who sits where. */
export function planOf(setup: Setup): Plan {
  const mine = findDeck(setup.deck)!;
  const kind = kindOf(mine);
  const preset = setup.against === "self" ? (kind === "commander" ? "ffa" : "duel") : setup.preset;
  const count = setup.against === "self" ? 2 : preset === "ffa" ? setup.seats : PRESETS[preset].defaultSeats;
  const usual = defaultOpponents(kind, count - 1, mine.id);
  return { preset, mine, others: usual.map((id, index) => { const own = setup.others[index]; return own && (own === RANDOM || findDeck(own)) ? own : id; }) };
}

const BOT_NAMES = ["Ash", "Briar", "Cole", "Dara", "Ember"];
export const botName = (index: number) => BOT_NAMES[index % BOT_NAMES.length];
const must = (result: Result) => { if (!result.ok) throw new Error(result.error); };

/** Turns every "random" into a deck. */
export function dealRandom(plan: Plan): Plan {
  const used = [plan.mine.id];
  return { ...plan, others: plan.others.map((id) => { const real = id === RANDOM ? pickRandom(kindOf(plan.mine), used) : id; used.push(real); return real; }) };
}

/** Starts a game in this browser only and opens the table. `byHand`: you play every seat. */
export async function startLocal({ preset, mine: { id }, others }: Plan, signal: AbortSignal, byHand = false): Promise<void> {
  const [[mine, ...rest]] = await Promise.all([Promise.all([id, ...others].map(loadGameDeck)), import("../table/TableScreen.tsx")]);
  signal.throwIfAborted();
  const { playerName, fastBots } = getSettings();
  const room = createHost({ name: playerName || (byHand ? "Player 1" : "You"), preset, seatCount: others.length + 1, transport: null });
  try {
    must(room.host!.setRules({ consent: "trust" })); // alone at the table, a bot's removal needs no permission
    preloadDeck(mine);
    must(await room.setDeck(mine));
    must(await room.setReady(true));
    for (const [index, deck] of rest.entries()) {
      if (!byHand) { must(room.host!.addBot(index + 1, deck, botName(index))); continue; }
      must(room.host!.addLocalSeat(index + 1, `Player ${index + 2}`));
      preloadDeck(deck);
      must(await room.setDeck(deck));
      must(await room.setReady(true));
    }
    if (byHand) must(room.host!.setActingSeat(0));
    room.host!.setFastBots(fastBots);
    must(room.host!.start());
    signal.throwIfAborted();
  } catch (error) {
    room.leave();
    throw error;
  }
  openRoom(room);
  await rememberHost(room, false);
  navigate({ name: "table" });
}

/** Opens an online table with you in seat 1 and your deck chosen. */
export async function createTable(plan: Plan, signal: AbortSignal): Promise<void> {
  const deck = await loadGameDeck(plan.mine.id);
  signal.throwIfAborted();
  const room = createHost({ name: getSettings().playerName || "Organizer", preset: plan.preset, seatCount: plan.others.length + 1, transport: defaultTransport() });
  preloadDeck(deck);
  try {
    must(await room.setDeck(deck));
    must(await room.setReady(true)); // The organizer decides when to start, so they never hold it up.
  } catch (error) {
    room.leave();
    throw error;
  }
  openRoom(room);
  followGame(room);
  await rememberHost(room, true);
}

const JOINING = "decklab.joining";
/** This tab was at that table before the page reloaded, so it goes back without asking. */
export const wasJoining = (code: string) => { try { return sessionStorage.getItem(JOINING) === code; } catch { return false; } };

/** Joins and, unless watching, sits down in the first free seat. */
export function joinTable(code: string, options: { secret?: string; watch?: boolean } = {}): RoomClient {
  const name = getSettings().playerName || "Guest";
  const room = joinRoom({ code, name, transport: defaultTransport(), recoverySecret: options.secret, asSpectator: options.watch });
  openRoom(room);
  remember({ kind: "join", code, name });
  try { if (!options.watch) sessionStorage.setItem(JOINING, code); } catch { /* a reload asks for the name again */ }
  let settled = options.watch ?? false;
  room.subscribe(() => {
    const { lobby, seat, status } = room;
    if (settled || !lobby || status !== "online") return;
    settled = true;
    const free = lobby.seats.find((item) => item.kind === "open");
    if (seat === null && free && lobby.status === "lobby" && !lobby.locked) void room.claimSeat(free.index);
  });
  followGame(room, options.watch);
  return room;
}

const followed = new WeakSet<RoomClient>();
/** Takes this browser to the table when the game starts, whatever screen is open. `eager`: also into a running game nobody here plays in. */
export function followGame(room: RoomClient, eager = false) {
  if (followed.has(room)) return;
  followed.add(room);
  let expected = eager;
  let there = room.lobby?.status === "playing";
  const stop = room.subscribe(() => {
    const { lobby, view, seat, status } = room;
    if (status === "closed") return stop();
    if (!lobby || getRoom() !== room) return;
    if (lobby.status === "lobby") { expected = true; there = false; }
    else if (!there && view && (expected || seat !== null)) { there = true; navigate({ name: "table" }); }
  });
}

export function leaveTable() {
  closeRoom();
  try { sessionStorage.removeItem(JOINING); } catch { /* nothing was kept */ }
  navigate({ name: "play" });
}
