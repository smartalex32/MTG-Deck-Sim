import { useState } from "react";
import { cardStore } from "../../cards/store.ts";
import { isPlayed } from "../../deck/model.ts";
import type { Deck, DeckEntry } from "../../deck/types.ts";
import { plural } from "../../format.ts";
import { Button, CardImage, Dialog } from "../../ui/index.tsx";
import { faceOf } from "./context.ts";

function shuffled(deck: Deck): DeckEntry[] {
  const cards = deck.entries.filter((entry) => entry.board === "main" && isPlayed(deck, entry)).flatMap((entry) => Array.from({ length: entry.qty }, () => entry));
  for (let i = cards.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

/** Draws from the deck as it is, without starting a game. */
export function SampleHand({ deck, onClose }: { deck: Deck; onClose: () => void }) {
  const [state, setState] = useState(() => ({ library: shuffled(deck), mulligans: 0, drawn: 7, round: 0 }));
  const { library, mulligans, drawn, round } = state;
  const deal = (count: number) => setState({ library: shuffled(deck), mulligans: count, drawn: 7, round: round + 1 });
  const cards = library.slice(0, drawn);
  const lands = cards.filter((entry) => /\bLand\b/.test(cardStore.lookup(entry)?.faces[0].typeLine ?? "")).length;
  const extra = drawn - 7;
  return (
    <Dialog title="Sample hand" width={1240} className="db-hand" onClose={onClose} footer={<>
      <span className="small muted num" role="status">{cards.length} cards, {plural(lands, "land")}{mulligans > 0 && `. Put ${Math.min(mulligans, 7)} on the bottom`}{extra > 0 && `. Turn ${extra} on the draw`}</span>
      <span className="spacer" />
      <Button onClick={() => deal(0)}>New hand</Button>
      <Button disabled={mulligans >= 7} onClick={() => deal(mulligans + 1)}>Mulligan</Button>
      <Button variant="primary" disabled={drawn >= library.length} onClick={() => setState({ ...state, drawn: drawn + 1 })}>Draw a card</Button></>}>
      {library.length
        ? <ul className="db-hand-cards">{cards.map((entry, index) => <li key={`${round}-${index}`} style={{ animationDelay: `${index < 7 ? index * 35 : 0}ms` }}><CardImage face={faceOf(entry, cardStore.lookup(entry))} foil={entry.foil} eager /></li>)}</ul>
        : <div className="empty"><p>The main deck has no cards yet.</p></div>}
    </Dialog>
  );
}
