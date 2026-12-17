import { GamesView } from "./workspace/GamesView.tsx";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { LabView } from "./dashboard/LabView.tsx";
import type { LabSource } from "./dashboard/lab-model.ts";
import { groupImportedReports, parseReport, validateReportFileSize, type ImportedReportGroup } from "./dashboard/report.ts";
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
  const [importedGroup, setImportedGroup] = useState<ImportedReportGroup | null>(null);
  const [analysisSource, setAnalysisSource] = useState<AnalysisSourceMode>("sample");
  const [labSource, setLabSource] = useState<LabSource>("sample");
  const [importError, setImportError] = useState("");
  const [readingReport, setReadingReport] = useState(false);
  const [paletteState, setPaletteState] = useState<PaletteState>(() => initialPaletteState());
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importModeRef = useRef<"replace" | "append">("replace");
  const importRevision = useRef(0);
  const lastView = useRef(view);
  const paletteReturnFocus = useRef<HTMLElement | null>(null);

  const imported = useMemo(() => {
    if (!importedGroup) return null;
    const first = importedGroup.entries[0];
    return {
      report: { ...first.report, summary: importedGroup.combinedSummary },
      fileName:
        importedGroup.entries.length === 1
          ? first.fileName
          : `${importedGroup.entries.length} grouped reports`,
      revision: importedGroup.revision,
    };
  }, [importedGroup]);

  const paletteCommands = useMemo(
    () => buildPaletteCommands({ role: workspace.role, destination: view, hasImportedReport: Boolean(imported) }),
    [workspace.role, view, imported],
  );

  const openPalette = useCallback((event?: { currentTarget?: EventTarget | null }) => {
    // A tapped button isn't focused on iOS Safari; prefer the clicked element over activeElement.
    const trigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement;
    paletteReturnFocus.current = trigger instanceof HTMLElement ? trigger : null;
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
    document.querySelector(".view-body")?.scrollTo(0, 0);
  }, [view, wsView.documentTitle]);

  function triggerReportImport(mode: "replace" | "append" = "replace") {
    importModeRef.current = mode;
    fileInput.current?.click();
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0) return;
    const mode = importModeRef.current;
    importModeRef.current = "replace";
    const revision = ++importRevision.current;
    setImportError("");
    setReadingReport(true);
    window.location.hash = "lab";
    try {
      const parsedEntries = [];
      for (const file of files) {
        validateReportFileSize(file.name, file.size);
        let contents: string;
        try {
          contents = await file.text();
        } catch {
          throw new Error(`"${file.name}" could not be opened. Choose a readable local Forge report.`);
        }
        parsedEntries.push({ fileName: file.name, report: parseReport(contents) });
      }
      const nextGroup = groupImportedReports({
        existing: importedGroup,
        incoming: parsedEntries,
        mode,
        revision,
      });
      if (revision === importRevision.current) {
        setImportedGroup(nextGroup);
        setAnalysisSource("import");
        setLabSource("import");
      }
    } catch (error) {
      if (revision === importRevision.current) {
        setImportError(error instanceof Error ? error.message : "The report could not be opened.");
        setLabSource("import");
      }
    } finally {
      if (revision === importRevision.current) setReadingReport(false);
    }
  }

  function importForgeRun(reportJson: string, label: string) {
    const revision = ++importRevision.current;
    setImportError("");
    try {
      const report = parseReport(reportJson);
      const incoming = [{ fileName: `${label}.json`, report }];
      // Stack runs that share the primary deck as matchups; otherwise start fresh.
      const sameDeck = importedGroup !== null && importedGroup.primarySha256 !== null
        && importedGroup.primarySha256 === (report.provenance.primaryDeckPin?.sha256 ?? null);
      const nextGroup = groupImportedReports({ existing: importedGroup, incoming, mode: sameDeck ? "append" : "replace", revision });
      setImportedGroup(nextGroup);
      setAnalysisSource("import");
      setLabSource("import");
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "The Forge run could not be loaded.");
    }
  }

  function clearImportedReports() {
    importRevision.current++;
    setReadingReport(false);
    setImportedGroup(null);
    setAnalysisSource("sample");
    setLabSource("sample");
    setImportError("");
  }

  function handleLabSourceChange(nextSource: LabSource) {
    setLabSource(nextSource);
    setImportError("");
    if (nextSource === "sample" || nextSource === "import") {
      setAnalysisSource(nextSource);
    }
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
        setLabSource(intent.source);
        if (view !== "home" && view !== "lab") {
          window.location.hash = "lab";
        }
        return;
      case "importReport":
        triggerReportImport("replace");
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
  const importButton = <button className="button" type="button" disabled={readingReport} onClick={() => triggerReportImport("replace")}><Icon name="upload" /> Import report</button>;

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
          <a className="rail-system" href="#system" aria-current={view === "system" ? "page" : undefined}><Icon name="system" /><span>System</span></a>
        </div>
      </aside>
      <main className="main-content">
        <header className="top-bar">
          <h1 id="page-title" ref={heading} tabIndex={-1}>{wsView.title}</h1>
          {workspace.role === "guest" && <span className="status-pill role-pill" title="Role preview only changes what this prototype shows.">{wsView.roleLabel}</span>}
          <div className="top-bar-actions">
            {view === "lab" && importButton}
            <button className="top-palette-btn" type="button" onClick={openPalette} aria-label="Open command palette">
              <Icon name="search" />
              <span>Search or jump to…</span>
              <kbd>⌘K</kbd>
            </button>
            <div className="depth-dial" role="group" aria-label="Depth" title="Depth: how much detail each screen shows">
              {DEPTH_LEVELS.map((level) => <button key={level} type="button" aria-pressed={workspace.depth === level} onClick={() => dispatch({ type: "setDepth", depth: level })}>{DEPTH_NAMES[level]}</button>)}
            </div>
          </div>
        </header>
        <input type="file" accept=".json,application/json" multiple aria-label="Import Forge report" ref={fileInput} onChange={importFile} hidden />
        <div className="view-body" data-view={view}>
        {view === "home" && (
          <HomeView
            depth={workspace.depth}
            role={workspace.role}
            presetId={presetId}
            ffaSeats={ffaSeats}
            imported={imported}
            analysisSource={analysisSource}
            readingReport={readingReport}
            onPresetChange={setPresetId}
            onFfaSeatsChange={(nextSeats) => setFfaSeats(clampFfaSeats(nextSeats))}
            onInspectDeck={setSelectedDeck}
            onAnalysisSourceChange={(next) => { setAnalysisSource(next); setLabSource(next); }}
            onImportReport={() => triggerReportImport("replace")}
          />
        )}
        {(view === "decks" || view === "import") && <DecksView onInspectFixture={setSelectedDeck} importRequested={view === "import"} />}
        {view === "games" && <GamesView />}
        {view === "system" && <SystemView depth={workspace.depth} density={workspace.density} role={workspace.role} onDepth={(depth) => dispatch({ type: "setDepth", depth })} onDensity={(density) => dispatch({ type: "setDensity", density })} onRole={(role) => dispatch({ type: "setRole", role })} />}
        {view === "lab" && (
          <LabView
            depth={workspace.depth}
            source={labSource}
            importedGroup={importedGroup}
            readingReport={readingReport}
            importError={importError}
            onSourceChange={handleLabSourceChange}
            onImportReports={triggerReportImport}
            onClearImported={clearImportedReports}
            onForgeReport={importForgeRun}
          />
        )}
        </div>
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

export default App;
