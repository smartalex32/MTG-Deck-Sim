// Finished matchup runs, kept per deck in this browser.
import { wilson, type MatchSummary } from "../../game/simulate.ts";

export type Mode = "duel" | "pod";
export interface Match { readonly opponents: readonly { readonly id: string; readonly name: string }[]; readonly result: MatchSummary | null }
export interface Run {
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

const KEY = "decklab.matchups.v1";
const KEEP = 20;
type Store = Record<string, readonly Run[]>;
const read = (): Store => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Store; } catch { return {}; } };

export const runsOf = (deckId: string): readonly Run[] => read()[deckId] ?? [];
/** False when the browser could not keep them. */
export function saveRuns(deckId: string, runs: readonly Run[]): boolean {
  const store = read();
  if (runs.length) store[deckId] = runs.slice(0, KEEP);
  else delete store[deckId];
  try { localStorage.setItem(KEY, JSON.stringify(store)); return true; } catch { return false; }
}

export interface Rate { readonly wins: number; readonly games: number; readonly rate: number; readonly low: number; readonly high: number }
export function rateOf(wins: number, games: number): Rate {
  const [low, high] = wilson(wins, games);
  return { wins, games, rate: games ? wins / games : 0, low, high };
}
/**
 * The average over the matchups. Each counts the same, however many of its games were played,
 * so a run that was stopped halfway still compares fairly with a full one.
 */
export function overall(run: Run): Rate {
  const played = run.matches.flatMap(({ result }) => (result?.games ? [{ wins: result.decks[0].wins, games: result.games }] : []));
  if (!played.length) return rateOf(0, 0);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const rate = mean(played.map(({ wins, games }) => wins / games));
  // The range is that of one matchup with as many games as this average is worth. Smoothing keeps clean sweeps finite.
  const smooth = played.map(({ wins, games }) => ({ share: (wins + 1) / (games + 2), games }));
  const middle = mean(smooth.map(({ share }) => share));
  const variance = mean(smooth.map(({ share, games }) => (share * (1 - share)) / games)) / played.length;
  const worth = (middle * (1 - middle)) / variance;
  const [low, high] = wilson(rate * worth, worth);
  const total = (key: "wins" | "games") => played.reduce((sum, match) => sum + match[key], 0);
  return { wins: total("wins"), games: total("games"), rate, low, high };
}
/**
 * What to change first, when the mana let the deck down often enough to matter. The limits sit above
 * what a sound deck shows by chance.
 */
export function takeaway(run: Run): string | null {
  const played = run.matches.flatMap(({ result }) => (result?.games ? [result] : []));
  const games = played.reduce((sum, result) => sum + result.games, 0);
  if (games < 20) return null;
  const share = (key: "manaScrew" | "colorScrew" | "flood") => played.reduce((sum, result) => sum + result.decks[0][key] * result.games, 0) / games;
  const [worst] = [
    { rate: share("manaScrew"), limit: 0.2, text: "Short on lands", fix: "More lands or cheap ramp should help." },
    { rate: share("colorScrew"), limit: 0.2, text: "Missing a color", fix: "More lands of the right colors should help." },
    { rate: share("flood"), limit: 0.15, text: "Drew too many lands", fix: "Fewer lands or more card draw should help." },
  ].filter(({ rate, limit }) => rate >= limit).sort((a, b) => b.rate / b.limit - a.rate / a.limit);
  return worst ? `${worst.text} in ${percent(worst.rate)} of games. ${worst.fix}` : null;
}
export const matchKey = (match: Match) => match.opponents.map((deck) => deck.id).sort().join("+");
export const percent = (share: number) => `${Math.round(share * 100)}%`;
