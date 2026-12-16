import { useState } from "react";
import type { ImportedReport } from "./report.ts";

const gameLabels = { completed: "Completed", draw: "Draw", timed_out: "Timed out", failed: "Failed" } as const;
const eventLabels = {
  TURN_STARTED: "Turns started", MULLIGAN: "Mulligans", LAND_PLAYED: "Lands played", SPELL_CAST: "Spells cast",
  ABILITY_ACTIVATED: "Abilities activated", COMBAT_DAMAGE: "Combat damage", LIFE_CHANGED: "Life changes", CARD_TO_GRAVEYARD: "Graveyard moves",
};
const perPage = 12;
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function ReportView({ report, fileName }: { report: ImportedReport; fileName: string }) {
  const [page, setPage] = useState(0);
  const { summary } = report;
  const pageCount = Math.ceil(report.games.length / perPage);
  const start = page * perPage;
  const games = report.games.slice(start, start + perPage);
  const winRate = summary.primaryWinRate === null ? "—" : `${(summary.primaryWinRate * 100).toFixed(1)}%`;

  return (
    <section className="report-view" aria-labelledby="report-title">
      <header className="section-title">
        <div><h2 id="report-title">{report.primary} vs. {report.opponent}</h2></div>
        <p>{fileName} <span aria-hidden="true">·</span> <time dateTime={report.completedAt}>{dateFormatter.format(new Date(report.completedAt))}</time></p>
      </header>
      <dl className="report-metrics">
        <div><dt>Primary win rate</dt><dd><strong>{winRate}</strong><small>{summary.primaryWins} wins / {summary.primaryWins + summary.opponentWins} decisive games</small></dd></div>
        <div><dt>Games completed</dt><dd><strong>{summary.completedGames} of {summary.requestedGames}</strong><small>{summary.drawnGames} drawn · {summary.timedOutGames} timed out · {summary.failedGames} failed</small></dd></div>
        <div><dt>Average turns</dt><dd><strong>{summary.turns.average ?? "—"}</strong><small>Median {summary.turns.p50 ?? "—"} · 95th percentile {summary.turns.p95 ?? "—"}</small></dd></div>
        <div><dt>Games with telemetry</dt><dd><strong>{summary.telemetry.gamesWithTelemetry}</strong><small>{summary.telemetry.eventCount.toLocaleString()} events recorded</small></dd></div>
      </dl>
      {summary.diagnostics.cardScriptWarningCount > 0 && (
        <p className="report-warning"><strong>{summary.diagnostics.cardScriptWarningCount} Forge card script warnings</strong>{summary.diagnostics.affectedCards.length > 0 && <> · {summary.diagnostics.affectedCards.join(", ")}</>}</p>
      )}
      {Object.values(summary.telemetry.byType).some((count) => count > 0) && (
        <details className="report-details"><summary>Telemetry events by type</summary><dl>{Object.entries(eventLabels).map(([type, label]) => (
          <div key={type}><dt>{label}</dt><dd>{summary.telemetry.byType[type as keyof typeof eventLabels].toLocaleString()}</dd></div>
        ))}</dl></details>
      )}
      <h3>Game results</h3>
      {games.length === 0 ? <p>This report has no game results.</p> : (
        <>
          <table className="report-table">
            <thead><tr><th scope="col">Game</th><th scope="col">Outcome</th><th scope="col">Turns</th><th scope="col">Time</th></tr></thead>
            <tbody>{games.map((game, index) => (
              <tr key={start + index}>
                <th scope="row">{game.gameNumber}{game.seed !== null && <small>Seed {game.seed}</small>}</th>
                <td>{game.winner === "primary" ? "Primary won" : game.winner === "opponent" ? "Opponent won" : gameLabels[game.status]}{game.failureReason && <small>{game.failureReason}</small>}</td>
                <td>{game.turns ?? "—"}</td><td>{(game.elapsedMs / 1000).toFixed(1)}s</td>
              </tr>
            ))}</tbody>
          </table>
          {pageCount > 1 && <div className="report-pagination"><button type="button" aria-disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>Previous</button><span aria-live="polite">{page + 1} of {pageCount}</span><button type="button" aria-disabled={page + 1 === pageCount} onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}>Next</button></div>}
        </>
      )}
    </section>
  );
}
