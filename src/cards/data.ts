import { loadPart, openCache, type Part } from "../download.ts";
import { SCHEMA, unpack, type Row } from "./codec.ts";
import { createCatalog } from "./catalog.ts";
import type { CardData } from "./types.ts";

interface Manifest extends Part { schema: number; date: string }

export async function loadCatalog(root: URL) {
  const signal = AbortSignal.timeout(60000);
  const response = await fetch(new URL("manifest.json", root), { cache: "no-cache", signal });
  if (!response.ok) throw new Error("Missing card list");
  const m: Manifest = await response.json();
  const date = Date.parse(m.date);
  if (m.schema !== SCHEMA || !Number.isFinite(date) || !/^[a-f0-9]{64}$/.test(m.sha256)
      || m.file !== `cards-${m.sha256}.part` || !Number.isSafeInteger(m.size) || m.size < 1 || m.size >= 20 * 1024 * 1024) {
    throw new Error("Invalid card list");
  }
  const cache = await openCache("decklab-cards-", m.sha256);
  const bytes = await loadPart(new URL(m.file, root), m, cache, signal, () => {});
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).getReader();
  let tables: CardData["legalities"][] | undefined;
  let tail = "";
  const rows: Row[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (tail + value).split("\n");
    tail = lines.pop()!;
    for (const line of lines) {
      const row = JSON.parse(line);
      if (!tables) tables = row;
      else {
        row.card = unpack(row.card, tables);
        rows.push(row);
      }
    }
  }
  if (tail || rows.length < 35000) throw new Error("Incomplete card list");
  return { catalog: createCatalog(rows), date };
}
