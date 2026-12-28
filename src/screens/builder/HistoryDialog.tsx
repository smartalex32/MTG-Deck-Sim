import { useEffect, useState } from "react";
import { library, type DeckRevision } from "../../deck/library.ts";
import { countCards } from "../../deck/model.ts";
import type { Deck } from "../../deck/types.ts";
import { Button, Dialog } from "../../ui/index.tsx";
import { CompareView, DiffView } from "./DiffView.tsx";

export const when = (date: string) => new Date(date).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const revisionName = (revision: DeckRevision) => revision.label ?? when(revision.savedAt);

export function useRevisions(deckId: string) {
  const [revisions, setRevisions] = useState<readonly DeckRevision[] | null>(null);
  const load = () => library.flush().then(() => library.revisions(deckId)).then(setRevisions);
  useEffect(() => { void load(); }, [deckId]);
  return { revisions, reload: load };
}

export function HistoryDialog({ deck, onRestore, onClose }: { deck: Deck; onRestore: (revisionId: string) => void; onClose: () => void }) {
  const { revisions, reload } = useRevisions(deck.id);
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState("");
  const revision = revisions?.find((item) => item.id === picked);
  return (
    <Dialog title="History" width={820} className="db-history" onClose={onClose} footer={revision && <Button variant="primary" onClick={() => { onClose(); onRestore(revision.id); }}>Restore this version</Button>}>
      <form className="row" onSubmit={(event) => { event.preventDefault(); library.snapshot(deck.id, name); setName(""); void reload(); }}>
        <input className="input" aria-label="Name for this version" placeholder="Name the deck as it is now" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={!name.trim()}>Save version</Button>
      </form>
      <div className="db-history-cols">
        <ul className="db-versions" aria-busy={!revisions}>
          {revisions?.map((item) => (
            <li key={item.id}><button type="button" aria-pressed={item.id === picked} onClick={() => setPicked(item.id)}>
              <span className="truncate">{revisionName(item)}</span><span className="small muted num">{item.label && `${when(item.savedAt)}, `}{countCards(item.deck.entries)} cards</span></button></li>
          ))}
          {revisions && !revisions.length && <li className="muted">Versions appear here as you edit.</li>}
        </ul>
        <div>{revision ? <><h3 className="db-diff-title">Since this version</h3><DiffView from={revision.deck} to={deck} /></> : <p className="muted">Choose a version to see what changed since.</p>}</div>
      </div>
    </Dialog>
  );
}

export function CompareDialog({ deck, onClose }: { deck: Deck; onClose: () => void }) {
  const { revisions } = useRevisions(deck.id);
  const others = library.list().filter((item) => item.id !== deck.id);
  const [picked, setPicked] = useState(others[0] ? `deck:${others[0].id}` : "");
  const other = picked.startsWith("deck:") ? library.get(picked.slice(5)) : revisions?.find((item) => item.id === picked)?.deck;
  return (
    <Dialog title={`Compare ${deck.name}`} width={860} onClose={onClose}>
      <label className="field"><span>Compare with</span>
        <select className="input" value={picked} onChange={(event) => setPicked(event.target.value)}>
          {!picked && <option value="">Choose a deck or version</option>}
          {others.length > 0 && <optgroup label="Decks">{others.map((item) => <option key={item.id} value={`deck:${item.id}`}>{item.name}</option>)}</optgroup>}
          {revisions && revisions.length > 0 && <optgroup label="Earlier versions">{revisions.map((item) => <option key={item.id} value={item.id}>{revisionName(item)}</option>)}</optgroup>}
        </select></label>
      <div className="db-compare">{other ? (picked.startsWith("deck:") ? <CompareView deck={deck} other={other} /> : <DiffView from={other} to={deck} />) : <p className="muted">There is nothing to compare with yet.</p>}</div>
    </Dialog>
  );
}
