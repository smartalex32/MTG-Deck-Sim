// The hint for this moment: what the table itself is asking comes first, then the bot's advice.
import { advise, adviseResolving, bestTargets, type Advice } from "../../game/advice.ts";
import { decisions } from "./model.ts";
import { requestFor } from "./nextStep.ts";
import type { Prompt } from "./prompts.ts";
import type { TableApi } from "./useTable.ts";

const DECISION_WHY: Readonly<Record<string, string>> = {
  dead: "A creature with as much damage as toughness dies.",
  commander: "From the command zone you can cast it again, for 2 more mana each time you have cast it before.",
};

export function hintFor({ view, me, ui }: Pick<TableApi, "view" | "me" | "ui">, lead: Prompt | null, rest: readonly Prompt[]): Advice | null {
  if (me === null || view.status !== "playing") return null;
  const request = requestFor(view, me);
  if (request) return { title: `Answer ${view.players[request.from].name}`, why: [`They want to do this: ${request.summary}. Allow it if a card or rule says so. If you are not sure, ask them first.`] };

  // Only while the table still offers the effects: a player may have skipped them.
  const prompts = lead ? [lead, ...rest] : rest;
  const resolving = prompts.some((prompt) => prompt.key.startsWith("resolved:")) ? adviseResolving(view, me) : null;
  if (ui.targeting) {
    const best = ui.targeting.source ? bestTargets(view, me, ui.targeting.source) : null;
    if (best) return { title: `Choose ${best.names}`, why: best.why };
    // The effect being aimed has already left the prompts.
    const { source } = ui.targeting;
    const effect = source === null || source === view.resolved?.cardId ? adviseResolving(view, me) : null;
    return effect ?? { title: "Choose a target", why: ["Everything you may choose is lit up. Pick what helps you or hurts an opponent most, or cancel if nothing is worth it."] };
  }
  const decision = decisions(view, me).find(({ key }) => !ui.settled.has(key));
  if (decision) return { title: decision.yes, why: [`${decision.text}.`.replace("..", "."), DECISION_WHY[decision.key.split(":")[0]] ?? `Choose “${decision.no}” only if a card keeps you in the game, or the total is wrong.`] };
  if (resolving) return resolving;
  const [prompt] = prompts;
  if (prompt) {
    const [chip, ...others] = prompt.chips;
    const says = prompt.text ? [`${prompt.card} says: “${prompt.text}”`] : [];
    if (!chip) return { title: `Do what ${prompt.card} says`, why: [...says, "The table can't do this one for you. Carry it out by hand, then dismiss the reminder."] };
    return { title: others.length ? `Choose what ${prompt.card} does` : chip.label, why: [...says, others.length ? "Press the one that helps you most." : `This comes from ${prompt.card}. Do it now, before you go on.`] };
  }
  return advise(view, me);
}
