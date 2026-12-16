import { Fragment, useEffect, useMemo, useState, type CSSProperties } from "react";
import type { TelemetryEventType } from "../telemetry.ts";
import { STATUS_PILL_CATALOG, type DepthLevel } from "../workspace/model.ts";
import {
  buildLabViewModel,
  formatTelemetryEventSummary,
  formatWilsonInterval,
  NOT_AVAILABLE_IN_REPORT,
  orderedTelemetryTypes,
  TELEMETRY_EVENT_LABELS,
  type GameFilter,
  type LabGameRow,
  type LabMatchupRow,
  type LabSource,
} from "./lab-model.ts";
import { shortSha256, type ImportedReportGroup } from "./report.ts";

const PILL_BY_LABEL = new Map(STATUS_PILL_CATALOG.map((pill) => [pill.label, pill]));
const GAMES_PER_PAGE = 24;
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const EVENT_COLORS: Readonly<Record<TelemetryEventType, string>> = {
  TURN_STARTED: "var(--t1)",
  MULLIGAN: "var(--l)",
  LAND_PLAYED: "var(--mG)",
  SPELL_CAST: "var(--s)",
  ABILITY_ACTIVATED: "var(--p)",
  COMBAT_DAMAGE: "var(--r)",
  LIFE_CHANGED: "var(--t1)",
  CARD_TO_GRAVEYARD: "var(--t2)",
};

function StatusBadge({ label, compact = false }: { label: string; compact?: boolean }) {
  const pill = PILL_BY_LABEL.get(label);
  if (!pill) return null;
  return (
    <span className={`status-pill${compact ? " status-pill-compact" : ""}`} title={pill.meaning}>
      <span aria-hidden="true">{pill.icon}</span>
      {pill.label}
    </span>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return "not recorded";
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) ? dateFormatter.format(parsed) : "not recorded";
}

function CompareBars({
  label,
  firstLabel,
  firstPct,
  secondLabel,
  secondPct,
}: {
  label: string;
  firstLabel: string;
  firstPct: number;
  secondLabel: string;
  secondPct: number;
}) {
  return (
    <div className="lab-cmp">
      <span className="lab-cmp-label">{label}</span>
      <div className="lab-cmp-row">
        <span className="lab-cmp-key">{firstLabel}</span>
        <span className="lab-mtr lab-mtr-sm" aria-hidden="true">
          <i style={{ width: `${firstPct}%` }} />
        </span>
        <b className="lab-mono lab-cmp-val tnum">{firstPct}%</b>
      </div>
      <div className="lab-cmp-row">
        <span className="lab-cmp-key">{secondLabel}</span>
        <span className="lab-mtr lab-mtr-sm" aria-hidden="true">
          <i className="lab-bar-rose" style={{ width: `${secondPct}%` }} />
        </span>
        <b className="lab-mono lab-cmp-val tnum">{secondPct}%</b>
      </div>
    </div>
  );
}

function GameTelemetryBody({
  game,
  showInstrumentDetails,
  vertical = false,
}: {
  game: LabGameRow;
  showInstrumentDetails: boolean;
  vertical?: boolean;
}) {
  const types = orderedTelemetryTypes();
  const hasAnyCounts = types.some((type) => (game.telemetryEventCounts[type] ?? 0) > 0);

  return (
    <div className="lab-game-detail">
      <div className="lab-game-detail-meta">
        <span>
          Normalized telemetry · Game #{game.gameNumber}
          {game.seed !== null ? ` · seed ${game.seed}` : " · seed not recorded"}
          {game.batchNumber !== null ? ` · batch #${game.batchNumber}` : ""}
          {" · "}
          {(game.elapsedMs / 1000).toFixed(2)}s
        </span>
        {showInstrumentDetails && (
          <span className="lab-mono lab-iris">
            {game.telemetryEventCount.toLocaleString()} raw events
            {game.timeline ? ` → ${game.timeline.length} shown` : ""}
          </span>
        )}
      </div>

      {game.failureReason && (
        <p className="lab-detail-failure">
          <strong>Failure / timeout note:</strong> {game.failureReason}
        </p>
      )}

      {game.cardScriptWarnings.length > 0 && (
        <div className="lab-detail-warnings">
          <strong>CARD_SCRIPT_MISSING_SVAR ({game.cardScriptWarnings.length}):</strong>
          <ul>
            {game.cardScriptWarnings.map((warning, idx) => (
              <li key={`${game.id}-w-${idx}`}>
                <span className="lab-lumen">{warning.card ?? "Unnamed card"}</span> — <code>{warning.message}</code>
              </li>
            ))}
          </ul>
        </div>
      )}

      {game.timeline && game.timeline.length > 0 ? (
        <div className={vertical ? "lab-tline-vertical" : "lab-tline"} role="list" aria-label={`Game ${game.gameNumber} telemetry timeline`}>
          {game.timeline.map((event, idx) => (
            <div
              key={`${game.id}-ev-${idx}`}
              role="listitem"
              className={
                vertical
                  ? "lab-ev-row"
                  : `lab-ev${event.type === "TURN_STARTED" ? " lab-ev-turn" : ""}`
              }
            >
              {vertical && (
                <span
                  className="lab-ev-dot"
                  style={{ background: EVENT_COLORS[event.type] }}
                  aria-hidden="true"
                />
              )}
              <code style={{ color: EVENT_COLORS[event.type] }}>{event.type}</code>
              <span>{formatTelemetryEventSummary(event)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="lab-unavailable-block">
          <p className="lab-unavailable-note">
            <strong>Ordered event timeline:</strong> {game.timelineUnavailableReason ?? NOT_AVAILABLE_IN_REPORT}
          </p>
          {hasAnyCounts ? (
            <dl className="lab-type-counts">
              {types.map((type) => (
                <div key={type}>
                  <dt>{TELEMETRY_EVENT_LABELS[type]}</dt>
                  <dd className="lab-mono tnum">{(game.telemetryEventCounts[type] ?? 0).toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="lab-muted-sm">
              Per-type telemetry counts: {game.hasTelemetry ? "0 events recorded" : NOT_AVAILABLE_IN_REPORT}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function MatchupInsightContent({
  matchup,
  source,
  showWilsonCi,
  showInstrumentDetails,
  compact = false,
}: {
  matchup: LabMatchupRow;
  source: LabSource;
  showWilsonCi: boolean;
  showInstrumentDetails: boolean;
  compact?: boolean;
}) {
  const rateText = matchup.winRate === null ? "—" : `${(matchup.winRate * 100).toFixed(1)}%`;
  const ciText = showWilsonCi ? formatWilsonInterval(matchup.wilson80) : null;

  return (
    <>
      <div className="lab-insight-head">
        <div>
          <h3 className="lab-card-title">Insight · vs {matchup.name}</h3>
          <p className="lab-muted-sm tnum">
            {rateText} ({matchup.wins} wins / {matchup.decisiveGames} decisive · {matchup.totalGames} total)
            {ciText && <span className="lab-iris"> · {ciText}</span>}
          </p>
        </div>
        <StatusBadge label={source === "import" ? "Imported report" : "Sample data"} compact />
      </div>

      {matchup.insight.available ? (
        <>
          <CompareBars
            label="Turn-5 hand size → win rate"
            firstLabel="≥3 cards"
            firstPct={matchup.insight.handSize.threeOrMore}
            secondLabel="≤2 cards"
            secondPct={matchup.insight.handSize.twoOrFewer}
          />
          {!compact && (
            <div className="lab-insight-split">
              <CompareBars
                label="Mulligan"
                firstLabel="kept 7"
                firstPct={matchup.insight.mulligan.keptSeven}
                secondLabel="mull to 6"
                secondPct={matchup.insight.mulligan.mullToSix}
              />
              <CompareBars
                label="Play / draw"
                firstLabel="on the play"
                firstPct={matchup.insight.playDraw.onPlay}
                secondLabel="on the draw"
                secondPct={matchup.insight.playDraw.onDraw}
              />
            </div>
          )}
          <p className="lab-insight-note">{matchup.insight.note}</p>
        </>
      ) : (
        <div className="lab-insight-unavailable">
          <dl className="lab-na-list">
            <div>
              <dt>Turn-5 hand size → win rate</dt>
              <dd>{matchup.insight.turn5HandSize}</dd>
            </div>
            <div>
              <dt>Mulligan win rate</dt>
              <dd>{matchup.insight.mulligan}</dd>
            </div>
            <div>
              <dt>Play / draw split</dt>
              <dd>{matchup.insight.playDraw}</dd>
            </div>
          </dl>
          <p className="lab-insight-note">{matchup.insight.explanation}</p>
          <div className="lab-insight-facts">
            <span className="tnum">
              Turns avg <b>{matchup.insight.turns.average ?? "—"}</b> · p50 <b>{matchup.insight.turns.p50 ?? "—"}</b> · p95 <b>{matchup.insight.turns.p95 ?? "—"}</b>
            </span>
            {matchup.insight.opponentFixture && (
              <span>
                Fixture: <b>{matchup.insight.opponentFixture.format}</b> · {matchup.insight.opponentFixture.event} ({matchup.insight.opponentFixture.eventDate})
              </span>
            )}
            {matchup.insight.opponentSha256 && (
              <span className="lab-mono">
                Opponent SHA-256 <b>{showInstrumentDetails ? matchup.insight.opponentSha256 : shortSha256(matchup.insight.opponentSha256)}</b>
              </span>
            )}
          </div>
          {!compact && (
            <dl className="lab-type-counts lab-type-counts-compact">
              {orderedTelemetryTypes().map((type) => (
                <div key={type}>
                  <dt>{TELEMETRY_EVENT_LABELS[type]}</dt>
                  <dd className="lab-mono tnum">{matchup.insight.available ? 0 : matchup.insight.telemetryByType[type].toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </>
  );
}

export interface LabViewProps {
  depth: DepthLevel;
  source: LabSource;
  importedGroup: ImportedReportGroup | null;
  readingReport: boolean;
  importError: string;
  onSourceChange: (source: LabSource) => void;
  onImportReports: (mode: "replace" | "append") => void;
  onClearImported: () => void;
}

export function LabView({
  depth,
  source,
  importedGroup,
  readingReport,
  importError,
  onSourceChange,
  onImportReports,
  onClearImported,
}: LabViewProps) {
  const [selectedMatchupIndex, setSelectedMatchupIndex] = useState(0);
  const [gameFilter, setGameFilter] = useState<GameFilter>("all");
  const [expandedGameId, setExpandedGameId] = useState<string | null>(null);
  const [mobileDrawerGameId, setMobileDrawerGameId] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  const vm = useMemo(
    () =>
      buildLabViewModel({
        source,
        depth,
        importedGroup,
        selectedMatchupIndex,
        gameFilter,
      }),
    [source, depth, importedGroup, selectedMatchupIndex, gameFilter],
  );

  // Reset pagination and expanded game when source, filter, or report revision changes.
  useEffect(() => {
    setPage(0);
    setExpandedGameId(null);
    setMobileDrawerGameId(null);
  }, [source, vm.effectiveFilter, importedGroup?.revision]);

  useEffect(() => {
    if (!mobileDrawerGameId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileDrawerGameId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawerGameId]);

  const pageCount = Math.max(1, Math.ceil(vm.filteredGames.length / GAMES_PER_PAGE));
  const clampedPage = Math.min(page, pageCount - 1);
  const pageStart = clampedPage * GAMES_PER_PAGE;
  const visibleGames = vm.filteredGames.slice(pageStart, pageStart + GAMES_PER_PAGE);
  // Sample runs carry no seeds; an all-dash column is noise.
  const showSeedColumn = vm.filteredGames.some((game) => game.seed !== null);
  const drawerGame = mobileDrawerGameId ? vm.allGames.find((g) => g.id === mobileDrawerGameId) ?? null : null;

  const filterChips: { key: GameFilter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "W", label: "Wins" },
    { key: "L", label: "Losses" },
    { key: "mull", label: "Mulligans" },
    { key: "edge", label: "Drawn · Timed out · Failed" },
    ...(vm.showWarningFilter ? [{ key: "warn" as const, label: "Script warnings" }] : []),
  ];

  const sourceTabs: { key: LabSource; label: string; mobileLabel: string }[] = [
    { key: "sample", label: "Sample data", mobileLabel: "Sample" },
    { key: "import", label: "Imported local report.json", mobileLabel: "report.json" },
    { key: "queue", label: "Forge batch queue", mobileLabel: "Queue" },
  ];

  const toggleWarningFilter = () => {
    if (!vm.showWarningFilter) return;
    setGameFilter((current) => (current === "warn" ? "all" : "warn"));
  };

  return (
    <div className="lab-view">
      {/* Header & Source Switcher */}
      <div className="lab-header-bar">
        <div className="lab-title-group">
          <h2>{vm.primaryTitle}</h2>
          {vm.fixturePillVisible && <StatusBadge label="Standard · Forge fixture" compact />}
          <span className="lab-muted-sm">{vm.opponentSummary}</span>
        </div>

        <div className="lab-source-controls">
          <div className="lab-seg" role="tablist" aria-label="Playtest data source">
            {sourceTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={source === tab.key}
                className={source === tab.key ? "is-active" : undefined}
                onClick={() => onSourceChange(tab.key)}
              >
                <span className="lab-tab-desktop">{tab.label}</span>
                <span className="lab-tab-mobile">{tab.mobileLabel}</span>
              </button>
            ))}
          </div>
          {source === "import" && importedGroup && (
            <div className="lab-import-actions">
              <button
                className="button lab-btn-sm"
                type="button"
                disabled={readingReport}
                onClick={() => onImportReports("append")}
              >
                Add matchup report
              </button>
              <button className="button lab-btn-sm" type="button" onClick={onClearImported}>
                Clear imported
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Honest Provenance Strip */}
      <section className="lab-prov" aria-label="Report provenance">
        <div className="lab-prov-main">
          <StatusBadge label={vm.provenance.statusPill} compact />
          <span className="lab-prov-headline">{vm.provenance.headline}</span>
          {vm.provenance.primaryShaShort && (
            <span className="lab-prov-item">
              deck SHA-256{" "}
              <b className="lab-mono">
                {vm.showInstrumentDetails && vm.provenance.primarySha256
                  ? vm.provenance.primarySha256
                  : vm.provenance.primaryShaShort}
              </b>
            </span>
          )}
          {vm.provenance.seedsLabel && (
            <span className="lab-prov-item">
              seeds <b className="lab-mono">{vm.provenance.seedsLabel}</b>
            </span>
          )}
          {vm.provenance.executionLabel && (
            <span className="lab-prov-item">
              mode <b className="lab-mono">{vm.provenance.executionLabel}</b>
            </span>
          )}
          {vm.provenance.forgeBuildLabel && (
            <span className="lab-prov-item">
              Forge <b className="lab-mono">{vm.provenance.forgeBuildLabel}</b>
            </span>
          )}
          {vm.provenance.timeoutsLabel && vm.depth >= 2 && (
            <span className="lab-prov-item">
              limits <b className="lab-mono">{vm.provenance.timeoutsLabel}</b>
            </span>
          )}
          {vm.provenance.completedAt && (
            <span className="lab-prov-item">
              completed <time dateTime={vm.provenance.completedAt}>{formatDate(vm.provenance.completedAt)}</time>
            </span>
          )}
          {vm.provenance.startedAt && vm.showInstrumentDetails && (
            <span className="lab-prov-item">
              started <time dateTime={vm.provenance.startedAt}>{formatDate(vm.provenance.startedAt)}</time>
            </span>
          )}
          {vm.provenance.primaryFixture && (
            <span className="lab-prov-item">
              fixture{" "}
              <b>
                {vm.provenance.primaryFixture.format} · {vm.provenance.primaryFixture.event} (
                {vm.provenance.primaryFixture.eventDate})
              </b>
            </span>
          )}
          {vm.provenance.instrumentLine && (
            <span className="lab-prov-instrument lab-mono">{vm.provenance.instrumentLine}</span>
          )}
        </div>
        <p className="lab-prov-sub">
          <span>{vm.provenance.honestyNote}</span>
          <span className="quiet-divider" aria-hidden="true">·</span>
          <span>{vm.provenance.adrNote}</span>
        </p>
      </section>

      {/* Blocking / live status notices */}
      {readingReport && (
        <p className="import-notice" role="status">
          Reading Forge report…
        </p>
      )}
      {importError && (
        <p className="import-notice import-error" role="alert">
          {importError}
          {importedGroup && " The previous report is still displayed."}
        </p>
      )}

      {/* Empty state for Imported local report.json */}
      {source === "import" && !importedGroup && (
        <section className="workspace-panel lab-empty-import" aria-labelledby="lab-import-empty-title">
          <h3 id="lab-import-empty-title">Inspect one or more local Forge report.json files</h3>
          <p>
            Select a single <code>report.json</code> (schema v1, up to 16 MB per file) or select multiple files from
            the same primary deck SHA-256 to group them into matchups. Files stay in memory only and clear on reload.
          </p>
          <div className="lab-empty-actions">
            <button
              className="button primary"
              type="button"
              disabled={readingReport}
              onClick={() => onImportReports("replace")}
            >
              Import report.json
            </button>
            <button className="button" type="button" onClick={() => onSourceChange("sample")}>
              View Sample data
            </button>
          </div>
        </section>
      )}

      {/* Analysis Body (Sample data OR loaded Imported report.json) */}
      {(source === "sample" || (source === "import" && importedGroup !== null)) && vm.kpis && (
        <>
          {/* DESKTOP & TABLET LAYOUT */}
          <div className="lab-desktop">
            {/* 4 KPI Tiles */}
            <section className="lab-kpi-grid" aria-label="Simulation summary metrics">
              <div className="workspace-panel lab-kpi-tile">
                <span className="lab-eyebrow">Win rate</span>
                <strong className="lab-kpi-big tnum">{vm.kpis.winRatePct}</strong>
                <span className="lab-muted-sm tnum">
                  {vm.kpis.primaryWins} of {vm.kpis.decisiveGames} decisive games
                  {vm.showWilsonCi && (
                    <span className="lab-iris">
                      {" · "}
                      {vm.kpis.wilsonLabel ?? "80% CI unavailable"}
                    </span>
                  )}
                </span>
              </div>

              <div className="workspace-panel lab-kpi-tile">
                <span className="lab-eyebrow">Outcomes</span>
                <strong className="lab-kpi-big tnum">
                  {vm.kpis.completedGames}{" "}
                  <span className="lab-kpi-unit">of {vm.kpis.requestedGames} completed</span>
                </strong>
                <div className="lab-sbar" aria-hidden="true">
                  {vm.kpis.requestedGames > 0 && (
                    <>
                      <i
                        style={{
                          width: `${(vm.kpis.completedGames / vm.kpis.requestedGames) * 100}%`,
                          background: "var(--v)",
                        }}
                      />
                      <i
                        style={{
                          width: `${(vm.kpis.drawnGames / vm.kpis.requestedGames) * 100}%`,
                          background: "var(--s)",
                        }}
                      />
                      <i
                        style={{
                          width: `${(vm.kpis.timedOutGames / vm.kpis.requestedGames) * 100}%`,
                          background: "var(--l)",
                        }}
                      />
                      <i
                        style={{
                          width: `${(vm.kpis.failedGames / vm.kpis.requestedGames) * 100}%`,
                          background: "var(--r)",
                        }}
                      />
                    </>
                  )}
                </div>
                <span className="lab-muted-sm tnum">
                  Drawn {vm.kpis.drawnGames} · Timed out {vm.kpis.timedOutGames} · Failed {vm.kpis.failedGames}
                </span>
              </div>

              <div className="workspace-panel lab-kpi-tile">
                <span className="lab-eyebrow">Game length · turns</span>
                <strong className="lab-kpi-big tnum">
                  {vm.kpis.turns.average ?? "—"} <span className="lab-kpi-unit">avg</span>
                </strong>
                <span className="lab-muted-sm lab-mono tnum">
                  p50 {vm.kpis.turns.p50 ?? "—"} · p95 {vm.kpis.turns.p95 ?? "—"}
                </span>
              </div>

              <div className="workspace-panel lab-kpi-tile">
                <span className="lab-eyebrow">Telemetry coverage</span>
                <strong className="lab-kpi-big tnum">{vm.kpis.telemetryCoveragePct}%</strong>
                <div className="lab-mtr lab-mtr-xs" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, vm.kpis.telemetryCoveragePct)}%` }} />
                </div>
                <span className="lab-muted-sm tnum">
                  {vm.kpis.gamesWithTelemetry} of {vm.kpis.requestedGames} games ·{" "}
                  {vm.kpis.telemetryEventCount.toLocaleString()} events
                </span>
              </div>
            </section>

            {/* Forge Card Script Warnings Banner */}
            {vm.warnings && (
              <section className="lab-wbar" aria-label="Forge card script warnings">
                <div className="lab-wbar-copy" title={vm.warnings.inclusionNote}>
                  <strong className="lab-lumen">
                    Forge card script warnings · {vm.warnings.warningCount}
                  </strong>
                  <span>
                    {" — "}
                    {vm.warnings.affectedCards.length > 0
                      ? vm.warnings.affectedCards.join(", ")
                      : "Affected card not named"}
                    . {vm.warnings.inclusionNote}
                  </span>
                </div>
                {vm.warnings.filterAvailable && (
                  <button
                    type="button"
                    className={`button lab-btn-sm${vm.effectiveFilter === "warn" ? " primary" : ""}`}
                    aria-pressed={vm.effectiveFilter === "warn"}
                    onClick={toggleWarningFilter}
                  >
                    {vm.effectiveFilter === "warn"
                      ? `Showing ${vm.warnings.flaggedGameCount} flagged games`
                      : `Show ${vm.warnings.flaggedGameCount} flagged games`}
                  </button>
                )}
              </section>
            )}

            {/* Matchups & Insight 2-column grid */}
            <section className="lab-mid-grid" aria-label="Matchup comparison and insight">
              <div className="workspace-panel lab-matchups-card">
                <div className="lab-card-head">
                  <h3 className="lab-card-title">Matchups</h3>
                  <span className="lab-muted-xs">
                    {vm.showWilsonCi && <span className="lab-iris">bars show 80% Wilson CI · </span>}
                    click a matchup for insight
                  </span>
                </div>
                <div className="lab-mbar-list" role="listbox" aria-label="Matchup comparison">
                  {vm.matchups.map((matchup, idx) => {
                    const ratio = matchup.winRate ?? 0;
                    const barColor =
                      matchup.winRate === null
                        ? "var(--t3)"
                        : ratio >= 0.6
                          ? "var(--v)"
                          : ratio >= 0.5
                            ? "var(--l)"
                            : "var(--r)";
                    const ci = matchup.wilson80;
                    const isSelected = idx === vm.selectedMatchupIndex;
                    return (
                      <button
                        key={matchup.key}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`lab-mbar${isSelected ? " is-selected" : ""}`}
                        onClick={() => setSelectedMatchupIndex(idx)}
                      >
                        <span className="lab-mbar-name">vs {matchup.name}</span>
                        <span className="lab-mtr" aria-hidden="true">
                          <i style={{ width: `${ratio * 100}%`, background: barColor }} />
                          <span className="lab-half" />
                          {ci && (
                            <span
                              className="lab-ci"
                              style={
                                {
                                  left: `${ci.lower * 100}%`,
                                  width: `${Math.max(1, (ci.upper - ci.lower) * 100)}%`,
                                } as CSSProperties
                              }
                            />
                          )}
                        </span>
                        <span className="lab-mbar-stat lab-mono tnum">
                          {matchup.winRate === null ? "—" : `${Math.round(ratio * 100)}%`}{" "}
                          <small>
                            {matchup.wins}/{matchup.decisiveGames}
                          </small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="workspace-panel lab-insight-card">
                {vm.selectedMatchup ? (
                  <MatchupInsightContent
                    matchup={vm.selectedMatchup}
                    source={source}
                    showWilsonCi={vm.showWilsonCi}
                    showInstrumentDetails={vm.showInstrumentDetails}
                  />
                ) : (
                  <p className="lab-muted-sm">No matchups in this report.</p>
                )}
              </div>
            </section>

            {/* Games Table */}
            <section className="workspace-panel lab-games-panel" aria-labelledby="lab-games-title">
              <div className="lab-games-head">
                <div className="lab-games-title-row">
                  <h3 id="lab-games-title" className="lab-card-title">
                    Games
                  </h3>
                  <span className="lab-muted-xs tnum">
                    {vm.filteredGames.length} shown · {vm.totalGameRows}{" "}
                    {source === "sample" ? "sampled" : "recorded"}
                  </span>
                </div>
                <div className="lab-chip-bar" role="group" aria-label="Filter games">
                  {filterChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      className={`lab-chip${vm.effectiveFilter === chip.key ? " is-active" : ""}`}
                      aria-pressed={vm.effectiveFilter === chip.key}
                      onClick={() => setGameFilter(chip.key)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleGames.length === 0 ? (
                <p className="lab-empty-rows">No games match this filter.</p>
              ) : (
                <div className="lab-table-scroll">
                  <table className="lab-gt">
                    <thead>
                      <tr>
                        <th scope="col">Game</th>
                        <th scope="col">Opponent</th>
                        <th scope="col">Result</th>
                        <th scope="col">Turns</th>
                        <th scope="col">Mulligan</th>
                        <th scope="col">Play / Draw</th>
                        {showSeedColumn && <th scope="col">Seed</th>}
                        <th scope="col">Events</th>
                        <th scope="col">Flags</th>
                        <th scope="col">
                          <span className="sr-only">Expand</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleGames.map((game) => {
                        const isOpen = expandedGameId === game.id;
                        return (
                          <Fragment key={game.id}>
                            <tr
                              className={`lab-gr${isOpen ? " is-open" : ""}`}
                              onClick={() => setExpandedGameId(isOpen ? null : game.id)}
                            >
                              <th scope="row" className="lab-mono tnum">
                                #{game.gameNumber}
                              </th>
                              <td>vs {game.opponent}</td>
                              <td>
                                <span className={`lab-res lab-res-${game.resultCode}`}>{game.resultLabel}</span>
                                {game.failureReason && (
                                  <small className="lab-row-reason">{game.failureReason}</small>
                                )}
                              </td>
                              <td className="lab-mono tnum">{game.turns !== null ? `T${game.turns}` : "—"}</td>
                              <td>
                                <span className={game.hasMulligan ? "lab-lumen" : "lab-muted-xs"}>
                                  {game.mulliganLabel}
                                </span>
                              </td>
                              <td className={game.playDrawLabel === NOT_AVAILABLE_IN_REPORT ? "lab-muted-xs" : undefined}>
                                {game.playDrawLabel}
                              </td>
                              {showSeedColumn && (
                                <td className="lab-mono lab-muted-xs tnum">
                                  {game.seed !== null ? game.seed : "—"}
                                </td>
                              )}
                              <td className="lab-mono lab-muted-xs tnum">
                                {game.hasTelemetry ? game.telemetryEventCount.toLocaleString() : "—"}
                              </td>
                              <td>
                                {game.hasCardScriptWarning && (
                                  <span className="lab-lumen" title="Forge card script warning (CARD_SCRIPT_MISSING_SVAR)">
                                    ⚠ script
                                  </span>
                                )}
                              </td>
                              <td className="lab-expand-cell">
                                <button
                                  type="button"
                                  className="lab-expand-btn"
                                  aria-expanded={isOpen}
                                  aria-label={`Inspect telemetry for game ${game.gameNumber}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setExpandedGameId(isOpen ? null : game.id);
                                  }}
                                >
                                  {isOpen ? "▾" : "▸"}
                                </button>
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="lab-detail-row">
                                <td colSpan={showSeedColumn ? 10 : 9}>
                                  <GameTelemetryBody
                                    game={game}
                                    showInstrumentDetails={vm.showInstrumentDetails}
                                  />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {pageCount > 1 && (
                <div className="report-pagination">
                  <button
                    type="button"
                    disabled={clampedPage === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </button>
                  <span aria-live="polite">
                    Page {clampedPage + 1} of {pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={clampedPage + 1 >= pageCount}
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  >
                    Next
                  </button>
                </div>
              )}
            </section>
          </div>

          {/* MOBILE LAYOUT (<= 767px) */}
          <div className="lab-mobile">
            <section className="lab-mobile-kpis" aria-label="Compact summary metrics">
              <div className="lab-mobile-tile">
                <strong className="tnum">{vm.kpis.winRatePct}</strong>
                <span>
                  Win rate
                  {vm.showWilsonCi && vm.kpis.wilsonLabel ? ` · ${vm.kpis.wilsonLabel}` : ""}
                </span>
              </div>
              <div className="lab-mobile-tile">
                <strong className="tnum">
                  {vm.kpis.completedGames}/{vm.kpis.requestedGames}
                </strong>
                <span>
                  Completed ({vm.kpis.drawnGames}D/{vm.kpis.timedOutGames}T/{vm.kpis.failedGames}F)
                </span>
              </div>
              <div className="lab-mobile-tile">
                <strong className="tnum">
                  {vm.kpis.turns.average ?? "—"} · p95 {vm.kpis.turns.p95 ?? "—"}
                </strong>
                <span>Turns</span>
              </div>
              <div className="lab-mobile-tile">
                <strong className="tnum">{vm.kpis.telemetryCoveragePct}%</strong>
                <span>Telemetry</span>
              </div>
            </section>

            {vm.warnings && (
              <div className="lab-wbar lab-wbar-mobile">
                <div>
                  <strong className="lab-lumen">{vm.warnings.warningCount} Forge script warnings</strong>{" "}
                  <span>
                    · {vm.warnings.affectedCards.join(", ")} ({vm.warnings.flaggedGameCount} games flagged, not excluded)
                  </span>
                </div>
                {vm.warnings.filterAvailable && (
                  <button
                    type="button"
                    className={`button lab-btn-sm${vm.effectiveFilter === "warn" ? " primary" : ""}`}
                    aria-pressed={vm.effectiveFilter === "warn"}
                    onClick={toggleWarningFilter}
                  >
                    {vm.effectiveFilter === "warn" ? "Clear" : "Filter"}
                  </button>
                )}
              </div>
            )}

            <div className="lab-mobile-section-head">
              <h3>Matchups</h3>
              <span className="lab-muted-xs">swipe ⟷</span>
            </div>
            <div className="lab-mobile-matchups" role="listbox" aria-label="Swipeable matchup tiles">
              {vm.matchups.map((matchup, idx) => {
                const ratio = matchup.winRate ?? 0;
                const isSelected = idx === vm.selectedMatchupIndex;
                return (
                  <button
                    key={matchup.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`lab-mobile-mcard${isSelected ? " is-selected" : ""}`}
                    onClick={() => setSelectedMatchupIndex(idx)}
                  >
                    <span className="lab-mobile-mcard-name">vs {matchup.name}</span>
                    <strong className="tnum">
                      {matchup.winRate === null ? "—" : `${Math.round(ratio * 100)}%`}
                    </strong>
                    <span className="lab-mtr lab-mtr-xs" aria-hidden="true">
                      <i style={{ width: `${ratio * 100}%` }} />
                    </span>
                    <span className="lab-muted-xs lab-mono tnum">
                      {matchup.wins}/{matchup.decisiveGames}
                      {matchup.wilson80 ? ` · ${formatWilsonInterval(matchup.wilson80)}` : ""}
                    </span>
                  </button>
                );
              })}
            </div>

            {vm.selectedMatchup && (
              <section className="workspace-panel lab-mobile-insight" aria-label="Selected matchup insight">
                <MatchupInsightContent
                  matchup={vm.selectedMatchup}
                  source={source}
                  showWilsonCi={vm.showWilsonCi}
                  showInstrumentDetails={vm.showInstrumentDetails}
                  compact
                />
              </section>
            )}

            <section className="workspace-panel lab-mobile-games" aria-label="Mobile games list">
              <div className="lab-mobile-section-head">
                <h3>Games</h3>
                <span className="lab-muted-xs tnum">{vm.filteredGames.length} shown</span>
              </div>
              <div className="lab-chip-bar" role="group" aria-label="Filter mobile games">
                {filterChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    className={`lab-chip${vm.effectiveFilter === chip.key ? " is-active" : ""}`}
                    aria-pressed={vm.effectiveFilter === chip.key}
                    onClick={() => setGameFilter(chip.key)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <ul className="lab-mobile-glist">
                {visibleGames.map((game) => (
                  <li key={game.id}>
                    <button
                      type="button"
                      className="lab-mobile-grow"
                      onClick={() => setMobileDrawerGameId(game.id)}
                    >
                      <span className="lab-mono tnum">#{game.gameNumber}</span>
                      <span className="lab-mobile-grow-opp">
                        <b>vs {game.opponent}</b>
                        <small>
                          {game.turns !== null ? `T${game.turns}` : "—"}
                          {game.seed !== null ? ` · seed ${game.seed}` : ""}
                          {game.hasCardScriptWarning ? " · ⚠ script" : ""}
                          {game.failureReason ? ` · ${game.failureReason}` : ""}
                        </small>
                      </span>
                      <span className={`lab-res lab-res-${game.resultCode}`}>{game.resultLabel}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}

      {/* Read-only Forge Batch Queue Preview */}
      {source === "queue" && (
        <section className="lab-queue" aria-labelledby="lab-queue-title">
          <div className="lab-queue-banner">
            <StatusBadge label={vm.queuePreview.statusPill} />
            <div>
              <h3 id="lab-queue-title">{vm.queuePreview.headline}</h3>
              <p>{vm.queuePreview.adrNote}</p>
            </div>
          </div>

          <div className="lab-queue-grid">
            {vm.queuePreview.batches.map((batch) => (
              <article key={batch.id} className="workspace-panel lab-queue-card">
                <div className="lab-card-head">
                  <h4>{batch.title}</h4>
                  <StatusBadge label={batch.statusPill} compact />
                </div>
                <p className="lab-mono lab-muted-sm">{batch.summary}</p>
                <div className="lab-mtr lab-mtr-xs" aria-hidden="true">
                  <i style={{ width: `${batch.progressPct}%` }} />
                </div>
                <p className="lab-muted-xs">{batch.statusText}</p>
              </article>
            ))}
          </div>

          <div className="workspace-panel lab-queue-guarantees">
            <h4>Planned batch guarantees</h4>
            <ul>
              {vm.queuePreview.guarantees.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <button
              className="button lab-queue-switch-btn"
              type="button"
              onClick={() => onSourceChange("import")}
            >
              Use an imported report instead
            </button>
          </div>
        </section>
      )}

      {/* Accessible CLI Help Disclosure */}
      <details className="cli-panel">
        <summary>Generate a Forge report locally (CLI)</summary>
        <p>
          Per ADR 0001, Forge runs locally as an external Java process. Run the CLI with a local Java runtime and
          Forge JAR, then import one or more resulting <code>report.json</code> files above.
        </p>
        <pre>npm run simulate -- --help</pre>
        {depth >= 2 && (
          <pre>
            npm run simulate -- --primary fixtures/mono-green-landfall.dck --opponent fixtures/dimir-midrange.dck --forge-jar &lt;forge.jar&gt; --games 25 --batch-size 5 --seed 1337 --full-log
          </pre>
        )}
      </details>

      {/* Mobile Game Telemetry Bottom Drawer */}
      {drawerGame && (
        <div
          className="lab-drawer-backdrop"
          role="presentation"
          onClick={() => setMobileDrawerGameId(null)}
        >
          <div
            className="lab-drawer-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lab-drawer-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-grab" aria-hidden="true" />
            <div className="lab-drawer-head">
              <div>
                <span className="lab-eyebrow">Game telemetry</span>
                <h3 id="lab-drawer-title">
                  Game #{drawerGame.gameNumber} · {drawerGame.resultLabel}
                  {drawerGame.turns !== null ? ` · T${drawerGame.turns}` : ""}
                </h3>
                <p className="lab-mono lab-muted-xs">
                  vs {drawerGame.opponent} · {drawerGame.playDrawLabel} · {drawerGame.mulliganLabel}
                  {drawerGame.seed !== null ? ` · seed ${drawerGame.seed}` : " · no seed"}
                </p>
              </div>
              <div className="lab-drawer-head-right">
                <span className={`lab-res lab-res-${drawerGame.resultCode}`}>{drawerGame.resultLabel}</span>
                <button
                  type="button"
                  className="button lab-btn-sm"
                  onClick={() => setMobileDrawerGameId(null)}
                >
                  Close
                </button>
              </div>
            </div>
            <div className="lab-drawer-body">
              <GameTelemetryBody
                game={drawerGame}
                showInstrumentDetails={vm.showInstrumentDetails}
                vertical
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
