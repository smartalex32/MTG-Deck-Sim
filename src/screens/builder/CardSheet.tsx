import { Crown, ExternalLink, Image, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSettings } from "../../app/settings.ts";
import { fetchPrintings } from "../../cards/scryfall.ts";
import { cardStore } from "../../cards/store.ts";
import type { CardData } from "../../cards/types.ts";
import { FORMATS } from "../../deck/formats.ts";
import { moveBoard, setCategories, setFoil, setNote, setPrinting, setQty } from "../../deck/model.ts";
import { BOARDS, type Board, type DeckEntry } from "../../deck/types.ts";
import { Button, CardImage, Dialog, Mana, RulesText, Segmented, Switch } from "../../ui/index.tsx";
import { CategoryEditor } from "./CategoryEditor.tsx";
import { faceOf, useBuilder } from "./context.ts";
import { addCopies, entryPrice, money, PRINT_SORTS, sortPrintings } from "./edits.ts";
import { BOARD_NAMES, mayLead, remove, toggleCommander } from "./entry-actions.tsx";
import { Stepper } from "./views.tsx";

const LEGALITY = { legal: "Legal", not_legal: "Not legal", banned: "Banned", restricted: "Restricted" } as const;

/** Everything about one card, in the deck or not. */
export function CardSheet({ entry, card: picked, onClose }: { entry?: DeckEntry; card?: CardData; onClose: () => void }) {
  const { deck, actions } = useBuilder();
  const { currency } = useSettings();
  const [side, setSide] = useState(0);
  const [tab, setTab] = useState<"card" | "printings">("card");
  const card = picked ?? (entry && cardStore.lookup(entry));
  const sides = card?.faces.filter((face, index) => index === 0 || face.image) ?? [];
  const front = card?.faces[side] ?? (entry && faceOf(entry, undefined));
  const name = entry?.name ?? card?.name ?? "";
  return (
    <Dialog title={name} width={980} className={`db-sheet db-sheet-${tab}`} onClose={onClose}>
      <div className="db-sheet-image">
        <CardImage key={card?.id} face={front} foil={entry?.foil} eager />
        {sides.length > 1 && <Button onClick={() => setSide((side + 1) % sides.length)}><RefreshCw />Turn over</Button>}
      </div>
      <div className="db-sheet-main">
        <Segmented label="Card information" value={tab} onChange={setTab} options={[{ value: "card", label: "Card" }, { value: "printings", label: "Printings" }]} />
        {tab === "printings" && card ? <Printings card={card} entry={entry} onAdded={onClose} /> : (
          <>
            {card ? card.faces.map((face, index) => (
              <div key={index} className="db-rules">
                <div className="row"><strong>{card.faces.length > 1 ? face.name : face.typeLine}</strong><span className="spacer" /><Mana cost={face.manaCost} className="lg" /></div>
                {card.faces.length > 1 && <p className="muted">{face.typeLine}</p>}
                {face.oracleText.split("\n").map((line, at) => line && <p key={at}><RulesText text={line} /></p>)}
                {(face.power ?? face.loyalty ?? face.defense) !== undefined && <strong>{face.power !== undefined ? `${face.power}/${face.toughness}` : face.loyalty !== undefined ? `Loyalty ${face.loyalty}` : `Defense ${face.defense}`}</strong>}
              </div>
            )) : <p className="muted">The card's text will load when you're online.</p>}
            {entry ? <EntryControls entry={entry} onRemoved={onClose} /> : card && (
              <div className="row wrap">
                <Button variant="primary" onClick={() => { actions.edit((current) => addCopies(current, card), `Added ${card.name}`); onClose(); }}>Add to deck</Button>
                <Button onClick={() => { actions.edit((current) => addCopies(current, card, { board: "maybe" }), `Added ${card.name} to the maybeboard`); onClose(); }}>Add to maybeboard</Button>
              </div>
            )}
            {card && (
              <dl className="db-facts">
                <div><dt>Price</dt><dd className="num">{money(entryPrice(entry ?? { foil: false }, card, currency), currency)}</dd></div>
                {deck.format !== "casual" && <div><dt>{FORMATS[deck.format].name}</dt><dd data-bad={card.legalities[deck.format] !== "legal" || undefined}>{LEGALITY[card.legalities[deck.format] ?? "not_legal"]}</dd></div>}
                <div><dt>Printing</dt><dd>{card.setName} {card.collectorNumber}</dd></div>
                <div><dt>Artist</dt><dd>{card.artist || "Unknown"}</dd></div>
                {card.gameChanger && <div><dt>Bracket</dt><dd>Game Changer</dd></div>}
                <div><dt>Rulings</dt><dd><a href={`https://scryfall.com/card/${card.set}/${encodeURIComponent(card.collectorNumber)}`} target="_blank" rel="noreferrer">On Scryfall <ExternalLink /></a></dd></div>
              </dl>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function EntryControls({ entry, onRemoved }: { entry: DeckEntry; onRemoved: () => void }) {
  const { deck, actions } = useBuilder();
  const { edit } = actions;
  const lead = mayLead(deck, entry);
  return (
    <div className="db-controls">
      <div className="row wrap">
        <Stepper qty={entry.qty} name={entry.name} onChange={(by) => { if (entry.qty + by < 1) { remove(actions, [entry]); onRemoved(); } else edit((current) => setQty(current, entry.id, entry.qty + by)); }} />
        <select className="input db-pick" aria-label="Board" value={entry.board} onChange={(event) => { const board = event.target.value as Board; if (board === "commander") toggleCommander(actions, entry); else edit((current) => moveBoard(current, entry.id, board)); }}>
          {BOARDS.filter((board) => board !== "commander" || lead).map((board) => <option key={board} value={board}>{BOARD_NAMES[board]}</option>)}
        </select>
        <Switch checked={entry.foil} onChange={(foil) => edit((current) => setFoil(current, entry.id, foil))}>Foil</Switch>
      </div>
      <div className="field"><span>Categories</span><CategoryEditor value={entry.categories} onChange={(categories) => edit((current) => setCategories(current, entry.id, categories))} /></div>
      <label className="field"><span>Note</span><textarea key={entry.id} className="input db-note" defaultValue={entry.note} maxLength={2000} onBlur={(event) => { const note = event.target.value.trim(); if (note !== (entry.note ?? "")) edit((current) => setNote(current, entry.id, note)); }} /></label>
      <div className="row wrap">
        {lead && <Button onClick={() => toggleCommander(actions, entry)}><Crown />{entry.board === "commander" ? "Remove as commander" : "Set as commander"}</Button>}
        <Button disabled={deck.coverEntryId === entry.id} onClick={() => edit((current) => ({ ...current, coverEntryId: entry.id }))}><Image />{deck.coverEntryId === entry.id ? "Deck cover" : "Use as cover"}</Button>
        <Button variant="danger" onClick={() => { remove(actions, [entry]); onRemoved(); }}><Trash2 />Remove</Button>
      </div>
    </div>
  );
}

function Printings({ card, entry, onAdded }: { card: CardData; entry?: DeckEntry; onAdded: () => void }) {
  const { actions } = useBuilder();
  const { currency } = useSettings();
  const [list, setList] = useState<readonly CardData[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<keyof typeof PRINT_SORTS>("newest");
  const [copies, setCopies] = useState(0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setError("");
    fetchPrintings(card.oracleId, abort.signal).then((found) => { cardStore.put(found, { persist: false }); setList(found); }, (problem: Error) => { if (!abort.signal.aborted) setError(problem.message); });
    return () => abort.abort();
  }, [card.oracleId, attempt]);
  const price = (printing: CardData) => entryPrice({ foil: entry?.foil ?? false }, printing, currency);
  const shown = useMemo(() => {
    const text = filter.trim().toLowerCase();
    return list && sortPrintings(list.filter((item) => !text || item.setName.toLowerCase().includes(text) || item.set === text || item.releasedAt.startsWith(text)), sort, price);
  }, [list, filter, sort, currency, entry?.foil]);
  const cheapest = list && sortPrintings(list, "cheap", price)[0];
  const saves = cheapest && price(cheapest) !== null && cheapest.id !== card.id && price(cheapest) !== price(card);
  const pick = (printing: CardData) => {
    if (entry) actions.edit((current) => setPrinting(current, entry.id, printing, copies || undefined));
    else { actions.edit((current) => addCopies(current, printing), `Added ${printing.name}`); onAdded(); }
    setCopies(0);
  };
  if (error) return <div className="empty"><p role="alert">{error}</p><Button onClick={() => setAttempt(attempt + 1)}>Try again</Button></div>;
  return (
    <>
      <div className="row wrap">
        <input className="input db-print-filter" type="search" aria-label="Filter printings" placeholder="Filter by set or year" value={filter} onChange={(event) => setFilter(event.target.value)} />
        <select className="input db-pick" aria-label="Sort printings" value={sort} onChange={(event) => setSort(event.target.value as keyof typeof PRINT_SORTS)}>{Object.entries(PRINT_SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        {entry && entry.qty > 1 && <select className="input db-pick" aria-label="Copies to change" value={copies} onChange={(event) => setCopies(Number(event.target.value))}><option value={0}>All {entry.qty} copies</option>{Array.from({ length: Math.min(entry.qty - 1, 20) }, (_, index) => <option key={index} value={index + 1}>{index + 1} {index ? "copies" : "copy"}</option>)}</select>}
        {entry && saves && <Button className="num" onClick={() => pick(cheapest)}>Use cheapest, {money(price(cheapest), currency)}</Button>}
      </div>
      <ul className="db-prints" aria-busy={!list}>
        {!list && Array.from({ length: 8 }, (_, index) => <li key={index}><span className="mtg" /><span className="small">&nbsp;</span></li>)}
        {shown?.map((printing) => (
          <li key={printing.id}><button type="button" aria-pressed={printing.id === card.id} onClick={() => pick(printing)}>
            <CardImage face={printing.faces[0]} />
            <span className="small truncate">{printing.setName}</span>
            <span className="small muted num">{printing.set.toUpperCase()} {printing.releasedAt.slice(0, 4)}, {money(price(printing), currency)}</span></button></li>
        ))}
      </ul>
      {shown && !shown.length && <p className="muted">No printing matches.</p>}
    </>
  );
}
