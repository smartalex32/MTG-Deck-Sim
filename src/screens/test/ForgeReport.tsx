import { useState, type ReactNode } from "react";
import { summarizeReportGames, type ImportedReportGroup, type ReportGame } from "../../forge/report.ts";
import { percent } from "../../format.ts";
import { Segmented } from "../../ui/index.tsx";
import { RateBar } from "./charts.tsx";
import { rateOf } from "./history.ts";

const FILTERS = {
  all: { label: "All", test: () => true },
  won: { label: "Won", test: (game: ReportGame) => game.winner === "primary" },
  lost: { label: "Lost", test: (game: ReportGame) => game.winner === "opponent" },
  other: { label: "No result", test: (game: ReportGame) => game.winner === null },
  warned: { label: "Card warnings", test: (game: ReportGame) => game.hasCardScriptWarning },
} as const;
type Filter = keyof typeof FILTERS;

function outcome(game: ReportGame): string {
  if (game.winner) return game.winner === "primary" ? "Won" : "Lost";
  return game.status === "draw" ? "Draw" : game.status === "timed_out" ? "Timed out" : "Failed";
}

export function ForgeReport({ group, close }: { group: ImportedReportGroup; close: ReactNode }) {
  const [entryId, setEntryId] = useState("all");
  const [filter, setFilter] = useState<Filter>("all");
  const entries = entryId === "all" ? group.entries : group.entries.filter((entry) => entry.id === entryId);
  const games = entries.flatMap((entry) => entry.report.games.map((game) => ({ game, opponent: entry.report.opponent, key: `${entry.id}-${game.gameNumber}` })));
  const summary = summarizeReportGames(games.map(({ game }) => game));
  const total = rateOf(summary.primaryWins, summary.primaryWins + summary.opponentWins);
  const { forgeBuildLabel, completedAt, executionMode } = group.entries[0].report.provenance;
  const shown = games.filter(({ game }) => FILTERS[filter].test(game));
  const many = group.entries.length > 1;
  const notes = (game: ReportGame) => [game.winner ? null : game.failureReason, ...game.cardScriptWarnings.map((warning) => warning.card ?? warning.message)].filter(Boolean).join(", ");
  const seeded = games.some(({ game }) => game.seed !== null);
  const noted = games.some(({ game }) => notes(game));
  const lost = summary.timedOutGames + summary.failedGames;
  return (
    <section className="ts-results" aria-label="Forge results">
      <div className="ts-result-head">
        <p className="ts-hero"><strong className="num">{total.games ? percent(total.rate) : "–"}</strong><span>won by {group.primaryName}{!many && ` against ${group.entries[0].report.opponent}`}{total.games > 0 && <span className="muted num">, likely {percent(total.low)} to {percent(total.high)}</span>}</span></p>
        <span className="spacer" />
        {many && <label className="field"><span>Matchup</span><select className="input" value={entryId} onChange={(event) => setEntryId(event.target.value)}><option value="all">All {group.entries.length}</option>{group.entries.map((entry) => <option key={entry.id} value={entry.id}>{entry.report.opponent}</option>)}</select></label>}
        {close}
      </div>
      {many && <ul className="ts-rows">{group.entries.map((entry) => {
        const { primaryWins, opponentWins } = entry.report.summary;
        const own = primaryWins + opponentWins ? rateOf(primaryWins, primaryWins + opponentWins) : null;
        return <li key={entry.id} className="ts-row plain"><span className="ts-name truncate">{entry.report.opponent}</span><strong className="num ts-percent">{own ? percent(own.rate) : "–"}</strong><RateBar rate={own} even={0.5} /></li>;
      })}</ul>}
      <dl className="ts-figures">
        <div><dt>Games finished</dt><dd className="num">{summary.completedGames + summary.drawnGames} of {summary.requestedGames}</dd></div>
        <div><dt>Average turns</dt><dd className="num">{summary.turns.average?.toFixed(1) ?? "–"}</dd></div>
        <div><dt>Timed out or failed</dt><dd className="num">{lost}</dd></div>
        {executionMode === "browser"
          ? <div><dt>Draws</dt><dd className="num">{summary.drawnGames}</dd></div>
          : <div><dt>Card script warnings</dt><dd className="num">{summary.diagnostics.cardScriptWarningCount}</dd></div>}
      </dl>
      {summary.diagnostics.affectedCards.length > 0 && <p className="ts-stale small">Forge may misplay {summary.diagnostics.affectedCards.join(", ")}.</p>}
      <Segmented<Filter> label="Show games" value={filter} onChange={setFilter} options={(Object.keys(FILTERS) as Filter[]).filter((id) => executionMode !== "browser" || id !== "warned").map((id) => ({ value: id, label: FILTERS[id].label }))} />
      <div className="scroll ts-games">
        <table className="ts-table">
          <thead><tr><th scope="col">Game</th>{many && <th scope="col">Against</th>}<th scope="col">Result</th><th scope="col">Turns</th><th scope="col">Seconds</th>{seeded && <th scope="col">Seed</th>}{noted && <th scope="col" className="ts-notes">Notes</th>}</tr></thead>
          <tbody>{shown.map(({ game, opponent, key }) => (
            <tr key={key}><th scope="row">{game.gameNumber}</th>{many && <td>{opponent}</td>}<td>{outcome(game)}</td><td>{game.turns ?? "–"}</td><td>{(game.elapsedMs / 1000).toFixed(1)}</td>{seeded && <td>{game.seed ?? "–"}</td>}
              {noted && <td className="ts-notes">{notes(game)}</td>}</tr>
          ))}</tbody>
        </table>
        {!shown.length && <p className="muted small ts-none">No games like that.</p>}
      </div>
      <p className="muted small">{new Date(completedAt).toLocaleString()}, {forgeBuildLabel}</p>
    </section>
  );
}
