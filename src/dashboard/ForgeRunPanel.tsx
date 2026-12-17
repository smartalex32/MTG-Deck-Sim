import { useEffect, useMemo, useRef, useState } from "react";
import { draftToForgeDck } from "../decks/forge-deck.ts";
import type { DeckDraft } from "../decks/import.ts";
import { cardCatalog, useCatalogVersion } from "../decks/live-catalog.ts";
import { createBrowserDraftStorage } from "../decks/storage.ts";

interface ForgeStatus {
  readonly ready: boolean;
  readonly forgeJar: string | null;
  readonly problems: readonly string[];
}

interface ForgeJobView {
  readonly id: string;
  readonly state: "queued" | "running" | "done" | "failed";
  readonly primaryName: string;
  readonly opponentName: string;
  readonly requestedGames: number;
  readonly finishedGames: number;
  readonly error: string | null;
  readonly report: unknown;
}

type StatusState = { kind: "loading" } | { kind: "offline" } | { kind: "loaded"; status: ForgeStatus };

const POLL_MS = 1500;

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Request failed (HTTP ${response.status}).`);
  return body;
}

function deckIssues(draft: DeckDraft): string[] {
  const issues: string[] = [];
  const unresolved = draft.unresolvedEntries.filter((entry) => !entry.removed).length;
  if (unresolved > 0) issues.push(`${unresolved} unresolved line${unresolved === 1 ? "" : "s"} left out`);
  if (!draft.cards.some((card) => card.commander || card.section === "commander")) issues.push("no commander set");
  return issues;
}

export interface ForgeRunPanelProps {
  /** Receives the finished run's report.json text for the Lab to import. */
  readonly onReport: (reportJson: string, label: string) => void;
}

/** Lab panel that runs two saved decks against each other in the local Forge install. */
export function ForgeRunPanel({ onReport }: ForgeRunPanelProps) {
  const catalogVersion = useCatalogVersion();
  const drafts = useMemo(() => createBrowserDraftStorage().loadDrafts(), []);
  const [status, setStatus] = useState<StatusState>({ kind: "loading" });
  const [primaryId, setPrimaryId] = useState(drafts[0]?.id ?? "");
  const [opponentId, setOpponentId] = useState(drafts[1]?.id ?? drafts[0]?.id ?? "");
  const [games, setGames] = useState("10");
  const [seed, setSeed] = useState("");
  const [job, setJob] = useState<ForgeJobView | null>(null);
  const [error, setError] = useState("");
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onReportRef = useRef(onReport);
  onReportRef.current = onReport;

  function refreshStatus() {
    setStatus({ kind: "loading" });
    fetch("/api/forge/status")
      .then((response) => readJson<ForgeStatus>(response))
      .then((next) => setStatus({ kind: "loaded", status: next }))
      .catch(() => setStatus({ kind: "offline" }));
  }

  useEffect(() => {
    refreshStatus();
    return () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, []);

  const primary = drafts.find((draft) => draft.id === primaryId) ?? null;
  const opponent = drafts.find((draft) => draft.id === opponentId) ?? null;
  const gameCount = Number(games);
  const validGames = Number.isSafeInteger(gameCount) && gameCount >= 1 && gameCount <= 100;
  const seedValue = seed.trim() === "" ? null : Number(seed);
  const validSeed = seedValue === null || (Number.isSafeInteger(seedValue) && seedValue >= 0);
  const running = job !== null && (job.state === "queued" || job.state === "running");
  const ready = status.kind === "loaded" && status.status.ready;
  // catalogVersion: issue counts refresh as Scryfall cards resolve.
  const primaryIssues = useMemo(() => (primary ? deckIssues(primary) : []), [primary, catalogVersion]);
  const opponentIssues = useMemo(() => (opponent ? deckIssues(opponent) : []), [opponent, catalogVersion]);

  function poll(id: string) {
    fetch(`/api/forge/runs/${encodeURIComponent(id)}`)
      .then((response) => readJson<ForgeJobView>(response))
      .then((next) => {
        setJob(next);
        if (next.state === "done" && next.report) {
          onReportRef.current(JSON.stringify(next.report), `${next.primaryName} vs ${next.opponentName}`);
        } else if (next.state === "failed") {
          setError(next.error ?? "The Forge run failed.");
        } else {
          pollTimer.current = setTimeout(() => poll(id), POLL_MS);
        }
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Lost contact with the dev server."));
  }

  function startRun() {
    if (!primary || !opponent || !validGames || !validSeed) return;
    setError("");
    const body = {
      primary: { name: primary.name, dck: draftToForgeDck(primary, cardCatalog).text },
      opponent: { name: opponent.name, dck: draftToForgeDck(opponent, cardCatalog).text },
      games: gameCount,
      seed: seedValue,
    };
    fetch("/api/forge/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then((response) => readJson<ForgeJobView>(response))
      .then((next) => {
        setJob(next);
        poll(next.id);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not start the run."));
  }

  if (status.kind === "loading") {
    return <section className="workspace-panel lab-run" aria-busy="true"><p className="lab-muted-sm">Checking for a local Forge install…</p></section>;
  }

  if (status.kind === "offline") {
    return (
      <section className="workspace-panel lab-run" aria-labelledby="lab-run-title">
        <h3 id="lab-run-title">Forge runs need the local dev server</h3>
        <p className="lab-muted-sm">
          This page has no Forge endpoint, which is expected on the hosted site. Run DeckLab on your computer with{" "}
          <code>npm run dev</code> to play decks against each other in Forge.
        </p>
        <button className="button lab-btn-sm" type="button" onClick={refreshStatus}>Check again</button>
      </section>
    );
  }

  if (!status.status.ready) {
    return (
      <section className="workspace-panel lab-run" aria-labelledby="lab-run-title">
        <h3 id="lab-run-title">Set up Forge to run matchups</h3>
        <ul className="lab-run-problems">
          {status.status.problems.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
        <p className="lab-muted-sm">From the project folder, run this once (it downloads Java 17 and Forge into <code>.tools/</code>), then check again:</p>
        <pre>./scripts/setup-forge.sh</pre>
        <button className="button lab-btn-sm" type="button" onClick={refreshStatus}>Check again</button>
      </section>
    );
  }

  if (drafts.length === 0) {
    return (
      <section className="workspace-panel lab-run" aria-labelledby="lab-run-title">
        <h3 id="lab-run-title">Save two decks first</h3>
        <p className="lab-muted-sm">
          Paste decklists in <a href="#import">Import</a> while signed in. Saved Deck drafts show up here so you can run them against each other.
        </p>
      </section>
    );
  }

  const progressPct = job ? Math.round((job.finishedGames / job.requestedGames) * 100) : 0;

  return (
    <section className="workspace-panel lab-run" aria-labelledby="lab-run-title">
      <div className="lab-run-head">
        <h3 id="lab-run-title">Run a Commander matchup in Forge</h3>
        <span className="lab-muted-xs lab-mono">{status.status.forgeJar}</span>
      </div>
      <p className="lab-muted-sm">
        Forge's AI plays both decks 1v1 on this computer. Results load into the Lab when the run finishes. Runs against the same
        primary deck stack up as separate matchups.
      </p>

      <div className="lab-run-grid">
        <div className="import-field-row">
          <label htmlFor="lab-run-primary">Your deck</label>
          <select id="lab-run-primary" value={primaryId} disabled={running} onChange={(event) => setPrimaryId(event.target.value)}>
            {drafts.map((draft) => <option key={draft.id} value={draft.id}>{draft.name}</option>)}
          </select>
          {primaryIssues.length > 0 && <small className="lab-run-warn">{primaryIssues.join(" · ")}</small>}
        </div>
        <div className="import-field-row">
          <label htmlFor="lab-run-opponent">Opponent</label>
          <select id="lab-run-opponent" value={opponentId} disabled={running} onChange={(event) => setOpponentId(event.target.value)}>
            {drafts.map((draft) => <option key={draft.id} value={draft.id}>{draft.name}</option>)}
          </select>
          {opponentIssues.length > 0 && <small className="lab-run-warn">{opponentIssues.join(" · ")}</small>}
        </div>
        <div className="import-field-row">
          <label htmlFor="lab-run-games">Games (1–100)</label>
          <input id="lab-run-games" type="number" inputMode="numeric" min={1} max={100} value={games} disabled={running} onChange={(event) => setGames(event.target.value)} />
        </div>
        <div className="import-field-row">
          <label htmlFor="lab-run-seed">Seed (optional)</label>
          <input id="lab-run-seed" type="number" inputMode="numeric" min={0} placeholder="Random" value={seed} disabled={running} onChange={(event) => setSeed(event.target.value)} />
        </div>
      </div>

      <div className="lab-run-actions">
        <button
          className="button primary"
          type="button"
          disabled={running || !primary || !opponent || !validGames || !validSeed}
          onClick={startRun}
        >
          {running ? "Running…" : "Run matchup"}
        </button>
        {!validGames && <small className="lab-run-warn">Enter 1–100 games.</small>}
        {!validSeed && <small className="lab-run-warn">Seed must be a whole number of 0 or more.</small>}
      </div>

      {job && (
        <div className="lab-run-progress" role="status" aria-live="polite">
          <div className="lab-mtr lab-mtr-xs" aria-hidden="true"><i style={{ width: `${progressPct}%` }} /></div>
          <p className="lab-muted-xs">
            {job.primaryName} vs {job.opponentName}: {job.finishedGames}/{job.requestedGames} games
            {job.state === "queued" ? " · waiting for the previous run" : ""}
            {job.state === "done" ? " · loaded into the Lab" : ""}
            {job.state === "failed" ? " · failed" : ""}
          </p>
        </div>
      )}
      {error && <p className="import-notice import-error" role="alert">{error}</p>}
    </section>
  );
}
