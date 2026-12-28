import type { ParsedDeck } from "../../../deck/import.ts";
import { fetchDeckUrl, importDecklist, parseDeckUrl } from "../../../deck/import.ts";
import { plural } from "../../../format.ts";

export interface Source { readonly name: string; readonly text: string }
export const FILE_TYPES = ".txt,.csv,.dck,.dek,.cod,.json,text/plain,text/csv,application/json";

/** Above this a file is listed by name instead of shown in the text field. */
const SHOW_LIMIT = 60_000;
export const fitsField = (source: Source) => source.text.length <= SHOW_LIMIT;

export const readFiles = (files: readonly File[]): Promise<Source[]> =>
  Promise.all(files.map(async (file) => ({ name: file.name.replace(/\.[^.]+$/, ""), text: await file.text() })));

const isLink = (text: string) => parseDeckUrl(text) !== null || /^https?:\/\/\S+$/.test(text.trim());

const countOf = (parsed: ParsedDeck) =>
  parsed.decks ? parsed.decks.reduce((sum, deck) => sum + deck.entries.reduce((total, entry) => total + entry.qty, 0), 0) : parsed.lines.reduce((sum, line) => sum + (line.error ? 0 : line.qty ?? 0), 0);

/** One line saying what the field holds. */
export function describe(text: string): { text: string; ok: boolean } | null {
  if (!text.trim()) return null;
  const link = parseDeckUrl(text);
  if (link) return { text: `${link.site[0].toUpperCase()}${link.site.slice(1)} deck link`, ok: true };
  if (isLink(text)) return { text: "This link is not a deck page DeckLab knows. Paste the card list instead.", ok: false };
  const parsed = importDecklist(text);
  const count = countOf(parsed);
  if (!count) return { text: "No cards found. Use one card per line, like 1 Sol Ring.", ok: false };
  const bad = parsed.lines.filter((line) => line.error).length;
  const decks = parsed.decks && parsed.decks.length > 1 ? `${parsed.decks.length} decks, ` : "";
  return { text: `${parsed.detected}, ${decks}${plural(count, "card")}${bad ? `, ${plural(bad, "line")} to check` : ""}`, ok: true };
}

type ReadResult = { decks: ParsedDeck[] } | { steps: readonly string[]; site: string; detail?: string } | { message: string };

/** Turns pasted text, files or a link into parsed decks. A saved library becomes one per deck. */
export async function readSources(sources: readonly Source[], signal: AbortSignal): Promise<ReadResult> {
  const decks: ParsedDeck[] = [];
  for (const { name, text } of sources) {
    if (isLink(text)) {
      const result = await fetchDeckUrl(text, undefined, { signal });
      if (result.kind === "bad-link") return { message: result.message };
      if (result.kind === "needs-paste") return { steps: result.howTo, site: result.site, detail: result.detail };
      decks.push(result.parsed);
      continue;
    }
    const parsed = importDecklist(text);
    if (parsed.decks) decks.push(...parsed.decks.map((deck) => ({ ...parsed, name: deck.name, decks: [deck] })));
    else if (parsed.lines.length) decks.push(name && !parsed.name ? { ...parsed, name } : parsed);
  }
  return decks.length ? { decks } : { message: "No cards found. Use one card per line, like 1 Sol Ring." };
}
