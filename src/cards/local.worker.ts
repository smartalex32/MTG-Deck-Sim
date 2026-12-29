import { loadCatalog } from "./data.ts";
import type { Catalog } from "./catalog.ts";

let loaded: ReturnType<typeof loadCatalog> | undefined;
self.onmessage = async ({ data: { root, id, method, args } }) => {
  try {
    const { catalog, date } = await (loaded ??= loadCatalog(new URL(root)));
    self.postMessage({ ready: true });
    const run = catalog[method as keyof Catalog] as (...args: unknown[]) => unknown;
    self.postMessage({ id, date, result: run(...args) });
  } catch {
    self.postMessage({ failed: true });
  }
};
