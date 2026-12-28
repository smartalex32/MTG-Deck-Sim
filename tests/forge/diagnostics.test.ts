import test from "node:test";
import assert from "node:assert/strict";
import { parseForgeDiagnostics } from "../../src/forge/diagnostics.ts";

test("extracts known card-script warnings from Forge output", () => {
  assert.deepEqual(parseForgeDiagnostics([
    "SVar 'Any' not found in ability, fallback to Card (We Say Thee Nay!). Ability is (...)",
    "SVar 'Any' not defined in Card (We Say Thee Nay!)",
    "ordinary engine output",
  ].join("\n")), [
    { code: "CARD_SCRIPT_MISSING_SVAR", severity: "warning", card: "We Say Thee Nay!", message: "SVar 'Any' not found in ability, fallback to Card (We Say Thee Nay!). Ability is (...)" },
    { code: "CARD_SCRIPT_MISSING_SVAR", severity: "warning", card: "We Say Thee Nay!", message: "SVar 'Any' not defined in Card (We Say Thee Nay!)" },
  ]);
});
