// What the cards ask for: effects of what just resolved, and triggers worth remembering.
import { useEffect, useMemo, useRef, useState } from "react";
import { abilityEffect, ANY_CARD, ANY_SEAT, effectText, parseEffects, suggestedActions, WHOLE_HAND, type Suggestion } from "../../game/effects.ts";
import { defOf, faceOf, publicName } from "../../game/table.ts";
import { isType, readNumber, triggers, type Moment, type Reminder } from "../../game/text.ts";
import type { Action, CardDef, CardId, GameView, ResolvedItem, Seat, TargetRef } from "../../game/types.ts";
import { chipTargets } from "./targeting.ts";
import type { TableApi } from "./useTable.ts";

export interface Prompt {
  readonly key: string;
  readonly card: string;
  readonly text: string;
  readonly chips: readonly { readonly label: string; readonly run: () => void }[];
  readonly dismiss: () => void;
}

interface Found { readonly reminder: Reminder; readonly moment: Moment; /** Who "that player" is. */ readonly player?: Seat; readonly chapter?: boolean }
interface Pending extends Found { readonly key: string; readonly times: number; readonly turn: number }

function fill(action: Action, target: TargetRef): Action {
  if (target.kind === "seat") return "seat" in action && action.seat === ANY_SEAT ? { ...action, seat: target.seat } as Action : action;
  const { id } = target;
  const next = { ...action } as Record<string, unknown>;
  if (next.card === ANY_CARD) next.card = id;
  if (next.item === ANY_CARD) next.item = id;
  if (Array.isArray(next.cards)) next.cards = next.cards.map((card: CardId) => (card === ANY_CARD ? id : card));
  return next as Action;
}

async function inOrder(table: TableApi, actions: readonly Action[]) {
  for (const action of actions) if (!(await table.act(action))) return;
}

/** Carries out one suggestion, asking for a target or a card when it needs one. */
function perform(table: TableApi, suggestion: Suggestion, name: string, cardId: CardId | null, def: CardDef, face: number, moment: "resolve" | Moment, text?: string) {
  const { view, me, act, set } = table;
  if (suggestion.needs) {
    table.target({
      title: `${say(suggestion.label)}: choose for ${name}`, source: cardId !== null && view.cards[cardId]?.zone === "battlefield" ? cardId : null, plan: chipTargets(view, me!, suggestion.needs, def, face, moment, text), skip: null, verb: "Choose",
      finish: ([target]) => {
        // "Any target" suggests damage to a card; the same amount hits a player as life.
        const actions = suggestion.actions.filter((action) => suggestion.needs !== "target" || (target.kind === "seat") === (action.type === "life"));
        const [only] = suggestion.actions;
        if (!actions.length && target.kind === "seat" && only?.type === "damageCard") return void act({ type: "life", seat: target.seat, delta: -only.amount });
        if (!actions.length && target.kind === "card" && only?.type === "life") return void act({ type: "damageCard", card: target.id, amount: -only.delta });
        void inOrder(table, actions.map((action) => fill(action, target)));
      },
    });
    return;
  }
  if (suggestion.actions.length === 0) {
    const n = suggestion.label.match(/^Discard (?:(\d+)|hand)/);
    const { hand } = view.players[me!];
    if (!n || !hand.length) return;
    const count = Math.min(hand.length, n[1] ? Number(n[1]) : WHOLE_HAND);
    return set({ dialog: { kind: "pick", title: `Discard for ${name}`, cards: hand, count, label: `Discard ${count}`, run: (cards) => void act({ type: "move", cards, to: "graveyard" }) } });
  }
  if (suggestion.actions.some((action) => action.type === "search")) {
    const effects = parseEffects(text ? abilityEffect(text, def) : effectText(def, face, moment)).modes.flatMap((mode) => [...mode.effects, ...mode.conditional]);
    set({ search: effects.find((effect) => effect.kind === "search") ?? null });
  }
  void inOrder(table, suggestion.actions);
}

const sameItem = (a: ResolvedItem, b: ResolvedItem) => a.cardId === b.cardId && a.defId === b.defId && a.kind === b.kind && a.text === b.text && a.done <= b.done;

/** Life lost by "that player" in an effect like "~ deals 2 damage to that player". */
export function lossOf(effect: string): number {
  const [, damage, life] = effect.match(/deals (\w+) damage to that player|that player loses (\w+) life/i) ?? [];
  return readNumber(damage ?? life ?? "") || 0;
}

/** What a Saga does at this many lore counters, and whether that was its last chapter. */
export function chapterOf(text: string, lore: number): { text: string; last: boolean } {
  const chapters = text.split("\n").flatMap((line) => {
    const [, marks, effect] = line.match(/^([IVX]+(?:, [IVX]+)*) — (.+)$/) ?? [];
    return marks ? [{ numbers: marks.split(", ").map((mark) => ROMAN.indexOf(mark) + 1), effect }] : [];
  });
  const final = Math.max(0, ...chapters.flatMap((chapter) => chapter.numbers));
  return { text: chapters.find((chapter) => chapter.numbers.includes(lore))?.effect ?? "", last: final > 0 && lore >= final };
}
/** A trigger that ends in "choose one —", with the choices listed below it. */
export function withChoices(oracle: string, text: string): string {
  if (!text.endsWith("—")) return text;
  const lines = oracle.split("\n");
  const after = lines.slice(lines.indexOf(text) + 1);
  const end = after.findIndex((line) => !line.startsWith("•"));
  return [text, ...(end < 0 ? after : after.slice(0, end))].join("\n");
}
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function newReminders(before: GameView, now: GameView, me: number): Found[] {
  const found: Found[] = [];
  const add = (moment: Moment, subject?: CardId) => {
    const player = moment === "cast" ? now.stack.at(-1)!.controller : moment === "upkeep" || moment === "draw" || moment === "end" ? now.active : undefined;
    for (const reminder of triggers(now, moment, subject)) {
      const itself = reminder.cardId === subject && moment === "enters" && now.resolved?.cardId === subject;
      const elsewhere = moment === "cast" && /^[^,]* from a graveyard,/i.test(reminder.text) && before.cards[now.stack.at(-1)!.cardId!]?.zone !== "graveyard";
      if (reminder.controller === me && !itself && !elsewhere) found.push({ reminder: { ...reminder, text: withChoices(faceOf(now, now.cards[reminder.cardId]).oracleText, reminder.text) }, moment, player });
    }
  };
  if (now.phase !== before.phase || now.turn !== before.turn) {
    if (now.phase === "upkeep" || now.phase === "draw" || now.phase === "combat" || now.phase === "end") add(now.phase);
  }
  const attacking = (view: GameView) => Object.values(view.cards).some((card) => card.attacking);
  if (attacking(now) && !attacking(before)) add("attack");
  if (now.stack.length > before.stack.length && now.stack.at(-1)!.kind === "spell") add("cast");
  let entered = 0;
  for (const id in now.cards) {
    const card = now.cards[id];
    const was = before.cards[id]?.zone;
    if (card.zone === "battlefield" && was !== "battlefield" && entered++ < 8) {
      add("enters", id);
      if (isType(now, card, "land")) add("landfall", id);
    } else if (card.zone === "graveyard" && was === "battlefield") add("dies", id);
    const lore = card.zone === "battlefield" && card.controller === me && isType(now, card, "saga") ? card.counters.Lore ?? 0 : 0;
    if (lore > (was === "battlefield" ? before.cards[id].counters.Lore ?? 0 : 0)) {
      const { text, last } = chapterOf(faceOf(now, card).oracleText, lore);
      if (text || last) found.push({ reminder: { cardId: id, text: text || "Its last chapter is over.", controller: me, effect: "" }, moment: "draw", chapter: true });
    }
  }
  return found;
}

const say = (label: string) => label.replace(/^\d+ damage/, "Deal $&").replace(/^(Create|Add) 1 /, "$1 ");

export function usePrompts(table: TableApi) {
  const { view, me } = table;
  const [used, setUsed] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<readonly Pending[]>([]);
  const before = useRef(view);
  const item = useRef<{ value: ResolvedItem | null; n: number; turn: number }>({ value: null, n: 0, turn: 0 });

  const resolved = view.resolved && view.resolved.seat === me ? view.resolved : null;
  if (resolved !== item.current.value) {
    if (resolved && !(item.current.value && sameItem(item.current.value, resolved))) { item.current.n++; item.current.turn = view.turn; }
    item.current.value = resolved;
  }
  const batch = item.current.n;
  const recent = item.current.turn === view.turn;

  useEffect(() => {
    const last = before.current;
    before.current = view;
    if (me === null || last === view || last.status !== "playing" || view.revision < last.revision) return;
    const fresh = newReminders(last, view, me);
    setPending((now) => {
      const kept = now.filter((entry) => entry.turn === view.turn && view.cards[entry.reminder.cardId]);
      if (!fresh.length && kept.length === now.length) return now;
      const next = [...kept];
      for (const { reminder, moment, player, chapter } of fresh) {
        const at = next.findIndex((entry) => (entry.reminder.cardId === reminder.cardId || lossOf(reminder.effect) > 0) && entry.reminder.text === reminder.text && entry.player === player);
        if (at >= 0) next[at] = { ...next[at], times: next[at].times + 1 };
        else next.push({ key: `${view.revision}:${reminder.cardId}:${moment}:${next.length}`, reminder, moment, player, chapter, times: 1, turn: view.turn });
      }
      return next.slice(-8);
    });
  }, [view, me]);

  return useMemo(() => {
    const use = (key: string) => setUsed((now) => new Set(now).add(key));
    let main: Prompt | null = null;
    let choose = false;
    if (resolved && me !== null) {
      const def = view.defs[resolved.defId];
      const permanent = resolved.kind === "land" || (resolved.kind === "spell" && resolved.cardId !== null && view.cards[resolved.cardId]?.zone === "battlefield");
      const moment = permanent ? "enters" as const : "resolve" as const;
      const text = resolved.text || undefined;
      const context = { seat: me, table: view, targets: resolved.targets, x: resolved.x, cardId: resolved.cardId, face: resolved.face, text };
      const name = def?.faces[resolved.face]?.name ?? "";
      const suggestions = def ? suggestedActions(def, moment, context).filter((suggestion) => suggestion.actions.length > 0 || suggestion.label.startsWith("Discard")) : [];
      const chips = suggestions.map((suggestion, i) => ({ suggestion, key: `${batch}:${i}` })).filter(({ key }) => !used.has(key));
      choose = def !== undefined && parseEffects(text ? abilityEffect(text, def) : effectText(def, resolved.face, moment)).modes.length > 1;
      // With one target already chosen, the button can name it.
      const [first] = resolved.targets;
      const victim = resolved.targets.length !== 1 ? null : first.kind === "seat" ? view.players[first.seat].name : first.kind === "card" && view.cards[first.id] ? publicName(view, view.cards[first.id]) : null;
      const aimed = (label: string, { needs, actions }: Suggestion) => (!victim || needs || !JSON.stringify(actions).includes(first.kind === "seat" ? `"seat":${first.seat}` : `"${first.id}"`) ? label : / target$/.test(label) ? label.replace(/target$/, victim) : /^Deal \d+ damage$/.test(label) ? `${label} to ${victim}` : label);
      if (chips.length) main = {
        key: `resolved:${batch}`, card: name, text: "",
        chips: chips.map(({ suggestion, key }) => ({ label: aimed(say(suggestion.label), suggestion), run: () => { use(key); perform(table, suggestion, name, resolved.cardId, def, resolved.face, moment, text); } })),
        dismiss: () => chips.forEach(({ key }) => use(key)),
      };
      // Nothing to offer: show the text, so the player remembers to carry it out.
      const byHand = `${batch}:text`;
      const words = !def ? "" : !permanent ? text ?? def.faces[resolved.face].oracleText : triggers(view, "enters", resolved.cardId!).find((reminder) => reminder.cardId === resolved.cardId)?.text;
      if (!suggestions.length && words && !/^(?:equip|fortify|reconfigure)\b/i.test(words) && recent && !used.has(byHand)) main = { key: byHand, card: name, text: words, chips: [], dismiss: () => use(byHand) };
    }
    const reminders = pending.filter(({ reminder, chapter }) => view.cards[reminder.cardId] && (!chapter || isType(view, view.cards[reminder.cardId], "saga"))).map(({ key, reminder, moment, times, player }): Prompt => {
      const card = view.cards[reminder.cardId];
      const def = defOf(view, card);
      const done = () => setPending((now) => now.flatMap((entry) => (entry.key !== key ? [entry] : entry.times > 1 ? [{ ...entry, times: entry.times - 1 }] : [])));
      const name = def?.faces[card.face]?.name ?? "";
      const chips = def && me !== null ? suggestedActions(def, moment, { seat: me, table: view, cardId: card.id, face: card.face, text: reminder.text }) : [];
      const pickOne = /choose one —/.test(reminder.text);
      const more: { label: string; actions: Action[] }[] = [];
      const loss = player === undefined ? 0 : lossOf(reminder.effect);
      if (loss) more.push({ label: `${/damage/.test(reminder.effect) ? `Deal ${loss} damage to` : `Take ${loss} life from`} ${player === me ? "yourself" : view.players[player!].name}`, actions: [{ type: "life", seat: player!, delta: -loss }] });
      const lore = card.counters.Lore ?? 0;
      if (me !== null && lore && isType(view, card, "saga") && chapterOf(faceOf(view, card).oracleText, lore).last) {
        const { id } = card;
        more.push(/transformed/.test(reminder.text) && def!.faces.length > 1
          ? { label: "Transform", actions: [{ type: "move", cards: [id], to: "exile" }, { type: "move", cards: [id], to: "battlefield" }, { type: "flip", card: id, face: 1 }, { type: "counters", card: id, name: "Lore", delta: -1 }] }
          : { label: "Sacrifice it", actions: [{ type: "move", cards: [id], to: "graveyard" }] });
      }
      return {
        key, card: times > 1 ? `${name} ×${times}` : name, text: reminder.text,
        chips: [
          ...chips.filter((chip) => chip.actions.length || chip.label.startsWith("Discard")).slice(0, 3).map((suggestion, _, all) => ({ label: say(suggestion.label), run: () => { if (pickOne || all.length + more.length === 1) done(); perform(table, suggestion, name, card.id, def!, card.face, moment, reminder.text); } })),
          ...more.map(({ label, actions }) => ({ label, run: () => { done(); void inOrder(table, actions); } })),
        ],
        dismiss: () => setPending((now) => now.filter((entry) => entry.key !== key)),
      };
    });
    // One clear effect becomes the main button, triggers included; a real choice stays as chips.
    const lead = main?.chips.length && !choose ? main : reminders.find((prompt) => prompt.chips.length === 1) ?? null;
    return { lead, rest: [...(main ? [main] : []), ...reminders].filter((prompt) => prompt !== lead) };
  }, [table, view, me, resolved, batch, recent, used, pending]);
}
