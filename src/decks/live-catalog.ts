// Live card catalog: the offline fixture catalog plus real cards fetched from Scryfall
// and cached in browser storage. The exported catalog object keeps one identity, so
// views can hold it like the fixture catalog; useCatalogVersion() re-renders on growth.

import { useEffect, useSyncExternalStore } from "react";
import { normalizeCardName, type CardCatalog, type CardRecord } from "./catalog.ts";
import { createFixtureCatalog, fixtureCards } from "./fixture-catalog.ts";
import type { DeckDraft, ImportPreview } from "./import.ts";
import { fetchScryfallCards, type ScryfallFetchResult } from "./scryfall.ts";

const CACHE_KEY = "decklab.card-cache.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;
type Fetcher = (names: readonly string[]) => Promise<ScryfallFetchResult>;

export interface CardLookupOutcome {
  readonly added: number;
  readonly notFound: readonly string[];
}

export interface LiveCatalog {
  readonly catalog: CardCatalog;
  /** Number of cached (non-fixture) cards. */
  cachedCount(): number;
  version(): number;
  subscribe(listener: () => void): () => void;
  addRecords(records: readonly CardRecord[]): number;
  /** Fetches names the catalog cannot resolve exactly. Names that failed before are skipped. */
  lookupMissing(names: readonly string[]): Promise<CardLookupOutcome>;
  /** True when this name has no exact match and has not already failed a lookup. */
  needsLookup(name: string): boolean;
}

function isCardRecord(value: unknown): value is CardRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<CardRecord>;
  return (
    typeof record.gameplayId === "string" &&
    typeof record.name === "string" &&
    typeof record.defaultPrintingId === "string" &&
    Array.isArray(record.printings) &&
    record.printings.length > 0 &&
    Array.isArray(record.colorIdentity)
  );
}

export function createLiveCatalog(options: { storage?: StorageLike | null; fetcher?: Fetcher } = {}): LiveCatalog {
  const storage = options.storage ?? null;
  const fetcher: Fetcher = options.fetcher ?? ((names) => fetchScryfallCards(names));
  const fixtureNames = new Set(fixtureCards.flatMap((card) => [card.name, ...(card.aliases ?? [])].map(normalizeCardName)));
  const cached = new Map<string, CardRecord>();
  const failed = new Set<string>();
  const listeners = new Set<() => void>();
  let inner = createFixtureCatalog();
  let currentVersion = 0;

  try {
    const raw = storage?.getItem(CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) for (const record of parsed) if (isCardRecord(record)) cached.set(record.gameplayId, record);
  } catch {
    // Unreadable cache: start empty; cards are refetched on demand.
  }
  rebuild();

  function rebuild() {
    inner = createFixtureCatalog([...fixtureCards, ...cached.values()]);
  }

  function persist() {
    try {
      storage?.setItem(CACHE_KEY, JSON.stringify([...cached.values()]));
    } catch {
      // Storage full or blocked: the cards still work for this session.
    }
  }

  const catalog: CardCatalog = {
    lookupByName: (query) => inner.lookupByName(query),
    search: (query, limit) => inner.search(query, limit),
    getByGameplayId: (id) => inner.getByGameplayId(id),
    getDefaultPrinting: (id) => inner.getDefaultPrinting(id),
    resolvePrinting: (id, hint) => inner.resolvePrinting(id, hint),
  };

  function addRecords(records: readonly CardRecord[]): number {
    let added = 0;
    for (const record of records) {
      // Never shadow curated fixture cards (they carry art and role tags).
      if (fixtureNames.has(normalizeCardName(record.name))) continue;
      const previous = cached.get(record.gameplayId);
      const aliases = [...new Set([...(previous?.aliases ?? []), ...(record.aliases ?? [])])];
      cached.set(record.gameplayId, aliases.length > 0 ? { ...record, aliases } : record);
      if (!previous) added += 1;
    }
    if (records.length > 0) {
      rebuild();
      persist();
      currentVersion += 1;
      for (const listener of listeners) listener();
    }
    return added;
  }

  function needsLookup(name: string): boolean {
    const normalized = normalizeCardName(name);
    if (!normalized || failed.has(normalized)) return false;
    return inner.lookupByName(name).status !== "exact";
  }

  return {
    catalog,
    cachedCount: () => cached.size,
    version: () => currentVersion,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    addRecords,
    needsLookup,
    async lookupMissing(names) {
      const pending = [...new Set(names.filter(needsLookup))];
      if (pending.length === 0) return { added: 0, notFound: [] };
      const result = await fetcher(pending);
      const added = addRecords(result.records);
      for (const name of result.notFound) failed.add(normalizeCardName(name));
      return { added, notFound: result.notFound };
    },
  };
}

/** Card queries in an import preview that the catalog cannot resolve yet. */
export function previewLookupNames(preview: ImportPreview, live: LiveCatalog): string[] {
  return preview.entries
    .filter((entry) => !entry.removed && (entry.status === "unknown" || entry.status === "ambiguous"))
    .map((entry) => entry.cardQuery)
    .filter((name) => live.needsLookup(name));
}

/** Names in drafts that need a lookup: unresolved lines plus cards missing from the catalog (e.g. cleared cache). */
export function draftLookupNames(drafts: readonly DeckDraft[], live: LiveCatalog): string[] {
  const names: string[] = [];
  for (const draft of drafts) {
    for (const entry of draft.unresolvedEntries) {
      if (!entry.removed && (entry.status === "unknown" || entry.status === "ambiguous")) names.push(entry.cardQuery);
    }
    for (const card of draft.cards) if (!live.catalog.getByGameplayId(card.gameplayId)) names.push(card.name);
  }
  return [...new Set(names)].filter((name) => live.needsLookup(name));
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** App-wide live catalog (fixture cards + cached Scryfall cards). */
export const liveCatalog = createLiveCatalog({ storage: browserStorage() });
export const cardCatalog = liveCatalog.catalog;

/** Re-renders the caller whenever the live catalog gains cards. */
export function useCatalogVersion(live: LiveCatalog = liveCatalog): number {
  return useSyncExternalStore(live.subscribe, live.version, live.version);
}

/**
 * Card search fallback: after the user pauses typing, looks the query up on Scryfall
 * (fuzzy) so cards outside the cache can be found. Returns the catalog version for memo deps.
 */
export function useScryfallSearchFallback(query: string, live: LiveCatalog = liveCatalog): number {
  const version = useCatalogVersion(live);
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3 || !live.needsLookup(trimmed)) return;
    const timer = setTimeout(() => {
      live.lookupMissing([trimmed]).catch(() => undefined);
    }, 450);
    return () => clearTimeout(timer);
  }, [query, live]);
  return version;
}
