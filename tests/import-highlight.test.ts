import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import {
  acceptDeckImport,
  buildImportLineAccounting,
  changePreviewRole,
  createGameDeckCopy,
  evaluateDeckReadiness,
  evaluatePreviewWarnings,
  filterAccountedLines,
  parseDecklistLine,
  repairImportEntry,
  reviewPastedDecklist,
} from "../src/decks/import.ts";

const kinds = (raw: string, section = "mainboard" as const) =>
  parseDecklistLine(raw, 1, section).tokens.map((t) => t.kind);

test("highlight tokens classify comments, headers, (SET) #, [SET], *F*, and 1x", () => {
  assert.deepEqual(kinds("// my notes"), ["comment"]);
  assert.deepEqual(kinds("# note"), ["comment"]);
  const header = parseDecklistLine("Sideboard", 1, "mainboard");
  assert.equal(header.kind, "section_header");
  assert.equal(header.section, "sideboard");
  assert.deepEqual(kinds("Commander"), ["header"]);

  const full = parseDecklistLine("1x Sol Ring (FRC) 21 *F*", 3, "mainboard");
  assert.deepEqual(
    full.tokens.filter((t) => t.kind !== "plain").map((t) => [t.kind, t.text]),
    [
      ["quantity", "1x"],
      ["card_name", "Sol Ring"],
      ["set_hint", "(FRC) 21"],
      ["foil_hint", "*F*"],
    ],
  );
  assert.deepEqual(full.printingHint, { setCode: "FRC", collectorNumber: "21" });
  assert.equal(full.quantity, 1);
  assert.equal(full.cardQuery, "Sol Ring");
  assert.equal(full.hasPrintingHintTokens, true);

  const bracket = parseDecklistLine("1 Sol Ring [FRC]", 1, "mainboard");
  assert.equal(bracket.tokens.find((t) => t.kind === "set_hint")?.text, "[FRC]");
  assert.deepEqual(bracket.printingHint, { setCode: "FRC" });

  const cmdr = parseDecklistLine("1 Tymna the Weaver *CMDR*", 1, "mainboard");
  assert.equal(cmdr.commander, true);
  assert.ok(cmdr.tokens.some((t) => t.kind === "commander_tag"));

  const bad = parseDecklistLine("0 Sol Ring", 1, "mainboard");
  assert.equal(bad.tokens[0].kind, "invalid_quantity");
  assert.equal(bad.quantity, null);
});

test("tokens always reproduce the raw line losslessly and agree with parsed status", () => {
  const lines = [
    "",
    "   ",
    "// c",
    "  Commander  ",
    "1x Sol Ring (FRC) 21 *F* [Ramp]",
    "\t2\tForest\t(NEO) 291",
    "-3 Island",
    "1000 Island",
    "Counterspell",
    "1 <script>alert(1)</script>",
  ];
  const preview = reviewPastedDecklist(lines.join("\n"), fixtureCatalog);
  for (const [i, raw] of lines.entries()) {
    const parsed = parseDecklistLine(raw, i + 1, "mainboard");
    assert.equal(parsed.tokens.map((t) => t.text).join(""), raw);
  }
  // Highlight classification agrees with review status for card lines.
  const acc = buildImportLineAccounting(lines.join("\n"), preview);
  for (const line of acc.lines.filter((l) => l.kind === "entry")) {
    const hasInvalidQty = line.tokens.some((t) => t.kind === "invalid_quantity");
    if (hasInvalidQty) assert.equal(line.displayStatus, "invalid");
    if (line.entry?.status === "resolved") {
      assert.ok(line.tokens.some((t) => t.kind === "card_name"));
      assert.equal(hasInvalidQty, false);
    }
  }
});

const mixed = [
  "// Commander",
  "Commander",
  "1 Tymna the Weaver",
  "",
  "Mainboard",
  "1x Sol Ring (FRC) 21 *F*",
  "1 Llanowar", // ambiguous
  "1 Nonexistent Card", // unknown
  "0 Island", // invalid
  "Sideboard",
  "1 Counterspell",
].join("\n");

test("accounting reports N/N lines with 0 silent drops across all line types and removals", () => {
  const preview = reviewPastedDecklist(mixed, fixtureCatalog);
  let acc = buildImportLineAccounting(mixed, preview);
  assert.equal(acc.totalLines, 11);
  assert.equal(acc.accountedLines, 11);
  assert.equal(acc.silentDrops, 0);
  assert.equal(acc.lines.length, 11);
  assert.deepEqual(
    acc.lines.map((l) => l.lineNumber),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  );
  const c = acc.counts;
  assert.equal(c.resolved, 3);
  assert.equal(c.ambiguous, 1);
  assert.equal(c.unknown, 1);
  assert.equal(c.invalid, 1);
  assert.equal(c.structure, 5);
  assert.equal(c.blocking, 3);
  assert.equal(c.resolved + c.ambiguous + c.unknown + c.invalid + c.structure, c.all);

  // Removing every unresolved line keeps the count exact; lines move to the structure bucket.
  let next = preview;
  for (const entry of preview.entries.filter((e) => e.status !== "resolved")) {
    next = repairImportEntry(next, entry.entryId, { action: "remove" }, fixtureCatalog);
  }
  acc = buildImportLineAccounting(mixed, next);
  assert.equal(acc.accountedLines, acc.totalLines);
  assert.equal(acc.silentDrops, 0);
  assert.equal(acc.counts.blocking, 0);
  assert.equal(acc.counts.structure, 8);
  assert.equal(filterAccountedLines(acc, "structure").filter((l) => l.displayStatus === "removed").length, 3);

  // Each chip filter shows each line exactly once.
  const buckets = ["resolved", "ambiguous", "unknown", "invalid", "structure"] as const;
  const total = buckets.reduce((n, b) => n + filterAccountedLines(acc, b).length, 0);
  assert.equal(total, acc.totalLines);
  assert.equal(filterAccountedLines(acc, "all").length, acc.totalLines);

  // CRLF input and empty input.
  assert.equal(buildImportLineAccounting("1 Sol Ring\r\n\r\n// x", reviewPastedDecklist("1 Sol Ring\r\n\r\n// x", fixtureCatalog)).silentDrops, 0);
  assert.equal(buildImportLineAccounting("", null).totalLines, 0);
});

test("Blocking entries are separate from non-blocking House-rule deck notices", () => {
  // Valid-but-House-rule: no blocking entries, but warnings exist.
  const houseRule = "Commander\n1 Tymna the Weaver\nMainboard\n1 Lightning Bolt\n1 Hullbreacher";
  const hrPreview = reviewPastedDecklist(houseRule, fixtureCatalog);
  const hrAcc = buildImportLineAccounting(houseRule, hrPreview);
  assert.equal(hrAcc.counts.blocking, 0);
  assert.ok(evaluatePreviewWarnings(hrPreview, fixtureCatalog).length > 0);

  // Blocking-only: unresolved entries counted, never as warnings.
  const preview = reviewPastedDecklist(mixed, fixtureCatalog);
  assert.equal(buildImportLineAccounting(mixed, preview).counts.blocking, 3);
  const warningCodes = evaluatePreviewWarnings(preview, fixtureCatalog).map((w) => w.code);
  assert.equal(warningCodes.some((c) => String(c).includes("unresolved")), false);
});

test("Guest preview strips printing hints (tokens still flag them); Account upgrade restores them and keeps repairs", () => {
  const text = "1 Sol Ring (FRC) 21 *F*\n1 Counterspell (CMM) 100\n1 Nonexistent Card";
  const account = reviewPastedDecklist(text, fixtureCatalog, { role: "account" });
  assert.deepEqual(account.entries[0].printingHint, { setCode: "FRC", collectorNumber: "21" });

  const guest = changePreviewRole(account, "guest", fixtureCatalog);
  assert.equal(guest.entries[0].printingHint, undefined);
  const defaultId = fixtureCatalog.getDefaultPrinting(guest.entries[0].gameplayId!).printingId;
  assert.deepEqual(guest.entries[0].printingIds, [defaultId]);
  // Highlighting still marks the hints so the UI can strike them through.
  assert.equal(buildImportLineAccounting(text, guest).counts.hintLines, 2);

  const guestFromPaste = reviewPastedDecklist(text, fixtureCatalog, { role: "guest" });
  assert.equal(guestFromPaste.entries.every((e) => e.printingHint === undefined), true);

  // Repair while Guest, then upgrade.
  const unknown = guest.entries[2];
  const repaired = repairImportEntry(
    guest,
    unknown.entryId,
    { action: "resolve", gameplayId: guest.entries[0].gameplayId! },
    fixtureCatalog,
  );
  const upgraded = changePreviewRole(repaired, "account", fixtureCatalog);
  assert.equal(upgraded.role, "account");
  assert.deepEqual(upgraded.entries[0].printingHint, { setCode: "FRC", collectorNumber: "21" });
  assert.equal(upgraded.entries[1].printingHint?.setCode, "CMM");
  assert.equal(upgraded.entries[2].status, "resolved");

  // Without the original paste in session, hints are not restored.
  const noRestore = changePreviewRole(repaired, "account", fixtureCatalog, { restoreHints: false });
  assert.equal(noRestore.entries[0].printingHint, undefined);
});

test("capture is gated until blocking entries are repaired or removed; Save draft works regardless", () => {
  const preview = reviewPastedDecklist(mixed, fixtureCatalog);
  const draft = acceptDeckImport(preview, fixtureCatalog, {
    id: "d",
    name: "D",
    now: "2026-12-16T00:00:00.000Z",
  });
  assert.equal(evaluateDeckReadiness(draft, fixtureCatalog).ready, false);
  assert.throws(() => createGameDeckCopy(draft, fixtureCatalog), /readiness is blocked/);

  let next = preview;
  for (const entry of preview.entries.filter((e) => e.status !== "resolved")) {
    next = repairImportEntry(next, entry.entryId, { action: "remove" }, fixtureCatalog);
  }
  const cleared = acceptDeckImport(next, fixtureCatalog, { id: "d2", name: "D2", now: "2026-12-16T00:00:00.000Z" });
  assert.equal(evaluateDeckReadiness(cleared, fixtureCatalog).ready, true);
  assert.doesNotThrow(() => createGameDeckCopy(cleared, fixtureCatalog));
});
