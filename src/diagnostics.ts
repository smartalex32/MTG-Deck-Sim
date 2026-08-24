import type { ForgeDiagnostic } from "./types.ts";

/** Extracts known engine-coverage warnings without treating arbitrary stderr as a game failure. */
export function parseForgeDiagnostics(output: string): readonly ForgeDiagnostic[] {
  const diagnostics: ForgeDiagnostic[] = [];
  for (const line of output.replace(/\r\n/g, "\n").split("\n")) {
    const missingSVar = /^SVar '(.+?)' (not found in ability|not defined in Card).*?\((.+?)\)/.exec(line);
    if (missingSVar) {
      diagnostics.push({
        code: "CARD_SCRIPT_MISSING_SVAR",
        severity: "warning",
        card: missingSVar[3],
        message: line,
      });
    }
  }
  return diagnostics;
}
