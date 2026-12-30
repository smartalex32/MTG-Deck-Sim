// Finished matchup runs, kept per deck in this browser.
import type { Simulator } from "./sim.ts";
import type { ScriptSummary } from "./scriptMatch.ts";
import { lossInsights } from "../../sim/insights.ts";
import { percent } from "../../format.ts";
import { outcomeTotals, wilson, type MatchSummary, type Metric, type OutcomeTotals, type Problem } from "../../game/simulate.ts";

// Bump by hand when a release changes how games play or how results are counted.
export const SIMULATOR_VERSION = 8;

export type Mode = "duel" | "pod";
export interface Match { readonly engine?: Simulator; readonly fallback?: boolean; readonly opponents: readonly { readonly id: string; readonly name: string }[]; readonly result: ScriptSummary | null }
export interface Run {
  /** Absent on earlier results, distinct from the deck edit timestamp. */
  readonly simulatorVersion?: number;
  readonly engine?: Simulator;
  readonly partial?: readonly string[];
  readonly separate?: boolean;
  readonly id: string;
  readonly at: string;
  /** updatedAt of the deck that played. */
  readonly version: string | null;
  readonly mode: Mode;
  /** Games asked for in each match. */
  readonly games: number;
  /** Your deck is always deck 0 of a result. */
  readonly matches: readonly Match[];
}

export const engineOf = (run: Run): Simulator => run.engine ?? "table";
export const evenRate = (mode: Mode) => mode === "pod" ? 0.25 : 0.5;
export function simulatorLabel(run: Run) {
  const name = engineOf(run) === "script" ? "Simulator" : "Basic simulator";
  return run.simulatorVersion === SIMULATOR_VERSION ? name : name + " (older version)";
}
export const finished = (result: MatchSummary) => Math.max(0, result.games - (result.unfinished ?? 0));

/** A failed opponent can switch simulators halfway through a list. Keep the
 * two sets independent, including their averages and loss breakdowns. */
export function splitRuns(run: Run): Run[] {
  const played = run.matches.filter(match => match.result?.games);
  const engines = new Set(played.map(m => m.engine ?? engineOf(run)));
  return [...engines].map(engine => ({
    ...run, id: run.id + "-" + engine, engine, separate: engines.size > 1,
    partial: engine === "script" ? run.partial : undefined,
    matches: played.filter(m => (m.engine ?? engineOf(run)) === engine),
  }));
}

export function comparableRuns(run: Run, other: Run) {
  return other.id !== run.id && other.mode === run.mode && other.simulatorVersion === run.simulatorVersion && engineOf(other) === engineOf(run) &&
    other.matches.some(m => m.result && finished(m.result) && run.matches.some(n => n.result && finished(n.result) && matchKey(n) === matchKey(m)));
}

const KEY = "decklab.matchups.v1";
const KEEP = 20;
type Store = Record<string, readonly Run[]>;
const read = (): Store => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Store; } catch { return {}; } };

export const runsOf = (deckId: string): readonly Run[] => (read()[deckId] ?? []).map(run => ({ ...run, engine: engineOf(run) }));
/** False when the browser could not keep them. */
export function saveRuns(deckId: string, runs: readonly Run[]): boolean {
  const store = read();
  if (runs.length) store[deckId] = runs.slice(0, KEEP);
  else delete store[deckId];
  try { localStorage.setItem(KEY, JSON.stringify(store)); return true; } catch { return false; }
}

export interface Rate { readonly games: number; readonly rate: number; readonly low: number; readonly high: number }
export function rateOf(wins: number, games: number): Rate {
  const [low, high] = wilson(wins, games);
  return { games, rate: games ? wins / games : 0, low, high };
}
/**
 * The average over the matchups. Each counts the same, however many of its games were played,
 * so a run that was stopped halfway still compares fairly with a full one.
 */
export function overall(run: Run): Rate {
  const played = run.matches.flatMap(({ result }) => (result && finished(result) ? [{ wins: result.decks[0].wins, games: finished(result) }] : []));
  if (!played.length) return rateOf(0, 0);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const rate = mean(played.map(({ wins, games }) => wins / games));
  // The range is that of one matchup with as many games as this average is worth. Smoothing keeps clean sweeps finite.
  const smooth = played.map(({ wins, games }) => ({ share: (wins + 1) / (games + 2), games }));
  const middle = mean(smooth.map(({ share }) => share));
  const variance = mean(smooth.map(({ share, games }) => (share * (1 - share)) / games)) / played.length;
  const worth = (middle * (1 - middle)) / variance;
  const [low, high] = wilson(rate * worth, worth);
  return { games: played.reduce((sum, match) => sum + match.games, 0), rate, low, high };
}
/**
 * What to change first, when the mana let the deck down often enough to matter. The limits sit above
 * what a sound deck shows by chance.
 */
export function takeaway(run: Run): string | null {
  const played = run.matches.flatMap(({ result }) => (result && finished(result) ? [result] : []));
  const games = played.reduce((sum, result) => sum + finished(result), 0);
  if (games < 20) return null;
  const share = (key: "manaScrew" | "colorScrew" | "flood") => played.reduce((sum, result) => sum + result.decks[0][key] * finished(result), 0) / games;
  const [worst] = [
    { rate: share("manaScrew"), limit: 0.2, text: "Short on lands", fix: "More lands or cheap ramp should help." },
    { rate: engineOf(run) === "script" ? 0 : share("colorScrew"), limit: 0.2, text: "Missing a color", fix: "More lands of the right colors should help." },
    { rate: share("flood"), limit: 0.15, text: "Drew too many lands", fix: "Fewer lands or more card draw should help." },
  ].filter(({ rate, limit }) => rate >= limit).sort((a, b) => b.rate / b.limit - a.rate / a.limit);
  return worst ? `${worst.text} in ${percent(worst.rate)} of games. ${worst.fix}` : null;
}
export const matchKey = (match: Match) => match.opponents.map((deck) => deck.id).sort().join("+");

function addOutcome(total: OutcomeTotals, part: OutcomeTotals) {
  total.games += part.games;
  total.clear += part.clear;
  for (const key of Object.keys(total.problems) as Problem[]) total.problems[key] += part.problems[key];
  for (const key of Object.keys(total.metrics) as Metric[]) {
    total.metrics[key].sum += part.metrics[key].sum;
    total.metrics[key].count += part.metrics[key].count;
  }
  for (const [name, count] of Object.entries(part.stuckCards)) total.stuckCards[name] = (total.stuckCards[name] ?? 0) + count;
}

export const MIN_OUTCOMES = 10;
/** A problem has to be this much more common in losses to count as a reason. */
const MARGIN = 0.03;

/** Splits what went wrong into problems that go with losing, strongest first, and those that turn up in wins as often.
 * Without enough wins to compare, every problem counts. Null when there are too few losses. */
export function reasons(won: OutcomeTotals, lost: OutcomeTotals): { why: Problem[]; also: Problem[] } | null {
  if (lost.games < MIN_OUTCOMES) return null;
  const inLosses = (key: Problem) => lost.problems[key] / lost.games;
  const extra = (key: Problem) => inLosses(key) - (won.games < MIN_OUTCOMES ? 0 : won.problems[key] / won.games);
  const seen = (Object.keys(lost.problems) as Problem[]).filter((key) => lost.problems[key]);
  return {
    why: seen.filter((key) => extra(key) >= MARGIN).sort((a, b) => extra(b) - extra(a)),
    also: seen.filter((key) => extra(key) < MARGIN).sort((a, b) => inLosses(b) - inLosses(a)),
  };
}

/** Report the observed win rate only for frequent, measurable problems.
 * The win/loss counts already exclude draws and games that never finished. */
export function podReasons(won: OutcomeTotals, lost: OutcomeTotals) {
  if (lost.games < MIN_OUTCOMES) return null;
  return lossInsights({ won, lost, baselineWinRate: evenRate("pod") })
    .filter(row => row.problem !== "color" && row.problem !== "stuck" &&
      row.games >= MIN_OUTCOMES && row.shortfall > 0);
}

/** Pool actual games for each deck, including repeat opponents in different pods.
 * Keep the tested seat separate when a player chooses a mirror match. */
export function insights(run: Run, mine: { id: string; name: string }) {
  const decks = new Map<string, { name: string; won: OutcomeTotals; lost: OutcomeTotals }>();
  for (const { opponents, result } of run.matches) {
    if (!result?.games) continue;
    [mine, ...opponents].forEach(({ id, name }, seat) => {
      const outcomes = result.decks[seat]?.outcomes;
      if (!outcomes) return;
      const key = seat === 0 ? "mine" : "vs-" + id;
      const deck = decks.get(key) ?? { name, won: outcomeTotals(), lost: outcomeTotals() };
      addOutcome(deck.won, outcomes.won);
      addOutcome(deck.lost, outcomes.lost);
      decks.set(key, deck);
    });
  }
  return decks;
}
