import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import {
  acceptDeckImport,
  createGameDeckCopy,
  reviewPastedDecklist,
  setDraftCardQuantity,
  type DeckDraft,
} from "../src/decks/import.ts";
import {
  applySnapshot,
  createBaselineHistory,
  createBrowserRevisionStorage,
  ensureBaselines,
  gameDeckCopyStaleness,
  latestRevision,
  parseRevisionStore,
  pinnedRevisionsFor,
  pruneRevisions,
  recordRevision,
  restoreRevision,
  serializeRevisionStore,
  type DeckRevisionHistory,
} from "../src/decks/revisions.ts";
import {
  addCardToDraft,
  buildLibraryEntry,
  createBlankDraft,
  duplicateDraft,
  effectiveArtKey,
  filterLibrary,
  libraryFilterCounts,
  printingAssignment,
  setDraftPrintingCounts,
} from "../src/decks/library.ts";

const T0 = "2026-12-16T00:00:00.000Z";
const at = (seconds: number) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

function makeDraft(role: "account" | "guest" = "account", id = "d1"): DeckDraft {
  const preview = reviewPastedDecklist(
    "Commander\n1 Thrasios, Triton Hero\nMainboard\n1 Sol Ring\n3 Forest (M21) 272",
    fixtureCatalog,
    { role },
  );
  return acceptDeckImport(preview, fixtureCatalog, { id, name: "Test Deck", role, now: T0 });
}

function edit(draft: DeckDraft, seconds: number, forestQty: number): DeckDraft {
  return setDraftCardQuantity(draft, "oracle-forest", "mainboard", false, forestQty, fixtureCatalog, at(seconds));
}

test("rapid autosaves coalesce into one numbered revision; later saves append", () => {
  let draft = makeDraft();
  let history = recordRevision(null, draft, { now: T0 })!;
  assert.equal(latestRevision(history).revision, 1);
  draft = edit(draft, 60, 4);
  history = recordRevision(history, draft, { now: at(60) })!;
  assert.equal(latestRevision(history).revision, 2);
  assert.match(latestRevision(history).summary, /Forest 3→4/);
  draft = edit(draft, 65, 5);
  history = recordRevision(history, draft, { now: at(65) })!;
  assert.equal(history.revisions.length, 2, "coalesced");
  assert.match(latestRevision(history).summary, /Forest 3→5/);
  draft = edit(draft, 200, 6);
  history = recordRevision(history, draft, { now: at(200) })!;
  assert.deepEqual(history.revisions.map((r) => r.revision), [1, 2, 3]);
  // Unchanged content creates nothing.
  assert.equal(recordRevision(history, draft, { now: at(201) }), history);
});

test("restore creates a new current revision without overwriting history", () => {
  let draft = makeDraft();
  let history = recordRevision(null, draft, { now: T0 })!;
  draft = edit(draft, 100, 8);
  history = recordRevision(history, draft, { now: at(100) })!;
  const restored = restoreRevision(history, 1, at(300));
  assert.equal(restored.revision, 3);
  assert.equal(restored.history.revisions.length, 3);
  assert.deepEqual(restored.history.revisions[1], history.revisions[1]);
  const latest = latestRevision(restored.history);
  assert.equal(latest.restoredFrom, 1);
  const back = applySnapshot(draft, restored.snapshot, at(300));
  assert.equal(back.cards.find((c) => c.gameplayId === "oracle-forest")!.copies.length, 3);
  assert.throws(() => restoreRevision(history, 99), /not found/);
  // A restore revision is never coalesced into by the next save.
  const next = recordRevision(restored.history, edit(back, 301, 4), { now: at(301) })!;
  assert.equal(next.revisions.length, 4);
});

test("pruning never removes revisions referenced by a captured Game deck copy", () => {
  let draft = makeDraft();
  let history: DeckRevisionHistory = recordRevision(null, draft, { now: T0 })!;
  for (let i = 1; i <= 6; i += 1) {
    draft = edit(draft, i * 100, 3 + i);
    history = recordRevision(history, draft, { now: at(i * 100) })!;
  }
  const links = [{ draftId: "d1", revision: 2 }];
  const pinned = pinnedRevisionsFor(links, "d1");
  const pruned = pruneRevisions(history, { keep: 2, pinned });
  assert.deepEqual(pruned.revisions.map((r) => r.revision), [2, 6, 7]);
  assert.equal(pruneRevisions(history, { keep: 2 }).revisions.length, 2);
  // Pinned latest revision is not overwritten by coalescing.
  const pinnedLatest = recordRevision(history, edit(draft, 605, 1), { now: at(605), pinned: new Set([7]) })!;
  assert.equal(pinnedLatest.revisions.length, 8);
  assert.equal(history.revisions[6]!.revision, 7);
});

test("v1 drafts migrate with a baseline revision; Guest drafts are ignored", () => {
  const account = makeDraft("account", "a1");
  const guest = makeDraft("guest", "g1");
  const store = ensureBaselines({}, [account, guest]);
  assert.deepEqual(Object.keys(store), ["a1"]);
  assert.equal(store.a1!.revisions[0]!.summary, "Baseline");
  assert.equal(store.a1!.lastNumber, 1);
  assert.throws(() => createBaselineHistory(guest), /Guest/);
  assert.equal(recordRevision(null, guest), null);
  const existing = createBaselineHistory(account);
  assert.equal(recordRevision(existing, guest), existing);
  assert.equal(ensureBaselines(store, [account])["a1"], store.a1);
});

test("storage round-trips and rejects corrupt or Guest revision payloads", () => {
  const history = createBaselineHistory(makeDraft());
  let stored: string | null = null;
  const storage = createBrowserRevisionStorage({
    getItem: () => stored,
    setItem: (_k, v) => {
      stored = v;
    },
  });
  assert.equal(storage.save({ d1: history }), true);
  assert.deepEqual(storage.load(), { d1: history });

  assert.deepEqual(parseRevisionStore("{nope"), {});
  assert.deepEqual(parseRevisionStore(JSON.stringify({ version: 1, histories: { d1: history } })), {});
  const guest = { ...history, role: "guest" };
  const badNumbers = { ...history, lastNumber: 0 };
  const mismatched = { ...history, deckId: "other" };
  const badRevision = { ...history, revisions: [{ revision: "1" }] };
  const parsed = parseRevisionStore(
    JSON.stringify({ version: 2, histories: { d1: guest, d2: badNumbers, d3: mismatched, d4: badRevision, d1ok: history } }),
  );
  assert.deepEqual(parsed, {});
  assert.deepEqual(Object.keys(parseRevisionStore(serializeRevisionStore({ d1: history }))), ["d1"]);
  const failing = createBrowserRevisionStorage({ getItem: () => null, setItem: () => { throw new Error("quota"); } });
  assert.equal(failing.save({}), false);
});

test("Game deck copy staleness follows revisions and survives later edits", () => {
  let draft = makeDraft();
  let history = recordRevision(null, draft, { now: T0 })!;
  const copy = createGameDeckCopy(draft, fixtureCatalog, { copyId: "c1", now: T0 });
  const link = { draftId: "d1", revision: latestRevision(history).revision };
  assert.equal(gameDeckCopyStaleness(link, history).state, "current");
  draft = edit(draft, 500, 9);
  history = recordRevision(history, draft, { now: at(500) })!;
  const staleness = gameDeckCopyStaleness(link, history);
  assert.deepEqual(staleness, { state: "stale", capturedRevision: 1, currentRevision: 2 });
  assert.equal(copy.cards.find((c) => c.gameplayId === "oracle-forest")!.copies.length, 3, "snapshot unchanged");
  assert.equal(gameDeckCopyStaleness({ draftId: "d1", revision: 9 }, history).state, "missing");
  assert.equal(gameDeckCopyStaleness(link, undefined).state, "missing");
});

test("duplicate and blank drafts are independent and non-destructive", () => {
  const source = makeDraft();
  const frozen = JSON.stringify(source);
  const dup = duplicateDraft(source, { id: "d2", now: at(1) });
  assert.equal(dup.name, "Test Deck (copy)");
  assert.notEqual(dup.id, source.id);
  assert.notEqual(dup.cards, source.cards);
  const edited = edit(dup, 2, 9);
  assert.equal(edited.cards.find((c) => c.gameplayId === "oracle-forest")!.copies.length, 9);
  assert.equal(JSON.stringify(source), frozen);
  const blank = createBlankDraft({ id: "b1", now: T0 });
  assert.equal(blank.cards.length, 0);
  assert.equal(blank.role, "account");
  assert.match(blank.name, /Untitled/);
  const grown = addCardToDraft(addCardToDraft(blank, "oracle-sol-ring", fixtureCatalog), "oracle-sol-ring", fixtureCatalog);
  assert.equal(grown.cards[0]!.copies.length, 2);
  assert.notEqual(grown.cards[0]!.copies[0]!.copyId, grown.cards[0]!.copies[1]!.copyId);
  assert.equal(blank.cards.length, 0);
});

test("printing counts must sum to quantity and never change gameplay identity", () => {
  const draft = makeDraft();
  const forest = draft.cards.find((c) => c.gameplayId === "oracle-forest")!;
  const record = fixtureCatalog.getByGameplayId("oracle-forest")!;
  const [p1, p2] = record.printings;
  assert.deepEqual(printingAssignment(forest, { [p1!.printingId]: 1 }), { assigned: 1, quantity: 3, valid: false });
  assert.throws(
    () => setDraftPrintingCounts(draft, "oracle-forest", { [p1!.printingId]: 1 }, fixtureCatalog),
    /Assigned 1\/3/,
  );
  assert.throws(() => setDraftPrintingCounts(draft, "oracle-forest", { nope: 3 }, fixtureCatalog), /not available/);
  const next = setDraftPrintingCounts(draft, "oracle-forest", { [p1!.printingId]: 2, [p2!.printingId]: 1 }, fixtureCatalog);
  const after = next.cards.find((c) => c.gameplayId === "oracle-forest")!;
  assert.deepEqual(after.copies.map((c) => c.printingId), [p1!.printingId, p1!.printingId, p2!.printingId]);
  assert.deepEqual(after.copies.map((c) => c.copyId), forest.copies.map((c) => c.copyId));
  assert.equal(after.gameplayId, forest.gameplayId);
  assert.equal(after.name, forest.name);
  assert.equal(next.cards.length, draft.cards.length);
});

test("Guest drafts reject printing changes and always resolve default art", () => {
  const guest = makeDraft("guest", "g1");
  const forest = guest.cards.find((c) => c.gameplayId === "oracle-forest")!;
  const record = fixtureCatalog.getByGameplayId("oracle-forest")!;
  assert.throws(
    () => setDraftPrintingCounts(guest, "oracle-forest", { [record.defaultPrintingId]: 3 }, fixtureCatalog),
    /Guests/,
  );
  const tampered = { ...forest, copies: forest.copies.map((c) => ({ ...c, printingId: record.printings[1]!.printingId })) };
  const defaultArt = fixtureCatalog.getDefaultPrinting("oracle-forest").artKey;
  assert.equal(effectiveArtKey("guest", tampered, fixtureCatalog), defaultArt);
});

test("library filters and entries reflect readiness, house rules, and unresolved counts", () => {
  const ready = makeDraft("account", "ready");
  const blank = createBlankDraft({ id: "blank", name: "Blank" });
  const entries = [buildLibraryEntry(ready, fixtureCatalog), buildLibraryEntry(blank, fixtureCatalog)];
  assert.deepEqual(entries[0]!.commanderNames, ["Thrasios, Triton Hero"]);
  assert.equal(entries[0]!.ready, true);
  assert.equal(entries[0]!.houseRule, true, "a 5-card deck breaks the 100-card rule");
  assert.equal(entries[1]!.ready, false);
  assert.deepEqual(filterLibrary(entries, "ready").map((e) => e.id), ["ready"]);
  assert.deepEqual(filterLibrary(entries, "drafts").map((e) => e.id), ["blank"]);
  assert.deepEqual(filterLibrary(entries, "house-rule").map((e) => e.id), ["ready", "blank"]);
  assert.deepEqual(libraryFilterCounts(entries), { all: 2, drafts: 1, ready: 1, "house-rule": 2 });
});
