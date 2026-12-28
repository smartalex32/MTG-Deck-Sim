// The organizer's browser: owns the room and the game, checks every request, and sends each
// person only what their seat may see. Solo and hot-seat play use this with no transport.
import type { Action, GameState, GameView, PresetId, Seat } from "../game/types.ts";
import { chooseAction, fallbackAction } from "../game/bot.ts";
import { apply, createGame, mayActFor } from "../game/engine.ts";
import type { Session } from "../game/session.ts";
import { createSession, parseSaved } from "../game/session.ts";
import { viewFor } from "../game/view.ts";
import { RemoteCore } from "./client.ts";
import type { Core, HostOps, RoomClient, Sink } from "./handle.ts";
import { openRoom, withYou } from "./handle.ts";
import { sha256 } from "./hash.ts";
import { diff, ViewReader, ViewWriter } from "./patch.ts";
import type { HostMessage, PingEvent, Request, Result } from "./protocol.ts";
import { cleanName, cleanText, fail, MAX_CHAT, newCode, newSecret, OK, parseRequest, PROTOCOL, RateLimit, roomId } from "./protocol.ts";
import type { LobbyState, Room } from "./room.ts";
import * as rooms from "./room.ts";
import { isBotSeat, OLD_CODES } from "./room.ts";
import type { GameStore, SavedGame } from "./saves.ts";
import { defaultStore, holdGame, summarize } from "./saves.ts";
import type { SeatStore } from "./seats.ts";
import { browserSeats } from "./seats.ts";
import type { Channel, Endpoint, Transport } from "./transport.ts";

const FLUSH_MS = 50;
const SAVE_MS = 1_000;
const OFFER_MS = 60_000;
const HANDOFF_MS = 45_000;
const HELLO_MS = 10_000;
const MAX_PEERS = 32;
/** Below MAX_PEERS, so people with a seat can always return. */
const MAX_WATCHERS = 20;
const MAX_STRIKES = 50;
/** Not part of playing someone's cards, so a helper never does these for them. */
const PERSONAL = new Set<Action["type"]>(["setRules", "passOrganizer", "eliminate", "concede", "removeMyCards", "declareOutcome", "reopen", "delegate", "chat"]);

/** Milliseconds. */
export interface BotPace {
  /** Before each bot action. */
  readonly action: () => number;
  /** How long people can respond before a bot resolves its own spell. Saying "no response" ends the wait. */
  readonly response: number;
}
const NORMAL_PACE: BotPace = { action: () => 600 + Math.random() * 300, response: 3_000 };
const FAST_PACE: BotPace = { action: () => 120, response: 1_000 };

export interface HostOptions {
  /** Null for solo and hot-seat play. */
  readonly transport: Transport | null;
  readonly store?: GameStore;
  /** Used if this browser later becomes an ordinary player. */
  readonly seats?: SeatStore;
  readonly pace?: BotPace;
}

/** Someone who makes requests: a connected browser, or the acting seat of this one. */
interface Actor {
  name: string;
  /** Hash of the seat's secret, as in the room. */
  key: string | null;
}

interface Peer extends Actor {
  readonly id: string;
  /** The secret itself, only to tell its owner. Never stored or passed on. */
  secret: string | null;
  /** The code this browser connected through. */
  readonly code: string;
  readonly channel: Channel;
  readonly limit: RateLimit;
  greeted: boolean;
  lastId: number;
  strikes: number;
  lobbySent: string;
  view: ViewWriter | null;
  replies: HostMessage[];
}

export class HostCore implements Core {
  readonly host: HostOps;
  private readonly sink: Sink;
  private readonly room: Room;
  private readonly transport: Transport | null;
  private readonly store: GameStore;
  private readonly seats: SeatStore;
  private readonly fixedPace: BotPace | undefined;
  private readonly me: Actor;
  private session: Session | null = null;
  private readonly endpoints = new Map<string, Endpoint>();
  private readonly peers = new Set<Peer>();
  private peerCount = 0;
  private reader = new ViewReader();
  private writer = new ViewWriter();
  private view: GameView | null = null;
  private lobby: LobbyState | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private flushDue = false;
  private flushedAt = 0;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private botTimer: ReturnType<typeof setTimeout> | undefined;
  /** The bot spell people may respond to, and since when. */
  private waitingOn: { id: string; since: number } | null = null;
  private offer: { peer: Peer; done: (refusal: string | null) => void } | null = null;
  private handoff: { peer: Peer; done: (code: string | null) => void } | null = null;
  private wasOnline: boolean;
  private closed = false;
  private unsaved = false;
  /** Everything written so far has arrived. */
  private settled: Promise<unknown> = Promise.resolve();
  private readonly held: ReturnType<typeof holdGame>;

  constructor(sink: Sink, room: Room, name: string, options: HostOptions, saved?: { session: string | null; endpoint?: Endpoint; held?: ReturnType<typeof holdGame> }) {
    this.sink = sink;
    this.room = room;
    this.transport = options.transport;
    this.store = options.store ?? defaultStore();
    this.seats = options.seats ?? browserSeats;
    this.fixedPace = options.pace;
    this.me = { name, key: room.local[0] ?? null };
    this.wasOnline = saved !== undefined;
    if (saved?.session) {
      const state = parseSaved(saved.session);
      if (!state) throw new Error("This saved game is damaged and can't be opened.");
      this.session = createSession(state);
    }
    const organizer = rooms.organizerSeat(room);
    if (this.session && organizer !== null && this.session.state.organizer !== organizer) {
      this.session.dispatch(this.session.state.organizer, { type: "passOrganizer", to: organizer });
    }
    this.held = saved?.held ?? holdGame(room.id);
    this.host = this.makeOps();
    sink.set({ role: "host", status: this.transport ? "connecting" : "online", error: null, unsaved: false });
    for (const code of room.codes) this.open(code, code === room.codes[0] ? saved?.endpoint : undefined);
    this.changed();
  }

  /** The host's own seats are reached by resuming the game, not by a link. */
  readonly secret = null;

  async request(request: Request): Promise<Result> {
    return this.closed ? fail("This table is closed.") : this.perform(this.me, request);
  }

  suspend(): void {
    void this.saveNow();
  }

  wake(): void {}

  leave(): void {
    if (this.status() === "lobby") return this.host.end();
    void this.saveNow();
    if (this.status() === "finished") this.sayBye("The organizer left. Thanks for playing.");
    this.close(null);
  }

  /* ---------- network ---------- */

  private open(code: string, ready?: Endpoint): void {
    if (!this.transport) return;
    const endpoint = ready ?? this.transport.host(roomId(code));
    this.endpoints.set(code, endpoint);
    endpoint.listen({
      channel: (channel) => this.welcome(channel, code),
      status: (status) => {
        if (code !== this.room.codes[0]) return;
        if (status === "taken" && !this.wasOnline) return this.replaceCode(false);
        if (status === "online") this.wasOnline = true;
        const errors = {
          connecting: null,
          online: null,
          offline: "Can't reach the connection service. New people can't join right now.",
          taken: "Reopening the table. This can take a minute.",
        };
        this.sink.set({ status: status === "online" ? "online" : this.wasOnline ? "reconnecting" : "connecting", error: errors[status] });
      },
    });
  }

  /** keepOld: seated players can still return through the code being replaced. */
  private replaceCode(keepOld: boolean): void {
    const { room, endpoints } = this;
    room.codes = [newCode(), ...(keepOld ? room.codes.slice(0, OLD_CODES) : room.codes.slice(1))];
    for (const [code, endpoint] of endpoints) {
      if (room.codes.includes(code)) continue;
      endpoint.close();
      endpoints.delete(code);
    }
    this.open(room.codes[0]);
    this.changed();
  }

  private welcome(channel: Channel, code: string): void {
    if (this.peers.size >= MAX_PEERS) return channel.close();
    const peer: Peer = {
      id: `guest-${++this.peerCount}`,
      code,
      channel,
      limit: new RateLimit(),
      name: "",
      key: null,
      secret: null,
      greeted: false,
      lastId: 0,
      strikes: 0,
      lobbySent: "",
      view: null,
      replies: [],
    };
    this.peers.add(peer);
    const timer = setTimeout(() => !peer.greeted && channel.close(), HELLO_MS);
    channel.listen({
      message: (message, size) => this.receive(peer, message, size),
      close: () => {
        clearTimeout(timer);
        this.drop(peer);
      },
    });
  }

  private drop(peer: Peer): void {
    if (!this.peers.delete(peer)) return;
    if (this.offer?.peer === peer) this.offer.done(`${peer.name} lost their connection. You are still the organizer.`);
    if (this.handoff?.peer === peer) this.handoff.done(null);
    this.changed();
  }

  private bye(peer: Peer, reason: string, forget = false): void {
    peer.channel.end({ t: "bye", reason, forget } satisfies HostMessage);
    this.drop(peer);
  }

  private sayBye(reason: string, forget = false): void {
    for (const peer of [...this.peers]) this.bye(peer, reason, forget);
  }

  private receive(peer: Peer, raw: unknown, size: number): void {
    if (!this.peers.has(peer)) return;
    const { t, v, id } = (raw ?? {}) as { t?: unknown; v?: unknown; id?: unknown };
    if (t === "hello" && v !== PROTOCOL) return this.bye(peer, "This page is out of date. Reload it and join again.");

    const repeated = typeof id === "number" && id <= peer.lastId;
    const message = parseRequest(raw, size);
    const kind = message?.t === "act" && message.action.type === "chat" ? "chat" : message?.t;
    const allowed = peer.limit.allow(kind ?? "act", size);
    if (!message || repeated || !allowed) {
      if (++peer.strikes > MAX_STRIKES || !peer.greeted) return this.bye(peer, "The table closed your connection because of invalid messages.");
      if (Number.isSafeInteger(id) && !repeated) {
        peer.lastId = id as number;
        const error = allowed ? "The table did not accept that." : "That was too fast. Wait a moment.";
        peer.channel.send({ t: "reply", id: peer.lastId, error } satisfies HostMessage);
      }
      return;
    }
    peer.lastId = message.id;
    if (peer.strikes) peer.strikes--;
    if (message.t === "hello") return this.greet(peer, message, message.id);
    if (!peer.greeted) return this.bye(peer, "Join the table first.");

    if (message.t === "tookOver") {
      if (this.handoff?.peer === peer) this.handoff.done(message.code);
      return;
    }
    const result = this.perform(peer, message, peer);
    // Sent after the view it caused, so the change is visible when the request resolves.
    peer.replies.push({ t: "reply", id: message.id, ...(result.ok ? {} : { error: result.error }) });
    this.scheduleFlush();
  }

  private greet(peer: Peer, hello: Extract<Request, { t: "hello" }>, id: number): void {
    if (peer.greeted) return;
    const { room } = this;
    const key = hello.secret === undefined ? null : sha256(hello.secret);
    const seat = rooms.seatOf(room, key);
    const local = seat !== null && room.local.includes(key!);
    const holder = [...this.peers].find((other) => other.key !== null && other.key === key);
    if (seat !== null && !local && !(holder && hello.soft)) {
      peer.key = key;
      peer.secret = hello.secret!;
      peer.name = room.seats[seat].name;
      if (holder) this.bye(holder, "Your seat was opened somewhere else.");
      this.returned(seat);
    } else {
      if (hello.secret && !hello.soft) return this.bye(peer, "That seat link no longer works. Ask the organizer for an invitation.", true);
      if (peer.code !== room.codes[0]) return this.bye(peer, "This invitation was replaced. Ask the organizer for the new one.", true);
      if (room.locked) return this.bye(peer, "The organizer locked this table.", true);
      if (this.watchers().length >= MAX_WATCHERS) return this.bye(peer, "This table is full.");
      peer.name = cleanName(hello.name);
    }
    peer.greeted = true;
    peer.replies.push({ t: "reply", id });
    this.changed();
  }

  /** Whoever filled in for this player stops. */
  private returned(index: Seat): void {
    const seat = this.room.seats[index];
    if (seat.standIn === "player") this.session?.dispatch(index, { type: "delegate", to: null });
    seat.standIn = null;
  }

  private botPlays(index: Seat): void {
    this.returned(index);
    this.room.seats[index].standIn = "bot";
    this.liftWaits();
  }

  /** Bots never lift a "wait". One left behind by the player they replace would hold up the table for good. */
  private liftWaits(): void {
    for (const { id, holds } of this.session!.state.stack) {
      for (const seat of holds) if (isBotSeat(this.room.seats[seat])) this.dispatch(seat, { type: "respond", item: id, response: "ok" });
    }
  }

  /* ---------- requests ---------- */

  private perform(actor: Actor, request: Request, peer?: Peer): Result {
    if (this.handoff) return fail("The table is moving to a new organizer. Try again in a moment.");
    const result = this.handle(actor, request, peer);
    if (result.ok && request.t !== "ping" && request.t !== "emote") this.changed();
    return result;
  }

  private handle(actor: Actor, request: Request, peer?: Peer): Result {
    const { room, session } = this;
    const index = rooms.seatOf(room, actor.key);
    const seat = index === null ? null : room.seats[index];
    const started = fail("The game has already started.");
    const seatless = fail("Take a seat first.");

    switch (request.t) {
      case "claim": {
        if (session) return fail("The game has already started. You can watch.");
        if (peer && room.locked && !seat) return fail("The organizer locked this table.");
        const secret = seat ? null : newSecret();
        const key = secret ? sha256(secret) : actor.key!;
        if (!rooms.claimSeat(room, request.seat, actor.name, key)) return fail("That seat is taken.");
        actor.key = key;
        if (secret && peer) peer.secret = secret;
        else if (secret) room.local.push(key);
        return OK;
      }
      case "leaveSeat":
        if (session) return started;
        if (index === null) return seatless;
        rooms.clearSeat(room, index);
        actor.key = peer ? null : (room.local[0] ?? null);
        if (peer) peer.secret = null;
        return OK;
      case "rename":
        if (session) return started;
        actor.name = cleanName(request.name);
        if (seat) seat.name = actor.name;
        return OK;
      case "deck":
        if (session) return started;
        if (!seat) return seatless;
        seat.deck = request.deck;
        seat.ready = false;
        return OK;
      case "ready":
        if (session) return started;
        if (!seat) return seatless;
        if (request.ready && !seat.deck) return fail("Pick a deck first.");
        seat.ready = request.ready;
        return OK;
      case "act": {
        if (!session) return fail("The game has not started.");
        if (index === null) return fail("You are watching this game.");
        const as = request.as ?? index;
        if (!session.state.players[as] || !mayActFor(session.state, index, as)) return fail("That player has not let you act for them.");
        const refusal = as === index ? OK : this.mayHelp(as, request.action);
        return refusal.ok ? this.dispatch(as, request.action) : refusal;
      }
      case "undo": {
        if (!session || index === null) return fail("There is nothing to undo.");
        const undone = toResult(session.undo(index));
        if (undone.ok) this.liftWaits(); // Going back can bring one back.
        return undone;
      }
      case "chat": {
        const text = cleanText(request.text, MAX_CHAT);
        if (!text) return fail("Write a message first.");
        if (session && index !== null) return this.dispatch(index, { type: "chat", text });
        room.chat = [...room.chat, { seat: index, name: actor.name, text }].slice(-50);
        return OK;
      }
      case "answerOffer":
        if (!this.offer || (peer ? peer !== this.offer.peer : request.accept)) return fail("That question is no longer open.");
        this.offer.done(request.accept ? null : peer ? `${actor.name} declined. You are still the organizer.` : "You kept the table.");
        return OK;
      case "ping":
        this.signal({ from: index, name: actor.name, target: request.target });
        return OK;
      case "emote": {
        const event = { from: index, name: actor.name, emote: cleanText(request.emote, 24) };
        for (const other of this.peers) if (other.greeted) other.channel.send({ t: "emote", ...event } satisfies HostMessage);
        this.sink.emote(event);
        return OK;
      }
      default:
        return fail("That is not possible here.");
    }
  }

  /** A helper plays someone's cards. The authority of the person they help stays behind. */
  private mayHelp(seat: Seat, action: Action): Result {
    if (PERSONAL.has(action.type)) return fail("Only that player can do this.");
    const { state } = this.session!;
    // The engine lets an organizer do more than others, and lets people act for whoever trusts them.
    // The helper may do what comes out the same without that.
    if (seat !== state.organizer && !state.players.some(({ delegate }) => delegate === seat)) return OK;
    const alone = { ...state, organizer: -1, players: state.players.map((player) => (player.delegate === seat ? { ...player, delegate: null } : player)) };
    const [plain, real] = [apply(alone, seat, action), apply(state, seat, action)];
    if (!plain.ok) return plain;
    if (!real.ok) return real;
    const same = { ...plain.state, organizer: real.state.organizer, players: plain.state.players.map((player, index) => ({ ...player, delegate: real.state.players[index].delegate })) };
    return JSON.stringify(same) === JSON.stringify(real.state) ? OK : fail("Only that player or the organizer can do this.");
  }

  private dispatch(seat: Seat, action: Action): Result {
    if (action.type === "passOrganizer") return fail("Use Transfer hosting to hand over the table.");
    try {
      return toResult(this.session!.dispatch(seat, action));
    } catch (error) {
      console.error(error); // The game is unchanged, and whoever asked still needs an answer.
      return fail("That did not work.");
    }
  }

  /** A card is only pointed out to people who can see it. */
  private signal(event: PingEvent): void {
    const { kind, id } = event.target;
    for (const peer of this.peers) {
      if (peer.greeted && (kind === "seat" || peer.view?.shows(id))) peer.channel.send({ t: "ping", ...event } satisfies HostMessage);
    }
    if (kind === "seat" || this.writer.shows(id)) this.sink.ping(event);
  }

  /** This browser now looks through another seat's eyes. */
  private newViewer(): void {
    this.reader = new ViewReader();
    this.writer = new ViewWriter();
    this.view = null;
  }

  /* ---------- state going out ---------- */

  private status(): LobbyState["status"] {
    if (!this.session) return "lobby";
    return this.session.state.status === "finished" ? "finished" : "playing";
  }

  private isHere(key: string): boolean {
    return this.room.local.includes(key) || [...this.peers].some((peer) => peer.key === key);
  }

  private watchers(): LobbyState["spectators"] {
    return [...this.peers].filter((peer) => peer.greeted && peer.key === null).map(({ id, name }) => ({ id, name }));
  }

  private lobbyNow(): LobbyState {
    const spectators = this.watchers();
    const offer = rooms.seatOf(this.room, this.offer?.peer.key ?? null);
    return rooms.lobbyOf(this.room, { status: this.status(), spectators, offer, connected: (key) => this.isHere(key) });
  }

  private viewOf(seat: Seat | null): GameView {
    const session = this.session!;
    const view = viewFor(session.state, seat, { canUndo: seat !== null && session.canUndo(seat) });
    if (!this.room.seats.some(({ standIn }) => standIn === "bot")) return view;
    return { ...view, players: view.players.map((player) => (isBotSeat(this.room.seats[player.seat]) ? { ...player, kind: "bot" } : player)) };
  }

  private changed(): void {
    if (this.closed) return;
    const { room, me } = this;
    const controls = room.local.flatMap((key) => rooms.seatOf(room, key) ?? []);
    const seat = rooms.seatOf(room, me.key);
    if (this.session) room.rules = this.session.state.rules; // Players may have undone a change.
    const lobby = withYou(this.lobbyNow(), controls);
    if (diff(this.lobby, lobby)) this.lobby = lobby;
    if (this.session) {
      for (const [index, { kind, key }] of room.seats.entries()) {
        this.session.setConnected(index, kind === "bot" || (key !== null && this.isHere(key)));
      }
      const update = this.writer.next(this.viewOf(seat));
      if (update) this.view = this.reader.apply(update);
    } else this.newViewer();
    this.sink.set({ seat, controls, lobby: this.lobby, view: this.view });
    this.scheduleFlush();
    this.saveTimer ??= setTimeout(() => void this.saveNow(), SAVE_MS);
    this.scheduleBots();
  }

  private scheduleFlush(): void {
    if (!this.peers.size || this.flushDue) return;
    this.flushDue = true;
    const wait = this.flushedAt + FLUSH_MS - Date.now();
    // Without a timer when possible: background tabs delay those by a second or more.
    if (wait > 0) this.flushTimer = setTimeout(() => this.flush(), wait);
    else queueMicrotask(() => this.flush());
  }

  private flush(): void {
    clearTimeout(this.flushTimer);
    this.flushDue = false;
    this.flushedAt = Date.now();
    const lobby = this.lobbyNow();
    const lobbyText = JSON.stringify(lobby);
    for (const peer of this.peers) {
      if (!peer.greeted) continue;
      const send = (message: HostMessage) => peer.channel.send(message);
      const seat = rooms.seatOf(this.room, peer.key);
      const personal = `${seat} ${peer.secret} ${lobbyText}`;
      if (personal !== peer.lobbySent) send({ t: "lobby", lobby, seat, secret: peer.secret });
      peer.lobbySent = personal;
      if (this.session) {
        peer.view ??= new ViewWriter();
        const update = peer.view.next(this.viewOf(seat));
        if (update) send({ t: "view", ...update });
      } else peer.view = null;
      for (const reply of peer.replies.splice(0)) send(reply);
    }
  }

  /* ---------- bots ---------- */

  private get pace(): BotPace {
    return this.fixedPace ?? (this.room.fastBots ? FAST_PACE : NORMAL_PACE);
  }

  private scheduleBots(delay = this.pace.action()): void {
    if (this.status() !== "playing" || this.handoff || !this.room.seats.some(isBotSeat)) return;
    this.botTimer ??= setTimeout(() => {
      this.botTimer = undefined;
      if (this.status() === "playing" && !this.handoff && this.botActs()) this.changed();
    }, delay);
  }

  /** Lets the first bot that wants to do something do it. */
  private botActs(): boolean {
    const { active } = this.session!.state;
    const bots = this.room.seats.flatMap((seat, index) => (isBotSeat(seat) ? [index] : []));
    for (const seat of bots.sort((a, b) => Number(b === active) - Number(a === active))) {
      const view = this.viewOf(seat);
      // The engine only asks people, so a stand-in answers like any bot: it agrees.
      const asked = view.requests.find(({ to }) => to === seat);
      const action: Action | null = asked ? { type: "answer", request: asked.id, accept: true } : chooseAction(view, seat, Math.random);
      if (!action) continue;
      const wait = action.type === "resolve" ? this.responseTimeLeft(action.item) : 0;
      if (wait > 0) {
        this.scheduleBots(Math.min(wait, 250)); // Checked often, so "no response" speeds things up.
        continue;
      }
      if (this.dispatch(seat, action).ok) return true;
      const instead = fallbackAction(view, seat);
      if (instead && this.dispatch(seat, instead).ok) return true;
    }
    return false;
  }

  private responseTimeLeft(id: string): number {
    if (this.waitingOn?.id !== id) this.waitingOn = { id, since: Date.now() };
    const { stack, players } = this.session!.state;
    const item = stack.find((each) => each.id === id)!;
    const open = players.some(
      ({ seat, connected, eliminated }) => connected && !eliminated && !isBotSeat(this.room.seats[seat]) && !item.oks.includes(seat) && !item.holds.includes(seat),
    );
    return open ? this.waitingOn.since + this.pace.response - Date.now() : 0;
  }

  /* ---------- saving ---------- */

  private snapshotSave(): SavedGame {
    const { room, session } = this;
    const savedAt = new Date().toISOString();
    return {
      app: "decklab-game",
      schema: 2,
      savedAt,
      room,
      session: session?.serialize() ?? null,
      summary: summarize(room, session?.state ?? null, savedAt),
    };
  }

  /** Whether the browser stored it. */
  private async saveNow(): Promise<boolean> {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.closed) return false;
    const saved = await this.settling(this.store.save(this.snapshotSave()));
    if (this.unsaved === saved) this.sink.set({ unsaved: (this.unsaved = !saved) });
    return saved;
  }

  /** Another tab gets the game only after this. Resolves to whether it worked. */
  private settling(work: Promise<void>): Promise<boolean> {
    const done = work.then(() => true, () => false);
    this.settled = Promise.all([this.settled, done]).then(() => {});
    return done;
  }

  /** reason: shown to this browser's user. */
  private close(reason: string | null): void {
    this.shut();
    this.sink.set({ status: "closed", error: reason, view: null });
  }

  private shut(): void {
    this.closed = true;
    void Promise.all([this.held, this.settled]).then(([release]) => release?.());
    clearTimeout(this.flushTimer);
    clearTimeout(this.saveTimer);
    clearTimeout(this.botTimer);
    for (const peer of this.peers) peer.channel.close();
    const endpoints = [...this.endpoints.values()];
    for (const endpoint of endpoints) endpoint.listen({ channel: (channel) => channel.close(), status: () => {} });
    // Leaves goodbyes time to arrive.
    setTimeout(() => endpoints.forEach((endpoint) => endpoint.close()), 1_000);
  }

  /* ---------- organizer ---------- */

  private makeOps(): HostOps {
    const { room } = this;
    const change = (work: () => Result | void): Result => {
      if (this.handoff) return fail("The table is moving to a new organizer. Try again in a moment.");
      const result = work() ?? OK;
      if (result.ok) this.changed();
      return result;
    };
    const inLobby = (work: () => Result): Result => change(() => (this.session ? fail("The game has already started.") : work()));
    const known = (index: Seat) => room.seats[index] !== undefined && room.seats[index].kind !== "open";
    /** For players who are away during a game. */
    const missing = (index: Seat, work: () => Result): Result =>
      change(() => {
        const seat = room.seats[index];
        if (!this.session) return fail("The game has not started.");
        if (seat?.kind !== "human") return fail("There is no player in that seat.");
        if (seat.key && this.isHere(seat.key)) return fail(`${seat.name} is still connected.`);
        return work();
      });

    return {
      setPreset: (preset) => inLobby(() => rooms.setPreset(room, preset)),
      setSeatCount: (count) => inLobby(() => rooms.setSeatCount(room, count)),
      setRules: (rules) =>
        change(() => {
          if (this.session) {
            const seat = rooms.organizerSeat(room);
            return seat === null ? fail("Take a seat first.") : this.dispatch(seat, { type: "setRules", rules });
          }
          room.rules = { ...room.rules, ...rules };
        }),
      addBot: (seat, deck, name) => inLobby(() => rooms.addBot(room, seat, deck, cleanName(name))),
      setFastBots: (fast) => void change(() => void (room.fastBots = fast)),
      addLocalSeat: (seat, name) =>
        inLobby(() => {
          const key = sha256(newSecret());
          if (!rooms.claimSeat(room, seat, cleanName(name), key)) return fail("That seat is taken.");
          room.local.push(key);
          this.me.key = key;
          return OK;
        }),
      setActingSeat: (seat) => {
        const key = room.seats[seat]?.key;
        if (!key || !room.local.includes(key)) return fail("That seat is not played from this browser.");
        this.me.key = key;
        this.newViewer();
        this.changed();
        return OK;
      },
      moveSeat: (from, to) => inLobby(() => rooms.moveSeat(room, from, to)),
      kick: (index) =>
        change(() => {
          if (!known(index)) return fail("That seat is empty.");
          const seat = room.seats[index];
          if (index === rooms.organizerSeat(room)) return fail("You can't remove yourself.");
          const { key } = seat;
          if (this.session) {
            if (seat.kind === "bot") return fail("Bots stay until the game ends.");
            if (key && room.local.includes(key)) return fail("You play that seat yourself.");
            seat.key = null;
            this.botPlays(index);
          } else {
            rooms.clearSeat(room, index);
            if (this.me.key === key) this.me.key = room.local[0] ?? null;
          }
          for (const peer of [...this.peers]) if (key && peer.key === key) this.bye(peer, "The organizer removed you from this table.", true);
        }),
      kickSpectator: (id) => {
        const peer = [...this.peers].find((other) => other.id === id && other.key === null);
        if (!peer) return fail("They already left.");
        this.bye(peer, "The organizer removed you from this table.", true);
        return OK;
      },
      setLocked: (locked) => void change(() => void (room.locked = locked)),
      newInvitation: () =>
        change(() => {
          if (!this.transport) return fail("This table is not online.");
          this.replaceCode(true);
        }),
      start: () => inLobby(() => this.start()),
      rematch: () =>
        change(() => {
          if (!this.session) return fail("The game has not started.");
          this.offer?.done("The table went back to the lobby. You are still the organizer."); // The question is only shown at the table.
          this.session = null;
          rooms.backToLobby(room);
        }),
      replaceWithBot: (index) =>
        missing(index, () => {
          this.botPlays(index);
          return OK;
        }),
      letActFor: (index, by) =>
        missing(index, () => {
          const result = this.dispatch(index, { type: "delegate", to: by });
          if (result.ok) room.seats[index].standIn = by === null ? null : "player";
          return result;
        }),
      transferHost: (seat) => this.transfer(seat),
      save: async () => {
        if (!(await this.saveNow())) throw new Error("This browser could not save the game. Export it to keep it.");
        return room.id;
      },
      exportSave: () => JSON.stringify(this.snapshotSave()),
      end: () => {
        this.sayBye("The organizer closed this table.", true);
        void this.settling(this.store.delete(room.id));
        this.close(null);
      },
    };
  }

  private start(): Result {
    const { room } = this;
    const blockers = rooms.startBlockers(room);
    if (blockers.length) return fail(blockers.join(" "));
    const gameId = crypto.randomUUID();
    let state: GameState;
    try {
      state = createGame({
        id: gameId,
        preset: room.preset,
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
        rules: room.rules,
        players: room.seats.map(({ name, kind, deck }) => ({ name, kind: kind === "bot" ? "bot" : "human", deck: deck! })),
        // With the organizer only watching, a bot holds the title so no player gets extra powers.
        organizer: rooms.organizerSeat(room) ?? Math.max(0, room.seats.findIndex(({ kind }) => kind === "bot")),
      });
    } catch (error) {
      return fail(error instanceof Error ? error.message : "The game could not start.");
    }
    room.gameId = gameId;
    this.session = createSession(state);
    return OK;
  }

  private async transfer(index: Seat): Promise<Result> {
    const { room, transport } = this;
    const seat = room.seats[index];
    const peer = [...this.peers].find((other) => seat?.key && other.key === seat.key);
    if (!transport || !peer) return fail("Pick a player who is connected.");
    if (this.offer || this.handoff) return fail("You already asked someone to take over.");
    if (room.local.length > 1) return fail("You play more than one seat. Only one can move to another browser.");

    // Nothing leaves this browser before they agree. Play goes on meanwhile.
    const refusal = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => done(`${seat.name} did not answer. You are still the organizer.`), OFFER_MS);
      const done = (result: string | null) => {
        clearTimeout(timer);
        this.offer = null;
        resolve(result);
      };
      this.offer = { peer, done };
      this.changed();
    });
    this.changed();
    if (this.closed) return fail("This table is closed.");
    if (refusal !== null) return fail(refusal);
    if (!this.peers.has(peer) || peer.key !== seat.key || room.local.length > 1) return fail("The table changed in the meantime. Try again.");

    // Only hashes are kept, so this browser needs a new secret to return to its own seat.
    const own = room.local.length ? newSecret() : null;
    if (own) {
      const key = sha256(own);
      room.seats[rooms.organizerSeat(room)!].key = key;
      room.local = [key];
      this.me.key = key;
    }
    this.flush();
    const code = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => done(null), HANDOFF_MS);
      const done = (result: string | null) => {
        clearTimeout(timer);
        resolve(result);
      };
      this.handoff = { peer, done };
      peer.channel.send({ t: "handoff", save: this.snapshotSave() } satisfies HostMessage);
    });
    this.handoff = null;
    if (this.closed) return fail("This table is closed.");
    if (!code) {
      if (this.peers.has(peer)) peer.channel.close(); // It may still be preparing; reconnecting clears that.
      this.changed();
      return fail(`${seat.name} could not take over. You are still the organizer.`);
    }

    void this.saveNow(); // The copy to fall back on must not miss the last moves.
    // The new host goes first, so it is listening when the others arrive.
    for (const other of [peer, ...[...this.peers].filter((each) => each !== peer)]) {
      other.channel.end({ t: "moved", code } satisfies HostMessage);
    }
    this.peers.clear();
    this.shut();
    const { name } = this.me;
    if (own) this.seats.set(code, own);
    // Kept until the new host has proven to work, so a failed move never loses the game.
    const onJoined = () => void this.store.delete(room.id);
    this.sink.set({ lobby: { ...this.lobby!, code } });
    this.sink.swap((sink) => new RemoteCore(sink, { code, name, transport, secret: own, soft: false, store: this.store, seats: this.seats, onJoined }));
    return OK;
  }
}

const toResult = (result: { ok: true } | { ok: false; error: string }): Result => (result.ok ? OK : fail(result.error));

export interface CreateHostOptions extends HostOptions {
  readonly name: string;
  readonly preset?: PresetId;
  readonly seatCount?: number;
}

/** Opens a new table with its creator in seat 1. */
export function createHost({ name, preset = "ffa", seatCount, ...options }: CreateHostOptions): RoomClient {
  const room = rooms.createRoom(preset, seatCount);
  const own = cleanName(name);
  room.local = [sha256(newSecret())];
  rooms.claimSeat(room, 0, own, room.local[0]);
  return openRoom((sink) => new HostCore(sink, room, own, options));
}

/** Reopens a saved table under its old code. Everyone else reconnects by themselves. */
export async function resumeGame(id: string, options: HostOptions): Promise<RoomClient> {
  const held = await holdGame(id);
  if (!held) throw new Error("This game is already open in another tab.");
  try {
    // Only now: a tab that had it open may just have written its last changes.
    const saved = await (options.store ?? defaultStore()).load(id);
    if (!saved) throw new Error("That game is no longer saved in this browser.");
    return openRoom((sink) => hostSaved(sink, saved, options, { held: Promise.resolve(held) }));
  } catch (error) {
    held();
    throw error;
  }
}

/** Copies the save first: the live room must not share objects with stored data. */
export function hostSaved(sink: Sink, saved: SavedGame, options: HostOptions, extra: { endpoint?: Endpoint; held?: ReturnType<typeof holdGame> }): HostCore {
  const { room, session } = structuredClone(saved);
  const name = room.seats[rooms.seatOf(room, room.local[0] ?? null) ?? -1]?.name ?? "Organizer";
  return new HostCore(sink, room, name, options, { session, ...extra });
}
