interface Part {
  readonly file: string;
  readonly size: number;
  readonly sha256: string;
}

export interface Manifest {
  readonly version: string;
  readonly upstream: string;
  readonly sourceUrl: string;
  readonly parts: readonly Part[];
}

export function parseManifest(value: unknown): Manifest {
  const m = value as Manifest;
  if (!m || typeof m.version !== "string" || !/^\d+\.\d+\.\d+[-.\w]*$/.test(m.version)
    || typeof m.upstream !== "string" || !/^[a-f0-9]{40}$/.test(m.upstream)
    || m.sourceUrl !== `https://github.com/witchesofthehill/manabrew/tree/${m.upstream}`
    || !Array.isArray(m.parts) || !m.parts.length || m.parts.some((part, i) =>
      part?.file !== `wasm-${i}.part` || !Number.isSafeInteger(part.size) || part.size <= 0 || part.size > 20 * 1024 * 1024
      || typeof part.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(part.sha256))) {
    throw new Error("The Forge download list is invalid. Check again or reinstall the browser engine.");
  }
  return m;
}

export const downloadSize = (m: Manifest) => m.parts.reduce((sum, part) => sum + part.size, 0);
export const buildId = (m: Manifest) => `${m.version}-${m.upstream}`;
export const engineRoot = (m: Manifest) => new URL(`./forge-web/${buildId(m)}/`, document.baseURI);

export async function sha256(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function verifyPart(part: Part, bytes: ArrayBuffer) {
  if (bytes.byteLength !== part.size || await sha256(bytes) !== part.sha256) {
    throw new Error(`Forge download ${part.file} is incomplete or damaged. Try again.`);
  }
}

async function openCache(m: Manifest) {
  const prefix = "decklab-forge-";
  const key = prefix + buildId(m);
  try {
    for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== key) await caches.delete(name);
    return await caches.open(key);
  } catch { return undefined; } // Storage can be disabled or full.
}

async function loadPart(url: URL, part: Part, cache: Cache | undefined, signal: AbortSignal, progress: (bytes: number) => void) {
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) {
    try {
      const bytes = await hit.arrayBuffer();
      await verifyPart(part, bytes);
      return bytes;
    } catch { await cache?.delete(url).catch(() => {}); }
  }
  signal.throwIfAborted();
  const bytes = new ArrayBuffer(part.size);
  try {
    // Bypass the HTTP cache on a miss so a bad response can't poison a retry.
    const response = await fetch(url, { signal, cache: "reload" });
    if (!response.ok || !response.body) throw new Error();
    const reader = response.body.getReader();
    let offset = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      new Uint8Array(bytes).set(value, offset);
      offset += value.length;
      progress(offset);
    }
    if (offset !== part.size) throw new Error();
  } catch {
    signal.throwIfAborted();
    throw new Error(`Could not download all of ${part.file}. Check your connection and try again.`);
  }
  await verifyPart(part, bytes);
  await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}

export async function loadWasm(m: Manifest, signal: AbortSignal, progress: (bytes: number) => void): Promise<Blob> {
  const cache = await openCache(m);
  const parts = [];
  let loaded = 0;
  for (const part of m.parts) {
    signal.throwIfAborted();
    parts.push(await loadPart(new URL(part.file, engineRoot(m)), part, cache, signal, (bytes) => progress(loaded + bytes)));
    loaded += part.size;
    progress(loaded);
  }
  try {
    const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream("gzip"), { signal });
    return await new Response(stream, { headers: { "Content-Type": "application/wasm" } }).blob();
  } catch {
    signal.throwIfAborted();
    throw new Error("Forge could not unpack the download. Check for an updated engine and try again.");
  }
}
