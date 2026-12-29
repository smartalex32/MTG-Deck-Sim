import { useState, type CSSProperties } from "react";
import { percent, plural } from "../../format.ts";
import type { Metric, OutcomeTotals, Problem } from "../../game/simulate.ts";
import type { DeckInfo } from "../shared/decks.ts";
import { MIN_OUTCOMES, engineOf, insights, podReasons, reasons, type Run } from "./history.ts";

const labels: Record<Problem, string> = {
  short: "Short on lands", flood: "Too many lands", color: "Missing a color",
  empty: "Ran out of cards", slow: "Slow start", stuck: "Cards stuck in hand",
};

const rows: [Metric, string][] = [
  ["castsByTurn3", "Spells cast by turn 3"],
  ["missedLandDrops", "Land drops missed on turns 1–5"],
  ["handByTurn5", "Cards in hand on turn 5"],
  ["handByTurn8", "Cards in hand on turn 8"],
  ["emptyTurn", "First turn out of cards"],
  ["unspentMana", "Mana left on turns 3–8"],
  ["idleTurns", "Turns without a land or spell from turn 4"],
  ["damageByTurn5", "Damage by turn 5"],
  ["damageByTurn8", "Damage by turn 8"],
];

function average(totals: OutcomeTotals, key: Metric) {
  const { sum, count } = totals.metrics[key];
  if (!count) return <><span aria-hidden>–</span><span className="sr-only">No data</span></>;
  return key === "unspentMana" ? percent(sum / count) : (sum / count).toFixed(1);
}

const shareText = (share: number) => share > 0 && share < 0.005 ? "<1%" : percent(share);

export function Insights({ run, deck }: { run: Run; deck: DeckInfo }) {
  const [selected, setSelected] = useState("mine");
  const decks = insights(run, deck);
  const current = decks.get(selected) ?? decks.get("mine");
  const script = engineOf(run) === "script";
  const caveat = script ? null : <p className="muted small">The simulator can miss a play. A deck may look weaker than it is.</p>;
  if (!current) return caveat;
  const { won, lost, name } = current;
  const pod = script && run.mode === "pod";
  const found = pod ? null : reasons(won, lost);
  const cards = [...new Set([...Object.keys(lost.stuckCards), ...Object.keys(won.stuckCards)])]
    .map((card) => ({ card, count: (lost.stuckCards[card] ?? 0) + (won.stuckCards[card] ?? 0) }))
    .sort((a, b) => b.count - a.count).slice(0, 3);
  return (
    <section className="ts-insights" aria-label={`Why ${name} loses`}>
      <div className="ts-reasons">
        <header>
          <h2>Why it loses</h2>
          <select className="input" aria-label="Deck for loss breakdown" value={selected} onChange={(event) => setSelected(event.target.value)}>
            {[...decks].map(([id, item]) => <option key={id} value={id}>{item.name}{id !== "mine" && item.name === deck.name && " (opponent)"}</option>)}
          </select>
        </header>
        {pod ? <PodBreakdown won={won} lost={lost} /> : !found ? <p>Too few losses to tell. Play until this deck has at least {MIN_OUTCOMES} losses.</p>
          : <>
            {won.games < MIN_OUTCOMES ? <p className="small muted">Too few wins for a comparison. These problems appeared in losses.</p>
              : found.why.length ? <p className="small muted">Problems that come up more in losses than in wins. A loss can have more than one.</p>
              : <p>Nothing went wrong more often in losses than in wins.</p>}
            <ul>{found.why.map((key) => {
              const share = lost.problems[key] / lost.games;
              return <li key={key}>
                <span>{labels[key]} in <strong className="num">{shareText(share)}</strong> of losses
                  {won.games > 0 && <span className="muted small num"> and {shareText(won.problems[key] / won.games)} of wins</span>}
                </span>
                <span className="ts-rate" aria-hidden><span className="ts-fill" style={{ "--to": share } as CSSProperties} /></span>
              </li>;
            })}</ul>
            {found.also.length > 0 && <p className="small muted">No more common in losses than in wins: {found.also.map((key) => `${labels[key].toLowerCase()} (${shareText(lost.problems[key] / lost.games)} of losses)`).join(", ")}.</p>}
            <p className="small">{shareText(lost.clear / lost.games)} of losses showed none of these problems.</p>
          </>}
        {!script && cards.length > 0 && <div>
          <h3>Cards the simulator could not use</h3>
          <p>{cards.map(({ card, count }) => `${card} (${plural(count, "game")})`).join(", ")}</p>
          <p className="muted small">The simulator had the mana two turns in a row but may have lacked a target. This excludes instants, cards with flash and legends already in play.</p>
        </div>}
        {caveat}
      </div>
      <table className="ts-table" aria-label={`Averages in wins and losses for ${name}`}>
        <thead><tr><th scope="col">Average</th><th scope="col">Wins ({won.games})</th><th scope="col">Losses ({lost.games})</th></tr></thead>
        <tbody>{rows.filter(([key]) => !script || key !== "unspentMana").map(([key, label]) => <tr key={key}><th scope="row">{label}</th><td>{average(won, key)}</td><td>{average(lost, key)}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

function PodBreakdown({ won, lost }: { won: OutcomeTotals; lost: OutcomeTotals }) {
  const rows = podReasons(won, lost);
  if (!rows) return <p>Too few losses to tell. Play until this deck has at least {MIN_OUTCOMES} losses.</p>;
  return <>
    <p className="small muted">Four evenly matched decks each win 25% of games. The list shows problems seen in at least {MIN_OUTCOMES} games with a win rate below 25%.</p>
    {rows.length ? <ul>{rows.map(({ problem, games, winRate }) => (
      <li key={problem}>
        <span>{labels[problem]} in {games} games. <strong className="num">Won {shareText(winRate)}.</strong></span>
        <span className="ts-rate" aria-hidden>
          <span className="ts-fill" style={{ "--to": winRate } as CSSProperties} />
          <span className="ts-even" style={{ left: "25%" }} />
        </span>
      </li>
    ))}</ul> : <p>No frequent problem came with a win rate below 25%.</p>}
    <p className="small muted">Each deck’s numbers stop when it leaves the game.</p>
  </>;
}
