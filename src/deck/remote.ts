import type { Board, CategoryDef } from "./types.ts";
import { asFormat, isObject } from "./json.ts";
import { boardFromCategories, formatFromName, type ParsedDeck, type ParsedLine } from "./parsed.ts";

/* ---------- deck links ---------- */

interface Site {
  readonly name: string;
  readonly host: RegExp;
  readonly path: RegExp;
  readonly howTo: readonly string[];
}

const SITES = {
  archidekt: {
    name: "Archidekt",
    host: /^(?:www\.)?archidekt\.com$/,
    path: /^\/(?:api\/)?decks\/(\d{1,12})(?:\/|$)/,
    howTo: ["Open the deck on Archidekt.", "Choose Export deck, then Text.", "Turn on set codes and categories.", "Copy the text and paste it here."],
  },
  moxfield: {
    name: "Moxfield",
    host: /^(?:www\.)?moxfield\.com$/,
    path: /^\/decks\/([\w-]{6,40})(?:\/|$)/,
    howTo: ["Open the deck on Moxfield.", "Choose More, then Export.", "Choose Copy for Moxfield.", "Paste it here."],
  },
  tappedout: {
    name: "TappedOut",
    host: /^(?:www\.)?tappedout\.net$/,
    path: /^\/mtg-decks\/([\w-]+)/,
    howTo: ["Open the deck on TappedOut.", "Choose Download / Export, then Text.", "Copy the list and paste it here."],
  },
  mtggoldfish: {
    name: "MTGGoldfish",
    host: /^(?:www\.)?mtggoldfish\.com$/,
    path: /^\/(?:deck|archetype)\/([\w-]+)/,
    howTo: ["Open the deck on MTGGoldfish.", "Choose Download, then Text file.", "Paste the text or drop the file here."],
  },
  deckstats: {
    name: "Deckstats",
    host: /^(?:www\.)?deckstats\.net$/,
    path: /^\/decks\/(\d+\/[\w-]+)/,
    howTo: ["Open the deck on Deckstats.", "Choose Export, then Text.", "Copy the list and paste it here."],
  },
  manabox: {
    name: "ManaBox",
    host: /^(?:www\.)?manabox\.app$/,
    path: /^\/decks\/([\w-]+)/,
    howTo: ["Open the deck in ManaBox.", "Choose Share, then export as text or CSV.", "Paste the text or drop the file here."],
  },
  aetherhub: {
    name: "AetherHub",
    host: /^(?:www\.)?aetherhub\.com$/,
    path: /^\/Deck\/(?:Public\/)?([\w-]+)/i,
    howTo: ["Open the deck on AetherHub.", "Choose Export.", "Copy the list and paste it here."],
  },
  edhrec: {
    name: "EDHREC",
    host: /^(?:www\.)?edhrec\.com$/,
    path: /^\/(?:deckpreview|average-decks)\/([\w-]+)/,
    howTo: ["Open the deck on EDHREC.", "Choose Copy to clipboard.", "Paste it here."],
  },
} as const satisfies Record<string, Site>;

export type DeckSite = keyof typeof SITES;
export interface DeckLink {
  readonly site: DeckSite;
  readonly id: string;
}

export function parseDeckUrl(input: string): DeckLink | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  for (const [site, { host, path }] of Object.entries(SITES)) {
    const id = host.test(url.hostname) ? path.exec(url.pathname)?.[1] : undefined;
    if (id) return { site: site as DeckSite, id };
  }
  return null;
}

export type FetchDeckResult =
  | { readonly kind: "deck"; readonly parsed: ParsedDeck }
  /** The site can't be read from here. `howTo` are short steps to export the deck by hand. */
  | { readonly kind: "needs-paste"; readonly site: string; readonly howTo: readonly string[]; readonly detail?: string }
  | { readonly kind: "bad-link"; readonly message: string };

/** Reads a deck through the local server's helper. The hosted app has none, so there it answers "needs-paste". */
export async function fetchDeckUrl(url: string, endpoint = "/api/import-url", options: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<FetchDeckResult> {
  const link = parseDeckUrl(url);
  if (!link) return { kind: "bad-link", message: "This link is not a deck page DeckLab knows. Paste the card list instead." };
  const { name: site, howTo } = SITES[link.site];
  if (link.site !== "archidekt" && link.site !== "moxfield") return { kind: "needs-paste", site, howTo };
  try {
    const response = await (options.fetch ?? fetch)(`${endpoint}?url=${encodeURIComponent(deckPageUrl(link))}`, { signal: options.signal });
    const body: unknown = response.headers.get("content-type")?.includes("json") ? await response.json() : null;
    if (response.ok && isObject(body) && body.decklab === "import") return { kind: "deck", parsed: readRemoteDeck(body) };
    return { kind: "needs-paste", site, howTo, ...(isObject(body) && typeof body.error === "string" && { detail: body.error }) };
  } catch {
    options.signal?.throwIfAborted();
    return { kind: "needs-paste", site, howTo };
  }
}

const deckPageUrl = ({ site, id }: DeckLink) => `https://${site}.com/decks/${id}`;

/* ---------- site data to our import format ---------- */

export interface RemoteDeck extends ParsedDeck {
  readonly decklab: "import";
  readonly version: 1;
}

type Json = Record<string, unknown>;
const get = (value: unknown, ...path: string[]): unknown => path.reduce<unknown>((at, key) => (isObject(at) ? at[key] : undefined), value);
const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): Json[] => (Array.isArray(value) ? value : isObject(value) ? Object.values(value) : []).filter(isObject);

function toLine(index: number, fields: { qty: unknown; name: string; set: string; number: string; id: string; foil: boolean; board: Board; categories: string[] }): ParsedLine {
  const qty = Number(fields.qty);
  const valid = Number.isInteger(qty) && qty >= 1 && qty <= 999;
  return {
    line: index + 1,
    raw: `${fields.qty} ${fields.name}`,
    qty: valid ? qty : null,
    name: fields.name,
    ...(fields.set && { set: fields.set.toLowerCase() }),
    ...(fields.set && fields.number && { collectorNumber: fields.number }),
    ...(fields.id && { printingId: fields.id }),
    foil: fields.foil,
    board: fields.board,
    categories: fields.categories,
    ...(!fields.name ? { error: "The card name is missing." } : !valid && { error: "Use a whole number from 1 to 999." }),
  };
}

const ARCHIDEKT_FORMATS: Readonly<Record<number, string>> = {
  1: "standard", 2: "modern", 3: "commander", 4: "legacy", 5: "vintage", 6: "pauper", 13: "brawl", 14: "oathbreaker", 15: "pioneer", 17: "paupercommander",
};

/** Archidekt stores descriptions as a rich text document. */
function plainText(description: string): string {
  try {
    return list(get(JSON.parse(description), "ops")).map((op) => text(op.insert)).join("").trim();
  } catch {
    return description.trim();
  }
}

export function normalizeArchidekt(raw: Json): RemoteDeck {
  const categories = list(raw.categories).map((category): CategoryDef => ({ name: text(category.name), inDeck: category.includedInDeck !== false, inPrice: category.includedInPrice !== false }));
  const lines = list(raw.cards)
    .filter((item) => !item.deletedAt)
    .map((item, i) => {
      const { board = "main", categories: own } = boardFromCategories(Array.isArray(item.categories) ? item.categories.map(text).filter(Boolean) : []);
      return toLine(i, {
        qty: item.quantity,
        name: text(get(item, "card", "oracleCard", "name")),
        set: text(get(item, "card", "edition", "editioncode")),
        number: text(get(item, "card", "collectorNumber")),
        id: text(get(item, "card", "uid")),
        foil: /foil|etched/i.test(text(item.modifier)),
        board,
        categories: own,
      });
    });
  const format = asFormat(ARCHIDEKT_FORMATS[Number(raw.deckFormat)]);
  const used = new Set(lines.flatMap((line) => line.categories));
  const custom = list(raw.customCards).length;
  const description = plainText(text(raw.description));
  return {
    decklab: "import",
    version: 1,
    detected: "Archidekt deck",
    name: text(raw.name) || "Archidekt deck",
    ...(format && { format }),
    ...(description && description !== "Add a description..." && { description }),
    categories: categories.filter((category) => used.has(category.name)),
    lines,
    notes: custom ? [`Left out ${custom} custom ${custom === 1 ? "card" : "cards"}.`] : [],
  };
}

export function normalizeMoxfield(raw: Json): RemoteDeck {
  const boards: readonly (readonly [string, Board])[] = [
    ["commanders", "commander"], ["signatureSpells", "commander"], ["mainboard", "main"], ["companions", "side"], ["sideboard", "side"], ["maybeboard", "maybe"],
  ];
  const tags = isObject(raw.authorTags) ? raw.authorTags : {};
  const items = boards.flatMap(([key, board]) => list(get(raw, "boards", key, "cards")).map((item) => ({ item, board })));
  const lines = items.map(({ item, board }, i) => {
    const name = text(get(item, "card", "name"));
    const own = tags[name];
    return toLine(i, {
      qty: item.quantity,
      name,
      set: text(get(item, "card", "set")),
      number: text(get(item, "card", "cn")),
      id: text(get(item, "card", "scryfall_id")),
      foil: item.isFoil === true || /foil|etched/i.test(text(item.finish).replace(/nonfoil/i, "")),
      board,
      categories: Array.isArray(own) ? own.map(text).filter(Boolean) : [],
    });
  });
  const format = formatFromName(text(raw.format));
  return {
    decklab: "import",
    version: 1,
    detected: "Moxfield deck",
    name: text(raw.name) || "Moxfield deck",
    ...(format && { format }),
    ...(text(raw.description) && { description: text(raw.description) }),
    categories: [...new Set(lines.flatMap((line) => line.categories))].map((name) => ({ name, inDeck: true, inPrice: true })),
    lines,
    notes: [],
  };
}

/** Reads our import format back, e.g. from the local helper. */
export function readRemoteDeck(raw: Json): ParsedDeck {
  const format = asFormat(raw.format);
  return {
    ...(text(raw.name) && { name: text(raw.name) }),
    ...(format && { format }),
    ...(text(raw.description) && { description: text(raw.description) }),
    detected: text(raw.detected) || "Deck link",
    categories: list(raw.categories).map((category) => ({ name: text(category.name), inDeck: category.inDeck !== false, inPrice: category.inPrice !== false })),
    lines: list(raw.lines).map((line, i) =>
      toLine(i, {
        qty: line.qty,
        name: text(line.name),
        set: text(line.set),
        number: text(line.collectorNumber),
        id: text(line.printingId),
        foil: line.foil === true,
        board: (["commander", "side", "maybe"] as const).find((board) => board === line.board) ?? "main",
        categories: Array.isArray(line.categories) ? line.categories.map(text).filter(Boolean) : [],
      }),
    ),
    notes: Array.isArray(raw.notes) ? raw.notes.map(text) : [],
  };
}
