import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import {
  acceptDeckImport,
  changePreviewRole,
  createGameDeckCopy,
  evaluateCommanderWarnings,
  evaluateDeckReadiness,
  evaluatePreviewWarnings,
  exportDeckDraftText,
  repairDraftUnresolvedEntry,
  repairImportEntry,
  reviewPastedDecklist,
  setDraftBulkPrinting,
  setDraftCardCommander,
  setDraftCardQuantity,
  setDraftCopyPrinting,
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
  // A bare card name with no quantity reads as one copy.
  assert.equal(preview.entries[6].status, "resolved");
  assert.equal(preview.entries[6].quantity, 1);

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

test("Commander construction warnings flag House-rule decks without blocking readiness", () => {
  const valid100 = [
    "Commander",
    "1 Aesi, Tyrant of Gyre Strait",
    "Mainboard",
    "1 Sol Ring",
    "1 Arcane Signet",
    "1 Command Tower",
    "1 Cultivate",
    "1 Rampant Growth",
    "1 Counterspell",
    "1 Elvish Mystic",
    "1 Llanowar Elves",
    "1 Evolving Wilds",
    "90 Forest",
  ].join("\n");

  const validDraft = acceptDeckImport(reviewPastedDecklist(valid100, fixtureCatalog), fixtureCatalog, {
    id: "valid-100",
    name: "Valid Aesi 100",
    now: "2026-12-16T00:00:00.000Z",
  });
  const validReadiness = evaluateDeckReadiness(validDraft, fixtureCatalog);
  assert.equal(validReadiness.ready, true);
  assert.equal(validReadiness.isHouseRuleDeck, false);
  assert.equal(validReadiness.warnings.length, 0);

  // Exercise every warning category + multi-commander color identity + mixed-art basic vs duplicate non-basic.
  const houseRuleList = [
    "Commander",
    "1 Thrasios, Triton Hero",
    "1 Tymna the Weaver",
    "Mainboard",
    "1 Sol Ring (FRC) 21",
    "1 Sol Ring (CMM) 410",
    "1 Swords to Plowshares", // W -> allowed by Tymna
    "1 Llanowar Wastes", // B/G -> allowed by Thrasios + Tymna
    "1 Lightning Bolt", // R -> outside {W,U,B,G}
    "1 Hullbreacher", // banned
    "10 Forest (M21) 272",
    "10 Forest (NEO) 291", // mixed-art basic land -> NOT a duplicate warning
    "5 Relentless Rats", // allowAnyQuantity -> NOT a duplicate warning
  ].join("\n");

  const preview = reviewPastedDecklist(houseRuleList, fixtureCatalog);
  const previewWarnings = evaluatePreviewWarnings(preview, fixtureCatalog);
  assert.equal(previewWarnings.some((warning) => warning.code === "deck_size"), true);

  const houseRuleDraft = acceptDeckImport(preview, fixtureCatalog, {
    id: "house-rule",
    name: "House Rule Partners",
    now: "2026-12-16T00:00:00.000Z",
  });
  const warnings = evaluateCommanderWarnings(houseRuleDraft, fixtureCatalog);
  const codes = new Set(warnings.map((warning) => warning.code));

  assert.equal(codes.has("deck_size"), true);
  assert.equal(codes.has("singleton_duplicate"), true);
  assert.equal(codes.has("color_identity"), true);
  assert.equal(codes.has("format_legality"), true);
  assert.equal(codes.has("missing_commander"), false);

  // Confirm duplicate caught specifically on Sol Ring (mixed printings), NOT Forest or Relentless Rats.
  const dupWarnings = warnings.filter((warning) => warning.code === "singleton_duplicate");
  assert.equal(dupWarnings.length, 1);
  assert.equal(dupWarnings[0].gameplayId, "oracle-sol-ring");

  // Confirm multi-commander union (W/U/B/G) permits Swords to Plowshares and Llanowar Wastes, only flagging Lightning Bolt.
  const colorWarnings = warnings.filter((warning) => warning.code === "color_identity");
  assert.equal(colorWarnings.length, 1);
  assert.equal(colorWarnings[0].gameplayId, "oracle-lightning-bolt");

  // Confirm House-rule deck warnings never block readiness when identities are resolved.
  const readiness = evaluateDeckReadiness(houseRuleDraft, fixtureCatalog);
  assert.equal(readiness.ready, true);
  assert.equal(readiness.isHouseRuleDeck, true);
  assert.ok(readiness.warnings.length >= 4);

  // Missing commander warning triggers when no commander is assigned.
  const noCommanderDraft = acceptDeckImport(
    reviewPastedDecklist("Mainboard\n100 Forest", fixtureCatalog),
    fixtureCatalog,
    { id: "no-cmd", name: "Forest Pile", now: "2026-12-16T00:00:00.000Z" },
  );
  const noCmdReadiness = evaluateDeckReadiness(noCommanderDraft, fixtureCatalog);
  assert.equal(noCmdReadiness.ready, true);
  assert.equal(noCmdReadiness.isHouseRuleDeck, true);
  assert.equal(noCmdReadiness.warnings.some((warning) => warning.code === "missing_commander"), true);
});

test("signed-in per-copy and bulk Card printing changes preserve gameplay identity while Guests always receive default art", () => {
  const pasted = [
    "Commander",
    "1 Zndrsplt, Eye of Wisdom // Zndrsplt, Eye of Wisdom",
    "1 Okaun, Eye of Chaos",
    "Mainboard",
    "1 Forest (M21) 272",
    "1 Forest (NEO) 291",
    "1 Forest (BAD) 999",
    "1 Sol Ring (CMM) 410 *F*",
  ].join("\n");

  // Signed-in draft retains validated printings and falls back safely on invalid set/collector hints.
  const accountPreview = reviewPastedDecklist(pasted, fixtureCatalog, { role: "account" });
  let accountDraft = acceptDeckImport(accountPreview, fixtureCatalog, {
    id: "printing-draft",
    name: "Printing Draft",
    role: "account",
    now: "2026-12-16T00:00:00.000Z",
  });

  // Reversible card keeps face-normalized gameplayId when rootOracleId is null.
  const zndrspltRecord = fixtureCatalog.getByGameplayId("faces:oracle-face-zndrsplt-a+oracle-face-zndrsplt-b");
  assert.ok(zndrspltRecord);
  assert.equal(zndrspltRecord.rootOracleId, null);
  assert.equal(accountDraft.cards[0].gameplayId, zndrspltRecord.gameplayId);

  const forest = accountDraft.cards.find((card) => card.gameplayId === "oracle-forest");
  assert.ok(forest);
  assert.equal(forest.copies.length, 3);
  assert.equal(forest.copies[0].printingId, "3279314f-d639-4489-b2ab-3621bb3ca64b"); // M21 #272
  assert.equal(forest.copies[1].printingId, "aea5c36b-c107-4daf-bedb-507b4cd64724"); // NEO #291
  assert.equal(forest.copies[2].printingId, "3279314f-d639-4489-b2ab-3621bb3ca64b"); // fallback default

  // Per-copy update changes only one copy while keeping one gameplay card entry.
  accountDraft = setDraftCopyPrinting(
    accountDraft,
    "oracle-forest",
    forest.copies[0].copyId,
    "aea5c36b-c107-4daf-bedb-507b4cd64724",
    fixtureCatalog,
  );
  const updatedForest = accountDraft.cards.find((card) => card.gameplayId === "oracle-forest");
  assert.ok(updatedForest);
  assert.equal(updatedForest.copies[0].printingId, "aea5c36b-c107-4daf-bedb-507b4cd64724");
  assert.equal(updatedForest.copies[2].printingId, "3279314f-d639-4489-b2ab-3621bb3ca64b");

  // Bulk update applies across all copies without altering gameplay identity.
  accountDraft = setDraftBulkPrinting(
    accountDraft,
    "oracle-forest",
    "aea5c36b-c107-4daf-bedb-507b4cd64724",
    fixtureCatalog,
  );
  const bulkForest = accountDraft.cards.find((card) => card.gameplayId === "oracle-forest");
  assert.ok(bulkForest);
  assert.ok(bulkForest.copies.every((copy) => copy.printingId === "aea5c36b-c107-4daf-bedb-507b4cd64724"));

  // Unavailable image metadata is explicitly reported on secondary Sol Ring CMM #410 printing.
  const cmmSolRing = fixtureCatalog.resolvePrinting("oracle-sol-ring", { setCode: "CMM", collectorNumber: "410" });
  assert.equal(cmmSolRing.imageAvailability, "missing");
  assert.equal(cmmSolRing.artKey, null);

  // Guest paste ignores all set/collector/foil hints and blocks printing modification.
  const guestPreview = reviewPastedDecklist(pasted, fixtureCatalog, { role: "guest" });
  assert.ok(guestPreview.entries.every((entry) => entry.printingHint === undefined));
  const guestDraft = acceptDeckImport(guestPreview, fixtureCatalog, {
    id: "guest-printing-draft",
    name: "Guest Draft",
    role: "guest",
    now: "2026-12-16T00:00:00.000Z",
  });
  const guestForest = guestDraft.cards.find((card) => card.gameplayId === "oracle-forest");
  const guestSolRing = guestDraft.cards.find((card) => card.gameplayId === "oracle-sol-ring");
  assert.ok(guestForest && guestSolRing);
  assert.ok(guestForest.copies.every((copy) => copy.printingId === "3279314f-d639-4489-b2ab-3621bb3ca64b"));
  assert.equal(guestSolRing.copies[0].printingId, "8ee443cc-e17a-493b-9c93-1f9e141a30e4");

  assert.throws(
    () =>
      setDraftCopyPrinting(
        guestDraft,
        "oracle-forest",
        guestForest.copies[0].copyId,
        "aea5c36b-c107-4daf-bedb-507b4cd64724",
        fixtureCatalog,
      ),
    /Guests always play with default card art/,
  );
  assert.throws(
    () =>
      setDraftBulkPrinting(
        guestDraft,
        "oracle-forest",
        "aea5c36b-c107-4daf-bedb-507b4cd64724",
        fixtureCatalog,
      ),
    /Guests always play with default card art/,
  );
});

test("createGameDeckCopy captures an immutable snapshot isolated from later Deck draft edits", () => {
  const unresolvedDraft = acceptDeckImport(
    reviewPastedDecklist("Commander\n1 Aesi, Tyrant of Gyre Strait\nMainboard\n1 Unknown Card", fixtureCatalog),
    fixtureCatalog,
    { id: "blocked", name: "Blocked Draft", now: "2026-12-16T00:00:00.000Z" },
  );
  assert.throws(() => createGameDeckCopy(unresolvedDraft, fixtureCatalog), /readiness is blocked/);

  const houseRulePaste = [
    "Commander",
    "1 Aesi, Tyrant of Gyre Strait",
    "Mainboard",
    "1 Sol Ring (FRC) 21",
    "2 Forest (M21) 272",
  ].join("\n");

  let draft = acceptDeckImport(reviewPastedDecklist(houseRulePaste, fixtureCatalog), fixtureCatalog, {
    id: "editable-draft",
    name: "Initial Draft Name",
    role: "account",
    now: "2026-12-16T00:00:00.000Z",
  });

  const captured = createGameDeckCopy(draft, fixtureCatalog, {
    copyId: "copy-snap-1",
    now: "2026-12-16T00:01:00.000Z",
  });

  assert.equal(captured.copyId, "copy-snap-1");
  assert.equal(captured.sourceDraftName, "Initial Draft Name");
  assert.equal(captured.totalCards, 4);
  assert.equal(captured.isHouseRuleDeck, true);
  assert.equal(captured.commanders.length, 1);
  assert.equal(captured.commanders[0].name, "Aesi, Tyrant of Gyre Strait");

  // Snapshot is recursively frozen.
  assert.equal(Object.isFrozen(captured), true);
  assert.equal(Object.isFrozen(captured.cards), true);
  assert.equal(Object.isFrozen(captured.cards[2].copies[0]), true);
  assert.throws(() => {
    (captured.cards[2].copies[0] as { printingId: string }).printingId = "mutated";
  }, TypeError);

  // Subsequent edits to the Deck draft (name, printing, quantity, commander) do not alter the captured Game deck copy.
  draft = { ...draft, name: "Renamed After Start", updatedAt: "2026-12-16T00:02:00.000Z" };
  draft = setDraftBulkPrinting(
    draft,
    "oracle-forest",
    "aea5c36b-c107-4daf-bedb-507b4cd64724",
    fixtureCatalog,
    "2026-12-16T00:02:00.000Z",
  );
  draft = setDraftCardQuantity(
    draft,
    "oracle-forest",
    "mainboard",
    false,
    5,
    fixtureCatalog,
    "2026-12-16T00:02:00.000Z",
  );
  draft = setDraftCardCommander(
    draft,
    "oracle-sol-ring",
    "mainboard",
    false,
    true,
    "2026-12-16T00:02:00.000Z",
  );

  // Original captured Game deck copy stays fixed.
  assert.equal(captured.sourceDraftName, "Initial Draft Name");
  assert.equal(captured.totalCards, 4);
  assert.equal(captured.commanders.length, 1);
  const originalForest = captured.cards.find((card) => card.gameplayId === "oracle-forest");
  assert.ok(originalForest);
  assert.equal(originalForest.copies.length, 2);
  assert.equal(originalForest.copies[0].printingId, "3279314f-d639-4489-b2ab-3621bb3ca64b");

  // Explicit unready + re-capture reflects the updated Deck draft.
  const recaptured = createGameDeckCopy(draft, fixtureCatalog, {
    copyId: "copy-snap-2",
    now: "2026-12-16T00:03:00.000Z",
  });
  assert.equal(recaptured.sourceDraftName, "Renamed After Start");
  assert.equal(recaptured.totalCards, 7);
  assert.equal(recaptured.commanders.length, 2);
  const updatedForest = recaptured.cards.find((card) => card.gameplayId === "oracle-forest");
  assert.ok(updatedForest);
  assert.equal(updatedForest.copies.length, 5);
  assert.equal(updatedForest.copies[0].printingId, "aea5c36b-c107-4daf-bedb-507b4cd64724");

  // Guest Game deck copy always binds default printings defensively.
  const guestDraft = acceptDeckImport(
    reviewPastedDecklist("Commander\n1 Aesi, Tyrant of Gyre Strait\nMainboard\n1 Forest (NEO) 291", fixtureCatalog, {
      role: "guest",
    }),
    fixtureCatalog,
    { id: "guest-ready", name: "Guest Ready", role: "guest", now: "2026-12-16T00:00:00.000Z" },
  );
  const guestCopy = createGameDeckCopy(guestDraft, fixtureCatalog, {
    copyId: "guest-copy-1",
    now: "2026-12-16T00:01:00.000Z",
  });
  const guestForest = guestCopy.cards.find((card) => card.gameplayId === "oracle-forest");
  assert.ok(guestForest);
  assert.equal(guestForest.copies[0].printingId, "3279314f-d639-4489-b2ab-3621bb3ca64b");
});

test("review regressions: role switching preserves repairs, storage validates enums/quota, and CR/missing catalog/reversible lookups work", () => {
  // Lone \r line endings split cleanly.
  const crPreview = reviewPastedDecklist("Commander\r1 Aesi, Tyrant of Gyre Strait\rMainboard\r1 Llanowar\r1 Forest (NEO) 291", fixtureCatalog);
  assert.equal(crPreview.entries.length, 3);
  assert.equal(crPreview.entries[1].status, "ambiguous");

  // Repairs, removals, and commander toggles survive switching role to Guest, while hints/printings revert to default.
  let repaired = repairImportEntry(
    crPreview,
    crPreview.entries[1].entryId,
    { action: "resolve", gameplayId: "oracle-llanowar-elves" },
    fixtureCatalog,
  );
  repaired = setPreviewEntryCommander(repaired, repaired.entries[1].entryId, true);
  const switchedToGuest = changePreviewRole(repaired, "guest", fixtureCatalog);
  assert.equal(switchedToGuest.role, "guest");
  assert.equal(switchedToGuest.entries[1].status, "resolved");
  assert.equal(switchedToGuest.entries[1].commander, true);
  assert.equal(switchedToGuest.entries[2].printingHint, undefined);
  assert.equal(switchedToGuest.entries[2].printingIds[0], "3279314f-d639-4489-b2ab-3621bb3ca64b");

  // Guest in-draft repair ignores printing hints and binds deterministic default printing.
  let guestDraft = acceptDeckImport(
    reviewPastedDecklist("Commander\n1 Aesi, Tyrant of Gyre Strait\nMainboard\n1 Unknown (NEO) 291", fixtureCatalog, {
      role: "guest",
    }),
    fixtureCatalog,
    { id: "guest-repair", name: "Guest Repair", role: "guest", now: "2026-12-16T00:00:00.000Z" },
  );
  guestDraft = repairDraftUnresolvedEntry(
    guestDraft,
    guestDraft.unresolvedEntries[0].entryId,
    { action: "resolve", gameplayId: "oracle-forest" },
    fixtureCatalog,
  );
  const repairedForest = guestDraft.cards.find((card) => card.gameplayId === "oracle-forest");
  assert.ok(repairedForest);
  assert.equal(repairedForest.copies[0].printingId, "3279314f-d639-4489-b2ab-3621bb3ca64b");

  // Storage rejects invalid enum section/status/candidate payloads and surfaces quota write errors cleanly.
  const validDraft = acceptDeckImport(
    reviewPastedDecklist("Commander\n1 Aesi, Tyrant of Gyre Strait\nMainboard\n1 Unknown Card", fixtureCatalog),
    fixtureCatalog,
    { id: "s-1", name: "Valid Draft", now: "2026-12-16T00:00:00.000Z" },
  );
  const badSection = { ...validDraft, id: "s-bad-sec", cards: [{ ...validDraft.cards[0], section: "invalid_zone" }] };
  const badStatus = {
    ...validDraft,
    id: "s-bad-status",
    unresolvedEntries: [{ ...validDraft.unresolvedEntries[0], status: "resolved" }],
  };
  const payload = JSON.stringify([validDraft, badSection, badStatus]);
  const strictStorage = createBrowserDraftStorage({
    getItem: () => payload,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  });
  const loaded = strictStorage.loadDrafts();
  assert.deepEqual(
    loaded.map((d) => d.id),
    ["s-1"],
  );
  assert.equal(strictStorage.saveDrafts(loaded), false);

  // Draft referencing a card missing from the active catalog blocks readiness instead of throwing during capture.
  const staleCardDraft = {
    ...validDraft,
    unresolvedEntries: [],
    cards: [
      {
        gameplayId: "oracle-deleted-from-catalog",
        name: "Vanished Card",
        commander: false,
        section: "mainboard" as const,
        copies: [{ copyId: "copy-1", printingId: "gone-1" }],
      },
    ],
  };
  const missingReadiness = evaluateDeckReadiness(staleCardDraft, fixtureCatalog);
  assert.equal(missingReadiness.ready, false);
  assert.equal(missingReadiness.blockers[0].code, "missing_catalog_card");
  assert.throws(() => createGameDeckCopy(staleCardDraft, fixtureCatalog), /not in the active catalog/);

  // Reversible card resolves exactly by alias and returns ambiguous on partial query.
  const aliasLookup = fixtureCatalog.lookupByName("Zndrsplt, Eye of Wisdom");
  assert.equal(aliasLookup.status, "exact");
  assert.equal(aliasLookup.card.layout, "reversible_card");
  const partialLookup = fixtureCatalog.lookupByName("Zndrsplt");
  assert.equal(partialLookup.status, "ambiguous");
  assert.equal(partialLookup.candidates.length, 1);
});
