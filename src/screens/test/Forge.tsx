// Full-rules AI games in this tab or through the optional local Java process.
import { FileUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cardStore } from "../../cards/store.ts";
import { groupImportedReports, parseReport, validateReportFileSize, type ImportedReportGroup } from "../../forge/report.ts";
import { exportDeck } from "../../deck/export.ts";
import type { ForgeJob, ForgeLabStatus } from "../../forge/jobs.ts";
import type { SimulationReport } from "../../forge/types.ts";
import { downloadSize, parseManifest, type Manifest } from "../../forge/web/assets.ts";
import { errorText } from "../../format.ts";
import { Button, IconButton, Segmented, toast } from "../../ui/index.tsx";
import { defaultOpponents, findDeck, kindOf, loadDeck, type DeckInfo } from "../shared/decks.ts";
import { DeckArt, DeckPicker } from "../shared/DeckPicker.tsx";
import { ForgeReport } from "./ForgeReport.tsx";

const JOB = "decklab.forge-job";
const POLL_MS = 1500;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/forge/${path}`, init);
  if (!response.headers.get("content-type")?.includes("json")) throw new Error("The local app did not answer.");
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? "Forge refused the request.");
  return data;
}

interface ReportFile { readonly fileName: string; readonly text: string }
/** The latest reports stay with the deck they were opened for. */
const reportKey = (deckId: string) => `decklab.forge-report.${deckId}`;
function keepReport(deckId: string, files: readonly ReportFile[] | null) {
  try {
    if (files) localStorage.setItem(reportKey(deckId), JSON.stringify(files));
    else localStorage.removeItem(reportKey(deckId));
  } catch { /* too big or blocked: it is gone after a reload */ }
}
const group = (files: readonly ReportFile[]) => groupImportedReports({ existing: null, incoming: files.map(({ fileName, text }) => ({ fileName, report: parseReport(text) })), mode: "replace", revision: 1 });
function keptReport(deckId: string): ImportedReportGroup | null {
  try { return group(JSON.parse(localStorage.getItem(reportKey(deckId))!)); } catch { return null; }
}

async function forgeDeck(id: string) {
  const deck = await loadDeck(id);
  return { name: deck.name.slice(0, 80), dck: exportDeck(deck, cardStore.lookup, "forge") };
}

/** A module holding one try_table, the exception opcode the engine is compiled with. Older browsers reject it. */
const TRY_TABLE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 8, 1, 6, 0, 31, 64, 0, 11, 11]);

async function browserEngine(): Promise<Manifest | string> {
  if (!globalThis.isSecureContext) return "Browser Forge needs HTTPS or localhost.";
  if (!globalThis.crossOriginIsolated) return "This host lacks the isolation headers Forge needs. GitHub Pages can’t set them.";
  if (typeof SharedArrayBuffer === "undefined" || typeof DecompressionStream === "undefined" || typeof WebAssembly === "undefined" || !WebAssembly.validate(TRY_TABLE) || !AbortSignal.any) {
    return "This browser lacks features Forge needs. Try a current desktop browser.";
  }
  try {
    const response = await fetch("./forge-web/manifest.json", { cache: "no-cache" });
    if (response.status === 404 || response.headers.get("content-type")?.includes("text/html")) return "This build doesn’t include the browser engine.";
    if (!response.ok) throw new Error();
    const manifest = await response.json();
    try { return parseManifest(manifest); } catch (error) { return errorText(error); }
  } catch { return "Couldn’t read the Forge download list. Check your connection and try again."; }
}

interface Engines { browser: Manifest | string; java: ForgeLabStatus | null }

export function Forge({ deck }: { deck: DeckInfo }) {
  const [status, setStatus] = useState<Engines | null>(null);
  const [report, setReport] = useState(() => keptReport(deck.id));
  const file = useRef<HTMLInputElement>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus(null);
    void Promise.all([browserEngine(), api<ForgeLabStatus>("status").catch(() => null)])
      .then(([browser, java]) => { if (active) setStatus({ browser, java }); });
    return () => { active = false; };
  }, [attempt]);

  const open = (files: readonly ReportFile[]) => { setReport(group(files)); keepReport(deck.id, files); };
  const close = () => {
    let kept: string | null = null;
    try { kept = localStorage.getItem(reportKey(deck.id)); } catch { /* nothing was kept */ }
    keepReport(deck.id, null);
    setReport(null);
    toast("Report closed", { action: { label: "Undo", run: () => { setReport(report); if (kept) keepReport(deck.id, JSON.parse(kept)); } } });
  };
  const read = async (files: readonly File[]) => {
    try {
      open(await Promise.all(files.map(async (item) => { validateReportFileSize(item.name, item.size); return { fileName: item.name, text: await item.text() }; })));
    } catch (error) {
      toast(errorText(error), { tone: "bad", ms: 7000 });
    }
  };

  return (
    <div className="ts-forge">
      {status === null ? <p className="muted" role="status">Looking for Forge</p>
        : typeof status.browser !== "string" || status.java?.ready
          ? <Runner key={deck.id} deck={deck} manifest={typeof status.browser === "string" ? null : status.browser} java={!!status.java?.ready}
              onReport={(result) => open([{ fileName: "report.json", text: JSON.stringify(result) }])} />
          : <div>
              <p>{status.browser}</p>
              <Button onClick={() => retry(attempt + 1)}>Check again</Button>
              <details className="ts-more">
                <summary>Run Forge locally</summary>
                <p>In the DeckLab source folder, run <code>npm ci</code>, then <code>npm run forge:install</code> and <code>npm run dev</code>. Open the localhost address.</p>
                <p>For Java Forge on macOS or Linux, run <code>scripts/setup-forge.sh</code> instead of installing the browser engine.</p>
                {status.java && <p className="ts-stale small">{status.java.problems.join(" ")}</p>}
              </details>
            </div>}
      {status?.java?.ready && typeof status.browser === "string" && <p className="muted small">Using local Java Forge. {status.browser}</p>}
      <div className="row wrap ts-import">
        <Button variant="ghost" onClick={() => file.current!.click()}><FileUp />Open Forge reports</Button>
        <input ref={file} type="file" accept=".json,application/json" multiple hidden onChange={(event) => { const picked = [...(event.target.files ?? [])]; event.target.value = ""; if (picked.length) void read(picked); }} />
      </div>
      {report && <ForgeReport key={report.entries.map((entry) => entry.report.provenance.completedAt).join()} group={report} close={<IconButton label="Close report" onClick={close}><X /></IconButton>} />}
      <p className="muted small ts-caveat">Forge plays by the full rules, but its AI is not a strong pilot and cards with script warnings may misbehave. Treat the numbers as playtest estimates.</p>
      {status && typeof status.browser !== "string" && <p className="muted small"><a href={status.browser.sourceUrl} target="_blank" rel="noreferrer">Manabrew and Forge source</a> · <a href="./forge-web/NOTICE.txt" target="_blank" rel="noreferrer">Licenses</a></p>}
    </div>
  );
}

const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1) + " MB";

function Runner({ deck, manifest, java, onReport }: {
  deck: DeckInfo; manifest: Manifest | null; java: boolean; onReport: (report: SimulationReport) => void;
}) {
  const [mode, setMode] = useState<"browser" | "java">(manifest ? "browser" : "java");
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ loaded: number } | { finished: number } | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => () => { controller.current?.abort(); }, []);
  const [opponentId, setOpponentId] = useState(() => defaultOpponents(kindOf(deck), 1, deck.id)[0]);
  const [games, setGames] = useState("5");
  const [job, setJob] = useState<ForgeJob | null>(null);
  const [jobId, setJobId] = useState(() => { try { return java ? sessionStorage.getItem(JOB) : null; } catch { return null; } });
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [picking, setPicking] = useState(false);
  const opponent = findDeck(opponentId);
  const follow = (id: string | null) => { setJobId(id); try { if (id) sessionStorage.setItem(JOB, id); else sessionStorage.removeItem(JOB); } catch { /* a reload loses track of the run */ } };

  useEffect(() => {
    if (!jobId) return;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const poll = async () => {
      try {
        const next = await api<ForgeJob>(`runs/${jobId}`);
        if (over) return;
        setJob(next);
        if (next.state === "queued" || next.state === "running") { timer = setTimeout(poll, POLL_MS); return; }
        if (next.report) onReport(next.report);
        else if (next.state === "failed") toast(`Forge stopped: ${next.error}`, { tone: "bad", ms: 8000 });
      } catch { /* the local app restarted and forgot this run */ }
      if (!over) { follow(null); setJob(null); setStopping(false); }
    };
    void poll();
    return () => { over = true; clearTimeout(timer); };
  }, [jobId]);

  const go = async () => {
    const run = new AbortController();
    controller.current = run;
    setProblem("");
    setBusy(true);
    if (mode === "browser") setProgress({ loaded: 0 });
    try {
      const [primary, other] = await Promise.all([forgeDeck(deck.id), forgeDeck(opponentId)]);
      if (run.signal.aborted) return;
      if (manifest && mode === "browser") {
        const { playInBrowser } = await import("../../forge/web/manabrew.ts");
        const result = await playInBrowser(manifest, primary, other, Number(games), run.signal,
          (loaded) => { if (!run.signal.aborted) setProgress({ loaded }); },
          (finished) => { if (!run.signal.aborted) setProgress({ finished }); });
        if (result.games.length) onReport(result);
      } else {
        const started = await api<ForgeJob>("runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ primary, opponent: other, games: Number(games) }) });
        setJob(started);
        follow(started.id);
      }
    } catch (error) {
      if (!run.signal.aborted) setProblem(errorText(error));
    } finally {
      if (controller.current === run) {
        controller.current = null;
        setProgress(null);
        setBusy(false);
      }
    }
  };

  const stop = () => {
    if (progress) {
      controller.current?.abort();
      if ("loaded" in progress) {
        controller.current = null;
        setProgress(null);
        setBusy(false);
      }
      return;
    }
    setStopping(true);
    api<ForgeJob>(`runs/${jobId}`, { method: "DELETE" }).catch((error) => { setStopping(false); toast(errorText(error), { tone: "bad" }); });
  };

  const running = jobId !== null || !!progress;
  const size = manifest ? downloadSize(manifest) : 0;
  return (
    <>
      <div className="ts-controls">
        <button type="button" className="ts-versus" onClick={() => setPicking(true)} disabled={running || busy}>
          <span className="ts-thumb"><DeckArt deck={opponent} /></span><span className="truncate">Against <strong>{opponent?.name ?? "a deck"}</strong></span><span className="muted small">Change</span>
        </button>
        {!running && manifest && java && <Segmented<"browser" | "java"> label="Engine" value={mode} onChange={(next) => { setProblem(""); setMode(next); }} options={[{ value: "browser", label: "Browser" }, { value: "java", label: "Java" }]} />}
        {!running && <Segmented label="Games" value={games} onChange={setGames} options={["5", "20", "50"].map((value) => ({ value, label: `${value} games` }))} />}
        <span className="spacer" />
        {progress ? <>
          {"loaded" in progress
            ? <><progress max={size} value={progress.loaded} aria-label="Forge download" /><span className="muted small num" role="status">{progress.loaded === size ? "Starting Forge" : `Loading Forge · ${mb(progress.loaded)} of ${mb(size)}`}</span></>
            : <><progress max={Number(games)} value={progress.finished} aria-label="Forge games finished" /><span className="muted small num" role="status">{progress.finished} of {games}</span></>}
          <Button onClick={stop}>Stop</Button>
        </> : jobId
          ? <><progress max={job?.requestedGames ?? 1} value={job && job.finishedGames > 0 ? job.finishedGames : undefined} aria-label="Forge games finished" />{job && <span className="muted small truncate ts-job" title={`${job.primaryName} vs ${job.opponentName}`}>{job.primaryName} vs {job.opponentName}</span>}<span className="muted small num" role="status">{job ? `${job.finishedGames} of ${job.requestedGames}` : "Starting Forge"}</span><Button disabled={stopping} onClick={stop}>Stop</Button></>
          : <Button variant="primary" size="lg" disabled={busy || !opponent} onClick={() => void go()}>{busy ? "Starting Forge" : problem ? "Try again" : `Play ${games} games`}</Button>}
        {picking && <DeckPicker title="Choose the other deck" kind={kindOf(deck)} chosen={[opponentId]} onPick={([id]) => setOpponentId(id)} onClose={() => setPicking(false)} />}
      </div>
      {!running && manifest && mode === "browser" && <p className="muted small">First run downloads {mb(size)}. Leaving Forge stops the games.</p>}
      {problem && <p role="alert" className="ts-stale">{problem}</p>}
    </>
  );
}
