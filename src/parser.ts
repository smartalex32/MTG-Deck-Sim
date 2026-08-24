import type { GameStatus } from "./types.ts";

export interface ParsedForgeOutput {
  readonly status: GameStatus;
  readonly winner: "primary" | "opponent" | null;
  readonly turns: number | null;
  readonly failureReason: string | null;
}

export interface ParsedBatchGame {
  readonly gameNumber: number;
  readonly output: string;
  readonly elapsedMs: number;
  readonly parsed: ParsedForgeOutput;
}

/** Splits Forge's stable native-batch terminal records into game-scoped output. */
export function splitForgeBatchOutput(stdout: string): readonly ParsedBatchGame[] {
  const text = stdout.replace(/\r\n/g, "\n");
  const marker = /^Game Result: Game (\d+) ended in (\d+) ms\..*$/gm;
  const games: ParsedBatchGame[] = [];
  let start = 0;
  for (const match of text.matchAll(marker)) {
    const end = match.index! + match[0].length;
    const output = text.slice(start, end);
    games.push({
      gameNumber: Number(match[1]),
      output,
      elapsedMs: Number(match[2]),
      parsed: parseForgeOutput(output, 0),
    });
    start = end;
  }
  return games;
}

/**
 * Parses only stable, documented result shapes. Unrecognized output remains a
 * failure so that Phase 0 records a parser gap instead of inventing outcomes.
 */
export function parseForgeOutput(stdout: string, exitCode: number | null): ParsedForgeOutput {
  const text = stdout.replace(/\r\n/g, "\n");
  const turns = findTurns(text);

  if (/\b(?:could not load deck|no deck found)\b/i.test(text)) {
    return { status: "failed", winner: null, turns, failureReason: "invalid or unreadable deck" };
  }

  if (/^(?:the game is a draw|the match is a draw|game result: game \d+ ended in a draw!|stopping slow match as draw)$/im.test(text)) {
    return { status: "draw", winner: null, turns, failureReason: null };
  }

  const playerWinner = /\bplayer\s+([12])\s+(?:wins|won|has won)\b/i.exec(text);
  if (playerWinner) {
    return {
      status: "completed",
      winner: playerWinner[1] === "1" ? "primary" : "opponent",
      turns,
      failureReason: null,
    };
  }

  const aiWinner = /\bai\(([12])\).*?\bhas won\b/i.exec(text);
  if (aiWinner) {
    return {
      status: "completed",
      winner: aiWinner[1] === "1" ? "primary" : "opponent",
      turns,
      failureReason: null,
    };
  }

  if (exitCode !== 0) {
    return { status: "failed", winner: null, turns, failureReason: `forge exited with code ${exitCode}` };
  }

  return { status: "failed", winner: null, turns, failureReason: "winner not found in Forge output" };
}

function findTurns(text: string): number | null {
  const outcomeTurns = [...text.matchAll(/\bgame outcome:\s*turn\s+(\d+)\b/gi)];
  if (outcomeTurns.length > 0) return Number(outcomeTurns.at(-1)![1]);

  const turns = [...text.matchAll(/\b(?:turns?|turn count)\s*[:=]?\s*(\d+)\b/gi)];
  return turns.length > 0 ? Number(turns.at(-1)![1]) : null;
}
