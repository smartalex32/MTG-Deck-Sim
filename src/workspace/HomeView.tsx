import { useEffect, useMemo, useRef, useState } from "react";
import type { ImportedReport } from "../dashboard/report.ts";
import { sampleResults } from "../dashboard/sample.ts";
import { resolveLocalCardArt } from "../decks/art-map.ts";
import { fixtureCardCatalog } from "../decks/fixture-catalog.ts";
import { deckFixtures, type DeckFixture } from "../decks/sample-fixtures.ts";
import { createBrowserDraftStorage } from "../decks/storage.ts";
import {
  DENSITY_MODES,
  DEPTH_LEVELS,
  DEPTH_NAMES,
  ROLE_PREVIEWS,
  STATUS_PILL_CATALOG,
  getBrowserStorage,
  type DensityMode,
  type DepthLevel,
  type RolePreview,
} from "./model.ts";
import type { AnalysisSourceMode } from "./palette.ts";
import {
  FFA_MAX_SEATS,
  FFA_MIN_SEATS,
  QUICK_LAUNCH_PRESETS,
  SAMPLE_DECK_DRAFT_PREVIEWS,
  SAMPLE_SAVED_GAMES,
  buildMiniSeatingDiagram,
  buildQuickLaunchHref,
  formatLocalDraftCountEyebrow,
  formatPresetRulesSummary,
  formatPresetSubtitle,
  stepFfaSeats,
  summarizeLocalDeckDrafts,
  type HomeDeckDraftSummary,
  type SeatColorRole,
} from "./quick-launch.ts";
import type { VariantPresetId } from "./variant-rules.ts";

interface HomeViewProps {
  depth: DepthLevel;
  density: DensityMode;
  role: RolePreview;
  presetId: VariantPresetId;
  ffaSeats: number;
  imported: { report: ImportedReport; fileName: string; revision: number } | null;
  analysisSource: AnalysisSourceMode;
  readingReport: boolean;
  onPresetChange: (presetId: VariantPresetId) => void;
  onFfaSeatsChange: (seats: number) => void;
  onDepth: (depth: DepthLevel) => void;
  onDensity: (density: DensityMode) => void;
  onRole: (role: RolePreview) => void;
  onOpenPalette: () => void;
  onInspectDeck: (deck: DeckFixture) => void;
  onAnalysisSourceChange: (source: AnalysisSourceMode) => void;
  onImportReport: () => void;
}

const PILL_BY_LABEL = new Map(STATUS_PILL_CATALOG.map((pill) => [pill.label, pill]));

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

const SEAT_FILL: Record<SeatColorRole, string> = {
  self: "#5fd0b1",
  other: "#b6afa2",
  sun: "#f1c46d",
  moon: "#84bbff",
};

function MiniSeatsSvg({ presetId, ffaSeats }: { presetId: VariantPresetId; ffaSeats: number }) {
  const diagram = buildMiniSeatingDiagram(presetId, ffaSeats);
  return (
    <svg className="mini-seat-svg" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
      <circle cx="20" cy="20" r="18" fill="none" stroke="var(--ln2)" strokeWidth="1.2" />
      {diagram.opponentLinks.map((link) => (
        <line
          key={`${link.from}-${link.to}`}
          x1={link.x1}
          y1={link.y1}
          x2={link.x2}
          y2={link.y2}
          stroke="var(--r)"
          strokeWidth="1.1"
          opacity="0.65"
        />
      ))}
      {diagram.seats.map((seat) => (
        <circle
          key={seat.index}
          cx={seat.x}
          cy={seat.y}
          r="3.5"
          fill={SEAT_FILL[seat.colorRole]}
        />
      ))}
    </svg>
  );
}

function DraftArtThumb({ artKeys, label }: { artKeys: readonly string[]; label: string }) {
  const urls = artKeys
    .map((key) => resolveLocalCardArt(key))
    .filter((url): url is string => Boolean(url));

  if (urls.length === 0) {
    return (
      <span className="draft-art-duo" aria-hidden="true">
        <span className="draft-art-fallback">{label.slice(0, 2).toUpperCase()}</span>
      </span>
    );
  }

  return (
    <span className="draft-art-duo" aria-hidden="true">
      {urls.slice(0, 2).map((url, idx) => (
        <img key={`${url}-${idx}`} src={url} alt="" width="30" height="38" />
      ))}
    </span>
  );
}

function SeatStepper({
  seats,
  onChange,
  idPrefix,
}: {
  seats: number;
  onChange: (seats: number) => void;
  idPrefix: string;
}) {
  return (
    <div className="seat-stepper-wrap">
      <span className="seat-stepper-label" id={`${idPrefix}-label`}>Seats</span>
      <div className="seat-stepper" role="group" aria-labelledby={`${idPrefix}-label`}>
        <button
          type="button"
          aria-label="Fewer seats"
          disabled={seats <= FFA_MIN_SEATS}
          onClick={() => onChange(stepFfaSeats(seats, -1))}
        >
          −
        </button>
        <strong className="tnum" aria-live="polite">{seats}</strong>
        <button
          type="button"
          aria-label="More seats"
          disabled={seats >= FFA_MAX_SEATS}
          onClick={() => onChange(stepFfaSeats(seats, 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}

export function HomeView({
  depth,
  density,
  role,
  presetId,
  ffaSeats,
  imported,
  analysisSource,
  readingReport,
  onPresetChange,
  onFfaSeatsChange,
  onDepth,
  onDensity,
  onRole,
  onOpenPalette,
  onInspectDeck,
  onAnalysisSourceChange,
  onImportReport,
}: HomeViewProps) {
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const mobileSheetCloseRef = useRef<HTMLButtonElement>(null);
  const mobileSheetTriggerRef = useRef<HTMLElement | null>(null);

  const localDrafts = useMemo(() => {
    const storage = createBrowserDraftStorage(getBrowserStorage());
    return storage.loadDrafts();
  }, []);

  const localDraftSummaries = useMemo(
    () => summarizeLocalDeckDrafts(localDrafts, fixtureCardCatalog),
    [localDrafts],
  );

  const displayedDrafts: readonly HomeDeckDraftSummary[] =
    localDraftSummaries.length > 0 ? localDraftSummaries : SAMPLE_DECK_DRAFT_PREVIEWS;
  const showingSampleDrafts = localDraftSummaries.length === 0;

  useEffect(() => {
    if (!mobileSheetOpen) return;
    mobileSheetCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileSheetOpen(false);
        mobileSheetTriggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileSheetOpen]);

  function openMobileSheet(nextPreset?: VariantPresetId) {
    mobileSheetTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (nextPreset) onPresetChange(nextPreset);
    setMobileSheetOpen(true);
  }

  function closeMobileSheet() {
    setMobileSheetOpen(false);
    mobileSheetTriggerRef.current?.focus();
  }

  const launchHref = buildQuickLaunchHref({ presetId, seats: ffaSeats, depth });
  const walkthroughHref = buildQuickLaunchHref({ presetId, seats: ffaSeats, depth, walkthroughs: true });
  const rulesSummary = formatPresetRulesSummary(presetId, ffaSeats);

  // Playtest analysis numbers
  const sampleWinRate = `${((sampleResults.wins / sampleResults.games) * 100).toFixed(1)}%`;
  const importedSummary = imported?.report.summary ?? null;
  const importedDecisive = importedSummary ? importedSummary.primaryWins + importedSummary.opponentWins : 0;
  const importedWinRate =
    importedSummary && importedSummary.primaryWinRate !== null
      ? `${(importedSummary.primaryWinRate * 100).toFixed(1)}%`
      : "—";
  const importedAvgTurns =
    importedSummary && importedSummary.turns.average !== null
      ? importedSummary.turns.average.toFixed(1)
      : "—";
  const importedP95Turns =
    importedSummary && importedSummary.turns.p95 !== null
      ? String(importedSummary.turns.p95)
      : "—";
  const importedTelemetryPct =
    importedSummary && importedSummary.requestedGames > 0
      ? `${Math.round((importedSummary.telemetry.gamesWithTelemetry / importedSummary.requestedGames) * 100)}%`
      : "—";

  const activeAnalysisIsImported = analysisSource === "import";
  const mobileLeadGame = SAMPLE_SAVED_GAMES[0];
  const mobileLeadGameHref = buildQuickLaunchHref({
    presetId: mobileLeadGame.presetId,
    seats: mobileLeadGame.seats,
    depth,
    mode: mobileLeadGame.tabletopMode,
  });

  return (
    <div className="home-hub">
      {/* Desktop & Tablet Command Hub */}
      <div className="home-desktop">
        <section className="workspace-panel home-hero" aria-labelledby="home-hero-title">
          <div className="home-hero-copy">
            <p className="home-eyebrow">{formatLocalDraftCountEyebrow(localDraftSummaries.length)}</p>
            <h2 id="home-hero-title">Local Commander workspace and tabletop preview.</h2>
            <div className="home-pill-row" aria-label="Workspace status">
              <StatusBadge label="In development" />
              <StatusBadge label="Local autosave" />
              <StatusBadge label="Sample data" />
              <StatusBadge label="Planned multiplayer" />
              <span className="home-diagnostic-tag d3">localStorage · Seam C/E · fixture catalog</span>
            </div>
          </div>
          <button
            type="button"
            className="home-search-bar"
            onClick={onOpenPalette}
            aria-label="Open command palette"
          >
            <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="home-search-placeholder">Search decks, presets, Saved games, commands…</span>
            <kbd>⌘K</kbd>
          </button>
        </section>

        <div className="home-grid">
          {/* Left column: Quick launch + Saved games */}
          <div className="home-col">
            <section className="workspace-panel home-quick-launch" aria-labelledby="quick-launch-title">
              <div className="section-title">
                <div>
                  <p className="home-eyebrow">Quick launch · Manual resolution</p>
                  <h2 id="quick-launch-title">Start a Commander table</h2>
                </div>
                <span className="home-quiet-note">Sample seats &amp; decks · resets on reload</span>
              </div>

              <div className="preset-grid" role="group" aria-label="Table variant presets">
                {QUICK_LAUNCH_PRESETS.map((preset) => {
                  const selected = preset.id === presetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`preset-card${selected ? " is-selected" : ""}`}
                      aria-pressed={selected}
                      onClick={() => onPresetChange(preset.id)}
                    >
                      <MiniSeatsSvg presetId={preset.id} ffaSeats={ffaSeats} />
                      <span className="preset-card-text">
                        <strong>{preset.label}</strong>
                        <small>{formatPresetSubtitle(preset)}</small>
                      </span>
                      <span className="preset-card-life tnum">
                        {preset.life}
                        <small>{preset.per === "team" ? "team" : "life"}</small>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="quick-launch-meta">
                <p className="rules-summary">{rulesSummary}</p>
                {presetId === "ffa" && (
                  <SeatStepper seats={ffaSeats} onChange={onFfaSeatsChange} idPrefix="desktop-ffa-seats" />
                )}
              </div>

              <div className="quick-launch-actions">
                <a className="button primary" href={launchHref}>
                  Open sample table
                </a>
                <a className="button" href="#games">
                  Create private game
                </a>
                <StatusBadge label="Planned multiplayer" compact />
              </div>

              <div className="launch-footer">
                <a href={walkthroughHref}>Try a walkthrough</a>
                <span>Local demo · resets on reload</span>
              </div>
            </section>

            <section className="workspace-panel home-saved-games" aria-labelledby="saved-games-title">
              <div className="section-title">
                <div>
                  <p className="home-eyebrow">Preview</p>
                  <h2 id="saved-games-title">Saved games</h2>
                </div>
                <div className="home-title-meta">
                  <StatusBadge label="Planned multiplayer" compact />
                  <span className="home-quiet-note">Persistent games are planned — preview only</span>
                </div>
              </div>

              <div className="saved-games-grid">
                {SAMPLE_SAVED_GAMES.map((game) => {
                  const previewHref = buildQuickLaunchHref({
                    presetId: game.presetId,
                    seats: game.seats,
                    depth,
                    mode: game.tabletopMode,
                  });
                  return (
                    <article className="saved-game-card" key={game.id}>
                      <div className="saved-game-art" aria-hidden="true">
                        {game.artKeys.map((key) => {
                          const url = resolveLocalCardArt(key);
                          return url ? <img key={key} src={url} alt="" width="48" height="48" /> : <span key={key} className="saved-art-empty" />;
                        })}
                      </div>
                      <h3>{game.name}</h3>
                      <p className="saved-game-meta">{game.meta}</p>
                      <div className="saved-game-status-row">
                        <span className={`seat-state-badge state-${game.stateKind}`} title={game.stateDetail}>
                          <span aria-hidden="true">{game.stateIcon}</span>
                          {game.stateLabel}
                        </span>
                      </div>
                      <a className="button small-button saved-game-cta" href={previewHref}>
                        {game.actionLabel}
                      </a>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Middle column: Deck drafts + Pinned fixtures */}
          <section className="workspace-panel home-decks-panel" aria-labelledby="home-decks-title">
            <div className="section-title">
              <h2 id="home-decks-title">Deck drafts</h2>
              <a href="#decks" className="action-link">Deck library →</a>
            </div>

            {role === "guest" ? (
              <p className="home-role-banner">
                Guest preview keeps pasted decklists in this tab only and uses default card art.
              </p>
            ) : showingSampleDrafts ? (
              <div className="home-draft-source-note">
                <StatusBadge label="Sample data" compact />
                <span>No local Deck drafts yet — previewing draft states.</span>
              </div>
            ) : (
              <div className="home-draft-source-note">
                <StatusBadge label="Local autosave" compact />
                <span>Saved in this browser only.</span>
              </div>
            )}

            <ul className="home-draft-list">
              {displayedDrafts.slice(0, 4).map((draft) => (
                <li key={draft.id}>
                  <a className="home-draft-row" href={`#${draft.destination}`}>
                    <DraftArtThumb artKeys={draft.artKeys} label={draft.name} />
                    <span className="home-draft-body">
                      <strong>{draft.name}</strong>
                      <small className={draft.blockerCount > 0 ? "is-blocking-text" : undefined}>
                        {role === "guest" && draft.mixedPrintingCards > 0 && draft.blockerCount === 0 && !draft.isHouseRuleDeck && !draft.hasCapturedGameDeckCopy
                          ? `${draft.totalCards}/100 · Default card art in Guest preview`
                          : draft.statusSummary}
                      </small>
                    </span>
                    <span className="home-draft-badges">
                      {draft.blockerCount > 0 && <StatusBadge label="Blocking" compact />}
                      {draft.isHouseRuleDeck && draft.blockerCount === 0 && <StatusBadge label="House-rule deck" compact />}
                      {draft.hasCapturedGameDeckCopy && (
                        <span className="context-tag copy-locked-tag">Game deck copy</span>
                      )}
                    </span>
                  </a>
                </li>
              ))}
            </ul>

            <div className="home-pinned-section">
              <div className="home-pinned-header">
                <span className="home-eyebrow">Pinned fixtures</span>
                <StatusBadge label="Standard · Forge fixture" compact />
              </div>
              <ul className="home-fixture-list">
                {deckFixtures.map((deck) => (
                  <li key={deck.name} className="home-fixture-row">
                    <img src={deck.art} alt="" width="36" height="40" />
                    <div className="home-fixture-copy">
                      <strong>{deck.name}</strong>
                      <small>Standard · {deck.type}</small>
                    </div>
                    <div className="home-fixture-actions">
                      <button
                        type="button"
                        className="button small-button"
                        aria-label={`View decklist for ${deck.name}`}
                        onClick={() => onInspectDeck(deck)}
                      >
                        List
                      </button>
                      <a className="button small-button" href="#lab" aria-label={`Inspect ${deck.name} in Lab`}>
                        Lab
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="home-decks-footer">
              <a className="button primary" href="#import">Import pasted list</a>
              <a className="button" href="#decks">Blank</a>
            </div>
          </section>

          {/* Right column: Playtest analysis + Deep control */}
          <div className="home-col">
            <section className="workspace-panel home-analysis-card d2" aria-labelledby="home-analysis-title">
              <div className="section-title">
                <h2 id="home-analysis-title">Playtest analysis</h2>
                <a href="#lab" className="action-link">Lab →</a>
              </div>

              <div className="segmented home-analysis-switch" role="group" aria-label="Analysis data source">
                <button
                  type="button"
                  aria-pressed={!activeAnalysisIsImported}
                  onClick={() => onAnalysisSourceChange("sample")}
                >
                  Sample data
                </button>
                <button
                  type="button"
                  aria-pressed={activeAnalysisIsImported}
                  onClick={() => onAnalysisSourceChange("import")}
                >
                  Imported report
                </button>
              </div>

              {!activeAnalysisIsImported ? (
                <div className="home-analysis-body">
                  <div className="home-kpi-row">
                    <strong className="home-kpi tnum">{sampleWinRate}</strong>
                    <StatusBadge label="Sample data" compact />
                  </div>
                  <p className="home-analysis-caption">
                    Mono-Green Landfall · {sampleResults.wins} wins / {sampleResults.games} sample games
                  </p>
                  <svg className="home-sparkline" viewBox="0 0 260 44" width="100%" height="44" aria-label="Sample win rate trend">
                    <path d="M0 30 L26 26 L52 28 L78 20 L104 22 L130 16 L156 19 L182 13 L208 15 L234 11 L260 12" fill="none" stroke="var(--v)" strokeWidth="2" />
                    <path d="M0 30 L26 26 L52 28 L78 20 L104 22 L130 16 L156 19 L182 13 L208 15 L234 11 L260 12 L260 44 L0 44Z" fill="rgba(95,208,177,.12)" />
                    <line className="d3" x1="0" x2="260" y1="22" y2="22" stroke="var(--p)" strokeDasharray="3 3" />
                  </svg>
                  <div className="home-analysis-stats tnum">
                    <span>Avg turn <b>7.6</b></span>
                    <span>T4 land drops <b>84%</b></span>
                    <span>Matchups <b>4</b></span>
                  </div>
                </div>
              ) : imported ? (
                <div className="home-analysis-body">
                  <div className="home-kpi-row">
                    <strong className="home-kpi tnum">{importedWinRate}</strong>
                    <StatusBadge label="Imported report" compact />
                  </div>
                  <p className="home-analysis-caption">
                    {imported.fileName} · {importedSummary?.primaryWins ?? 0} wins / {importedDecisive} decisive games
                  </p>
                  <div className="home-analysis-stats tnum">
                    <span>Avg turn <b>{importedAvgTurns}</b></span>
                    <span>p95 <b>{importedP95Turns}</b></span>
                    <span>Telemetry <b>{importedTelemetryPct}</b></span>
                  </div>
                  <div className="home-analysis-actions">
                    <a href="#lab" className="action-link">Inspect report →</a>
                    <button type="button" className="button small-button" disabled={readingReport} onClick={onImportReport}>
                      Replace file
                    </button>
                  </div>
                </div>
              ) : (
                <div className="home-analysis-empty">
                  <StatusBadge label="Imported report" compact />
                  <p>No Forge <code>report.json</code> imported in this session. Reloading clears imported reports.</p>
                  <button type="button" className="button" disabled={readingReport} onClick={onImportReport}>
                    Import report
                  </button>
                </div>
              )}
            </section>

            <section className="workspace-panel home-deep-control" aria-labelledby="deep-control-title">
              <div className="section-title">
                <h2 id="deep-control-title">Deep control</h2>
              </div>

              <button type="button" className="deep-palette-trigger" onClick={onOpenPalette}>
                <span>Command palette</span>
                <kbd>⌘K</kbd>
              </button>

              <div className="deep-control-row">
                <span id="dc-depth-label">Depth</span>
                <div className="segmented" role="group" aria-labelledby="dc-depth-label">
                  {DEPTH_LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={depth === level}
                      onClick={() => onDepth(level)}
                    >
                      {DEPTH_NAMES[level]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="deep-control-row">
                <span id="dc-role-label">Role preview</span>
                <div className="segmented" role="group" aria-labelledby="dc-role-label">
                  {ROLE_PREVIEWS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={role === option}
                      onClick={() => onRole(option)}
                    >
                      {option === "account" ? "Account" : "Guest"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="deep-control-row">
                <span id="dc-density-label">Density</span>
                <div className="segmented" role="group" aria-labelledby="dc-density-label">
                  {DENSITY_MODES.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={density === mode}
                      onClick={() => onDensity(mode)}
                    >
                      {mode === "comfort" ? "Comfort" : "Compact"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="tabletop-shortcut-hints" aria-label="Tabletop keyboard shortcuts">
                <span><kbd>A</kbd> <kbd>D</kbd> scout</span>
                <span><kbd>Space</kbd> home</span>
                <span><kbd>T</kbd> tap</span>
              </div>

              <p className="deep-instrument-note d3">
                Instrument depth: telemetry overlays, target lines, and raw IDs appear across every view.
              </p>
            </section>
          </div>
        </div>
      </div>

      {/* Mobile Home Layout (<= 767px) */}
      <div className="home-mobile">
        <section className="workspace-panel mobile-saved-card" aria-labelledby="mobile-saved-title">
          <div className="mobile-row-head">
            <span className="home-eyebrow">Saved game preview</span>
            <StatusBadge label="Planned multiplayer" compact />
          </div>
          <div className="mobile-saved-body">
            <DraftArtThumb artKeys={mobileLeadGame.artKeys} label={mobileLeadGame.name} />
            <div>
              <h2 id="mobile-saved-title">{mobileLeadGame.name}</h2>
              <p>{mobileLeadGame.meta}</p>
            </div>
          </div>
          <a className="button primary mobile-full-btn" href={mobileLeadGameHref}>
            {mobileLeadGame.actionLabel}
          </a>
        </section>

        <section className="mobile-section" aria-labelledby="mobile-quick-launch-title">
          <div className="mobile-row-head">
            <h2 id="mobile-quick-launch-title">Quick launch</h2>
            <span className="home-quiet-note">Manual resolution</span>
          </div>
          <div className="mobile-preset-strip" role="list" aria-label="Quick launch presets">
            {QUICK_LAUNCH_PRESETS.map((preset) => {
              const selected = preset.id === presetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="listitem"
                  className={`preset-card mobile-preset-tile${selected ? " is-selected" : ""}`}
                  aria-pressed={selected}
                  onClick={() => openMobileSheet(preset.id)}
                >
                  <MiniSeatsSvg presetId={preset.id} ffaSeats={ffaSeats} />
                  <span className="preset-card-text">
                    <strong>{preset.id === "ffa" ? "FFA" : preset.id === "2hg" ? "2HG" : preset.id === "3hg" ? "3HG" : "Pinnacle"}</strong>
                    <small>{preset.id === "ffa" ? `${FFA_MIN_SEATS}–${FFA_MAX_SEATS} · ${preset.life}` : `${preset.defaultSeats} · ${preset.life}`}</small>
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="button mobile-full-btn"
            onClick={() => openMobileSheet()}
          >
            Launch Commander table…
          </button>
        </section>

        <section className="mobile-section d2" aria-labelledby="mobile-kpi-title">
          <div className="mobile-row-head">
            <h2 id="mobile-kpi-title">Playtest analysis</h2>
            <StatusBadge label={imported && activeAnalysisIsImported ? "Imported report" : "Sample data"} compact />
          </div>
          <div className="mobile-kpi-grid tnum">
            <a className="mobile-kpi-tile" href="#lab">
              <strong>{imported && activeAnalysisIsImported ? importedWinRate : sampleWinRate}</strong>
              <span>Win rate</span>
            </a>
            <a className="mobile-kpi-tile" href="#lab">
              <strong>{imported && activeAnalysisIsImported ? importedAvgTurns : "7.6"}</strong>
              <span>Avg turn</span>
            </a>
            <a className="mobile-kpi-tile" href="#lab">
              <strong>{imported && activeAnalysisIsImported ? importedTelemetryPct : String(sampleResults.games)}</strong>
              <span>{imported && activeAnalysisIsImported ? "Telemetry" : "Games"}</span>
            </a>
          </div>
        </section>

        <section className="mobile-section" aria-labelledby="mobile-drafts-title">
          <div className="mobile-row-head">
            <h2 id="mobile-drafts-title">Deck drafts</h2>
            <StatusBadge label={showingSampleDrafts ? "Sample data" : "Local autosave"} compact />
          </div>
          <div className="workspace-panel mobile-drafts-card">
            <ul className="home-draft-list">
              {displayedDrafts.slice(0, 3).map((draft) => (
                <li key={draft.id}>
                  <a className="home-draft-row" href={`#${draft.destination}`}>
                    <DraftArtThumb artKeys={draft.artKeys} label={draft.name} />
                    <span className="home-draft-body">
                      <strong>{draft.name}</strong>
                      <small className={draft.blockerCount > 0 ? "is-blocking-text" : undefined}>{draft.statusSummary}</small>
                    </span>
                    <span className="mobile-chev" aria-hidden="true">›</span>
                  </a>
                </li>
              ))}
            </ul>
            <div className="home-decks-footer">
              <a className="button primary" href="#import">Import pasted list</a>
              <a className="button" href="#decks">Blank</a>
            </div>
          </div>
        </section>
      </div>

      {/* Mobile Quick-Launch Bottom Sheet */}
      {mobileSheetOpen && (
        <div
          className="sheet-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeMobileSheet();
          }}
        >
          <div
            className="bottom-sheet quick-launch-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-launch-sheet-title"
          >
            <div className="sheet-grab" aria-hidden="true" />
            <div className="sheet-head">
              <div>
                <h2 id="quick-launch-sheet-title">Launch Commander table</h2>
                <StatusBadge label="In development" compact />
              </div>
              <button
                ref={mobileSheetCloseRef}
                type="button"
                className="button icon-button"
                aria-label="Close quick launch sheet"
                onClick={closeMobileSheet}
              >
                <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>

            <p className="sheet-note">
              Sample seats on this device. Players apply every effect by Manual resolution — no automatic rules engine.
            </p>

            <div className="sheet-preset-list" role="group" aria-label="Select table variant">
              {QUICK_LAUNCH_PRESETS.map((preset) => {
                const selected = preset.id === presetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`preset-card${selected ? " is-selected" : ""}`}
                    aria-pressed={selected}
                    onClick={() => onPresetChange(preset.id)}
                  >
                    <MiniSeatsSvg presetId={preset.id} ffaSeats={ffaSeats} />
                    <span className="preset-card-text">
                      <strong>{preset.label}</strong>
                      <small>{formatPresetSubtitle(preset)}</small>
                    </span>
                    <span className="preset-card-life tnum">
                      {preset.life}
                      <small>life</small>
                    </span>
                  </button>
                );
              })}
            </div>

            {presetId === "ffa" && (
              <div className="sheet-stepper-row">
                <SeatStepper seats={ffaSeats} onChange={onFfaSeatsChange} idPrefix="mobile-ffa-seats" />
              </div>
            )}

            <p className="rules-summary">{rulesSummary}</p>

            <div className="sheet-actions">
              <a className="button primary mobile-full-btn" href={launchHref}>
                Open sample table
              </a>
              <span className="home-quiet-note sheet-reset-hint">Resets on reload</span>
              <a className="button mobile-full-btn" href="#games" onClick={() => setMobileSheetOpen(false)}>
                <span>Invite friends</span>
                <StatusBadge label="Planned multiplayer" compact />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
