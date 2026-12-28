// Games kept in the host's browser, so a table can be reopened later under the same code.
import type { KvBackend } from "../cards/kv.ts";
import { indexedDbKv, memoryKv } from "../cards/kv.ts";
import { PRESETS } from "../game/presets.ts";
import { parseSaved } from "../game/session.ts";
import type { PresetId } from "../game/types.ts";
import type { LobbyState, Room } from "./room.ts";

export interface SavedGame {
  readonly app: "decklab-game";
  readonly schema: 1;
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
      const all = (await (await kv).all(INDEX)) as SavedGameSummary[];
      return all.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    },
    async load(id) {
      const [game] = (await (await kv).all(GAMES, id)) as SavedGame[];
      return game ?? null;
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

/** The save file as text. It contains every hidden card and all seat links: keep it private. */
export async function exportGame(id: string, store = defaultStore()): Promise<string> {
  const game = await store.load(id);
  if (!game) throw new Error("That game is no longer saved here.");
  return JSON.stringify(game);
}

function isWhole({ room, session, summary }: SavedGame): boolean {
  return (
    typeof room?.id === "string" && room.id !== "" && Object.hasOwn(PRESETS, room.preset) && !!room.rules &&
    [room.codes, room.seats, room.local, room.chat, summary?.players].every(Array.isArray) &&
    summary.id === room.id && typeof summary.savedAt === "string" &&
    (session === null || parseSaved(session) !== null)
  );
}

/** Stores a save file and returns its game id for resumeGame. */
export async function importGame(text: string, store = defaultStore()): Promise<string> {
  let game: SavedGame | null = null;
  try {
    game = JSON.parse(text) as SavedGame;
  } catch {
    // Reported below.
  }
  if (game?.app !== "decklab-game") throw new Error("This is not a DeckLab game file.");
  if (game.schema !== 1) throw new Error("This game file is from a newer version of DeckLab.");
  if (!isWhole(game)) throw new Error("This game file is damaged.");
  await store.save(game);
  return game.room.id;
}
