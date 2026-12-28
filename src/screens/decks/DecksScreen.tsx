import { ChevronDown, Import, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { cardStore } from "../../cards/store.ts";
import { COLORS, type Color } from "../../cards/types.ts";
import { FORMATS } from "../../deck/formats.ts";
import { library } from "../../deck/library.ts";
import type { Deck, FormatId } from "../../deck/types.ts";
import { Button, Dialog, Mana, MenuButton, toast } from "../../ui/index.tsx";
import { ExportDialog } from "../builder/ExportDialog.tsx";
import { ImportDialog, type ImportSeed } from "../shared/import/ImportDialog.tsx";
import { coverEntry, DeckCover, deckColors } from "./DeckCover.tsx";
import { FirstRun } from "./FirstRun.tsx";
import { StarterGrid } from "./StarterGrid.tsx";
import { newDeck } from "./starters.ts";
import "./decks.css";

const SORTS = { edited: "Last edited", name: "Name", created: "Newest" } as const;
const COLOR_NAMES = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" } as const;

export function DecksScreen() {
  useSyncExternalStore(library.subscribe, library.version);
  useSyncExternalStore(cardStore.subscribe, cardStore.version);
  const [ready, setReady] = useState(false);
  const [seed, setSeed] = useState<ImportSeed | null>(null);
  const [exporting, setExporting] = useState<Deck | null>(null);
  const [moving, setMoving] = useState<Deck | null>(null);
  const decks = library.list();
  useEffect(() => { void Promise.all([library.ready, cardStore.ready]).then(() => setReady(true)); }, []);
  useEffect(() => {
    if (ready) void cardStore.ensure(decks.flatMap((deck) => [coverEntry(deck), ...deck.entries.filter((entry) => entry.board === "commander")].flatMap((entry) => entry?.printingId ?? [])));
  }, [ready, decks]);
  const over = usePageImport(setSeed, seed === null && exporting === null && moving === null);

  if (!ready && !decks.length) return <div className="page" aria-busy="true"><div className="page-head"><h1>Decks</h1></div></div>;
  return (
    <>
      {decks.length ? <Gallery decks={decks} onImport={() => setSeed({})} onExport={setExporting} onMove={setMoving} /> : <FirstRun onImport={setSeed} />}
      {over && <div className="dk-over"><strong>Drop to import</strong></div>}
      {seed && <ImportDialog seed={seed} onClose={() => setSeed(null)} />}
      {exporting && <ExportDialog deck={exporting} onClose={() => setExporting(null)} />}
      {moving && <FolderDialog deck={moving} onClose={() => setMoving(null)} />}
    </>
  );
}

/** Files dropped or text pasted anywhere on the page open the import. */
function usePageImport(onImport: (seed: ImportSeed) => void, active: boolean): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!active) return;
    let depth = 0;
    const holds = (event: DragEvent) => event.dataTransfer?.types.some((type) => type === "Files" || type === "text/plain") ?? false;
    const enter = (event: DragEvent) => { if (holds(event)) { depth += 1; setOver(true); } };
    const leave = (event: DragEvent) => { if (holds(event) && (depth -= 1) <= 0) setOver(false); };
    const hover = (event: DragEvent) => { if (holds(event)) event.preventDefault(); };
    const drop = (event: DragEvent) => {
      depth = 0;
      setOver(false);
      if (!holds(event)) return;
      event.preventDefault();
      const files = [...event.dataTransfer!.files];
      const text = event.dataTransfer!.getData("text");
      if (files.length) onImport({ files });
      else if (text.trim()) onImport({ text });
    };
    const paste = (event: ClipboardEvent) => {
      if ((event.target as Element | null)?.closest?.("input, textarea")) return;
      const files = [...(event.clipboardData?.files ?? [])];
      const text = event.clipboardData?.getData("text") ?? "";
      if (!files.length && !text.trim()) return;
      // The dialog focuses its field at once, and the browser would then paste the text there a second time.
      event.preventDefault();
      onImport(files.length ? { files } : { text });
    };
    const events = { dragenter: enter, dragleave: leave, dragover: hover, drop, paste } as Record<string, (event: never) => void>;
    for (const [name, listener] of Object.entries(events)) addEventListener(name, listener as EventListener);
    return () => { for (const [name, listener] of Object.entries(events)) removeEventListener(name, listener as EventListener); };
  }, [active]);
  return over;
}

function Gallery({ decks, onImport, onExport, onMove }: { decks: readonly Deck[]; onImport: () => void; onExport: (deck: Deck) => void; onMove: (deck: Deck) => void }) {
  const [text, setText] = useState("");
  const [folder, setFolder] = useState("");
  const [format, setFormat] = useState<FormatId | "">("");
  const [colors, setColors] = useState<readonly Color[]>([]);
  const [sort, setSort] = useState<keyof typeof SORTS>("edited");
  const version = cardStore.version();
  const folders = [...new Set(decks.map((deck) => deck.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const formats = [...new Set(decks.map((deck) => deck.format))];
  const inFolder = folders.includes(folder) ? folder : "";
  const shown = useMemo(() => {
    const words = text.toLowerCase().trim();
    const found = decks.filter((deck) =>
      (!inFolder || deck.folder === inFolder) && (!format || deck.format === format) &&
      (!words || [deck.name, deck.folder, ...deck.tags, ...deck.entries.filter((entry) => entry.board === "commander").map((entry) => entry.name)].some((value) => value.toLowerCase().includes(words))) &&
      (!colors.length || colors.every((color) => deckColors(deck).includes(color))));
    if (sort === "name") found.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "created") found.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return found;
  }, [decks, text, inFolder, format, colors, sort, version]);
  const reset = () => { setText(""); setFolder(""); setFormat(""); setColors([]); };
  return (
    <div className="page">
      <div className="page-head">
        <h1>Decks</h1>
        <MenuButton items={[
          { label: "Empty Commander deck", onSelect: () => newDeck("commander") }, { label: "Empty 60-card deck", onSelect: () => newDeck("casual") },
        ]}><Plus />New deck</MenuButton>
        <Button variant="primary" onClick={onImport}><Import />Import</Button>
      </div>
      {decks.length > 1 && (
        <div className="dk-tools">
          <div className="input-icon"><Search /><input className="input" type="search" aria-label="Search decks" placeholder="Search decks" value={text} onChange={(event) => setText(event.target.value)} /></div>
          {folders.length > 0 && <select className="input" aria-label="Folder" value={inFolder} onChange={(event) => setFolder(event.target.value)}><option value="">All folders</option>{folders.map((name) => <option key={name}>{name}</option>)}</select>}
          {formats.length > 1 && <select className="input" aria-label="Format" value={format} onChange={(event) => setFormat(event.target.value as FormatId | "")}><option value="">All formats</option>{formats.map((id) => <option key={id} value={id}>{FORMATS[id].name}</option>)}</select>}
          <div className="dk-colors" role="group" aria-label="Colors">{COLORS.map((color) => <button key={color} type="button" aria-pressed={colors.includes(color)} aria-label={COLOR_NAMES[color]} title={COLOR_NAMES[color]} onClick={() => setColors(colors.includes(color) ? colors.filter((item) => item !== color) : [...colors, color])}><Mana cost={`{${color}}`} /></button>)}</div>
          <select className="input dk-sort" aria-label="Sort decks" value={sort} onChange={(event) => setSort(event.target.value as keyof typeof SORTS)}>{Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        </div>
      )}
      {shown.length ? <ul className="dk-grid">{shown.map((deck) => <DeckCover key={deck.id} deck={deck} onExport={() => onExport(deck)} onMove={() => onMove(deck)} />)}</ul>
        : <div className="empty"><p>No deck matches.</p><Button onClick={reset}>Show all decks</Button></div>}
      <Starters />
    </div>
  );
}

const STARTERS_KEY = "decklab.starters-closed.v1";
function Starters() {
  const [open, setOpen] = useState(() => { try { return !localStorage.getItem(STARTERS_KEY); } catch { return true; } });
  const toggle = () => { setOpen(!open); try { if (open) localStorage.setItem(STARTERS_KEY, "1"); else localStorage.removeItem(STARTERS_KEY); } catch { /* only this visit */ } };
  return (
    <section className="dk-more-decks">
      <h2><button type="button" aria-expanded={open} onClick={toggle}><ChevronDown />Starter decks</button></h2>
      {open && <StarterGrid />}
    </section>
  );
}

function FolderDialog({ deck, onClose }: { deck: Deck; onClose: () => void }) {
  const [name, setName] = useState(deck.folder);
  const folders = [...new Set(library.list().map((item) => item.folder).filter(Boolean))].sort();
  const move = (folder: string) => {
    onClose();
    // The deck may have changed since this opened, in another tab or by a finished card lookup.
    const current = library.get(deck.id);
    if (!current) return toast(`${deck.name} was deleted.`, { tone: "bad" });
    library.save({ ...current, folder: folder.trim() });
    toast(folder.trim() ? `Moved to ${folder.trim()}` : "Taken out of its folder");
  };
  return (
    <Dialog title={`Move ${deck.name}`} width={420} onClose={onClose}>
      <form className="dk-folder" onSubmit={(event) => { event.preventDefault(); move(name); }}>
        <label className="field"><span>Folder</span><input className="input" list="dk-folders" autoFocus maxLength={60} placeholder="New or existing folder" value={name} onChange={(event) => setName(event.target.value)} /></label>
        <datalist id="dk-folders">{folders.map((folder) => <option key={folder} value={folder} />)}</datalist>
        <div className="row"><Button type="submit" variant="primary" disabled={!name.trim() || name.trim() === deck.folder}>Move</Button>{deck.folder && <Button onClick={() => move("")}>Take out of folder</Button>}</div>
      </form>
    </Dialog>
  );
}
