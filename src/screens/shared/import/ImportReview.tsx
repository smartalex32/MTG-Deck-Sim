import { Check, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { cardStore } from "../../../cards/store.ts";
import type { CardFace } from "../../../cards/types.ts";
import { FORMATS } from "../../../deck/formats.ts";
import type { BuildResult } from "../../../deck/import.ts";
import { addCard, canBeCommander, countCards, dropUnresolved, resolveUnresolved, setCommander } from "../../../deck/model.ts";
import type { Deck, FormatId } from "../../../deck/types.ts";
import { Button, CardImage, Dialog, Segmented } from "../../../ui/index.tsx";
import { UnresolvedList } from "./UnresolvedList.tsx";

const total = (deck: Deck) => countCards(deck.entries.filter((entry) => entry.board !== "maybe"));
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function merge(into: Deck, from: Deck, mode: "add" | "replace"): Deck {
  const categories = [...into.categories, ...from.categories.filter((category) => !into.categories.some((own) => own.name.toLowerCase() === category.name.toLowerCase()))];
  if (mode === "replace") return { ...into, categories, entries: from.entries, unresolved: from.unresolved, coverEntryId: null };
  let next: Deck = { ...into, categories, unresolved: [...into.unresolved, ...from.unresolved] };
  for (const entry of from.entries) {
    const card = cardStore.lookup(entry);
    const board = entry.board === "commander" && into.entries.some((own) => own.board === "commander") ? "main" : entry.board;
    if (card) next = addCard(next, card, { qty: entry.qty, board, categories: entry.categories, foil: entry.foil });
  }
  return next;
}

export function ImportReview({ results, into, picking, onBack, onDone, onClose }: {
  results: readonly BuildResult[]; into?: Deck; /** Chosen for a game, not opened. */ picking?: boolean; onBack: () => void; onDone: (decks: readonly Deck[]) => void; onClose: () => void;
}) {
  const [decks, setDecks] = useState<readonly Deck[]>(() => results.map((result) => result.deck));
  const [mode, setMode] = useState<"add" | "replace">("add");
  if (decks.length > 1 && !into) return (
    <Dialog title={`${decks.length} decks found`} width={680} onClose={onClose} footer={<><Button onClick={onBack}>Back</Button><Button variant="primary" onClick={() => onDone(decks)}>Add {decks.length} decks</Button></>}>
      <ul className="im-decks">{decks.map((deck) => (
        <li key={deck.id}><strong className="truncate">{deck.name}</strong><span className="small muted">{FORMATS[deck.format].name}, {plural(total(deck), "card")}</span>
          {deck.unresolved.length > 0 && <span className="small im-warn">{plural(deck.unresolved.length, "line")} to fix</span>}</li>))}</ul>
    </Dialog>
  );

  const deck = decks[0];
  const { corrected, notes, guessedCommander } = results[0];
  const set = (next: Deck) => setDecks([next, ...decks.slice(1)]);
  const leader = deck.entries.find((entry) => entry.board === "commander");
  const leads = FORMATS[deck.format].commander;
  const candidates = deck.entries.filter((entry) => {
    const card = entry.board === "side" || entry.board === "maybe" ? undefined : cardStore.lookup(entry);
    return card && canBeCommander(card, deck.format);
  });
  const cover: CardFace | undefined = cardStore.lookup(leader ?? deck.entries[0] ?? { printingId: "", oracleId: "" })?.faces[0];
  const offline = deck.unresolved.length > 0 && deck.unresolved.every((line) => line.reason === "offline");
  const lines = deck.unresolved.length;
  return (
    <Dialog title={into ? `Import into ${into.name}` : "Check the import"} width={760} onClose={onClose} footer={<>
      <Button onClick={onBack}>Back</Button>
      <Button variant="primary" onClick={() => onDone([into ? merge(into, deck, mode) : deck])}>{into ? (mode === "add" ? "Add cards" : "Replace deck") : picking ? "Save deck" : lines ? "Open and fix later" : "Open deck"}</Button></>}>
      <div className="im-review">
        <div className="im-cover"><CardImage face={cover} eager /></div>
        <div className="im-facts">
          {into
            ? <Segmented label="How to import" value={mode} onChange={setMode} options={[{ value: "add", label: "Add to deck" }, { value: "replace", label: "Replace deck" }]} />
            : <>
              <label className="field"><span>Name</span><input className="input" value={deck.name} onChange={(event) => set({ ...deck, name: event.target.value })} onBlur={() => { if (!deck.name.trim()) set({ ...deck, name: "Imported deck" }); }} /></label>
              <label className="field"><span>Format</span><select className="input" value={deck.format} onChange={(event) => set({ ...deck, format: event.target.value as FormatId })}>{Object.entries(FORMATS).map(([id, rules]) => <option key={id} value={id}>{rules.name}</option>)}</select></label>
              {leads && candidates.length > 0 && <label className="field"><span>Commander</span>
                <select className="input" value={leader?.id ?? ""} onChange={(event) => set(setCommander({ ...deck, entries: deck.entries.map((entry) => (entry.board === "commander" ? { ...entry, board: "main" } : entry)) }, event.target.value, cardStore.lookup))}>
                  {!leader && <option value="">Choose a commander</option>}
                  {candidates.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
                {guessedCommander && leader?.name === guessedCommander && <span className="small muted">The list didn't mark one, so this is a guess.</span>}
              </label>}
            </>}
          <ul className="im-counts">
            <li><Check className="im-good" />{plural(total(deck), "card")} found</li>
            {corrected.map(({ from, to }) => <li key={from}><Check className="im-good" /><span>{from} is now <strong>{to}</strong></span></li>)}
            {lines > 0 && <li><TriangleAlert className="im-warn" />{offline ? `You're offline. ${plural(lines, "card")} will be looked up when you're back.` : `${plural(lines, "line")} to fix`}</li>}
            {notes.map((note) => <li key={note} className="muted">{note}</li>)}
          </ul>
        </div>
      </div>
      {lines > 0 && !offline && <UnresolvedList lines={deck.unresolved} onResolve={(id, card) => set(resolveUnresolved(deck, id, card))} onDrop={(id) => set(dropUnresolved(deck, id))} />}
    </Dialog>
  );
}
