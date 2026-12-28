import assert from "node:assert/strict";
import test from "node:test";
import { memoryKv, type KvBackend } from "../src/cards/kv.ts";
import { exportLibrary } from "../src/deck/export.ts";
import { createLibrary, diff } from "../src/deck/library.ts";
import { addCard, createDeck, moveBoard, setQty } from "../src/deck/model.ts";
import { card, fixtureStore } from "./cards-helpers.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function setup({ kv = memoryKv() as KvBackend | null, legacy = null as string | null, channel = null as never } = {}) {
  const clock = { now: Date.parse("2026-01-01T00:00:00Z") };
  const data = new Map<string, string>(legacy === null ? [] : [["decklab.commander.drafts.v1", legacy]]);
  const storage = { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key) };
  const library = createLibrary({ backend: Promise.resolve(kv), storage, channel, cards: fixtureStore(), now: () => clock.now });
  return { library, clock, data, storage, kv };
}

test("decks survive a reload, newest first, with a stable list", async () => {
  const { library, clock, kv } = setup();
  await library.ready;
  const a = library.save(createDeck({ name: "A" }));
  clock.now += 1000;
  library.save(createDeck({ name: "B" }));
  assert.deepEqual(library.list().map((deck) => deck.name), ["B", "A"]);
  assert.equal(library.list(), library.list());
  assert.equal(library.saveState(), "saving");
  await library.flush();
  assert.equal(library.saveState(), "saved");
  const again = setup({ kv }).library;
  await again.ready;
  assert.deepEqual(again.get(a.id), a);
});

test("saving before loading finishes loses nothing", async () => {
  const kv = memoryKv();
  const first = setup({ kv }).library;
  first.save(createDeck({ name: "Old" }));
  await first.flush();
  const { library } = setup({ kv });
  library.save(createDeck({ name: "Quick" }));
  await library.ready;
  assert.deepEqual(library.list().map((deck) => deck.name).sort(), ["Old", "Quick"]);
});

test("deleting can be undone, and expires after 30 days", async () => {
  const { library, clock, kv } = setup();
  const deck = library.save(createDeck());
  library.remove(deck.id);
  assert.deepEqual([library.list().length, library.get(deck.id), library.removed().length], [0, undefined, 1]);
  library.restore(deck.id);
  assert.equal(library.get(deck.id), deck);
  library.remove(deck.id);
  await library.flush();
  const later = createLibrary({ backend: Promise.resolve(kv), storage: null, channel: null, cards: fixtureStore(), now: () => clock.now + 31 * 24 * 3600_000 });
  await later.ready;
  assert.equal(later.removed().length, 0);
  assert.deepEqual(await kv!.all("revisions"), []);
});

test("quick edits share a revision; snapshots and restores stand alone", async () => {
  const { library, clock } = setup();
  let deck = library.save(addCard(createDeck(), card("Forest")));
  const edit = (qty: number, wait: number) => {
    clock.now += wait;
    deck = library.save(setQty(library.get(deck.id)!, deck.entries[0]!.id, qty));
  };
  edit(2, 5_000);
  edit(3, 40_000);
  library.snapshot(deck.id, "Before the event");
  edit(4, 1_000);
  await library.flush();
  const quantities = async () => (await library.revisions(deck.id)).map((revision) => [revision.label, revision.deck.entries[0]!.qty]);
  assert.deepEqual((await quantities()).length, 4);
  const saved = (await library.revisions(deck.id)).find((revision) => revision.label === "Before the event")!;
  clock.now += 1000;
  await library.restoreRevision(deck.id, saved.id);
  assert.equal(library.get(deck.id)!.entries[0]!.qty, 3);
  await library.flush();
  assert.deepEqual((await quantities())[0], ["Restored Before the event", 3]);
});

test("only the last 50 automatic revisions are kept", async () => {
  const { library, clock } = setup();
  let deck = library.save(addCard(createDeck(), card("Forest")));
  library.snapshot(deck.id, "Keep me");
  for (let i = 2; i < 60; i += 1) {
    clock.now += 60_000;
    deck = library.save(setQty(deck, deck.entries[0]!.id, i));
    await library.flush();
  }
  await settle();
  const revisions = await library.revisions(deck.id);
  assert.equal(revisions.filter((revision) => revision.label === null).length, 50);
  assert.equal(revisions.at(-1)!.label, "Keep me");
});

test("a full disk keeps the deck over its history, a broken one says so and recovers", async () => {
  const inner = memoryKv();
  let mode: "full" | "broken" | "ok" = "full";
  const kv: KvBackend = {
    all: inner.all,
    write: async (changes) => {
      if (mode === "broken" || (mode === "full" && changes.some((change) => change.store === "revisions"))) throw new Error("QuotaExceededError");
      return inner.write(changes);
    },
  };
  const { library } = setup({ kv });
  await library.ready;
  const deck = library.save(createDeck({ name: "One" }));
  await library.flush();
  assert.equal(library.saveState(), "saved");
  assert.equal((await inner.all("decks")).length, 1);
  mode = "broken";
  library.save({ ...deck, name: "Two" });
  await library.flush();
  assert.equal(library.saveState(), "error");
  assert.equal(library.get(deck.id)!.name, "Two");
  mode = "ok";
  await library.flush();
  assert.equal(library.saveState(), "saved");
  assert.equal(((await inner.all("decks")) as { deck: { name: string } }[])[0]!.deck.name, "Two");
});

test("no database: local storage takes over, and moves back later", async () => {
  const { library, storage, data } = setup({ kv: null });
  library.save(createDeck({ name: "Kept" }));
  await library.flush();
  assert.equal(library.saveState(), "saved");
  const kv = memoryKv();
  const later = createLibrary({ backend: Promise.resolve(kv), storage, channel: null, cards: fixtureStore() });
  await later.ready;
  assert.equal(later.list()[0]!.name, "Kept");
  assert.equal((await kv.all("decks")).length, 1);
  assert.equal([...data.keys()].filter((key) => key.includes("/decks/")).length, 0);
});

test("other tabs see changes", async () => {
  const kv = memoryKv();
  const tabs: { postMessage(data: unknown): void; onmessage: ((event: MessageEvent) => void) | null }[] = [];
  const open = () => {
    const tab = { onmessage: null as ((event: MessageEvent) => void) | null, postMessage: (data: unknown) => tabs.filter((other) => other !== tab).forEach((other) => other.onmessage?.({ data: structuredClone(data) } as MessageEvent)) };
    tabs.push(tab);
    return setup({ kv, channel: tab as never }).library;
  };
  const [one, two] = [open(), open()];
  await Promise.all([one.ready, two.ready]);
  const deck = one.save(createDeck({ name: "Shared" }));
  await one.flush();
  assert.equal(two.get(deck.id)!.name, "Shared");
  two.save({ ...two.get(deck.id)!, name: "Renamed" });
  await two.flush();
  assert.equal(one.get(deck.id)!.name, "Renamed");
  assert.equal((await one.revisions(deck.id)).length, 2, "each tab keeps its own history entry");
});

test("old DeckLab decks move over once, and the old copy stays", async () => {
  const bolt = card("Lightning Bolt");
  const copy = (n: number, printingId: string) => ({ copyId: `copy-${n}`, printingId });
  const legacy = JSON.stringify([
    {
      id: "draft-1", name: "My goblins", role: "account", updatedAt: "2025-05-05T00:00:00.000Z",
      cards: [
        { gameplayId: "oracle-krenko", name: "Krenko, Mob Boss", commander: true, section: "commander", copies: [copy(1, "krenko-1")] },
        { gameplayId: `scryfall-${bolt.oracleId}`, name: "Lightning Bolt", commander: false, section: "mainboard", copies: [copy(2, bolt.id), copy(3, bolt.id)] },
        { gameplayId: "oracle-island", name: "Island", commander: false, section: "sideboard", copies: [copy(4, "x"), copy(5, "x")] },
      ],
      unresolvedEntries: [
        { rawLine: "1 Blot", cardQuery: "Blot", quantity: 1, section: "mainboard", status: "unknown", removed: false, candidates: [] },
        { rawLine: "gone", cardQuery: "gone", quantity: 1, section: "mainboard", status: "unknown", removed: true, candidates: [] },
      ],
    },
    "damaged",
  ]);
  const { library, data, kv, storage } = setup({ legacy });
  await library.ready;
  await settle();
  const deck = library.get("draft-1")!;
  assert.deepEqual(deck.entries.map((entry) => `${entry.qty} ${entry.name} ${entry.board} ${entry.printingId === card(entry.name).id}`).sort(), ["1 Krenko, Mob Boss commander true", "2 Island side true", "2 Lightning Bolt main true"]);
  assert.deepEqual(deck.unresolved.map((line) => line.raw), ["1 Blot"]);
  assert.equal(data.get("decklab.commander.drafts.v1"), legacy);
  library.remove("draft-1");
  await library.flush();
  const again = createLibrary({ backend: Promise.resolve(kv), storage, channel: null, cards: fixtureStore() });
  await again.ready;
  assert.equal(again.list().length, 0, "not carried over a second time");
});

test("backups merge without losing either version", async () => {
  const { library, clock } = setup();
  const deck = library.save(createDeck({ name: "Shared" }));
  const backup = exportLibrary([deck, createDeck({ name: "Only in backup" })]);
  clock.now += 60_000;
  library.save({ ...deck, name: "Edited since" });
  assert.deepEqual(await library.restoreBackup(backup), { added: 1, updated: 0, kept: 1 });
  assert.equal(library.get(deck.id)!.name, "Edited since");
  assert.ok((await library.revisions(deck.id)).some((revision) => revision.label === "From backup" && revision.deck.name === "Shared"));
  await library.restoreBackup([{ ...deck, name: "Newer", updatedAt: "2030-01-01T00:00:00.000Z" }]);
  assert.equal(library.get(deck.id)!.name, "Newer");
  assert.ok((await library.revisions(deck.id)).some((revision) => revision.deck.name === "Edited since"));
  await assert.rejects(library.restoreBackup("{}"), /not a DeckLab backup/);
});

test("diff names what changed", () => {
  let a = addCard(addCard(addCard(createDeck(), card("Forest"), { qty: 2 }), card("Murder")), card("Sol Ring"));
  const b = addCard(moveBoard(setQty(setQty(a, a.entries[0]!.id, 5), a.entries[1]!.id, 0), a.entries[2]!.id, "side"), card("Island"));
  assert.deepEqual(diff(a, b), {
    added: [{ name: "Island", board: "main", qty: 1 }],
    removed: [{ name: "Murder", board: "main", qty: 1 }],
    changed: [{ name: "Forest", board: "main", what: "2 to 5" }, { name: "Sol Ring", board: "side", what: "moved from main" }],
  });
});

test("a named snapshot that does not fit waits as an error while the deck itself is saved", async () => {
  const inner = memoryKv();
  let full = true;
  const kv: KvBackend = { all: inner.all, write: async (changes) => {
    if (full && changes.some((change) => change.store === "revisions" && change.value)) throw new Error("QuotaExceededError");
    return inner.write(changes);
  } };
  const { library } = setup({ kv });
  await library.ready;
  const deck = library.save(createDeck({ name: "One" }));
  library.snapshot(deck.id, "Keep");
  await library.flush();
  assert.equal(library.saveState(), "error");
  assert.equal((await inner.all("decks")).length, 1);
  full = false;
  await library.flush();
  assert.equal(library.saveState(), "saved");
  assert.ok((await library.revisions(deck.id)).some((revision) => revision.label === "Keep"));
});

test("an edit made the moment saving ends is still written", async () => {
  const { library, kv } = setup();
  await library.ready;
  let edited = false;
  library.subscribe(() => {
    if (edited || library.saveState() !== "saved" || !library.list().length) return;
    edited = true;
    library.save({ ...library.list()[0]!, name: "Two" });
  });
  library.save(createDeck({ name: "One" }));
  await settle();
  assert.equal(((await kv!.all("decks")) as { deck: { name: string } }[])[0]!.deck.name, "Two");
  assert.equal(library.saveState(), "saved");
});

test("an unreadable database is left alone, so old decks cannot replace newer ones", async () => {
  const legacy = JSON.stringify([{ id: "d", name: "Old", updatedAt: "2025-01-01T00:00:00.000Z", cards: [], unresolvedEntries: [] }]);
  let writes = 0;
  const kv: KvBackend = { all: async () => { throw new Error("unreadable"); }, write: async () => void (writes += 1) };
  const { library } = setup({ kv, legacy });
  await library.ready;
  assert.equal(library.list()[0]!.name, "Old");
  assert.equal(writes, 0);
});

test("a damaged saved deck does not take the others down", async () => {
  const kv = memoryKv();
  const good = createDeck({ name: "Good" });
  await kv.write([{ store: "decks", key: "bad", value: null }, { store: "decks", key: good.id, value: { deck: good, removedAt: null } }]);
  const { library } = setup({ kv });
  await library.ready;
  assert.deepEqual(library.list().map((deck) => deck.name), ["Good"]);
});
