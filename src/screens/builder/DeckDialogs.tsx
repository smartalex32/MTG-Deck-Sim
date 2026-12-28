import { useRef, useState } from "react";
import { cardStore } from "../../cards/store.ts";
import { library } from "../../deck/library.ts";
import { mergeDecks } from "../../deck/merge.ts";
import { deckToText, replaceFromText } from "../../deck/text-edit.ts";
import type { Deck } from "../../deck/types.ts";
import { Button, CardImage, Dialog } from "../../ui/index.tsx";
import type { Edit } from "./useDeckEditor.ts";

export function DetailsDialog({ deck, edit, onClose }: { deck: Deck; edit: Edit; onClose: () => void }) {
  const [opened] = useState(deck);
  const [draft, setDraft] = useState({ name: deck.name, description: deck.description, folder: deck.folder, tags: deck.tags.join(", "), coverEntryId: deck.coverEntryId });
  const folders = [...new Set(library.list().map((item) => item.folder).filter(Boolean))];
  const options = deck.entries.filter((entry) => cardStore.lookup(entry)?.faces[0].art).sort((a, b) => Number(b.board === "commander") - Number(a.board === "commander") || a.name.localeCompare(b.name));
  const cover = options.find((entry) => entry.id === draft.coverEntryId) ?? options[0];
  const save = () => {
    edit((current) => mergeDecks(opened, { ...opened, ...draft, name: draft.name.trim() || opened.name, folder: draft.folder.trim(), tags: draft.tags.split(",").map((tag) => tag.trim()).filter((tag, index, all) => tag && all.indexOf(tag) === index) }, current));
    onClose();
  };
  return (
    <Dialog title="Deck details" width={760} className="db-details" onClose={onClose} footer={<Button variant="primary" onClick={save}>Save details</Button>}>
      <div className="db-details-cover">
        <CardImage face={cover && cardStore.lookup(cover)?.faces[0]} />
        <label className="field"><span>Cover</span><select className="input" disabled={!options.length} value={draft.coverEntryId ?? ""} onChange={(event) => setDraft({ ...draft, coverEntryId: event.target.value || null })}><option value="">Commander</option>{options.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      </div>
      <div className="db-form">
        <label className="field"><span>Name</span><input className="input" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label className="field"><span>Folder</span><input className="input" list="db-folders" value={draft.folder} onChange={(event) => setDraft({ ...draft, folder: event.target.value })} /><datalist id="db-folders">{folders.map((folder) => <option key={folder} value={folder} />)}</datalist></label>
        <label className="field"><span>Tags</span><input className="input" placeholder="tokens, budget" value={draft.tags} onChange={(event) => setDraft({ ...draft, tags: event.target.value })} /></label>
        <label className="field"><span>Description</span><textarea className="input" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
      </div>
    </Dialog>
  );
}

export function TextEditDialog({ deck, edit, onClose }: { deck: Deck; edit: Edit; onClose: () => void }) {
  const [opened] = useState(deck);
  const [text, setText] = useState(() => deckToText(deck));
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const abort = useRef<AbortController | null>(null);
  const close = () => { abort.current?.abort(); onClose(); };
  const apply = async () => {
    abort.current = new AbortController();
    setState("busy");
    try {
      const next = await replaceFromText(opened, text, cardStore, abort.current.signal);
      edit((current) => mergeDecks(opened, next, current), "Deck updated from text");
      onClose();
    } catch {
      if (!abort.current.signal.aborted) setState("failed");
    }
  };
  return (
    <Dialog title="Edit as text" width={680} className="db-export" onClose={close} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={state === "busy"} onClick={apply}>{state === "busy" ? "Finding cards" : "Apply changes"}</Button></>}>
      <p className="small muted">Printings, categories and notes stay with cards you keep.</p>
      <textarea className="input" aria-label="Decklist" spellCheck={false} disabled={state === "busy"} value={text} onChange={(event) => setText(event.target.value)} />
      {state === "failed" && <p className="db-warn" role="alert">The changes couldn't be applied. Try again.</p>}
    </Dialog>
  );
}
