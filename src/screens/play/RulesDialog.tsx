import { useState } from "react";
import type { TableRules } from "../../game/types.ts";
import type { HostOps, LobbyState } from "../../net/index.ts";
import { Button, Dialog, Segmented, Switch } from "../../ui/index.tsx";
import { say } from "./Lobby.tsx";
import { ModePicker } from "./ModePicker.tsx";

/** Changes apply at once and everyone at the table sees them. */
export function RulesDialog({ host, lobby, onClose }: { host: HostOps; lobby: LobbyState; onClose: () => void }) {
  const { rules, preset, seats } = lobby;
  const set = (patch: Partial<TableRules>) => void say(host.setRules(patch));
  return (
    <Dialog title="Table rules" width={640} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <div className="pl-rules">
        <ModePicker preset={preset} seats={seats.length} onChange={(next, count) => { if (next === preset || say(host.setPreset(next))) if (next === "ffa" && count !== seats.length) say(host.setSeatCount(count)); }} />
        <div className="pl-numbers" key={preset}>
          <NumberField label="Starting life" value={rules.life} min={1} max={999} onChange={(life) => set({ life })} />
          <NumberField label="Poison to lose" value={rules.poison} min={1} max={99} onChange={(poison) => set({ poison })} />
          <NumberField label="Commander damage to lose" value={rules.commanderDamage} min={0} max={99} onChange={(commanderDamage) => set({ commanderDamage })} />
        </div>
        <div className="pl-rule">
          <span><strong>Changing other players' cards or life</strong><span className="muted small">{rules.consent === "ask" ? "They approve each change." : "Applies at once and is logged."}</span></span>
          <Segmented label="Changing other players' cards or life" value={rules.consent} onChange={(consent) => set({ consent })} options={[{ value: "ask", label: "Ask first" }, { value: "trust", label: "Trust" }]} />
        </div>
        <Switch checked={rules.freeMulligan} onChange={(freeMulligan) => set({ freeMulligan })}>First mulligan is free</Switch>
        <Switch checked={rules.autoSteps} onChange={(autoSteps) => set({ autoSteps })}>Untap, draw and pay mana automatically</Switch>
        <Switch checked={lobby.fastBots} onChange={(fast) => host.setFastBots(fast)}>Fast bots</Switch>
      </div>
    </Dialog>
  );
}

function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <label className="field"><span>{label}</span>
      <input className="input num" type="number" inputMode="numeric" min={min} max={max} value={text}
        onChange={(event) => { setText(event.target.value); const next = event.target.valueAsNumber; if (Number.isInteger(next) && next >= min && next <= max) onChange(next); }}
        onBlur={() => setText(String(value))} />
    </label>
  );
}
