import { FileUp, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { navigate } from "../../../app/router.ts";
import { nameKey } from "../../../cards/names.ts";
import { cardStore } from "../../../cards/store.ts";
import { buildDeck, type BuildResult, type ParsedDeck } from "../../../deck/import.ts";
import { library } from "../../../deck/library.ts";
import type { Deck } from "../../../deck/types.ts";
import { Button, Dialog, IconButton, toast } from "../../../ui/index.tsx";
import { ImportReview } from "./ImportReview.tsx";
import { describe, FILE_TYPES, fitsField, readFiles, readSources, type Source } from "./sources.ts";
import "./import.css";

/** What to import. It starts at once and stops only when it can't be read. */
export interface ImportSeed { readonly text?: string; readonly files?: readonly File[] }

interface Props {
  seed?: ImportSeed;
  /** Import into this deck instead of making a new one. */
  into?: Deck;
  /** Without `into`: called with the first saved deck instead of opening it. */
  onImport?: (deck: Deck) => void;
  onClose: () => void;
}

type Stage = { at: "input" } | { at: "work"; decks: readonly ParsedDeck[] } | { at: "review"; results: readonly BuildResult[] };

export function ImportDialog({ seed, into, onImport, onClose }: Props) {
  const [text, setText] = useState(seed?.text ?? "");
  const [files, setFiles] = useState<readonly Source[]>([]);
  const [fileName, setFileName] = useState("");
  const [help, setHelp] = useState<{ steps: readonly string[]; site: string; detail?: string } | { message: string } | null>(null);
  const [stage, setStage] = useState<Stage>(() => (seed?.files || describe(seed?.text ?? "")?.ok ? { at: "work", decks: [] } : { at: "input" }));
  const [over, setOver] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const deferred = useDeferredValue(text);
  const found = useMemo(() => describe(deferred), [deferred]);

  const addFiles = async (list: readonly File[]) => {
    if (!list.length) return;
    const read = await readFiles(list).catch(() => null);
    if (!read) { setHelp({ message: "That file couldn't be read." }); return; }
    setHelp(null);
    if (read.length === 1 && !files.length && fitsField(read[0])) { setText(read[0].text); setFileName(read[0].name); }
    else setFiles((old) => [...old, ...read]);
    return read;
  };
  useEffect(() => {
    let live = true;
    field.current?.focus();
    if (seed?.files) void addFiles(seed.files).then((read) => { if (live) { if (read) void start(read); else setStage({ at: "input" }); } });
    else if (stage.at === "work") void start();
    return () => { live = false; abort.current?.abort(); };
  }, []);

  const start = async (sources: readonly Source[] = [...(text.trim() ? [{ name: fileName, text }] : []), ...files]) => {
    const controller = new AbortController();
    abort.current = controller;
    setHelp(null);
    setStage({ at: "work", decks: [] });
    try {
      const read = await readSources(sources, controller.signal);
      if (!("decks" in read)) {
        setHelp(read);
        if ("steps" in read) setText("");
        setStage({ at: "input" });
        return;
      }
      setStage({ at: "work", decks: read.decks });
      const results: BuildResult[] = [];
      for (const parsed of read.decks) {
        results.push(await buildDeck(parsed, cardStore, { signal: controller.signal, ...(into && { format: into.format }) }));
        controller.signal.throwIfAborted();
      }
      setStage({ at: "review", results });
    } catch (error) {
      if (controller.signal.aborted) return;
      setStage({ at: "input" });
      setHelp({ message: error instanceof Error ? error.message : "The import stopped. Try again." });
    }
  };
  const cancel = () => { abort.current?.abort(); setStage({ at: "input" }); };

  const finish = (decks: readonly Deck[]) => {
    onClose();
    if (into) return onImport?.(decks[0]);
    const saved = decks.map((deck) => library.save(deck));
    void library.requestPersistence();
    if (onImport) return onImport(saved[0]);
    if (saved.length === 1) navigate({ name: "deck", id: saved[0].id });
    else toast(`Added ${saved.length} decks`, { action: { label: "Undo", run: () => saved.forEach((deck) => library.remove(deck.id)) } });
  };

  if (stage.at === "review") return <ImportReview results={stage.results} into={into} picking={!into && !!onImport} onBack={() => setStage({ at: "input" })} onDone={finish} onClose={onClose} />;

  const working = stage.at === "work";
  const drop = {
    onDragOver: (event: DragEvent) => { event.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setOver(false);
      if (event.dataTransfer.files.length) void addFiles([...event.dataTransfer.files]);
      else setText(event.dataTransfer.getData("text"));
    },
  };
  return (
    <Dialog title={into ? `Import into ${into.name}` : "Import a deck"} width={680} onClose={onClose} footer={working
      ? <Button onClick={cancel}>Cancel</Button>
      : <><Button onClick={() => picker.current?.click()}><FileUp />Choose files</Button><span className="spacer" /><Button variant="primary" disabled={!files.length && !found?.ok} onClick={() => void start()}>Import</Button></>}>
      <input ref={picker} type="file" hidden multiple accept={FILE_TYPES} onChange={(event) => { void addFiles([...event.target.files!]); event.target.value = ""; }} />
      {working ? <Progress decks={stage.decks} /> : (
        <div className="im-input" {...drop}>
          {help && ("steps" in help
            ? <div className="im-steps"><p><strong>{help.site} decks need to be pasted.</strong>{help.detail && <span className="muted"> {help.detail}</span>}</p><ol>{help.steps.map((step) => <li key={step}>{step}</li>)}</ol></div>
            : <p className="im-bad" role="alert">{help.message}</p>)}
          <textarea ref={field} className="input im-field" data-over={over || undefined} aria-label="Decklist or deck link" spellCheck={false}
            placeholder={"Paste a decklist or a deck link, or drop files here\n\n1 Sol Ring\n1 Arcane Signet\n1 Command Tower"} value={text}
            onChange={(event) => { setText(event.target.value); setFileName(""); }}
            onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && found?.ok) void start(); }} />
          {files.length > 0 && <ul className="im-files">{files.map((file, index) => (
            <li key={index}><span className="truncate">{file.name}</span><span className="small muted truncate">{describe(file.text)?.text ?? "Empty file"}</span>
              <IconButton label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((_, at) => at !== index))}><X /></IconButton></li>))}</ul>}
          <p className={`small im-found ${found && !found.ok ? "im-warn" : "muted"}`} role="status">{found?.text ?? (files.length ? "" : "Text, CSV, Arena, MTGO, Forge, Cockatrice and DeckLab files")}</p>
        </div>
      )}
    </Dialog>
  );
}

function Progress({ decks }: { decks: readonly ParsedDeck[] }) {
  useSyncExternalStore(cardStore.subscribe, cardStore.version);
  const names = useMemo(() => [...new Set(decks.flatMap((deck) => deck.decks ? deck.decks.flatMap((saved) => saved.entries.map((entry) => entry.name)) : deck.lines.filter((line) => !line.error).map((line) => line.name)).map(nameKey))], [decks]);
  const done = names.filter((name) => cardStore.getByName(name)).length;
  return (
    <div className="im-progress" role="status">
      <p>{names.length ? <>Finding cards <span className="num muted">{done} of {names.length}</span></> : "Reading the deck"}</p>
      <progress max={names.length || undefined} value={names.length ? done : undefined} aria-label="Cards found" />
    </div>
  );
}
