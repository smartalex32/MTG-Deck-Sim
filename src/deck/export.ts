import type { CardData } from "../cards/types.ts";
import type { CardLookup, Deck, DeckEntry, UnresolvedLine } from "./types.ts";
import { writeDeckFile, writeLibraryFile } from "./json.ts";

export const EXPORT_FORMATS = {
  text: { label: "Plain text", extension: "txt" },
  arena: { label: "MTG Arena", extension: "txt" },
  mtgo: { label: "MTGO", extension: "txt" },
  moxfield: { label: "Moxfield", extension: "txt" },
  archidekt: { label: "Archidekt", extension: "txt" },
  csv: { label: "CSV spreadsheet", extension: "csv" },
  forge: { label: "Forge", extension: "dck" },
  decklab: { label: "DeckLab file", extension: "json" },
} as const;
export type ExportFormat = keyof typeof EXPORT_FORMATS;

export interface ExportOptions {
  /** Include the maybeboard where the format has one. Default true. */
  readonly maybe?: boolean;
  /** Plain text only: write lines without a card exactly as they came in, for editing. */
  readonly raw?: boolean;
}

type Line = { readonly qty: number; readonly name: string; readonly entry?: DeckEntry; readonly card?: CardData; readonly categories: readonly string[]; readonly raw?: string };

export const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();
/** What stands for a line without a card while editing as text. */
export const asTyped = (line: UnresolvedLine) => oneLine(line.raw) || (oneLine(line.query) && `${line.qty} ${oneLine(line.query)}`);
const block = (title: string, lines: readonly string[]) => (lines.length ? [title, ...lines, ""] : []);

export function exportDeck(deck: Deck, lookup: CardLookup, format: ExportFormat, { maybe = true, raw = false }: ExportOptions = {}): string {
  if (format === "decklab") return writeDeckFile(maybe ? deck : { ...deck, entries: deck.entries.filter((entry) => entry.board !== "maybe") });

  // Lines without a card go out as typed, so an export never loses anything.
  const on = (board: DeckEntry["board"]): Line[] => [
    ...deck.entries.filter((entry) => entry.board === board).map((entry) => ({ qty: entry.qty, name: entry.name, entry, card: lookup(entry), categories: entry.categories })),
    ...deck.unresolved.filter((line) => line.board === board && (raw ? asTyped(line) : oneLine(line.query))).map((line: UnresolvedLine) => ({ qty: line.qty, name: oneLine(line.query), categories: line.categories, ...(raw && { raw: asTyped(line) }) })),
  ];
  const boards = { commander: on("commander"), main: on("main"), side: on("side"), maybe: maybe ? on("maybe") : [] };
  const plain = (line: Line) => `${line.qty} ${line.name}`;
  /** Most programs know two-part cards by their front, except true split cards. */
  const shortName = (line: Line) => (line.card && !/^(split|aftermath)$/.test(line.card.layout) ? line.name.split(" // ")[0]! : line.name);
  // The chosen printing can still be loading; another printing's code would be wrong.
  const printing = (line: Line) => (line.card && line.card.id === line.entry?.printingId ? line.card : undefined);
  const totals = (lines: readonly Line[], name: (line: Line) => string) => {
    const sums = new Map<string, number>();
    for (const line of lines) sums.set(name(line), (sums.get(name(line)) ?? 0) + line.qty);
    return [...sums].map(([key, qty]) => `${qty} ${key}`);
  };

  switch (format) {
    case "text": {
      const list = (lines: readonly Line[]) => [...totals(lines.filter((line) => !line.raw), (line) => line.name), ...lines.flatMap((line) => line.raw ?? [])];
      return [...block("Commander", list(boards.commander)), ...block("Deck", list(boards.main)), ...block("Sideboard", list(boards.side)), ...block("Maybeboard", list(boards.maybe))].join("\n");
    }
    case "arena": {
      const list = (lines: readonly Line[]) => totals(lines, (line) => shortName(line) + (printing(line) ? ` (${printing(line)!.set.toUpperCase()}) ${printing(line)!.collectorNumber}` : ""));
      return ["About", `Name ${oneLine(deck.name)}`, "", ...block("Commander", list(boards.commander)), ...block("Deck", list(boards.main)), ...block("Sideboard", list(boards.side))].join("\n");
    }
    case "mtgo": {
      // MTGO has no commander zone in its files: the commander travels as the sideboard.
      const list = (lines: readonly Line[]) => totals(lines, (line) => shortName(line).replace(" // ", "/"));
      return [...list(boards.main), "", ...list([...boards.commander, ...boards.side]), ""].join("\n");
    }
    case "moxfield": {
      const list = (lines: readonly Line[]) => lines.map((line) => plain(line) + (printing(line) ? ` (${printing(line)!.set.toUpperCase()}) ${printing(line)!.collectorNumber}` : "") + (line.entry?.foil ? " *F*" : ""));
      return [...block("Commander", list(boards.commander)), ...block("Deck", list(boards.main)), ...block("SIDEBOARD:", list(boards.side)), ...block("MAYBEBOARD:", list(boards.maybe))].join("\n");
    }
    case "archidekt": {
      const list = (lines: readonly Line[], board: string) =>
        lines.map((line) => {
          const tags = [board, ...line.categories.map((name) => withFlags(deck, name))].filter(Boolean).join(",");
          const code = printing(line) ? ` (${printing(line)!.set}) ${printing(line)!.collectorNumber}` : "";
          return `${line.qty}x ${line.name}${code}${line.entry?.foil ? " *F*" : ""}${tags ? ` [${tags}]` : ""}`;
        });
      return [
        ...list(boards.commander, "Commander{top}"),
        ...list(boards.main, ""),
        ...list(boards.side, "Sideboard"),
        ...list(boards.maybe, "Maybeboard{noDeck}{noPrice}"),
        "",
      ].join("\n");
    }
    case "csv": {
      const cell = (value: string | number) => (/[",\n;]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
      const rows = (Object.entries(boards) as [DeckEntry["board"], Line[]][]).flatMap(([board, lines]) =>
        lines.map((line) => [line.qty, line.name, printing(line)?.set ?? "", printing(line)?.collectorNumber ?? "", line.entry?.foil ? "foil" : "", board, line.categories.map((name) => withFlags(deck, name)).join("; "), line.entry?.printingId ?? ""]),
      );
      return [["Quantity", "Name", "Set code", "Collector number", "Foil", "Board", "Categories", "Scryfall ID"], ...rows].map((row) => row.map(cell).join(",")).join("\n") + "\n";
    }
    case "forge": {
      const clean = (value: string) => oneLine(value.replace(/[[\]|]/g, " "));
      const list = (lines: readonly Line[]) => totals(lines, (line) => clean(shortName(line)));
      const section = (title: string, lines: readonly string[]) => (lines.length ? [title, ...lines] : []);
      return [
        "[metadata]",
        `Name=${clean(deck.name) || "Untitled deck"}`,
        ...section("[Commander]", list(boards.commander)),
        "[Main]",
        ...list(boards.main),
        ...section("[Sideboard]", list(boards.side)),
        "",
      ].join("\n");
    }
  }
}

function withFlags(deck: Deck, name: string): string {
  const def = deck.categories.find((category) => category.name.toLowerCase() === name.toLowerCase());
  return `${oneLine(name.replace(/[,;[\]{}]/g, " "))}${def?.inDeck === false ? "{noDeck}" : ""}${def?.inPrice === false ? "{noPrice}" : ""}`;
}

export const exportLibrary = (decks: readonly Deck[]) => writeLibraryFile(decks);
