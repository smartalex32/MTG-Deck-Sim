import type { Catalog } from "./catalog.ts";
import type { CardData } from "./types.ts";

export type Local = { [K in keyof Catalog]: (...args: Parameters<Catalog[K]>) => Promise<ReturnType<Catalog[K]> | undefined> } & {
  /** Whether it is loaded, or will not load at all, after at most a second. */
  soon?: () => Promise<boolean>;
};
const dates = new WeakMap<CardData, number>();
export const dataDate = (card: CardData) => dates.get(card);

let settled: () => void;
const settling = new Promise<void>((done) => { settled = done; });

function start() {
  const worker = new Worker(new URL("./local.worker.ts", import.meta.url), { type: "module" });
  const root = new URL("./card-data/", document.baseURI).href;
  const waiting = new Map<number, (value: unknown) => void>();
  let sequence = 0;
  let failed = false;
  function disable() {
    failed = true;
    settled();
    worker.terminate();
    for (const resolve of waiting.values()) resolve(undefined);
    waiting.clear();
  }
  worker.onerror = worker.onmessageerror = disable;
  worker.onmessage = ({ data: { ready, id, date, result, failed } }) => {
    if (failed) return disable();
    if (ready) return settled();
    const cards = result?.cards ?? (Array.isArray(result) ? result : []);
    for (const card of cards) if (typeof card === "object") dates.set(card, date);
    waiting.get(id)?.(result);
    waiting.delete(id);
  };
  return <K extends keyof Catalog>(method: K, ...args: Parameters<Catalog[K]>) =>
    new Promise<ReturnType<Catalog[K]> | undefined>((resolve) => {
      if (failed) return resolve(undefined);
      const id = sequence++;
      waiting.set(id, (value) => resolve(value as ReturnType<Catalog[K]>));
      try { worker.postMessage({ id, method, args, root }); } catch { disable(); }
    });
}

let pending: Promise<ReturnType<typeof start> | void> | undefined;
async function ask<K extends keyof Catalog>(method: K, ...args: Parameters<Catalog[K]>) {
  if (typeof Worker === "undefined") return;
  pending ??= new Promise<void>((done) => {
    if (document.hidden) done();
    else requestAnimationFrame(() => setTimeout(done, 0));
  }).then(start).catch(() => settled());
  return (await pending)?.(method, ...args);
}

export const local: Local = {
  soon() {
    if (typeof Worker === "undefined") return Promise.resolve(true);
    void ask("byIds", []); // Starts the download.
    return Promise.race([settling.then(() => true), new Promise<boolean>((done) => setTimeout(done, 1000, false))]);
  },
  resolve: (refs) => ask("resolve", refs),
  byIds: (ids) => ask("byIds", ids),
  byTokens: (ids) => ask("byTokens", ids),
  byOracle: (ids) => ask("byOracle", ids),
  autocomplete: (query) => ask("autocomplete", query),
  search: (query, options) => ask("search", query, options),
};
