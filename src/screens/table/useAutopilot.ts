// Small waits the player should not have to click through.
import { useEffect } from "react";
import { getSettings } from "../../app/settings.ts";
import { isPlayable, manaSources } from "../../game/mana.ts";
import type { GameView } from "../../game/types.ts";
import { humansWatching } from "./model.ts";
import type { TableApi } from "./useTable.ts";

/** A bot with blue mana up may hold a counterspell, so it gets time to look. */
const mayCounter = (view: GameView, me: number, item: { oks: readonly number[] }) =>
  view.players.some((player) => player.kind === "bot" && player.seat !== me && !player.eliminated && !item.oks.includes(player.seat) && player.handCount > 0 &&
    manaSources(view, player.seat).some((source) => source.options.some((option) => option.units.some((unit) => unit & 2))));

export function useAutopilot({ view, me, act, snapshot, ui }: TableApi) {
  const top = view.stack.at(-1);
  useEffect(() => {
    if (!top || me === null || view.status !== "playing" || ui.targeting) return;
    if (top.controller === me) {
      if (!getSettings().autoResolve || top.holds.length || humansWatching(view, snapshot.controls)) return;
      const timer = setTimeout(() => void act({ type: "resolve", item: top.id }), mayCounter(view, me, top) ? 2600 : 750);
      return () => clearTimeout(timer);
    }
    // Nothing to answer with: let a bot's spell go after a moment to read it.
    if (view.players[top.controller].kind !== "bot" || top.oks.includes(me) || top.holds.includes(me)) return;
    if ([...view.players[me].hand, ...view.players[me].command].some((id) => isPlayable(view, me, id))) return;
    const timer = setTimeout(() => void act({ type: "respond", item: top.id, response: "ok" }), 1100);
    return () => clearTimeout(timer);
  }, [top?.id, top?.holds.length, top && me !== null && top.controller === me ? mayCounter(view, me, top) : false, me, ui.targeting === null]);
}
