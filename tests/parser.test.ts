import test from "node:test";
import assert from "node:assert/strict";
import { parseForgeOutput } from "../src/parser.ts";

test("parses a primary-player win and turn count", () => {
  assert.deepEqual(parseForgeOutput("Player 1 has won\nTurns: 8\n", 0), {
    status: "completed", winner: "primary", turns: 8, failureReason: null,
  });
});

test("parses an opponent win", () => {
  assert.deepEqual(parseForgeOutput("Player 2 wins\n", 0), {
    status: "completed", winner: "opponent", turns: null, failureReason: null,
  });
});

test("parses Forge's AI result format", () => {
  assert.deepEqual(parseForgeOutput("Game Result: Ai(2)-Chandra has won!\nGame Outcome: Turn 9", 0), {
    status: "completed", winner: "opponent", turns: 9, failureReason: null,
  });
});

test("preserves draws without inventing a winner", () => {
  assert.deepEqual(parseForgeOutput("The game is a draw\nTurn count: 12", 0), {
    status: "draw", winner: null, turns: 12, failureReason: null,
  });
});

test("does not mistake a card-draw event for a drawn game", () => {
  assert.deepEqual(parseForgeOutput("Ai(1)-Primary draws a card\nGame Result: Game 1 ended in 300 ms. Ai(2)-Opponent has won!", 0), {
    status: "completed", winner: "opponent", turns: null, failureReason: null,
  });
});

test("uses Forge's terminal outcome turn when full logs contain earlier turns", () => {
  assert.deepEqual(parseForgeOutput("Turn 1\nTurn 2\nGame Outcome: Turn 7\nAi(1)-Primary has won!", 0), {
    status: "completed", winner: "primary", turns: 7, failureReason: null,
  });
});

test("reports a nonzero exit without a result as a failure", () => {
  assert.deepEqual(parseForgeOutput("", 1), {
    status: "failed", winner: null, turns: null, failureReason: "forge exited with code 1",
  });
});

test("classifies Forge deck-load failures", () => {
  assert.deepEqual(parseForgeOutput("Could not load deck - primary.dck, match cannot start", 0), {
    status: "failed", winner: null, turns: null, failureReason: "invalid or unreadable deck",
  });
});
