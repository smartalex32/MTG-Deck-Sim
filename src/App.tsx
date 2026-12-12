import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import landfall from "../fixtures/mono-green-landfall.dck?raw";
import dimir from "../fixtures/dimir-midrange.dck?raw";
import aesiArt from "./prototypes/tabletop-art/aesi.jpg";
import yurikoArt from "./prototypes/tabletop-art/yuriko.jpg";
import muldrothaArt from "./prototypes/tabletop-art/muldrotha.jpg";
import forestArt from "./prototypes/tabletop-art/forest.jpg";
import islandArt from "./prototypes/tabletop-art/island.jpg";
import { ReportView } from "./dashboard/ReportView.tsx";
import { maxReportBytes, parseReport, type ImportedReport } from "./dashboard/report.ts";
import { readFixtureDeck, sampleMatchups, sampleResults } from "./dashboard/sample.ts";

const presets = [
  { id: "commander", name: "Commander · 4 seats" },
  { id: "six", name: "Commander · 6 seats" },
  { id: "two", name: "Two-Headed Giant · 4 seats" },
  { id: "three", name: "Three-Headed Giant · 6 seats" },
  { id: "pinnacle", name: "Pinnacle · 5 fixed seats" },
];

const deckFixtures = [
  { name: "Mono-Green Landfall", art: forestArt, type: "Landfall", cards: readFixtureDeck(landfall) },
  { name: "Dimir Midrange", art: islandArt, type: "Midrange", cards: readFixtureDeck(dimir) },
];

type DeckFixture = (typeof deckFixtures)[number];
type View = "workspace" | "decks" | "simulations";
type IconName = View | "tabletop" | "arrow" | "upload" | "close";
const viewNames: Record<View, string> = { workspace: "Workspace", decks: "Decks", simulations: "Simulations" };
const paths: Record<IconName, ReactNode> = {
  workspace: <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/></>,
  tabletop: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 17v3m10-3v3M9 8h6m-6 5h6"/></>,
  decks: <><rect x="8" y="3" width="12" height="16" rx="2"/><path d="M4 7v12a2 2 0 002 2h10m-4-12h4m-4 4h4"/></>,
  simulations: <><path d="M4 4v16h16M8 14l4-4 3 2 5-6"/><path d="M16 6h4v4"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  upload: <><path d="M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
};

function Icon({ name }: { name: IconName }) {
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function currentView(): View {
  const view = window.location.hash.slice(1);
  return view === "decks" || view === "simulations" ? view : "workspace";
}

function App() {
  const [view, setView] = useState(currentView);
  const [preset, setPreset] = useState(presets[0].id);
  const [selectedDeck, setSelectedDeck] = useState<DeckFixture | null>(null);
  const [imported, setImported] = useState<{ report: ImportedReport; fileName: string; revision: number } | null>(null);
  const [importError, setImportError] = useState("");
  const [readingReport, setReadingReport] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importRevision = useRef(0);
  const lastView = useRef(view);

  useEffect(() => {
    const onHashChange = () => setView(currentView());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    document.title = `DeckLab · ${viewNames[view]}`;
    if (lastView.current === view) return;
    lastView.current = view;
    heading.current?.focus();
    window.scrollTo(0, 0);
  }, [view]);

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const revision = ++importRevision.current;
    setImportError("");
    setReadingReport(true);
    window.location.hash = "simulations";
    try {
      if (file.size > maxReportBytes) throw new Error("The report is larger than 16 MB. Choose a smaller Forge run report.");
      let contents: string;
      try {
        contents = await file.text();
      } catch {
        throw new Error("This file could not be opened. Choose a readable local Forge report.");
      }
      const report = parseReport(contents);
      if (revision === importRevision.current) setImported({ report, fileName: file.name, revision });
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
    setImportError("");
  }

  const tabletopUrl = `tabletop/?preset=${preset}`;
  const importButton = <button className="button" type="button" disabled={readingReport} onClick={() => fileInput.current?.click()}><Icon name="upload" /> Import report</button>;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#page-title" onClick={(event) => { event.preventDefault(); heading.current?.focus(); }}>Skip to content</a>
      <aside className="shell-rail">
        <a className="wordmark" href="#workspace" aria-label="DeckLab workspace"><span className="logo-mark" aria-hidden="true" />DeckLab</a>
        <nav className="primary-nav" aria-label="Primary navigation">
          {Object.entries(viewNames).map(([key, label]) => <a key={key} href={`#${key}`} aria-current={view === key ? "page" : undefined}><Icon name={key as View} /><span>{label}</span></a>)}
          <a href={tabletopUrl}><Icon name="tabletop" /><span>Tabletop</span></a>
        </nav>
        <span className="shell-status"><span aria-hidden="true" /> Local preview</span>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <h1 id="page-title" ref={heading} tabIndex={-1}>{viewNames[view]}</h1>
          {view === "simulations" && importButton}
        </header>
        <input type="file" accept=".json,application/json" aria-label="Import Forge report" ref={fileInput} onChange={importFile} hidden />
        {view === "workspace" && (
          <>
            <section className="table-launch" aria-labelledby="launch-title">
              <div className="launch-copy">
                <div className="context-tag">Local sample table</div>
                <h2 id="launch-title">Commander tabletop</h2>
                <p>Scout the table, manage your cards, and resolve each play by hand.</p>
                <div className="launch-controls">
                  <label htmlFor="launch-preset">Game preset</label>
                  <div className="launch-options">
                    <select id="launch-preset" value={preset} onChange={(event) => setPreset(event.target.value)}>{presets.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select>
                    <a className="button primary" href={tabletopUrl}>Open tabletop <Icon name="arrow" /></a>
                  </div>
                </div>
                <div className="launch-footer"><a href={`${tabletopUrl}&walkthroughs=1`}>Try a walkthrough</a><span>Resets on reload</span></div>
              </div>
              <div className="launch-art" aria-hidden="true">
                <img className="fan-left" src={yurikoArt} alt="" width="488" height="680" />
                <img className="fan-right" src={muldrothaArt} alt="" width="488" height="680" />
                <img className="fan-center" src={aesiArt} alt="" width="488" height="680" />
              </div>
            </section>
            <div className="workspace-row">
              <section className="workspace-panel" aria-labelledby="fixtures-title">
                <div className="section-title"><h2 id="fixtures-title">Sample decklists</h2><a href="#decks" className="action-link">All decks <Icon name="arrow" /></a></div>
                <DeckList onInspect={setSelectedDeck} />
              </section>
              <section className="workspace-panel report-promo" aria-labelledby="preview-title">
                <div className="section-title"><h2 id="preview-title">Playtest analysis</h2><span className="context-tag">{imported ? "Imported report" : "Sample data"}</span></div>
                <div className="promo-main">
                  <strong>{imported ? (imported.report.summary.primaryWinRate === null ? "—" : `${(imported.report.summary.primaryWinRate * 100).toFixed(1)}%`) : `${(sampleResults.wins / sampleResults.games * 100).toFixed(1)}%`}</strong>
                  <div>Primary win rate<small>{imported ? `${imported.report.summary.primaryWins} wins / ${imported.report.summary.primaryWins + imported.report.summary.opponentWins} decisive games` : `${sampleResults.games} games in the sample suite`}</small></div>
                </div>
                <div className="promo-footer"><a href="#simulations" className="action-link">View analysis <Icon name="arrow" /></a>{importButton}</div>
              </section>
            </div>
          </>
        )}
        {view === "decks" && (
          <section className="workspace-panel decks-view" aria-labelledby="deck-view-title">
            <div className="section-title"><div><h2 id="deck-view-title">Sample decklists</h2><p>Standard fixtures included with the Forge CLI.</p></div></div>
            <DeckList onInspect={setSelectedDeck} />
          </section>
        )}
        {view === "simulations" && (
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
        <footer className="page-footer"><span>DeckLab <span className="quiet-divider">/</span> In development</span><a href="tabletop/tabletop-art/README.md">Card art credits</a></footer>
      </main>
      {selectedDeck && <DeckDialog deck={selectedDeck} onClose={() => setSelectedDeck(null)} />}
    </div>
  );
}

function DeckList({ onInspect }: { onInspect: (deck: DeckFixture) => void }) {
  return <ul className="deck-list">{deckFixtures.map((deck) => (
    <li key={deck.name}>
      <img src={deck.art} alt="" width="48" height="54" />
      <div><h3>{deck.name}</h3><p>Standard <span aria-hidden="true">·</span> {deck.type}</p></div>
      <button className="button deck-button" aria-label={`View decklist for ${deck.name}`} type="button" onClick={() => onInspect(deck)}>View decklist</button>
    </li>
  ))}</ul>;
}

function DeckDialog({ deck, onClose }: { deck: DeckFixture; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  const sections = [["Main deck", deck.cards.main], ["Sideboard", deck.cards.sideboard]] as const;

  return (
    <dialog className="deck-dialog" ref={dialog} aria-labelledby="deck-title" onClose={onClose}>
      <header className="deck-dialog-header"><div><p>Pinned CLI fixture</p><h2 id="deck-title">{deck.name}</h2></div><form method="dialog"><button className="button icon-button" aria-label="Close decklist"><Icon name="close" /></button></form></header>
      <div className="deck-columns">{sections.map(([label, cards]) => (
        <section key={label}><h3>{label} <span>{cards.reduce((total, card) => total + card.quantity, 0)}</span></h3>
          {cards.length ? <ul>{cards.map((card) => <li key={card.name}><b>{card.quantity}</b> {card.name}</li>)}</ul> : <p>No cards</p>}
        </section>
      ))}</div>
    </dialog>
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
