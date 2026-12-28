// The corner that tells you what to do next: prompts, defenders, and the main button.
import { X } from "lucide-react";
import { useState } from "react";
import { attackTargets } from "../../game/combat.ts";
import { publicName } from "../../game/table.ts";
import { Button, IconButton, RulesText } from "../../ui/index.tsx";
import { readyAttackers, targetKey } from "./model.ts";
import { Hint } from "./Hint.tsx";
import { hintFor } from "./hint.ts";
import type { Step } from "./nextStep.ts";
import type { Prompt } from "./prompts.ts";
import { useTableApi, type TableApi } from "./useTable.ts";

/** On phones the text waits behind the name, so the prompt does not cover the cards. */
function PromptRow({ prompt, brief }: { prompt: Prompt; brief: boolean }) {
  const [open, setOpen] = useState(false);
  const chips = prompt.chips.map((chip, i) => <Button key={i} onClick={chip.run}><RulesText text={chip.label} /></Button>);
  const inline = brief && chips.length === 1;
  return (
    <div className="tb-prompt">
      <div className="tb-prompt-head">{brief && prompt.text ? <button type="button" className="tb-prompt-name truncate" aria-expanded={open} onClick={() => setOpen(!open)}>{prompt.card}</button> : <strong>{prompt.card}</strong>}{inline && chips}<IconButton label={`Dismiss ${prompt.card}`} onClick={prompt.dismiss}><X /></IconButton></div>
      {prompt.text && (open || !brief) && <p><RulesText text={prompt.text} /></p>}
      {chips.length > 0 && !inline && <div className="tb-chipsrow">{chips}</div>}
    </div>
  );
}

/** What the button for all attackers would do now, or null when nobody can attack. */
function attackAllLabel({ view, me, ui, aimNow }: TableApi): string | null {
  const ready = readyAttackers(view, me!);
  if (!ready.length) return null;
  if (!ready.every((id) => ui.attacks.has(id))) return "Attack with all";
  const aim = aimNow();
  return aim && ready.some((id) => targetKey(ui.attacks.get(id)!) !== targetKey(aim)) ? `All at ${aim.kind === "seat" ? view.players[aim.seat].name : publicName(view, view.cards[aim.id])}` : "Clear attack";
}

function AttackPlan({ label }: { label: string }) {
  const table = useTableApi();
  const { view, me, ui, attackAll } = table;
  const targets = attackTargets(view, me!);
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
      <Button onClick={attackAll}><span className="truncate">{label}</span></Button>
    </div>
  );
}

export function Actions({ step, prompts, lead, brief }: { step: Step | null; prompts: readonly Prompt[]; lead: Prompt | null; brief: boolean }) {
  const table = useTableApi();
  const { view, me, role, ui } = table;
  const all = role === "attack" && !ui.targeting ? attackAllLabel(table) : null;
  // With one defender there is nothing to aim, so phones keep it beside the main button.
  const inline = brief && all !== null && attackTargets(view, me!).length < 2;
  const plan = all !== null && !inline && !step?.ask;
  const question = step?.ask ? <p className="tb-ask" role="alert">{step.ask}</p>
    : step && lead && <div className="tb-stepfor"><p className="truncate">{lead.card}</p>{!brief && lead.text && <p className="tb-steptext"><RulesText text={lead.text} /></p>}</div>;
  const hint = ui.hint ? hintFor(table, lead, prompts) : null;
  return (
    <div className="tb-actions">
      {(hint || prompts.length > 0 || plan || question) && (
        <div className="tb-asks">
          {hint && <Hint advice={hint} onClose={() => table.set({ hint: false })} />}
          {prompts.length > 0 && <div className="tb-prompts scroll">{prompts.map((prompt) => <PromptRow key={prompt.key} prompt={prompt} brief={brief} />)}</div>}
          {plan && <AttackPlan label={all} />}
          {question}
        </div>
      )}
      {step && (
        <div className="tb-step">
          {inline && <Button className="tb-alt" onClick={table.attackAll}>{all}</Button>}
          {step.alts?.map((alt) => <Button key={alt.label} className="tb-alt" onClick={alt.run}>{alt.label}</Button>)}
          {step.run
            ? <Button variant={step.auto ? undefined : "primary"} className="tb-main" onClick={step.run} aria-keyshortcuts="Space"><span><RulesText text={step.label} /></span>{step.auto && <i key={view.stack.at(-1)?.id} className="tb-countdown" style={{ animationDuration: `${step.auto}ms` }} aria-hidden />}</Button>
            : <p className="tb-main tb-waiting" role="status">{step.label}</p>}
        </div>
      )}
    </div>
  );
}
