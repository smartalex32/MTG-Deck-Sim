import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import { parseCategoryHeader, parseDecklistLine, parseSectionHeader } from "../src/decks/import-highlight.ts";
import { reviewPastedDecklist } from "../src/decks/import.ts";

test("section headers tolerate counts, colons, markers, and brackets", () => {
  for (const line of ["Commander (1)", "COMMANDER:", "// Commander", "## Commanders (2)", "[Commander]", "Command Zone"]) {
    assert.equal(parseSectionHeader(line), "commander", line);
  }
  for (const line of ["Mainboard (99)", "Deck", "Main Deck:", "Library"]) assert.equal(parseSectionHeader(line), "mainboard", line);
  for (const line of ["SIDEBOARD:", "Sideboard [5]", "Companion"]) assert.equal(parseSectionHeader(line), "sideboard", line);
  for (const line of ["Maybeboard (10)", "Considering", "Tokens"]) assert.equal(parseSectionHeader(line), "maybeboard", line);
  assert.equal(parseSectionHeader("Sol Ring"), null);
});

test("category headers are recognized without eating card names", () => {
  for (const line of ["Creature (12)", "Instants", "Card Draw", "Board Wipes:", "## Lands", "// Mana Rocks", "Ramp - 10", "Win Conditions", "Artifact Creatures"]) {
    assert.ok(parseCategoryHeader(line), line);
  }
  for (const line of ["Sol Ring", "Counterspell", "1 Creatures", "Lightning Bolt", "// Thrasios & Tymna — my favorite value pile"]) {
    assert.equal(parseCategoryHeader(line), null, line);
  }
});

test("bare names, bullets, NBSP, separators, and '1 x' quantities all parse", () => {
  assert.equal(parseDecklistLine("Sol Ring", 1, "mainboard").quantity, 1);
  const bullet = parseDecklistLine("- 2 Island", 1, "mainboard");
  assert.equal(bullet.quantity, 2);
  assert.equal(bullet.cardQuery, "Island");
  assert.equal(bullet.tokens.map((token) => token.text).join(""), "- 2 Island", "lossless tokens");
  const nbsp = parseDecklistLine(" 1 Sol Ring ", 1, "mainboard");
  assert.equal(nbsp.quantity, 1);
  assert.equal(nbsp.cardQuery, "Sol Ring");
  assert.equal(parseDecklistLine("1 x Sol Ring", 1, "mainboard").cardQuery, "Sol Ring");
  assert.equal(parseDecklistLine("1 Xenagos, the Reveler", 1, "mainboard").cardQuery, "Xenagos, the Reveler");
  assert.equal(parseDecklistLine("-----", 1, "mainboard").kind, "comment");
  assert.equal(parseDecklistLine("0 Sol Ring", 1, "mainboard").quantity, null, "bad numbers stay invalid");
});

test("an Archidekt category export imports cleanly with the commander in place", () => {
  const paste = [
    "Commander (1)",
    "1x Thrasios, Triton Hero (C16) 46",
    "",
    "Creature (1)",
    "1x Tymna the Weaver",
    "",
    "   ",
    "Artifact (2)",
    "1x Sol Ring",
    "Arcane Signet",
    "",
    "Land (2)",
    "1x Command Tower",
    "1 Forest",
    "",
    "Maybeboard (1)",
    "1x Counterspell",
  ].join("\n");
  const preview = reviewPastedDecklist(paste, fixtureCatalog);
  const byName = new Map(preview.entries.map((entry) => [entry.cardQuery, entry]));
  assert.equal(preview.entries.length, 7);
  assert.ok(preview.entries.every((entry) => entry.status === "resolved"), "no header becomes a card line");
  assert.equal(byName.get("Thrasios, Triton Hero")?.commander, true);
  assert.equal(byName.get("Tymna the Weaver")?.commander, false, "category header ends the Commander block");
  assert.equal(byName.get("Tymna the Weaver")?.section, "mainboard");
  assert.equal(byName.get("Arcane Signet")?.quantity, 1);
  assert.equal(byName.get("Counterspell")?.section, "maybeboard");
});
