import { local, type Local } from "./local.ts";
export { isExtra, isPrinting } from "./names.ts";
import { COLORS, type CardData, type CardFace, type Color, type Legality, type ManaKind, type Rarity, type RelatedToken } from "./types.ts";
import { colorsOf } from "./mana.ts";
import { closestNames, collapseName, isCloseName, isExtra, isPrinting, nameKey } from "./names.ts";

const API = "https://api.scryfall.com";
const BATCH = 75;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isPrintingId = (id: string | undefined): id is string => UUID.test(id ?? "");

/* ---------- mapping ---------- */

interface RawImages {
  small?: string;
  normal?: string;
  art_crop?: string;
}
interface RawFace {
  name?: string;
  layout?: string;
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  oracle_text?: string;
  oracle_id?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  defense?: string;
  colors?: Color[];
  image_uris?: RawImages;
  artist?: string;
}
/** The parts of a Scryfall card object this app reads. */
export interface RawCard extends RawFace {
  id: string;
  name: string;
  layout: string;
  card_faces?: RawFace[];
  color_identity?: Color[];
  produced_mana?: ManaKind[];
  keywords?: string[];
  legalities?: Record<string, Legality>;
  set?: string;
  set_name?: string;
  collector_number?: string;
  released_at?: string;
  flavor_name?: string;
  rarity?: Rarity;
  finishes?: string[];
  prices?: Record<string, string | null>;
  game_changer?: boolean;
  edhrec_rank?: number;
  digital?: boolean;
  all_parts?: { id: string; component: string; name: string; type_line: string }[];
}

const price = (value: string | null | undefined) => (value ? Number(value) : null);

function toFace(raw: RawFace, images: RawImages | undefined, colors: readonly Color[]): CardFace {
  return {
    name: raw.name ?? "",
    manaCost: raw.mana_cost ?? "",
    typeLine: raw.type_line ?? "",
    oracleText: raw.oracle_text ?? "",
    ...(raw.power !== undefined && { power: raw.power }),
    ...(raw.toughness !== undefined && { toughness: raw.toughness }),
    ...(raw.loyalty !== undefined && { loyalty: raw.loyalty }),
    ...(raw.defense !== undefined && { defense: raw.defense }),
    colors,
    image: images?.normal ?? "",
    imageSmall: images?.small ?? "",
    art: images?.art_crop ?? "",
  };
}

/** Tokens, emblems, dungeons, day/night, meld results: pieces fetched when needed, not cards you put in a deck. */
function relatedPieces(raw: RawCard): RelatedToken[] {
  return (raw.all_parts ?? [])
    .filter((part) => part.id !== raw.id && !/checklist/i.test(part.name))
    .filter((part) => /^(token|meld_result)$/.test(part.component) || /^(Token|Emblem|Dungeon|Card)\b/.test(part.type_line))
    .map((part) => ({ id: part.id, name: part.name, typeLine: part.type_line }));
}

export function toCardData(raw: RawCard): CardData {
  // Reversible prints repeat the same card on both sides.
  const rawFaces = raw.card_faces?.filter((face, i, all) => raw.layout !== "reversible_card" || all.findIndex((other) => other.name === face.name) === i);
  const front = rawFaces?.[0] ?? raw;
  const colors = raw.colors ?? front.colors ?? [];
  const faces = rawFaces?.length
    ? rawFaces.map((face, i) => toFace(face, i > 0 && raw.layout === "reversible_card" ? undefined : (face.image_uris ?? (i === 0 ? raw.image_uris : undefined)), face.colors ?? colorsOf(face.mana_cost ?? "")))
    : [toFace(raw, raw.image_uris, colors)];
  const prices = raw.prices ?? {};
  return {
    id: raw.id,
    oracleId: raw.oracle_id ?? front.oracle_id ?? raw.id,
    name: raw.layout === "reversible_card" ? collapseName(raw.name) : raw.name,
    layout: raw.layout === "reversible_card" ? (front.layout ?? "normal") : raw.layout,
    faces,
    cmc: raw.cmc ?? front.cmc ?? 0,
    colors,
    colorIdentity: COLORS.filter((color) => raw.color_identity?.includes(color)),
    producedMana: ([...COLORS, "C"] as const).filter((kind) => raw.produced_mana?.includes(kind)),
    keywords: raw.keywords ?? [],
    legalities: raw.legalities ?? {},
    set: (raw.set ?? "").toLowerCase(),
    setName: raw.set_name ?? "",
    collectorNumber: raw.collector_number ?? "",
    releasedAt: raw.released_at ?? "",
    rarity: raw.rarity ?? "common",
    artist: raw.artist ?? front.artist ?? "",
    finishes: raw.finishes ?? [],
    prices: {
      usd: price(prices.usd),
      usdFoil: price(prices.usd_foil) ?? price(prices.usd_etched),
      eur: price(prices.eur),
    },
    gameChanger: raw.game_changer ?? false,
    edhrecRank: raw.edhrec_rank ?? null,
    tokens: relatedPieces(raw),
  };
}

/* ---------- network ---------- */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class ScryfallError extends Error {
  readonly kind: "offline" | "busy" | "query";
  constructor(kind: ScryfallError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface CardRef {
  readonly name: string;
  readonly set?: string;
  readonly collectorNumber?: string;
}

export interface CardMatch {
  readonly ref: CardRef;
  readonly card: CardData;
  /** "printing": as asked. "name": right card, other printing than asked. "fuzzy": the name was corrected. */
  readonly how: "printing" | "name" | "fuzzy";
}

export interface CardMiss {
  readonly ref: CardRef;
  readonly reason: "unknown" | "ambiguous" | "offline";
  readonly suggestions: readonly string[];
}

export interface NamesResult {
  readonly cards: readonly CardData[];
  readonly notFound: readonly CardMiss[];
  readonly matches: readonly CardMatch[];
}

export type SearchOrder = "name" | "set" | "released" | "rarity" | "color" | "usd" | "eur" | "tix" | "cmc" | "power" | "toughness" | "edhrec" | "penny" | "artist" | "review";
export interface SearchOptions {
  readonly page?: number;
  readonly unique?: "cards" | "art" | "prints";
  readonly order?: SearchOrder;
  readonly dir?: "auto" | "asc" | "desc";
  readonly signal?: AbortSignal;
}
export interface SearchResult {
  readonly cards: readonly CardData[];
  readonly total: number;
  readonly hasMore: boolean;
  /** Scryfall's own words about parts of the query it ignored. */
  readonly warnings: readonly string[];
}

interface ScryfallOptions {
  readonly fetch?: FetchLike;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });

const chunks = <T>(items: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** Cards with this full name, else cards with a face of this name ("Fire", but not "Lightning Bolt" on another card's back). */
export function withName(cards: Iterable<CardData>, name: string): CardData[] {
  const key = nameKey(name);
  const all = [...cards];
  const full = all.filter((card) => nameKey(card.name) === key);
  return full.length ? full : all.filter((card) => card.faces.some((face) => nameKey(face.name) === key));
}

const refKey = (ref: CardRef) => `${nameKey(ref.name)}|${ref.set?.toLowerCase() ?? ""}|${ref.collectorNumber?.toLowerCase() ?? ""}`;

export function createScryfall(options: ScryfallOptions = {}) {
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? pause;
  // Scryfall allows 2 requests a second on search, named and collection, 10 on the rest.
  const nextSlot = { slow: 0, fast: 0 };

  async function request(path: string, init: RequestInit = {}, accept: readonly number[] = []): Promise<Response> {
    const lane = /^\/cards\/(search|named|collection)/.test(path) ? "slow" : "fast";
    const spacing = lane === "slow" ? 500 : 100;
    const signal = init.signal ?? undefined;
    for (let attempt = 0; ; attempt += 1) {
      const at = Math.max(Date.now(), nextSlot[lane]);
      nextSlot[lane] = at + spacing;
      if (at > Date.now()) await sleep(at - Date.now(), signal);
      signal?.throwIfAborted();
      let response: Response;
      try {
        response = await doFetch(API + path, { ...init, headers: { Accept: "application/json", ...init.headers } });
      } catch (error) {
        signal?.throwIfAborted();
        // A 429 without CORS headers also lands here, so it gets the same patience.
        if (attempt < 1) {
          await sleep(1000, signal);
          continue;
        }
        throw new ScryfallError("offline", "Can't reach Scryfall. Check your connection.");
      }
      if (response.ok || accept.includes(response.status)) return response;
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= 3) {
        if (![400, 404, 422].includes(response.status)) throw new ScryfallError("busy", "Scryfall is busy. Try again in a minute.");
        const body = (await response.json().catch(() => ({}))) as { details?: string };
        throw new ScryfallError("query", body.details ?? `Scryfall refused the request (${response.status}).`);
      }
      const wait = Number(response.headers.get("retry-after")) * 1000 || (response.status === 429 ? 5000 : 1000) * 2 ** attempt;
      if (response.status === 429) nextSlot.slow = nextSlot.fast = Date.now() + wait;
      await sleep(wait, signal);
    }
  }

  async function collection(identifiers: readonly object[], signal?: AbortSignal): Promise<RawCard[]> {
    const response = await request("/cards/collection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifiers }),
      signal,
    });
    return ((await response.json()) as { data: RawCard[] }).data;
  }

  async function searchCards(query: string, { page = 1, unique = "cards", order = "name", dir = "auto", signal }: SearchOptions = {}): Promise<SearchResult> {
    const params = new URLSearchParams({ q: query, page: String(page), unique, order, dir });
    const response = await request(`/cards/search?${params}`, { signal }, [404]);
    const body = (await response.json()) as { data?: RawCard[]; total_cards?: number; has_more?: boolean; warnings?: string[] | null };
    return {
      cards: (body.data ?? []).filter((raw) => raw.layout !== "art_series").map(toCardData),
      total: body.total_cards ?? 0,
      hasMore: body.has_more ?? false,
      warnings: body.warnings ?? [],
    };
  }

  async function autocomplete(query: string, signal?: AbortSignal): Promise<string[]> {
    if (query.trim().length < 2) return [];
    const response = await request(`/cards/autocomplete?q=${encodeURIComponent(query.trim())}`, { signal });
    return ((await response.json()) as { data: string[] }).data;
  }

  let names: Promise<readonly string[]> | null = null;
  /** Every card name, about 250 kB, asked for once and only when a name is not found. */
  const allNames = () =>
    (names ??= request("/catalog/card-names").then(async (response) => ((await response.json()) as { data?: string[] }).data ?? []).catch((error: unknown) => {
      names = null;
      throw error;
    }));

  async function fetchByIds(ids: readonly string[], signal?: AbortSignal): Promise<{ cards: CardData[]; notFound: string[] }> {
    const unique = [...new Set(ids)];
    const cards: CardData[] = [];
    for (const batch of chunks(unique.filter(isPrintingId), BATCH)) cards.push(...(await collection(batch.map((id) => ({ id })), signal)).map(toCardData));
    const found = new Set(cards.map((card) => card.id));
    return { cards, notFound: unique.filter((id) => !found.has(id)) };
  }

  /** A paper printing for each card that has one, by oracle id. */
  async function paperPrintings(oracleIds: readonly string[], signal?: AbortSignal): Promise<Map<string, CardData>> {
    const paper = new Map<string, CardData>();
    for (const batch of chunks([...new Set(oracleIds)], 15)) {
      const result = await searchCards(`(${batch.map((id) => `oracleid:${id}`).join(" or ")}) game:paper`, { signal });
      for (const card of result.cards) paper.set(card.oracleId, card);
    }
    return paper;
  }

  /** Never throws for network trouble: cards it could not ask about come back with reason "offline". */
  async function fetchByNames(refs: readonly CardRef[], signal?: AbortSignal): Promise<NamesResult> {
    const wanted = [...new Map(refs.map((ref) => [refKey(ref), ref])).values()];
    const done = new Map<CardRef, CardMatch>();
    const misses: CardMiss[] = [];
    let offline = false;
    const attempt = async (work: () => Promise<void>) => {
      if (offline) return;
      try {
        await work();
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof ScryfallError && error.kind === "query") return;
        offline = true;
      }
    };
    const open = () => wanted.filter((ref) => !done.has(ref));
    const digital = new Set<string>();

    const read = (raw: RawCard) => {
      if (raw.digital) digital.add(raw.id);
      return toCardData(raw);
    };
    const lookup = async (batch: readonly CardRef[], identify: (ref: CardRef) => object, printingOnly = false) => {
      const cards = (await collection(batch.map(identify), signal)).map(read).filter((card) => !isExtra(card));
      for (const ref of batch) {
        const named = withName(cards, collapseName(ref.name));
        const card = named.find((found) => isPrinting(ref, found)) ?? (printingOnly ? undefined : named[0]);
        if (card) done.set(ref, { ref, card, how: isPrinting(ref, card) ? "printing" : "name" });
      }
    };
    // Scryfall does not accept "Front // Back" here, so ask for the front face.
    const frontName = (ref: CardRef) => collapseName(ref.name).split(/\s*\/+\s*/)[0]!;

    const named = wanted.filter((ref) => ref.name.trim());
    for (const batch of chunks(named.filter((ref) => ref.set && ref.collectorNumber), BATCH))
      await attempt(() => lookup(batch, (ref) => ({ set: ref.set!.toLowerCase(), collector_number: ref.collectorNumber }), true));
    for (const batch of chunks(open().filter((ref) => ref.name.trim() && ref.set), BATCH))
      await attempt(() => lookup(batch, (ref) => ({ name: frontName(ref), set: ref.set!.toLowerCase() })));
    for (const batch of chunks(open().filter((ref) => ref.name.trim()), BATCH))
      await attempt(() => lookup(batch, (ref) => ({ name: frontName(ref) })));

    for (const ref of open()) {
      let reason: CardMiss["reason"] = "unknown";
      let suggestions: string[] = [];
      if (ref.name.trim())
        await attempt(async () => {
          const response = await request(`/cards/named?fuzzy=${encodeURIComponent(collapseName(ref.name))}`, { signal }, [404]);
          const body = (await response.json()) as RawCard & { type?: string };
          const card = response.ok ? read(body) : undefined;
          // Scryfall guesses wildly here ("Sol Rng" is "Oathsworn Giant" to it), and a wrong card is worse than a question.
          if (card && !isExtra(card) && [card.name, ...card.faces.map((face) => face.name), body.flavor_name ?? ""].some((name) => isCloseName(collapseName(ref.name), name))) {
            done.set(ref, { ref, card, how: !withName([card], collapseName(ref.name)).length ? "fuzzy" : isPrinting(ref, card) ? "printing" : "name" });
            return;
          }
          reason = body.type === "ambiguous" ? "ambiguous" : "unknown";
          suggestions = closestNames(collapseName(ref.name), await allNames().catch(() => []));
        });
      if (!done.has(ref)) misses.push({ ref, reason: offline && !suggestions.length ? "offline" : reason, suggestions });
    }

    await attempt(async () => {
      const unwanted = [...done.values()].filter((match) => digital.has(match.card.id) && !(match.ref.set && match.how === "printing"));
      const paper = await paperPrintings(unwanted.map((match) => match.card.oracleId), signal);
      for (const match of unwanted) done.set(match.ref, { ...match, card: paper.get(match.card.oracleId) ?? match.card });
    });

    const matches = [...done.values()];
    return { cards: [...new Map(matches.map((match) => [match.card.id, match.card])).values()], notFound: misses, matches };
  }

  /** Every paper printing of a card, newest first. */
  async function fetchPrintings(oracleId: string, signal?: AbortSignal): Promise<CardData[]> {
    const cards: CardData[] = [];
    for (let page = 1; ; page += 1) {
      const result = await searchCards(`oracleid:${oracleId} game:paper`, { page, unique: "prints", order: "released", dir: "desc", signal });
      cards.push(...result.cards);
      if (!result.hasMore) return cards;
    }
  }

  return { fetchByIds, fetchByNames, searchCards, autocomplete, fetchPrintings };
}

export type Scryfall = ReturnType<typeof createScryfall>;

/** A missing bundle leaves the network client in charge, including its request spacing. */
export function withLocal(api: Scryfall, data: Local) {
  async function fetchByNames(refs: readonly CardRef[], signal?: AbortSignal): Promise<NamesResult> {
    const wanted = [...new Map(refs.map((ref) => [refKey(ref), ref])).values()];
    const answer = await data.resolve(wanted);
    signal?.throwIfAborted();
    if (!answer) return api.fetchByNames(wanted, signal);
    const retry = [...answer.notFound.map((miss) => miss.ref), ...answer.matches.filter((m) => m.ref.set && m.how !== "printing").map((m) => m.ref)];
    if (!retry.length) return answer;
    const online = await api.fetchByNames(retry, signal);
    const done = new Set(online.matches.map((m) => refKey(m.ref)));
    const matches = [...answer.matches.filter((m) => !done.has(refKey(m.ref))), ...online.matches];
    const notFound = answer.notFound.flatMap((miss) => {
      const other = online.notFound.find((item) => refKey(item.ref) === refKey(miss.ref));
      return !other ? [] : other.reason === "offline" && miss.suggestions.length ? miss : other;
    });
    return { matches, notFound, cards: [...new Map(matches.map((m) => [m.card.id, m.card])).values()] };
  }
  async function fetchByIds(ids: readonly string[], signal?: AbortSignal) {
    const cards = await data.byIds([...new Set(ids)]);
    signal?.throwIfAborted();
    if (!cards?.length) return api.fetchByIds(ids, signal);
    const have = new Set(cards.map((card) => card.id));
    const rest = ids.filter((id) => !have.has(id));
    if (!rest.length) return { cards, notFound: [] };
    try {
      const other = await api.fetchByIds(rest, signal);
      return { cards: [...cards, ...other.cards], notFound: other.notFound };
    } catch {
      signal?.throwIfAborted();
      return { cards, notFound: [] }; // Offline ids remain eligible for retry.
    }
  }
  async function searchCards(query: string, { signal, ...options }: SearchOptions = {}): Promise<SearchResult> {
    const found = await data.search(query, options);
    signal?.throwIfAborted();
    if (found) return found;
    try {
      return await api.searchCards(query, { ...options, signal });
    } catch (error) {
      if (found === null && error instanceof ScryfallError && error.kind === "offline")
        throw new ScryfallError("offline", "Can't reach Scryfall. Try a simpler search, like a card name or t:elf.");
      throw error;
    }
  }
  async function autocomplete(query: string, signal?: AbortSignal) {
    const found = await data.autocomplete(query);
    signal?.throwIfAborted();
    return found ?? api.autocomplete(query, signal);
  }
  /** On a slow connection the network answers long before the catalog is here. Wait for it only when the network can't. */
  async function first<T>(own: () => Promise<T>, online: () => Promise<T>, enough: (result: T) => boolean = () => true): Promise<T> {
    if (await (data.soon?.() ?? true)) return own();
    try {
      const result = await online();
      if (enough(result)) return result;
    } catch (error) {
      if (!(error instanceof ScryfallError) || error.kind === "query") throw error;
    }
    return own();
  }
  return {
    ...api,
    fetchByNames: (refs: readonly CardRef[], signal?: AbortSignal) =>
      first(() => fetchByNames(refs, signal), () => api.fetchByNames(refs, signal), ({ notFound }) => notFound.every((miss) => miss.reason !== "offline")),
    fetchByIds: (ids: readonly string[], signal?: AbortSignal) => first(() => fetchByIds(ids, signal), () => api.fetchByIds(ids, signal)),
    searchCards: (query: string, options?: SearchOptions) => first(() => searchCards(query, options), () => api.searchCards(query, options)),
    autocomplete: (query: string, signal?: AbortSignal) => first(() => autocomplete(query, signal), () => api.autocomplete(query, signal)),
    byOracle: data.byOracle, byTokens: data.byTokens, refresh: api.fetchByIds,
  };
}

export const scryfall = withLocal(createScryfall(), local);
export const { fetchByNames, searchCards, autocomplete, fetchPrintings } = scryfall;
