import assert from "node:assert/strict";
import test from "node:test";
import { closestNames } from "../../src/cards/names.ts";
import { createScryfall, toCardData, type RawCard } from "../../src/cards/scryfall.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const images = (name: string) => ({ small: `${name}-s`, normal: `${name}-n`, art_crop: `${name}-a` });
const raw = (name: string, extra: Partial<RawCard> = {}): RawCard => ({ id: uuid(1), oracle_id: `o-${name}`, name, layout: "normal", set: "abc", collector_number: "1", type_line: "Instant", image_uris: images(name), ...extra });

type Handler = (path: string, body: { identifiers: Record<string, string>[] } | null) => { status?: number; body: unknown; headers?: Record<string, string> };
function client(handler: Handler) {
  const calls: string[] = [];
  const waits: number[] = [];
  const api = createScryfall({
    sleep: async (ms) => void waits.push(ms),
    fetch: async (url, init) => {
      const path = url.replace("https://api.scryfall.com", "");
      calls.push(path);
      const answer = handler(path, init?.body ? JSON.parse(String(init.body)) : null);
      return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200, headers: answer.headers });
    },
  });
  return { api, calls, waits };
}

test("single-image cards put the image on the front face only", () => {
  const card = toCardData(raw("Fire // Ice", { layout: "split", colors: ["R", "U"], card_faces: [{ name: "Fire", mana_cost: "{1}{R}", oracle_text: "a" }, { name: "Ice", mana_cost: "{1}{U}", oracle_text: "b" }] }));
  assert.deepEqual(card.faces.map((face) => [face.name, face.image, face.oracleText, face.colors]), [["Fire", "Fire // Ice-n", "a", ["R"]], ["Ice", "", "b", ["U"]]]);
});

test("two-sided cards keep both images; reversible prints collapse to one card", () => {
  const faces = [{ name: "A", colors: ["G" as const], image_uris: images("A") }, { name: "B", colors: [], image_uris: images("B") }];
  const mdfc = toCardData(raw("A // B", { layout: "modal_dfc", image_uris: undefined, card_faces: faces }));
  assert.deepEqual(mdfc.faces.map((face) => face.image), ["A-n", "B-n"]);
  assert.deepEqual(mdfc.colors, ["G"]);
  const side = { name: "Sol Ring", oracle_id: "sol", layout: "normal", cmc: 1, type_line: "Artifact", image_uris: images("S") };
  const reversible = toCardData(raw("Sol Ring // Sol Ring", { oracle_id: undefined, layout: "reversible_card", image_uris: undefined, card_faces: [side, side] }));
  assert.deepEqual([reversible.name, reversible.oracleId, reversible.layout, reversible.cmc, reversible.faces.length], ["Sol Ring", "sol", "normal", 1, 1]);
});

test("related pieces include tokens, emblems and meld results, not other cards", () => {
  const part = (id: number, component: string, name: string, type_line: string) => ({ id: uuid(id), component, name, type_line });
  const card = toCardData(raw("X", { all_parts: [part(1, "combo_piece", "X", "Instant"), part(2, "token", "Goblin", "Token Creature — Goblin"), part(3, "combo_piece", "X Emblem", "Emblem — X"), part(4, "meld_part", "Y", "Creature"), part(5, "meld_result", "Z", "Creature"), part(6, "combo_piece", "Checklist", "Card"), part(7, "combo_piece", "The Monarch", "Card")] }));
  assert.deepEqual(card.tokens.map((token) => token.name), ["Goblin", "X Emblem", "Z", "The Monarch"]);
});

test("ids are fetched in batches of 75, spaced out", async () => {
  const { api, calls, waits } = client((_, body) => ({ body: { data: body!.identifiers.map((item) => raw(item.id!, { id: item.id! })) } }));
  const result = await api.fetchByIds([...Array.from({ length: 80 }, (_, i) => uuid(i)), "not-an-id"]);
  assert.equal(calls.length, 2);
  assert.equal(result.cards.length, 80);
  assert.deepEqual(result.notFound, ["not-an-id"]);
  assert.ok(waits.some((ms) => ms > 400), "waits for Scryfall's 2 requests a second");
});

test("names: exact printing, then set, then name, then fuzzy, then suggestions", async () => {
  const cards = [raw("Bolt", { id: uuid(1), set: "aaa", collector_number: "7" }), raw("Bolt", { id: uuid(2), set: "bbb", collector_number: "9" }), raw("Some // Bolt", { id: uuid(3), card_faces: [{ name: "Some" }, { name: "Bolt" }] })];
  const { api } = client((path, body) => {
    if (body)
      return {
        body: {
          data: body.identifiers.flatMap((item) => cards.filter((card) => (item.name ? card.name.split(" // ")[0] === item.name && (!item.set || card.set === item.set) : card.set === item.set && card.collector_number === item.collector_number)).slice(0, 1)),
        },
      };
    if (path.startsWith("/cards/named")) return path.includes("Bollt") ? { body: cards[0] } : { status: 404, body: { type: path.includes("Bo") ? "ambiguous" : undefined } };
    return { body: { data: ["Bolt", "Bolt Bend"] } };
  });
  const result = await api.fetchByNames([
    { name: "Bolt", set: "BBB", collectorNumber: "9" },
    { name: "Bolt", set: "zzz", collectorNumber: "1" },
    { name: "Some // Bolt" },
    { name: "Bollt" },
    { name: "Bo" },
    { name: "Nope" },
  ]);
  assert.deepEqual(result.matches.map((match) => [match.ref.name, match.card.id, match.how]), [["Bolt", uuid(2), "printing"], ["Bolt", uuid(1), "name"], ["Some // Bolt", uuid(3), "printing"], ["Bollt", uuid(1), "fuzzy"]]);
  assert.deepEqual(result.notFound.map((miss) => [miss.ref.name, miss.reason, miss.suggestions[0]]), [["Bo", "ambiguous", "Bolt"], ["Nope", "unknown", undefined]]);
});

test("a digital-only default printing is swapped for a paper one", async () => {
  const { api } = client((path) => ({ body: { data: [path.includes("search") ? raw("Pact", { id: uuid(9) }) : raw("Pact", { digital: true })] } }));
  const result = await api.fetchByNames([{ name: "Pact" }]);
  assert.equal(result.cards[0]!.id, uuid(9));
});

test("losing the connection reports the rest as offline", async () => {
  const api = createScryfall({ sleep: async () => {}, fetch: async () => { throw new TypeError("network"); } });
  const result = await api.fetchByNames([{ name: "Bolt" }, { name: "Shock" }]);
  assert.deepEqual(result.notFound.map((miss) => miss.reason), ["offline", "offline"]);
  await assert.rejects(api.searchCards("bolt"), { kind: "offline" });
});

test("search: 404 is an empty result, warnings come through, bad queries explain themselves", async () => {
  const { api } = client((path) => {
    if (path.includes("none")) return { status: 404, body: { object: "error" } };
    if (path.includes("bad")) return { status: 400, body: { details: "Unclosed parentheses." } };
    return { body: { data: [raw("A"), raw("B", { layout: "art_series" })], total_cards: 2, has_more: true, warnings: ["Ignored x"] } };
  });
  assert.deepEqual(await api.searchCards("none"), { cards: [], total: 0, hasMore: false, warnings: [] });
  const found = await api.searchCards("ok");
  assert.deepEqual([found.cards.length, found.hasMore, found.warnings], [1, true, ["Ignored x"]]);
  await assert.rejects(api.searchCards("bad"), { kind: "query", message: "Unclosed parentheses." });
});

test("429 waits as told and tries again; aborting stops", async () => {
  let first = true;
  const { api, waits } = client(() => {
    if (!first) return { body: { data: ["Bolt"] } };
    first = false;
    return { status: 429, body: {}, headers: { "retry-after": "7" } };
  });
  assert.deepEqual(await api.autocomplete("bol"), ["Bolt"]);
  assert.ok(waits.includes(7000));
  await assert.rejects(api.autocomplete("bol", AbortSignal.abort()), { name: "AbortError" });
});

test("tokens and far-off guesses do not stand in for a card", async () => {
  const { api } = client((path) => {
    if (path === "/cards/collection") return { body: { data: [raw("Knight", { layout: "token" })] } };
    if (path === "/catalog/card-names") return { body: { data: ["Sol Ring"] } };
    if (path.includes("Rng")) return { body: raw("Oathsworn Giant") };
    if (path.includes("Krenko")) return { body: raw("Krenko, Mob Boss") };
    if (path.includes("Godzilla")) return { body: raw("Zilortha, Strength Incarnate", { flavor_name: "Godzilla, King of the Monsters" }) };
    return { body: raw("Knight", { layout: "token" }) };
  });
  const result = await api.fetchByNames(["Knight", "Sol Rng", "Krenko Mob", "Godzilla, King of the Monsters"].map((name) => ({ name })));
  assert.deepEqual(result.matches.map((match) => match.card.name), ["Krenko, Mob Boss", "Zilortha, Strength Incarnate"]);
  assert.deepEqual(result.notFound.map((miss) => [miss.ref.name, miss.reason, miss.suggestions[0]]), [["Knight", "unknown", undefined], ["Sol Rng", "unknown", "Sol Ring"]]);
});

test("suggestions for misspelled names are the near ones", () => {
  const names = [
    "Sol Ring", "Soul Rend", "Solar Blast", "Swords to Plowshares", "Cyclonic Rift", "Cyclone Sire", "Teferi's Protection", "Teferi's Protege", "Rhystic Study", "Rhystic Tutor", "Smothering Tithe", "Smoldering Tar",
    "Jace, the Mind Sculptor", "Mind Sculpt", "Ashnod's Altar", "Ashnod's Cylix", "Atraxa, Praetors' Voice", "Heliod, Sun-Crowned", "Birds of Paradise", "Gift of Paradise", "Urza, Lord High Artificer", "Krenko's Command", "Krenko, Mob Boss",
    "Fire // Ice", "Birds of Paradise // Birds of Paradise",
  ];
  const typos = {
    "Sol Rng": "Sol Ring", "Swords to Plowshare": "Swords to Plowshares", "Cyclonc Rfit": "Cyclonic Rift", "Teferis Protecton": "Teferi's Protection", "Rhystic Studdy": "Rhystic Study", "Smoldering Tithe": "Smothering Tithe",
    "Jace Mind Sculpter": "Jace, the Mind Sculptor", "Ashnods Alter": "Ashnod's Altar", "Atraxa Preators": "Atraxa, Praetors' Voice", "Birds of Paridise": "Birds of Paradise", "Urza Lord High": "Urza, Lord High Artificer",
  };
  for (const [typed, name] of Object.entries(typos)) assert.deepEqual(closestNames(typed, names), [name], typed);
  for (const typed of ["Fier // Ice", "Fire / Icee"]) assert.equal(closestNames(typed, names)[0], "Fire // Ice", typed);
  assert.equal(closestNames("Otp", ["Ow", "Opt", "Okk"])[0], "Opt", "two swapped letters are one slip");
  assert.equal(closestNames("Krenko", names)[0], "Krenko, Mob Boss");
  assert.deepEqual(closestNames("Completely Different", names), []);
});
