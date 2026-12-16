import { useEffect, useRef } from "react";
import { deckFixtures, type DeckFixture } from "./sample-fixtures.ts";

/** Lists the pinned Standard Forge CLI fixtures. */
export function DeckFixtureList({ onInspect }: { onInspect: (deck: DeckFixture) => void }) {
  return (
    <ul className="deck-list">
      {deckFixtures.map((deck) => (
        <li key={deck.name}>
          <img src={deck.art} alt="" width="48" height="54" />
          <div>
            <h3>{deck.name}</h3>
            <p>Standard <span aria-hidden="true">·</span> {deck.type}</p>
          </div>
          <button
            className="button deck-button"
            aria-label={`View decklist for ${deck.name}`}
            type="button"
            onClick={() => onInspect(deck)}
          >
            View decklist
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Accessible modal dialog displaying a pinned Forge CLI fixture list. */
export function DeckDialog({ deck, onClose }: { deck: DeckFixture; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  const sections = [["Main deck", deck.cards.main], ["Sideboard", deck.cards.sideboard]] as const;

  return (
    <dialog className="deck-dialog" ref={dialog} aria-labelledby="deck-title" onClose={onClose}>
      <header className="deck-dialog-header">
        <div>
          <p>Pinned CLI fixture</p>
          <h2 id="deck-title">{deck.name}</h2>
        </div>
        <form method="dialog">
          <button className="button icon-button" aria-label="Close decklist">
            <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </form>
      </header>
      <div className="deck-columns">
        {sections.map(([label, cards]) => (
          <section key={label}>
            <h3>{label} <span>{cards.reduce((total, card) => total + card.quantity, 0)}</span></h3>
            {cards.length ? (
              <ul>
                {cards.map((card) => (
                  <li key={card.name}>
                    <b>{card.quantity}</b> {card.name}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No cards</p>
            )}
          </section>
        ))}
      </div>
    </dialog>
  );
}
