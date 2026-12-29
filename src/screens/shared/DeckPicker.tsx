import { Check, FileDown, Search, Shuffle } from "lucide-react";
import { useState } from "react";
import { FORMATS } from "../../deck/formats.ts";
import { plural } from "../../format.ts";
import { Button, Dialog, Mana, Segmented } from "../../ui/index.tsx";
import { coverFace, deckColors, findDeck, kindOf, RANDOM, useDecks, type DeckInfo, type DeckKind } from "./decks.ts";
import { ImportDialog } from "./import/ImportDialog.tsx";
import "./shared.css";

/** Artwork that fills its parent. Shows the plain surface until the image is there. */
export function Art({ src }: { src: string | undefined }) {
  const [failed, setFailed] = useState("");
  return src && src !== failed ? <img crossOrigin="anonymous" className="pk-art" src={src} alt="" decoding="async" draggable={false} onError={() => setFailed(src)} /> : null;
}

export const DeckArt = ({ deck }: { deck: DeckInfo | undefined }) => <Art src={coverFace(deck)?.art} />;

export const Colors = ({ deck }: { deck: DeckInfo }) => <Mana cost={deckColors(deck).map((color) => `{${color}}`).join("")} />;

/** Choose from your decks and the starters. With `multiple`, returns all chosen decks at once. */
export function DeckPicker({ title, chosen = [], kind, multiple, random, onPick, onClose }: {
  title: string; chosen?: readonly string[]; kind?: DeckKind; multiple?: boolean; random?: boolean;
  onPick: (ids: string[]) => void; onClose: () => void;
}) {
  const decks = useDecks();
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<DeckKind | "all">(kind ?? "all");
  const [marked, setMarked] = useState<readonly string[]>(chosen);
  const [importing, setImporting] = useState(false);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = decks.filter((deck) => (show === "all" || kindOf(deck) === show) && words.every((word) => `${deck.name} ${deck.commanders.join(" ")} ${FORMATS[deck.format].name}`.toLowerCase().includes(word)));
  const pick = (id: string) => {
    if (multiple) setMarked(marked.includes(id) ? marked.filter((other) => other !== id) : [...marked, id]);
    else { onPick([id]); onClose(); }
  };
  const section = (heading: string, items: readonly DeckInfo[]) => items.length > 0 && (
    <section className="pk-section">
      <h3>{heading}</h3>
      <ul className="pk-grid">{items.map((deck) => <li key={deck.id}><Tile deck={deck} marked={marked.includes(deck.id)} onPick={() => pick(deck.id)} /></li>)}</ul>
    </section>
  );

  return (
    <Dialog title={title} width={920} className="pk-dialog" onClose={onClose}
      footer={multiple && <Button variant="primary" disabled={!marked.length} onClick={() => { onPick([...marked]); onClose(); }}>{marked.length ? `Use ${plural(marked.length, "deck")}` : "Pick a deck"}</Button>}>
      <div className="pk-filters">
        <label className="input-icon"><Search /><input data-autofocus={matchMedia("(pointer: fine)").matches || undefined} className="input" type="search" placeholder="Search decks or commanders" aria-label="Search decks" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <Segmented label="Kind of deck" value={show} onChange={setShow} options={[{ value: "all", label: "All" }, { value: "commander", label: "Commander" }, { value: "sixty", label: "60 cards" }]} />
        {random && <Button onClick={() => pick(RANDOM)}><Shuffle />Random</Button>}
        <Button onClick={() => setImporting(true)}><FileDown />Paste or import</Button>
      </div>
      {section("Your decks", matches.filter((deck) => !deck.starter))}
      {section("Starter decks", matches.filter((deck) => deck.starter))}
      {!matches.length && <div className="empty"><p>No deck matches.</p><Button onClick={() => { setQuery(""); setShow("all"); }}>Show all decks</Button></div>}
      {importing && <ImportDialog onClose={() => setImporting(false)} onImport={(deck) => { setShow("all"); setQuery(""); if (!findDeck(deck.id)?.problem) pick(deck.id); }} />}
    </Dialog>
  );
}

function Tile({ deck, marked, onPick }: { deck: DeckInfo; marked: boolean; onPick: () => void }) {
  return (
    <button type="button" className="pk-tile" aria-pressed={marked} disabled={deck.problem !== null} onClick={onPick}>
      <span className="pk-frame"><DeckArt deck={deck} />{marked && <span className="pk-check"><Check /></span>}</span>
      <span className="pk-name"><span className="truncate">{deck.name}</span><Colors deck={deck} /></span>
      <span className="pk-meta truncate">{deck.problem ?? (deck.commanders.join(" and ") || `${FORMATS[deck.format].name}, ${deck.cards} cards`)}</span>
    </button>
  );
}
