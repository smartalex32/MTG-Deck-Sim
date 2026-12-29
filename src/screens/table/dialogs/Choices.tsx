// Small questions: a number, a text, a card side, some cards, a confirmation.
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import type { CardId } from "../../../game/types.ts";
import { isLandFace } from "../../../game/text.ts";
import { Button, CardImage, Dialog, IconButton, Mana, RulesText } from "../../../ui/index.tsx";
import { onePicture, pictured, readableFace } from "../faces.ts";
import { useTableApi, type DialogState } from "../useTable.ts";

type Of<K extends DialogState["kind"]> = Extract<DialogState, { kind: K }>;

export function Stepper({ label, value, onChange, min, disabled }: { label: string; value: number; onChange: (delta: number) => void; min?: number; disabled?: boolean }) {
  return (
    <div className="tb-stepper" role="group" aria-label={label}>
      <span className="truncate">{label}</span>
      <IconButton label={`Less ${label}`} variant={undefined} disabled={disabled || (min !== undefined && value <= min)} onClick={() => onChange(-1)}><Minus /></IconButton>
      <output className="num">{value}</output>
      <IconButton label={`More ${label}`} variant={undefined} disabled={disabled} onClick={() => onChange(1)}><Plus /></IconButton>
    </div>
  );
}

export function NumberDialog({ state, onClose }: { state: Of<"number">; onClose: () => void }) {
  const [n, setN] = useState(state.start);
  const done = () => { onClose(); state.run(n); };
  const clamp = (value: number) => Math.max(state.min, Math.min(state.max, Math.floor(value) || 0));
  return (
    <Dialog title={state.title} onClose={onClose} width={380} footer={<Button variant="primary" onClick={done}>{state.label(n)}</Button>}>
      <form className="tb-number" onSubmit={(event) => { event.preventDefault(); done(); }}>
        <IconButton label="One less" variant={undefined} disabled={n <= state.min} onClick={() => setN(clamp(n - 1))}><Minus /></IconButton>
        <input className="input num" type="number" inputMode="numeric" data-autofocus aria-label={state.title} min={state.min} max={state.max} value={n} onFocus={(event) => event.target.select()} onChange={(event) => setN(clamp(Number(event.target.value)))} />
        <IconButton label="One more" variant={undefined} disabled={n >= state.max} onClick={() => setN(clamp(n + 1))}><Plus /></IconButton>
      </form>
      {state.note && <p className="muted small tb-center">{state.note}</p>}
    </Dialog>
  );
}

export function TextDialog({ state, onClose }: { state: Of<"text">; onClose: () => void }) {
  const [text, setText] = useState(state.value);
  const done = () => { onClose(); state.run(text.trim()); };
  return (
    <Dialog title={state.title} onClose={onClose} width={420} footer={<Button variant="primary" onClick={done}>{state.label}</Button>}>
      <form onSubmit={(event) => { event.preventDefault(); done(); }}><input className="input" data-autofocus aria-label={state.title} maxLength={200} value={text} placeholder={state.placeholder} onChange={(event) => setText(event.target.value)} /></form>
    </Dialog>
  );
}

export function ConfirmDialog({ state, onClose }: { state: Of<"confirm">; onClose: () => void }) {
  return (
    <Dialog title={state.title} onClose={onClose} width={440} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{state.alt && <Button onClick={state.alt.run}>{state.alt.label}</Button>}<Button variant={state.safe ? "primary" : "danger"} onClick={() => { onClose(); state.run(); }}><RulesText text={state.label} /></Button></>}>
      {state.body.split("\n").map((line, i) => <p key={i} className="muted"><RulesText text={line} /></p>)}
    </Dialog>
  );
}

export function FaceDialog({ state, onClose }: { state: Of<"face">; onClose: () => void }) {
  const { view } = useTableApi();
  const card = view.cards[state.card];
  const def = card?.defId ? view.defs[card.defId] : undefined;
  if (!def) return null;
  const together = onePicture(def);
  return (
    <Dialog title={together ? `Cast ${def.name}` : "Choose a side"} onClose={onClose} width={together ? 420 : 560}>
      {together && <div className="tb-faceone"><CardImage face={def.faces[0]} eager /></div>}
      <div className={together ? "tb-facelist" : "tb-faces"}>
        {state.faces.map((index, at) => {
          const face = def.faces[index];
          return (
            <button key={index} type="button" className="tb-face" data-autofocus={at === 0 || undefined} onClick={() => state.pick(index)}>
              {!together && <CardImage face={pictured(def, index)} eager />}
              <span><strong>{isLandFace(face) ? "Play" : "Cast"} {face.name}</strong><Mana cost={face.manaCost} /></span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

export function PickDialog({ state, onClose }: { state: Of<"pick">; onClose: () => void }) {
  const { view } = useTableApi();
  const [picked, setPicked] = useState<readonly CardId[]>([]);
  const toggle = (id: CardId) => setPicked((now) => (now.includes(id) ? now.filter((other) => other !== id) : now.length < state.count ? [...now, id] : [...now.slice(1), id]));
  return (
    <Dialog title={state.title} onClose={onClose} width={860} footer={
      <>
        {state.skip && <Button variant="ghost" onClick={() => { onClose(); state.skip!.run(); }}>{state.skip.label}</Button>}
        <Button variant="primary" disabled={picked.length < (state.min ?? state.count)} onClick={() => { onClose(); state.run([...picked]); }}>{state.label}</Button>
      </>}>
      <div className="tb-cardgrid">
        {state.cards.map((id) => view.cards[id] && <button key={id} type="button" className={`tb-pick ${picked.includes(id) ? "on" : ""}`} aria-pressed={picked.includes(id)} onClick={() => toggle(id)}><CardImage face={readableFace(view, view.cards[id])} eager /></button>)}
      </div>
    </Dialog>
  );
}
