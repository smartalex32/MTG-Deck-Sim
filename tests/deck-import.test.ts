import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import {
  acceptDeckImport,
  exportDeckDraftText,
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
