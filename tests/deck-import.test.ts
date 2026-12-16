import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import {
  acceptDeckImport,
  evaluateCommanderWarnings,
  evaluateDeckReadiness,
  evaluatePreviewWarnings,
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
