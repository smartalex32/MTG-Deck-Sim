// Moves JSON messages between the host's browser and everyone else's. All transports share
// the same framing, so size limits and dead-peer detection behave the same everywhere.
import type { DataConnection, Peer as PeerType } from "peerjs";

export interface ChannelHandlers {
  message(message: unknown, size: number): void;
  close(): void;
}

export interface Channel {
  /** Messages that arrive before this call are kept for it. */
  listen(handlers: ChannelHandlers): void;
  send(message: unknown): void;
  /** Sends a last message, ignores anything that still arrives, then closes. */
  end(message: unknown): void;
  close(): void;
}

/** "taken": the id is still held, usually by this same table before a page refresh. */
export type HostStatus = "connecting" | "online" | "offline" | "taken";

export interface EndpointHandlers {
  /** Left out: channels wait for the next listen(). */
  channel?(channel: Channel): void;
  status(status: HostStatus): void;
}

/** A hosted room id. Keeps retrying on its own until closed. */
export class Endpoint {
  status: HostStatus = "connecting";
  private waiting: Channel[] = [];
  private handlers: EndpointHandlers | null = null;
  private readonly onClose: () => void;

  constructor(onClose: () => void) {
    this.onClose = onClose;
  }

  listen(handlers: EndpointHandlers): void {
    this.handlers = handlers;
    handlers.status(this.status);
    if (handlers.channel) for (const channel of this.waiting.splice(0)) handlers.channel(channel);
  }

  setStatus(status: HostStatus): void {
    this.status = status;
    this.handlers?.status(status);
  }

  deliver(channel: Channel): void {
    if (this.handlers?.channel) this.handlers.channel(channel);
    else this.waiting.push(channel);
  }

  close(): void {
    this.handlers = null;
    this.onClose();
  }
}

export interface Transport {
  host(roomId: string): Endpoint;
  /** Rejects with JoinError. */
  join(roomId: string): Promise<Channel>;
}

export class JoinError extends Error {
  readonly reason: "not-found" | "unreachable";
  constructor(reason: "not-found" | "unreachable") {
    super(reason);
    this.reason = reason;
  }
}

/* ---------- framing ---------- */

/** A raw text pipe. Delivers in order. */
interface Wire {
  send(text: string): void;
  close(): void;
}

interface Timing {
  readonly beatMs: number;
  readonly deadMs: number;
}
const TIMING: Timing = { beatMs: 4_000, deadMs: 12_000 };

// WebRTC messages above 16 KB are not safe across browsers.
const CHUNK = 16_000;
/** A host accepts at most one deck's worth of data per message. */
export const MAX_FROM_GUEST = 1_500_000;
/** A client also receives whole saves when it takes over a table. */
const MAX_FROM_HOST = 64_000_000;

const PART = "+";
const LAST = ".";
const BEAT = "?";
/** Answers a beat. Background tabs may run timers rarely, but they still answer messages. */
const ECHO = "!";

/** ASCII only, so one character is one byte and chunks can be cut anywhere. */
const encode = (message: unknown): string =>
  JSON.stringify(message).replace(/[\u007f-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
/** What a message counts for against the size limits. */
export const sizeOf = (message: unknown): number => encode(message).length;

function frame(wire: Wire, maxIncoming: number, timing: Timing = TIMING) {
  let handlers: ChannelHandlers | null = null;
  const waiting: [unknown, number][] = [];
  let parts: string[] = [];
  let partSize = 0;
  let lastHeard = Date.now();
  let lastBeat = lastHeard;
  let muted = false;
  let closed = false;

  const beat = setInterval(() => {
    const now = Date.now();
    // After this page itself was asleep, silence says nothing about the other side.
    if (now - lastBeat > timing.deadMs) lastHeard = now;
    lastBeat = now;
    if (now - lastHeard > timing.deadMs) channel.close();
    else wire.send(BEAT);
  }, timing.beatMs);

  const channel: Channel = {
    listen(next) {
      handlers = next;
      for (const [message, size] of waiting.splice(0)) next.message(message, size);
      if (closed) next.close();
    },
    send(message) {
      if (closed) return;
      const text = encode(message);
      let start = 0;
      for (; text.length - start > CHUNK; start += CHUNK) wire.send(PART + text.slice(start, start + CHUNK));
      wire.send(LAST + text.slice(start));
    },
    end(message) {
      channel.send(message);
      muted = true;
      setTimeout(channel.close, 1_000);
    },
    close() {
      if (closed) return;
      closed = true;
      clearInterval(beat);
      wire.close();
      handlers?.close();
    },
  };

  return {
    channel,
    /** Feed for text arriving on the wire. */
    receive(text: unknown) {
      if (closed) return;
      lastHeard = Date.now();
      if (text === BEAT) return wire.send(ECHO);
      if (muted || text === ECHO) return;
      if (typeof text !== "string" || (partSize += text.length) > maxIncoming) return channel.close();
      parts.push(text.slice(1));
      if (text[0] === PART) return;
      const size = partSize;
      const whole = parts.join("");
      parts = [];
      partSize = 0;
      let message: unknown;
      try {
        message = JSON.parse(whole);
      } catch {
        return channel.close();
      }
      if (handlers) handlers.message(message, size);
      else waiting.push([message, size]);
    },
  };
}

export const backoff = (attempt: number, maxMs: number): number => Math.min(maxMs, 1_000 * 2 ** attempt) * (0.75 + Math.random() / 2);

/* ---------- PeerJS (WebRTC, public broker) ---------- */

const OPEN_TIMEOUT_MS = 20_000;

function peerChannel(connection: DataConnection, maxIncoming: number, onClose?: () => void): Channel {
  const { channel, receive } = frame(
    {
      send: (text) => connection.send(text),
      close: () => {
        connection.close();
        onClose?.();
      },
    },
    maxIncoming,
  );
  connection.on("data", receive);
  connection.on("close", channel.close);
  connection.on("error", channel.close);
  return channel;
}

export class PeerTransport implements Transport {
  host(roomId: string): Endpoint {
    let peer: PeerType | null = null;
    let stopped = false;
    let taken = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const endpoint = new Endpoint(() => {
      stopped = true;
      clearTimeout(timer);
      peer?.destroy();
    });
    const lost = () => {
      if (stopped) return;
      endpoint.setStatus(taken ? "taken" : "offline");
      clearTimeout(timer);
      timer = setTimeout(start, backoff(attempt++, 10_000));
    };
    const start = async () => {
      // Losing the broker leaves established peers connected, so keep the Peer and reconnect it.
      if (peer?.disconnected && !peer.destroyed) return peer.reconnect();
      try {
        const { Peer } = await import("peerjs");
        if (stopped) return;
        peer = new Peer(roomId, { debug: 0 });
      } catch {
        return lost();
      }
      peer.on("open", () => {
        attempt = 0;
        taken = false;
        endpoint.setStatus("online");
      });
      peer.on("connection", (connection) => {
        const giveUp = setTimeout(() => connection.close(), OPEN_TIMEOUT_MS);
        connection.on("open", () => {
          clearTimeout(giveUp);
          endpoint.deliver(peerChannel(connection, MAX_FROM_GUEST));
        });
      });
      peer.on("error", (error) => {
        taken = error.type === "unavailable-id";
      });
      peer.on("disconnected", lost);
      peer.on("close", lost);
    };
    void start();
    return endpoint;
  }

  async join(roomId: string): Promise<Channel> {
    const { Peer } = await import("peerjs").catch(() => {
      throw new JoinError("unreachable");
    });
    const peer = new Peer({ debug: 0 });
    return new Promise((resolve, reject) => {
      const fail = (reason: JoinError["reason"]) => {
        clearTimeout(timer);
        peer.destroy();
        reject(new JoinError(reason));
      };
      const timer = setTimeout(() => fail("unreachable"), OPEN_TIMEOUT_MS);
      let connected = false;
      peer.on("error", (error) => {
        if (!connected) fail(error.type === "peer-unavailable" ? "not-found" : "unreachable");
      });
      peer.on("open", () => {
        if (connected) return;
        const connection = peer.connect(roomId, { serialization: "raw", reliable: true });
        connection.on("open", () => {
          connected = true;
          clearTimeout(timer);
          resolve(peerChannel(connection, MAX_FROM_HOST, () => peer.destroy()));
        });
      });
    });
  }
}

/* ---------- BroadcastChannel (tabs of one browser) ---------- */

interface Packet {
  readonly to: "host" | "guest";
  readonly link: string;
  readonly kind: "open" | "data" | "close";
  readonly text?: string;
}

/** Turned on with ?net=local. */
export class LocalTransport implements Transport {
  host(roomId: string): Endpoint {
    const bus = new BroadcastChannel(roomId);
    const links = new Map<string, ReturnType<typeof frame>>();
    const endpoint = new Endpoint(() => {
      for (const { channel } of [...links.values()]) channel.close();
      bus.close();
    });
    const post = (packet: Omit<Packet, "to">) => bus.postMessage({ to: "guest", ...packet } satisfies Packet);
    bus.onmessage = ({ data }: MessageEvent<Packet>) => {
      if (data.to !== "host") return;
      const { link } = data;
      if (data.kind === "data") links.get(link)?.receive(data.text);
      else if (data.kind === "close") links.get(link)?.channel.close();
      else {
        const framed = frame(
          {
            send: (text) => post({ link, kind: "data", text }),
            close: () => {
              links.delete(link);
              post({ link, kind: "close" });
            },
          },
          MAX_FROM_GUEST,
        );
        links.set(link, framed);
        post({ link, kind: "open" });
        endpoint.deliver(framed.channel);
      }
    };
    endpoint.setStatus("online");
    return endpoint;
  }

  join(roomId: string): Promise<Channel> {
    const bus = new BroadcastChannel(roomId);
    const link = crypto.randomUUID();
    const post = (packet: Omit<Packet, "to" | "link">) => bus.postMessage({ to: "host", link, ...packet } satisfies Packet);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        bus.close();
        reject(new JoinError("not-found"));
      }, 1_500);
      let framed: ReturnType<typeof frame> | null = null;
      bus.onmessage = ({ data }: MessageEvent<Packet>) => {
        if (data.to !== "guest" || data.link !== link) return;
        if (data.kind === "data") framed?.receive(data.text);
        else if (data.kind === "close") framed?.channel.close();
        else {
          clearTimeout(timer);
          framed = frame(
            {
              send: (text) => post({ kind: "data", text }),
              close: () => {
                post({ kind: "close" });
                bus.close();
              },
            },
            MAX_FROM_HOST,
          );
          resolve(framed.channel);
        }
      };
      post({ kind: "open" });
    });
  }
}

/* ---------- in-memory (automated tests) ---------- */

export class MemoryNetwork {
  readonly rooms = new Map<string, Endpoint>();
  readonly timing: Timing;
  constructor(timing: Timing = TIMING) {
    this.timing = timing;
  }
}

/** One participant's connection to a MemoryNetwork. */
export class MemoryTransport implements Transport {
  /** Set to silently lose everything this participant sends or receives. */
  offline = false;
  private readonly network: MemoryNetwork;

  constructor(network: MemoryNetwork) {
    this.network = network;
  }

  host(roomId: string): Endpoint {
    const { rooms } = this.network;
    const endpoint: Endpoint & { owner?: MemoryTransport } = new Endpoint(() => {
      clearTimeout(timer);
      if (rooms.get(roomId) === endpoint) rooms.delete(roomId);
    });
    endpoint.owner = this;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const claim = () => {
      const free = !rooms.has(roomId);
      if (free) rooms.set(roomId, endpoint);
      else timer = setTimeout(claim, 20);
      endpoint.setStatus(free ? "online" : "taken");
    };
    claim();
    return endpoint;
  }

  async join(roomId: string): Promise<Channel> {
    await Promise.resolve();
    const endpoint = this.network.rooms.get(roomId) as (Endpoint & { owner: MemoryTransport }) | undefined;
    if (this.offline || endpoint?.owner.offline) throw new JoinError("unreachable");
    if (!endpoint) throw new JoinError("not-found");
    const carry = (deliver: () => void) => {
      if (!this.offline && !endpoint.owner.offline) setTimeout(deliver, 0);
    };
    const { timing } = this.network;
    const guest: ReturnType<typeof frame> = frame(
      { send: (text) => carry(() => host.receive(text)), close: () => carry(() => host.channel.close()) },
      MAX_FROM_HOST,
      timing,
    );
    const host: ReturnType<typeof frame> = frame(
      { send: (text) => carry(() => guest.receive(text)), close: () => carry(() => guest.channel.close()) },
      MAX_FROM_GUEST,
      timing,
    );
    endpoint.deliver(host.channel);
    return guest.channel;
  }
}

/** The transport for this page: WebRTC, or tabs of this browser with ?net=local. */
export const defaultTransport = (): Transport =>
  new URLSearchParams(location.search).get("net") === "local" ? new LocalTransport() : new PeerTransport();
