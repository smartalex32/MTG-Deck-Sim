import { ListTree, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { ROLES } from "../../cards/classify.ts";
import { setCategories } from "../../deck/model.ts";
import { Button, Dialog, IconButton } from "../../ui/index.tsx";
import { useBuilder } from "./context.ts";
import { sameName, withCategory } from "./edits.ts";

/** The first category is the one a card is shown under. */
export function CategoryEditor({ value, onChange }: { value: readonly string[]; onChange: (categories: readonly string[]) => void }) {
  const { deck } = useBuilder();
  const [text, setText] = useState("");
  const listId = useId();
  const has = (name: string) => value.some((own) => sameName(own, name));
  const known = [...deck.categories.map((category) => category.name), ...ROLES.filter((role) => !deck.categories.some((category) => sameName(category.name, role)))].filter((name) => !has(name));
  const add = (name: string) => {
    setText("");
    if (name.trim() && !has(name.trim())) onChange(withCategory(value, known.find((own) => sameName(own, name.trim())) ?? name.trim()));
  };
  return (
    <div className="db-cats">
      {value.length > 0 && <ul>{value.map((name, index) => (
        <li key={name}>
          <button type="button" disabled={index === 0} title={index ? `Show under ${name}` : undefined} onClick={() => onChange([name, ...value.filter((own) => own !== name)])}><span className="truncate">{name}</span>{index === 0 && value.length > 1 && <span className="muted">main</span>}</button>
          <IconButton label={`Remove from ${name}`} onClick={() => onChange(value.filter((own) => own !== name))}><X /></IconButton>
        </li>))}</ul>}
      <form className="row" onSubmit={(event) => { event.preventDefault(); add(text); }}>
        <input className="input" list={listId} aria-label="Add a category" placeholder={value.length ? "Add another category" : "Add a category"} maxLength={60} value={text}
          onChange={(event) => { const next = event.target.value; const picked = !("inputType" in event.nativeEvent) || (event.nativeEvent as InputEvent).inputType === "insertReplacementText"; if (picked && known.includes(next)) add(next); else setText(next); }} />
        <datalist id={listId}>{known.map((name) => <option key={name} value={name} />)}</datalist>
        <IconButton label="Add category" type="submit" variant={undefined} disabled={!text.trim()}><Plus /></IconButton>
      </form>
    </div>
  );
}

/** Sets the same categories on several cards. Starts from the ones they share. */
export function CategoryDialog({ ids, onClose }: { ids: readonly string[]; onClose: () => void }) {
  const { deck, actions } = useBuilder();
  const entries = deck.entries.filter((entry) => ids.includes(entry.id));
  const shared = (entries[0]?.categories ?? []).filter((name) => entries.every((entry) => entry.categories.some((own) => sameName(own, name))));
  const [value, setValue] = useState<readonly string[]>(shared);
  const save = () => {
    onClose();
    actions.edit((current) => current.entries.filter((entry) => ids.includes(entry.id)).reduce((next, entry) => {
      const kept = entry.categories.filter((name) => !shared.some((own) => sameName(own, name)));
      return setCategories(next, entry.id, [...value, ...kept]);
    }, current));
  };
  return (
    <Dialog title={entries.length === 1 ? `Categories for ${entries[0].name}` : `Categories for ${entries.length} cards`} width={440} onClose={onClose} footer={<Button variant="primary" onClick={save}>Save categories</Button>}>
      <CategoryEditor value={value} onChange={setValue} />
    </Dialog>
  );
}

export function NewCategoryDialog({ onAdd, onByRole, onClose }: { onAdd: (name: string, target?: number) => void; onByRole: () => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  return (
    <Dialog title="New category" width={420} onClose={onClose}>
      <form className="db-form" onSubmit={(event) => { event.preventDefault(); if (name.trim()) { onAdd(name.trim(), Math.trunc(Number(target)) || undefined); onClose(); } }}>
        <label className="field"><span>Name</span><input className="input" autoFocus maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="field"><span>Target, if you want one</span><input className="input" type="number" min={1} max={250} placeholder="10" value={target} onChange={(event) => setTarget(event.target.value)} /></label>
        <Button type="submit" variant="primary" disabled={!name.trim()}>Create category</Button>
      </form>
      <div className="db-by-role"><p className="small muted">Or let DeckLab make them. It sorts cards into ramp, card draw, removal and more by what they do.</p><Button onClick={onByRole}><ListTree />Categorize by role</Button></div>
    </Dialog>
  );
}
