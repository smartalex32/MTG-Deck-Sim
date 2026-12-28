import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../ui/index.tsx";
import type { ImportSeed } from "../shared/import/ImportDialog.tsx";
import { describe, FILE_TYPES } from "../shared/import/sources.ts";
import { StarterGrid } from "./StarterGrid.tsx";
import { newDeck } from "./starters.ts";

export function FirstRun({ onImport }: { onImport: (seed: ImportSeed) => void }) {
  const [text, setText] = useState("");
  const found = useMemo(() => describe(text), [text]);
  return (
    <div className="page dk-first">
      <section className="dk-start">
        <div>
          <h1>Bring a deck to the table</h1>
          <p className="muted">Paste a list from Archidekt, Moxfield, Arena or anywhere else. Then play it, or test it against other decks.</p>
        </div>
        <div className="dk-drop">
          <textarea className="input" aria-label="Decklist or deck link" spellCheck={false} placeholder={"Paste a decklist or a deck link, or drop files here\n\n1 Sol Ring\n1 Arcane Signet\n1 Command Tower"} value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && found?.ok) onImport({ text }); }} />
          <p className={`small dk-found ${found && !found.ok ? "dk-bad" : "muted"}`} role="status">{found?.text ?? "Text, CSV, Arena, MTGO, Forge, Cockatrice and DeckLab files work too"}</p>
          <div className="dk-ways">
            <Button variant="primary" size="lg" disabled={!found?.ok} onClick={() => onImport({ text })}>Import deck</Button>
            <label className="btn lg">Choose files<input type="file" className="sr-only" multiple accept={FILE_TYPES} onChange={(event) => { const files = [...event.target.files!]; event.target.value = ""; if (files.length) onImport({ files }); }} /></label>
            <Button variant="ghost" size="lg" onClick={() => newDeck("commander")}><Plus />Start empty</Button>
          </div>
        </div>
      </section>
      <section>
        <h2>Or start with one of these</h2>
        <StarterGrid />
      </section>
    </div>
  );
}
