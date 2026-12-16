import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import { ReportView } from "./dashboard/ReportView.tsx";
import { maxReportBytes, parseReport, type ImportedReport } from "./dashboard/report.ts";
import { sampleMatchups, sampleResults } from "./dashboard/sample.ts";
import { DecksView } from "./decks/DecksView.tsx";
import { DeckDialog } from "./decks/SampleFixtures.tsx";
import type { DeckFixture } from "./decks/sample-fixtures.ts";
import {
  DEPTH_LEVELS, DEPTH_NAMES, createBrowserPreferenceStorage, getBrowserStorage, initialWorkspace,
  reduceWorkspace, selectWorkspaceView, type WorkspaceAction, type WorkspaceDestination, type WorkspaceState,
} from "./workspace/model.ts";
import { CommandPalette } from "./workspace/CommandPalette.tsx";
import { HomeView } from "./workspace/HomeView.tsx";
import {
  buildPaletteCommands, executePaletteCommand, initialPaletteState, reducePaletteState, shouldOpenPaletteFromKeyEvent,
  type AnalysisSourceMode, type PaletteCommand, type PaletteState,
} from "./workspace/palette.ts";
import { FFA_DEFAULT_SEATS, buildQuickLaunchHref, clampFfaSeats } from "./workspace/quick-launch.ts";
import { SystemView } from "./workspace/SystemView.tsx";
import type { VariantPresetId } from "./workspace/variant-rules.ts";

type IconName = "home" | "decks" | "games" | "table" | "lab" | "system" | "arrow" | "upload" | "search";
const paths: Record<IconName, ReactNode> = {
  home: <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/></>,
  table: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 17v3m10-3v3M9 8h6m-6 5h6"/></>,
  decks: <><rect x="8" y="3" width="12" height="16" rx="2"/><path d="M4 7v12a2 2 0 002 2h10m-4-12h4m-4 4h4"/></>,
  games: <><circle cx="9" cy="9" r="4"/><circle cx="16" cy="15" r="4"/></>,
  lab: <><path d="M4 4v16h16M8 14l4-4 3 2 5-6"/><path d="M16 6h4v4"/></>,
  system: <><circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  upload: <><path d="M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></>,
};
const railItems: { key: Exclude<WorkspaceDestination, "import" | "system"> | "table"; label: string }[] = [
  { key: "home", label: "Home" }, { key: "decks", label: "Decks" }, { key: "games", label: "Games" }, { key: "table", label: "Table" }, { key: "lab", label: "Lab" },
];

function Icon({ name }: { name: IconName }) {
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function App() {
  const storage = useMemo(() => createBrowserPreferenceStorage(getBrowserStorage()), []);
  const deps = useMemo(() => ({ storage }), [storage]);
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => initialWorkspace({ storage, hash: window.location.hash }));
  const dispatch = useCallback((action: WorkspaceAction) => setWorkspace((state) => reduceWorkspace(state, action, deps)), [deps]);
  const wsView = selectWorkspaceView(workspace, deps);
  const view = workspace.destination;
  const [presetId, setPresetId] = useState<VariantPresetId>("ffa");
  const [ffaSeats, setFfaSeats] = useState<number>(FFA_DEFAULT_SEATS);
  const [selectedDeck, setSelectedDeck] = useState<DeckFixture | null>(null);
  const [imported, setImported] = useState<{ report: ImportedReport; fileName: string; revision: number } | null>(null);
  const [analysisSource, setAnalysisSource] = useState<AnalysisSourceMode>("sample");
  const [importError, setImportError] = useState("");
  const [readingReport, setReadingReport] = useState(false);
  const [paletteState, setPaletteState] = useState<PaletteState>(() => initialPaletteState());
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importRevision = useRef(0);
  const lastView = useRef(view);
  const paletteReturnFocus = useRef<HTMLElement | null>(null);

  const paletteCommands = useMemo(
    () => buildPaletteCommands({ role: workspace.role, destination: view, hasImportedReport: Boolean(imported) }),
    [workspace.role, view, imported],
  );

  const openPalette = useCallback(() => {
    paletteReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPaletteState((state) => reducePaletteState(state, { type: "open" }, paletteCommands));
  }, [paletteCommands]);

  const closePalette = useCallback((restoreFocus: boolean) => {
    setPaletteState((state) => reducePaletteState(state, { type: "close" }, paletteCommands));
    if (restoreFocus) {
      const target = paletteReturnFocus.current;
      requestAnimationFrame(() => {
        if (target && target.isConnected) target.focus();
      });
    }
  }, [paletteCommands]);

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!shouldOpenPaletteFromKeyEvent({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        targetTagName: target?.tagName ?? null,
        targetIsContentEditable: target?.isContentEditable ?? false,
      })) {
        return;
      }
      event.preventDefault();
      if (paletteState.open) {
        closePalette(true);
      } else {
        openPalette();
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [paletteState.open, openPalette, closePalette]);

  useEffect(() => {
    const onHashChange = () => setWorkspace((state) => reduceWorkspace(state, { type: "hashChanged", hash: window.location.hash }, deps));
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [deps]);

  useEffect(() => {
    document.title = wsView.documentTitle;
    if (lastView.current === view) return;
    lastView.current = view;
    heading.current?.focus();
    window.scrollTo(0, 0);
  }, [view, wsView.documentTitle]);

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const revision = ++importRevision.current;
    setImportError("");
    setReadingReport(true);
    window.location.hash = "lab";
    try {
      if (file.size > maxReportBytes) throw new Error("The report is larger than 16 MB. Choose a smaller Forge run report.");
      let contents: string;
      try {
        contents = await file.text();
      } catch {
        throw new Error("This file could not be opened. Choose a readable local Forge report.");
      }
      const report = parseReport(contents);
      if (revision === importRevision.current) {
        setImported({ report, fileName: file.name, revision });
        setAnalysisSource("import");
      }
    } catch (error) {
      if (revision === importRevision.current) setImportError(error instanceof Error ? error.message : "The report could not be opened.");
    } finally {
      if (revision === importRevision.current) setReadingReport(false);
    }
  }

  function showSampleData() {
    importRevision.current++;
    setReadingReport(false);
    setImported(null);
    setAnalysisSource("sample");
    setImportError("");
  }

  function runPaletteIntent(command: PaletteCommand) {
    const { intent } = command;
    switch (intent.type) {
      case "navigate":
        if (window.location.hash !== `#${intent.destination}`) {
          window.location.hash = intent.destination;
        } else {
          dispatch({ type: "hashChanged", hash: `#${intent.destination}` });
        }
        return;
      case "openTable": {
        const href = buildQuickLaunchHref({
          presetId: intent.presetId,
          seats: intent.presetId === "ffa" ? ffaSeats : undefined,
          depth: workspace.depth,
          mode: intent.mode,
          walkthroughs: intent.walkthroughs,
        });
        window.location.assign(href);
        return;
      }
      case "setAnalysisSource":
        setAnalysisSource(intent.source);
        if (intent.source === "sample" && view === "lab") {
          showSampleData();
        } else if (view !== "home" && view !== "lab") {
          window.location.hash = "lab";
        }
        return;
      case "importReport":
        fileInput.current?.click();
        return;
      case "setDepth":
        dispatch({ type: "setDepth", depth: intent.depth });
        return;
      case "setDensity":
        dispatch({ type: "setDensity", density: intent.density });
        return;
      case "setRole":
        dispatch({ type: "setRole", role: intent.role });
        return;
    }
  }

  function executePalette(explicitIndex?: number) {
    const result = executePaletteCommand(paletteState, paletteCommands, explicitIndex);
    setPaletteState(result.state);
    if (result.executed) {
      runPaletteIntent(result.executed);
    }
  }

  const tabletopUrl = buildQuickLaunchHref({ presetId, seats: ffaSeats, depth: workspace.depth });
  const importButton = <button className="button" type="button" disabled={readingReport} onClick={() => fileInput.current?.click()}><Icon name="upload" /> Import report</button>;

  return (
    <div className="app-shell" data-depth={workspace.depth} data-density={workspace.density} data-role={workspace.role}>
      <a className="skip-link" href="#page-title" onClick={(event) => { event.preventDefault(); heading.current?.focus(); }}>Skip to content</a>
      <aside className="shell-rail">
        <a className="wordmark" href="#home" aria-label="DeckLab home"><span className="logo-mark" aria-hidden="true" /><span className="wordmark-text">DeckLab</span></a>
        <div className="mobile-header-actions">
          <button className="mobile-search-button" type="button" aria-label="Open command palette" onClick={openPalette}><Icon name="search" /><span className="sr-only">Search</span></button>
          <a className="mobile-system-link" href="#system" aria-current={view === "system" ? "page" : undefined}><Icon name="system" /><span className="sr-only">System</span></a>
        </div>
        <nav className="primary-nav" aria-label="Primary navigation">
          {railItems.map(({ key, label }) => key === "table"
            ? <a key={key} href={tabletopUrl}><Icon name="table" /><span>{label}</span></a>
            : <a key={key} href={`#${key}`} aria-current={view === key || (key === "decks" && view === "import") ? "page" : undefined}><Icon name={key} /><span>{label}</span></a>)}
        </nav>
        <div className="rail-footer">
          <button className="rail-jump" type="button" aria-label="Open command palette" title="Command palette (⌘K)" onClick={openPalette}><kbd>⌘K</kbd></button>
          <a className="rail-system" href="#system" aria-current={view === "system" ? "page" : undefined}><Icon name="system" /><span>System</span></a>
        </div>
      </aside>
      <main className="main-content">
        <div className="top-bar">
          <p className="breadcrumb" aria-label="Breadcrumb">{wsView.breadcrumb}</p>
          <span className="status-pill"><span aria-hidden="true">{wsView.persistentPill.icon}</span>{wsView.persistentPill.label}</span>
          <button className="top-palette-btn" type="button" onClick={openPalette} aria-label="Open command palette">
            <Icon name="search" />
            <span>Search or jump to…</span>
            <kbd>⌘K</kbd>
          </button>
          <div className="depth-dial" role="group" aria-label="Depth">
            {DEPTH_LEVELS.map((level) => <button key={level} type="button" aria-pressed={workspace.depth === level} onClick={() => dispatch({ type: "setDepth", depth: level })}>{DEPTH_NAMES[level]}</button>)}
          </div>
          <span className="role-indicator">{wsView.roleLabel}</span>
        </div>
        <header className="page-heading">
          <h1 id="page-title" ref={heading} tabIndex={-1}>{wsView.title}</h1>
          {view === "lab" && importButton}
        </header>
        <input type="file" accept=".json,application/json" aria-label="Import Forge report" ref={fileInput} onChange={importFile} hidden />
        {view === "home" && (
          <HomeView
            depth={workspace.depth}
            density={workspace.density}
            role={workspace.role}
            presetId={presetId}
            ffaSeats={ffaSeats}
            imported={imported}
            analysisSource={analysisSource}
            readingReport={readingReport}
            onPresetChange={setPresetId}
            onFfaSeatsChange={(nextSeats) => setFfaSeats(clampFfaSeats(nextSeats))}
            onDepth={(depth) => dispatch({ type: "setDepth", depth })}
            onDensity={(density) => dispatch({ type: "setDensity", density })}
            onRole={(role) => dispatch({ type: "setRole", role })}
            onOpenPalette={openPalette}
            onInspectDeck={setSelectedDeck}
            onAnalysisSourceChange={setAnalysisSource}
            onImportReport={() => fileInput.current?.click()}
          />
        )}
        {(view === "decks" || view === "import") && <DecksView onInspectFixture={setSelectedDeck} />}
        {view === "games" && (
          <section className="workspace-panel" aria-labelledby="games-title">
            <div className="section-title"><h2 id="games-title">Multiplayer games</h2><span className="status-pill"><span aria-hidden="true">◌</span>Planned multiplayer</span></div>
            <p className="setting-note">Shared tables are not built yet. Use the local sample table from Home or Table in the meantime.</p>
            <a className="button primary" href={tabletopUrl}>Open tabletop <Icon name="arrow" /></a>
          </section>
        )}
        {view === "system" && <SystemView depth={workspace.depth} density={workspace.density} role={workspace.role} onDepth={(depth) => dispatch({ type: "setDepth", depth })} onDensity={(density) => dispatch({ type: "setDensity", density })} onRole={(role) => dispatch({ type: "setRole", role })} />}
        {view === "lab" && (
          <div className="analysis-view">
            <div className="analysis-source">
              <div><span className="context-tag">{imported ? "Imported report" : "Sample data"}</span><p>{imported ? "Opened from this device. Reloading clears the report." : "Representative matchups. Import a Forge report to inspect a real run."}</p></div>
              {imported && <button className="button" type="button" onClick={showSampleData}>Back to sample data</button>}
            </div>
            {readingReport && <p className="import-notice" role="status">Reading report…</p>}
            {importError && <p className="import-notice import-error" role="alert">{importError}{imported && " The previous report is still displayed."}</p>}
            {imported ? <ReportView key={imported.revision} report={imported.report} fileName={imported.fileName} /> : <SampleAnalysis />}
            <details className="cli-panel"><summary>Generate a Forge report</summary><p>Run the CLI with a local Java runtime and Forge JAR. Import the resulting <code>report.json</code>.</p><pre>npm run simulate -- --help</pre></details>
          </div>
        )}
        <footer className="page-footer"><span>DeckLab <span className="quiet-divider">/</span> In development</span><a href="#system">System</a></footer>
      </main>
      {selectedDeck && <DeckDialog deck={selectedDeck} onClose={() => setSelectedDeck(null)} />}
      <CommandPalette
        state={paletteState}
        commands={paletteCommands}
        onQueryChange={(query) => setPaletteState((state) => reducePaletteState(state, { type: "setQuery", query }, paletteCommands))}
        onMove={(delta) => setPaletteState((state) => reducePaletteState(state, { type: "move", delta }, paletteCommands))}
        onHoverIndex={(index) => setPaletteState((state) => reducePaletteState(state, { type: "setActiveIndex", index }, paletteCommands))}
        onExecute={executePalette}
        onApplySuggestion={(suggestion) => setPaletteState((state) => reducePaletteState(state, { type: "applySuggestion", suggestion }, paletteCommands))}
        onClose={closePalette}
      />
    </div>
  );
}

function SampleAnalysis() {
  const [filter, setFilter] = useState("all");
  const matchups = filter === "all" ? sampleMatchups : sampleMatchups.filter((matchup) => matchup.name === filter);
  const rate = (sampleResults.wins / sampleResults.games * 100).toFixed(1);
  return (
    <>
      <section className="sample-summary" aria-labelledby="sample-title">
        <div className="section-title"><div><h2 id="sample-title">Mono-Green Landfall</h2><p>Standard <span aria-hidden="true">·</span> Best of one</p></div></div>
        <dl className="report-metrics">
          <div><dt>Primary win rate</dt><dd><strong>{rate}%</strong><small>{sampleResults.wins} wins in {sampleResults.games} sample games</small></dd></div>
          <div><dt>Average game length</dt><dd><strong>7.6</strong><small>Turns per game</small></dd></div>
          <div><dt>Land drops by turn 4</dt><dd><strong>84%</strong><small>Reached four land drops</small></dd></div>
          <div><dt>Cards cast per game</dt><dd><strong>8.3</strong><small>Primary deck average</small></dd></div>
        </dl>
      </section>
      <section className="workspace-panel matchup-panel" aria-labelledby="matchups-title">
        <div className="section-title"><h2 id="matchups-title">Matchup results</h2><label><span className="sr-only">Filter matchup</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All matchups</option>{sampleMatchups.map(({ name }) => <option key={name}>{name}</option>)}</select></label></div>
        <ul className="matchup-list">{matchups.map((matchup) => {
          const winRate = matchup.wins / matchup.games * 100;
          return <li key={matchup.name}><div><h3>{matchup.name}</h3><p>{matchup.archetype} · {matchup.games} sample games</p></div><div className="matchup-bar" aria-hidden="true"><i style={{ width: `${winRate}%` }} /></div><strong>{winRate.toFixed(1)}%</strong><p className="matchup-note">{matchup.note}</p></li>;
        })}</ul>
      </section>
      <section className="workspace-panel evidence-panel" aria-labelledby="evidence-title">
        <div className="section-title"><h2 id="evidence-title">Hand size after turn five</h2><span className="context-tag">Sample insight</span></div>
        <p>The sample deck wins less often when it reaches turn five with two cards or fewer in hand.</p>
        <dl className="evidence-bars">{[["Three or more cards", 57], ["Two or fewer cards", 31]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><i style={{ "--bar-width": `${value}%` } as CSSProperties} aria-hidden="true" /><b>{value}%</b></dd></div>)}</dl>
      </section>
    </>
  );
}

export default App;
