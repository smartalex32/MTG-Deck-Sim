import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DeckLabVariantRules,
  PRESETS,
  canViewTeammateHand,
  evaluatePinnacleOutcome,
  evaluateThresholdNotices,
  filterActionLogEntry,
  getDamageSeverity,
  getPinnacleRelationships,
  getPreset,
  getTeamCount,
  getTeamIndex,
  getTeamName,
  isDelegationCapabilityAllowed,
  normalizePresetId,
  selectEliminationCleanupCards,
  validateFfaSeats,
} from "../src/workspace/variant-rules.ts";

test("classic script has no ESM syntax and exports frozen global rules", () => {
  const source = readFileSync(resolve("src/prototypes/tabletop-variant-rules.js"), "utf8");
  assert.equal(/^\s*(?:import|export)\b/m.test(source), false);
  assert.equal(Object.isFrozen(DeckLabVariantRules), true);
  assert.equal(Object.isFrozen(PRESETS), true);
  assert.equal(Object.isFrozen(PRESETS["3hg"]), true);
  assert.equal(Object.isFrozen(PRESETS["3hg"].aliases), true);
});

test("presets match confirmed Issue #8 defaults including 3HG as 2 teams of 3", () => {
  assert.equal(PRESETS.ffa.life, 40);
  assert.equal(PRESETS.ffa.poison, 10);
  assert.equal(PRESETS.ffa.commanderDamage, 21);
  assert.equal(PRESETS.ffa.per, "player");
  assert.equal(PRESETS.ffa.minSeats, 2);
  assert.equal(PRESETS.ffa.maxSeats, 6);
  assert.equal(PRESETS.ffa.teamCount, 0);

  assert.equal(PRESETS["2hg"].life, 60);
  assert.equal(PRESETS["2hg"].poison, 15);
  assert.equal(PRESETS["2hg"].commanderDamage, 21);
  assert.equal(PRESETS["2hg"].per, "team");
  assert.equal(PRESETS["2hg"].minSeats, 4);
  assert.equal(PRESETS["2hg"].maxSeats, 4);
  assert.equal(PRESETS["2hg"].teamCount, 2);
  assert.equal(PRESETS["2hg"].teamSize, 2);

  assert.equal(PRESETS["3hg"].life, 60);
  assert.equal(PRESETS["3hg"].poison, 20);
  assert.equal(PRESETS["3hg"].commanderDamage, 21);
  assert.equal(PRESETS["3hg"].per, "team");
  assert.equal(PRESETS["3hg"].minSeats, 6);
  assert.equal(PRESETS["3hg"].maxSeats, 6);
  assert.equal(PRESETS["3hg"].teamCount, 2);
  assert.equal(PRESETS["3hg"].teamSize, 3);
  assert.match(PRESETS["3hg"].summary, /2 teams of 3/i);

  assert.equal(PRESETS.pin.life, 40);
  assert.equal(PRESETS.pin.poison, 10);
  assert.equal(PRESETS.pin.commanderDamage, 21);
  assert.equal(PRESETS.pin.per, "player");
  assert.equal(PRESETS.pin.minSeats, 5);
  assert.equal(PRESETS.pin.maxSeats, 5);
  assert.equal(PRESETS.pin.fixedSeats, true);
  assert.equal(PRESETS.pin.teamCount, 0);
});

test("preset normalization, lookup, and FFA seat validation handle aliases and invalid input", () => {
  assert.equal(normalizePresetId("commander"), "ffa");
  assert.equal(normalizePresetId("six"), "ffa");
  assert.equal(normalizePresetId("FFA"), "ffa");
  assert.equal(normalizePresetId("two"), "2hg");
  assert.equal(normalizePresetId("2HG"), "2hg");
  assert.equal(normalizePresetId("three"), "3hg");
  assert.equal(normalizePresetId("3hg"), "3hg");
  assert.equal(normalizePresetId("pinnacle"), "pin");
  assert.equal(normalizePresetId("pin"), "pin");
  assert.equal(normalizePresetId("unknown"), "ffa");
  assert.equal(normalizePresetId(null), "ffa");
  assert.equal(normalizePresetId(undefined), "ffa");

  assert.equal(getPreset("three").id, "3hg");
  assert.equal(getPreset("pinnacle").id, "pin");

  assert.equal(validateFfaSeats(2), 2);
  assert.equal(validateFfaSeats(4), 4);
  assert.equal(validateFfaSeats(6), 6);
  assert.equal(validateFfaSeats("5"), 5);
  assert.equal(validateFfaSeats(1), 4);
  assert.equal(validateFfaSeats(7), 4);
  assert.equal(validateFfaSeats(3.5), 4);
  assert.equal(validateFfaSeats("abc"), 4);
  assert.equal(validateFfaSeats(""), 4);
  assert.equal(validateFfaSeats(null), 4);
  assert.equal(validateFfaSeats(undefined), 4);
  assert.equal(validateFfaSeats(true), 4);
});

test("Giant team membership assigns 2 teams of 2 for 2HG and 2 teams of 3 for 3HG", () => {
  assert.equal(getTeamCount("2hg"), 2);
  assert.equal(getTeamCount("two"), 2);
  assert.equal(getTeamCount("3hg"), 2);
  assert.equal(getTeamCount("three"), 2);
  assert.equal(getTeamCount("ffa"), 0);
  assert.equal(getTeamCount("pin"), 0);

  assert.deepEqual(
    [0, 1, 2, 3].map((i) => getTeamIndex("2hg", i)),
    [0, 0, 1, 1]
  );
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((i) => getTeamIndex("3hg", i)),
    [0, 0, 0, 1, 1, 1]
  );
  assert.equal(getTeamIndex("2hg", 4), -1);
  assert.equal(getTeamIndex("3hg", 6), -1);
  assert.equal(getTeamIndex("3hg", -1), -1);
  assert.equal(getTeamIndex("ffa", 0), -1);
  assert.equal(getTeamIndex("pin", 2), -1);

  assert.equal(getTeamName(0), "Sun");
  assert.equal(getTeamName(1), "Moon");
  assert.equal(getTeamName(2), null);
  assert.equal(getTeamName(-1), null);
});

test("Pinnacle relationships stay fixed and evaluate win, draw, and eliminated exclusion", () => {
  const ring = ["A", "B", "C", "D", "E"];

  const relA = getPinnacleRelationships(ring, "A");
  assert.deepEqual(relA.neighbors, ["E", "B"]);
  assert.deepEqual(relA.opponents, ["C", "D"]);

  const relC = getPinnacleRelationships(ring, "C");
  assert.deepEqual(relC.neighbors, ["B", "D"]);
  assert.deepEqual(relC.opponents, ["E", "A"]);

  // One opponent eliminated: no winner yet, relationships unchanged.
  const oneOut = evaluatePinnacleOutcome(ring, {
    A: { status: "active" },
    B: { status: "active" },
    C: { status: "eliminated" },
    D: { status: "active" },
    E: { status: "active" },
  });
  assert.equal(oneOut.outcome, "none");
  assert.deepEqual(oneOut.winners, []);
  assert.deepEqual(oneOut.perSeat.A.opponents, ["C", "D"]);
  assert.equal(oneOut.perSeat.A.eliminatedOpponentCount, 1);

  // Both of A's original opponents eliminated (regardless of cause): A qualifies to win.
  const singleWinner = evaluatePinnacleOutcome(ring, [
    { id: "A", status: "active" },
    { id: "B", status: "disconnected" }, // disconnected is NOT eliminated
    { id: "C", status: "eliminated" },
    { id: "D", eliminated: true },
    { id: "E", status: "active" },
  ]);
  assert.equal(singleWinner.outcome, "win");
  assert.deepEqual(singleWinner.winners, ["A"]);
  assert.equal(singleWinner.perSeat.A.qualifies, true);
  assert.equal(singleWinner.perSeat.B.eliminated, false);

  // Simultaneous qualification by A (C & D out) and B (D & E out) => draw.
  const simultaneousDraw = evaluatePinnacleOutcome(ring, {
    A: { status: "active" },
    B: { status: "active" },
    C: { status: "eliminated" },
    D: { status: "eliminated" },
    E: { status: "eliminated" },
  });
  assert.equal(simultaneousDraw.outcome, "draw");
  assert.deepEqual(simultaneousDraw.winners, ["A", "B"]);
  assert.equal(simultaneousDraw.perSeat.C.qualifies, false);
  assert.equal(simultaneousDraw.perSeat.D.qualifies, false);
  assert.equal(simultaneousDraw.perSeat.E.qualifies, false);

  // Eliminated player NEVER qualifies even when both of their original opponents are eliminated.
  const eliminatedExcluded = evaluatePinnacleOutcome(ring, {
    A: { status: "eliminated" },
    B: { status: "active" },
    C: { status: "eliminated" },
    D: { status: "eliminated" },
    E: { status: "active" },
  });
  assert.equal(eliminatedExcluded.outcome, "none");
  assert.deepEqual(eliminatedExcluded.winners, []);
  assert.equal(eliminatedExcluded.perSeat.A.qualifies, false);
});

test("threshold notices evaluate per-player vs per-team limits and separate partner commanders", () => {
  assert.equal(getDamageSeverity(0, 10), "normal");
  assert.equal(getDamageSeverity(6, 10), "normal");
  assert.equal(getDamageSeverity(7, 10), "warning");
  assert.equal(getDamageSeverity(10, 10), "threshold");
  assert.equal(getDamageSeverity(14, 21), "normal");
  assert.equal(getDamageSeverity(15, 21), "warning");
  assert.equal(getDamageSeverity(21, 21), "threshold");
  assert.equal(getDamageSeverity(10, 15), "normal");
  assert.equal(getDamageSeverity(11, 15), "warning");
  assert.equal(getDamageSeverity(13, 20), "normal");
  assert.equal(getDamageSeverity(14, 20), "warning");

  // FFA per-player: partner commanders tracked separately (14 + 14 = 28 does NOT trigger).
  const ffaNotices = evaluateThresholdNotices("ffa", [
    {
      id: "A",
      label: "Alex",
      poison: 7,
      commanderDamage: {
        "partner-1": { name: "Thrasios", damage: 14 },
        "partner-2": { name: "Tymna", damage: 14 },
        "cmd-3": { name: "Krenko", damage: 21 },
      },
    },
  ]);
  assert.equal(ffaNotices.length, 2);
  assert.equal(ffaNotices[0].kind, "poison");
  assert.equal(ffaNotices[0].scope, "player");
  assert.equal(ffaNotices[0].severity, "warning");
  assert.equal(ffaNotices[0].tone, "lumen");
  assert.equal(ffaNotices[0].autoEliminate, false);

  assert.equal(ffaNotices[1].kind, "commanderDamage");
  assert.equal(ffaNotices[1].commanderId, "cmd-3");
  assert.equal(ffaNotices[1].commanderName, "Krenko");
  assert.equal(ffaNotices[1].severity, "threshold");
  assert.equal(ffaNotices[1].tone, "rose");
  assert.equal(ffaNotices[1].autoEliminate, false);

  // 2HG per-team poison threshold is 15; 10 is normal, 15 is threshold.
  const twoHgNotices = evaluateThresholdNotices("2hg", [
    { id: "Sun", poison: 10 },
    { id: "Moon", poison: 15, commanderDamage: { "cmd-a": 15 } },
  ]);
  assert.equal(twoHgNotices.length, 2);
  assert.equal(twoHgNotices[0].scope, "team");
  assert.equal(twoHgNotices[0].targetId, "Moon");
  assert.equal(twoHgNotices[0].kind, "poison");
  assert.equal(twoHgNotices[0].threshold, 15);
  assert.equal(twoHgNotices[0].severity, "threshold");
  assert.equal(twoHgNotices[1].kind, "commanderDamage");
  assert.equal(twoHgNotices[1].severity, "warning");

  // 3HG per-team poison threshold is 20; 13 is normal, 14 is warning, 20 is threshold.
  const threeHgNotices = evaluateThresholdNotices("3hg", [
    { id: "Sun", poison: 13 },
    { id: "Moon", poison: 14 },
  ]);
  assert.equal(threeHgNotices.length, 1);
  assert.equal(threeHgNotices[0].targetId, "Moon");
  assert.equal(threeHgNotices[0].threshold, 20);
  assert.equal(threeHgNotices[0].severity, "warning");
  assert.equal(threeHgNotices[0].scope, "team");
});

test("elimination cleanup selects all owned cards across zones and conceals hidden identities", () => {
  const cards = [
    { id: "c1", name: "Sol Ring", zone: "battlefield", owner: "A", controller: "A" },
    // Owned by A but stolen/controlled by B — MUST be selected.
    { id: "c2", name: "Rhystic Study", zone: "battlefield", owner: "A", controller: "B" },
    // Owned by B but controlled by A — MUST NOT be selected.
    { id: "c3", name: "Smothering Tithe", zone: "battlefield", owner: "B", controller: "A" },
    // Hidden in hand — MUST be selected and concealed.
    { id: "c4", name: "Cyclonic Rift", zone: "hand", owner: "A", controller: "A" },
    // Hidden in library — MUST be selected and concealed.
    { id: "c5", name: "Demonic Tutor", zone: "library", owner: "A", controller: "A" },
    // Face-down permanent controlled by C — MUST be selected and concealed.
    { id: "c6", name: "Secret Morph", zone: "battlefield", owner: "A", controller: "C", down: true },
    // Face-down exiled card — MUST be selected and concealed.
    { id: "c7", name: "Foretold Card", zone: "exile", owner: "A", controller: "A", faceDown: true },
    // Public graveyard card — MUST be selected and visible.
    { id: "c8", name: "Cultivate", zone: "graveyard", owner: "A", controller: "A" },
  ];

  const selected = selectEliminationCleanupCards(cards, "A");
  assert.deepEqual(
    selected.map((c) => c.cardId),
    ["c1", "c2", "c4", "c5", "c6", "c7", "c8"]
  );

  // Stolen card retains owner and controller metadata.
  const stolen = selected.find((c) => c.cardId === "c2");
  assert.deepEqual(stolen, {
    cardId: "c2",
    zone: "battlefield",
    owner: "A",
    controller: "B",
    concealed: false,
    label: "Rhystic Study",
  });

  // Hidden cards never expose their original card name.
  for (const hiddenId of ["c4", "c5", "c6", "c7"]) {
    const entry = selected.find((c) => c.cardId === hiddenId);
    assert.ok(entry);
    assert.equal(entry.concealed, true);
    assert.equal(entry.label, "Hidden card");
    assert.equal(JSON.stringify(entry).includes("Cyclonic"), false);
    assert.equal(JSON.stringify(entry).includes("Demonic"), false);
    assert.equal(JSON.stringify(entry).includes("Secret Morph"), false);
    assert.equal(JSON.stringify(entry).includes("Foretold"), false);
  }
});

test("delegation excludes hand viewing and allows table capabilities; elimination ends teammate hand visibility", () => {
  assert.equal(isDelegationCapabilityAllowed("view_hand"), false);
  assert.equal(isDelegationCapabilityAllowed("view-hand"), false);
  assert.equal(isDelegationCapabilityAllowed("VIEW_HAND"), false);
  assert.equal(isDelegationCapabilityAllowed("view_library"), false);
  assert.equal(isDelegationCapabilityAllowed("unknown_capability"), false);

  assert.equal(isDelegationCapabilityAllowed("untap_draw"), true);
  assert.equal(isDelegationCapabilityAllowed("pass_priority"), true);
  assert.equal(isDelegationCapabilityAllowed("declare_attackers"), true);
  assert.equal(isDelegationCapabilityAllowed("declare-attackers"), true);

  const sunA = { id: "A", seatIndex: 0, status: "active" };
  const sunB = { id: "B", seatIndex: 1, status: "active" };
  const moonD = { id: "D", seatIndex: 3, status: "active" };
  const eliminatedSunA = { id: "A", seatIndex: 0, status: "eliminated" };

  assert.equal(canViewTeammateHand("3hg", sunA, sunB), true);
  assert.equal(canViewTeammateHand("3hg", sunA, moonD), false);
  assert.equal(canViewTeammateHand("ffa", sunA, sunB), false);
  assert.equal(canViewTeammateHand("3hg", eliminatedSunA, sunB), false);
  assert.equal(canViewTeammateHand("3hg", sunB, eliminatedSunA), false);
});

test("action log filtering enforces Me, Table, and Spectator privacy boundaries", () => {
  const privateEntry = {
    id: "log-1",
    privateTo: "A",
    privateText: "Alex tutored Cyclonic Rift into hand.",
    publicText: "Alex moved a hidden card from library to hand.",
    spectatorText: "Alex searched their library and put a hidden card into hand.",
  };

  const meOwner = filterActionLogEntry(privateEntry, "me", "A");
  assert.equal(meOwner.text, "Alex tutored Cyclonic Rift into hand.");
  assert.equal(meOwner.privateVisible, true);
  assert.equal(meOwner.redacted, false);

  const meOther = filterActionLogEntry(privateEntry, "me", "B");
  assert.equal(meOther.text, "Alex moved a hidden card from library to hand.");
  assert.equal(meOther.privateVisible, false);
  assert.equal(meOther.redacted, true);

  const tableView = filterActionLogEntry(privateEntry, "table", "A");
  assert.equal(tableView.text, "Alex moved a hidden card from library to hand.");
  assert.equal(tableView.privateVisible, false);
  assert.equal(tableView.redacted, true);

  const spectatorView = filterActionLogEntry(privateEntry, "spectator", "A");
  assert.equal(spectatorView.text, "Alex searched their library and put a hidden card into hand.");
  assert.equal(spectatorView.privateVisible, false);
  assert.equal(spectatorView.redacted, true);
  assert.equal(spectatorView.text.includes("Cyclonic Rift"), false);

  // When privateTo is omitted, 'me' sees privateText while table/spectator still see publicText.
  const unscopedEntry = {
    privateText: "You drew Counterspell.",
    publicText: "Alex drew a card.",
  };
  assert.equal(filterActionLogEntry(unscopedEntry, "me", "A").text, "You drew Counterspell.");
  assert.equal(filterActionLogEntry(unscopedEntry, "table", "A").text, "Alex drew a card.");
  assert.equal(filterActionLogEntry(unscopedEntry, "spectator", "A").text, "Alex drew a card.");
});

test("tabletop mode availability exposes all eight modes and gates variant-specific modes by preset", () => {
  assert.equal(DeckLabVariantRules.TABLETOP_MODES.length, 8);
  assert.deepEqual(
    DeckLabVariantRules.getAvailableTabletopModes("ffa").map((m) => m.id),
    ["board", "stack", "tutor", "fan", "cmd", "elim"]
  );
  assert.deepEqual(
    DeckLabVariantRules.getAvailableTabletopModes("2hg").map((m) => m.id),
    ["board", "team", "stack", "tutor", "fan", "cmd", "elim"]
  );
  assert.deepEqual(
    DeckLabVariantRules.getAvailableTabletopModes("3hg").map((m) => m.id),
    ["board", "team", "stack", "tutor", "fan", "cmd", "elim"]
  );
  assert.deepEqual(
    DeckLabVariantRules.getAvailableTabletopModes("pinnacle").map((m) => m.id),
    ["board", "pin", "stack", "tutor", "fan", "cmd", "elim"]
  );

  assert.equal(DeckLabVariantRules.resolveTabletopMode("ffa", "team"), "board");
  assert.equal(DeckLabVariantRules.resolveTabletopMode("ffa", "pin"), "board");
  assert.equal(DeckLabVariantRules.resolveTabletopMode("2hg", "team"), "team");
  assert.equal(DeckLabVariantRules.resolveTabletopMode("2hg", "pin"), "board");
  assert.equal(DeckLabVariantRules.resolveTabletopMode("pinnacle", "pin"), "pin");
  assert.equal(DeckLabVariantRules.resolveTabletopMode("pinnacle", "team"), "board");
  assert.equal(DeckLabVariantRules.resolveTabletopMode("ffa", "cmd"), "cmd");
  assert.equal(DeckLabVariantRules.resolveTabletopMode("ffa", "unknown"), "board");
});

test("launch parameter parser honors preset aliases, FFA seat validation, Depth override, and stored Depth fallback", () => {
  const fromQuery = DeckLabVariantRules.parseTabletopLaunchParams("?preset=commander&seats=5&depth=1&mode=cmd", 3);
  assert.deepEqual(fromQuery, {
    presetId: "ffa",
    tabletopPresetId: "commander",
    seats: 5,
    depth: 1,
    mode: "cmd",
    walkthroughs: false,
  });

  // Stored depth is honored when query param omits depth or passes an invalid value.
  const fromStored = DeckLabVariantRules.parseTabletopLaunchParams("?preset=six&depth=99", 3);
  assert.deepEqual(fromStored, {
    presetId: "ffa",
    tabletopPresetId: "six",
    seats: 6,
    depth: 3,
    mode: "board",
    walkthroughs: false,
  });

  // Invalid seats fall back cleanly; fixed presets ignore seats param.
  const invalidFfa = DeckLabVariantRules.parseTabletopLaunchParams("?preset=commander&seats=99&walkthroughs=1", null);
  assert.equal(invalidFfa.seats, 4);
  assert.equal(invalidFfa.depth, 2);
  assert.equal(invalidFfa.walkthroughs, true);

  const pinnacle = DeckLabVariantRules.parseTabletopLaunchParams("?preset=pinnacle&seats=2&mode=pin", 2);
  assert.equal(pinnacle.presetId, "pin");
  assert.equal(pinnacle.tabletopPresetId, "pinnacle");
  assert.equal(pinnacle.seats, 5);
  assert.equal(pinnacle.mode, "pin");

  const giant = DeckLabVariantRules.parseTabletopLaunchParams("?preset=three&mode=team", 1);
  assert.equal(giant.presetId, "3hg");
  assert.equal(giant.tabletopPresetId, "three");
  assert.equal(giant.seats, 6);
  assert.equal(giant.depth, 1);
  assert.equal(giant.mode, "team");
});

test("power/toughness calculation totals base stats, counters, and modifiers with trend", () => {
  assert.equal(DeckLabVariantRules.computeCardPowerToughness({ name: "Sol Ring" }), null);

  const buffed = DeckLabVariantRules.computeCardPowerToughness({
    basePower: 5,
    baseToughness: 5,
    counters: { "+1/+1": 3, Trample: 1 },
  });
  assert.deepEqual(buffed, {
    basePower: 5,
    baseToughness: 5,
    power: 8,
    toughness: 8,
    deltaPower: 3,
    deltaToughness: 3,
    trend: "up",
  });

  const debuffed = DeckLabVariantRules.computeCardPowerToughness({
    power: 6,
    toughness: 6,
    counters: { "-1/-1": 2 },
    powerMod: -2,
    toughnessMod: -2,
  });
  assert.deepEqual(debuffed, {
    basePower: 6,
    baseToughness: 6,
    power: 2,
    toughness: 2,
    deltaPower: -4,
    deltaToughness: -4,
    trend: "down",
  });

  const neutral = DeckLabVariantRules.computeCardPowerToughness({
    power: 1,
    toughness: 3,
    counters: { "+1/+1": 1, "-1/-1": 1 },
  });
  assert.equal(neutral?.power, 1);
  assert.equal(neutral?.toughness, 3);
  assert.equal(neutral?.trend, "neutral");
});

test("delegated actor formatting and command palette filtering follow shared vocabulary", () => {
  assert.equal(DeckLabVariantRules.formatDelegatedActor("Blair", "Alex"), "Blair for Alex");
  assert.equal(DeckLabVariantRules.formatDelegatedActor("  Mira ", " You "), "Mira for You");

  const commands = [
    { id: "m1", group: "Tabletop modes", label: "Pinnacle Ring" },
    { id: "m2", group: "Tabletop modes", label: "Commander Damage" },
    { id: "w1", group: "Workspace", label: "Return to workspace Home" },
  ];
  assert.equal(DeckLabVariantRules.filterTableCommands(commands, "").length, 3);
  assert.deepEqual(
    DeckLabVariantRules.filterTableCommands(commands, "pinnacle").map((c) => c.id),
    ["m1"]
  );
  assert.deepEqual(
    DeckLabVariantRules.filterTableCommands(commands, "WORKSPACE").map((c) => c.id),
    ["w1"]
  );
  assert.deepEqual(DeckLabVariantRules.filterTableCommands(commands, "nonexistent"), []);
});
