import { useEffect, useState } from "react";
import { percent } from "../../format.ts";
import type { GoldfishReport } from "../../game/simulate.ts";
import { Button } from "../../ui/index.tsx";
import { loadGameDeck, type DeckInfo } from "../shared/decks.ts";
import { Columns } from "./charts.tsx";
import { newSeed, simulate } from "./sim.ts";

const RUNS = 500;
const one = (value: number) => value.toFixed(1);
/** Chart top: the next even number, so the middle gridline is whole. */
const roundUp = (values: readonly number[]) => Math.max(2, Math.ceil(Math.max(...values) / 2) * 2);

/** Solo draws: the deck against nobody, played by the bot for ten turns. */
export function Consistency({ deck }: { deck: DeckInfo }) {
  const [report, setReport] = useState<GoldfishReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setError(null);
    loadGameDeck(deck.id)
      .then((copy) => simulate({ type: "goldfish", deck: copy, runs: RUNS, seed: newSeed() }, (progress) => { if (!abort.signal.aborted) setReport(progress.goldfish ?? null); }, abort.signal))
      .catch((reason) => { if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : "The hands could not be drawn."); });
    return () => abort.abort();
  }, [deck.id, deck.updatedAt, attempt]);

  if (error) return <div className="empty" role="alert"><p>{error}</p><Button onClick={() => setAttempt(attempt + 1)}>Try again</Button></div>;
  const zero = Array<number>(10).fill(0);
  const { lands, manaSpent, castable, commanderTurns } = report ?? { lands: zero, manaSpent: zero, castable: zero, commanderTurns: zero };
  const cast = report ? 1 - report.commanderNever : 0;
  const hasCommander = deck.commanders.length > 0;
  const figures: [string, string][] = [
    ["Opening hands worth keeping", report ? percent(report.keepable) : "–"],
    ["Mulligans per game", report ? one(report.averageMulligans) : "–"],
    ["First spell, average turn", report?.firstPlay ? one(report.firstPlay) : "–"],
    ...(hasCommander ? [["Commander cast by turn 10", report ? percent(cast) : "–"] as [string, string]] : []),
  ];
  const charts = [
    { title: "Lands in play", values: lands, max: roundUp(lands), format: one },
    { title: "Mana spent each turn", values: manaSpent, max: roundUp(manaSpent), format: one },
    { title: "Spells in hand you can cast", values: castable, max: 1, format: percent },
    ...(hasCommander ? [{ title: "Turn the commander is first cast", values: commanderTurns, max: Math.max(0.2, Math.ceil(Math.max(...commanderTurns) * 5) / 5), format: percent }] : []),
  ];
  return (
    <div className="ts-solo" aria-busy={!report || report.runs < RUNS}>
      <dl className="ts-figures">{figures.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="num">{value}</dd></div>)}</dl>
      <div className="ts-charts">{charts.map((chart) => <Columns key={chart.title} {...chart} />)}</div>
      <p className="muted small" role="status">{report ? <span className="num">{report.runs} of {RUNS} solo games</span> : "Loading cards"}, averages by turn, played by a simple bot with no opponent.</p>
      <details className="ts-more">
        <summary>Show the numbers</summary>
        <div className="scroll"><table className="ts-table"><thead><tr><th scope="col">Turn</th>{charts.map((chart) => <th key={chart.title} scope="col">{chart.title}</th>)}</tr></thead>
          <tbody>{lands.map((_, turn) => <tr key={turn}><th scope="row">{turn + 1}</th>{charts.map((chart) => { const value = chart.values[turn]; return <td key={chart.title}>{value === null ? "None" : chart.format(value)}</td>; })}</tr>)}</tbody></table></div>
      </details>
    </div>
  );
}
