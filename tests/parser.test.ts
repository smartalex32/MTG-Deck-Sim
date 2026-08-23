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

test("reports a nonzero exit without a result as a failure", () => {
  assert.deepEqual(parseForgeOutput("", 1), {
    status: "failed", winner: null, turns: null, failureReason: "forge exited with code 1",
  });
});
