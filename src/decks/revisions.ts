import type { DeckDraft, DeckDraftCard, ImportReviewEntry } from "./import.ts";

/** Local, separately versioned Deck revision history (Seam A). Guest drafts are never recorded. */
export const REVISION_STORE_VERSION = 2;
export const REVISION_STORAGE_KEY = "decklab.commander.deck-revisions.v2";
export const DEFAULT_COALESCE_MS = 30_000;
export const DEFAULT_RETAINED_REVISIONS = 25;

export interface DeckRevisionSnapshot {
  readonly name: string;
  readonly cards: readonly DeckDraftCard[];
  readonly unresolvedEntries: readonly ImportReviewEntry[];
}

export interface DeckRevision {
  readonly revision: number;
  readonly savedAt: string;
  readonly snapshot: DeckRevisionSnapshot;
  readonly summary: string;
  readonly restoredFrom: number | null;
}

export interface DeckRevisionHistory {
  readonly deckId: string;
  readonly role: "account";
  readonly lastNumber: number;
  readonly revisions: readonly DeckRevision[];
}

export type DeckRevisionStore = Readonly<Record<string, DeckRevisionHistory>>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function snapshotOf(draft: Pick<DeckDraft, "name" | "cards" | "unresolvedEntries">): DeckRevisionSnapshot {
  return clone({ name: draft.name, cards: draft.cards, unresolvedEntries: draft.unresolvedEntries });
}

function sameSnapshot(a: DeckRevisionSnapshot, b: DeckRevisionSnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function totals(cards: readonly DeckDraftCard[]): Map<string, { name: string; qty: number; commander: boolean; printings: string }> {
  const map = new Map<string, { name: string; qty: number; commander: boolean; printings: string }>();
  for (const card of cards) {
    const key = card.gameplayId;
    const prior = map.get(key);
    const printings = card.copies.map((copy) => copy.printingId).sort().join(",");
    map.set(key, {
      name: card.name,
      qty: (prior?.qty ?? 0) + card.copies.length,
      commander: (prior?.commander ?? false) || card.commander,
      printings: prior ? `${prior.printings}|${printings}` : printings,
    });
  }
  return map;
}

/** Card-level diff summary between two snapshots. */
export function summarizeRevisionDiff(
  previous: DeckRevisionSnapshot | null,
  next: DeckRevisionSnapshot,
): string {
  if (!previous) return "Baseline";
  const before = totals(previous.cards);
  const after = totals(next.cards);
  const parts: string[] = [];
  for (const [id, item] of after) {
    const old = before.get(id);
    if (!old) parts.push(`+${item.qty} ${item.name}`);
    else if (old.qty !== item.qty) parts.push(`${item.name} ${old.qty}→${item.qty}`);
    else if (old.commander !== item.commander) parts.push(`${item.name} ${item.commander ? "set" : "unset"} as commander`);
    else if (old.printings !== item.printings) parts.push(`${item.name} printing changed`);
  }
  for (const [id, item] of before) {
    if (!after.has(id)) parts.push(`−${item.qty} ${item.name}`);
  }
  if (previous.name !== next.name) parts.push(`renamed to "${next.name}"`);
  if (previous.unresolvedEntries.length !== next.unresolvedEntries.length) {
    parts.push(`unresolved ${previous.unresolvedEntries.length}→${next.unresolvedEntries.length}`);
  }
  if (parts.length === 0) return "No card changes";
  const shown = parts.slice(0, 4).join(" · ");
  return parts.length > 4 ? `${shown} · +${parts.length - 4} more` : shown;
}

export function createBaselineHistory(draft: DeckDraft, now = draft.updatedAt): DeckRevisionHistory {
  if (draft.role !== "account") throw new Error("Guest drafts do not keep Deck revisions.");
  return {
    deckId: draft.id,
    role: "account",
    lastNumber: 1,
    revisions: [{ revision: 1, savedAt: now, snapshot: snapshotOf(draft), summary: "Baseline", restoredFrom: null }],
  };
}

export function latestRevision(history: DeckRevisionHistory): DeckRevision {
  return history.revisions[history.revisions.length - 1]!;
}

export interface RecordOptions {
  readonly now?: string;
  readonly coalesceMs?: number;
  /** Revision numbers referenced by a captured Game deck copy; never overwritten. */
  readonly pinned?: ReadonlySet<number>;
}

/**
 * Records the draft's current content. Rapid saves coalesce into the latest unpinned revision;
 * otherwise a new numbered revision is appended. Guest drafts are ignored.
 */
export function recordRevision(
  history: DeckRevisionHistory | null | undefined,
  draft: DeckDraft,
  options: RecordOptions = {},
): DeckRevisionHistory | null {
  if (draft.role !== "account") return history ?? null;
  const now = options.now ?? new Date().toISOString();
  if (!history) return createBaselineHistory(draft, now);
  const snapshot = snapshotOf(draft);
  const latest = latestRevision(history);
  if (sameSnapshot(latest.snapshot, snapshot)) return history;

  const window = options.coalesceMs ?? DEFAULT_COALESCE_MS;
  const age = Date.parse(now) - Date.parse(latest.savedAt);
  const canCoalesce =
    history.revisions.length > 1 &&
    !(options.pinned?.has(latest.revision) ?? false) &&
    latest.restoredFrom === null &&
    Number.isFinite(age) &&
    age >= 0 &&
    age < window;

  if (canCoalesce) {
    const before = history.revisions[history.revisions.length - 2]!;
    const merged: DeckRevision = {
      ...latest,
      savedAt: now,
      snapshot,
      summary: summarizeRevisionDiff(before.snapshot, snapshot),
    };
    return { ...history, revisions: [...history.revisions.slice(0, -1), merged] };
  }
  const number = history.lastNumber + 1;
  return {
    ...history,
    lastNumber: number,
    revisions: [
      ...history.revisions,
      { revision: number, savedAt: now, snapshot, summary: summarizeRevisionDiff(latest.snapshot, snapshot), restoredFrom: null },
    ],
  };
}

/** Restores an older revision as a NEW current revision; history is never overwritten. */
export function restoreRevision(
  history: DeckRevisionHistory,
  revision: number,
  now = new Date().toISOString(),
): { readonly history: DeckRevisionHistory; readonly snapshot: DeckRevisionSnapshot; readonly revision: number } {
  const source = history.revisions.find((item) => item.revision === revision);
  if (!source) throw new Error(`Deck revision r${revision} was not found.`);
  const number = history.lastNumber + 1;
  const snapshot = clone(source.snapshot);
  return {
    revision: number,
    snapshot,
    history: {
      ...history,
      lastNumber: number,
      revisions: [
        ...history.revisions,
        { revision: number, savedAt: now, snapshot: clone(snapshot), summary: `Restored r${revision}`, restoredFrom: revision },
      ],
    },
  };
}

export function applySnapshot(draft: DeckDraft, snapshot: DeckRevisionSnapshot, now: string): DeckDraft {
  const copy = clone(snapshot);
  return { ...draft, name: copy.name, cards: copy.cards, unresolvedEntries: copy.unresolvedEntries, updatedAt: now };
}

/** Drops old revisions beyond `keep`, never removing pinned revisions or the current one. */
export function pruneRevisions(
  history: DeckRevisionHistory,
  options: { readonly keep?: number; readonly pinned?: ReadonlySet<number> } = {},
): DeckRevisionHistory {
  const keep = Math.max(1, options.keep ?? DEFAULT_RETAINED_REVISIONS);
  const cutoff = history.revisions.length - keep;
  const revisions = history.revisions.filter(
    (item, index) => index >= cutoff || (options.pinned?.has(item.revision) ?? false),
  );
  return { ...history, revisions };
}

/** Migrates existing v1 drafts: every signed-in draft without history gets a baseline r1. */
export function ensureBaselines(
  store: DeckRevisionStore,
  drafts: readonly DeckDraft[],
): DeckRevisionStore {
  const next: Record<string, DeckRevisionHistory> = { ...store };
  for (const draft of drafts) {
    if (draft.role === "account" && !next[draft.id]) next[draft.id] = createBaselineHistory(draft);
  }
  return next;
}

/* Game deck copy staleness */

export interface GameCopyRevisionLink {
  readonly draftId: string;
  readonly revision: number;
}

export interface GameCopyStaleness {
  readonly state: "current" | "stale" | "missing";
  readonly capturedRevision: number;
  readonly currentRevision: number | null;
}

export function gameDeckCopyStaleness(
  link: GameCopyRevisionLink,
  history: DeckRevisionHistory | undefined,
): GameCopyStaleness {
  if (!history) return { state: "missing", capturedRevision: link.revision, currentRevision: null };
  const current = latestRevision(history).revision;
  const exists = history.revisions.some((item) => item.revision === link.revision);
  return {
    state: !exists ? "missing" : current === link.revision ? "current" : "stale",
    capturedRevision: link.revision,
    currentRevision: current,
  };
}

export function pinnedRevisionsFor(links: readonly GameCopyRevisionLink[], deckId: string): ReadonlySet<number> {
  return new Set(links.filter((link) => link.draftId === deckId).map((link) => link.revision));
}

/* Persistence */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidRevision(value: unknown): value is DeckRevision {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.revision) &&
    (value.revision as number) >= 1 &&
    typeof value.savedAt === "string" &&
    typeof value.summary === "string" &&
    (value.restoredFrom === null || Number.isSafeInteger(value.restoredFrom)) &&
    isRecord(value.snapshot) &&
    typeof value.snapshot.name === "string" &&
    Array.isArray(value.snapshot.cards) &&
    Array.isArray(value.snapshot.unresolvedEntries)
  );
}

function isValidHistory(key: string, value: unknown): value is DeckRevisionHistory {
  if (!isRecord(value) || value.role !== "account" || value.deckId !== key) return false;
  if (!Array.isArray(value.revisions) || value.revisions.length === 0) return false;
  if (!value.revisions.every(isValidRevision)) return false;
  const numbers = value.revisions.map((item) => item.revision);
  const ascending = numbers.every((n, i) => i === 0 || n > numbers[i - 1]!);
  return ascending && Number.isSafeInteger(value.lastNumber) && (value.lastNumber as number) >= numbers[numbers.length - 1]!;
}

/** Parses a stored revision payload; corrupt or Guest histories are rejected. */
export function parseRevisionStore(raw: string | null | undefined): DeckRevisionStore {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== REVISION_STORE_VERSION || !isRecord(parsed.histories)) return {};
    const store: Record<string, DeckRevisionHistory> = {};
    for (const [key, value] of Object.entries(parsed.histories)) {
      if (isValidHistory(key, value)) store[key] = value;
    }
    return store;
  } catch {
    return {};
  }
}

export function serializeRevisionStore(store: DeckRevisionStore): string {
  return JSON.stringify({ version: REVISION_STORE_VERSION, histories: store });
}

export interface DeckRevisionStorage {
  load(): DeckRevisionStore;
  save(store: DeckRevisionStore): boolean;
}

/** window.localStorage can itself throw (e.g. blocked site data), so look it up defensively. */
function defaultLocalStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createBrowserRevisionStorage(
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultLocalStorage(),
): DeckRevisionStorage {
  return {
    load() {
      if (!storage) return {};
      try {
        return parseRevisionStore(storage.getItem(REVISION_STORAGE_KEY));
      } catch {
        return {};
      }
    },
    save(store) {
      if (!storage) return true;
      try {
        storage.setItem(REVISION_STORAGE_KEY, serializeRevisionStore(store));
        return true;
      } catch {
        return false;
      }
    },
  };
}
