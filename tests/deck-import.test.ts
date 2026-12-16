import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import {
  acceptDeckImport,
  evaluateDeckReadiness,
  exportDeckDraftText,
  repairDraftUnresolvedEntry,
  repairImportEntry,
  reviewPastedDecklist,
  setPreviewEntryCommander,
} from "../src/decks/import.ts";
import { createBrowserDraftStorage } from "../src/decks/storage.ts";

test("reviewPastedDecklist parses Moxfield, Archidekt, Arena, and MTGO formats without dropping lines", () => {
  const pasted = [
    "// Commander",
    "1 Aesi, Tyrant of Gyre Strait (DSC) 210 *F*",
    "",
    "# Mainboard comment",
    "Mainboard",
    "1x Sol Ring (FRC) 21 [Ramp]",
    "2 Forest (NEO) 291 *CMDR*",
    "1 <script>alert(1)</script>",
    "1 Unknown Card Name",
    "1 Llanowar",
    "Sideboard",
    "1 Counterspell",
  ].join("\n");

  const preview = reviewPastedDecklist(pasted, fixtureCatalog);
  assert.equal(preview.entries.length, 7);

  assert.equal(preview.entries[0].status, "resolved");
  assert.equal(preview.entries[0].commander, true);
  assert.equal(preview.entries[0].section, "commander");
  assert.deepEqual(preview.entries[0].printingHint, { setCode: "DSC", collectorNumber: "210" });

  assert.equal(preview.entries[1].status, "resolved");
  assert.equal(preview.entries[1].quantity, 1);
  assert.equal(preview.entries[1].resolvedName, "Sol Ring");

  assert.equal(preview.entries[2].status, "resolved");
  assert.equal(preview.entries[2].quantity, 2);
  assert.equal(preview.entries[2].commander, true);
  assert.equal(preview.entries[2].printingIds[0], "aea5c36b-c107-4daf-bedb-507b4cd64724");

  assert.equal(preview.entries[3].status, "unknown");
  assert.equal(preview.entries[3].cardQuery, "<script>alert(1)</script>");

  assert.equal(preview.entries[4].status, "unknown");
  assert.equal(preview.entries[5].status, "ambiguous");
  assert.equal(preview.entries[5].candidates.length, 3);

  assert.equal(preview.entries[6].section, "sideboard");
  assert.equal(preview.entries[6].status, "resolved");
});

test("supports single and multi-commander assignments, quantity merging, and text export", () => {
  const pasted = [
    "Commander",
    "1 Thrasios, Triton Hero",
    "Mainboard",
    "1 Tymna the Weaver",
    "1 Forest (M21) 272",
    "2 Forest (NEO) 291",
    "1 Sol Ring",
  ].join("\n");

  let preview = reviewPastedDecklist(pasted, fixtureCatalog);
  const tymnaEntry = preview.entries.find((entry) => entry.resolvedName === "Tymna the Weaver");
  assert.ok(tymnaEntry);
  preview = setPreviewEntryCommander(preview, tymnaEntry.entryId, true);

  const draft = acceptDeckImport(preview, fixtureCatalog, {
    id: "draft-partners",
    name: "Partners Test",
    now: "2026-12-16T00:00:00.000Z",
  });

  const commanders = draft.cards.filter((card) => card.commander);
  assert.equal(commanders.length, 2);
  assert.deepEqual(
    commanders.map((card) => card.name),
    ["Thrasios, Triton Hero", "Tymna the Weaver"],
  );

  const forest = draft.cards.find((card) => card.name === "Forest");
  assert.ok(forest);
  assert.equal(forest.copies.length, 3);

  const exported = exportDeckDraftText(draft, fixtureCatalog);
  assert.match(exported, /^Commander\n1 Thrasios, Triton Hero\n1 Tymna the Weaver/m);
  assert.match(exported, /1 Forest\n2 Forest \(NEO\) 291/m);
  assert.match(exported, /1 Sol Ring/m);

  const roundTrip = reviewPastedDecklist(exported, fixtureCatalog);
  assert.equal(roundTrip.entries.length, 5);
  assert.ok(roundTrip.entries.every((entry) => entry.status === "resolved"));
});

test("createBrowserDraftStorage persists signed-in drafts and ignores corrupt or guest payloads", () => {
  let stored = "";
  const mockStorage = {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value;
    },
  };
  const draftStorage = createBrowserDraftStorage(mockStorage);

  const accountPreview = reviewPastedDecklist("Commander\n1 Giada, Font of Hope\nMainboard\n1 Plains", fixtureCatalog);
  const accountDraft = acceptDeckImport(accountPreview, fixtureCatalog, {
    id: "draft-1",
    name: "Giada Draft",
    role: "account",
    now: "2026-12-16T00:00:00.000Z",
  });
  const guestDraft = acceptDeckImport(accountPreview, fixtureCatalog, {
    id: "guest-1",
    name: "Guest Draft",
    role: "guest",
    now: "2026-12-16T00:00:00.000Z",
  });

  draftStorage.saveDrafts([accountDraft, guestDraft]);
  const loaded = draftStorage.loadDrafts();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, "draft-1");

  stored = "{not valid json";
  assert.deepEqual(draftStorage.loadDrafts(), []);
});

test("repairImportEntry resolves ambiguous, unknown, and invalid-quantity entries without disturbing sibling lines", () => {
  const pasted = [
    "Commander",
    "1 Aesi, Tyrant of Gyre Strait",
    "1 Unknown Commander",
    "Mainboard",
    "1 Llanowar",
    "0 Sol Ring",
    "-1 Forest",
    "1.5 Island",
    "Sol Ring",
  ].join("\n");

  let preview = reviewPastedDecklist(pasted, fixtureCatalog);
  assert.equal(preview.entries.length, 7);
  assert.equal(preview.entries[1].status, "unknown");
  assert.equal(preview.entries[1].commander, true);
  assert.equal(preview.entries[2].status, "ambiguous");
  assert.equal(preview.entries[3].status, "invalid");
  assert.equal(preview.entries[4].status, "invalid");
  assert.equal(preview.entries[5].status, "invalid");
  assert.equal(preview.entries[6].status, "invalid");

  // Resolving an invalid-quantity line without supplying a valid quantity keeps it invalid.
  const stillInvalid = repairImportEntry(
    preview,
    preview.entries[3].entryId,
    { action: "resolve", gameplayId: "oracle-sol-ring" },
    fixtureCatalog,
  );
  assert.equal(stillInvalid.entries[3].status, "invalid");

  // Resolve invalid quantity with explicit valid quantity; sibling lines remain unchanged.
  preview = repairImportEntry(
    preview,
    preview.entries[3].entryId,
    { action: "resolve", gameplayId: "oracle-sol-ring", quantity: 1 },
    fixtureCatalog,
  );
  assert.equal(preview.entries[3].status, "resolved");
  assert.equal(preview.entries[3].resolvedName, "Sol Ring");
  assert.equal(preview.entries[0].resolvedName, "Aesi, Tyrant of Gyre Strait");
  assert.equal(preview.entries[2].status, "ambiguous");

  // Resolve ambiguous entry to Llanowar Elves.
  preview = repairImportEntry(
    preview,
    preview.entries[2].entryId,
    { action: "resolve", gameplayId: "oracle-llanowar-elves" },
    fixtureCatalog,
  );
  assert.equal(preview.entries[2].status, "resolved");
  assert.equal(preview.entries[2].resolvedName, "Llanowar Elves");

  // Remove the unknown commander and invalid lines.
  preview = repairImportEntry(preview, preview.entries[1].entryId, { action: "remove" }, fixtureCatalog);
  preview = repairImportEntry(preview, preview.entries[4].entryId, { action: "remove" }, fixtureCatalog);
  assert.equal(preview.entries[1].removed, true);
  assert.equal(preview.entries[4].removed, true);

  // Restore line 4 and verify it returns to unresolved state.
  preview = repairImportEntry(preview, preview.entries[4].entryId, { action: "restore" }, fixtureCatalog);
  assert.equal(preview.entries[4].removed, false);
  assert.equal(preview.entries[4].status, "invalid");
});

test("unfinished drafts retain unresolved entries across autosave and block readiness until resolved", () => {
  const pasted = [
    "Commander",
    "1 Aesi, Tyrant of Gyre Strait",
    "Mainboard",
    "1 Unknown Card",
    "1 Llanowar",
  ].join("\n");

  const preview = reviewPastedDecklist(pasted, fixtureCatalog);
  let draft = acceptDeckImport(preview, fixtureCatalog, {
    id: "draft-unfinished",
    name: "Unfinished Draft",
    now: "2026-12-16T00:00:00.000Z",
  });
  assert.equal(draft.unresolvedEntries.length, 2);

  let savedJson = "";
  const draftStorage = createBrowserDraftStorage({
    getItem: () => savedJson,
    setItem: (_k, v) => {
      savedJson = v;
    },
  });
  draftStorage.saveDrafts([draft]);
  const reloaded = draftStorage.loadDrafts()[0];
  assert.equal(reloaded.unresolvedEntries.length, 2);

  const blocked = evaluateDeckReadiness(reloaded, fixtureCatalog);
  assert.equal(blocked.ready, false);
  assert.equal(blocked.blockers.length, 2);

  draft = repairDraftUnresolvedEntry(
    reloaded,
    reloaded.unresolvedEntries[0].entryId,
    { action: "remove" },
    fixtureCatalog,
    "2026-12-16T00:01:00.000Z",
  );
  assert.equal(evaluateDeckReadiness(draft, fixtureCatalog).ready, false);

  draft = repairDraftUnresolvedEntry(
    draft,
    draft.unresolvedEntries[0].entryId,
    { action: "resolve", gameplayId: "oracle-llanowar-elves" },
    fixtureCatalog,
    "2026-12-16T00:02:00.000Z",
  );
  const readyState = evaluateDeckReadiness(draft, fixtureCatalog);
  assert.equal(readyState.ready, true);
  assert.equal(readyState.blockers.length, 0);
  assert.equal(draft.cards.some((card) => card.gameplayId === "oracle-llanowar-elves"), true);

  // Empty draft is also blocked from readiness.
  const emptyDraft = acceptDeckImport(reviewPastedDecklist("1 Unknown Card", fixtureCatalog), fixtureCatalog, {
    id: "draft-empty",
    name: "Empty",
    now: "2026-12-16T00:00:00.000Z",
  });
  const emptyAfterRemove = repairDraftUnresolvedEntry(
    emptyDraft,
    emptyDraft.unresolvedEntries[0].entryId,
    { action: "remove" },
    fixtureCatalog,
  );
  const emptyReadiness = evaluateDeckReadiness(emptyAfterRemove, fixtureCatalog);
  assert.equal(emptyReadiness.ready, false);
  assert.equal(emptyReadiness.blockers[0].code, "empty_deck");
});
