import test from "node:test";
import assert from "node:assert/strict";
import { normalizeForgeLog } from "../../src/forge/telemetry.ts";

test("normalizes stable Forge full-log events", () => {
  assert.deepEqual(normalizeForgeLog([
    "Mulligan: Ai(1)-Primary has kept a hand of 7 cards",
    "Turn: Turn 3 (Ai(1)-Primary)",
    "Land: Ai(1)-Primary played Forest (38)",
    "Add To Stack: Ai(1)-Primary cast Llanowar Elves",
    "Life: Life: Ai(2)-Opponent 20 > 19",
    "Zone Change: Llanowar Elves (3) was put into Graveyard from Battlefield.",
  ].join("\n")), [
    { turn: null, actor: "primary", type: "MULLIGAN", card: null, details: { handSize: 7 } },
    { turn: 3, actor: "primary", type: "TURN_STARTED", card: null, details: {} },
    { turn: 3, actor: "primary", type: "LAND_PLAYED", card: "Forest", details: {} },
    { turn: 3, actor: "primary", type: "SPELL_CAST", card: "Llanowar Elves", details: {} },
    { turn: 3, actor: "opponent", type: "LIFE_CHANGED", card: null, details: { from: 20, to: 19 } },
    { turn: 3, actor: null, type: "CARD_TO_GRAVEYARD", card: "Llanowar Elves", details: {} },
  ]);
});
