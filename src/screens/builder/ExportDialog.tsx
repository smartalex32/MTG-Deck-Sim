import { Copy, Download, Share } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { cardStore } from "../../cards/store.ts";
import { EXPORT_FORMATS, exportDeck, type ExportFormat } from "../../deck/export.ts";
import type { Deck } from "../../deck/types.ts";
import { Button, Dialog, Switch, toast } from "../../ui/index.tsx";
import "./builder.css";

const KEY = "decklab.export.v1";
const lastFormat = (): ExportFormat => { try { const saved = localStorage.getItem(KEY); return saved && saved in EXPORT_FORMATS ? (saved as ExportFormat) : "text"; } catch { return "text"; } };

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "deck" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string) {
  const done = await navigator.clipboard?.writeText(text).then(() => true, () => false);
  toast(done ? "Copied to the clipboard" : "The browser blocked copying. Select the text and copy it.", done ? {} : { tone: "bad" });
}

export function ExportDialog({ deck, onClose }: { deck: Deck; onClose: () => void }) {
  useSyncExternalStore(cardStore.subscribe, cardStore.version);
  const [format, setFormat] = useState(lastFormat);
  const [maybe, setMaybe] = useState(true);
  useEffect(() => { void cardStore.ensureDeck(deck); }, [deck]);
  const hasMaybe = deck.entries.some((entry) => entry.board === "maybe");
  const version = cardStore.version();
  const text = useMemo(() => exportDeck(deck, cardStore.lookup, format, { maybe }), [deck, format, maybe, version]);
  const { extension } = EXPORT_FORMATS[format];
  const choose = (next: ExportFormat) => { setFormat(next); try { localStorage.setItem(KEY, next); } catch { /* not remembered */ } };
  return (
    <Dialog title={`Export ${deck.name}`} width={820} className="db-export" onClose={onClose} footer={<>
      {hasMaybe && <Switch checked={maybe} onChange={setMaybe}>Include maybeboard</Switch>}
      <span className="spacer" />
      {"share" in navigator && <Button onClick={() => void navigator.share({ title: deck.name, text }).catch(() => { /* closed */ })}><Share />Share</Button>}
      <Button onClick={() => download(`${deck.name}.${extension}`, text)}><Download />Download</Button>
      <Button variant="primary" onClick={() => void copyText(text)}><Copy />Copy</Button></>}>
      <div className="db-formats" role="radiogroup" aria-label="Format">
        {(Object.keys(EXPORT_FORMATS) as ExportFormat[]).map((key) => <label key={key}><input type="radio" name="export-format" checked={format === key} onChange={() => choose(key)} /><span>{EXPORT_FORMATS[key].label}</span></label>)}
      </div>
      <textarea className="input" readOnly aria-label="Exported deck" value={text} onFocus={(event) => event.target.select()} />
    </Dialog>
  );
}
