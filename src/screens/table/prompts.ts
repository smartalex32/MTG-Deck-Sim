// What the cards ask for: effects of what just resolved, and triggers worth remembering.
import { useEffect, useMemo, useRef, useState } from "react";
import { abilityEffect, ANY_CARD, ANY_SEAT, answerActions, effectLabel, effectsNow, effectText, parseEffects, suggestedActions, WHOLE_HAND, type Suggestion } from "../../game/effects.ts";
import { choicesFor } from "../../game/choices.ts";
import { finishedSagas } from "../../game/engine.ts";
import { livingOpponents } from "../../game/presets.ts";
import { defOf, publicName } from "../../game/table.ts";
import { isType, triggers, type Moment, type Reminder } from "../../game/text.ts";
import type { Action, CardDef, CardId, GameView, ResolvedItem, TargetRef, Waiting } from "../../game/types.ts";
import { plural } from "../../format.ts";
import { castTargets, chipTargets } from "./targeting.ts";
import type { TableApi } from "./useTable.ts";

export interface Prompt {
  readonly key: string;
  readonly card: string;
  readonly text: string;
  readonly chips: readonly { readonly label: string; readonly run: () => void }[];
  readonly dismiss: () => void;
}

interface Found { readonly reminder: Reminder; readonly moment: Moment }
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
function perform(table: TableApi, suggestion: Suggestion, name: string, cardId: CardId | null, def: CardDef, face: number, moment: "resolve" | Moment, text?: string, again?: (target: TargetRef) => Suggestion | undefined) {
  const { view, me, act, set } = table;
  if (suggestion.needs) {
    table.target({
      title: `${say(suggestion.label)}: choose for ${name}`, source: cardId !== null && view.cards[cardId]?.zone === "battlefield" ? cardId : null, plan: chipTargets(view, me!, suggestion.needs, def, face, moment, text), skip: null, verb: "Choose",
      finish: ([target]) => {
        // Read once more with the target known: numbers like "equal to its mana value" depend on it.
        const settled = again?.(target);
        if (settled && !settled.needs) return void inOrder(table, settled.actions);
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
    const effects = parseEffects(text ? abilityEffect(text, def) : effectText(def, face, moment), view.resolved?.x).modes.flatMap((mode) => [...mode.effects, ...mode.conditional]);
    set({ search: effects.find((effect) => effect.kind === "search") ?? null });
  }
  void inOrder(table, suggestion.actions);
}

const sameItem = (a: ResolvedItem, b: ResolvedItem) => a.cardId === b.cardId && a.defId === b.defId && a.kind === b.kind && a.text === b.text && a.done <= b.done;

function newReminders(before: GameView, now: GameView, me: number): Found[] {
  const found: Found[] = [];
  const add = (moment: Moment, subject?: CardId) => {
    for (const reminder of triggers(now, moment, subject)) {
      if (reminder.tracked && (now.rules.autoSteps || now.waiting?.some((item) => item.cardId === reminder.cardId && item.text === reminder.text))) continue;
      // Asked separately, or only for a card that was cast.
      if (moment === "enters" && reminder.cardId === subject && (now.waiting?.some((item) => item.kind === "choose" && item.cardId === subject) || reminder.effect.includes("if you cast it"))) continue;
      if (moment === "attack" && now.waiting?.some((item) => item.how === "attacking" && item.cardId === reminder.cardId) && reminder.effect.endsWith("tapped and attacking that opponent.")) continue;
      if (moment === "chapter" && now.rules.autoSteps && /this saga gains/i.test(reminder.text)) continue;
      const itself = reminder.cardId === subject && moment === "enters" && now.resolved?.cardId === subject;
      if (reminder.controller === me && !itself) found.push({ reminder, moment });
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
    if (lore > (was === "battlefield" ? before.cards[id].counters.Lore ?? 0 : 0)) add("chapter", id);
    if (card.blocking && !before.cards[id]?.blocking) add("block", id);
  }
  return found;
}

const LANDS = /\b(?:plains|island|swamp|mountain|forest)\b/;
const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

/** The question a card like Mox Diamond, Braids or Beseech the Mirror puts to this player. */
function choicePrompt(table: TableApi, item: Waiting, base: Omit<Prompt, "text" | "chips">, pick: (verb: string, cards: readonly CardId[], count: number) => () => void, answer: (more?: Partial<Extract<Action, { type: "answerTrigger" }>>) => void): Prompt {
  const { view, act, set } = table;
  const { how, count = 1, amount = 0, player } = item;
  const name = view.defs[item.defId]?.faces[item.face]?.name ?? "this";
  const options = how === "seek" ? [] : choicesFor(view, item);
  const what = (item.what ?? "a card").replace(LANDS, capital);
  const no = () => answer({ skip: true });
  const some = (chip: { label: string; run: () => void }) => (options.length ? [chip] : []);
  switch (how) {
    case "returnLand": return { ...base, text: "Return a land you control to its owner's hand.", chips: some({ label: "Return a land", run: pick("Return", options, 1) }) };
    case "creatureType": return { ...base, text: "Choose a creature type.", chips: [{ label: "Choose type", run: () => set({ dialog: { kind: "text", title: `Choose a creature type for ${name}`, value: "", placeholder: "Elf", label: "Choose", run: (creatureType) => answer({ creatureType }) } }) }] };
    case "attacking": return { ...base, text: `Put a creature from your hand onto the battlefield attacking ${view.players[player!].name}?`, chips: [...some({ label: "Choose a creature", run: pick("Put into combat", options, 1) }), { label: "Decline", run: no }] };
    case "showHand": return { ...base, text: `Show your hand to ${view.players[player!].name} to choose a card to discard?`, chips: [{ label: "Show hand", run: () => answer() }, { label: "Decline", run: no }] };
    case "inspect": return { ...base, text: `Choose a ${what} from ${view.players[player!].name}’s hand.`, chips: options.length ? [{ label: "Choose a card", run: pick("Discard", options, 1) }] : [{ label: "No matching card", run: no }] };
    case "counterTax": return { ...base, text: "Pay to keep your spell from being countered?", chips: [{ label: `Pay {${amount}}`, run: () => answer() }, { label: "Let it be countered", run: no }] };
    case "payLife": return { ...base, text: "It enters tapped unless you pay.", chips: [{ label: `Pay ${count} life`, run: () => answer() }, { label: "Enter tapped", run: no }] };
    case "discardFor": return { ...base, text: `Discard ${what} to keep it. Otherwise it goes to your graveyard.`, chips: [...some({ label: `Discard ${what}`, run: pick("Discard", options, 1) }), { label: "Let it go", run: no }] };
    case "sacrificeFor": return { ...base, text: `Sacrifice ${what} to keep it. Otherwise it goes to your graveyard.`, chips: [...some({ label: `Sacrifice ${what}`, run: pick("Sacrifice", options, 1) }), { label: "Let it go", run: no }] };
    case "imprint": return { ...base, text: `You may exile ${what} from your hand. ${name} then makes mana of its colors.`, chips: [...some({ label: "Exile a card", run: pick("Exile", options, 1) }), { label: "Exile nothing", run: no }] };
    case "begin": return { ...base, text: "You may begin the game with it on the battlefield. It costs you a card from your hand.", chips: [{ label: "Begin with it", run: options.length ? pick("Exile", options, 1) : () => answer() }, { label: "Keep it in hand", run: no }] };
    case "offer": return { ...base, text: `Sacrifice a permanent? Each opponent gives up one of the same kind, or loses ${amount} life and you draw a card.`, chips: [...some({ label: "Sacrifice a permanent", run: pick("Sacrifice", options, 1) }), { label: "Not this turn", run: no }] };
    case "match": return { ...base, text: `Sacrifice ${/^[aeiou]/.test(what) ? "an" : "a"} ${what}, or lose ${amount} life and ${player === undefined ? "they draw" : `${view.players[player].name} draws`} a card.`, chips: [...some({ label: "Sacrifice a permanent", run: pick("Sacrifice", options, 1) }), { label: `Lose ${amount} life`, run: no }] };
    case "revive": return { ...base, text: `Return creatures with mana value ${amount} or less, each with a different mana value.`, chips: some({ label: "Choose creatures", run: () => set({ dialog: { kind: "pick", title: "Return creatures with different mana values", cards: options, count: options.length, min: 1, label: "Return them", run: (ids) => answer({ targets: ids.map((id) => ({ kind: "card", id })) }) } }) }) };
    case "regrow": return { ...base, text: `Return ${what} to ${item.to === "tapped" ? "the battlefield tapped" : item.to === "battlefield" ? "the battlefield" : "your hand"}.`, chips: some({ label: "Return a card", run: pick("Return", options, 1) }) };
    case "free": return { ...base, text: "Choose an exiled card to play this turn without paying.", chips: some({ label: "Choose a card", run: pick("Choose", options, 1) }) };
    case "castFound": {
      const card = item.subject ? view.cards[item.subject] : undefined;
      const found = (card && defOf(view, card)?.name) ?? "the card";
      return { ...base, text: `Cast ${found} without paying, or put it into your hand.`, chips: [...(card ? [{ label: `Cast ${found}`, run: () => table.play(card.id) }] : []), { label: "Put it into hand", run: no }] };
    }
    case "retarget": {
      const spell = view.stack.find((each) => each.id === item.subject);
      const card = spell?.cardId ? view.cards[spell.cardId] : undefined;
      const def = card && defOf(view, card);
      const plan = spell && def ? castTargets(view, spell.controller, def, card.face, spell.kicked, spell.x) : null;
      const now = JSON.stringify(spell?.targets[0]);
      return {
        ...base, text: `Choose the new target of ${def?.faces[card!.face].name ?? "that spell"}.`,
        chips: plan ? [{ label: "Choose a new target", run: () => table.target({ title: `Choose the new target of ${def!.faces[card!.face].name}`, source: null, plan: { ...plan, max: 1, fits: (target) => JSON.stringify(target) !== now && plan.fits(target) }, skip: null, verb: "Choose", finish: (targets) => answer({ targets }) }) }] : [],
      };
    }
    case "seek": {
      const other = player !== undefined && player !== item.seat ? view.players[player] : null;
      const then = item.to === "graveyard" ? "Put what you find into your graveyard." : item.to === "tapped" ? "Put what you find onto the battlefield tapped." : item.to === "battlefield" ? "Put what you find onto the battlefield." : item.to === "top" ? "Find a card. It goes on top of your library." : item.to === "exile" ? "What you find is exiled, and you may play it." : "Find a card. It is exiled face down first.";
      return { ...base, text: then, chips: [{ label: other ? `Search ${other.name}'s library` : "Search your library", run: () => void act({ type: "search", open: true, of: player ?? item.seat }) }, ...(item.optional ? [{ label: "Decline", run: no }] : [])] };
    }
    default: return { ...base, text: item.text, chips: [] };
  }
}

/** Something the table wants this player to choose, as buttons. */
function waitingPrompt(table: TableApi, item: Waiting): Prompt {
  const { view, act, set } = table;
  const seat = item.seat;
  const def = view.defs[item.defId];
  const name = def?.faces[item.face]?.name ?? "Your choice";
  const { hand } = view.players[seat];
  const answer = (more: Partial<Extract<Action, { type: "answerTrigger" }>> = {}) => void act({ type: "answerTrigger", id: item.id, ...more });
  const base = { key: `waiting:${item.id}:${item.times}:${item.used?.length ?? 0}`, card: item.times > 1 ? `${name} ×${item.times}` : name, dismiss: () => answer({ skip: true }) };
  const pick = (verb: string, cards: readonly CardId[], count: number) => () => set({
    dialog: { kind: "pick", title: `${verb} for ${name}`, cards, count, label: `${verb} ${count}`, run: (ids) => answer({ targets: ids.map((id) => ({ kind: "card", id })) }) },
  });
  if (item.kind === "choose") return choicePrompt(table, item, base, pick, answer);
  if (item.kind !== "trigger") {
    const options = choicesFor(view, item);
    const count = Math.min(item.count ?? 1, options.length);
    if (item.kind === "discard") return { ...base, text: "", chips: count ? [{ label: `Discard ${count}`, run: pick("Discard", options, count) }] : [] };
    if (item.kind === "sacrifice") return { ...base, text: "", chips: count ? [{ label: `Sacrifice ${plural(count, item.what?.replace(/^an? /, "").split(" of ")[0] ?? "permanent")}`, run: pick("Sacrifice", options, count) }] : [] };
    const fodder = options.filter((id) => view.cards[id].zone === "battlefield");
    return {
      ...base, text: `Lose ${item.count} life, or give something up instead.`,
      chips: [
        { label: `Lose ${item.count} life`, run: () => answer() },
        ...(hand.length ? [{ label: "Discard a card", run: pick("Discard", hand, 1) }] : []),
        ...(fodder.length ? [{ label: "Sacrifice a permanent", run: pick("Sacrifice", fodder, 1) }] : []),
      ],
    };
  }
  if (!def) return { ...base, text: item.text, chips: [] };
  const context = { seat, table: view, cardId: item.cardId, face: item.face, text: item.text, player: item.player, amount: item.amount, subject: item.subject };
  const { modes } = effectsNow(def, "resolve", context);
  const subject = item.subject && view.cards[item.subject]?.zone === "graveyard" ? publicName(view, view.cards[item.subject]) : null;
  const does = (targets: readonly TargetRef[], mode?: number) => answerActions(view, item, targets, mode === undefined ? undefined : [mode]) !== null;
  const chips: { label: string; run: () => void }[] = [];
  const aimsAtFoe = /\btarget opponent\b/i.test(item.text);
  modes.forEach(({ effects }, index) => {
    if (item.used?.includes(index) || !effects.length) return;
    const mode = modes.length > 1 ? { modes: [index] } : {};
    const each = modes.length > 1 ? index : undefined;
    const label = say(effects.map(effectLabel).map((part, i) => (i ? part[0].toLowerCase() + part.slice(1) : part)).join(", "));
    if (aimsAtFoe) {
      // One button per opponent saves a trip over the board.
      for (const foe of livingOpponents(view, seat)) {
        const targets: TargetRef[] = [{ kind: "seat", seat: foe }];
        if (view.players[foe].life > 0 && does(targets, each)) chips.push({ label: label.replace(/^target opponent/i, view.players[foe].name), run: () => answer({ ...mode, targets }) });
      }
    } else if (/\btarget\b/i.test(item.text)) {
      const needs = /\bany target\b/i.test(item.text) ? "target" as const : effects.some((effect) => "who" in effect && effect.who === "target") ? "player" as const : "card" as const;
      chips.push({ label, run: () => table.target({
        title: `${label}: choose for ${name}`, source: item.cardId !== null && view.cards[item.cardId]?.zone === "battlefield" ? item.cardId : null, plan: chipTargets(view, seat, needs, def, item.face, "resolve", item.text), skip: null, verb: "Choose",
        finish: ([target]) => answer({ ...mode, targets: [target] }),
      }) });
    } else if (does([], each)) chips.push({ label: subject ? label.replace(/\bit\b/i, subject) : label, run: () => answer(mode) });
  });
  // What the table cannot do itself is shown in words, to be carried out by hand.
  return { ...base, text: item.text, chips };
}

const say = (label: string) => label.replace(/^\d+ damage/, "Deal $&").replace(/^(Create|Add) 1 /, "$1 ");

export function usePrompts(table: TableApi) {
  const { view, me } = table;
  const [used, setUsed] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<readonly Pending[]>([]);
  const before = useRef(view);
  const item = useRef<{ value: ResolvedItem | null; n: number; turn: number }>({ value: null, n: 0, turn: 0 });

  const resolved = view.resolved && view.resolved.seat === me && !view.resolved.applied ? view.resolved : null;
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
      for (const { reminder, moment } of fresh) {
        const at = next.findIndex((entry) => (entry.reminder.cardId === reminder.cardId || reminder.effect.includes("that player")) && entry.reminder.text === reminder.text && entry.reminder.player === reminder.player);
        if (at >= 0) next[at] = { ...next[at], times: next[at].times + 1 };
        else next.push({ key: `${view.revision}:${reminder.cardId}:${moment}:${next.length}`, reminder, moment, times: 1, turn: view.turn });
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
      const context = { seat: me, table: view, targets: resolved.targets, x: resolved.x, kicked: resolved.kicked, cardId: resolved.cardId, face: resolved.face, text, player: resolved.player, amount: resolved.amount };
      const name = def?.faces[resolved.face]?.name ?? "";
      const suggestions = def ? suggestedActions(def, moment, context).filter((suggestion) => suggestion.actions.length > 0 || suggestion.label.startsWith("Discard")) : [];
      const chips = suggestions.map((suggestion, i) => ({ suggestion, key: `${batch}:${i}` })).filter(({ key }) => !used.has(key));
      choose = def !== undefined && parseEffects(text ? abilityEffect(text, def) : effectText(def, resolved.face, moment, resolved.kicked)).modes.length > 1;
      // With one target already chosen, the button can name it.
      const [first] = resolved.targets;
      const victim = resolved.targets.length !== 1 ? null : first.kind === "seat" ? view.players[first.seat].name : first.kind === "card" && view.cards[first.id] ? publicName(view, view.cards[first.id]) : null;
      const aimed = (label: string, { needs, actions }: Suggestion) => (!victim || needs || !JSON.stringify(actions).includes(first.kind === "seat" ? `"seat":${first.seat}` : `"${first.id}"`) ? label : / target$/.test(label) ? label.replace(/target$/, victim) : /^Deal \d+ damage$/.test(label) ? `${label} to ${victim}` : label);
      if (chips.length) main = {
        key: `resolved:${batch}`, card: name, text: "",
        chips: chips.map(({ suggestion, key }) => ({ label: aimed(say(suggestion.label), suggestion), run: () => { use(key); perform(table, suggestion, name, resolved.cardId, def, resolved.face, moment, text, (target) => suggestedActions(def, moment, { ...context, targets: [target] }).find(({ label }) => label === suggestion.label)); } })),
        dismiss: () => chips.forEach(({ key }) => use(key)),
      };
      // Nothing to offer: show the text, so the player remembers to carry it out.
      const byHand = `${batch}:text`;
      const words = !def ? "" : !permanent ? text ?? def.faces[resolved.face].oracleText : triggers(view, "enters", resolved.cardId!).find((reminder) => reminder.cardId === resolved.cardId)?.text;
      if (!suggestions.length && words && !/^(?:equip|fortify|reconfigure)\b/i.test(words) && recent && !used.has(byHand)) main = { key: byHand, card: name, text: words, chips: [], dismiss: () => use(byHand) };
    }
    const reminders = pending.filter(({ reminder, moment }) => view.cards[reminder.cardId] && (moment !== "chapter" || isType(view, view.cards[reminder.cardId], "saga"))).map(({ key, reminder, moment, times }): Prompt => {
      const card = view.cards[reminder.cardId];
      const def = defOf(view, card);
      const done = () => setPending((now) => now.flatMap((entry) => (entry.key !== key ? [entry] : entry.times > 1 ? [{ ...entry, times: entry.times - 1 }] : [])));
      const name = def?.faces[card.face]?.name ?? "";
      const suggestions = def && me !== null ? suggestedActions(def, moment, { seat: me, table: view, cardId: card.id, face: card.face, player: reminder.player, text: reminder.text }) : [];
      const pickOne = /choose one —/.test(reminder.text);
      const chips = suggestions.filter((chip) => chip.actions.length || chip.label.startsWith("Discard")).slice(0, 4).map((suggestion, i) => ({ suggestion, key: `${key}:${times}:${i}` })).filter((chip) => !used.has(chip.key));
      return {
        key, card: times > 1 ? `${name} ×${times}` : name, text: reminder.text,
        chips: chips.map(({ suggestion, key: chip }) => ({ label: say(suggestion.label), run: () => { use(chip); if (pickOne || chips.length === 1) done(); perform(table, suggestion, name, card.id, def!, card.face, moment, reminder.text); } })),
        dismiss: () => setPending((now) => now.filter((entry) => entry.key !== key)),
      };
    });
    // A Saga goes once its last chapter has been dealt with, also when that takes until a later turn.
    for (const id of me === null || main ? [] : finishedSagas(view, me)) {
      const key = `saga:${id}`;
      if (used.has(key) || pending.some((entry) => entry.moment === "chapter" && entry.reminder.cardId === id)) continue;
      reminders.push({
        key, card: publicName(view, view.cards[id]), text: "Its last chapter is over.",
        chips: [{ label: "Sacrifice it", run: () => void table.act({ type: "move", cards: [id], to: "graveyard", sacrifice: true }) }], dismiss: () => use(key),
      });
    }
    for (const waits of me === null ? [] : view.waiting ?? []) if (waits.seat === me) reminders.unshift(waitingPrompt(table, waits));
    // One clear effect becomes the main button, triggers included; a real choice stays as chips.
    const lead = main?.chips.length && !choose ? main : reminders.find((prompt) => prompt.chips.length === 1) ?? null;
    return { lead, rest: [...(main ? [main] : []), ...reminders].filter((prompt) => prompt !== lead) };
  }, [table, view, me, resolved, batch, recent, used, pending]);
}
