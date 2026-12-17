import test from "node:test";
import assert from "node:assert/strict";
import { acceptDeckImport, reviewPastedDecklist } from "../src/decks/import.ts";
import { createLiveCatalog, draftLookupNames, previewLookupNames } from "../src/decks/live-catalog.ts";
import { fetchScryfallCards, scryfallCardToRecord, type ScryfallCard } from "../src/decks/scryfall.ts";

const krenkoTin: ScryfallCard = {
  id: "print-krenko-tin",
  oracle_id: "oracle-krenko-tin",
  name: "Krenko, Tin Street Kingpin",
  layout: "normal",
  mana_cost: "{2}{R}",
  cmc: 3,
  type_line: "Legendary Creature — Goblin Warrior",
  oracle_text: "Whenever Krenko attacks, put a +1/+1 counter on it.",
  color_identity: ["R"],
  legalities: { commander: "legal" },
  set: "war",
  collector_number: "137",
  artist: "Mark Behm",
};

const brazenBorrower: ScryfallCard = {
  id: "print-borrower",
  oracle_id: "oracle-borrower",
  name: "Brazen Borrower // Petty Theft",
  layout: "adventure",
  mana_cost: "{1}{U}{U} // {1}{U}",
  cmc: 3,
  type_line: "Creature — Faerie Rogue // Instant — Adventure",
  color_identity: ["U"],
  legalities: { commander: "legal" },
  set: "eld",
  collector_number: "39",
  card_faces: [
    { name: "Brazen Borrower", mana_cost: "{1}{U}{U}", type_line: "Creature — Faerie Rogue", artist: "Eric Deschamps" },
    { name: "Petty Theft", mana_cost: "{1}{U}", type_line: "Instant — Adventure" },
  ],
};

const fireIce: ScryfallCard = {
  id: "print-fire-ice",
  oracle_id: "oracle-fire-ice",
  name: "Fire // Ice",
  layout: "split",
  cmc: 4,
  type_line: "Instant // Instant",
  color_identity: ["R", "U"],
  legalities: { commander: "legal" },
  set: "mh2",
  collector_number: "290",
  card_faces: [
    { name: "Fire", mana_cost: "{1}{R}", type_line: "Instant" },
    { name: "Ice", mana_cost: "{1}{U}", type_line: "Instant" },
  ],
};

const snowForest: ScryfallCard = {
  id: "print-snow-forest",
  oracle_id: "oracle-snow-forest",
  name: "Snow-Covered Forest",
  type_line: "Basic Snow Land — Forest",
  cmc: 0,
  color_identity: ["G"],
  produced_mana: ["G"],
  legalities: { commander: "legal" },
  set: "khm",
  collector_number: "284",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

test("scryfallCardToRecord maps commanders, multi-face cards, and basics", () => {
  const krenko = scryfallCardToRecord(krenkoTin);
  assert.equal(krenko.gameplayId, "scryfall-oracle-krenko-tin");
  assert.equal(krenko.canBeCommander, true);
  assert.equal(krenko.commanderLegality, "legal");
  assert.deepEqual(krenko.colorIdentity, ["R"]);
  assert.deepEqual(krenko.mana, { manaValue: 3, manaSymbols: ["2", "R"], producedColors: [] });
  assert.equal(krenko.roles, undefined, "role tags stay Unknown for provider cards");
  assert.equal(krenko.printings[0].label, "WAR #137");

  const borrower = scryfallCardToRecord(brazenBorrower);
  assert.deepEqual(borrower.aliases, ["Brazen Borrower"]);
  assert.deepEqual(borrower.mana?.manaSymbols, ["1", "U", "U"], "front-face cost only");
  assert.equal(borrower.canBeCommander, false);
  assert.equal(borrower.printings[0].artist, "Eric Deschamps");

  const forest = scryfallCardToRecord(snowForest);
  assert.equal(forest.isBasicLand, true);
  assert.deepEqual(forest.mana?.producedColors, ["G"]);
});

test("fetchScryfallCards batches exact names, then falls back to fuzzy lookups", async () => {
  const calls: string[] = [];
  const fakeFetch = async (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.endsWith("/cards/collection")) {
      const body = JSON.parse(String(init?.body)) as { identifiers: { name: string }[] };
      assert.equal(body.identifiers.length, 4);
      return json({ data: [krenkoTin, brazenBorrower], not_found: [{ name: "Fire // Ice" }, { name: "Not A Card" }] });
    }
    if (url.includes("fuzzy=Fire")) return json(fireIce);
    return json({ object: "error" }, 404);
  };
  const result = await fetchScryfallCards(["Krenko, Tin Street Kingpin", "Brazen Borrower", "Fire // Ice", "Not A Card"], {
    fetch: fakeFetch,
    spacingMs: 0,
  });
  assert.deepEqual(result.records.map((record) => record.name).sort(), ["Brazen Borrower // Petty Theft", "Fire // Ice", "Krenko, Tin Street Kingpin"]);
  assert.deepEqual(result.notFound, ["Not A Card"]);
  assert.equal(calls.length, 3);
});

test("fuzzy matches keep the pasted spelling as an alias", async () => {
  const fakeFetch = async (url: string) =>
    url.endsWith("/cards/collection") ? json({ data: [], not_found: [{ name: "Krenko Tin Street" }] }) : json(krenkoTin);
  const { records } = await fetchScryfallCards(["Krenko Tin Street"], { fetch: fakeFetch, spacingMs: 0 });
  assert.deepEqual(records[0].aliases, ["Krenko Tin Street"]);
});

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
}

test("live catalog resolves unknown decklist lines after a lookup and caches them", async () => {
  const storage = memoryStorage();
  const requested: string[][] = [];
  const live = createLiveCatalog({
    storage,
    fetcher: async (names) => {
      requested.push([...names]);
      return { records: [scryfallCardToRecord(krenkoTin), scryfallCardToRecord(brazenBorrower)], notFound: ["Mystery Card"] };
    },
  });
  const paste = "Commander\n1 Krenko, Tin Street Kingpin\n\nDeck\n1 Sol Ring\n1 Brazen Borrower\n1 Mystery Card\n";
  const before = reviewPastedDecklist(paste, live.catalog, { role: "account" });
  assert.deepEqual(previewLookupNames(before, live), ["Krenko, Tin Street Kingpin", "Brazen Borrower", "Mystery Card"]);

  const outcome = await live.lookupMissing(previewLookupNames(before, live));
  assert.equal(outcome.added, 2);
  assert.deepEqual(outcome.notFound, ["Mystery Card"]);
  assert.equal(live.version(), 1);

  const after = reviewPastedDecklist(paste, live.catalog, { role: "account" });
  const byQuery = new Map(after.entries.map((entry) => [entry.cardQuery, entry.status]));
  assert.equal(byQuery.get("Krenko, Tin Street Kingpin"), "resolved");
  assert.equal(byQuery.get("Brazen Borrower"), "resolved");
  assert.equal(byQuery.get("Sol Ring"), "resolved");
  assert.equal(byQuery.get("Mystery Card"), "unknown");
  assert.deepEqual(previewLookupNames(after, live), [], "failed names are not retried");

  // A fresh catalog on the same storage starts with the cached cards.
  const reloaded = createLiveCatalog({ storage, fetcher: async () => assert.fail("no refetch expected") });
  assert.equal(reloaded.cachedCount(), 2);
  assert.equal(reloaded.catalog.lookupByName("Brazen Borrower").status, "exact");
});

test("live catalog never shadows curated fixture cards", () => {
  const live = createLiveCatalog({ fetcher: async () => ({ records: [], notFound: [] }) });
  const added = live.addRecords([scryfallCardToRecord({ ...krenkoTin, id: "x", oracle_id: "sol", name: "Sol Ring" })]);
  assert.equal(added, 0);
  const lookup = live.catalog.lookupByName("Sol Ring");
  assert.equal(lookup.status, "exact");
  if (lookup.status === "exact") assert.equal(lookup.card.gameplayId, "oracle-sol-ring");
});

test("draftLookupNames finds unresolved lines and cards missing from the catalog", async () => {
  const live = createLiveCatalog({ fetcher: async () => ({ records: [scryfallCardToRecord(krenkoTin)], notFound: [] }) });
  await live.lookupMissing(["Krenko, Tin Street Kingpin"]);
  const draft = acceptDeckImport(
    reviewPastedDecklist("Commander\n1 Krenko, Tin Street Kingpin\nDeck\n1 Sol Ring\n1 Unknown Thing\n", live.catalog, { role: "account" }),
    live.catalog,
    { name: "Krenko", role: "account" },
  );
  // Same draft, but in a session whose cache was cleared.
  const cleared = createLiveCatalog({ fetcher: async () => ({ records: [], notFound: [] }) });
  assert.deepEqual(draftLookupNames([draft], cleared).sort(), ["Krenko, Tin Street Kingpin", "Unknown Thing"]);
});
