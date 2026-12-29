export interface Part {
  readonly file: string;
  readonly size: number;
  readonly sha256: string;
}

export async function sha256(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function verifyPart(part: Part, bytes: ArrayBuffer) {
  if (bytes.byteLength !== part.size || await sha256(bytes) !== part.sha256) {
    throw new Error(`Download ${part.file} is incomplete or damaged. Try again.`);
  }
}

export async function openCache(prefix: string, id: string) {
  const key = prefix + id;
  try {
    for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== key) await caches.delete(name);
    return await caches.open(key);
  } catch { return undefined; } // Storage can be disabled or full.
}

export async function loadPart(url: URL, part: Part, cache: Cache | undefined, signal: AbortSignal, progress: (bytes: number) => void) {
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
