import type { Deck, DeckEntry } from "../deck/types.ts";
import { dataDate } from "./local.ts";
import type { CardData } from "./types.ts";
import { indexedDbKv, memoryKv, type KvBackend } from "./kv.ts";
import { collapseName, nameKey } from "./names.ts";
import { isExtra, isPrinting, scryfall, type CardMatch, type CardMiss, type CardRef, type Scryfall } from "./scryfall.ts";

const PRICE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface CachedCard {
  readonly card: CardData;
  readonly fetchedAt: number;
  /** This is the printing to use when only the card's name is known. */
  readonly isDefault: boolean;
}

interface CardStoreOptions {
  readonly api?: Pick<Scryfall, "fetchByIds" | "fetchByNames"> & Partial<Pick<typeof scryfall, "byOracle" | "byTokens" | "refresh">>;
  /** null result = memory only. */
  readonly backend?: Promise<KvBackend | null>;
  readonly now?: () => number;
}

export function createCardStore({ api = scryfall, backend = indexedDbKv("decklab-cards", ["cards"]), now = Date.now }: CardStoreOptions = {}) {
  const cards = new Map<string, CachedCard>();
  const byOracle = new Map<string, CardData>();
  const byName = new Map<string, CardData>();
  /** By front name. Other parts can carry the name of a card of their own ("Cheerful Osteomancer // Raise Dead"). */
  const byFront = new Map<string, CardData>();
  const listeners = new Set<() => void>();
  const gone = new Set<string>(); // ids Scryfall does not know
  const stored = new Set<string>(); // ids in the backend
  let version = 0;
  let kv: KvBackend = memoryKv();

  function remember(cached: CachedCard) {
    const { card } = cached;
    cards.set(card.id, cached);
    const current = byOracle.get(card.oracleId);
    if (!current || current.id === card.id || cached.isDefault) {
      byOracle.set(card.oracleId, card);
      if (isExtra(card)) return; // A Storm Crow token must not answer for the card.
      byName.set(nameKey(card.name), card);
      if (card.faces.length > 1 && !/^(split|aftermath)$/.test(card.layout)) byFront.set(nameKey(card.faces[0]!.name), card);
    }
  }

  function changed() {
    version += 1;
    for (const listener of listeners) listener();
  }

  /** `persist: false` keeps them for this visit only, e.g. search results. */
  function put(list: readonly CardData[], { persist = true, asDefault = false } = {}) {
    if (!list.length) return;
    const fresh = list.map((card) => {
      const existing = cards.get(card.id);
      const fetchedAt = dataDate(card) ?? now();
      const isDefault = asDefault || (existing?.isDefault ?? false);
      return existing && existing.fetchedAt > fetchedAt ? { ...existing, isDefault } : { card, fetchedAt, isDefault };
    });
    fresh.forEach(remember);
    changed();
    if (persist) keep(fresh);
  }

  function keep(list: readonly CachedCard[]) {
    for (const { card } of list) stored.add(card.id);
    // The cache can be refetched, so a full disk is not worth reporting.
    void ready.then(() => kv.write(list.map((value) => ({ store: "cards", key: value.card.id, value })))).catch(() => {});
  }

  const ready: Promise<void> = (async () => {
    try {
      kv = (await backend) ?? kv;
      const saved = (await kv.all("cards")) as CachedCard[];
      // Anything already fetched this visit is newer than the cache.
      for (const cached of saved) {
        stored.add(cached.card.id);
        if (!cards.has(cached.card.id)) remember(cached);
      }
      if (saved.length) changed();
    } catch {
      kv = memoryKv();
    }
  })();

  const get = (printingId: string) => cards.get(printingId)?.card;
  const getByOracle = (oracleId: string) => byOracle.get(oracleId);
  const getByName = (name: string) => {
    const key = nameKey(collapseName(name));
    return byName.get(key) ?? byFront.get(key);
  };
  const alternatives = new Map<string, string>();
  const lookup = (entry: Pick<DeckEntry, "printingId" | "oracleId">) => get(entry.printingId) ?? getByOracle(entry.oracleId) ?? get(alternatives.get(entry.printingId) ?? "");

  let queue = new Set<string>();
  let flush: Promise<void> | null = null;
  const loading = new Map<string, Promise<void>>();
  async function load(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      if (loading.has(id)) continue;
      queue.add(id);
      loading.set(id, (flush ??= fetchQueued()));
    }
    await Promise.all(ids.map((id) => loading.get(id)));
  }
  function fetchQueued(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        const batch = [...queue];
        queue = new Set();
        flush = null;
        api.fetchByIds(batch)
          .then((result) => {
            for (const id of result.notFound) gone.add(id);
            put(result.cards);
          })
          .finally(() => batch.forEach((id) => loading.delete(id)))
          .then(resolve, reject);
      }, 10);
    });
  }

  const refreshing = new Set<string>();

  /** Loads what is missing, and keeps on disk what so far was only a search result. Returns the ids that still are: unknown to Scryfall, or offline. */
  async function ensure(printingIds: readonly string[]): Promise<string[]> {
    await ready;
    const wanted = [...new Set(printingIds)];
    const missing = wanted.filter((id) => !cards.has(id) && !gone.has(id));
    const unsaved = wanted.flatMap((id) => (stored.has(id) ? [] : (cards.get(id) ?? [])));
    if (unsaved.length) keep(unsaved);
    if (missing.length) await load(missing).catch(() => {});
    const stale = wanted.filter((id) => !refreshing.has(id) && now() - (cards.get(id)?.fetchedAt ?? Infinity) > PRICE_AGE_MS);
    if (stale.length) {
      stale.forEach((id) => refreshing.add(id));
      void (api.refresh ?? api.fetchByIds)(stale).then((result) => put(result.cards))
        .catch(() => {}).finally(() => stale.forEach((id) => refreshing.delete(id)));
    }
    return wanted.filter((id) => !cards.has(id));
  }

  /** Loads every card of a deck, falling back to another printing when the chosen one no longer exists. */
  async function ensureDeck(deck: Pick<Deck, "entries">): Promise<void> {
    const missing = new Set(await ensure(deck.entries.map((entry) => entry.printingId)));
    const lost = deck.entries.filter((entry) => missing.has(entry.printingId) && !byOracle.has(entry.oracleId));
    if (!lost.length) return;
    const bundled = await api.byOracle?.(lost.map((entry) => entry.oracleId));
    if (bundled) put(bundled);
    const rest = lost.filter((entry) => !byOracle.has(entry.oracleId));
    if (!rest.length) return;
    const { matches } = await resolveNames(rest.map((entry) => ({ name: entry.name })));
    const found = new Map(matches.map(({ ref, card }) => [nameKey(ref.name), card.id]));
    for (const entry of rest) {
      const id = found.get(nameKey(entry.name));
      if (id) alternatives.set(entry.printingId, id);
    }
    if (found.size) changed();
  }

  /** Related pieces often point at a different printing of the same token. */
  async function tokenCards(ids: readonly string[]) {
    await ready;
    const missing = ids.filter((id) => !get(id));
    const tokens = missing.length ? await api.byTokens?.(missing) : [];
    const aliases = new Map(missing.map((id, i) => [id, tokens?.[i]]));
    const rest = missing.filter((id) => !aliases.get(id));
    if (rest.length) await ensure(rest);
    return ids.flatMap((id) => get(id) ?? aliases.get(id) ?? []);
  }

  function findLocal(ref: CardRef): CardMatch | undefined {
    const card = getByName(ref.name);
    if (!card) return undefined;
    if (!ref.set) return cards.get(card.id)!.isDefault ? { ref, card, how: "printing" } : undefined;
    if (isPrinting(ref, card)) return { ref, card, how: "printing" };
    for (const cached of cards.values()) if (cached.card.oracleId === card.oracleId && isPrinting(ref, cached.card)) return { ref, card: cached.card, how: "printing" };
    return undefined;
  }

  /** Turns names into cards, from the cache first. Every ref comes back in `matches` or `notFound`. */
  async function resolveNames(refs: readonly CardRef[], signal?: AbortSignal): Promise<{ matches: CardMatch[]; notFound: CardMiss[] }> {
    await ready;
    const local = refs.map(findLocal);
    const matches = local.filter((match) => match !== undefined);
    const rest = refs.filter((_, i) => !local[i]);
    if (!rest.length) return { matches, notFound: [] };
    const result = await api.fetchByNames(rest, signal);
    put(result.matches.filter((match) => match.ref.set).map((match) => match.card));
    put(result.matches.filter((match) => !match.ref.set || match.how === "name").map((match) => match.card), { asDefault: true });
    const notFound: CardMiss[] = [];
    for (const miss of result.notFound) {
      // Offline, any cached printing of the right card beats an unresolved line.
      const card = miss.reason === "offline" ? getByName(miss.ref.name) : undefined;
      if (card) matches.push({ ref: miss.ref, card, how: miss.ref.set ? "name" : "printing" });
      else notFound.push(miss);
    }
    return { matches: [...matches, ...result.matches], notFound };
  }

  return {
    ready,
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get,
    getByOracle,
    getByName,
    lookup,
    put,
    ensure,
    ensureDeck,
    tokenCards,
    resolveNames,
  };
}

export type CardStore = ReturnType<typeof createCardStore>;

export const cardStore = createCardStore();
