// Everyone who is not the host: keeps one connection to the organizer's browser alive,
// sends requests and shows what comes back.
import type { Core, RoomClient, Sink } from "./handle.ts";
import { openRoom, withYou } from "./handle.ts";
import { sha256 } from "./hash.ts";
import { ViewReader } from "./patch.ts";
import type { ClientMessage, HostMessage, Request, Result } from "./protocol.ts";
import { cleanName, fail, newCode, OK, parseInvite, PROTOCOL, roomId } from "./protocol.ts";
import type { LobbyState } from "./room.ts";
import { OLD_CODES } from "./room.ts";
import type { GameStore, SavedGame } from "./saves.ts";
import type { SeatStore } from "./seats.ts";
import { browserSeats } from "./seats.ts";
import type { Channel, Endpoint, Transport } from "./transport.ts";
import { backoff, JoinError } from "./transport.ts";

const HELLO_MS = 15_000;
const RETRY_MAX_MS = 15_000;
const TAKEOVER_MS = 40_000;

export interface RemoteOptions {
  readonly code: string;
  readonly name: string;
  readonly transport: Transport;
  readonly secret: string | null;
  /** Ask for the seat only if nobody is using it right now. */
  readonly soft: boolean;
  readonly seats: SeatStore;
  /** Where the game is saved if this player takes over as organizer. */
  readonly store?: GameStore;
  /** After handing over hosting: runs once the new host has let us in. */
  readonly onJoined?: () => void;
}

export class RemoteCore implements Core {
  secret: string | null;
  private readonly sink: Sink;
  private readonly options: RemoteOptions;
  private code: string;
  private soft: boolean;
  private channel: Channel | null = null;
  /** Changes with every new connection attempt; late events of older ones are ignored. */
  private run = 0;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private joined = false;
  private ready = false;
  private closed = false;
  private nextId = 0;
  private readonly pending = new Map<number, (result: Result) => void>();
  private reader = new ViewReader();
  private lobby: LobbyState | null = null;
  /** Everything needed to host, waiting for the old host's go-ahead. */
  private takeover: { code: string; endpoint: Endpoint; become: () => void } | null = null;

  constructor(sink: Sink, options: RemoteOptions) {
    this.sink = sink;
    this.options = options;
    this.code = options.code;
    this.secret = options.secret;
    this.soft = options.soft;
    sink.set({ role: options.secret ? "player" : "spectator", status: "connecting", error: null, unsaved: false });
    void this.connect();
  }

  request(request: Request): Promise<Result> {
    if (!this.ready) return Promise.resolve(fail(this.closed ? "You left this table." : "Reconnecting. Try again in a moment."));
    return this.send(request);
  }

  leave(): void {
    if (this.closed) return;
    // In the lobby the seat opens up again. During a game it waits for its player.
    if (this.ready && this.secret && this.lobby?.status === "lobby") {
      this.options.seats.set(this.code, null);
      this.channel?.end({ t: "leaveSeat", id: ++this.nextId } satisfies ClientMessage);
      this.channel = null;
    }
    this.finish(null);
  }

  suspend(leaving: boolean): void {
    if (leaving) this.channel?.close(); // Tells the host at once instead of after a timeout.
  }

  wake(): void {
    if (this.closed || this.channel || !this.retry) return;
    this.attempt = 0;
    void this.connect();
  }

  /* ---------- connection ---------- */

  private async connect(): Promise<void> {
    clearTimeout(this.retry);
    this.retry = undefined;
    const run = ++this.run;
    let channel: Channel;
    try {
      channel = await this.options.transport.join(roomId(this.code));
    } catch (error) {
      if (run === this.run) this.unreachable(error instanceof JoinError ? error.reason : "unreachable");
      return;
    }
    if (run !== this.run) return channel.close();
    this.channel = channel;
    const impatient = setTimeout(() => !this.ready && channel.close(), HELLO_MS);
    channel.listen({
      message: (message) => {
        if (run === this.run) this.receive(message as HostMessage);
      },
      close: () => {
        clearTimeout(impatient);
        if (run === this.run) this.lost();
      },
    });
    this.nextId = 0;
    const { secret, soft } = this;
    const result = await this.send({ t: "hello", v: PROTOCOL, name: this.options.name, ...(secret ? { secret, soft } : {}) });
    if (!result.ok || run !== this.run) return;
    this.ready = true;
    if (!this.joined) this.options.onJoined?.();
    this.joined = true;
    this.soft = false;
    this.attempt = 0;
    this.sink.set({ status: "online", error: null });
  }

  private unreachable(reason: JoinError["reason"]): void {
    if (!this.joined && !this.secret && reason === "not-found") {
      return this.finish("There is no open table with that code. Check the code, or ask the organizer to open the table.");
    }
    this.again(reason === "not-found" ? "The organizer is offline. Waiting for them to come back." : "Can't connect right now. Trying again.");
  }

  private lost(): void {
    this.disconnect();
    this.again(null);
  }

  private disconnect(): void {
    this.run++;
    this.channel = null;
    this.ready = false;
    this.reader = new ViewReader();
    this.takeover?.endpoint.close();
    this.takeover = null;
    for (const settle of this.pending.values()) settle(fail("The connection was lost. Check whether your last action went through."));
    this.pending.clear();
  }

  private again(error: string | null): void {
    this.sink.set({ status: this.joined ? "reconnecting" : "connecting", error });
    this.retry = setTimeout(() => void this.connect(), backoff(this.attempt++, RETRY_MAX_MS));
  }

  private finish(error: string | null): void {
    const { channel } = this;
    this.closed = true;
    clearTimeout(this.retry);
    this.disconnect();
    channel?.close();
    this.sink.set({ status: "closed", error });
  }

  private send(request: Request): Promise<Result> {
    const id = ++this.nextId;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.channel!.send({ ...request, id } satisfies ClientMessage);
    });
  }

  /* ---------- from the host ---------- */

  private receive(message: HostMessage): void {
    switch (message.t) {
      case "reply": {
        const settle = this.pending.get(message.id);
        this.pending.delete(message.id);
        settle?.(message.error === undefined ? OK : fail(message.error));
        return;
      }
      case "lobby": {
        const { seat, secret } = message;
        const { code } = message.lobby;
        // A soft request that was refused must not erase the other tab's seat.
        if (secret !== this.secret && (secret || !this.soft)) this.options.seats.set(this.code, secret);
        if (secret && code !== this.code) this.options.seats.set(code, secret);
        this.code = code;
        this.secret = secret;
        const controls = seat === null ? [] : [seat];
        this.lobby = withYou(message.lobby, controls);
        this.sink.set({ role: seat === null ? "spectator" : "player", seat, controls, lobby: this.lobby });
        if (this.lobby.status === "lobby") {
          this.reader = new ViewReader();
          this.sink.set({ view: null });
        }
        return;
      }
      case "view":
        return this.sink.set({ view: this.reader.apply(message) });
      case "ping":
        return this.sink.ping({ from: message.from, name: message.name, target: message.target });
      case "emote":
        return this.sink.emote({ from: message.from, name: message.name, emote: message.emote });
      case "handoff":
        return void this.takeOver(message.save as SavedGame);
      case "moved":
        return this.move(message.code);
      case "bye":
        // Not after a soft request: that seat is still in use in another tab.
        if (message.forget && this.secret && !this.soft) this.options.seats.set(this.code, null);
        return this.finish(message.reason);
    }
  }

  /* ---------- hosting moves ---------- */

  private async takeOver(save: SavedGame): Promise<void> {
    const { transport, store, seats } = this.options;
    const { channel, run, secret } = this;
    const code = newCode();
    const endpoint = transport.host(roomId(code));
    try {
      const { hostSaved } = await import("./host.ts");
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(reject, TAKEOVER_MS);
        endpoint.listen({
          status: (status) => {
            if (status !== "online") return;
            clearTimeout(timer);
            resolve();
          },
        });
      });
      if (run !== this.run || !secret) throw new Error("The old host is gone.");
      // A new id, because the old host deletes its own copy.
      const room = { ...save.room, id: crypto.randomUUID(), codes: [code, ...save.room.codes].slice(0, OLD_CODES + 1), local: [sha256(secret)] };
      const become = () => this.sink.swap((sink) => hostSaved(sink, { ...save, room }, { transport, store, seats }, { endpoint }));
      this.takeover = { code, endpoint, become };
      await this.send({ t: "tookOver", code });
    } catch {
      endpoint.close();
      channel?.close();
    }
  }

  private move(code: string): void {
    const { channel, takeover } = this;
    this.takeover = null;
    this.disconnect();
    channel?.close();
    if (takeover?.code === code) {
      this.closed = true;
      return takeover.become();
    }
    this.code = code;
    if (this.secret) this.options.seats.set(code, this.secret);
    this.sink.set({ status: "reconnecting", error: "The table is moving to a new organizer." });
    void this.connect();
  }
}

export interface JoinOptions {
  /** A table code, or an invitation or recovery link. */
  readonly code: string;
  readonly name: string;
  readonly transport: Transport;
  readonly recoverySecret?: string;
  /** Watch, even when this browser holds a seat at the table. */
  readonly asSpectator?: boolean;
  readonly seats?: SeatStore;
  readonly store?: GameStore;
}

/** Throws when the code cannot be a table code. Everything later is reported through the snapshot. */
export function joinRoom({ code: text, name, transport, recoverySecret, asSpectator, seats = browserSeats, store }: JoinOptions): RoomClient {
  const invite = parseInvite(text);
  if (!invite) throw new Error("That is not a table code. Codes have 6 letters and numbers.");
  const { code } = invite;
  const given = recoverySecret ?? invite.secret;
  const known = asSpectator ? null : given ? { secret: given, sure: true } : seats.get(code);
  return openRoom(
    (sink) =>
      new RemoteCore(sink, { code, name: cleanName(name), transport, secret: known?.secret ?? null, soft: known !== null && !known.sure, seats, store }),
  );
}
