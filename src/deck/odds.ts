/** ln(n!) for n up to the largest library we care about, grown on demand. */
const lnFactorial: number[] = [0];
function lnFact(n: number): number {
  for (let i = lnFactorial.length; i <= n; i += 1) lnFactorial.push(lnFactorial[i - 1]! + Math.log(i));
  return lnFactorial[n]!;
}
const lnChoose = (n: number, k: number) => lnFact(n) - lnFact(k) - lnFact(n - k);

/** Chance of exactly k successes when drawing without putting back. */
export function exactly(k: number, population: number, successes: number, draws: number): number {
  if (k < Math.max(0, draws - (population - successes)) || k > Math.min(draws, successes)) return 0;
  return Math.exp(lnChoose(successes, k) + lnChoose(population - successes, draws - k) - lnChoose(population, draws));
}

/** Chance of k or more successes. */
export function atLeast(k: number, population: number, successes: number, draws: number): number {
  if (k <= 0) return 1;
  const drawn = Math.min(draws, population);
  const most = Math.min(drawn, successes);
  let chance = 0;
  for (let i = k; i <= most; i += 1) chance += exactly(i, population, successes, drawn);
  return Math.min(1, chance);
}

/** Cards seen by your turn `turn`: opening seven plus one draw a turn, minus the first draw when going first. */
export const cardsSeen = (turn: number, onThePlay = false) => 7 + turn - (onThePlay ? 1 : 0);

export interface OddsRow {
  readonly turn: number;
  readonly chance: number;
}

/** Chance to have found at least `need` of `successes` cards by each turn. */
export function oddsByTurn(population: number, successes: number, need: (turn: number) => number, turns = 10, onThePlay = false): OddsRow[] {
  return Array.from({ length: turns }, (_, i) => ({ turn: i + 1, chance: atLeast(need(i + 1), population, successes, cardsSeen(i + 1, onThePlay)) }));
}
