import { Swords, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { dateTime, percent, plural } from "../../format.ts";
import type { MatchSummary } from "../../game/simulate.ts";
import { Button, IconButton } from "../../ui/index.tsx";
import { useStarting } from "../play/Starting.tsx";
import { startLocal } from "../play/setup.ts";
import { findDeck, kindOf, type DeckInfo } from "../shared/decks.ts";
import { DeckArt } from "../shared/DeckPicker.tsx";
import { Insights } from "./Insights.tsx";
import { RateBar } from "./charts.tsx";
import { SIMULATOR_VERSION, evenRate, simulatorLabel, comparableRuns, engineOf, finished, matchKey, overall, rateOf, takeaway, type Match, type Rate, type Run } from "./history.ts";

const rate = (result: MatchSummary | null | undefined, index = 0): Rate | null => (result && finished(result) ? rateOf(result.decks[index].wins, finished(result)) : null);
// Release gate: fill in the unseen four-player test error in percentage points.
const POD_ERROR_POINTS: number | null = null;

function estimate(run: Run) {
  if (engineOf(run) !== "script" || run.simulatorVersion !== SIMULATOR_VERSION)
    return "Results are estimates. Bots can miss plays.";
  const points = run.mode === "pod" ? POD_ERROR_POINTS : 17.1;
  if (points === null) return "Four-player estimates are still being checked against Forge.";
  return `In tests, win rates differed from Forge by about ${Math.round(points)} percentage points on average. Individual results can differ more.`;
}
const label = (run: Run) => { const { rate: share, games } = overall(run); return `${simulatorLabel(run)}, ${run.mode === "pod" ? "4 players" : "1v1"}, ${games ? percent(share) + " of " + games : "no finished"} games, ${dateTime(run.at)}`; };

/** Points gained or lost, and whether that is more than chance. */
function change(now: Rate, before: Rate): string {
  const points = Math.round((now.rate - before.rate) * 100);
  const apart = now.low > before.high || now.high < before.low;
  return `${points > 0 ? "+" : points < 0 ? "−" : ""}${Math.abs(points)} points, ${apart ? "a real difference" : "could be chance"}`;
}

export function Results({ deck, live, runs, onRemove }: { deck: DeckInfo; live: { run: Run; at: number } | null; runs: readonly Run[]; onRemove: (run: Run) => void }) {
  const [shownId, setShownId] = useState<string | null>(null);
  const [againstId, setAgainstId] = useState("");
  useEffect(() => { if (live) setShownId(null); }, [live !== null]);

  const run = live?.run ?? runs.find((item) => item.id === shownId) ?? runs[0];
  if (!run) return <div className="empty ts-none"><p>Play some games to see how often this deck wins and where it stumbles.</p></div>;
  const comparable = runs.filter(other => comparableRuns(run, other));
  const unfinished = run.matches.reduce((sum, match) => sum + (match.result?.unfinished ?? 0), 0);
  const fallback = run.matches.filter(m => m.fallback).map(m => m.opponents.map(o => o.name).join(", "));
  const against = comparable.find((item) => item.id === againstId);
  const total = overall(run);
  const even = evenRate(run.mode);
  const advice = takeaway(run);
  // Only matchups both runs played, so the comparison is fair.
  const shared = (of: Run, other: Run) => overall({ ...of, matches: of.matches.filter((match) => match.result && finished(match.result) && other.matches.some((item) => item.result && finished(item.result) && matchKey(item) === matchKey(match))) });

  return (
    <section className="ts-results" aria-label="Results">
      <div className="ts-result-head">
        <p className="ts-hero"><strong className="num">{total.games ? percent(total.rate) : "–"}</strong><span>won{total.games > 0 && <span className="muted num">, likely {percent(total.low)} to {percent(total.high)}</span>}</span></p>
        <span className="spacer" />
        {!live && runs.length > 1 && <label className="field"><span>Result</span><select className="input" value={run.id} onChange={(event) => setShownId(event.target.value)}>{runs.map((item) => <option key={item.id} value={item.id}>{label(item)}</option>)}</select></label>}
        {!live && comparable.length > 0 && <label className="field"><span>Compare with</span><select className="input" value={against?.id ?? ""} onChange={(event) => setAgainstId(event.target.value)}><option value="">Nothing</option>{comparable.map((item) => <option key={item.id} value={item.id}>{label(item)}</option>)}</select></label>}
        {!live && <IconButton label="Delete this result" onClick={() => onRemove(run)}><Trash2 /></IconButton>}
      </div>
      {against && total.games > 0 && <p className="small">{change(shared(run, against), shared(against, run))}</p>}
      {(!live || live.at >= 0) && <div className="ts-estimate small">
        <p className="muted"><strong>{simulatorLabel(run)}</strong>. {estimate(run)} The range shows how much results can vary between samples.</p>
        {fallback.length > 0 && <p role="status">The script simulator was unavailable. {live ? "Using" : "Used"} the basic simulator against {fallback.join(", ")}.</p>}
        {run.separate && <p>Games from the other simulator are saved separately. Choose them under Result.</p>}
        {unfinished > 0 && <p role="status">{plural(unfinished, "game")} unfinished. Win rates exclude unfinished games.</p>}
        {run.partial && (run.partial.length
          ? <details className="ts-more"><summary>The simulator only partly understands {plural(run.partial.length, "card")} in your deck.</summary>
            <ul>{run.partial.map(name => <li key={name}>{name}</li>)}</ul></details>
          : <p className="muted">No cards flagged in this deck.</p>)}
      </div>}
      {advice && <p>{advice}</p>}
      {!live && deck.updatedAt && run.version && deck.updatedAt > run.version && <p className="ts-stale small">You changed this deck after these games.</p>}
      <ul className="ts-rows">
        {run.matches.map((match) => <MatchRow key={matchKey(match)} deck={deck} run={run} match={match} even={even} busy={live !== null} earlier={rate(against?.matches.find((other) => matchKey(other) === matchKey(match))?.result)} />)}
      </ul>
      <p className="ts-key small muted"><span className="ts-key-range" />Likely range<span className="ts-key-even" />Even, {percent(even)}{against && <><span className="ts-key-earlier" />{dateTime(against.at)}</>}</p>
      <Insights key={run.id} run={run} deck={deck} />
      <Details run={run} deck={deck} />
    </section>
  );
}

function MatchRow({ deck, run, match, even, earlier, busy }: { deck: DeckInfo; run: Run; match: Match; even: number; earlier: Rate | null; busy: boolean }) {
  const starting = useStarting();
  const others = match.opponents.map((opponent) => opponent.id);
  const play = () => starting.run([deck.id, ...others], (signal) => startLocal({ preset: kindOf(deck) === "commander" ? "ffa" : "duel", mine: deck, others }, signal));
  const gone = match.opponents.some((opponent) => !findDeck(opponent.id));
  const button = <Button variant="ghost" disabled={busy || gone || starting.busy} title={gone ? "That deck was deleted" : undefined} onClick={play}><Swords />Play it</Button>;
  if (run.mode === "duel") {
    return <li className="ts-row"><Bar id={match.opponents[0].id} name={match.opponents[0].name} rate={rate(match.result)} even={even} earlier={earlier} />{button}{starting.node}</li>;
  }
  return (
    <li className="ts-pod">
      <Bar id={deck.id} name={deck.name} rate={rate(match.result)} even={even} earlier={earlier} />
      {match.opponents.map((opponent, index) => <Bar key={index} id={opponent.id} name={opponent.name} rate={rate(match.result, index + 1)} even={even} quiet />)}
      {button}
      {starting.node}
    </li>
  );
}

function Bar({ id, name, rate: value, even, earlier, quiet }: { id: string; name: string; rate: Rate | null; even: number; earlier?: Rate | null; quiet?: boolean }) {
  return (
    <>
      <span className="ts-thumb"><DeckArt deck={findDeck(id)} /></span>
      <span className="ts-name truncate">{name}</span>
      <strong className="num ts-percent">{value ? percent(value.rate) : "–"}</strong>
      <RateBar rate={value} even={even} earlier={earlier} quiet={quiet} />
    </>
  );
}

const one = (value: number | null) => (value === null ? "–" : value.toFixed(1));

function Details({ run, deck }: { run: Run; deck: DeckInfo }) {
  const played = run.matches.filter((match) => match.result && finished(match.result));
  if (!played.length) return null;
  const script = engineOf(run) === "script";
  const personalTurns = played.every(m => m.result?.averageOwnTurns != null);
  const vs = (match: Match) => match.opponents.map((opponent) => opponent.name).join(", ");
  return (
    <details className="ts-more" open>
      <summary>How your deck ran</summary>
      <div className="scroll">
        <table className="ts-table">
          <thead><tr><th scope="col">Against</th><th scope="col">Won</th><th scope="col">Likely range</th><th scope="col">{personalTurns ? "Your turns" : "Rounds"}</th><th scope="col">Mulligans</th>{deck.commanders.length > 0 && <th scope="col">Commander turn</th>}<th scope="col">Lands on turn 4</th><th scope="col">Short on lands</th>{!script && <th scope="col">Wrong colors</th>}<th scope="col">Flooded</th><th scope="col">Damage dealt</th><th scope="col">Unfinished</th></tr></thead>
          <tbody>{played.map((match) => {
            const { decks: [own], ...result } = match.result!;
            const share = rate(match.result)!;
            return (
              <tr key={matchKey(match)}><th scope="row">{vs(match)}</th><td>{own.wins} of {share.games}</td><td>{percent(share.low)} to {percent(share.high)}</td><td>{personalTurns ? one(result.averageOwnTurns!) : <>{run.mode === "pod" && "~"}{one(result.averageTurns / (match.opponents.length + 1))}</>}</td><td>{one(own.averages.mulligans)}</td>
                {deck.commanders.length > 0 && <td>{one(own.averages.commanderTurn)}</td>}<td>{one(own.averages.landsByTurn4)}</td><td>{percent(own.manaScrew)}</td>{!script && <td>{percent(own.colorScrew)}</td>}<td>{percent(own.flood)}</td><td>{Math.round(own.averages.damageDealt)}</td><td>{result.unfinished}</td></tr>
            );
          })}</tbody>
        </table>
      </div>
    </details>
  );
}
