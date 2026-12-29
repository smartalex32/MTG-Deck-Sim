// One card with everything you can do to it.
import { Copy, Eye, EyeOff, FlipHorizontal2, Ghost, Link2, Link2Off, MapPin, Plus, RotateCw, StickyNote, X } from "lucide-react";
import { useId, useState } from "react";
import { COUNTER_NAMES } from "../../../game/counter-names.ts";
import { faceOf, defOf, publicName } from "../../../game/table.ts";
import { effectivePT, isType } from "../../../game/text.ts";
import type { CardId } from "../../../game/types.ts";
import { Button, CardImage, Dialog, IconButton, Mana, RulesText } from "../../../ui/index.tsx";
import { counterArt } from "../counters.ts";
import { pictured, readableFace } from "../faces.ts";
import { attachTo, moveEntries } from "../menus.tsx";
import { abilitiesOf, useTableApi } from "../useTable.ts";
import { Stepper } from "./Choices.tsx";

const KEYWORDS = ["Flying", "First strike", "Deathtouch", "Hexproof", "Lifelink", "Menace", "Reach", "Trample", "Vigilance"];

function Counters({ id }: { id: CardId }) {
  const { view, act } = useTableApi();
  const [name, setName] = useState("");
  const list = useId();
  const card = view.cards[id];
  const change = (counter: string, delta: number) => void act({ type: "counters", card: id, name: counter, delta });
  const steady = ["+1/+1", ...Object.keys(card.counters).filter((counter) => counter !== "+1/+1" && !KEYWORDS.includes(counter))];
  return (
    <section>
      <h3>Counters</h3>
      {steady.map((counter) => <Stepper key={counter} label={counter} value={card.counters[counter] ?? 0} min={0} onChange={(delta) => change(counter, delta)} />)}
      <div className="tb-keywords">
        {KEYWORDS.map((keyword) => {
          const on = (card.counters[keyword] ?? 0) > 0;
          return <button key={keyword} type="button" aria-pressed={on} aria-label={`${keyword} counter`} onClick={() => change(keyword, on ? -card.counters[keyword] : 1)}><img src={counterArt(keyword)} alt="" />{keyword}</button>;
        })}
      </div>
      <form className="row" onSubmit={(event) => { event.preventDefault(); if (name.trim()) change(name.trim(), 1); setName(""); }}>
        <input className="input" list={list} value={name} maxLength={40} placeholder="Another counter" aria-label="Counter name" onChange={(event) => setName(event.target.value)} />
        <datalist id={list}>{COUNTER_NAMES.map((counter) => <option key={counter} value={counter} />)}</datalist>
        <Button type="submit" disabled={!name.trim()}><Plus />Add</Button>
      </form>
    </section>
  );
}

function Stats({ id }: { id: CardId }) {
  const { view, act } = useTableApi();
  const card = view.cards[id];
  const pt = effectivePT(view, card);
  const pump = (power: number, toughness: number) => void act({ type: "pump", card: id, power, toughness });
  return (
    <section>
      <h3>{pt ? <>Power and toughness <span className="num">{pt.power ?? "*"}/{pt.toughness ?? "*"}</span></> : "Power and toughness"}</h3>
      <p className="muted small tb-until">Until end of turn</p>
      <div className="row wrap">
        <Button onClick={() => pump(1, 1)}>+1/+1</Button><Button onClick={() => pump(1, 0)}>+1/+0</Button><Button onClick={() => pump(0, 1)}>+0/+1</Button><Button onClick={() => pump(-1, -1)}>−1/−1</Button>
        {(card.pumpP !== 0 || card.pumpT !== 0) && <Button variant="ghost" onClick={() => pump(-card.pumpP, -card.pumpT)}>Reset</Button>}
      </div>
      {(pt || isType(view, card, "planeswalker") || isType(view, card, "battle")) && <Stepper label="Damage" value={card.damage} min={isType(view, card, "creature") ? 0 : undefined} onChange={(amount) => void act({ type: "damageCard", card: id, amount })} />}
    </section>
  );
}

export function CardSheet({ id, onClose }: { id: CardId; onClose: () => void }) {
  const table = useTableApi();
  const { view, me, act, set, room } = table;
  const [side, setSide] = useState<number | null>(null);
  const card = view.cards[id];
  if (!card) return null;
  const def = defOf(view, card);
  const face = side !== null && def ? pictured(def, side) : readableFace(view, card);
  const onTable = card.zone === "battlefield";
  const then = (run: () => void) => () => { onClose(); run(); };
  const abilities = card.controller === me || card.owner === me ? abilitiesOf(view, id) : [];
  const attachments = Object.values(view.cards).filter((other) => other.attachedTo === id);
  const name = def && card.faceDown ? `${def.name} (face down)` : def ? faceOf(view, card).name : "Face-down card";
  const nth = () => set({ dialog: { kind: "number", title: "Put into the library", note: "Counted from the top", min: 1, max: 99, start: 2, label: (n) => `Put it ${ordinal(n)} from the top`, run: (n) => void act({ type: "move", cards: [id], to: "library", position: n - 1 }) } });
  return (
    <Dialog title={name} onClose={onClose} width={820} className="tb-sheet">
      <div className="tb-sheet-grid">
        <div className="tb-sheet-card">
          <CardImage face={face} back={!face} eager />
          {def && def.faces.length > 1 && def.faces[1].image && <Button variant="ghost" onClick={() => setSide(((side ?? card.face) + 1) % def.faces.length)}><FlipHorizontal2 />Other side</Button>}
        </div>
        <div className="tb-sheet-body">
          {face && (
            <div className="tb-oracle">
              <p className="row"><span>{face.typeLine}</span><span className="spacer" /><Mana cost={face.manaCost} /></p>
              {face.oracleText.split("\n").map((line, i) => <p key={i}><RulesText text={line} /></p>)}
            </div>
          )}
          {onTable && card.chosenType && <p className="tb-noteline">Chosen type · {card.chosenType}</p>}
          {card.note && <p className="tb-noteline"><StickyNote />{card.note}</p>}
          {onTable && card.controller !== card.owner && <p className="muted small">Owned by {view.players[card.owner].name}</p>}
          {me !== null && (
            <>
              {abilities.length > 0 && <section><h3>Abilities</h3><div className="tb-abilities">{abilities.map((text) => <button key={text} type="button" onClick={() => table.activate(id, text)}><RulesText text={text} /></button>)}</div></section>}
              {(card.zone === "hand" || card.zone === "command") && card.owner === me && <div className="row wrap"><Button onClick={() => table.play(id)}>Play</Button><Button variant="ghost" onClick={() => table.play(id, { free: true })}>Cast without paying</Button></div>}
              {onTable && <><Counters id={id} /><Stats id={id} /></>}
              {onTable && (
                <section>
                  <h3>Actions</h3>
                  <div className="tb-actionsgrid">
                    <Button onClick={() => void act({ type: "tap", cards: [id], tapped: !card.tapped })}><RotateCw />{card.tapped ? "Untap" : "Tap"}</Button>
                    <Button onClick={then(() => attachTo(table, id))}><Link2 />Attach</Button>
                    {card.attachedTo && <Button onClick={() => void act({ type: "attach", card: id, to: null })}><Link2Off />Detach</Button>}
                    {def && def.faces.length > 1 && <Button onClick={() => void act({ type: "flip", card: id })}><FlipHorizontal2 />Turn over</Button>}
                    <Button onClick={() => void act({ type: "flip", card: id, faceDown: !card.faceDown })}>{card.faceDown ? <Eye /> : <EyeOff />}{card.faceDown ? "Face up" : "Face down"}</Button>
                    <Button onClick={() => void act({ type: "phase", card: id, out: !card.phasedOut })}><Ghost />{card.phasedOut ? "Phase in" : "Phase out"}</Button>
                    <Button onClick={() => void act({ type: "copyCard", card: id, count: 1 })}><Copy />Copy</Button>
                    <Button onClick={() => set({ dialog: { kind: "text", title: `Note on ${publicName(view, card)}`, value: card.note, placeholder: "Chosen color: blue", label: "Save note", run: (text) => void act({ type: "note", card: id, text }) } })}><StickyNote />Note</Button>
                    <Button onClick={() => room.ping({ kind: "card", id })}><MapPin />Ping</Button>
                  </div>
                  {view.players.length > 1 && (
                    <label className="tb-give"><span>Controlled by</span>
                      <select className="input" value={card.controller} onChange={(event) => void act({ type: "giveControl", card: id, to: Number(event.target.value) })}>{view.players.filter((player) => !player.eliminated || player.seat === card.controller).map((player) => <option key={player.seat} value={player.seat}>{player.name}</option>)}</select>
                    </label>
                  )}
                </section>
              )}
              {attachments.length > 0 && <section><h3>Attached</h3>{attachments.map((other) => <p key={other.id} className="row"><span className="truncate">{publicName(view, other)}</span><span className="spacer" /><IconButton label={`Detach ${publicName(view, other)}`} onClick={() => void act({ type: "attach", card: other.id, to: null })}><X /></IconButton></p>)}</section>}
              {card.zone !== "stack" && (
                <section>
                  <h3>Move to</h3>
                  <div className="tb-actionsgrid">
                    {moveEntries(table, [id]).map((entry) => entry && entry !== "separator" && "onSelect" in entry && <Button key={String(entry.label)} onClick={then(entry.onSelect)}>{entry.icon}{entry.label}</Button>)}
                    <Button onClick={nth}>Nth from top</Button>
                    {card.zone === "hand" && <Button onClick={then(() => void act({ type: "reveal", cards: [id], to: "all" }))}><Eye />Reveal</Button>}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
