// The authoritative table on the host: one state, its undo history and its listeners.
import { apply, setConnected } from "./engine.ts";
import { addLog, cloneState } from "./state.ts";
import type { Action, ApplyResult, GameState, Seat } from "./types.ts";

export interface Session {
  readonly state: GameState;
  dispatch(seat: Seat, action: Action): ApplyResult;
  undo(seat: Seat): ApplyResult;
  canUndo(seat: Seat): boolean;
  setConnected(seat: Seat, connected: boolean): void;
  /** Called after every change. Returns a function that stops it. */
  subscribe(listener: (state: GameState) => void): () => void;
  /** Contains every hidden card: keep it on the host's own device. */
  serialize(): string;
  /** False when the text is not a saved game; nothing changes then. */
  restore(text: string): boolean;
}

interface Step {
  readonly before: GameState;
  readonly seat: Seat;
  readonly type: Action["type"];
}

const HISTORY = 30;
/** Talk around the table: undo looks past these. */
const PASSED_OVER = new Set<Action["type"]>(["chat", "respond", "delegate", "passOrganizer"]);
const LEAVING = new Set<Action["type"]>(["concede", "eliminate", "removeMyCards"]);
const RANDOM = new Set<Action["type"]>(["random", "shuffle", "mulligan", "mill"]);

export function createSession(initial: GameState): Session {
  let state = initial;
  let history: Step[] = [];
  const listeners = new Set<(state: GameState) => void>();
  const update = (next: GameState) => {
    state = next;
    for (const listener of [...listeners]) listener(state);
  };

  /** Index of the step this seat would undo, or why it cannot. */
  const findUndo = (seat: Seat): number | string => {
    const player = state.players[seat];
    if (!player) return "You are not seated at this table";
    if (player.eliminated && seat !== state.organizer) return "You are out of the game. The organizer can take that back";
    let index = history.length - 1;
    const isBot = (step: Step) => state.players[step.seat].kind === "bot";
    while (index >= 0 && (PASSED_OVER.has(history[index].type) || isBot(history[index]))) index--;
    if (index < 0) return "There is nothing to undo";
    if (history[index].seat !== seat && seat !== state.organizer) return `Only ${state.players[history[index].seat].name} or the organizer can undo that`;
    // Taking back a mistaken elimination may cost the next player the card they just drew: the same one comes again.
    if (seat === state.organizer && LEAVING.has(history[index].type)) return index;
    for (let i = index; i < history.length; i++) {
      const after = history[i + 1]?.before ?? state;
      if (history[i].seat !== seat && !isBot(history[i]) && RANDOM.has(history[i].type)) return "Something random happened since";
      // Someone else already saw new cards: that cannot be taken back.
      const learned = after.players.find((p) => p.seat !== seat && p.kind === "human" && drewSince(history[i].before, after, p.seat));
      if (learned) return `${learned.name} already drew or looked at cards`;
    }
    return index;
  };

  return {
    get state() { return state; },
    dispatch(seat, action) {
      const result = apply(state, seat, action);
      if (result.ok) {
        history = [...history, { before: state, seat, type: action.type }].slice(-HISTORY);
        update(result.state);
      }
      return result;
    },
    canUndo: (seat) => typeof findUndo(seat) === "number",
    undo(seat) {
      const index = findUndo(seat);
      if (typeof index === "string") return { ok: false, error: index };
      const next = cloneState(history[index].before);
      // Keep who is online, who acts for whom, who runs the table, and what people said.
      next.players.forEach((player, i) => {
        player.connected = state.players[i].connected;
        const { delegate } = state.players[i];
        player.delegate = player.eliminated || (delegate !== null && next.players[delegate].eliminated) ? null : delegate;
      });
      next.organizer = state.organizer;
      const lastSeq = next.log[next.log.length - 1]?.seq ?? 0;
      for (const entry of state.log) if (entry.kind === "chat" && entry.seq > lastSeq) addLog(next, entry.seat, entry.text, { kind: "chat" });
      addLog(next, seat, `${next.players[seat].name} undoes the last action`, { kind: "notice" });
      next.revision = state.revision + 1;
      history = history.slice(0, index);
      update(next);
      return { ok: true, state: next };
    },
    setConnected(seat, connected) {
      const next = setConnected(state, seat, connected);
      if (next !== state) update(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    serialize: () => JSON.stringify(state),
    restore(text) {
      const saved = parseSaved(text);
      if (!saved) return false;
      history = [];
      update(saved);
      return true;
    },
  };
}

function drewSince(before: GameState, after: GameState, seat: Seat): boolean {
  const known = new Set(before.players[seat].hand);
  if (after.players[seat].hand.some((id) => !known.has(id) && before.cards[id]?.zone === "library")) return true;
  return (after.searching === seat && before.searching !== seat) || after.players[seat].library.some((id) => after.cards[id].revealedTo.includes(seat) && !before.cards[id]?.revealedTo.includes(seat));
}

/** Reads a saved game, or null when the text is not one. */
export function parseSaved(text: string): GameState | null {
  try {
    const saved = JSON.parse(text) as Partial<GameState> | null;
    const whole = saved?.schema === 1 && Array.isArray(saved.players) && saved.players.length > 1 && Array.isArray(saved.log) && Array.isArray(saved.stack)
      && saved.cards && saved.defs && saved.rules && typeof saved.rng === "number";
    if (!whole) return null;
    const state = saved as GameState;
    const zones = state.players.flatMap((p) => [p.library, p.hand, p.graveyard, p.exile, p.command, p.battlefield]);
    return zones.flat().every((id) => state.defs[state.cards[id]?.defId]) ? state : null;
  } catch {
    return null;
  }
}
