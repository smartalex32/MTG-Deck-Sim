// What travels between a player's browser and the host. The host treats everything it
// receives as hostile: unknown shapes, oversized values and unexpected fields are refused.
import type { GameDeckCopy } from "../deck/types.ts";
import type { Action, CardDef, GameView, Seat } from "../game/types.ts";
import type { Patch } from "./patch.ts";
import type { LobbyState } from "./room.ts";
import { MAX_FROM_GUEST, sizeOf } from "./transport.ts";

export const PROTOCOL = 2;

export type Result = { readonly ok: true } | { readonly ok: false; readonly error: string };
export const OK: Result = { ok: true };
export const fail = (error: string): Result => ({ ok: false, error });

export type PingTarget = { readonly kind: "card" | "seat"; readonly id: string };
export interface PingEvent {
  readonly from: Seat | null;
  readonly name: string;
  readonly target: PingTarget;
}
export interface EmoteEvent {
  readonly from: Seat | null;
  readonly name: string;
  readonly emote: string;
}

export type Request =
  /** soft: only take the seat back if nobody is using it right now. */
  | { t: "hello"; v: number; name: string; secret?: string; soft?: boolean }
  | { t: "rename"; name: string }
  | { t: "claim"; seat: Seat }
  | { t: "leaveSeat" }
  | { t: "deck"; deck: GameDeckCopy | null }
  | { t: "ready"; ready: boolean }
  | { t: "act"; action: Action; as?: Seat }
  | { t: "undo" }
  | { t: "chat"; text: string }
  | { t: "ping"; target: PingTarget }
  | { t: "emote"; emote: string }
  /** Whether this player wants to take over as organizer. */
  | { t: "answerOffer"; accept: boolean }
  | { t: "tookOver"; code: string };

/** Every request is answered by a reply with the same id. Ids only go up, so repeats are ignored. */
export type ClientMessage = Request & { readonly id: number };

export type HostMessage =
  | { t: "reply"; id: number; error?: string }
  /** seat and secret are the receiver's own. */
  | { t: "lobby"; lobby: LobbyState; seat: Seat | null; secret: string | null }
  /** defs: card data this client has not been sent yet. patch applies to the previous view. */
  | { t: "view"; patch: Patch; defs: GameView["defs"] }
  | ({ t: "ping" } & PingEvent)
  | ({ t: "emote" } & EmoteEvent)
  /** The complete game, for the player who agreed to take over as organizer. */
  | { t: "handoff"; save: unknown }
  | { t: "moved"; code: string }
  /** Final: do not reconnect. forget: the seat is gone, so its secret is useless. */
  | { t: "bye"; reason: string; forget?: boolean };

/* ---------- codes, secrets, links ---------- */

// No I, L, O, 0 or 1.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

export function newCode(): string {
  let code = "";
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < ALPHABET.length * 8) code += ALPHABET[byte % ALPHABET.length];
  }
  return code;
}

export const newSecret = (): string =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, "-").replace(/\//g, "_").slice(0, 22);

export const isCode = (text: string): boolean => text.length === CODE_LENGTH && [...text].every((char) => ALPHABET.includes(char));
const SECRET = /^[\w-]{22}$/;

/** The id used at the connection broker. */
export const roomId = (code: string): string => `decklab-v${PROTOCOL}-${code.toLowerCase()}`;

/** Reads a typed code, or an invitation or recovery link, also from the middle of a message. */
export function parseInvite(text: string): { code: string; secret?: string } | null {
  const link = /#\/join\/([\w-]+)(?:\/([\w-]+))?/.exec(text);
  const code = (link ? link[1] : text).toUpperCase().replace(/[\s-]/g, "");
  if (!isCode(code)) return null;
  const secret = link?.[2];
  if (secret === undefined) return { code };
  return SECRET.test(secret) ? { code, secret } : null;
}

export const joinLink = (code: string, secret?: string): string => {
  const site = globalThis.location ? location.origin + location.pathname + location.search : "";
  return `${site}#/join/${code}${secret ? `/${secret}` : ""}`;
};

/* ---------- validation ---------- */

export type Check = (value: unknown) => boolean;
type Shape = Readonly<Record<string, Check>>;
/** One check per field, so a field added to a contract cannot be forgotten here. */
export type ShapeOf<T, Skip = never> = { readonly [K in Exclude<keyof T, Skip>]-?: Check };

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
export const str = (max: number): Check => (value) => typeof value === "string" && value.length <= max;
export const int = (min: number, max: number): Check => (value) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
export const bool: Check = (value) => typeof value === "boolean";
export const oneOf = (...options: readonly unknown[]): Check => (value) => options.includes(value);
export const list = (item: Check, max: number): Check => (value) => Array.isArray(value) && value.length <= max && value.every(item);
export const opt = (check: Check): Check => (value) => value === undefined || check(value);
export const has = (shape: Shape): Check => (value) => isRecord(value) && Object.entries(shape).every(([key, check]) => check(value[key]));
/** Like has, and nothing else may be present. */
const exact = (shape: Shape): Check => {
  const fields = has(shape);
  return (value) => fields(value) && Object.keys(value as object).every((key) => Object.hasOwn(shape, key));
};

const seat = int(0, 5);
const count = int(1, 1_000);
/** Becomes an object key, so it must not collide with built-in ones. */
const key: Check = (value) => str(120)(value) && (value as string).length > 0 && !((value as string) in {});

// The engine blanks pictures that do not come from Scryfall, so a deck cannot track the table.
const image = str(2_000);
const colors = list(oneOf("W", "U", "B", "R", "G", "C"), 6);
const cardFace = has({
  name: str(200),
  manaCost: str(100),
  typeLine: str(200),
  oracleText: str(5_000),
  power: opt(str(10)),
  toughness: opt(str(10)),
  loyalty: opt(str(10)),
  defense: opt(str(10)),
  colors: opt(colors),
  image,
  imageSmall: image,
  art: image,
});
export const cardDef: ShapeOf<CardDef> = {
  id: key,
  oracleId: str(80),
  name: str(300),
  layout: str(40),
  faces: (value) => list(cardFace, 10)(value) && (value as unknown[]).length > 0,
  cmc: (value) => typeof value === "number" && value >= 0 && value <= 1_000_000,
  colors,
  colorIdentity: colors,
  producedMana: colors,
  keywords: list(str(100), 60),
  tokens: list(has({ id: str(80), name: str(300), typeLine: str(200) }), 60),
};

const pile = (max: number): Check => {
  const cards = list(exact({ card: has(cardDef), qty: count }), max);
  return (value) => cards(value) && (value as { qty: number }[]).reduce((sum, { qty }) => sum + qty, 0) <= max;
};
const deckShape: ShapeOf<GameDeckCopy> = {
  deckId: str(80),
  name: str(200),
  format: str(40),
  capturedAt: str(40),
  commanders: pile(10),
  main: pile(500),
  side: pile(500),
  warnings: list(str(2_000), 1_000),
};
const deck = exact(deckShape);

/** Only the outline: the engine rebuilds every action field by field before applying it. */
const action = has({ type: str(40) });

export const MAX_CHAT = 500;
const secret: Check = (value) => typeof value === "string" && SECRET.test(value);

const REQUESTS: { readonly [T in Request["t"]]: ShapeOf<Extract<Request, { t: T }>, "t"> } = {
  hello: { v: int(0, 1_000), name: str(200), secret: opt(secret), soft: opt(bool) },
  rename: { name: str(200) },
  claim: { seat },
  leaveSeat: {},
  deck: { deck: (value) => value === null || deck(value) },
  ready: { ready: bool },
  act: { action, as: opt(seat) },
  undo: {},
  chat: { text: str(MAX_CHAT) },
  ping: { target: exact({ kind: oneOf("card", "seat"), id: str(80) }) },
  emote: { emote: str(24) },
  answerOffer: { accept: bool },
  tookOver: { code: (value) => typeof value === "string" && isCode(value) },
};

/** Only a deck may be larger than this. */
const MAX_SMALL = 64_000;

export function parseRequest(value: unknown, size: number): ClientMessage | null {
  if (!isRecord(value) || typeof value.t !== "string" || !Object.hasOwn(REQUESTS, value.t)) return null;
  if (size > MAX_SMALL && value.t !== "deck") return null;
  const shape = { t: oneOf(value.t), id: int(1, Number.MAX_SAFE_INTEGER), ...REQUESTS[value.t as Request["t"]] };
  return exact(shape)(value) ? (value as unknown as ClientMessage) : null;
}

/** Whether a table accepts this deck. Checked before sending, to give a clear answer. */
export function deckFits(deck: GameDeckCopy): boolean {
  const message = { t: "deck", id: 1, deck };
  const size = sizeOf(message);
  return size < MAX_FROM_GUEST - 1_000 && parseRequest(message, size) !== null;
}

const COST: Partial<Record<Request["t"], number>> = { chat: 5, ping: 5, emote: 5, claim: 3, rename: 5 };

/** Allows bursts, then about 20 ordinary messages a second. Large messages cost more. */
export class RateLimit {
  private tokens = 80;
  private at = Date.now();

  allow(type: Request["t"], size: number): boolean {
    const now = Date.now();
    this.tokens = Math.min(80, this.tokens + ((now - this.at) / 1_000) * 20);
    this.at = now;
    const cost = (COST[type] ?? 1) + size / 40_000;
    if (cost > this.tokens) return false;
    this.tokens -= cost;
    return true;
  }
}

/** Trims, removes control and direction characters, and limits length. */
export const cleanText = (text: string, max: number): string =>
  text.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, " ").trim().slice(0, max).replace(/[\ud800-\udbff]$/, ""); // Never half an emoji.
export const cleanName = (name: string): string => cleanText(name, 24) || "Player";
