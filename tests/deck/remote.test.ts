import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import test from "node:test";
import { fetchDeckUrl, importDecklist, parseDeckUrl } from "../../src/deck/import.ts";
import { commanderSlug, recommendCards } from "../../src/deck/recommend.ts";
import { addCard, createDeck } from "../../src/deck/model.ts";
import { STARTER_DECKS } from "../../src/deck/starters.ts";
import { FORMATS } from "../../src/deck/formats.ts";
import { importFromUrl, importUrlMiddleware } from "../../vite/import-url.ts";
import { card } from "../cards/helpers.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const archidekt = {
  name: "Goblins", deckFormat: 3, description: '{"ops":[{"insert":"Fun deck"}]}',
  categories: [{ name: "Commander", includedInDeck: true, includedInPrice: true }, { name: "Bench", includedInDeck: false, includedInPrice: true }],
  cards: [
    { quantity: 1, modifier: "Foil", categories: ["Commander"], card: { uid: "11111111-1111-4111-8111-111111111111", collectorNumber: "204", edition: { editioncode: "fdn" }, oracleCard: { name: "Krenko, Mob Boss" } } },
    { quantity: 2, modifier: "Normal", categories: ["Bench"], card: { collectorNumber: "1", edition: { editioncode: "abc" }, oracleCard: { name: "Murder" } } },
    { quantity: 1, modifier: "Normal", categories: ["Maybeboard"], card: { oracleCard: { name: "Island" } } },
    { quantity: 9, deletedAt: "2024", card: { oracleCard: { name: "Gone" } } },
  ],
};
const moxfield = { name: "Mox", format: "commander", authorTags: { Murder: ["Removal"] }, boards: { commanders: { cards: { a: { quantity: 1, finish: "foil", card: { name: "Krenko, Mob Boss", set: "fdn", cn: "204" } } } }, mainboard: { cards: { b: { quantity: 3, finish: "nonFoil", card: { name: "Murder" } } } }, sideboard: { cards: {} } } };

test("deck links", () => {
  assert.deepEqual(parseDeckUrl("https://archidekt.com/decks/123/my-deck?x=1"), { site: "archidekt", id: "123" });
  assert.deepEqual(parseDeckUrl("www.moxfield.com/decks/oEWX_WHM-5eE"), { site: "moxfield", id: "oEWX_WHM-5eE" });
  assert.equal(parseDeckUrl("https://tappedout.net/mtg-decks/some-deck/")!.site, "tappedout");
  for (const bad of ["https://archidekt.com.evil.com/decks/1", "https://evil.com/archidekt.com/decks/1", "https://archidekt.com/decks/abc", "1 Sol Ring", ""]) assert.equal(parseDeckUrl(bad), null, bad);
});

test("both sites arrive in the same shape", async () => {
  const a = await importFromUrl("https://archidekt.com/decks/1", async () => json(archidekt));
  assert.deepEqual([a.name, a.format, a.description, a.categories], ["Goblins", "commander", "Fun deck", [{ name: "Bench", inDeck: false, inPrice: true }]]);
  assert.deepEqual(a.lines.map((line) => `${line.qty} ${line.name} ${line.board} ${line.foil} ${line.categories}`), ["1 Krenko, Mob Boss commander true ", "2 Murder main false Bench", "1 Island maybe false "]);
  assert.deepEqual(importDecklist(JSON.stringify(a)).lines.map((line) => line.name), a.lines.map((line) => line.name));
  const m = await importFromUrl("https://moxfield.com/decks/abcdefgh", async () => json(moxfield));
  assert.deepEqual(m.lines.map((line) => `${line.qty} ${line.name} ${line.board} ${line.foil} ${line.categories}`), ["1 Krenko, Mob Boss commander true ", "3 Murder main false Removal"]);
});

test("the helper only talks to the two sites, and explains refusals", async () => {
  const asked: string[] = [];
  const spy = async (url: string | URL | Request) => (asked.push(String(url)), new Response("<html>", { status: 403 }));
  await assert.rejects(importFromUrl("https://moxfield.com/decks/abcdefgh", spy), /did not let DeckLab read/);
  assert.deepEqual(asked, ["https://api2.moxfield.com/v3/decks/all/abcdefgh"]);
  await assert.rejects(importFromUrl("http://169.254.169.254/decks/1", spy), /Only Archidekt and Moxfield/);
  await assert.rejects(importFromUrl("https://tappedout.net/mtg-decks/x", spy), /Only Archidekt and Moxfield/);
  assert.equal(asked.length, 1);
  await assert.rejects(importFromUrl("https://archidekt.com/decks/1", async () => new Response("x".repeat(9 * 1024 * 1024))), /too large/);
});

test("the endpoint refuses other sites' pages", () => {
  const ask = (headers: Record<string, string>) => {
    const res = { statusCode: 0, setHeader() {}, end() {} } as unknown as ServerResponse;
    importUrlMiddleware({ method: "GET", url: "/api/import-url?url=nope", headers: { host: "localhost:5173", ...headers } } as unknown as IncomingMessage, res, () => {});
    return res.statusCode;
  };
  assert.equal(ask({ "sec-fetch-site": "cross-site" }), 403);
  assert.equal(ask({ origin: "https://evil.com" }), 403);
  assert.equal(ask({ "sec-fetch-site": "same-origin" }), 0, "accepted, still working on it");
});

test("fetching a link falls back to paste steps", async () => {
  const local = await fetchDeckUrl("https://archidekt.com/decks/1", "/api/import-url", { fetch: async () => json(await importFromUrl("https://archidekt.com/decks/1", async () => json(archidekt))) });
  assert.equal(local.kind === "deck" && local.parsed.lines.length, 3);
  const hosted = await fetchDeckUrl("https://archidekt.com/decks/1", "/api/import-url", { fetch: async () => new Response("<html>", { status: 404 }) });
  assert.equal(hosted.kind === "needs-paste" && hosted.howTo.length > 2 && hosted.site, "Archidekt");
  const refused = await fetchDeckUrl("https://moxfield.com/decks/abcdefgh", "/api/import-url", { fetch: async () => json({ error: "No." }, 502) });
  assert.equal(refused.kind === "needs-paste" && refused.detail, "No.");
  assert.equal((await fetchDeckUrl("https://example.com")).kind, "bad-link");
});

test("recommendations skip owned cards, follow redirects and fail soft", async () => {
  assert.equal(commanderSlug(["Tymna the Weaver", "Thrasios, Triton Hero"]), "thrasios-triton-hero-tymna-the-weaver");
  assert.equal(commanderSlug(["Lim-Dûl's Vault // X"]), "lim-duls-vault");
  const deck = addCard(addCard(createDeck(), card("Krenko, Mob Boss"), { board: "commander" }), card("Goblin Warchief"));
  const page = { container: { json_dict: { cardlists: [{ header: "Creatures", cardviews: [{ name: "Goblin Warchief" }, { name: "Goblin King", synergy: 0.5 }] }, { header: "Top Cards", cardviews: [{ name: "Goblin King" }] }] } } };
  const found = await recommendCards(deck, { fetch: async (url) => json(url.endsWith("krenko-mob-boss.json") ? { redirect: "/commanders/other" } : page) });
  assert.deepEqual(found, [{ name: "Goblin King", synergy: 0.5, category: "Creatures" }]);
  assert.deepEqual(await recommendCards(deck, { fetch: async () => new Response("no", { status: 403 }) }), []);
  assert.deepEqual(await recommendCards(deck, { fetch: async () => { throw new Error("offline"); } }), []);
  assert.deepEqual(await recommendCards(createDeck()), []);
});

test("starter decks have the right size and no repeats", () => {
  assert.ok(STARTER_DECKS.filter((starter) => FORMATS[starter.format].commander).length >= 6, "a full Commander table repeats no deck");
  for (const starter of STARTER_DECKS) {
    const { lines } = importDecklist(starter.list);
    const count = (boards: string[]) => lines.filter((line) => boards.includes(line.board)).reduce((sum, line) => sum + line.qty!, 0);
    const rules = FORMATS[starter.format];
    assert.equal(count(["main", "commander"]), rules.min, starter.name);
    assert.ok(count(["side"]) <= rules.sideboard, starter.name);
    assert.equal(count(["commander"]), rules.commander ? 1 : 0, starter.name);
    assert.equal(new Set(lines.map((line) => line.name)).size, lines.length, starter.name);
    for (const line of lines) assert.ok(line.qty! <= rules.copies || /^(Forest|Island|Mountain|Plains|Swamp)$/.test(line.name), line.name);
  }
});
