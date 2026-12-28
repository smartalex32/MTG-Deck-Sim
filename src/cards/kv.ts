// Smallest storage port the card cache and the deck library need, plus its backends.

export interface KvChange {
  readonly store: string;
  readonly key: string;
  /** undefined deletes the key. */
  readonly value?: unknown;
  /** Looks at what is stored right now. False refuses the whole write with a KvConflict. */
  readonly check?: (stored: unknown) => boolean;
}

/** Someone else wrote first. */
export class KvConflict extends Error {}

export interface KvBackend {
  /** Every value whose key starts with `prefix`, in key order. */
  all(store: string, prefix?: string): Promise<unknown[]>;
  /** Applies all changes or none. Rejects when they could not be stored, or a check failed. */
  write(changes: readonly KvChange[]): Promise<void>;
}

export function memoryKv(): KvBackend {
  const stores = new Map<string, Map<string, unknown>>();
  const open = (name: string) => {
    const store = stores.get(name) ?? new Map<string, unknown>();
    stores.set(name, store);
    return store;
  };
  return {
    async all(store, prefix = "") {
      return [...open(store)].filter(([key]) => key.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, value]) => value);
    },
    async write(changes) {
      if (changes.some(({ store, key, check }) => check && !check(open(store).get(key)))) throw new KvConflict();
      for (const { store, key, value } of changes) {
        if (value === undefined) open(store).delete(key);
        else open(store).set(key, value);
      }
    },
  };
}

type WebStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export function webStorageKv(storage: WebStorage, dbName: string): KvBackend {
  const path = (store: string, key: string) => `${dbName}/${store}/${key}`;
  return {
    async all(store, prefix = "") {
      const start = path(store, prefix);
      const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!).filter((key) => key.startsWith(start));
      return keys.sort().map((key) => JSON.parse(storage.getItem(key)!));
    },
    async write(changes) {
      const stored = ({ store, key }: KvChange) => JSON.parse(storage.getItem(path(store, key)) ?? "null") as unknown;
      if (changes.some((change) => change.check && !change.check(stored(change)))) throw new KvConflict();
      const undo: [string, string | null][] = [];
      try {
        for (const { store, key, value } of changes) {
          const full = path(store, key);
          undo.push([full, storage.getItem(full)]);
          if (value === undefined) storage.removeItem(full);
          else storage.setItem(full, JSON.stringify(value));
        }
      } catch (error) {
        for (const [key, value] of undo.reverse()) value === null ? storage.removeItem(key) : storage.setItem(key, value);
        throw error;
      }
    },
  };
}

function openDb(name: string, stores: readonly string[]): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      for (const store of stores) request.result.createObjectStore(store);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Storage is blocked by another tab."));
  });
}

/** Resolves to null when IndexedDB is missing or refuses to open. */
export async function indexedDbKv(name: string, stores: readonly string[]): Promise<KvBackend | null> {
  let db: Promise<IDBDatabase> | null = null;
  const connect = () =>
    (db ??= openDb(name, stores).then((opened) => {
      const forget = () => (db = null);
      opened.onclose = forget;
      opened.onversionchange = () => {
        opened.close();
        forget();
      };
      return opened;
    }));

  async function run<T>(mode: IDBTransactionMode, names: string[], work: (tx: IDBTransaction) => () => T): Promise<T> {
    const attempt = async () => {
      const tx = (await connect()).transaction(names, mode);
      return new Promise<T>((resolve, reject) => {
        const result = work(tx);
        tx.oncomplete = () => resolve(result());
        tx.onabort = () => reject(tx.error ?? new Error("Storage was interrupted."));
      });
    };
    try {
      return await attempt();
    } catch (error) {
      if ((error as DOMException).name === "QuotaExceededError") throw error;
      db = null; // Safari can drop the connection while the page is in the background.
      return attempt();
    }
  }

  try {
    if (typeof indexedDB === "undefined") return null;
    await connect();
  } catch {
    return null;
  }
  return {
    all: (store, prefix = "") =>
      run("readonly", [store], (tx) => {
        const request = tx.objectStore(store).getAll(prefix ? IDBKeyRange.bound(prefix, `${prefix}\uffff`) : undefined);
        return () => request.result as unknown[];
      }),
    async write(changes) {
      if (!changes.length) return;
      const written = await run("readwrite", [...new Set(changes.map((change) => change.store))], (tx) => {
        const checks = changes.filter((change) => change.check);
        let open = checks.length;
        const apply = () => {
          for (const { store, key, value } of changes) {
            if (value === undefined) tx.objectStore(store).delete(key);
            else tx.objectStore(store).put(value, key);
          }
        };
        if (!open) apply();
        for (const { store, key, check } of checks) {
          const request = tx.objectStore(store).get(key);
          request.onsuccess = () => {
            if (check!(request.result) && !(open -= 1)) apply();
          };
        }
        return () => !open;
      });
      if (!written) throw new KvConflict();
    },
  };
}
