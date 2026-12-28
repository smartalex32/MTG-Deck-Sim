import { cardStore, type CardStore } from "../cards/store.ts";
import { indexedDbKv, KvConflict, webStorageKv, type KvBackend, type KvChange } from "../cards/kv.ts";
import type { Deck } from "./types.ts";
import { retryOffline } from "./import.ts";
import { readDeck, readDeckFile } from "./json.ts";
import { LEGACY_KEY, readLegacyDecks } from "./legacy.ts";
import { mergeDecks } from "./merge.ts";
import { newId } from "./model.ts";

const DB = "decklab-library";
const COALESCE_MS = 30_000;
const MAX_COALESCE_MS = 5 * 60_000; // Long steady editing still leaves a trail.
const KEEP_REVISIONS = 50;
const KEEP_REMOVED_MS = 30 * 24 * 60 * 60_000;
const RETRY_MS = 5_000;
const LOOKUP_RETRY_MS = 60_000;

interface DeckRecord {
  readonly deck: Deck;
  readonly removedAt: number | null;
  /** Goes up by one with every write, so a tab can tell that another one wrote first. */
  readonly rev?: number;
}

export interface DeckRevision {
  readonly id: string;
  readonly savedAt: string;
  /** Snapshot name, or null for an automatic one. Named revisions are never pruned. */
  readonly label: string | null;
  readonly deck: Deck;
}

type SaveState = "saved" | "saving" | "error";
type WebStorage = Parameters<typeof webStorageKv>[0];
type Channel = Pick<BroadcastChannel, "postMessage" | "onmessage">;

interface LibraryOptions {
  readonly backend?: Promise<KvBackend | null>;
  readonly storage?: WebStorage | null;
  readonly channel?: Channel | null;
  readonly cards?: CardStore;
  readonly now?: () => number;
}

/** Null for damaged data, which then counts as nothing stored. */
function readRecord(stored: unknown, id?: string): DeckRecord | null {
  const record = stored as DeckRecord | null | undefined;
  const deck = readDeck(record?.deck);
  return deck && (id === undefined || deck.id === id) ? { deck, removedAt: record!.removedAt ?? null, rev: record!.rev ?? 0 } : null;
}

function browserStorage(): WebStorage | null {
  try {
    return globalThis.window?.localStorage ?? null;
  } catch {
    return null; // Site data is blocked.
  }
}

export function createLibrary(options: LibraryOptions = {}) {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const backend = options.backend ?? indexedDbKv(DB, ["decks", "revisions", "meta"]);
  const channel = options.channel === undefined ? (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(DB) : null) : options.channel;
  const cards = options.cards ?? cardStore;
  const now = options.now ?? Date.now;

  const records = new Map<string, DeckRecord>();
  /** The stored version each record builds on. The same object as in `records` when there is nothing to write. */
  const synced = new Map<string, DeckRecord>();
  const lastRevision = new Map<string, { key: string; startedAt: number; at: number }>();
  const pending = new Map<string, KvChange>();
  const listeners = new Set<() => void>();
  let kv: KvBackend | null = null;
  let version = 0;
  let sorted: readonly Deck[] | null = null;
  let saveState: SaveState = "saved";
  let flushing: Promise<void> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let lookupTimer: ReturnType<typeof setTimeout> | undefined;

  function changed() {
    version += 1;
    sorted = null;
    for (const listener of listeners) listener();
  }

  function setSaveState(next: SaveState) {
    if (saveState === next) return;
    saveState = next;
    changed();
  }

  /* ---------- writing ---------- */

  function queue(...changes: KvChange[]) {
    for (const change of changes) pending.set(`${change.store}/${change.key}`, change);
    void flush();
  }

  const setRecord = (record: DeckRecord): KvChange => {
    records.set(record.deck.id, record);
    return { store: "decks", key: record.deck.id, value: record };
  };

  const isAutomatic = (change: KvChange) => change.store === "revisions" && (change.value as DeckRevision | undefined)?.label === null;

  /** Gives a deck change its next version, and lets it through only on top of the version it was made from. */
  function versioned(change: KvChange): KvChange {
    if (change.store !== "decks") return change;
    const base = synced.get(change.key)?.rev ?? 0;
    const record = records.get(change.key);
    const value = record && { ...record, rev: base + 1 };
    if (value) records.set(change.key, value);
    return { ...change, value, check: (stored) => (readRecord(stored, change.key)?.rev ?? 0) === base };
  }

  function written(changes: readonly KvChange[]) {
    const decks = changes.filter((change) => change.store === "decks");
    for (const { key, value } of decks) {
      if (value) synced.set(key, value as DeckRecord);
      else synced.delete(key);
    }
    // Only the ids: the other tabs read what is stored by the time the message arrives.
    if (decks.length) channel?.postMessage(decks.map((change) => change.key));
  }

  const readRecords = async (source: KvBackend | null, id?: string) => ((await source?.all("decks", id)) ?? []).flatMap((stored) => readRecord(stored, id) ?? []);

  /** Redoes waiting edits on top of what another tab stored in the meantime. */
  async function rebase() {
    for (const { store, key } of [...pending.values()]) {
      if (store !== "decks") continue;
      const [theirs] = await readRecords(kv, key);
      const base = synced.get(key);
      const mine = records.get(key);
      if (theirs) synced.set(key, theirs);
      else synced.delete(key);
      if (!theirs || theirs.rev === (base?.rev ?? 0)) continue;
      if (mine) {
        const deck = mergeDecks(base?.deck, mine.deck, theirs.deck);
        records.set(key, { deck, removedAt: mine.removedAt === (base?.removedAt ?? null) ? theirs.removedAt : mine.removedAt });
        // The newest automatic version in the history is the deck as it really was saved.
        for (const [path, change] of pending) if (isAutomatic(change) && (change.value as DeckRevision).deck === mine.deck) pending.set(path, { ...change, value: { ...(change.value as DeckRevision), deck } });
      } else {
        // An expired deck was about to be cleared away, but it is in use again.
        records.set(key, theirs);
        for (const [path, change] of pending) if (path === `decks/${key}` || (change.value === undefined && change.key.startsWith(`${key}/`))) pending.delete(path);
      }
    }
    changed();
  }

  async function writeAll() {
    clearTimeout(retryTimer);
    setSaveState("saving");
    await loaded;
    while (pending.size) {
      let batch = [...pending];
      pending.clear();
      const changes = batch.map(([, change]) => versioned(change));
      try {
        if (!kv) throw new Error("No storage");
        await kv.write(changes).catch(async (error: unknown) => {
          if (error instanceof KvConflict) throw error;
          // When space runs out, the decks themselves matter more than their history. Deleting always helps.
          const vital = changes.filter((change) => change.store !== "revisions" || change.value === undefined);
          if (!vital.length && changes.every(isAutomatic)) return;
          if (!vital.length || vital.length === changes.length) throw error;
          await kv!.write(vital);
          // A snapshot was asked for by name, so it keeps waiting and shows as not saved.
          batch = batch.filter(([, change]) => change.store === "revisions" && change.value !== undefined && !isAutomatic(change));
          if (!batch.length) return;
          written(vital);
          throw error;
        });
      } catch (error) {
        for (const [key, change] of batch) if (!pending.has(key)) pending.set(key, change);
        if (error instanceof KvConflict && (await rebase().then(() => true, () => false))) continue;
        setSaveState("error");
        retryTimer = setTimeout(() => void flush(), RETRY_MS);
        (retryTimer as { unref?: () => void }).unref?.();
        return;
      }
      written(changes);
    }
    setSaveState("saved");
  }

  /** Writes everything waiting. Resolves when done, or when storage refused (see saveState). */
  function flush(): Promise<void> {
    return (flushing ??= writeAll().finally(() => {
      flushing = null;
      // An edit can arrive just as the last write ends.
      if (pending.size && saveState !== "error") void flush();
    }));
  }

  function revisionChange(deck: Deck, label: string | null): KvChange {
    const at = now();
    const last = lastRevision.get(deck.id);
    const joins = label === null && last && at - last.at < COALESCE_MS && at - last.startedAt < MAX_COALESCE_MS;
    const key = joins ? last.key : `${deck.id}/${new Date(at).toISOString()}-${newId().slice(0, 6)}`;
    if (label === null) lastRevision.set(deck.id, { key, startedAt: joins ? last.startedAt : at, at });
    else lastRevision.delete(deck.id);
    if (!joins) void prune(deck.id);
    const revision: DeckRevision = { id: key, savedAt: new Date(at).toISOString(), label, deck };
    return { store: "revisions", key, value: revision };
  }

  async function prune(deckId: string) {
    await flush();
    const old = (await revisions(deckId)).filter((revision) => revision.label === null).slice(KEEP_REVISIONS);
    if (old.length) queue(...old.map((revision) => ({ store: "revisions", key: revision.id })));
  }

  /* ---------- loading ---------- */

  const revisionOf = (deck: Deck, label: string): KvChange => {
    const key = `${deck.id}/${deck.updatedAt}-start`;
    return { store: "revisions", key, value: { id: key, savedAt: deck.updatedAt, label, deck } satisfies DeckRevision };
  };

  /** Leftovers of the storage fallback, dropped once they are in the database. */
  const strays: KvChange[] = [];

  const loaded: Promise<void> = (async () => {
    let database = await backend.catch(() => null);
    const local = storage && webStorageKv(storage, DB);
    // A database that can't be read must not be written either: carried-over decks would replace newer ones.
    const stored = await readRecords(database).catch(() => {
      database = null;
      return [];
    });
    kv = database ?? local;
    const start: KvChange[] = [];
    for (const record of database ? stored : await readRecords(local).catch(() => [])) {
      if (records.has(record.deck.id)) continue;
      records.set(record.deck.id, record);
      synced.set(record.deck.id, record);
    }
    if (database && local) {
      // Decks saved while the database was unavailable.
      for (const revision of (await local.all("revisions").catch(() => [])) as DeckRevision[]) {
        const change = { store: "revisions", key: revision.id };
        strays.push(change);
        start.push({ ...change, value: revision });
      }
      for (const record of await readRecords(local).catch(() => [])) {
        strays.push({ store: "decks", key: record.deck.id });
        const current = records.get(record.deck.id);
        if (!current || current.deck.updatedAt < record.deck.updatedAt) start.push(setRecord(record));
      }
    }
    for (const { deck, removedAt } of [...records.values()]) {
      if (removedAt === null || now() - removedAt < KEEP_REMOVED_MS) continue;
      records.delete(deck.id);
      const history = ((await kv?.all("revisions", `${deck.id}/`).catch(() => [])) ?? []) as DeckRevision[];
      start.push({ store: "decks", key: deck.id }, ...history.map((revision) => ({ store: "revisions", key: revision.id })));
    }
    // Unknown counts as moved: decks deleted long ago must not come back.
    const migrated = await kv?.all("meta", "migrated-v1").catch(() => null);
    if (migrated?.length === 0 && storage) {
      try {
        for (const deck of readLegacyDecks(storage.getItem(LEGACY_KEY))) if (!records.has(deck.id)) start.push(setRecord({ deck, removedAt: null }), revisionOf(deck, "Before the new DeckLab"));
        start.push({ store: "meta", key: "migrated-v1", value: new Date(now()).toISOString() });
      } catch {
        // Not readable right now. Without the marker, the next visit tries again.
      }
    }
    for (const change of start) pending.set(`${change.store}/${change.key}`, change);
    changed();
  })();

  /** Decks are loaded and any older DeckLab decks are carried over. */
  const ready: Promise<void> = loaded.then(async () => {
    if (pending.size) await flush();
    if (strays.length && saveState === "saved") {
      // A full disk can turn history away, and then this is the only copy.
      const safe = new Set(((await kv!.all("revisions").catch(() => [])) as DeckRevision[]).map((revision) => revision.id));
      await webStorageKv(storage!, DB).write(strays.filter((change) => change.store === "decks" || safe.has(change.key))).catch(() => {});
    }
    void fixOffline();
  });

  /** Looks up cards that were added or migrated without a connection. */
  async function fixOffline() {
    for (const { deck } of [...records.values()]) {
      for (let current = get(deck.id); current; current = get(deck.id)) {
        const next = await retryOffline(current, cards).catch(() => current!);
        if (get(deck.id) !== current) continue; // Edited meanwhile: redo it on the new version.
        if (next !== current) save(next);
        break;
      }
    }
    lookupLater();
  }

  /** Scryfall can also be too busy to answer while the browser never went offline. */
  function lookupLater() {
    if (lookupTimer || ![...records.values()].some(({ deck, removedAt }) => removedAt === null && deck.unresolved.some((line) => line.reason === "offline" && line.query.trim()))) return;
    lookupTimer = setTimeout(() => { lookupTimer = undefined; void fixOffline(); }, LOOKUP_RETRY_MS);
    (lookupTimer as { unref?: () => void }).unref?.();
  }
  if (typeof window !== "undefined") window.addEventListener("online", () => void fixOffline());

  /** Takes over what another tab stored. An edit still waiting here is merged when it is written. */
  async function refresh(ids: readonly string[]) {
    await loaded;
    for (const id of ids) {
      const [stored] = await readRecords(kv, id);
      const current = records.get(id);
      if (current !== synced.get(id)) continue;
      if (stored ? stored.rev! <= (current?.rev ?? -1) : !current || current.removedAt === null) continue;
      lastRevision.delete(id);
      if (stored) {
        records.set(id, stored);
        synced.set(id, stored);
      } else {
        records.delete(id);
        synced.delete(id);
      }
      changed();
    }
  }
  if (channel) channel.onmessage = (event: MessageEvent<string[]>) => void refresh(event.data).catch(() => {});

  /* ---------- public ---------- */

  function get(id: string): Deck | undefined {
    const record = records.get(id);
    return record && record.removedAt === null ? record.deck : undefined;
  }

  /** All decks, last edited first. The array stays the same until something changes. */
  function list(): readonly Deck[] {
    return (sorted ??= [...records.values()].filter((record) => record.removedAt === null).map((record) => record.deck).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)));
  }

  function store(deck: Deck, label: string | null): Deck {
    const saved = { ...deck, updatedAt: new Date(now()).toISOString() };
    queue(setRecord({ deck: saved, removedAt: null }), revisionChange(saved, label));
    changed();
    lookupLater();
    return saved;
  }

  /** Saves at once in memory and in the background on disk. Returns the stored deck. */
  function save(deck: Deck): Deck {
    return get(deck.id) === deck ? deck : store(deck, null);
  }

  function setRemoved(id: string, removedAt: number | null) {
    const record = records.get(id);
    if (!record) return;
    queue(setRecord({ ...record, removedAt }));
    changed();
  }

  /** Newest first. */
  async function revisions(deckId: string): Promise<DeckRevision[]> {
    await loaded;
    const stored = ((await kv?.all("revisions", `${deckId}/`).catch(() => [])) ?? []) as DeckRevision[];
    return stored.reverse();
  }

  async function restoreRevision(deckId: string, revisionId: string): Promise<Deck | undefined> {
    await flush();
    const revision = (await revisions(deckId)).find((item) => item.id === revisionId);
    if (!revision) return undefined;
    const when = new Date(revision.savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    return store(revision.deck, `Restored ${revision.label ?? when}`);
  }

  /**
   * Adds the decks of a backup. When a deck exists in both, the newer one is used and the
   * other is kept in its history.
   */
  async function restoreBackup(source: string | readonly Deck[]): Promise<{ added: number; updated: number; kept: number }> {
    await loaded;
    let decks: readonly Deck[] | null;
    try {
      decks = typeof source === "string" ? readDeckFile(JSON.parse(source)) : source;
    } catch {
      decks = null;
    }
    if (!decks) throw new Error("This is not a DeckLab backup.");
    const result = { added: 0, updated: 0, kept: 0 };
    for (const deck of decks) {
      const current = records.get(deck.id);
      const label = "From backup";
      if (!current || current.removedAt !== null) {
        queue(setRecord({ deck, removedAt: null }), revisionOf(deck, label));
        result.added += 1;
      } else if (current.deck.updatedAt >= deck.updatedAt) {
        if (current.deck.updatedAt !== deck.updatedAt) queue(revisionOf(deck, label));
        result.kept += 1;
      } else {
        queue(revisionOf(current.deck, "Before backup"), setRecord({ deck, removedAt: null }), revisionOf(deck, label));
        result.updated += 1;
      }
    }
    changed();
    await flush();
    return result;
  }

  return {
    ready,
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get,
    list,
    save,
    /** Can be undone with restore() for 30 days. */
    remove: (id: string) => setRemoved(id, now()),
    restore: (id: string) => setRemoved(id, null),
    removed: (): Deck[] => [...records.values()].filter((record) => record.removedAt !== null).map((record) => record.deck),
    saveState: () => saveState,
    flush,
    revisions,
    restoreRevision,
    /** Keeps the deck as it is now under a name. */
    snapshot(deckId: string, name: string) {
      const deck = get(deckId);
      if (deck) queue(revisionChange(deck, name.trim() || "Snapshot"));
    },
    restoreBackup,
    /** Asks the browser not to clear saved decks when space is short. */
    requestPersistence: async (): Promise<boolean> => (await globalThis.navigator?.storage?.persist?.().catch(() => false)) ?? false,
  };
}

export const library = createLibrary();
