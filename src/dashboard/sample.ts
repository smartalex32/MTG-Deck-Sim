import type { TelemetryEvent, TelemetryEventType } from "../telemetry.ts";
import type { ForgeDiagnostic, GameStatus, MetricDistribution, SimulationSummary } from "../types.ts";

export interface SampleMatchupInsight {
  readonly handSize: { readonly threeOrMore: number; readonly twoOrFewer: number };
  readonly mulligan: { readonly keptSeven: number; readonly mullToSix: number };
  readonly playDraw: { readonly onPlay: number; readonly onDraw: number };
  readonly note: string;
}

export interface SampleMatchupRecord {
  readonly name: string;
  readonly archetype: string;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly drawn: number;
  readonly timedOut: number;
  readonly failed: number;
  readonly turns: MetricDistribution;
  readonly gamesWithTelemetry: number;
  readonly note: string;
  readonly insight: SampleMatchupInsight;
}

export const sampleMatchups: readonly SampleMatchupRecord[] = [
  {
    name: "Dimir Midrange",
    archetype: "Midrange",
    games: 125,
    wins: 57,
    losses: 65,
    drawn: 1,
    timedOut: 1,
    failed: 1,
    turns: { average: 8.2, p50: 8, p95: 12 },
    gamesWithTelemetry: 116,
    note: "Pressure fades after early removal.",
    insight: {
      handSize: { threeOrMore: 57, twoOrFewer: 31 },
      mulligan: { keptSeven: 51, mullToSix: 35 },
      playDraw: { onPlay: 52, onDraw: 41 },
      note: "Dimir's removal drains your hand; holding 3+ cards into turn 5 nearly doubles the sample win rate.",
    },
  },
  {
    name: "Mono-Red Aggro",
    archetype: "Aggro",
    games: 125,
    wins: 73,
    losses: 50,
    drawn: 1,
    timedOut: 1,
    failed: 0,
    turns: { average: 6.4, p50: 6, p95: 9 },
    gamesWithTelemetry: 118,
    note: "Early lifegain helps stabilize the board.",
    insight: {
      handSize: { threeOrMore: 72, twoOrFewer: 49 },
      mulligan: { keptSeven: 64, mullToSix: 47 },
      playDraw: { onPlay: 68, onDraw: 51 },
      note: "Racing works when landfall triggers and lifegain land before turn four.",
    },
  },
  {
    name: "Azorius Control",
    archetype: "Control",
    games: 125,
    wins: 64,
    losses: 57,
    drawn: 2,
    timedOut: 1,
    failed: 1,
    turns: { average: 8.9, p50: 9, p95: 13 },
    gamesWithTelemetry: 112,
    note: "The deck can rebuild after turn five.",
    insight: {
      handSize: { threeOrMore: 61, twoOrFewer: 38 },
      mulligan: { keptSeven: 58, mullToSix: 36 },
      playDraw: { onPlay: 56, onDraw: 49 },
      note: "Counter-heavy: hand size after turn five and mulligans drive the matchup swing.",
    },
  },
  {
    name: "Gruul Prowess",
    archetype: "Aggro",
    games: 125,
    wins: 65,
    losses: 57,
    drawn: 1,
    timedOut: 1,
    failed: 1,
    turns: { average: 6.9, p50: 7, p95: 10 },
    gamesWithTelemetry: 114,
    note: "Early blockers buy time for landfall triggers.",
    insight: {
      handSize: { threeOrMore: 66, twoOrFewer: 44 },
      mulligan: { keptSeven: 59, mullToSix: 41 },
      playDraw: { onPlay: 60, onDraw: 46 },
      note: "Early blockers stall prowess bursts long enough for midgame landfall turns to take over.",
    },
  },
] as const;

export const sampleResults = sampleMatchups.reduce(
  (total, matchup) => ({
    games: total.games + matchup.games,
    wins: total.wins + matchup.wins,
    decisive: total.decisive + matchup.wins + matchup.losses,
  }),
  { games: 0, wins: 0, decisive: 0 },
);

export interface SampleGameRecord {
  readonly gameNumber: number;
  readonly opponent: string;
  readonly status: GameStatus;
  readonly winner: "primary" | "opponent" | null;
  readonly turns: number | null;
  readonly elapsedMs: number;
  readonly mulliganTo: number;
  readonly onPlay: boolean;
  readonly failureReason: string | null;
  readonly hasTelemetry: boolean;
  readonly telemetryEventCount: number;
  readonly telemetryEventCounts: Partial<Record<TelemetryEventType, number>>;
  readonly cardScriptWarnings: readonly ForgeDiagnostic[];
  readonly timeline: readonly TelemetryEvent[];
}

const SAMPLE_TIDEBINDER_WARNING: ForgeDiagnostic = {
  code: "CARD_SCRIPT_MISSING_SVAR",
  severity: "warning",
  card: "Tishana's Tidebinder",
  message: "SVar 'TrigDB' not found in ability (Tishana's Tidebinder)",
};

const SAMPLE_CAVERN_WARNING: ForgeDiagnostic = {
  code: "CARD_SCRIPT_MISSING_SVAR",
  severity: "warning",
  card: "Cavern of Souls",
  message: "SVar 'ChosenType' not defined in Card (Cavern of Souls)",
};

function buildSampleTimeline(
  turns: number,
  winner: "primary" | "opponent" | null,
  status: GameStatus,
  mulliganTo: number,
  opponent: string,
): readonly TelemetryEvent[] {
  const events: TelemetryEvent[] = [];
  if (mulliganTo < 7) {
    events.push({
      turn: null,
      actor: "primary",
      type: "MULLIGAN",
      card: null,
      details: { handSize: mulliganTo },
    });
  }
  events.push(
    { turn: 1, actor: "primary", type: "TURN_STARTED", card: null, details: {} },
    { turn: 1, actor: "primary", type: "LAND_PLAYED", card: "Forest", details: {} },
    { turn: 1, actor: "primary", type: "SPELL_CAST", card: "Llanowar Elves", details: {} },
    { turn: 2, actor: "opponent", type: "TURN_STARTED", card: null, details: {} },
    {
      turn: 2,
      actor: "opponent",
      type: "LAND_PLAYED",
      card: opponent === "Mono-Red Aggro" || opponent === "Gruul Prowess" ? "Mountain" : "Island",
      details: {},
    },
    { turn: 3, actor: "primary", type: "TURN_STARTED", card: null, details: {} },
    { turn: 3, actor: "primary", type: "LAND_PLAYED", card: "Fabled Passage", details: {} },
    { turn: 3, actor: "primary", type: "ABILITY_ACTIVATED", card: "Fabled Passage", details: { target: "Forest" } },
    { turn: 3, actor: "primary", type: "SPELL_CAST", card: "Bristly Bill, Spine Sower", details: {} },
    { turn: 4, actor: "primary", type: "TURN_STARTED", card: null, details: {} },
    { turn: 4, actor: "primary", type: "COMBAT_DAMAGE", card: "Bristly Bill, Spine Sower", details: { amount: 4 } },
    { turn: 4, actor: "opponent", type: "LIFE_CHANGED", card: null, details: { from: 20, to: 16 } },
    { turn: 4, actor: null, type: "CARD_TO_GRAVEYARD", card: "Llanowar Elves", details: {} },
  );
  if (turns >= 5) {
    events.push(
      { turn: turns, actor: winner === "opponent" ? "opponent" : "primary", type: "TURN_STARTED", card: null, details: {} },
      {
        turn: turns,
        actor: winner === "opponent" ? "opponent" : "primary",
        type: "COMBAT_DAMAGE",
        card: winner === "primary" ? "Scythecat Cub" : opponent,
        details: { amount: status === "completed" ? 7 : 3 },
      },
      {
        turn: turns,
        actor: winner === "primary" ? "opponent" : "primary",
        type: "LIFE_CHANGED",
        card: null,
        details: { from: 7, to: status === "completed" ? 0 : 4 },
      },
    );
  }
  return events;
}

function countSampleEvents(timeline: readonly TelemetryEvent[], scale: number): {
  total: number;
  byType: Partial<Record<TelemetryEventType, number>>;
} {
  const byType: Partial<Record<TelemetryEventType, number>> = {};
  let total = 0;
  for (const event of timeline) {
    const inc = event.type === "MULLIGAN" ? 1 : scale;
    byType[event.type] = (byType[event.type] ?? 0) + inc;
    total += inc;
  }
  return { total, byType };
}

const SAMPLE_SPEC: readonly {
  opponentIdx: number;
  status: GameStatus;
  winner: "primary" | "opponent" | null;
  turns: number | null;
  mulliganTo: number;
  onPlay: boolean;
  warnings: readonly ForgeDiagnostic[];
  failureReason: string | null;
  elapsedMs: number;
}[] = [
  { opponentIdx: 0, status: "completed", winner: "primary", turns: 7, mulliganTo: 7, onPlay: true, warnings: [], failureReason: null, elapsedMs: 1420 },
  { opponentIdx: 1, status: "completed", winner: "primary", turns: 6, mulliganTo: 6, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1180 },
  { opponentIdx: 2, status: "completed", winner: "opponent", turns: 10, mulliganTo: 7, onPlay: true, warnings: [SAMPLE_TIDEBINDER_WARNING], failureReason: null, elapsedMs: 1960 },
  { opponentIdx: 3, status: "completed", winner: "primary", turns: 7, mulliganTo: 7, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1310 },
  { opponentIdx: 0, status: "completed", winner: "opponent", turns: 9, mulliganTo: 6, onPlay: true, warnings: [SAMPLE_TIDEBINDER_WARNING], failureReason: null, elapsedMs: 1740 },
  { opponentIdx: 1, status: "completed", winner: "primary", turns: 5, mulliganTo: 7, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1040 },
  { opponentIdx: 2, status: "draw", winner: null, turns: 12, mulliganTo: 7, onPlay: true, warnings: [], failureReason: null, elapsedMs: 2450 },
  { opponentIdx: 3, status: "completed", winner: "primary", turns: 6, mulliganTo: 7, onPlay: false, warnings: [SAMPLE_CAVERN_WARNING], failureReason: null, elapsedMs: 1290 },
  { opponentIdx: 0, status: "completed", winner: "opponent", turns: 8, mulliganTo: 7, onPlay: true, warnings: [], failureReason: null, elapsedMs: 1620 },
  { opponentIdx: 1, status: "completed", winner: "primary", turns: 6, mulliganTo: 6, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1210 },
  { opponentIdx: 2, status: "completed", winner: "primary", turns: 9, mulliganTo: 6, onPlay: true, warnings: [SAMPLE_CAVERN_WARNING], failureReason: null, elapsedMs: 1890 },
  { opponentIdx: 3, status: "timed_out", winner: null, turns: null, mulliganTo: 7, onPlay: false, warnings: [], failureReason: "host timeout", elapsedMs: 75000 },
  { opponentIdx: 0, status: "completed", winner: "primary", turns: 7, mulliganTo: 7, onPlay: true, warnings: [SAMPLE_TIDEBINDER_WARNING], failureReason: null, elapsedMs: 1480 },
  { opponentIdx: 1, status: "completed", winner: "opponent", turns: 5, mulliganTo: 6, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1120 },
  { opponentIdx: 2, status: "completed", winner: "primary", turns: 11, mulliganTo: 7, onPlay: true, warnings: [], failureReason: null, elapsedMs: 2210 },
  { opponentIdx: 3, status: "completed", winner: "opponent", turns: 7, mulliganTo: 7, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1450 },
  { opponentIdx: 0, status: "completed", winner: "primary", turns: 7, mulliganTo: 7, onPlay: true, warnings: [], failureReason: null, elapsedMs: 1410 },
  { opponentIdx: 1, status: "failed", winner: null, turns: null, mulliganTo: 7, onPlay: false, warnings: [SAMPLE_CAVERN_WARNING], failureReason: "forge exited with code 1", elapsedMs: 890 },
  { opponentIdx: 2, status: "completed", winner: "opponent", turns: 9, mulliganTo: 6, onPlay: true, warnings: [], failureReason: null, elapsedMs: 1840 },
  { opponentIdx: 3, status: "completed", winner: "primary", turns: 6, mulliganTo: 7, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1260 },
  { opponentIdx: 0, status: "completed", winner: "opponent", turns: 8, mulliganTo: 7, onPlay: true, warnings: [SAMPLE_TIDEBINDER_WARNING], failureReason: null, elapsedMs: 1690 },
  { opponentIdx: 1, status: "completed", winner: "primary", turns: 6, mulliganTo: 7, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1190 },
  { opponentIdx: 2, status: "completed", winner: "primary", turns: 8, mulliganTo: 7, onPlay: true, warnings: [], failureReason: null, elapsedMs: 1710 },
  { opponentIdx: 3, status: "completed", winner: "primary", turns: 7, mulliganTo: 6, onPlay: false, warnings: [], failureReason: null, elapsedMs: 1380 },
];

export const sampleGames: readonly SampleGameRecord[] = SAMPLE_SPEC.map((spec, index) => {
  const opponent = sampleMatchups[spec.opponentIdx].name;
  const hasTelemetry = spec.status !== "failed";
  const timeline = hasTelemetry
    ? buildSampleTimeline(spec.turns ?? 5, spec.winner, spec.status, spec.mulliganTo, opponent)
    : [];
  const counted = countSampleEvents(timeline, 6 + (index % 4));
  return {
    gameNumber: index + 1,
    opponent,
    status: spec.status,
    winner: spec.winner,
    turns: spec.turns,
    elapsedMs: spec.elapsedMs,
    mulliganTo: spec.mulliganTo,
    onPlay: spec.onPlay,
    failureReason: spec.failureReason,
    hasTelemetry,
    telemetryEventCount: counted.total,
    telemetryEventCounts: counted.byType,
    cardScriptWarnings: spec.warnings,
    timeline,
  };
});

export const sampleSummary: SimulationSummary = (() => {
  const requestedGames = sampleMatchups.reduce((s, m) => s + m.games, 0);
  const primaryWins = sampleMatchups.reduce((s, m) => s + m.wins, 0);
  const opponentWins = sampleMatchups.reduce((s, m) => s + m.losses, 0);
  const completedGames = primaryWins + opponentWins;
  const drawnGames = sampleMatchups.reduce((s, m) => s + m.drawn, 0);
  const timedOutGames = sampleMatchups.reduce((s, m) => s + m.timedOut, 0);
  const failedGames = sampleMatchups.reduce((s, m) => s + m.failed, 0);
  const gamesWithTelemetry = sampleMatchups.reduce((s, m) => s + m.gamesWithTelemetry, 0);
  const byType: Record<TelemetryEventType, number> = {
    TURN_STARTED: 3810,
    MULLIGAN: 194,
    LAND_PLAYED: 3420,
    SPELL_CAST: 4150,
    ABILITY_ACTIVATED: 2680,
    COMBAT_DAMAGE: 1920,
    LIFE_CHANGED: 2340,
    CARD_TO_GRAVEYARD: 2180,
  };
  const eventCount = Object.values(byType).reduce((sum, n) => sum + n, 0);
  return {
    requestedGames,
    completedGames,
    drawnGames,
    timedOutGames,
    failedGames,
    primaryWins,
    opponentWins,
    completionRate: Number((completedGames / requestedGames).toFixed(4)),
    primaryWinRate: Number((primaryWins / completedGames).toFixed(4)),
    elapsedMs: { average: 1520, p50: 1410, p95: 2390 },
    turns: { average: 7.6, p50: 7, p95: 11 },
    telemetry: {
      gamesWithTelemetry,
      eventCount,
      byType,
    },
    diagnostics: {
      count: 7,
      cardScriptWarningCount: 7,
      affectedCards: ["Cavern of Souls", "Tishana's Tidebinder"],
    },
  };
})();

export function readFixtureDeck(contents: string) {
  const main: { quantity: number; name: string }[] = [];
  const sideboard: typeof main = [];
  let section: typeof main | undefined;
  for (const line of contents.split(/\r?\n/)) {
    const value = line.trim();
    if (value.startsWith("[")) {
      section = value === "[Main]" ? main : value === "[Sideboard]" ? sideboard : undefined;
      continue;
    }
    const entry = /^(\d+)\s+(.+)$/.exec(value);
    if (section && entry) section.push({ quantity: Number(entry[1]), name: entry[2] });
  }
  return { main, sideboard };
}
