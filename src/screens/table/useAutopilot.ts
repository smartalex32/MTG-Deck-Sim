// Small waits the player should not have to click through.
import { useEffect } from "react";
import { useSettings } from "../../app/settings.ts";
import { autoDelay } from "./model.ts";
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
