import assert from "node:assert/strict";
import test from "node:test";
import { buildDeck, importDecklist, retryOffline } from "../../src/deck/import.ts";
import { parseCategoryHeader, parseSectionHeader } from "../../src/deck/parse-text.ts";
import { readDeck, writeDeckFile } from "../../src/deck/json.ts";
import { addCard, combineDecks, createDeck, setNote } from "../../src/deck/model.ts";
import { deckToText, replaceFromText } from "../../src/deck/text-edit.ts";
import { card, fixtureStore, online } from "../cards/helpers.ts";

const lines = (text: string) => importDecklist(text).lines.map((line) => [line.qty, line.name, line.board, line.set ?? "", line.collectorNumber ?? "", line.foil ? "F" : "", line.categories.join("+")].join("|").replace(/\|+$/, ""));

test("section headers tolerate counts, colons, markers and brackets", () => {
  for (const line of ["Commander (1)", "COMMANDER:", "// Commander", "## Commanders (2)", "[Commander]", "Command Zone"]) assert.equal(parseSectionHeader(line), "commander", line);
  for (const line of ["Mainboard (99)", "Deck", "Main Deck:", "Library"]) assert.equal(parseSectionHeader(line), "main", line);
  for (const line of ["SIDEBOARD:", "Sideboard [5]", "Companion"]) assert.equal(parseSectionHeader(line), "side", line);
  for (const line of ["Maybeboard (10)", "Considering"]) assert.equal(parseSectionHeader(line), "maybe", line);
  assert.equal(parseSectionHeader("Sol Ring"), null);
});

test("category headers are recognized without eating card names", () => {
  for (const line of ["Creature (12)", "Instants", "Card Draw", "Board Wipes:", "## Lands", "// Mana Rocks", "Ramp - 10", "Win Conditions", "Artifact Creatures"]) assert.ok(parseCategoryHeader(line), line);
  for (const line of ["Sol Ring", "Counterspell", "1 Creatures", "Lightning Bolt", "// Thrasios & Tymna — my favorite value pile"]) assert.equal(parseCategoryHeader(line), null, line);
});

test("Arena", () => {
  const parsed = importDecklist("About\nName Goblin time\n\nCommander\n1 Krenko, Mob Boss (FDN) 204\n\nDeck\n4 Mountain (FDN) 280\n1 Fire // Ice (DMR) 215\n\nSideboard\n1 Murder (M20) 109");
  assert.deepEqual([parsed.name, parsed.detected], ["Goblin time", "Arena list"]);
  assert.deepEqual(parsed.lines.map((line) => `${line.board} ${line.qty} ${line.name} ${line.set} ${line.collectorNumber}`), ["commander 1 Krenko, Mob Boss fdn 204", "main 4 Mountain fdn 280", "main 1 Fire // Ice dmr 215", "side 1 Murder m20 109"]);
});

test("Archidekt text with foils, categories, flags and labels", () => {
  const text = "1x Krenko, Mob Boss (fdn) 204 *F* [Commander{top}] ^Have,#37d67a^\n1x Sol Ring (c21) 263 [Ramp,Artifact]\n1x Murder [Maybeboard{noDeck}{noPrice},Removal]\n1x Island [Bench{noDeck}]";
  assert.deepEqual(lines(text), ["1|Krenko, Mob Boss|commander|fdn|204|F", "1|Sol Ring|main|c21|263||Ramp+Artifact", "1|Murder|maybe|||||Removal".replace("|||||", "||||"), "1|Island|main||||Bench"]);
  assert.deepEqual(importDecklist(text).categories.find((category) => category.name === "Bench"), { name: "Bench", inDeck: false, inPrice: true });
});

test("Moxfield tags, set-only hints, etched, PLST numbers and XMage lines", () => {
  assert.deepEqual(lines("1 Sol Ring (PLST) C21-263 *E* #Mana Rocks #!Fast\n1 Island [ICE]\n1 [M20:109] Murder\nSB: 2 Forest\n1 Swamp (foil)\n1 Plains #Commander"), [
    "1|Sol Ring|main|plst|C21-263|F|Mana Rocks+Fast", "1|Island|main|ice", "1|Murder|main|m20|109", "2|Forest|side", "1|Swamp|main|||F", "1|Plains|commander",
  ]);
});

test("hand-typed lists", () => {
  assert.deepEqual(lines("Sol Ring\n- 2 Island\n• 3x Forest\n1 x Murder\n\u00a01\u00a0Swamp\u00a0\nPlains x4\n-----\n// a note about the deck here ok\n1,Krenko, Mob Boss"), [
    "1|Sol Ring|main", "2|Island|main", "3|Forest|main", "1|Murder|main", "1|Swamp|main", "4|Plains|main", "1|Krenko, Mob Boss|main",
  ]);
});

test("grouped lists: role headers become categories, type headers do not", () => {
  assert.deepEqual(lines("Commander (1)\n1x Krenko, Mob Boss\n\nCreature (1)\n1x Soul Warden\n\nRamp (1)\n1x Sol Ring\n\nMaybeboard (1)\n1x Counterspell\n\nTokens\n1 Goblin"), [
    "1|Krenko, Mob Boss|commander", "1|Soul Warden|main", "1|Sol Ring|main||||Ramp", "1|Counterspell|maybe",
  ]);
  assert.match(importDecklist("1 Island\n\nTokens:\n1 Goblin").notes[0]!, /1 token line/);
});

test("a blank line can set the commander or sideboard apart", () => {
  const boards = (text: string) => importDecklist(text).lines.map((line) => line.board).join(" ");
  assert.equal(boards("60 Mountain\n\n15 Murder"), "main side");
  assert.equal(boards("1 Krenko, Mob Boss\n\n99 Mountain"), "commander main");
  assert.equal(boards("99 Mountain\n\n1 Krenko, Mob Boss"), "main commander");
  assert.equal(boards("20 Mountain\n\n20 Island\n\n20 Murder"), "main main main");
  assert.equal(boards("Commander\n1 Krenko, Mob Boss\n\n99 Mountain"), "commander main");
});

test("bad quantities stay as lines to fix", () => {
  const parsed = importDecklist("0 Sol Ring\n1.5 Island\n4000 Forest\n3");
  assert.equal(parsed.lines.length, 4);
  assert.ok(parsed.lines.every((line) => line.error));
});

test("spreadsheets from several sites", () => {
  assert.deepEqual(lines('Count,Tradelist Count,Name,Edition,Condition,Language,Foil,Tags,Last Modified,Collector Number\n"1","0","Krenko, Mob Boss","fdn","NM","English","foil","Boss","2024","204"'), ["1|Krenko, Mob Boss|main|fdn|204|F|Boss"], "Moxfield");
  assert.deepEqual(lines("Count,Tradelist Count,Name,Edition,Edition Code,Card Number,Foil\n4,0,Lightning Bolt,Magic 2010,M10,146,"), ["4|Lightning Bolt|main|m10|146"], "Deckbox");
  assert.deepEqual(lines("Name,Set code,Set name,Collector number,Foil,Rarity,Quantity,Scryfall ID\nSol Ring,C21,Commander 2021,263,normal,uncommon,1,abc"), ["1|Sol Ring|main|c21|263"], "ManaBox");
  assert.deepEqual(lines("Quantity\tName\tBoard\tCategories\r\n2\tIsland\tSideboard\tLands; Blue\r\n"), ["2|Island|side||||Lands+Blue"], "tab separated");
  assert.deepEqual(lines("sep=;\nqty;card name;edition\n1;\"Say \"\"Hi\"\"\";Magic 2010\nx;Bad;"), ['1|Say "Hi"|main', "|Bad|main"]);
});

test("Forge, MTGO and Cockatrice files", () => {
  const forge = importDecklist("[metadata]\nName=Test\n[Commander]\n1 Krenko, Mob Boss|FDN|1\n[Main]\n4 Mountain|M20|2\n1 Sol Ring+|C21|[263]\n[Sideboard]\n1 Murder\n[Avatar]\n1 Foo");
  assert.deepEqual(forge.lines.map((line) => [line.qty, line.name, line.board, line.set, line.collectorNumber, line.foil]), [
    [1, "Krenko, Mob Boss", "commander", "fdn", undefined, false], [4, "Mountain", "main", "m20", undefined, false], [1, "Sol Ring", "main", "c21", "263", true], [1, "Murder", "side", undefined, undefined, false],
  ]);
  assert.deepEqual([forge.name, forge.notes.length], ["Test", 1]);
  assert.deepEqual(lines('<?xml version="1.0"?><Deck><Cards CatID="1" Quantity="4" Sideboard="false" Name="Jace&apos;s Ruse" Annotation="0" /><Cards CatID="2" Quantity="2" Sideboard="true" Name="Fire/Ice" /></Deck>'), ["4|Jace's Ruse|main", "2|Fire/Ice|side"]);
  const cod = importDecklist('<?xml version="1.0"?><cockatrice_deck version="1"><deckname>A &amp; B</deckname><zone name="main"><card number="2" name="Sol Ring" setShortName="C21" collectorNumber="263" uuid=""/></zone><zone name="side"><card number="1" name="Murder"/></zone><zone name="tokens"><card number="1" name="Goblin"/></zone></cockatrice_deck>');
  assert.deepEqual([cod.name, cod.lines.map((line) => `${line.qty} ${line.name} ${line.board} ${line.set ?? ""}`), cod.notes.length], ["A & B", ["2 Sol Ring main c21", "1 Murder side "], 1]);
});

test("building keeps every line, corrects typos and guesses format and commander", async () => {
  const names = ["Sol Ring", "Krenko, Mob Boss", "Goblin Warchief", "Lightnin Bolt", "Not A Card"];
  const result = await buildDeck(importDecklist(`${names.map((name) => `1 ${name}`).join("\n")}\n95 Mountain\n0 Murder`), fixtureStore());
  assert.equal(result.deck.format, "commander");
  assert.equal(result.guessedCommander, "Krenko, Mob Boss");
  assert.equal(result.deck.entries.find((entry) => entry.board === "commander")!.name, "Krenko, Mob Boss");
  assert.deepEqual(result.corrected, [{ from: "Lightnin Bolt", to: "Lightning Bolt" }]);
  assert.deepEqual(result.deck.unresolved.map((line) => [line.raw, line.reason]), [["1 Not A Card", "unknown"], ["0 Murder", "invalid"]]);
  assert.equal((await buildDeck(importDecklist("4 Lightning Bolt\n56 Mountain"), fixtureStore())).deck.format, "modern");
  assert.equal((await buildDeck(importDecklist("4 Black Lotus\n56 Mountain"), fixtureStore())).deck.format, "vintage");
});

test("offline lines wait and resolve later", async () => {
  const store = fixtureStore();
  online.value = false;
  const { deck } = await buildDeck(importDecklist("2 Sol Ring"), store);
  assert.equal(deck.unresolved[0]!.reason, "offline");
  assert.equal(await retryOffline(deck, store), deck);
  online.value = true;
  const fixed = await retryOffline(deck, store);
  assert.deepEqual([fixed.unresolved.length, fixed.entries[0]!.qty], [0, 2]);
});

test("unknown JSON explains itself", () => {
  assert.equal(importDecklist('{"a":1}').lines.length, 0);
  assert.equal(importDecklist('{"a":1}').notes.length, 1);
});

test("lines Forge would not write are kept, and [Main] alone does not make a Forge file", () => {
  const forge = importDecklist("[metadata]\nName=X\n[Main]\n4x Lightning Bolt|M10\nSol Ring\n1 Forest|ZNR|2");
  assert.deepEqual(forge.lines.map((line) => [line.qty, line.name, line.set]), [[4, "Lightning Bolt", "m10"], [1, "Sol Ring", undefined], [1, "Forest", "znr"]]);
  const typed = importDecklist("[Main]\n4x Lightning Bolt\nSol Ring\n[Sideboard]\n2 Negate");
  assert.deepEqual(typed.lines.map((line) => [line.qty, line.name, line.board]), [[4, "Lightning Bolt", "main"], [1, "Sol Ring", "main"], [2, "Negate", "side"]]);
});

test("x4 counts, and junk stays quick and visible", () => {
  assert.deepEqual(importDecklist("x4 Forest").lines.map((line) => [line.qty, line.name]), [[4, "Forest"]]);
  const started = Date.now();
  const { lines } = importDecklist(`1 a${" ".repeat(200_000)}b\n1 a${" #a".repeat(50_000)}`);
  assert.ok(Date.now() - started < 1000);
  assert.equal(lines[0]!.name, "a b");
  assert.match(lines[1]!.error!, /too long/);
});

test("an offline line keeps its printing and finish until it is found", async () => {
  const store = fixtureStore();
  const wanted = card("Lightning Bolt");
  online.value = false;
  const built = await buildDeck(importDecklist(`2 Lightning Bolt (${wanted.set}) ${wanted.collectorNumber} *F* [Burn]`), store);
  online.value = true;
  const deck = readDeck(JSON.parse(writeDeckFile(built.deck)).deck)!;
  const refs: unknown[] = [];
  const fixed = await retryOffline(deck, { ...store, resolveNames: (list) => { refs.push(...list); return store.resolveNames(list); } });
  assert.deepEqual(refs, [{ name: "Lightning Bolt", set: wanted.set, collectorNumber: wanted.collectorNumber }]);
  assert.deepEqual(fixed.entries.map((entry) => [entry.qty, entry.printingId, entry.foil, entry.categories]), [[2, wanted.id, true, ["Burn"]]]);
});

test("editing as text leaves lines that are not cards exactly as they were", async () => {
  const store = fixtureStore();
  online.value = false;
  const { deck } = await buildDeck(importDecklist("Deck\n3\n0 Lightning Bolt\n1 Lightning Bolt (M11) 149 *F* [Burn]\n\nSideboard\n1.5 Island"), store);
  online.value = true;
  const again = await replaceFromText(deck, deckToText(deck), store);
  assert.deepEqual(again.unresolved, deck.unresolved);
  const csv = (await buildDeck(importDecklist("Quantity,Name,Set code,Collector number\n2,Nope Card,m11,149"), store)).deck;
  assert.deepEqual((await replaceFromText(csv, deckToText(csv), store)).unresolved, csv.unresolved);
  assert.equal((await replaceFromText(deck, "Deck\n3", store)).unresolved.length, 1);
});

test("editing as text keeps lines that look like headings or comments, and can move them", async () => {
  const store = fixtureStore();
  const line = (id: string, raw: string, query = "Nope", board: "main" | "side" = "main") => ({ id, raw, qty: 1, query, board, categories: [], reason: "unknown" as const, suggestions: [] });
  const deck = { ...addCard(createDeck(), card("Island")), unresolved: [line("a", "Counterspells,"), line("b", "// Nope"), line("c", "Name: Nope"), line("d", ""), line("e", "SB: 1 Nope", "Nope", "side")] };
  const text = deckToText(deck);
  assert.deepEqual((await replaceFromText(deck, text, store)).unresolved, deck.unresolved);
  const moved = await replaceFromText(deck, "1 Island\nSB: 1 Nope\nMaybeboard\n// Nope", store);
  assert.deepEqual(moved.unresolved.map((item) => [item.id, item.board]), [["e", "main"], ["b", "maybe"]]);
  assert.equal(moved.name, deck.name);
});

test("a quantity of 0 in the text removes the card", async () => {
  const deck = addCard(addCard(createDeck(), card("Island")), card("Murder"));
  const next = await replaceFromText(deck, "0 Island\n- 0x Sol Ring\nSol Ring x0\n1 Murder", fixtureStore());
  assert.deepEqual([next.entries.map((entry) => entry.name), next.unresolved], [["Murder"], []]);
});

test("adding a list to a deck keeps printings, notes and lines to fix, with ids of its own", () => {
  const into = addCard(addCard(createDeck(), card("Krenko, Mob Boss"), { board: "commander" }), card("Island"));
  let from = addCard(addCard(createDeck(), card("Thrasios, Triton Hero"), { board: "commander" }), { ...card("Island"), id: "not-cached" }, { categories: ["Lands"], foil: true });
  from = setNote(from, from.entries[1]!.id, "From grandma");
  from = { ...from, unresolved: [{ id: "u", raw: "1 Blot", qty: 1, query: "Blot", board: "main", categories: [], reason: "unknown", suggestions: [] }] };
  const next = combineDecks(into, from);
  assert.equal(combineDecks(into, { ...from, unresolved: [{ ...from.unresolved[0]!, board: "commander" }] }).unresolved[0]!.board, "main");
  assert.deepEqual(next.entries.map((entry) => [entry.name, entry.board, entry.printingId === "not-cached", entry.note]), [
    ["Krenko, Mob Boss", "commander", false, undefined], ["Island", "main", false, undefined], ["Thrasios, Triton Hero", "main", false, undefined], ["Island", "main", true, "From grandma"],
  ]);
  assert.equal(new Set([...next.entries, ...from.entries, ...into.entries].map((entry) => entry.id)).size, 6);
  assert.deepEqual([next.categories.map((category) => category.name), next.unresolved.map((line) => [line.raw, line.id === "u"])], [["Lands"], [["1 Blot", false]]]);
  assert.equal(combineDecks(next, from).entries.at(-1)!.note, "From grandma");
});

test("card names that look like a set code, a count or a heading stay whole", () => {
  for (const name of ["Chief Engineer (Rank)", "Hazmat Suit (Used)", "X"]) assert.deepEqual(lines(`1 ${name}`), [`1|${name}|main`]);
  for (const name of ["Prototype X-8", "Enterprise NX-01", "70,000 Light-Years from Home"]) assert.deepEqual(lines(name), [`1|${name}|main`]);
  assert.deepEqual(lines("2 X (PW25) 12\n1 Island (Dmr) 263\n1 Swamp (dmr)"), ["2|X|main|pw25|12", "1|Island|main|dmr|263", "1|Swamp|main|dmr"]);
});

test("a companion that Arena lists twice is one card", () => {
  const arena = (side: string) => lines(`Companion\n1 Jegantha, the Wellspring (IKO) 222\n\nDeck\n60 Mountain\n\nSideboard\n${side}`);
  assert.deepEqual(arena("1 Jegantha, the Wellspring (IKO) 222\n1 Murder"), ["60|Mountain|main", "1|Jegantha, the Wellspring|side|iko|222", "1|Murder|side"]);
  assert.equal(arena("1 Murder").length, 3);
});
