// Actions arrive from the network. Each one is rebuilt field by field, so nothing
// unexpected (extra keys, NaN, huge numbers, prototype keys) reaches the engine.
import { COLORS } from "../cards/types.ts";
import type { CardFace, Color, RelatedToken } from "../cards/types.ts";
import { counterName } from "./counter-names.ts";
import { MANA_KINDS } from "./mana.ts";
import { safeImage } from "./state.ts";
import { PHASES } from "./types.ts";
import type { Action, AttackTarget, CardDef, GameState, TableRules, TargetRef } from "./types.ts";

const BAD = Symbol("bad");
type Check<T> = (value: unknown, state: GameState) => T | typeof BAD;
type Fields = Record<string, Check<unknown> | { readonly optional: Check<unknown> }>;

const optional = (check: Check<unknown>) => ({ optional: check });
const int = (low: number, high: number): Check<number> => (v) => (typeof v === "number" && Number.isInteger(v) && v >= low && v <= high ? v : BAD);
const flag: Check<boolean> = (v) => (typeof v === "boolean" ? v : BAD);
const oneOf = <T extends string>(values: readonly T[]): Check<T> => (v) => (values.includes(v as T) ? (v as T) : BAD);
const text = (limit: number): Check<string> => (v) => (typeof v === "string" && v.length <= limit ? clean(v) : BAD);
const id: Check<string> = (v) => (typeof v === "string" && /^[a-z0-9]{1,40}$/.test(v) ? v : BAD);
const seat: Check<number> = (v, state) => int(0, state.players.length - 1)(v, state);
const orNull = <T>(check: Check<T>): Check<T | null> => (v, state) => (v === null ? null : check(v, state));
const either = <A, B>(a: Check<A>, b: Check<B>): Check<A | B> => (v, state) => { const first = a(v, state); return first === BAD ? b(v, state) : first; };
const list = <T>(check: Check<T>, limit: number, unique = false): Check<T[]> => (v, state) => {
  if (!Array.isArray(v) || v.length > limit) return BAD;
  const out: T[] = [];
  for (const entry of v) {
    const item = check(entry, state);
    if (item === BAD) return BAD;
    out.push(item);
  }
  return unique && new Set(out).size !== out.length ? BAD : out;
};
const record = <T>(fields: Fields): Check<T> => (v, state) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return BAD;
  const out: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(fields)) {
    const given = Object.hasOwn(v, name) ? (v as Record<string, unknown>)[name] : undefined;
    if (typeof field !== "function" && given === undefined) continue;
    const item = (typeof field === "function" ? field : field.optional)(given, state);
    if (item === BAD) return BAD;
    out[name] = item;
  }
  return out as T;
};

/** Drops control and direction characters that could garble the log. */
export const clean = (value: string): string => value.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();

const label: Check<string> = (v) => {
  if (typeof v !== "string") return BAD;
  const name = counterName(v);
  return /^[\p{L}\d+\-/ '’]{1,40}$/u.test(name) && !(name in Object.prototype) ? name : BAD;
};

const kinded = <T extends { kind: string }>(kinds: Record<T["kind"], Fields>): Check<T> => (v, state) => {
  const kind = typeof v === "object" && v !== null ? (v as { kind?: unknown }).kind : undefined;
  if (typeof kind !== "string" || !Object.hasOwn(kinds, kind)) return BAD;
  return record<T>({ kind: oneOf([kind]), ...kinds[kind as T["kind"]] })(v, state);
};
const target = kinded<TargetRef>({ card: { id }, seat: { seat }, stack: { id } });
const attackTarget = kinded<AttackTarget>({ card: { id }, seat: { seat } });

const colors = list(oneOf<Color>(COLORS), 5, true);
const image: Check<string> = (v) => safeImage(v);
const size = optional(text(10));
const face = record<CardFace>({
  name: text(200), manaCost: text(100), typeLine: text(200), oracleText: text(3000), power: size, toughness: size, loyalty: size, defense: size,
  colors: optional(colors), image, imageSmall: image, art: image,
});
const related = record<RelatedToken>({ id: text(80), name: text(200), typeLine: text(200) });
const cardDef: Check<CardDef> = (v, state) => {
  const def = record<CardDef>({
    id: text(120), oracleId: text(120), name: text(200), layout: text(40), faces: list(face, 4), cmc: (n) => (typeof n === "number" && n >= 0 && n <= 1e6 ? n : BAD),
    colors, colorIdentity: colors, producedMana: list(oneOf(MANA_KINDS), 6), keywords: list(text(60), 60), tokens: list(related, 60),
  })(v, state);
  return def !== BAD && def.faces.length > 0 && def.id ? def : BAD;
};

const card = id;
const cards = list(id, 500, true);
const targets = optional(list(target, 30));
const manyTargets = list(target, 500);
const delta = int(-1_000_000, 1_000_000);
const faceIndex = optional(int(0, 3));
const rules = record<Partial<TableRules>>({
  life: optional(int(1, 9999)), poison: optional(int(0, 999)), commanderDamage: optional(int(0, 999)), startingHand: optional(int(0, 20)),
  freeMulligan: optional(flag), autoSteps: optional(flag), consent: optional(oneOf(["ask", "trust"])),
});

const ACTIONS: Record<Action["type"], Fields> = {
  mulligan: {}, keep: { bottom: cards },
  setPhase: { phase: oneOf(PHASES) }, nextPhase: {}, endTurn: {},
  playLand: { card, face: faceIndex },
  cast: { card, face: faceIndex, targets, x: optional(int(0, 100_000)), free: optional(flag), kicked: optional(flag), faceDown: optional(flag), bargain: optional(id), paymentCard: optional(id), payLife: optional(flag) },
  activate: { card, text: text(1500), targets, x: optional(int(0, 100_000)), free: optional(flag) },
  resolve: { item: id }, counterItem: { item: id, tax: optional(int(0, 100_000)), nextMainMana: optional(flag) }, respond: { item: id, response: oneOf(["ok", "hold", "release"]) }, setTargets: { item: id, targets: list(target, 30) },
  tap: { cards, tapped: flag }, tapForMana: { card, color: oneOf(MANA_KINDS) }, untapAll: {},
  move: {
    cards, to: oneOf(["library", "hand", "battlefield", "graveyard", "exile", "command"]), position: optional(either(oneOf(["top", "bottom"]), int(0, 10_000))),
    faceDown: optional(flag), tapped: optional(flag), controller: optional(seat), face: faceIndex, sacrifice: optional(flag), basicSearch: optional(oneOf(["tapped", "battlefield"])), until: optional(id),
  },
  reorder: { card, index: int(0, 10_000) }, counters: { card, name: label, delta }, damageCard: { card, amount: delta }, pump: { card, power: delta, toughness: delta },
  blank: { seat, power: int(0, 99), toughness: int(0, 99) }, grant: { cards, keywords: list(text(40), 10) },
  attach: { card, to: orNull(id) }, flip: { card, face: faceIndex, faceDown: optional(flag) }, phase: { card, out: flag }, note: { card, text: text(120) },
  giveControl: { card, to: seat, aura: optional(card) }, reveal: { cards, to: either(oneOf(["all"]), list(seat, 6, true)) },
  createToken: { seat: optional(seat), def: cardDef, count: int(1, 100), tapped: optional(flag) }, copyCard: { card, count: int(1, 100) },
  redraw: { seat, how: oneOf(["discard", "bottom"]), less: int(0, 1000) }, exileGraveyard: { seat },
  setAside: { seat, from: oneOf(["top", "hand"]), count: int(1, 1000), until: oneOf(["own", "next"]), discard: optional(flag) },
  demand: { seat, kind: oneOf(["discard", "sacrifice", "punish"]), count: int(1, 1_000_000), what: optional(text(100)), times: optional(int(1, 1000)) },
  answerTrigger: { id, creatureType: optional(text(40)), targets: optional(manyTargets), modes: optional(list(int(0, 9), 10, true)), skip: optional(flag) },
  draw: { count: int(1, 1000), seat: optional(seat) }, mill: { count: int(1, 1000), seat: optional(seat) }, shuffle: {}, search: { open: flag, of: optional(seat) }, lookTop: { count: int(1, 1000) },
  exileTop: { count: int(1, 100), untilNextTurn: flag }, extraLand: {},
  arrange: { top: cards, bottom: cards, graveyard: cards, hand: cards },
  life: { seat, delta, times: optional(int(1, 1000)) }, poison: { seat, delta }, playerCounter: { seat, name: label, delta }, commanderDamage: { seat, key: text(250), delta },
  mana: { color: oneOf(MANA_KINDS), delta: int(-1000, 1000) }, emptyMana: {},
  declareAttackers: { attacks: list(record({ card, target: attackTarget }), 500) }, declareBlockers: { blocks: list(record({ blocker: id, attacker: id }), 500) },
  combatDamage: {}, endCombat: {},
  random: { kind: oneOf(["d6", "d20", "coin", "opponent"]) }, chat: { text: text(500) }, answer: { request: id, accept: flag }, delegate: { to: orNull(seat) },
  concede: {}, eliminate: { seat, reason: text(120) }, removeMyCards: { seat: optional(seat) },
  declareOutcome: { kind: oneOf(["win", "draw"]), seats: list(seat, 6, true) }, reopen: {}, setRules: { rules }, passOrganizer: { to: seat },
};

/** A clean copy of the action, or null when anything about it is wrong. */
export function parseAction(raw: unknown, state: GameState): Action | null {
  const type = typeof raw === "object" && raw !== null && Object.hasOwn(raw, "type") ? (raw as { type: unknown }).type : undefined;
  if (typeof type !== "string" || !Object.hasOwn(ACTIONS, type)) return null;
  const action = record<Action>({ type: oneOf([type]), ...ACTIONS[type as Action["type"]] })(raw, state);
  return action === BAD ? null : action;
}
