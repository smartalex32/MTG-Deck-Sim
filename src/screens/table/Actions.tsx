// The corner that tells you what to do next: prompts, defenders, and the main button.
import { X } from "lucide-react";
import { attackTargets } from "../../game/combat.ts";
import { publicName } from "../../game/table.ts";
import { Button, IconButton, RulesText } from "../../ui/index.tsx";
import { readyAttackers, targetKey } from "./model.ts";
import type { Step } from "./nextStep.ts";
import type { Prompt } from "./prompts.ts";
import { useTableApi } from "./useTable.ts";

function PromptRow({ prompt }: { prompt: Prompt }) {
  return (
    <div className="tb-prompt">
      <div className="tb-prompt-head"><strong className="truncate">{prompt.card}</strong><IconButton label={`Dismiss ${prompt.card}`} onClick={prompt.dismiss}><X /></IconButton></div>
      {prompt.text && <p><RulesText text={prompt.text} /></p>}
      {prompt.chips.length > 0 && <div className="tb-chipsrow">{prompt.chips.map((chip, i) => <Button key={i} onClick={chip.run}><RulesText text={chip.label} /></Button>)}</div>}
    </div>
  );
}

function AttackPlan() {
  const table = useTableApi();
  const { view, me, ui, attackAll } = table;
  const targets = attackTargets(view, me!);
  const ready = readyAttackers(view, me!);
  if (!ready.length) return null;
  const aim = table.aimNow();
  const name = (target: (typeof targets)[number]) => (target.kind === "seat" ? view.players[target.seat].name : publicName(view, view.cards[target.id]));
  return (
    <div className="tb-aims">
      {targets.length > 1 && (
        <div role="radiogroup" aria-label="Attack" className="tb-aimlist">
          {targets.map((target) => {
            const key = targetKey(target);
            const n = [...ui.attacks.values()].filter((each) => targetKey(each) === key).length;
            return <button key={key} type="button" role="radio" aria-checked={aim !== null && targetKey(aim) === key} onClick={() => table.set({ aim: target })}><span className="truncate">{name(target)}</span>{n > 0 && <span className="num">{n}</span>}</button>;
          })}
        </div>
      )}
      <Button onClick={attackAll}><span className="truncate">{!ready.every((id) => ui.attacks.has(id)) ? "Attack with all" : aim && ready.some((id) => targetKey(ui.attacks.get(id)!) !== targetKey(aim)) ? `All at ${name(aim)}` : "Clear attack"}</span></Button>
    </div>
  );
}

export function Actions({ step, prompts, lead }: { step: Step | null; prompts: readonly Prompt[]; lead: Prompt | null }) {
  const { role, ui } = useTableApi();
  return (
    <div className="tb-actions">
      <div className="tb-prompts scroll">
        {prompts.map((prompt) => <PromptRow key={prompt.key} prompt={prompt} />)}
      </div>
      {role === "attack" && !ui.targeting && <AttackPlan />}
      {step && (
        <div className="tb-step">
          {lead && <p className="tb-stepfor truncate">{lead.card}</p>}
          {step.alts?.map((alt) => <Button key={alt.label} className="tb-alt" onClick={alt.run}>{alt.label}</Button>)}
          {step.run
            ? <Button variant="primary" className="tb-main" onClick={step.run} aria-keyshortcuts="Space"><span><RulesText text={step.label} /></span></Button>
            : <p className="tb-main tb-waiting" role="status">{step.label}</p>}
        </div>
      )}
    </div>
  );
}
