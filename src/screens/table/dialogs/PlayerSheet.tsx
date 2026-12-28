// Totals of one player. Changes to other people's totals ask them first, unless the table trusts everyone.
import { CopyPlus, Minus, Plus, RotateCw } from "lucide-react";
import { useId, useState } from "react";
import { MANA_KINDS } from "../../../game/mana.ts";
import { TEAM_NAMES } from "../../../game/presets.ts";
import type { Seat } from "../../../game/types.ts";
import { Button, Dialog, Mana, MenuButton } from "../../../ui/index.tsx";
import { absentEntries } from "../menus.tsx";
import { poolSize } from "../model.ts";
import { MANA_NAMES, useTableApi } from "../useTable.ts";
import { Stepper } from "./Choices.tsx";

export function PlayerSheet({ seat, onClose }: { seat: Seat; onClose: () => void }) {
  const table = useTableApi();
  const { view, me, act } = table;
  const [name, setName] = useState("");
  const list = useId();
  const player = view.players[seat];
  const locked = me === null || player.eliminated;
  const life = (delta: number) => void act({ type: "life", seat, delta });
  const commanders = new Set([...Object.keys(player.commanderDamage), ...Object.values(view.cards).filter((card) => card.isCommander && card.defId && card.owner !== seat).map((card) => `${card.owner}:${view.defs[card.defId!].name}`)]);
  const absent = absentEntries(table, seat);
  const counters = [...new Set(["Energy", "Experience", ...Object.keys(player.counters)])];
  return (
    <Dialog title={player.name} onClose={onClose} width={480}>
      <div className="tb-player">
        <p className="muted small">{[player.deckName, player.team !== null && `Team ${TEAM_NAMES[player.team]}`, player.houseRule && "House-rule deck"].filter(Boolean).join(", ")}</p>
        {absent.length > 0 && <MenuButton items={absent}>Offline. Play on</MenuButton>}
        <div className="tb-lifeset" role="group" aria-label="Life">
          <Button disabled={locked} onClick={() => life(-5)} aria-label="Lose 5 life">−5</Button>
          <Button disabled={locked} onClick={() => life(-1)} aria-label="Lose 1 life"><Minus /></Button>
          <output className="num">{player.life}</output>
          <Button disabled={locked} onClick={() => life(1)} aria-label="Gain 1 life"><Plus /></Button>
          <Button disabled={locked} onClick={() => life(5)} aria-label="Gain 5 life">+5</Button>
        </div>
        {seat === me && <div className="row wrap"><Button onClick={() => void act({ type: "untapAll" })}><RotateCw />Untap everything</Button><Button onClick={() => table.set({ dialog: { kind: "tokens" } })}><CopyPlus />Create a token</Button></div>}
        <Stepper label={`Poison, ${view.rules.poison} loses`} value={player.poison} min={0} disabled={locked} onChange={(delta) => void act({ type: "poison", seat, delta })} />
        {commanders.size > 0 && view.rules.commanderDamage > 0 && (
          <section>
            <h3>Commander damage, {view.rules.commanderDamage} loses</h3>
            {[...commanders].map((key) => { const [owner, ...rest] = key.split(":"); return <Stepper key={key} label={`${rest.join(":")} (${view.players[Number(owner)]?.name ?? ""})`} value={player.commanderDamage[key] ?? 0} min={0} disabled={locked} onChange={(delta) => void act({ type: "commanderDamage", seat, key, delta })} />; })}
          </section>
        )}
        <section>
          <h3>Counters</h3>
          {counters.map((counter) => <Stepper key={counter} label={counter} value={player.counters[counter] ?? 0} min={0} disabled={locked} onChange={(delta) => void act({ type: "playerCounter", seat, name: counter, delta })} />)}
          {!locked && (
            <form className="row" onSubmit={(event) => { event.preventDefault(); if (name.trim()) void act({ type: "playerCounter", seat, name: name.trim(), delta: 1 }); setName(""); }}>
              <input className="input" list={list} value={name} maxLength={40} placeholder="Another counter" aria-label="Counter name" onChange={(event) => setName(event.target.value)} />
              <datalist id={list}>{["Rad", "Ticket", "Storm count", "City's blessing", "Monarch", "Initiative"].map((counter) => <option key={counter} value={counter} />)}</datalist>
              <Button type="submit" disabled={!name.trim()}><Plus />Add</Button>
            </form>
          )}
        </section>
        {seat === me && (
          <section>
            <h3>Mana pool</h3>
            <div className="tb-manaset">
              {MANA_KINDS.map((kind) => <button key={kind} type="button" className="num" aria-label={`Add ${MANA_NAMES[kind].toLowerCase()} mana, ${player.mana[kind]} now`} onClick={() => void act({ type: "mana", color: kind, delta: 1 })}><Mana cost={`{${kind}}`} />{player.mana[kind]}</button>)}
              <Button variant="ghost" disabled={!poolSize(view, seat)} onClick={() => void act({ type: "emptyMana" })}>Empty</Button>
            </div>
          </section>
        )}
      </div>
    </Dialog>
  );
}
