import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import { acceptDeckImport, reviewPastedDecklist } from "../src/decks/import.ts";
import {
  LOBBY_TAGLINE, canStartGame, createLobby, currentInvitation, describeSeatRelations, effectiveRules, isEditedPreset,
  isPreviewPlaceholder, organizerCount, previewInvitationCode, previewQrCells, previewRecoveryCode, recoveryDisplay,
  reduceLobby, seatRelations, seatStatus, seatStatusLabel, teamGroups, type LobbyAction, type LobbyState,
} from "../src/workspace/lobby.ts";
import { PRESETS } from "../src/workspace/variant-rules.ts";

const T0 = "2026-01-01T00:00:00.000Z";
const run = (s: LobbyState, ...a: LobbyAction[]) => a.reduce(reduceLobby, s);
const good = acceptDeckImport(reviewPastedDecklist("Commander\n1 Thrasios, Triton Hero\nMainboard\n1 Sol Ring\n3 Forest (M21) 272", fixtureCatalog), fixtureCatalog, { id: "d1", name: "Good", now: T0 });
const bad = acceptDeckImport(reviewPastedDecklist("Commander\n1 Thrasios, Triton Hero\nMainboard\n1 Totally Not A Card", fixtureCatalog), fixtureCatalog, { id: "d2", name: "Bad", now: T0 });

test("presets reflect shared variant rules, including 3HG as two teams of three", () => {
  const rules = (id: "ffa" | "2hg" | "3hg" | "pin") => effectiveRules(createLobby(id));
  assert.deepEqual(rules("ffa"), { life: 40, poison: 10, commanderDamage: 21 });
  assert.deepEqual(rules("2hg"), { life: 60, poison: 15, commanderDamage: 21 });
  assert.deepEqual(rules("3hg"), { life: 60, poison: 20, commanderDamage: 21 });
  assert.deepEqual(rules("pin"), { life: 40, poison: 10, commanderDamage: 21 });
  assert.equal(createLobby("2hg").seats.length, 4);
  assert.equal(createLobby("3hg").seats.length, 6);
  assert.equal(createLobby("pin").seats.length, 5);
  assert.deepEqual(teamGroups("3hg"), [[0, 1, 2], [3, 4, 5]]);
  assert.deepEqual(teamGroups("2hg"), [[0, 1], [2, 3]]);
  assert.deepEqual(teamGroups("ffa"), []);
});

test("relationships: Pinnacle neighbors vs opponents, team presets teammates vs opposing team", () => {
  assert.deepEqual(seatRelations("pin", 5, 0), ["self", "neighbor", "opponent", "opponent", "neighbor"]);
  assert.deepEqual(seatRelations("3hg", 6, 1), ["teammate", "self", "teammate", "opposing", "opposing", "opposing"]);
  assert.deepEqual(seatRelations("2hg", 4, 3), ["opposing", "opposing", "teammate", "self"]);
  assert.match(describeSeatRelations(reduceLobby(createLobby("pin"), { type: "selectSeat", seat: 2 })), /Neighbors .* Opponents/);
});

test("editing life, poison or commander damage raises Edited preset and reverting clears it", () => {
  let s = createLobby("3hg");
  assert.equal(isEditedPreset(s), false);
  s = run(s, { type: "setRule", field: "life", value: 70 });
  assert.equal(isEditedPreset(s), true);
  assert.equal(effectiveRules(s).life, 70);
  s = run(s, { type: "setRule", field: "life", value: PRESETS["3hg"].life });
  assert.equal(isEditedPreset(s), false);
  assert.equal(isEditedPreset(run(s, { type: "setRule", field: "poison", value: 5 })), true);
  assert.equal(isEditedPreset(run(s, { type: "setRule", field: "commanderDamage", value: 15 })), true);
  assert.equal(isEditedPreset(run(s, { type: "setRule", field: "poison", value: 5 }, { type: "resetPreset" })), false);
  assert.equal(isEditedPreset(run(s, { type: "setRule", field: "poison", value: 5 }, { type: "setPreset", presetId: "ffa" })), false);
});

test("readiness: Not ready → Ready → Stale → Unready & re-capture", () => {
  let s = createLobby("ffa");
  assert.equal(seatStatus(s.seats[0]), "not_ready");
  s = run(s, { type: "readyYou", draft: good, catalog: fixtureCatalog, revision: 2, now: T0 });
  assert.equal(seatStatusLabel(s.seats[0]), "Ready (Game deck copy, r2)");
  assert.equal(s.seats[0].copy?.sourceDraftId, "d1");
  assert.ok(Object.isFrozen(s.seats[0].copy));
  s = run(s, { type: "advanceRevision", seat: 0 });
  assert.equal(seatStatus(s.seats[0]), "stale");
  s = run(s, { type: "unready", seat: 0 });
  assert.equal(seatStatus(s.seats[0]), "not_ready");
  assert.equal(s.seats[0].copy, null);
  s = run(s, { type: "readyYou", draft: good, catalog: fixtureCatalog, revision: 3, now: T0 });
  assert.equal(seatStatusLabel(s.seats[0]), "Ready (Game deck copy, r3)");
});

test("You seat refuses readiness with blockers and Start game needs every seat ready", () => {
  let s = run(createLobby("ffa"), { type: "readyYou", draft: bad, catalog: fixtureCatalog, revision: 1 });
  assert.equal(seatStatus(s.seats[0]), "not_ready");
  assert.equal(s.seats[0].copy, null);
  assert.ok(s.seats[0].blockers.length > 0);
  s = run(s, { type: "readyYou", draft: good, catalog: fixtureCatalog, revision: 1, now: T0 });
  assert.deepEqual(s.seats[0].blockers, []);
  assert.equal(canStartGame(s), false);
  s = run(s, { type: "seatGuest", seat: 3 });
  for (const i of [1, 2, 3]) s = run(s, { type: "readyGuest", seat: i });
  assert.equal(canStartGame(s), true);
  assert.equal(canStartGame(run(s, { type: "advanceRevision", seat: 2 })), false);
});

test("Organizer handoff always retains exactly one Organizer", () => {
  let s = createLobby("ffa");
  assert.equal(organizerCount(s), 1);
  s = run(s, { type: "removeParticipant", seat: 0 });
  assert.equal(s.seats[0].kind, "you");
  s = run(s, { type: "handoffOrganizer", seat: 1 });
  assert.equal(s.organizerSeat, 1);
  assert.equal(organizerCount(s), 1);
  s = run(s, { type: "handoffOrganizer", seat: 3 }); // open seat: refused
  assert.equal(s.organizerSeat, 1);
  s = run(s, { type: "removeParticipant", seat: 1 }); // organizer: refused
  assert.equal(s.seats[1].kind, "guest");
  s = run(s, { type: "removeParticipant", seat: 2 });
  assert.equal(s.seats[2].kind, "open");
  assert.equal(organizerCount(s), 1);
});

test("invitations never claim occupied seats; regeneration invalidates and lock blocks joining", () => {
  let s = createLobby("ffa");
  const code = currentInvitation(s);
  s = run(s, { type: "guestPaste", text: `Join us! https://example.invalid/j?x=1#${code} (hint)` });
  assert.equal(s.guest.step, "seat");
  s = run(s, { type: "guestPickSeat", seat: 1 });
  assert.equal(s.guest.seatIndex, null);
  s = run(s, { type: "guestPickSeat", seat: 3 }, { type: "guestCaptureDeck" }, { type: "guestReady" });
  assert.equal(s.seats[3].kind, "guest");
  assert.equal(seatStatus(s.seats[3]), "ready");
  const regen = run(createLobby("ffa"), { type: "regenerateInvitation" }, { type: "guestPaste", text: code });
  assert.equal(regen.guest.step, "join");
  assert.ok(regen.guest.error);
  assert.ok(run(createLobby("ffa"), { type: "toggleJoinLock" }, { type: "guestPaste", text: code }).guest.error);
});

test("recovery link is hidden until revealed and separate from the invitation", () => {
  let s = createLobby("ffa");
  assert.ok(!recoveryDisplay(s).includes("PREVIEW"));
  s = run(s, { type: "revealRecovery" });
  assert.equal(recoveryDisplay(s), previewRecoveryCode(1));
  assert.notEqual(recoveryDisplay(s), currentInvitation(s));
  assert.equal(recoveryDisplay(run(s, { type: "hideRecovery" })).includes("PREVIEW"), false);
  assert.equal(run(s, { type: "regenerateRecovery" }).recoveryRevealed, false);
});

test("preview placeholders are never real URLs and the lobby carries no network surface", () => {
  for (const v of [1, 2, 99]) {
    for (const code of [previewInvitationCode(v), previewRecoveryCode(v)]) {
      assert.ok(isPreviewPlaceholder(code));
      assert.ok(!/^[a-z]+:/i.test(code) && !code.includes("/") && !code.includes("."));
    }
  }
  assert.ok(!isPreviewPlaceholder("https://decklab.example/join/abc"));
  const cells = previewQrCells("PREVIEW-SEAT-0001");
  assert.equal(cells.length, 11);
  assert.notDeepEqual(cells, previewQrCells("PREVIEW-SEAT-0002"));
  assert.equal(LOBBY_TAGLINE, "Private lobby · invite-only · no public matchmaking");
});
