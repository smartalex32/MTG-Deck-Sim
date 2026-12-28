import { Search, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSettings } from "../../app/settings.ts";
import { ScryfallError, searchCards } from "../../cards/scryfall.ts";
import { cardStore } from "../../cards/store.ts";
import type { CardData, Color } from "../../cards/types.ts";
import { copyLimit, FORMATS } from "../../deck/formats.ts";
import { Button, Switch } from "../../ui/index.tsx";
import { useBuilder } from "./context.ts";
import { addCommander, addCopies, copiesOf, entryPrice, money } from "./edits.ts";
import { ResultCard } from "./ResultCard.tsx";
import { SearchFilters } from "./SearchFilters.tsx";
import { buildQuery, countFilters, NO_FILTERS, ORDERS, searchFix, type Filters } from "./search-query.ts";

interface Results { cards: readonly CardData[]; total: number; page: number; more: boolean; busy: boolean; error: string | null; /** Trying again can't help, the search itself has to change. */ unreadable?: boolean; warnings: readonly string[] }
const EMPTY: Results = { cards: [], total: 0, page: 0, more: false, busy: true, error: null, warnings: [] };

export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setSettled(value), ms); return () => clearTimeout(timer); }, [value, ms]);
  return settled;
}

export function SearchPanel() {
  const { deck, actions } = useBuilder();
  const { currency } = useSettings();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [order, setOrder] = useState("popular");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Results>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const more = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const leaders = deck.entries.filter((entry) => entry.board === "commander");
  const leaderCards = leaders.flatMap((entry) => cardStore.lookup(entry) ?? []);
  const waiting = leaders.length !== leaderCards.length;
  const pickCommander = FORMATS[deck.format].commander && !leaders.length && !filters.text.trim() && filters.fits;
  const identity = leaderCards.length ? [...new Set(leaderCards.flatMap((card) => card.colorIdentity))].sort().join("") : null;
  const query = useDebounced(buildQuery(filters, { format: deck.format, identity: identity === null ? null : ([...identity] as Color[]), pickCommander, currency }), 350);

  const load = useCallback((page: number) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setResults((old) => ({ ...old, busy: true, error: null, unreadable: false }));
    searchCards(query, { page, order: ORDERS[order].order, dir: ORDERS[order].dir, signal: controller.signal }).then((found) => {
      cardStore.put(found.cards, { persist: false });
      setResults((old) => ({ cards: page === 1 ? found.cards : [...old.cards, ...found.cards], total: found.total, page, more: found.hasMore, busy: false, error: null, warnings: found.warnings }));
    }, (error: Error) => {
      if (!controller.signal.aborted) setResults((old) => ({ ...(page === 1 ? EMPTY : old), busy: false, error: error.message, unreadable: error instanceof ScryfallError && error.kind === "query" }));
    });
  }, [query, order]);
  useEffect(() => {
    if (waiting) return;
    load(1);
    return () => abort.current?.abort();
  }, [load, waiting, attempt]);
  useEffect(() => {
    if (!results.more || results.busy || results.error) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) load(results.page + 1); }, { rootMargin: "900px" });
    observer.observe(more.current!);
    return () => observer.disconnect();
  }, [results, load]);

  const add = useCallback((card: CardData) => {
    actions.edit((current) => (pickCommander ? addCommander(current, card, cardStore.lookup) : addCopies(current, card)));
  }, [actions, pickCommander]);
  const patch = (change: Partial<Filters>) => setFilters((old) => ({ ...old, ...change }));
  const active = countFilters(filters);
  const leads = FORMATS[deck.format].commander;
  const counts = useMemo(() => new Map(results.cards.map((card) => [card.oracleId, copiesOf(deck, card.oracleId)])), [results.cards, deck]);

  return (
    <>
      <div className="db-search-top">
        <div className="input-icon"><Search /><input className="input" type="search" aria-label="Search cards" placeholder="Name or Scryfall search" autoComplete="off" spellCheck={false} value={filters.text} onChange={(event) => patch({ text: event.target.value })} /></div>
        <Button pressed={open} onClick={() => { setOpen(!open); list.current!.scrollTop = 0; }}><SlidersHorizontal />Filters{active > 0 && <span className="num">{active}</span>}</Button>
      </div>
      <div ref={list} className="db-results scroll" aria-busy={results.busy}>
        {open && <SearchFilters filters={filters} currency={currency} total={results.busy || results.error ? null : results.total} onChange={patch} onClear={() => setFilters({ ...NO_FILTERS, text: filters.text, fits: filters.fits })} onDone={() => { setOpen(false); list.current!.scrollTop = 0; }} />}
        <div className="db-search-info">
          <span className="small muted num" role="status">{pickCommander ? "Choose a commander" : results.busy && !results.page ? "Searching" : results.error ? "" : `${results.total.toLocaleString("en-US")} card${results.total === 1 ? "" : "s"}`}</span>
          <select className="db-plain" aria-label="Sort results" value={order} onChange={(event) => setOrder(event.target.value)}>{Object.entries(ORDERS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select>
        </div>
        <Switch checked={filters.fits} onChange={(fits) => patch({ fits })}>{leads ? "Only cards this deck can play" : `Only ${FORMATS[deck.format].name} cards`}</Switch>
        {results.warnings.map((warning) => <p key={warning} className="small db-warn">{warning}</p>)}
        {results.error && results.unreadable ? (
          <div className="empty" role="alert"><p>This search can't be read.</p><p className="muted">{searchFix(filters.text)}</p></div>
        ) : results.error ? (
          <div className="empty"><p role="alert">{results.error}</p><Button onClick={() => setAttempt(attempt + 1)}>Try again</Button></div>
        ) : !results.busy && !results.cards.length ? (
          <div className="empty"><p>No cards match.</p>{(active > 0 || filters.fits) && <Button onClick={() => setFilters({ ...NO_FILTERS, text: filters.text, fits: false })}>Search all cards</Button>}</div>
        ) : (
          <ul className="db-result-grid" data-stale={(results.busy && results.page === 1) || undefined}>
            {!results.cards.length && Array.from({ length: 12 }, (_, index) => <li key={index} className="db-result"><span className="mtg" /><div className="db-result-foot" /></li>)}
            {results.cards.map((card) => <ResultCard key={card.id} card={card} count={counts.get(card.oracleId) ?? 0} limit={copyLimit(card, deck.format)} verb={pickCommander ? "Choose" : undefined} caption={money(entryPrice({ foil: false }, card, currency), currency)} onAdd={add} actions={actions} />)}
          </ul>
        )}
        <div ref={more} className="db-sentinel" />
      </div>
    </>
  );
}
