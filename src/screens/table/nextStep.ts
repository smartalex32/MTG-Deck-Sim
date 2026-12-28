// The one button. It always names what happens next.
import { useEffect, useRef } from "react";
import { defendingSeats } from "../../game/combat.ts";
import { commanderTax } from "../../game/mana.ts";
import { activeSeats, groupOf } from "../../game/presets.ts";
import { defOf } from "../../game/table.ts";
import { isLandFace, triggers } from "../../game/text.ts";
import type { GameView, Seat } from "../../game/types.ts";
import { isMyTurn, readyAttackers } from "./model.ts";
import type { Prompt } from "./prompts.ts";
import type { TableApi } from "./useTable.ts";

export interface Step {
  readonly label: string;
  /** Missing while someone else has to act. */
  readonly run?: () => void;
  readonly alts?: readonly { readonly label: string; readonly run: () => void }[];
}

/** Ignores a press meant for the label that was there a moment ago, such as Space right as a spell resolves by itself. */
export function useSteady(step: Step | null): Step | null {
  const times = useRef({ label: step?.label, automatic: false, changed: 0, pressed: 0 });
  useEffect(() => {
    const { current } = times;
    if (current.label === step?.label) return;
    current.automatic = current.label === "Resolve" || current.label === "OK";
    current.label = step?.label;
    current.changed = performance.now();
  }, [step?.label]);
  const run = step?.run;
  if (!run) return step;
  return {
    ...step, run: () => {
      const { current } = times;
      const now = performance.now();
      if (current.automatic && now - current.changed < 350 && current.changed - current.pressed > 500) return;
      current.pressed = now;
      run();
    },
  };
}

const listNames = (view: GameView, seats: readonly Seat[]) => (seats.length > 2 ? `${seats.length} players` : seats.map((seat) => view.players[seat].name).join(" and "));
const waiting = (view: GameView, seats: readonly Seat[]): Step => ({ label: `Waiting for ${listNames(view, seats)}` });

function endTurn(table: TableApi): void {
  const { view, me, act, set } = table;
  const { hand, handCount } = view.players[me!];
  const over = handCount - 7;
  const free = view.players[me!].battlefield.some((id) => /no maximum hand size/i.test(defOf(view, view.cards[id])?.faces[0].oracleText ?? ""));
  if (over <= 0 || free) return void act({ type: "endTurn" });
  set({
    dialog: {
      kind: "pick", title: `Discard down to 7`, cards: hand, count: over, label: `Discard ${over} and end turn`, skip: { label: "Keep all", run: () => void act({ type: "endTurn" }) },
      run: (cards) => void act({ type: "move", cards, to: "graveyard" }).then((ok) => ok && act({ type: "endTurn" })),
    },
  });
}

/** The organizer keeps things moving when the player everyone waits for is offline. */
function forAbsent(table: TableApi, seats: readonly Seat[], label: string, run: () => void): Step {
  const { view, me } = table;
  const away = seats.every((seat) => !view.players[seat].connected);
  return away && me === view.organizer ? { label, run } : waiting(view, seats);
}

export function nextStep(table: TableApi, lead: Prompt | null): Step | null {
  const { view, me, ui, set, act, role, host, snapshot } = table;
  if (view.status !== "playing") return null;
  if (me === null) return { label: "Watching" };

  const request = view.requests.find((each) => each.from !== me && (each.to === me || view.players[each.to].delegate === me));
  if (request) return { label: `${view.players[request.from].name} is asking you` };

  if (ui.targeting) {
    const { picked, skip, verb, finish } = ui.targeting;
    const done = () => { set({ targeting: null }); finish([...picked]); };
    const cancel = { label: "Cancel", run: () => set({ targeting: null }) };
    if (picked.length) return { label: `${verb} with ${picked.length} ${picked.length === 1 ? "target" : "targets"}`, run: done, alts: [cancel] };
    // Going on without a target is possible, but never what Space does.
    return { label: "Choose a target", alts: skip ? [{ label: skip, run: done }, cancel] : [cancel] };
  }
  if (ui.armed && view.cards[ui.armed]) {
    const card = view.cards[ui.armed];
    const def = defOf(view, card);
    const land = def?.faces.every(isLandFace);
    const tax = commanderTax(card);
    return { label: `${land ? "Play" : "Cast"} ${def?.faces[0].name ?? "card"}${tax ? ` (+${tax} tax)` : ""}`, run: () => table.play(card.id), alts: [{ label: "Cancel", run: () => set({ armed: null }) }] };
  }

  if (lead) return { label: lead.chips[0].label, run: lead.chips[0].run, alts: [{ label: "Skip", run: lead.dismiss }] };

  const top = view.stack.at(-1);
  if (top) {
    if (top.controller === me) {
      const holding = top.holds.filter((seat) => !view.players[seat].eliminated);
      const resolve = () => void act({ type: "resolve", item: top.id });
      if (holding.length === 0) return { label: "Resolve", run: resolve };
      return me === view.organizer ? { ...waiting(view, holding), alts: [{ label: "Resolve anyway", run: resolve }] } : waiting(view, holding);
    }
    const respond = (response: "ok" | "hold" | "release") => () => void act({ type: "respond", item: top.id, response });
    if (top.holds.includes(me)) return { label: "Done responding", run: respond("ok") };
    if (!top.oks.includes(me)) return { label: "OK", run: respond("ok"), alts: [{ label: "Hold on", run: respond("hold") }] };
    return forAbsent(table, [top.controller], `Resolve for ${view.players[top.controller].name}`, () => void act({ type: "resolve", item: top.id }));
  }

  if (role === "attack" && ui.attacks.size) {
    const attacks = [...ui.attacks].map(([card, target]) => ({ card, target }));
    return { label: `Attack with ${attacks.length}`, run: () => void act({ type: "declareAttackers", attacks }) };
  }
  if (role === "block") {
    const n = ui.blocks.size;
    return { label: n ? `Block with ${n}` : "No blocks", run: () => void act({ type: "declareBlockers", blocks: [...ui.blocks].map(([blocker, attacker]) => ({ blocker, attacker })) }) };
  }
  if (view.combatStep === "blockers") {
    const open = defendingSeats(view).filter((seat) => !view.blocksDone.includes(seat));
    return forAbsent(table, open, `Skip blocks for ${listNames(view, open)}`, () => void act({ type: "declareBlockers", blocks: [] }));
  }
  if (isMyTurn(view, me)) return ownTurn(table);

  const seats = activeSeats(view);
  const mine = snapshot.controls.find((seat) => seats.includes(seat));
  if (mine !== undefined && host) return { label: `Play as ${view.players[mine].name}`, run: () => void host.setActingSeat(mine) };
  return forAbsent(table, seats, `Move on for ${listNames(view, seats)}`, () => void act({ type: view.phase === "end" ? "endTurn" : "nextPhase" }));
}

function ownTurn(table: TableApi): Step {
  const { view, me, act } = table;
  const next = () => void act({ type: "nextPhase" });
  const finish = () => endTurn(table);
  const endsWithTriggers = triggers(view, "end").some((reminder) => groupOf(view, me!).includes(reminder.controller));
  const end = endsWithTriggers && view.phase !== "end" ? { label: "To end step", run: () => void act({ type: "setPhase", phase: "end" }) } : { label: "End turn", run: finish };
  switch (view.phase) {
    case "untap": case "upkeep": return { label: "To draw", run: next };
    case "draw": return { label: "To main phase", run: next };
    case "main1": {
      const able = groupOf(view, me!).some((seat) => readyAttackers(view, seat).length > 0);
      return able ? { label: "To combat", run: () => void act({ type: "setPhase", phase: "combat" }), alts: [end] } : end;
    }
    case "combat": {
      if (view.combatStep === null) return { label: "To second main", run: () => void act({ type: "endCombat" }), alts: [end] };
      if (view.combatStep === "damage") {
        return { label: "Deal damage", run: () => void act({ type: "combatDamage" }).then((ok) => ok && act({ type: "endCombat" })) };
      }
      return { label: "Skip combat", run: () => void act({ type: "endCombat" }) };
    }
    default: return end;
  }
}
