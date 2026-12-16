import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCardCatalog } from "../src/decks/fixture-catalog.ts";
import { acceptDeckImport, reviewPastedDecklist, setDraftCopyPrinting } from "../src/decks/import.ts";
import { WORKSPACE_DESTINATIONS, type DepthLevel } from "../src/workspace/model.ts";
import {
  PALETTE_EMPTY_SUGGESTIONS,
  PALETTE_GROUP_ORDER,
  UI_REACHABLE_CONTROLS,
  buildPaletteCommands,
  clampPaletteIndex,
  executePaletteCommand,
  filterPaletteCommands,
  groupPaletteCommands,
  initialPaletteState,
  reducePaletteState,
  shouldOpenPaletteFromKeyEvent,
  validatePaletteReachability,
  type PaletteCommand,
} from "../src/workspace/palette.ts";
import {
  QUICK_LAUNCH_PRESETS,
  SAMPLE_SAVED_GAMES,
  buildMiniSeatingDiagram,
  buildQuickLaunchHref,
  clampFfaSeats,
  formatLocalDraftCountEyebrow,
  formatPresetRulesSummary,
  formatPresetSubtitle,
  stepFfaSeats,
  summarizeLocalDeckDrafts,
} from "../src/workspace/quick-launch.ts";

test("Quick launch presets match confirmed #8 defaults including 3HG as 2 teams of 3", () => {
  assert.deepEqual(
    QUICK_LAUNCH_PRESETS.map((p) => p.id),
    ["ffa", "2hg", "3hg", "pin"],
  );

  const byId = Object.fromEntries(QUICK_LAUNCH_PRESETS.map((p) => [p.id, p]));
  assert.equal(byId.ffa.life, 40);
  assert.equal(byId.ffa.poison, 10);
  assert.equal(byId.ffa.commanderDamage, 21);
  assert.equal(byId.ffa.minSeats, 2);
  assert.equal(byId.ffa.maxSeats, 6);

  assert.equal(byId["2hg"].defaultSeats, 4);
  assert.equal(byId["2hg"].teamCount, 2);
  assert.equal(byId["2hg"].teamSize, 2);
  assert.equal(byId["2hg"].life, 60);
  assert.equal(byId["2hg"].poison, 15);

  assert.equal(byId["3hg"].defaultSeats, 6);
  assert.equal(byId["3hg"].teamCount, 2);
  assert.equal(byId["3hg"].teamSize, 3);
  assert.equal(byId["3hg"].life, 60);
  assert.equal(byId["3hg"].poison, 20);
  assert.equal(formatPresetSubtitle(byId["3hg"]), "6 seats · 2 teams of 3");
  assert.ok(!formatPresetSubtitle(byId["3hg"]).includes("3 teams"));

  assert.equal(byId.pin.defaultSeats, 5);
  assert.equal(byId.pin.fixedSeats, true);
  assert.equal(byId.pin.life, 40);

  for (const preset of QUICK_LAUNCH_PRESETS) {
    const summary = formatPresetRulesSummary(preset.id, 5);
    assert.ok(summary.includes("Manual resolution"), `${preset.id} summary must mention Manual resolution`);
    assert.ok(summary.includes(`${preset.commanderDamage} commander damage`));
  }
});

test("Quick launch seat clamping enforces 2–6 range and relative URLs carry preset, seats, and Depth", () => {
  assert.equal(clampFfaSeats(1), 2);
  assert.equal(clampFfaSeats(-4), 2);
  assert.equal(clampFfaSeats(2), 2);
  assert.equal(clampFfaSeats(5), 5);
  assert.equal(clampFfaSeats(6), 6);
  assert.equal(clampFfaSeats(9), 6);
  assert.equal(clampFfaSeats(Number.NaN), 4);
  assert.equal(clampFfaSeats(undefined), 4);
  assert.equal(stepFfaSeats(2, -1), 2);
  assert.equal(stepFfaSeats(2, 1), 3);
  assert.equal(stepFfaSeats(6, 1), 6);

  const cases: { input: Parameters<typeof buildQuickLaunchHref>[0]; expected: string }[] = [
    { input: { presetId: "ffa", seats: 4, depth: 2 }, expected: "tabletop/?preset=commander&seats=4&depth=2" },
    { input: { presetId: "ffa", seats: 1, depth: 1 }, expected: "tabletop/?preset=commander&seats=2&depth=1" },
    { input: { presetId: "ffa", seats: 9, depth: 3 }, expected: "tabletop/?preset=six&seats=6&depth=3" },
    { input: { presetId: "2hg", seats: 2, depth: 2 }, expected: "tabletop/?preset=two&seats=4&depth=2" },
    { input: { presetId: "3hg", seats: 3, depth: 1 }, expected: "tabletop/?preset=three&seats=6&depth=1" },
    { input: { presetId: "pin", seats: 6, depth: 3, mode: "pin" }, expected: "tabletop/?preset=pinnacle&seats=5&depth=3&mode=pin" },
    { input: { presetId: "ffa", seats: 4, depth: 2, walkthroughs: true }, expected: "tabletop/?preset=commander&seats=4&depth=2&walkthroughs=1" },
  ];

  for (const { input, expected } of cases) {
    const href = buildQuickLaunchHref(input);
    assert.equal(href, expected);
    assert.ok(!href.startsWith("/"), `URL must be relative: ${href}`);
    assert.ok(!href.startsWith("http"), `URL must be relative: ${href}`);
  }
});

test("mini seating diagrams group 3HG into two teams of three and connect Pinnacle opponents", () => {
  const ffa5 = buildMiniSeatingDiagram("ffa", 5);
  assert.equal(ffa5.seatCount, 5);
  assert.equal(ffa5.seats[0].colorRole, "self");
  assert.equal(ffa5.opponentLinks.length, 0);

  const twoHg = buildMiniSeatingDiagram("2hg");
  assert.deepEqual(
    twoHg.seats.map((s) => s.teamIndex),
    [0, 0, 1, 1],
  );

  const threeHg = buildMiniSeatingDiagram("3hg");
  assert.deepEqual(
    threeHg.seats.map((s) => s.teamIndex),
    [0, 0, 0, 1, 1, 1],
  );

  const pin = buildMiniSeatingDiagram("pin");
  assert.equal(pin.seatCount, 5);
  assert.equal(pin.opponentLinks.length, 5);
});

test("Saved games preview covers Active, Disconnected, and Individual elimination without Resume copy", () => {
  const states = new Set(SAMPLE_SAVED_GAMES.map((g) => g.stateKind));
  assert.ok(states.has("active"));
  assert.ok(states.has("disconnected"));
  assert.ok(states.has("individual_elimination"));

  const giant = SAMPLE_SAVED_GAMES.find((g) => g.stateKind === "individual_elimination");
  assert.ok(giant && (giant.presetId === "2hg" || giant.presetId === "3hg"));

  for (const game of SAMPLE_SAVED_GAMES) {
    assert.equal(game.actionLabel, "Open preview");
    assert.ok(!/resume/i.test(game.actionLabel));
  }

  assert.equal(formatLocalDraftCountEyebrow(0), "Workspace · 0 Deck drafts autosaved on this device");
  assert.equal(formatLocalDraftCountEyebrow(1), "Workspace · 1 Deck draft autosaved on this device");
  assert.equal(formatLocalDraftCountEyebrow(3), "Workspace · 3 Deck drafts autosaved on this device");
});

test("summarizeLocalDeckDrafts surfaces unresolved blockers, House-rule deck notices, and mixed printings", () => {
  const preview = reviewPastedDecklist(
    "Commander\n1 Aesi, Tyrant of Gyre Strait\nDeck\n2 Forest\n2 Sol Ring\n1 Unknown Mystery Card",
    fixtureCardCatalog,
    { role: "account" },
  );
  const initialDraft = acceptDeckImport(preview, fixtureCardCatalog, { name: "Aesi Test Draft" });
  const forestCard = initialDraft.cards.find((c) => c.name === "Forest");
  assert.ok(forestCard && forestCard.copies.length === 2);
  const forestRecord = fixtureCardCatalog.getByGameplayId(forestCard.gameplayId);
  assert.ok(forestRecord && forestRecord.printings.length >= 2);
  const draftWithMixedPrintings = setDraftCopyPrinting(
    initialDraft,
    forestCard.gameplayId,
    forestCard.copies[1].copyId,
    forestRecord.printings[1].printingId,
    fixtureCardCatalog,
  );

  const [summary] = summarizeLocalDeckDrafts([draftWithMixedPrintings], fixtureCardCatalog);
  assert.equal(summary.name, "Aesi Test Draft");
  assert.equal(summary.source, "local");
  assert.equal(summary.blockerCount, 1);
  assert.equal(summary.destination, "import");
  assert.equal(summary.isHouseRuleDeck, true);
  assert.equal(summary.mixedPrintingCards, 1);
  assert.ok(summary.statusSummary.includes("1 blocking entry"));
  assert.ok(summary.statusSummary.includes("1 mixed printing"));
});

test("Command Palette filters case-insensitively across group and label, clamps arrows, runs and closes", () => {
  const commands = buildPaletteCommands({ role: "account", destination: "home" });
  const grouped = groupPaletteCommands(commands);
  assert.deepEqual(
    grouped.map((g) => g.group),
    [...PALETTE_GROUP_ORDER],
  );

  let state = initialPaletteState();
  state = reducePaletteState(state, { type: "open" }, commands);
  assert.equal(state.open, true);
  assert.equal(state.activeIndex, 0);

  // Up at index 0 clamps to 0
  state = reducePaletteState(state, { type: "move", delta: -1 }, commands);
  assert.equal(state.activeIndex, 0);

  // Filter by group + label case-insensitively
  state = reducePaletteState(state, { type: "setQuery", query: "TABLE pinnacle" }, commands);
  let filtered = filterPaletteCommands(commands, state.query);
  assert.equal(filtered.length, 0);

  state = reducePaletteState(state, { type: "setQuery", query: "PINNACLE" }, commands);
  filtered = filterPaletteCommands(commands, state.query);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, "table-pinnacle");
  assert.equal(state.activeIndex, 0);

  // Clamped navigation at bottom of a multi-item result
  state = reducePaletteState(state, { type: "setQuery", query: "depth" }, commands);
  filtered = filterPaletteCommands(commands, state.query);
  assert.equal(filtered.length, 3);
  state = reducePaletteState(state, { type: "move", delta: 1 }, commands);
  state = reducePaletteState(state, { type: "move", delta: 1 }, commands);
  state = reducePaletteState(state, { type: "move", delta: 1 }, commands);
  assert.equal(state.activeIndex, 2);

  // Enter executes and closes
  const ran = executePaletteCommand(state, commands);
  assert.equal(ran.blockedReason, null);
  assert.equal(ran.executed?.id, "view-depth-instrument");
  assert.equal(ran.state.open, false);

  // Empty query + clamp behavior
  state = reducePaletteState(state, { type: "open" }, commands);
  state = reducePaletteState(state, { type: "setQuery", query: "zzzz-no-match" }, commands);
  assert.equal(state.activeIndex, -1);
  assert.equal(clampPaletteIndex(5, 0), -1);
  state = reducePaletteState(state, { type: "move", delta: 1 }, commands);
  assert.equal(state.activeIndex, -1);

  // Every empty-state suggestion yields at least one match
  for (const suggestion of PALETTE_EMPTY_SUGGESTIONS) {
    const matches = filterPaletteCommands(commands, suggestion);
    assert.ok(matches.length > 0, `empty-state suggestion "${suggestion}" must match a command`);
    const next = reducePaletteState(state, { type: "applySuggestion", suggestion }, commands);
    assert.equal(next.query, suggestion);
    assert.equal(next.activeIndex, 0);
  }
});

test("Command Palette locks account-only commands in Guest preview with explicit reasons", () => {
  const accountCommands = buildPaletteCommands({ role: "account", destination: "home" });
  const guestCommands = buildPaletteCommands({ role: "guest", destination: "home" });

  assert.equal(accountCommands.filter((c) => c.locked).length, 0);

  const lockedInGuest = guestCommands.filter((c) => c.locked);
  assert.ok(lockedInGuest.length >= 2);
  const printingsCmd = guestCommands.find((c) => c.id === "deck-printings");
  assert.ok(printingsCmd);
  assert.equal(printingsCmd.locked, true);
  assert.ok(printingsCmd.lockedReason && printingsCmd.lockedReason.includes("Guest"));

  // Executing a locked command does not run or close the palette and surfaces the reason
  let state = reducePaletteState(initialPaletteState(), { type: "open" }, guestCommands);
  state = reducePaletteState(state, { type: "setQuery", query: "printings" }, guestCommands);
  const blocked = executePaletteCommand(state, guestCommands);
  assert.equal(blocked.executed, null);
  assert.equal(blocked.blockedReason, printingsCmd.lockedReason);
  assert.equal(blocked.state.open, true);
  assert.equal(blocked.state.blockedMessage, printingsCmd.lockedReason);
});

test("Command Palette shortcut guard honors ⌘K, Ctrl+K, and / outside inputs without hijacking ⌘1–⌘9", () => {
  assert.equal(shouldOpenPaletteFromKeyEvent({ key: "k", metaKey: true, ctrlKey: false }), true);
  assert.equal(shouldOpenPaletteFromKeyEvent({ key: "K", metaKey: false, ctrlKey: true }), true);
  assert.equal(
    shouldOpenPaletteFromKeyEvent({ key: "k", metaKey: true, ctrlKey: false, targetTagName: "INPUT" }),
    true,
  );
  assert.equal(
    shouldOpenPaletteFromKeyEvent({ key: "/", metaKey: false, ctrlKey: false, targetTagName: "BODY" }),
    true,
  );
  assert.equal(
    shouldOpenPaletteFromKeyEvent({ key: "/", metaKey: false, ctrlKey: false, targetTagName: "INPUT" }),
    false,
  );
  assert.equal(
    shouldOpenPaletteFromKeyEvent({ key: "/", metaKey: false, ctrlKey: false, targetTagName: "TEXTAREA" }),
    false,
  );
  assert.equal(
    shouldOpenPaletteFromKeyEvent({ key: "/", metaKey: false, ctrlKey: false, targetTagName: "SELECT" }),
    false,
  );
  assert.equal(
    shouldOpenPaletteFromKeyEvent({ key: "/", metaKey: false, ctrlKey: false, targetIsContentEditable: true }),
    false,
  );

  for (let digit = 1; digit <= 9; digit += 1) {
    assert.equal(
      shouldOpenPaletteFromKeyEvent({ key: String(digit), metaKey: true, ctrlKey: false }),
      false,
      `⌘${digit} must not be hijacked`,
    );
    assert.equal(
      shouldOpenPaletteFromKeyEvent({ key: String(digit), metaKey: false, ctrlKey: true }),
      false,
      `Ctrl+${digit} must not be hijacked`,
    );
  }
});

test("invariant: every Command Palette command maps to an action reachable in the visible UI", () => {
  for (const role of ["account", "guest"] as const) {
    for (const destination of WORKSPACE_DESTINATIONS) {
      const commands = buildPaletteCommands({ role, destination });
      assert.deepEqual(validatePaletteReachability(commands), [], `${role}@${destination}`);
      for (const command of commands) {
        assert.ok(Object.prototype.hasOwnProperty.call(UI_REACHABLE_CONTROLS, command.uiControl), command.id);
      }
    }
  }

  // Negative invariant check: catches broken UI control mapping or missing lock reason
  const broken: PaletteCommand[] = [
    {
      id: "broken-control",
      group: "View",
      label: "Hidden-only command",
      intent: { type: "setDepth", depth: 2 as DepthLevel },
      uiControl: "nonexistent.control" as keyof typeof UI_REACHABLE_CONTROLS,
      locked: false,
      lockedReason: null,
    },
    {
      id: "missing-lock-reason",
      group: "Deck",
      label: "Locked without reason",
      intent: { type: "navigate", destination: "decks" },
      uiControl: "rail.decks",
      locked: true,
      lockedReason: "",
    },
  ];
  const problems = validatePaletteReachability(broken);
  assert.equal(problems.length, 2);
});
