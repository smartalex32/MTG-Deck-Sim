// What the UI holds. The same object stays valid when hosting moves between browsers:
// only the core behind it is swapped.
import type { GameDeckCopy } from "../deck/types.ts";
import type { Action, GameView, PresetId, Seat, TableRules } from "../game/types.ts";
import type { EmoteEvent, PingEvent, PingTarget, Request, Result } from "./protocol.ts";
import { deckFits, fail, joinLink } from "./protocol.ts";
import type { LobbyState } from "./room.ts";

export interface RoomSnapshot {
  readonly role: "host" | "player" | "spectator";
  /** The seat you act for. Null while watching or not seated yet. */
  readonly seat: Seat | null;
  /** Every seat played in this browser. More than one only for a host testing decks by hand. */
  readonly controls: readonly Seat[];
  /** Null until the first connection. */
  readonly lobby: LobbyState | null;
  /** Null outside a game. */
  readonly view: GameView | null;
  /** A host can keep playing while "reconnecting": only new connections are affected. */
  readonly status: "connecting" | "online" | "reconnecting" | "closed";
  readonly error: string | null;
  /** Host only: this browser refused to store the game, so it cannot be resumed. Offer host.exportSave(). */
  readonly unsaved: boolean;
}

/** Only the organizer has these. Every call reports why it was refused. */
export interface HostOps {
  setPreset(preset: PresetId): Result;
  setSeatCount(count: number): Result;
  setRules(rules: Partial<TableRules>): Result;
  addBot(seat: Seat, deck: GameDeckCopy, name: string): Result;
  setFastBots(fast: boolean): void;
  /** Hot-seat: play another seat from this browser too. */
  addLocalSeat(seat: Seat, name: string): Result;
  setActingSeat(seat: Seat): Result;
  /** Swaps the two seats. */
  moveSeat(from: Seat, to: Seat): Result;
  /** Empties the seat. During a game a bot plays on in its place. */
  kick(seat: Seat): Result;
  kickSpectator(id: string): Result;
  setLocked(locked: boolean): void;
  /** The old code stops working for new people. Seated players keep their seats. */
  newInvitation(): Result;
  start(): Result;
  rematch(): Result;
  /** For a player who lost their connection. They get the seat back when they return. */
  replaceWithBot(seat: Seat): Result;
  letActFor(seat: Seat, by: Seat | null): Result;
  /** Asks that player first. If they accept, the complete game, hidden cards included, goes to their browser, which takes over as host. */
  transferHost(seat: Seat): Promise<Result>;
  /** Writes the game now. Returns its id. Rejects when the browser could not store it. */
  save(): Promise<string>;
  /** The save file as text, straight from memory: works even when the browser can't store games. Keep it private. */
  exportSave(): string;
  /** Closes the table for everyone and deletes the saved game. */
  end(): void;
}

export interface RoomClient extends RoomSnapshot {
  subscribe(listener: () => void): () => void;
  /** Same object until something changes, for useSyncExternalStore. */
  getSnapshot(): RoomSnapshot;
  /** as: a seat whose player lets you act for them. */
  act(action: Action, as?: Seat): Promise<Result>;
  undo(): Promise<Result>;
  claimSeat(seat: Seat): Promise<Result>;
  leaveSeat(): Promise<Result>;
  rename(name: string): Promise<Result>;
  /** Null removes the deck. Changing it means getting ready again. */
  setDeck(deck: GameDeckCopy | null): Promise<Result>;
  setReady(ready: boolean): Promise<Result>;
  chat(text: string): Promise<Result>;
  ping(target: PingTarget): void;
  onPing(listener: (event: PingEvent) => void): () => void;
  emote(emote: string): void;
  onEmote(listener: (event: EmoteEvent) => void): () => void;
  /** Private: whoever opens it gets this seat. Null without a seat others could return to. */
  recoveryLink(): string | null;
  inviteLink(): string | null;
  /** A host's game stays saved and can be resumed. A player's seat waits for them. */
  leave(): void;
  /** For the player in lobby.offer: whether to take over as organizer. The host can answer false to withdraw. */
  answerOffer(accept: boolean): Promise<Result>;
  readonly host?: HostOps;
}

/** The part that differs between hosting and joining. */
export interface Core {
  readonly host?: HostOps;
  /** Secret of the acting seat, when that seat can be recovered from elsewhere. */
  readonly secret: string | null;
  request(request: Request): Promise<Result>;
  leave(): void;
  /** The page was hidden, or is going away when leaving is true. */
  suspend(leaving: boolean): void;
  /** The page is back. */
  wake(): void;
}

/** How a core reports to the handle. */
export interface Sink {
  set(change: Partial<RoomSnapshot>): void;
  ping(event: PingEvent): void;
  emote(event: EmoteEvent): void;
  swap(make: (sink: Sink) => Core): void;
}

function emitter<T extends unknown[]>() {
  const listeners = new Set<(...args: T) => void>();
  return {
    on(listener: (...args: T) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit(...args: T) {
      for (const listener of [...listeners]) listener(...args);
    },
  };
}

export function openRoom(make: (sink: Sink) => Core): RoomClient {
  let snapshot: RoomSnapshot = { role: "spectator", seat: null, controls: [], lobby: null, view: null, status: "connecting", error: null, unsaved: false };
  const changes = emitter<[]>();
  const pings = emitter<[PingEvent]>();
  const emotes = emitter<[EmoteEvent]>();
  let core: Core;

  const onHide = () => core.suspend(true);
  const onShow = () => (document.visibilityState === "hidden" ? core.suspend(false) : core.wake());
  const page = globalThis.window;
  // A replaced core may still have timers or replies in flight; its reports no longer count.
  const install = (build: (sink: Sink) => Core) => {
    let current = true;
    let built = false;
    const sink: Sink = {
      set(change) {
        if (!current) return;
        snapshot = { ...snapshot, ...change };
        if (snapshot.status === "closed") {
          page?.removeEventListener("pagehide", onHide);
          page?.removeEventListener("online", onShow);
          page?.document.removeEventListener("visibilitychange", onShow);
        }
        if (built) changes.emit();
      },
      ping: pings.emit,
      emote: emotes.emit,
      swap(next) {
        current = false;
        install(next);
      },
    };
    core = build(sink);
    // Not earlier: listeners must find the new core's host operations.
    built = true;
    changes.emit();
  };
  install(make);
  page?.addEventListener("pagehide", onHide);
  page?.addEventListener("online", onShow);
  page?.document.addEventListener("visibilitychange", onShow);

  const request = (message: Request) => core.request(message);
  return {
    get role() { return snapshot.role; },
    get seat() { return snapshot.seat; },
    get controls() { return snapshot.controls; },
    get lobby() { return snapshot.lobby; },
    get view() { return snapshot.view; },
    get status() { return snapshot.status; },
    get error() { return snapshot.error; },
    get unsaved() { return snapshot.unsaved; },
    get host() { return core.host; },
    subscribe: changes.on,
    getSnapshot: () => snapshot,
    act: (action, as) => request(as === undefined ? { t: "act", action } : { t: "act", action, as }),
    undo: () => request({ t: "undo" }),
    claimSeat: (seat) => request({ t: "claim", seat }),
    leaveSeat: () => request({ t: "leaveSeat" }),
    rename: (name) => request({ t: "rename", name }),
    setDeck: async (deck) =>
      deck && !deckFits(deck) ? fail("This deck is too big for a table. The limit is 500 cards.") : request({ t: "deck", deck }),
    setReady: (ready) => request({ t: "ready", ready }),
    chat: (text) => request({ t: "chat", text }),
    ping: (target) => void request({ t: "ping", target }),
    onPing: pings.on,
    emote: (emote) => void request({ t: "emote", emote }),
    onEmote: emotes.on,
    recoveryLink: () => (snapshot.lobby && core.secret ? joinLink(snapshot.lobby.code, core.secret) : null),
    inviteLink: () => (snapshot.lobby ? joinLink(snapshot.lobby.code) : null),
    answerOffer: (accept) => request({ t: "answerOffer", accept }),
    leave: () => core.leave(),
  };
}

/** Marks which lobby seats belong to this browser. */
export const withYou = (lobby: LobbyState, controls: readonly Seat[]): LobbyState => ({
  ...lobby,
  seats: lobby.seats.map((seat) => (controls.includes(seat.index) ? { ...seat, you: true } : seat)),
});
