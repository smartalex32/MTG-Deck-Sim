import assert from "node:assert/strict";
import test from "node:test";
import { createCatalog } from "../../src/cards/catalog.ts";
import { pack, SCHEMA, unpack, type Row } from "../../src/cards/codec.ts";
import { loadCatalog } from "../../src/cards/data.ts";
import { memoryKv } from "../../src/cards/kv.ts";
import { local, type Local } from "../../src/cards/local.ts";
import { createScryfall, toCardData, withLocal } from "../../src/cards/scryfall.ts";
import { createCardStore } from "../../src/cards/store.ts";
import type { CardData } from "../../src/cards/types.ts";
import { captureGameDeck } from "../../src/deck/capture.ts";
import { addCard, createDeck } from "../../src/deck/model.ts";
import { buildQuery, NO_FILTERS, ORDERS } from "../../src/screens/builder/search-query.ts";
import { card, fixtures } from "./helpers.ts";

const row = (card: CardData, extra: Partial<Row> = {}): Row => ({
  card, prints: [[card.rarity, card.prices.usd, card.prices.eur, true]], tags: [], hidden: false, ...extra,
});
const ring = card("Sol Ring");
const elf = card("Llanowar Elves");
const fire = card("Fire // Ice");
const delver = card("Delver of Secrets");
const rows = [row(elf, { tags: ["ramp"] }), row(ring), row(fire), row(delver), row(card("Nazgûl")), row(card("Krenko, Mob Boss"))];
const db = createCatalog(rows);
const find = (query: string) => db.search(query, {})?.cards.map((c) => c.name);
const data: Local = {
  byIds: async (ids) => db.byIds(ids), byOracle: async (ids) => db.byOracle(ids), byTokens: async (ids) => db.byTokens(ids),
  resolve: async (refs) => db.resolve(refs), autocomplete: async (q) => db.autocomplete(q), search: async (q, options) => db.search(q, options),
};
const offline = () => createScryfall({ fetch: async () => { throw new Error("offline"); }, sleep: async () => {} });

test("codec restores byte-identical faces, unusual URLs, absent pictures and legalities", () => {
  const special = toCardData({ id: "odd", name: "Odd", layout: "normal", image_uris: { normal: "other-host", art_crop: "crop" } });
  for (const source of [...fixtures, special]) {
    const encoded = JSON.stringify(pack(source, 0));
    assert.equal(JSON.stringify(unpack(JSON.parse(encoded), [source.legalities])), JSON.stringify(source));
  }
  assert.doesNotMatch(JSON.stringify(pack(delver, 0)), /scryfall.io/);
});

test("names prefer a full card, then its front, handle accents, either half and close suggestions", () => {
  const back = { ...delver, name: "Student // Fire", faces: [delver.faces[0], fire.faces[0]] };
  const names = createCatalog([...rows, row(back), row({ ...ring, id: "plane", oracleId: "plane", layout: "planar" }, { hidden: true }), row({ ...ring, id: "other", oracleId: "wing", name: "Sol Wing" })]);
  const found = names.resolve(["Nazgul", "Delver of Secrets", "Fire", "Ice", "Fire / Ice", "Krenko Mob", "Sol Ing"].map((name) => ({ name })));
  assert.deepEqual(found.matches.map((m) => m.card.name), ["Nazgûl", delver.name, fire.name, fire.name, fire.name, "Krenko, Mob Boss"]);
  assert.equal(found.matches.at(-1)?.how, "fuzzy");
  assert.deepEqual([...found.notFound[0].suggestions].sort(), ["Sol Ring", "Sol Wing"]);
  assert.equal(names.resolve([{ name: "Sol Ring" }]).cards[0], ring);
  assert.equal(names.autocomplete("nazg")[0], "Nazgûl");
  assert.equal(names.byOracle([ring.oracleId])[0], ring);
  assert.equal(names.byIds([fire.id])[0], fire);
});

test("the builder, parentheses, negation, color sets, both faces and numeric comparisons", () => {
  const query = buildQuery({ ...NO_FILTERS, colors: ["G"], types: ["Creature", "Land"], manaValues: [1, 7], role: "Ramp", rules: "add" },
    { format: "commander", identity: ["G"], pickCommander: false, currency: "usd" });
  assert.deepEqual(find(query), [elf.name]);
  assert.deepEqual(find('("Sol Ring" or t:elf) -c:c pow>=1 tou<2'), [elf.name]);
  assert.deepEqual(find("t:elf or t:artifact -mv=1"), [elf.name]);
  assert.deepEqual(find("is:commander legal:commander"), ["Krenko, Mob Boss"]);
  assert.deepEqual(find("c:r c>u c<=ru id:ur cmc=4"), [fire.name]);
  assert.deepEqual(find("id>r id>=u id=ru c=ru -c<ru"), [fire.name]);
  assert.deepEqual(find('kw:flying "insectile aberration"'), [delver.name]);
  assert.deepEqual(find("id<c"), []);
  assert.deepEqual(find("loy=3"), []);
  assert.deepEqual(find("banned:commander"), []);
});

test("all printing predicates must match the same printing", () => {
  const catalog = createCatalog([row(ring, { prints: [["rare", 2, 1, true], ["common", 0.25, null, false]] })]);
  assert.equal(catalog.search("r:common game:paper", {})?.total, 0);
  assert.equal(catalog.search("r:rare usd<=1", {})?.total, 0);
  assert.equal(catalog.search("r:r eur<=1 game:paper", {})?.total, 1);
  assert.equal(catalog.search("usd<1 -game:paper", {})?.total, 1);
});

test("tokens are hidden until requested and their other printing ids work in the picker", () => {
  const token = { ...ring, name: "Treasure", layout: "token", faces: [{ ...ring.faces[0], name: "Treasure", typeLine: "Token Artifact — Treasure" }] };
  const catalog = createCatalog([row(token, { hidden: true, tokenIds: ["alias"] })]);
  assert.equal(catalog.search("Treasure", {})?.total, 0);
  assert.deepEqual(catalog.search('t:token (!"Food" or !"Treasure")', {})?.cards, [token]);
  assert.deepEqual(catalog.search('t:token !"Treasure"', { unique: "art" })?.cards, [token]);
  assert.deepEqual(catalog.byTokens(["alias"]), [token]);
  assert.deepEqual(catalog.byIds(["alias"]), []);
});

test("unsupported and malformed expressions never yield partial local results", async () => {
  for (const query of ["", "set:lea", "t:elf or set:mh3", "t:elf -is:foil", "o:/draw/", "o:~", "kw:unknown", "r:purple", "game:arena",
    "otag:unbundled", "mv=2junk", "mv==2", "c:zz", "id:wg!", "t:", "()", "(t:elf", "elf)", 't:elf "bad', '"elf"foo', "elf or", "or elf", "elf or or land", "elf -", "elf and", "elf | goblin", "(elf)land", "--elf", "-banned:commander"]) {
    assert.equal(db.search(query, {}), null, query);
  }
  assert.equal(db.search("elf", { unique: "prints" }), null);
  await assert.rejects(withLocal(offline(), data).searchCards("t:elf set:lea"), /simpler search/);
  await assert.rejects(withLocal(offline(), data).searchCards("elf", { signal: AbortSignal.abort() }), { name: "AbortError" });
});

test("all builder orders have stable ties and disjoint 175-card pages", () => {
  const many = Array.from({ length: 176 }, (_, i) => row({ ...ring, id: String(i), name: "Card " + String(175 - i).padStart(3, "0") }));
  const catalog = createCatalog(many);
  for (const order of Object.values(ORDERS)) {
    const first = catalog.search("game:paper", order)!;
    const second = catalog.search("game:paper", { ...order, page: 2 })!;
    assert.deepEqual([first.cards.length, first.total, first.hasMore, second.cards.length, second.hasMore], [175, 176, true, 1, false]);
    assert.equal(new Set([...first.cards, ...second.cards]).size, 176);
    assert.equal(first.cards[0].name, "Card 000");
  }
  const ranked = createCatalog([row(elf, { prints: [["common", 1, null, true]] }), row(ring, { prints: [["rare", 2, null, true]] })]);
  assert.equal(ranked.search("game:paper", ORDERS.cheap)?.cards[0], elf);
  assert.equal(ranked.search("game:paper", ORDERS.dear)?.cards[0], ring);
});

test("unheld ids use oracle then name offline, keep exact local hits and retry the saved printing", async () => {
  const api = withLocal(offline(), data);
  const store = createCardStore({ backend: Promise.resolve(null), api });
  const saved = { ...ring, id: crypto.randomUUID(), name: "Old Name" };
  const other = { ...elf, id: crypto.randomUUID(), oracleId: "old-oracle" };
  const deck = [saved, other, fire].reduce((deck, c) => addCard(deck, c), createDeck({ format: "casual" }));
  await store.ensureDeck(deck);
  assert.deepEqual(captureGameDeck(deck, store.lookup).main.map((item) => item.card.id), [ring.id, elf.id, fire.id]);
  assert.equal(deck.entries[0].printingId, saved.id);
  assert.equal(store.get(saved.id), undefined);
  api.fetchByIds = async () => ({ cards: [saved], notFound: [] });
  await store.ensureDeck(deck);
  assert.equal(store.lookup(deck.entries[0]), saved);
  assert.equal((await api.fetchByNames([{ name: ring.name, set: "xyz" }])).matches[0].how, "name");
});

test("missing and corrupt files fail closed, and an unavailable worker uses Scryfall", async (t) => {
  const root = new URL("https://example.org/app/card-data/");
  const sha256 = "0".repeat(64);
  let missing = true;
  t.mock.method(globalThis, "fetch", async (url: URL) => missing ? new Response(null, { status: 404 }) :
    url.pathname.endsWith("manifest.json") ? Response.json({ schema: SCHEMA, date: "2026-01-01", file: `cards-${sha256}.part`, size: 3, sha256 }) : new Response("bad"));
  await assert.rejects(loadCatalog(root), /Missing/);
  missing = false;
  await assert.rejects(loadCatalog(root), /damaged/);
  const network = createScryfall({ fetch: async () => Response.json({ data: [{ id: "network", name: "Online", layout: "normal" }], total_cards: 1 }) });
  assert.equal((await withLocal(network, local).searchCards("elf")).cards[0].id, "network");
});

test("the worker date follows search results into storage and stale prices refresh from the live client", async (t) => {
  const date = Date.parse("2026-01-01");
  class FakeWorker {
    onmessage!: (message: unknown) => void;
    postMessage({ id }: { id: number }) { this.onmessage({ data: { id, date, result: db.search("Sol Ring", {}) } }); }
  }
  for (const [name, value] of [["Worker", FakeWorker], ["document", { hidden: true, baseURI: "https://example.org/" }]] as const) {
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => { Reflect.deleteProperty(globalThis, name); });
  }
  const kv = memoryKv();
  let refreshed = 0;
  const api = withLocal({ ...offline(), fetchByIds: async () => {
    refreshed++;
    return { cards: [{ ...ring, prices: { ...ring.prices, usd: 99 } }], notFound: [] };
  } }, local);
  const store = createCardStore({ backend: Promise.resolve(kv), api, now: () => date + 8 * 86400000 });
  const found = await api.searchCards("Sol Ring");
  store.put(found.cards);
  await store.ready;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal((await kv.all("cards") as { fetchedAt: number }[])[0].fetchedAt, date);
  await store.ensure([ring.id]);
  assert.equal(refreshed, 1);
  store.put(found.cards);
  assert.equal(store.get(ring.id)?.prices.usd, 99);
});

test("while the catalog is still loading, the network answers first and the catalog covers for it", async () => {
  const slow: Local = { ...data, soon: async () => false };
  const network = { ...offline(), searchCards: async () => ({ cards: [{ ...elf, id: "network" }], total: 1, hasMore: false, warnings: [] }) };
  assert.equal((await withLocal(network, slow).searchCards("elf")).cards[0].id, "network");
  const cut = withLocal(offline(), slow);
  assert.equal((await cut.searchCards("t:elf")).cards[0].id, elf.id);
  assert.equal((await cut.fetchByNames([{ name: "Sol Ring" }])).matches[0].card.id, ring.id);
  assert.deepEqual((await cut.fetchByIds([ring.id])).cards.map((c) => c.id), [ring.id]);
  await assert.rejects(cut.searchCards("elf", { signal: AbortSignal.abort() }), { name: "AbortError" });
});

test("a printing's alternate name finds the card, unless it is another card's real name", () => {
  const named = createCatalog([row(ring, { aka: ["the one ring band"] }), row(elf, { aka: ["sol ring"] })]);
  assert.deepEqual(named.search("band", {})?.cards.map((c) => c.name), ["Sol Ring"]);
  assert.equal(named.resolve([{ name: "The One Ring Band" }]).matches[0].card.id, ring.id);
  assert.equal(named.resolve([{ name: "Sol Ring" }]).matches[0].card.id, ring.id);
});
