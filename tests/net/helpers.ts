// Shared by the net tests: small decks, a pretend network and a tap on everything sent.
import type { CardData } from "../../src/cards/types.ts";
import { memoryKv } from "../../src/cards/kv.ts";
import type { GameDeckCopy } from "../../src/deck/types.ts";
import type { Seat } from "../../src/game/types.ts";
import type { RoomClient } from "../../src/net/handle.ts";
import type { CreateHostOptions } from "../../src/net/host.ts";
import { createHost } from "../../src/net/host.ts";
import type { JoinOptions } from "../../src/net/client.ts";
import { joinRoom } from "../../src/net/client.ts";
import type { HostMessage } from "../../src/net/protocol.ts";
import type { GameStore } from "../../src/net/saves.ts";
import { gameStore } from "../../src/net/saves.ts";
import type { SeatStore } from "../../src/net/seats.ts";
import { memorySeats } from "../../src/net/seats.ts";
import type { Channel } from "../../src/net/transport.ts";
import { MemoryNetwork, MemoryTransport } from "../../src/net/transport.ts";

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(check: () => unknown, what: string, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await sleep(5);
  }
}

export function card(name: string, image = "", typeLine = "Creature — Elf"): CardData {
  const land = typeLine.includes("Land");
  return {
    id: `print-${name}`,
    oracleId: `oracle-${name}`,
    name,
    layout: "normal",
    faces: [{ name, manaCost: land ? "" : "{G}", typeLine, oracleText: "", ...(land ? {} : { power: "1", toughness: "1" }), image, imageSmall: "", art: "" }],
    cmc: land ? 0 : 1,
    colors: land ? [] : ["G"],
    colorIdentity: ["G"],
    producedMana: land ? ["G"] : [],
    keywords: [],
    legalities: { commander: "legal" },
    set: "tst",
    setName: "Test",
    collectorNumber: "1",
    releasedAt: "2024-01-01",
    rarity: "common",
    artist: "",
    finishes: ["nonfoil"],
    prices: { usd: null, usdFoil: null, eur: null },
    gameChanger: false,
    edhrecRank: null,
    tokens: [],
  };
}

/** 100 cards, every one of them named after the deck so a leak can be traced to its owner. */
export function deck(name: string): GameDeckCopy {
  return {
    deckId: `deck-${name}`,
    name: `${name} deck`,
    format: "commander",
    capturedAt: "2026-01-01T00:00:00.000Z",
    commanders: [{ card: card(`${name} Commander`, "", "Legendary Creature — Elf"), qty: 1 }],
    main: [
      { card: card(`${name} Forest`, "", "Basic Land — Forest"), qty: 39 },
      ...Array.from({ length: 60 }, (_, i) => ({ card: card(`${name} Secret ${i}`), qty: 1 })),
    ],
    side: [],
    warnings: [],
  };
}

interface Sent {
  /** Which connection it went to, in order of joining. */
  readonly to: number;
  readonly message: HostMessage;
}

/** Everything one test needs. close() stops all timers. */
export function table() {
  const network = new MemoryNetwork({ beatMs: 30, deadMs: 150 });
  const store = gameStore(Promise.resolve(memoryKv()));
  const sent: Sent[] = [];
  const open: RoomClient[] = [];
  let links = 0;

  class TappedTransport extends MemoryTransport {
    override host(roomId: string) {
      const endpoint = super.host(roomId);
      const deliver = endpoint.deliver.bind(endpoint);
      endpoint.deliver = (channel: Channel) => {
        const to = links++;
        const record = (message: unknown) => sent.push({ to, message: structuredClone(message) as HostMessage });
        deliver({
          listen: channel.listen,
          close: channel.close,
          send: (message) => (record(message), channel.send(message)),
          end: (message) => (record(message), channel.end(message)),
        });
      };
      return endpoint;
    }
  }

  return {
    network,
    store,
    sent,
    transport: () => new TappedTransport(network),
    track<T extends RoomClient>(client: T): T {
      open.push(client);
      return client;
    },
    host(options: Partial<CreateHostOptions> = {}) {
      return this.track(createHost({ name: "Olga", transport: this.transport(), store, seats: memorySeats(), pace: { action: () => 5, response: 20 }, ...options }));
    },
    async join(code: string, name: string, options: Partial<JoinOptions> & { seats?: SeatStore; store?: GameStore } = {}) {
      const client = this.track(joinRoom({ code, name, transport: this.transport(), seats: memorySeats(), store, ...options }));
      await until(() => client.status === "online" || client.status === "closed", `${name} joins`);
      return client;
    },
    close() {
      for (const client of open) if (client.status !== "closed") client.leave();
    },
  };
}

export async function expectOk(result: Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string }): Promise<void> {
  const settled = await result;
  if (!settled.ok) throw new Error(`Refused: ${settled.error}`);
}

/** Claims, picks a deck named after the player, and gets ready. */
export async function sitDown(client: RoomClient, seat: Seat, name: string): Promise<void> {
  await expectOk(client.claimSeat(seat));
  await expectOk(client.setDeck(deck(name)));
  await expectOk(client.setReady(true));
}
