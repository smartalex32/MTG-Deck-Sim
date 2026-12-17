// Scryfall card provider: maps Scryfall card objects into CardRecords and fetches
// cards the local catalog does not know. Network access is isolated in
// fetchScryfallCards so the mapping stays pure and testable.

import { normalizeCardName, type CardLayout, type CardRecord, type CommanderLegality, type ManaColor } from "./catalog.ts";

export const SCRYFALL_API = "https://api.scryfall.com";
/** Scryfall's /cards/collection accepts at most 75 identifiers per request. */
export const SCRYFALL_COLLECTION_LIMIT = 75;
/** Scryfall asks clients to wait 50–100 ms between requests. */
const REQUEST_SPACING_MS = 100;
const SCRYFALL_ID_PREFIX = "scryfall-";

const MANA_COLORS: readonly ManaColor[] = ["W", "U", "B", "R", "G"];
const KNOWN_LAYOUTS: readonly CardLayout[] = ["normal", "modal_dfc", "transform", "reversible_card", "split"];

/** The subset of a Scryfall card object this app reads. */
export interface ScryfallCardFace {
  readonly name?: string;
  readonly mana_cost?: string;
  readonly type_line?: string;
  readonly oracle_text?: string;
  readonly oracle_id?: string;
  readonly artist?: string;
}

export interface ScryfallCard {
  readonly object?: string;
  readonly id: string;
  readonly oracle_id?: string;
  readonly name: string;
  readonly layout?: string;
  readonly mana_cost?: string;
  readonly cmc?: number;
  readonly type_line?: string;
  readonly oracle_text?: string;
  readonly color_identity?: readonly string[];
  readonly produced_mana?: readonly string[];
  readonly legalities?: Readonly<Record<string, string>>;
  readonly set?: string;
  readonly collector_number?: string;
  readonly artist?: string;
  readonly card_faces?: readonly ScryfallCardFace[];
}

export function isScryfallGameplayId(gameplayId: string): boolean {
  return gameplayId.startsWith(SCRYFALL_ID_PREFIX);
}

function toColors(values: readonly string[] | undefined): ManaColor[] {
  const set = new Set(values ?? []);
  return MANA_COLORS.filter((color) => set.has(color));
}

function manaSymbols(cost: string | undefined): string[] {
  return [...(cost ?? "").matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
}

function commanderLegality(value: string | undefined): CommanderLegality {
  if (value === "legal" || value === "restricted") return "legal";
  if (value === "banned") return "banned";
  return "not_legal";
}

/** Maps one Scryfall card object to a CardRecord. Role tags stay Unknown (undefined). */
export function scryfallCardToRecord(card: ScryfallCard, options: { aliases?: readonly string[] } = {}): CardRecord {
  const faces = card.card_faces ?? [];
  const front = faces[0];
  const oracleId = card.oracle_id ?? front?.oracle_id ?? card.id;
  const typeLine = card.type_line ?? faces.map((face) => face.type_line ?? "").filter(Boolean).join(" // ");
  const frontType = front?.type_line ?? typeLine.split(" // ")[0];
  const oracleText = [card.oracle_text ?? "", ...faces.map((face) => face.oracle_text ?? "")].join("\n");
  const layout = KNOWN_LAYOUTS.includes(card.layout as CardLayout) ? (card.layout as CardLayout) : "normal";
  const frontName = card.name.includes(" // ") ? card.name.split(" // ")[0] : null;
  const aliasSet = new Set<string>();
  for (const alias of [frontName, ...(options.aliases ?? [])]) {
    if (alias && normalizeCardName(alias) !== normalizeCardName(card.name)) aliasSet.add(alias);
  }
  const setCode = (card.set ?? "").toLowerCase();
  const collectorNumber = card.collector_number ?? "";
  // Multi-face cards list every face's cost at the top level ("{1}{U}{U} // {1}{U}"); use the front face.
  const cost = front?.mana_cost ?? card.mana_cost;

  return {
    gameplayId: `${SCRYFALL_ID_PREFIX}${oracleId}`,
    rootOracleId: oracleId,
    ...(faces.some((face) => face.oracle_id) ? { faceOracleIds: faces.flatMap((face) => (face.oracle_id ? [face.oracle_id] : [])) } : {}),
    name: card.name,
    ...(aliasSet.size > 0 ? { aliases: [...aliasSet] } : {}),
    layout,
    typeLine,
    colorIdentity: toColors(card.color_identity),
    isBasicLand: /\bBasic\b/.test(typeLine) && /\bLand\b/.test(typeLine),
    allowAnyQuantity: /A deck can have (?:any number|up to \w+) cards? named/i.test(oracleText),
    canBeCommander:
      /\bLegendary\b.*\bCreature\b/.test(frontType) ||
      /\bBackground\b/.test(frontType) ||
      /can be your commander/i.test(oracleText),
    commanderLegality: commanderLegality(card.legalities?.commander),
    mana: {
      manaValue: card.cmc ?? 0,
      manaSymbols: manaSymbols(cost),
      producedColors: toColors(card.produced_mana),
    },
    defaultPrintingId: card.id,
    printings: [
      {
        printingId: card.id,
        setCode,
        collectorNumber,
        label: setCode ? `${setCode.toUpperCase()} #${collectorNumber}` : "Scryfall printing",
        artist: card.artist ?? front?.artist ?? null,
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  };
}

export interface ScryfallFetchResult {
  readonly records: readonly CardRecord[];
  readonly notFound: readonly string[];
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Looks up card names on Scryfall: exact names in batches via /cards/collection, then a
 * fuzzy /cards/named fallback for the rest (front-face names, typos). A fuzzy hit keeps
 * the pasted name as an alias so the original decklist line resolves.
 */
export async function fetchScryfallCards(
  names: readonly string[],
  options: { fetch?: FetchLike; spacingMs?: number } = {},
): Promise<ScryfallFetchResult> {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const spacing = options.spacingMs ?? REQUEST_SPACING_MS;
  const unique = [...new Map(names.map((name) => [normalizeCardName(name), name.trim()])).values()].filter(Boolean);
  const records = new Map<string, CardRecord>();
  const missing: string[] = [];
  let requests = 0;
  const pace = async () => {
    if (requests++ > 0 && spacing > 0) await wait(spacing);
  };

  for (let start = 0; start < unique.length; start += SCRYFALL_COLLECTION_LIMIT) {
    const batch = unique.slice(start, start + SCRYFALL_COLLECTION_LIMIT);
    await pace();
    const response = await doFetch(`${SCRYFALL_API}/cards/collection`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ identifiers: batch.map((name) => ({ name })) }),
    });
    if (!response.ok) throw new Error(`Scryfall lookup failed (HTTP ${response.status}).`);
    const body = (await response.json()) as { data?: ScryfallCard[]; not_found?: { name?: string }[] };
    const found = new Set<string>();
    for (const card of body.data ?? []) {
      const record = scryfallCardToRecord(card);
      records.set(record.gameplayId, record);
      found.add(normalizeCardName(card.name));
      for (const alias of record.aliases ?? []) found.add(normalizeCardName(alias));
    }
    for (const name of batch) if (!found.has(normalizeCardName(name))) missing.push(name);
  }

  const notFound: string[] = [];
  for (const name of missing) {
    await pace();
    const response = await doFetch(`${SCRYFALL_API}/cards/named?fuzzy=${encodeURIComponent(name)}`, {
      headers: { Accept: "application/json" },
    });
    if (response.status === 404) {
      notFound.push(name);
      continue;
    }
    if (!response.ok) throw new Error(`Scryfall lookup failed (HTTP ${response.status}).`);
    const card = (await response.json()) as ScryfallCard;
    const previous = records.get(`${SCRYFALL_ID_PREFIX}${card.oracle_id ?? card.card_faces?.[0]?.oracle_id ?? card.id}`);
    const record = scryfallCardToRecord(card, { aliases: [...(previous?.aliases ?? []), name] });
    records.set(record.gameplayId, record);
  }

  return { records: [...records.values()], notFound };
}

/**
 * Card image URL for a card name. Scryfall's /cards/named?format=image redirects to the
 * image on its CDN; only request it on demand (hover, tap), never for a whole list.
 */
export function scryfallImageUrl(name: string, version: "small" | "normal" = "normal"): string {
  return `${SCRYFALL_API}/cards/named?exact=${encodeURIComponent(name)}&format=image&version=${version}`;
}
