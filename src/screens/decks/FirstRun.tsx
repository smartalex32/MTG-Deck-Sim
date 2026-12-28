import { LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";
import { cardStore } from "../../cards/store.ts";
import { STARTER_DECKS, type StarterDeck } from "../../deck/starters.ts";
import { Button, Mana } from "../../ui/index.tsx";
import type { ImportSeed } from "../shared/import/ImportDialog.tsx";
import { FILE_TYPES } from "../shared/import/sources.ts";
import { addStarter, newDeck, starterFace, useStarterArt } from "./starters.ts";

export function FirstRun({ onImport }: { onImport: (seed: ImportSeed) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  useStarterArt();
  const start = async (starter: StarterDeck) => { setBusy(starter.id); await addStarter(starter); setBusy(null); };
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
            onPaste={(event) => { const pasted = event.clipboardData.getData("text"); if (!text && pasted.trim()) { event.preventDefault(); onImport({ text: pasted }); } }} />
          <div className="row wrap">
            <Button variant="primary" size="lg" onClick={() => onImport({ text })}>Import deck</Button>
            <label className="btn lg">Choose files<input type="file" className="sr-only" multiple accept={FILE_TYPES} onChange={(event) => { const files = [...event.target.files!]; event.target.value = ""; if (files.length) onImport({ files }); }} /></label>
            <Button variant="ghost" size="lg" onClick={() => newDeck("commander")}><Plus />Start empty</Button>
          </div>
        </div>
      </section>
      <section>
        <h2>Or start with one of these</h2>
        <ul className="dk-grid">{STARTER_DECKS.map((starter) => {
          const card = cardStore.getByName(starterFace(starter));
          return (
            <li key={starter.id} className="dk-cover"><button type="button" disabled={busy !== null} aria-busy={busy === starter.id} onClick={() => void start(starter)}>
              <span className="dk-art">{card?.faces[0].art && <img src={card.faces[0].art} alt="" />}{busy === starter.id && <span className="dk-busy"><LoaderCircle className="spin" />Finding cards</span>}</span>
              <span className="dk-name"><strong className="truncate">{starter.name}</strong>{card && <Mana cost={card.colorIdentity.map((color) => `{${color}}`).join("")} />}</span>
              <span className="dk-about small muted">{starter.description}</span></button></li>
          );
        })}</ul>
      </section>
    </div>
  );
}
