import { loadPart, openCache, type Part } from "../../download.ts";
export { sha256, verifyPart } from "../../download.ts";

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

export async function loadWasm(m: Manifest, signal: AbortSignal, progress: (bytes: number) => void): Promise<Blob> {
  const cache = await openCache("decklab-forge-", buildId(m));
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
