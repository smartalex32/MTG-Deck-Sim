// Small waits the player should not have to click through.
import { useEffect, useRef } from "react";
import { useSettings } from "../../app/settings.ts";
import { defendingSeats } from "../../game/combat.ts";
import { activeSeats } from "../../game/presets.ts";
import { autoDelay } from "./model.ts";
import type { Step } from "./nextStep.ts";
import type { TableApi } from "./useTable.ts";

/** Returns how long the current wait is, so the main button can step back while it runs. */
export function useAutopilot({ view, me, act, snapshot, ui }: TableApi): number | null {
  const { autoResolve } = useSettings();
  const top = view.stack.at(-1);
  const delay = ui.targeting ? null : autoDelay(view, me, snapshot.controls, { autoResolve, fast: snapshot.lobby?.fastBots ?? false });
  useEffect(() => {
    if (!top || delay === null) return;
    const timer = setTimeout(() => void act(top.controller === me ? { type: "resolve", item: top.id } : { type: "respond", item: top.id, response: "ok" }), delay);
    return () => clearTimeout(timer);
  }, [top?.id, delay, me]);
  return delay;
}

/** Combat damage waits for everything else that is asked first. */
export function useAutoDamage({ ui, view }: TableApi, step: Step | null) {
  const delay = step?.label === "Deal damage" && !ui.dialog && !ui.menu ? step.auto : null;
  const run = useRef(step?.run);
  run.current = step?.run;
  useEffect(() => {
    if (!delay) return;
    const timer = setTimeout(() => run.current?.(), delay);
    return () => clearTimeout(timer);
  }, [delay, view.turn]);
}

/** Someone who plays both sides always sits where the next decision is. */
export function useSeatInPlay({ view, me, snapshot: { controls }, host }: TableApi) {
  const open = defendingSeats(view).filter((seat) => view.combatStep === "blockers" && !view.blocksDone.includes(seat));
  const wanted = view.status === "mulligan" ? view.players.filter((player) => !player.kept).map((player) => player.seat) : open.length ? open : activeSeats(view);
  const next = controls.length < 2 || (me !== null && wanted.includes(me)) ? undefined : controls.find((seat) => wanted.includes(seat));
  // Only when the decision moves on: taking the other seat by hand in between stays possible.
  useEffect(() => { if (next !== undefined) host?.setActingSeat(next); }, [wanted.join(), view.turn]);
}
