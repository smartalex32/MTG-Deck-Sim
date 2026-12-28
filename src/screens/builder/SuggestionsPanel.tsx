import { useCallback, useEffect, useState } from "react";
import { fetchByNames } from "../../cards/scryfall.ts";
import { cardStore } from "../../cards/store.ts";
import type { CardData } from "../../cards/types.ts";
import { copyLimit } from "../../deck/formats.ts";
import { commanderSlug, recommendCards, type Recommendation } from "../../deck/recommend.ts";
import { Button } from "../../ui/index.tsx";
import { useBuilder } from "./context.ts";
import { addCopies, copiesOf } from "./edits.ts";
import { ResultCard } from "./ResultCard.tsx";

interface Section { readonly name: string; readonly cards: readonly Recommendation[] }
const PER_SECTION = 18;
const cache = new Map<string, readonly Section[]>();

function toSections(list: readonly Recommendation[]): Section[] {
  const sections = new Map<string, Recommendation[]>();
  for (const card of list) sections.set(card.category, [...(sections.get(card.category) ?? []), card]);
  // The lists that say most about this commander come first. New cards have no numbers to go by yet.
  const weight = ({ name, cards }: Section) => (name === "New Cards" ? -1 : cards.slice(0, 6).reduce((sum, card) => sum + card.synergy, 0));
  return [...sections].map(([name, cards]): Section => ({ name, cards: cards.sort((a, b) => b.synergy - a.synergy).slice(0, PER_SECTION) })).sort((a, b) => weight(b) - weight(a));
}

export function SuggestionsPanel({ onFindCommander }: { onFindCommander: () => void }) {
  const { deck, actions } = useBuilder();
  const leaders = deck.entries.filter((entry) => entry.board === "commander").map((entry) => entry.name);
  const slug = leaders.length ? commanderSlug(leaders) : "";
  const [sections, setSections] = useState<readonly Section[] | null>(cache.get(slug) ?? null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!slug) return;
    const abort = new AbortController();
    void (async () => {
      const found = cache.get(slug) ?? toSections(await recommendCards(deck, { signal: abort.signal }));
      if (abort.signal.aborted) return;
      if (found.length) cache.set(slug, found);
      setSections(found);
      const names = found.flatMap((section) => section.cards.map((card) => card.name)).filter((name) => !cardStore.getByName(name));
      for (let from = 0; from < names.length; from += 75) {
        const { cards } = await fetchByNames(names.slice(from, from + 75).map((name) => ({ name })), abort.signal);
        cardStore.put(cards, { persist: false });
      }
    })().catch(() => { /* aborted */ });
    return () => abort.abort();
  }, [slug, attempt]);

  const add = useCallback((card: CardData) => actions.edit((current) => addCopies(current, card)), [actions]);
  if (!slug) return <div className="empty"><p>Suggestions come from other players' decks with the same commander.</p><Button onClick={onFindCommander}>Choose a commander</Button></div>;
  if (sections && !sections.length) return <div className="empty"><p>No suggestions for {leaders.join(" and ")}. EDHREC has none, or can't be reached.</p><Button onClick={() => { setSections(null); setAttempt(attempt + 1); }}>Try again</Button></div>;
  return (
    <div className="db-results scroll" aria-busy={!sections}>
      {(sections ?? [{ name: "High Synergy Cards", cards: Array.from({ length: 9 }, (_, index) => ({ name: String(index), synergy: 0, inclusion: 0, category: "" })) }]).map((section) => (
        <section key={section.name} className="db-suggestions">
          <h3>{section.name[0] + section.name.slice(1).toLowerCase()}</h3>
          <ul className="db-result-grid">{section.cards.map((item) => {
            const card = sections ? cardStore.getByName(item.name) : undefined;
            return card
              ? <ResultCard key={item.name} card={card} count={copiesOf(deck, card.oracleId)} limit={copyLimit(card, deck.format)} caption={<>{item.synergy >= 0 && "+"}{Math.round(item.synergy * 100)}%<span className="db-synergy"> synergy</span></>} onAdd={add} actions={actions} />
              : <li key={item.name} className="db-result"><span className="mtg" /><div className="db-result-foot"><span className="small muted truncate">{sections && item.name}</span></div></li>;
          })}</ul>
        </section>
      ))}
      <p className="small muted db-source">Suggestions from EDHREC</p>
    </div>
  );
}
