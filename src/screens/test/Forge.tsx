// Full-rules AI games through the local Forge program, and reports it wrote earlier.
import { FileUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cardStore } from "../../cards/store.ts";
import { groupImportedReports, parseReport, validateReportFileSize, type ImportedReportGroup } from "../../dashboard/report.ts";
import { exportDeck } from "../../deck/export.ts";
import type { ForgeJob, ForgeLabStatus } from "../../lab-server/forge-jobs.ts";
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
const message = (error: unknown) => (error instanceof Error ? error.message : "That did not work. Try again.");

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

export function Forge({ deck }: { deck: DeckInfo }) {
  const [status, setStatus] = useState<ForgeLabStatus | "absent" | null>(null);
  const [report, setReport] = useState(() => keptReport(deck.id));
  const file = useRef<HTMLInputElement>(null);
  const check = () => { setStatus(null); api<ForgeLabStatus>("status").then(setStatus, () => setStatus("absent")); };
  useEffect(check, []);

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
      toast(message(error), { tone: "bad", ms: 7000 });
    }
  };

  return (
    <div className="ts-forge">
      {status === null ? <p className="muted" role="status">Looking for Forge</p>
        : status !== "absent" && status.ready ? <Runner key={deck.id} deck={deck} onReport={(job) => open([{ fileName: "report.json", text: JSON.stringify(job.report) }])} />
        : <Missing problems={status === "absent" ? [] : status.problems} onRetry={check} />}
      <div className="row wrap ts-import">
        <Button variant="ghost" onClick={() => file.current!.click()}><FileUp />Open Forge reports</Button>
        <input ref={file} type="file" accept=".json,application/json" multiple hidden onChange={(event) => { const picked = [...(event.target.files ?? [])]; event.target.value = ""; if (picked.length) void read(picked); }} />
      </div>
      {report && <ForgeReport key={report.entries.map((entry) => entry.report.provenance.completedAt).join()} group={report} close={<IconButton label="Close report" onClick={close}><X /></IconButton>} />}
      <p className="muted small ts-caveat">Forge plays by the full rules, but its AI is not a strong pilot and cards with script warnings may misbehave. Treat the numbers as playtest estimates.</p>
    </div>
  );
}

function Missing({ problems, onRetry }: { problems: readonly string[]; onRetry: () => void }) {
  return (
    <div>
      <p>Full-rules games need DeckLab running on your own computer with Forge installed.</p>
      <details className="ts-more">
        <summary>Set it up</summary>
        <ol className="ts-steps">
          <li>Get the DeckLab source and run <code>npm install</code>.</li>
          <li>Run <code>scripts/setup-forge.sh</code>. It downloads Forge and Java into the project folder.</li>
          <li>Run <code>npm run dev</code> and open this page from there.</li>
        </ol>
        {problems.length > 0 && <p className="ts-stale small">{problems.join(" ")}</p>}
        <Button onClick={onRetry}>Check again</Button>
      </details>
    </div>
  );
}

function Runner({ deck, onReport }: { deck: DeckInfo; onReport: (job: ForgeJob) => void }) {
  const [opponentId, setOpponentId] = useState(() => defaultOpponents(kindOf(deck), 1, deck.id)[0]);
  const [games, setGames] = useState("5");
  const [job, setJob] = useState<ForgeJob | null>(null);
  const [jobId, setJobId] = useState(() => { try { return sessionStorage.getItem(JOB); } catch { return null; } });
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
        if (next.report) onReport(next);
        else if (next.state === "failed") toast(`Forge stopped: ${next.error}`, { tone: "bad", ms: 8000 });
      } catch { /* the local app restarted and forgot this run */ }
      if (!over) { follow(null); setJob(null); setStopping(false); }
    };
    void poll();
    return () => { over = true; clearTimeout(timer); };
  }, [jobId]);

  const go = async () => {
    setBusy(true);
    try {
      const [primary, other] = await Promise.all([forgeDeck(deck.id), forgeDeck(opponentId)]);
      const started = await api<ForgeJob>("runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ primary, opponent: other, games: Number(games) }) });
      setJob(started);
      follow(started.id);
    } catch (error) {
      toast(message(error), { tone: "bad" });
    }
    setBusy(false);
  };

  const stop = () => {
    setStopping(true);
    api<ForgeJob>(`runs/${jobId}`, { method: "DELETE" }).catch((error) => { setStopping(false); toast(message(error), { tone: "bad" }); });
  };

  return (
    <div className="ts-controls">
      <button type="button" className="ts-versus" onClick={() => setPicking(true)} disabled={jobId !== null}>
        <span className="ts-thumb"><DeckArt deck={opponent} /></span><span className="truncate">Against <strong>{opponent?.name ?? "a deck"}</strong></span><span className="muted small">Change</span>
      </button>
      {!jobId && <Segmented label="Games" value={games} onChange={setGames} options={["5", "20", "50"].map((value) => ({ value, label: `${value} games` }))} />}
      <span className="spacer" />
      {jobId
        ? <><progress max={job?.requestedGames ?? 1} value={job && job.finishedGames > 0 ? job.finishedGames : undefined} aria-label="Forge games finished" />{job && <span className="muted small truncate ts-job" title={`${job.primaryName} vs ${job.opponentName}`}>{job.primaryName} vs {job.opponentName}</span>}<span className="muted small num" role="status">{job ? `${job.finishedGames} of ${job.requestedGames}` : "Starting Forge"}</span><Button disabled={stopping} onClick={stop}>Stop</Button></>
        : <Button variant="primary" size="lg" disabled={busy || !opponent} onClick={() => void go()}>{busy ? "Starting Forge" : `Play ${games} games`}</Button>}
      {picking && <DeckPicker title="Choose the other deck" kind={kindOf(deck)} chosen={[opponentId]} onPick={([id]) => setOpponentId(id)} onClose={() => setPicking(false)} />}
    </div>
  );
}
