import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Diagnostics are a Node-only script outside the application.
import { parseCombat, summarize } from "../../scripts/script-combat.mjs";

const start = [
  "Turn: Turn 1 (Ai(1)-One)",
  "Add To Stack: Ai(1)-One cast Scout, First of Many",
  "Resolve Stack: Scout, First of Many - Creature 3 / 2",
  "Phase: Ai(1)-One's Declare Attackers Step",
  "Turn: Turn 2 (Ai(2)-Two)",
  "Add To Stack: Ai(2)-Two cast Guard",
  "Resolve Stack: Guard - Creature 2 / 3",
  "Phase: Ai(2)-Two's Declare Attackers Step",
  "Turn: Turn 5 (Ai(1)-One)",
  "Phase: Ai(1)-One's Declare Attackers Step",
];
test("combat logs keep comma names, lazy IDs, multiple defenders and combat casualties", () => {
  const rows = parseCombat(
    [
      ...start,
      "Combat: Ai(1)-One assigned Scout, First of Many (19) to attack Ai(2)-Two.",
      "Combat: Ai(2)-Two assigned Guard (1) to block Scout, First of Many (19).",
      "Phase: Ai(1)-One's Combat Damage Step",
      "Zone Change: Guard (1) was put into Graveyard from Battlefield.",
      "Phase: Ai(1)-One's End of Combat Step",
      "Turn: Turn 6 (Ai(2)-Two)",
      "Phase: Ai(2)-Two's Declare Attackers Step",
    ].join("\n"),
    () => undefined,
  );
  assert.equal(rows[0].board[0][0].eligible, false);
  assert.equal(rows[2].attacks[0].name, "Scout, First of Many");
  assert.equal(rows[2].attacks[0].to, 1);
  assert.deepEqual(rows[3].board[1], []);
  assert.equal(summarize(rows).all.blocked, 1);
  assert.equal(summarize(rows).all.deaths, 1);
});

test("fixed tokens get independent IDs and unknown entrants exclude only inferred metrics", () => {
  const rows = parseCombat(
    [
      ...start.slice(0, 3),
      "Add To Stack: Ai(1)-One triggered Scout, First of Many",
      "Resolve Stack: When this enters, create two 1/1 white Bird creature tokens with flying.",
      ...start.slice(3),
      "Combat: Ai(1)-One assigned Bird Token (14) and Bird Token (15) to attack Ai(3)-Three.",
      "Ai(1)-One assigned Mystery (16) to attack Ai(4)-Four.",
      "Phase: Ai(1)-One's Combat Damage Step",
      "Damage: Bird Token (14) deals 1 combat damage to Ai(3)-Three.",
      "Damage: Mystery (16) deals 2 combat damage to Ai(4)-Four.",
    ].join("\n"),
    () => undefined,
  );
  assert.equal(rows[0].board[0].length, 3);
  assert.equal(rows[2].board[0], null);
  assert.equal(rows[2].attacks.length, 3);
  assert.equal(summarize(rows).all.damage, 3);
  assert.equal(summarize(rows).all.known, 2);
});
