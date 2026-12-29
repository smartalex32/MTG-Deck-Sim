// Everything a player can do at the table: interface state, and intents that turn clicks into actions.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ManaKind } from "../../cards/types.ts";
import { attackTargets, cannotAttack, cannotBlock, defendingSeats } from "../../game/combat.ts";
import { additionalCost, kicker, type Effect } from "../../game/effects.ts";
import { FREE_CAST_HINT, suggestedOutcome } from "../../game/engine.ts";
import { castableFaces, castCost, commanderFree, costText, manaChoices, manaSources, payment } from "../../game/mana.ts";
import { BARGAIN, sacrificeable } from "../../game/choices.ts";
import { defOf, faceOf, landRules, permitFor, publicName } from "../../game/table.ts";
import { faceInfo, isLandFace, isType } from "../../game/text.ts";
import type { Action, AttackTarget, CardId, GameView, Seat, TargetRef } from "../../game/types.ts";
import type { HostOps, RoomClient, RoomSnapshot } from "../../net/index.ts";
import { Mana, toast, type MenuAnchor, type MenuEntry } from "../../ui/index.tsx";
import { isMyTurn, decisions, naturalFocus, readyAttackers, targetKey } from "./model.ts";
import { abilityTargets, castTargets, type TargetPlan } from "./targeting.ts";

export interface Targeting {
  readonly title: string;
  readonly source: CardId | null;
  readonly plan: TargetPlan;
  readonly picked: readonly TargetRef[];
  /** Label when going on without a target; null = a target is required. */
  readonly skip: string | null;
  readonly verb: string;
  finish(targets: TargetRef[]): void;
}

export type DialogState =
  | { readonly kind: "card"; readonly id: CardId }
  | { readonly kind: "zone"; readonly seat: Seat; readonly zone: "graveyard" | "exile" | "hand" }
  | { readonly kind: "player"; readonly seat: Seat }
  | { readonly kind: "face"; readonly card: CardId; readonly faces: readonly number[]; pick(face: number): void }
  | { readonly kind: "number"; readonly title: string; readonly note?: string; readonly min: number; readonly max: number; readonly start: number; label(n: number): string; run(n: number): void }
  | { readonly kind: "text"; readonly title: string; readonly value: string; readonly placeholder: string; readonly label: string; run(text: string): void }
  | { readonly kind: "pick"; readonly title: string; readonly cards: readonly CardId[]; readonly count: number; /** Fewest to choose, when it need not be `count`. */ readonly min?: number; readonly label: string; readonly skip?: { label: string; run(): void }; run(cards: CardId[]): void }
  | { readonly kind: "confirm"; readonly title: string; readonly body: string; readonly label: string; /** Nothing is lost by it, so no warning colour. */ readonly safe?: boolean; /** Something to do first; the question stays open. */ readonly alt?: { label: string; run(): void }; run(): void }
  | { readonly kind: "tokens" | "shortcuts" | "table" };

export type SearchHint = Extract<Effect, { kind: "search" }>;

export interface Ui {
  /** Opponent the player chose to watch. Null = follow the game. */
  readonly pinned: Seat | null;
  readonly overview: boolean;
  readonly log: boolean;
  /** Shows what to do now and why, until it is switched off. */
  readonly hint: boolean;
  readonly selected: ReadonlySet<CardId>;
  /** Hand card that the main button will play. */
  readonly armed: CardId | null;
  readonly targeting: Targeting | null;
  readonly attacks: ReadonlyMap<CardId, AttackTarget>;
  readonly aim: AttackTarget | null;
  readonly blocks: ReadonlyMap<CardId, CardId>;
  readonly blocker: CardId | null;
  /** Decisions this player answered with no. */
  readonly settled: ReadonlySet<string>;
  /** What the library is being searched for, when a card's text said so. */
  readonly search: SearchHint | null;
  readonly dialog: DialogState | null;
  readonly menu: { readonly anchor: MenuAnchor; readonly items: readonly MenuEntry[] } | null;
}
export const MANA_NAMES: Record<ManaKind, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colorless" };
const NOTHING: ReadonlySet<CardId> = new Set();
const NO_ATTACKS: Ui["attacks"] = new Map();
const NO_BLOCKS: Ui["blocks"] = new Map();
const START: Ui = {
  pinned: null, overview: false, log: false, hint: false, selected: NOTHING, armed: null, targeting: null, attacks: NO_ATTACKS, aim: null, blocks: NO_BLOCKS, blocker: null, settled: new Set(), search: null, dialog: null, menu: null,
};

export type CombatRole = "attack" | "block" | null;
export type TableApi = ReturnType<typeof useTable>;
const TableContext = createContext<TableApi | null>(null);
export const TableProvider = TableContext.Provider;
export const useTableApi = () => useContext(TableContext)!;

/** What this seat is asked to do in combat right now. */
function combatRole(view: GameView, me: Seat | null): CombatRole {
  if (me === null || view.status !== "playing" || view.phase !== "combat" || view.stack.length > 0) return null;
  if (isMyTurn(view, me)) {
    // A teammate may still join in after the first attack, until someone blocks.
    const late = view.combatStep !== null && view.players[me].team !== null && !Object.values(view.cards).some((card) => card.blocking || (card.attacking && card.controller === me));
    return view.combatStep === "attackers" || late ? "attack" : null;
  }
  return view.combatStep === "blockers" && defendingSeats(view).includes(me) && !view.blocksDone.includes(me) ? "block" : null;
}

export function useTable(room: RoomClient, snapshot: RoomSnapshot, view: GameView) {
  const [ui, setUi] = useState(START);
  const set = useCallback((patch: Partial<Ui>) => setUi((now) => ({ ...now, ...patch })), []);
  const me = snapshot.seat !== null && !view.players[snapshot.seat].eliminated ? snapshot.seat : null;
  const home = snapshot.seat ?? 0;
  const role = combatRole(view, me);
  const lastFocus = useRef<Seat | null>(null);
  const focus = ui.pinned !== null && ui.pinned !== home ? ui.pinned : naturalFocus(view, home, lastFocus.current);
  lastFocus.current = focus;

  const latest = useRef({ view, me, ui, focus, role });
  latest.current = { view, me, ui, focus, role };

  // Plans belong to one combat step.
  useEffect(() => { setUi((now) => ({ ...now, attacks: NO_ATTACKS, blocks: NO_BLOCKS, blocker: null, aim: null, selected: NOTHING })); }, [view.turn, view.phase, view.combatStep]);
  // Whoever acts next becomes interesting again.
  useEffect(() => { set({ pinned: null }); }, [view.active, set]);
  useEffect(() => {
    setUi((now) => {
      const selected = [...now.selected].filter((id) => view.cards[id]?.zone === "battlefield");
      const held = now.armed ? view.cards[now.armed] : undefined;
      const armed = held && (["hand", "command"].includes(held.zone) || (me !== null && permitFor(view, me, held))) ? held.id : null;
      const open = me === null || !now.settled.size ? [] : decisions(view, me).filter(({ key }) => now.settled.has(key)).map(({ key }) => key);
      return selected.length === now.selected.size && armed === now.armed && open.length === now.settled.size ? now : { ...now, selected: new Set(selected), armed, settled: new Set(open) };
    });
  }, [view, me]);

  const intents = useMemo(() => {
    const act = async (action: Action, retry?: () => void): Promise<boolean> => {
      const result = await room.act(action);
      if (result.ok) return true;
      const free = result.error.includes(FREE_CAST_HINT) && (action.type === "cast" || action.type === "activate");
      const text = free ? result.error.replace(FREE_CAST_HINT, "").replace(/[. ]+$/, "") : result.error;
      toast(text, free ? { action: { label: action.type === "cast" ? "Cast anyway" : "Use anyway", run: retry ?? (() => void act({ ...action, free: true })) } } : { tone: "bad" });
      return false;
    };
    /** Out of the game, with nothing left to click: the result shows at once when this decides it. */
    const giveUp = async () => {
      const seat = latest.current.me;
      if (!(await act({ type: "concede" }))) return;
      const outcome = room.view && suggestedOutcome(room.view);
      void act(outcome && room.view!.organizer === seat ? { type: "declareOutcome", kind: outcome.kind, seats: outcome.seats } : { type: "removeMyCards" });
    };
    const target = (targeting: Omit<Targeting, "picked">) => {
      set({ targeting: { ...targeting, picked: [] }, armed: null, selected: NOTHING });
      const { view: now, focus: watched, ui: { overview } } = latest.current;
      const { fits } = targeting.plan;
      const near = (seat: Seat) => fits({ kind: "seat", seat }) || now.players[seat].battlefield.some((id) => fits({ kind: "card", id }));
      // Nothing to choose in sight: turn to the first board that has something.
      if (!overview && !near(watched) && !near(home) && !now.stack.some((item) => fits({ kind: "stack", id: item.id }))) {
        const seat = now.players.find((player) => near(player.seat))?.seat;
        if (seat !== undefined) set({ pinned: seat });
        else if (!targeting.plan.graveyard) set({ targeting: { ...targeting, picked: [], title: `${targeting.title}. Nothing in play fits` } });
      }
      if (!targeting.plan.graveyard) return;
      const cards = now.players.flatMap((player) => player.graveyard).filter((id) => targeting.plan.fits({ kind: "card", id }));
      if (cards.length) set({ dialog: { kind: "pick", title: targeting.title, cards, count: 1, label: targeting.verb, run: (ids) => { set({ targeting: null }); targeting.finish(ids.map((id) => ({ kind: "card", id }))); } } });
    };

    const play = (id: CardId, options: { face?: number; x?: number; free?: boolean; kicked?: boolean; faceDown?: boolean; /** null = without it */ bargain?: CardId | null; paymentCard?: CardId; payLife?: boolean } = {}): void => {
      const { view: now, me: seat } = latest.current;
      const card = now.cards[id];
      const def = card && defOf(now, card);
      if (!def || seat === null) return;
      const gift = permitFor(now, seat, card)?.free === true;
      set({ armed: null, dialog: null });
      if (options.faceDown) return void act({ type: "cast", card: id, faceDown: true, free: options.free });
      const lands = def.faces.flatMap((face, i) => (isLandFace(face) ? [i] : []));
      const faces = [...lands, ...castableFaces(now, card)];
      if (options.face === undefined && faces.length > 1) return set({ dialog: { kind: "face", card: id, faces, pick: (face) => play(id, { ...options, face }) } });
      const face = options.face ?? faces[0];
      if (face === undefined) return void toast("This card can't be cast. Drag it to the board to put it there", { tone: "bad" });
      if (lands.includes(face)) {
        const run = () => void act({ type: "playLand", card: id, face });
        return now.players[seat].landsPlayed >= landRules(now, seat).drops && !options.free ? void toast("You already played a land this turn", { action: { label: "Play anyway", run } }) : run();
      }
      const { name } = def.faces[face];
      if (options.free === undefined && commanderFree(now, card, face)) {
        return set({ dialog: { kind: "confirm", safe: true, title: `Cast ${name} without paying mana?`, body: "You control a commander.", label: "Cast for free", run: () => play(id, { ...options, face, free: true }), alt: { label: "Pay mana", run: () => play(id, { ...options, face, free: false }) } } });
      }
      const canPay = (x: number) => { const cost = castCost(now, card, face, x); return cost !== null && payment(now.players[seat], cost, manaSources(now, seat)) !== null; };
      if (/\{X\}/.test(costText(now, card, face) ?? "") && options.x === undefined && !gift) {
        let max = 0;
        while (max < 99 && canPay(max + 1)) max++;
        return set({ dialog: { kind: "number", title: `Choose X for ${name}`, note: `You can pay for X up to ${max}`, min: 0, max: 99, start: max, label: (x) => `Cast with X = ${x}`, run: (x) => play(id, { ...options, face, x }) } });
      }
      if (!options.free && now.rules.autoSteps && !canPay(options.x ?? 0)) {
        return void toast(`Not enough mana for ${name}`, { action: { label: "Cast anyway", run: () => play(id, { ...options, face, free: true }) } });
      }
      const extra = now.rules.autoSteps && additionalCost(def.faces[face]);
      if (extra && extra.life === "x" && options.x === undefined) {
        const most = Math.max(0, now.players[seat].life);
        return set({ dialog: { kind: "number", title: `Choose X for ${name}`, note: "You pay that much life", min: 0, max: most, start: Math.min(3, most), label: (x) => `Cast with X = ${x}`, run: (x) => play(id, { ...options, face, x }) } });
      }
      if (extra && (extra.sacrifice || extra.discard) && !options.paymentCard && !options.payLife) {
        const cards = extra.sacrifice ? sacrificeable(now, seat, extra.sacrifice) : [];
        if (extra.discard) cards.push(...now.players[seat].hand.filter((other) => other !== id));
        const pay = () => play(id, { ...options, face, payLife: true });
        const skip = extra.alternative && now.players[seat].life >= extra.alternative ? { label: `Pay ${extra.alternative} life`, run: pay } : undefined;
        const title = extra.sacrifice ? `Sacrifice ${extra.sacrifice}${extra.discard ? " or discard a card" : ""}` : "Discard a card";
        if (!cards.length) {
          if (!skip) return void toast(`You need to ${title.toLowerCase()} for ${name}`, { tone: "bad" });
          return set({ dialog: { kind: "confirm", title: skip.label, body: name, label: "Pay and cast", run: pay } });
        }
        return set({ dialog: { kind: "pick", title, cards, count: 1, label: "Choose", skip, run: ([paymentCard]) => play(id, { ...options, face, paymentCard }) } });
      }
      const kick = kicker(def.faces[face]);
      if (kick && options.kicked === undefined && !options.free && now.rules.autoSteps) {
        const total = castCost(now, card, face, options.x, true);
        if (total && payment(now.players[seat], total, manaSources(now, seat))) {
          return set({ dialog: { kind: "confirm", safe: true, title: `Kick ${name}?`, body: def.faces[face].oracleText, label: `Pay ${kick.cost} extra`, run: () => play(id, { ...options, face, kicked: true }), alt: { label: "Cast without kicker", run: () => { set({ dialog: null }); play(id, { ...options, face, kicked: false }); } } } });
        }
      }
      const spare = options.bargain === undefined && faceInfo(def.faces[face], def).lines.some((line) => /^bargain\b/.test(line)) ? sacrificeable(now, seat, BARGAIN) : [];
      if (spare.length) {
        return set({ dialog: { kind: "pick", title: `Sacrifice something to bargain ${name}?`, cards: spare, count: 1, label: "Sacrifice and cast", skip: { label: "Cast without", run: () => play(id, { ...options, face, bargain: null }) }, run: ([bargain]) => play(id, { ...options, face, bargain }) } });
      }
      const send = (targets: TargetRef[]) => void act({ type: "cast", card: id, face, targets, x: options.x, free: options.free, paymentCard: options.paymentCard, payLife: options.payLife, ...(options.kicked && { kicked: true }), ...(options.bargain && { bargain: options.bargain }) });
      const plan = castTargets(now, seat, def, face, options.kicked, options.x);
      if (plan) target({ title: `Choose a target for ${name}`, source: id, plan, skip: "Cast without target", verb: "Cast", finish: send });
      else send([]);
    };

    const activate = (id: CardId, text: string, options: { x?: number; free?: boolean } = {}): void => {
      const { view: now, me: seat } = latest.current;
      const card = now.cards[id];
      if (!card || seat === null) return;
      set({ dialog: null });
      const cost = text.split(":")[0];
      if (/\{X\}|^\[?[−-]X/.test(cost) && options.x === undefined) {
        return set({ dialog: { kind: "number", title: "Choose X", min: 0, max: 99, start: 1, label: (x) => `Use with X = ${x}`, run: (x) => activate(id, text, { ...options, x }) } });
      }
      const send = (targets: TargetRef[]) => void act({ type: "activate", card: id, text, targets, x: options.x, free: options.free });
      const plan = abilityTargets(now, seat, text, defOf(now, card));
      if (plan) target({ title: `Choose a target for ${publicName(now, card)}`, source: id, plan, skip: "Use without target", verb: "Use", finish: send });
      else send([]);
    };

    /** Opens after the press is over: the browser closes any menu that shows up while the pointer is still going up. */
    const openMenu = (rect: DOMRect, items: readonly MenuEntry[]) => void setTimeout(() => set({ menu: { anchor: { x: rect.left, y: rect.bottom, rect }, items } }));

    const tapForMana = (id: CardId, rect: DOMRect) => {
      const { view: now } = latest.current;
      const kinds = manaChoices(now, now.cards[id]);
      if (kinds.length === 1) return void act({ type: "tapForMana", card: id, color: kinds[0] });
      openMenu(rect, kinds.map((color) => ({ icon: createElement(Mana, { cost: `{${color}}`, className: "lg" }), label: MANA_NAMES[color], onSelect: () => void act({ type: "tapForMana", card: id, color }) })));
    };

    const pickTarget = (ref: TargetRef) => {
      const { targeting } = latest.current.ui;
      if (!targeting) return;
      const key = targetKey(ref);
      const picked = targeting.picked.some((other) => targetKey(other) === key) ? targeting.picked.filter((other) => targetKey(other) !== key) : [...targeting.picked, ref];
      if (picked.length >= targeting.plan.max) {
        set({ targeting: null });
        targeting.finish([...picked]);
      } else set({ targeting: { ...targeting, picked } });
    };

    /** The defender new attackers are sent at. */
    const aimNow = (): AttackTarget | null => {
      const { view: now, me: seat, ui: state, focus: watched } = latest.current;
      if (seat === null) return null;
      const options = attackTargets(now, seat);
      const wanted = state.aim && targetKey(state.aim);
      return options.find((option) => targetKey(option) === wanted) ?? options.find((option) => option.kind === "seat" && option.seat === watched) ?? options[0] ?? null;
    };
    const attackWith = (ids: readonly CardId[], aim = aimNow()) => {
      const { view: now, ui: state } = latest.current;
      if (!aim) return;
      const attacks = new Map(state.attacks);
      for (const id of ids) {
        const problem = cannotAttack(now, now.cards[id]);
        if (problem) toast(problem, { tone: "bad" });
        else if (ids.length === 1 && attacks.has(id) && targetKey(attacks.get(id)!) === targetKey(aim)) attacks.delete(id);
        else attacks.set(id, aim);
      }
      set({ attacks, aim, selected: NOTHING });
    };
    const attackAll = () => {
      const { view: now, me: seat, ui: state } = latest.current;
      if (seat === null) return;
      const ready = readyAttackers(now, seat);
      const aim = aimNow();
      if (ready.every((id) => state.attacks.has(id))) set({ attacks: aim && ready.some((id) => targetKey(state.attacks.get(id)!) !== targetKey(aim)) ? new Map(ready.map((id) => [id, aim])) : NO_ATTACKS });
      else if (ready.length === 1) attackWith(state.attacks.has(ready[0]) ? [] : ready);
      else attackWith(ready.filter((id) => !state.attacks.has(id)));
    };
    const block = (blocker: CardId, attacker: CardId) => {
      const { view: now, ui: state } = latest.current;
      const problem = cannotBlock(now, now.cards[blocker], now.cards[attacker]);
      if (problem) return void toast(problem, { tone: "bad" });
      set({ blocks: new Map(state.blocks).set(blocker, attacker), blocker: null });
    };
    const chooseBlocker = (id: CardId) => {
      const { view: now, ui: state } = latest.current;
      if (state.blocks.has(id)) {
        const blocks = new Map(state.blocks);
        blocks.delete(id);
        return set({ blocks, blocker: null });
      }
      if (state.blocker === id) return set({ blocker: null });
      const attackers = attackersOn(now, latest.current.me!);
      const open = attackers.filter((attacker) => cannotBlock(now, now.cards[id], now.cards[attacker]) === null);
      if (open.length === 0) return void toast(cannotBlock(now, now.cards[id], now.cards[attackers[0]]) ?? "Nothing to block", { tone: "bad" });
      if (open.length === 1) return block(id, open[0]);
      set({ blocker: id });
    };

    const toggleSelected = (ids: readonly CardId[]) => {
      const selected = new Set(latest.current.ui.selected);
      const all = ids.every((id) => selected.has(id));
      for (const id of ids) if (all) selected.delete(id); else selected.add(id);
      set({ selected, armed: null });
    };
    const inspect = (id: CardId) => set({ dialog: { kind: "card", id }, menu: null });
    const cancel = (): boolean => {
      const { ui: state } = latest.current;
      if (state.targeting) set({ targeting: null });
      else if (state.blocker) set({ blocker: null });
      else if (state.armed) set({ armed: null });
      else if (state.selected.size) set({ selected: NOTHING });
      else if (state.attacks.size) set({ attacks: NO_ATTACKS });
      else if (state.blocks.size) set({ blocks: NO_BLOCKS });
      else if (state.overview) set({ overview: false });
      else if (state.log) set({ log: false });
      else return false;
      return true;
    };
    const undo = async () => { const result = await room.undo(); if (!result.ok) toast(result.error, { tone: "bad" }); };
    return { act, giveUp, target, play, activate, openMenu, tapForMana, pickTarget, attackWith, attackAll, aimNow, block, chooseBlocker, toggleSelected, inspect, cancel, undo };
  }, [room, set, home]);

  const host: HostOps | undefined = room.host;
  return { room, snapshot, view, me, home, focus, role, ui, set, host, latest, ...intents };
}

/** Attackers this seat or its team may block. */
export function attackersOn(view: GameView, seat: Seat): CardId[] {
  const team = view.players[seat].team;
  return Object.values(view.cards).filter((card) => {
    if (!card.attacking) return false;
    const defender = card.attacking.kind === "seat" ? card.attacking.seat : view.cards[card.attacking.id]?.controller;
    return defender === seat || (team !== null && defender !== undefined && view.players[defender].team === team);
  }).map((card) => card.id);
}

/** Printed abilities a player can use from here, without the plain mana ones. */
export function abilitiesOf(view: GameView, id: CardId): string[] {
  const card = view.cards[id];
  const def = card && defOf(view, card);
  if (!def || card.faceDown) return [];
  const hand = card.zone === "hand";
  const later = /^(?:[a-z]+ )?[a-z]*cycling\b|^(?:transmute|ninjutsu)\b|discard this card/i;
  const graveyard = /^(?:unearth|embalm|eternalize|scavenge|encore)\b|from your graveyard/i;
  return faceInfo(faceOf(view, card), def).printed.filter((line) => {
    if (card.zone === "graveyard") return graveyard.test(line) && /:|\{/.test(line);
    if (hand) return later.test(line);
    if (card.zone !== "battlefield") return false;
    if (/^(?:equip|fortify|reconfigure|level up)\b/i.test(line)) return true;
    return /^[^"“]+:/.test(line) && !later.test(line) && !(/^[^:]*:\s*Add /.test(line) && !/^[^:]*sacrifice an? /i.test(line) && manaChoices(view, card).length > 0) && !/^(?:When|Whenever|At)\b/.test(line) && (isType(view, card, "planeswalker") || !/^\[?[+−-]?\d/.test(line));
  });
}
