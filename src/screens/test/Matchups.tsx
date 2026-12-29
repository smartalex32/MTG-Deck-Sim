import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, IconButton, Segmented, toast } from "../../ui/index.tsx";
import { defaultOpponents, findDeck, kindOf, loadGameDeck, type DeckInfo, type DeckKind } from "../shared/decks.ts";
import { DeckArt, DeckPicker } from "../shared/DeckPicker.tsx";
import { SIMULATOR_VERSION, runsOf, saveRuns, splitRuns, type Match, type Mode, type Run } from "./history.ts";
import { Results } from "./Results.tsx";
import { newSeed, simulate } from "./sim.ts";

interface Prefs { readonly mode: Mode; readonly games: number; readonly opponents: Partial<Record<DeckKind, readonly string[]>> }
const KEY = "decklab.gauntlet.v2";
const FRESH: Prefs = { mode: "pod", games: 100, opponents: {} };
function readPrefs(): Prefs {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return { ...FRESH, ...JSON.parse(saved) };
    // v1 saved the one-on-one default along with any other choice, so its mode is not a preference.
    return { ...FRESH, ...JSON.parse(localStorage.getItem("decklab.gauntlet.v1") ?? "{}"), mode: FRESH.mode };
  } catch { return FRESH; }
}

const POD = 3;
/** Each opponent alone, or tables of three; a short last table is filled from the starters. */
function matchesOf(mode: Mode, opponents: readonly DeckInfo[], deck: DeckInfo): DeckInfo[][] {
  if (mode === "duel") return opponents.map((opponent) => [opponent]);
  const groups: DeckInfo[][] = [];
  for (let i = 0; i < opponents.length; i += POD) groups.push(opponents.slice(i, i + POD));
  const last = groups[groups.length - 1];
  const spare = defaultOpponents(kindOf(deck), 6, deck.id).filter((id) => !last.some((item) => item.id === id));
  for (let i = 0; last.length < POD; i++) last.push(findDeck(spare[i % spare.length] ?? last[0].id)!);
  return groups;
}

export function Matchups({ deck }: { deck: DeckInfo }) {
  const kind = kindOf(deck);
  const [prefs, setPrefs] = useState(readPrefs);
  const [runs, setRuns] = useState(() => runsOf(deck.id));
  const [live, setLive] = useState<{ run: Run; at: number; done: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const change = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* only the shortcut is lost */ }
  };
  const chosen = (prefs.opponents[kind] ?? [...new Set(defaultOpponents(kind, 3, deck.id))]).flatMap((id) => findDeck(id) ?? []);
  const setChosen = (ids: readonly string[]) => change({ opponents: { ...prefs.opponents, [kind]: ids } });
  const mode: Mode = kind === "commander" ? prefs.mode : "duel";
  const groups = chosen.length ? matchesOf(mode, chosen, deck) : [];
  const total = groups.length * prefs.games;
  const store = (next: readonly Run[]) => {
    setRuns(next);
    if (!saveRuns(deck.id, next)) toast("This result could not be saved in this browser.", { tone: "bad" });
  };

  const go = async () => {
    const control = new AbortController();
    abort.current = control;
    let matches: Match[] = groups.map((group) => ({ opponents: group.map(({ id, name }) => ({ id, name })), result: null }));
    let partial: readonly string[] | undefined;
    const run: Run = { simulatorVersion: SIMULATOR_VERSION, id: crypto.randomUUID(), at: new Date().toISOString(), version: deck.updatedAt, mode, games: prefs.games, matches };
    setLive({ run, at: -1, done: 0 });
    // Lets Stop work while decks are still loading.
    const stopped = new Promise<never>((_, reject) => control.signal.addEventListener("abort", reject, { once: true }));
    stopped.catch(() => {});
    try {
      const mine = await Promise.race([loadGameDeck(deck.id), stopped]);
      for (const [index, group] of groups.entries()) {
        const others = await Promise.race([Promise.all(group.map((other) => loadGameDeck(other.id))), stopped]);
        await simulate({ type: "match", decks: [mine, ...others], games: prefs.games, seed: newSeed(), options: { preset: kind === "commander" ? "ffa" : "duel" } }, ({ match, done, engine, partial: names, fallback }) => {
          if (control.signal.aborted) return;
          if (names) partial = names;
          matches = matches.map((item, at) => at === index ? { ...item, engine, fallback, result: match ?? null } : item);
          const visible = matches.filter(item => !item.result || item.engine === engine);
          setLive({ run: { ...run, engine, matches: visible, partial: engine === "script" ? partial : undefined }, at: index, done: index * prefs.games + done });
        }, control.signal);
        if (control.signal.aborted) break;
      }
    } catch (error) {
      if (!control.signal.aborted) toast(error instanceof Error ? error.message : "The games could not be played.", { tone: "bad" });
    }
    const played = splitRuns({ ...run, matches, partial });
    if (played.length) store([...played, ...runsOf(deck.id)]);
    setLive(null);
  };

  return (
    <div>
      <section aria-label="Opponents">
        <ul className="ts-field">
          {chosen.map((opponent) => (
            <li key={opponent.id}>
              <span className="pk-frame"><DeckArt deck={opponent} />
                {!live && <IconButton label={`Remove ${opponent.name}`} onClick={() => setChosen(chosen.filter((other) => other !== opponent).map((other) => other.id))}><X /></IconButton>}
              </span>
              <span className="truncate">{opponent.name}</span>
            </li>
          ))}
          <li><button type="button" className="ts-add" disabled={live !== null} onClick={() => setPicking(true)}><Plus />Choose opponents</button></li>
        </ul>
        <div className="ts-controls">
          <div className="ts-options" inert={live !== null}>
            {kind === "commander" && <Segmented<Mode> label="Table size" value={mode} onChange={(value) => change({ mode: value })} options={[{ value: "duel", label: "One on one" }, { value: "pod", label: "Four players" }]} />}
            <div className="ts-sample"><Segmented label={mode === "pod" ? "Games per table" : "Games per opponent"} value={String(prefs.games)} onChange={(value) => change({ games: Number(value) })} options={["20", "100", "500"].map((value) => ({ value, label: value }))} /><span className="muted small">games per {mode === "pod" ? "table" : "opponent"}</span></div>
          </div>
          <span className="spacer" />
          {live
            ? <><progress max={total} value={live.at < 0 ? undefined : live.done} aria-label="Games played" /><span className="muted small num ts-done" role="status">{live.at < 0 ? "Loading decks and simulator" : `${live.done.toLocaleString()} of ${total.toLocaleString()}`}</span><Button onClick={() => abort.current?.abort()}>Stop</Button></>
            : <Button variant="primary" size="lg" disabled={!groups.length} onClick={() => void go()}>{groups.length ? `Play ${total.toLocaleString()} games` : "Pick an opponent"}</Button>}
        </div>
        {mode === "pod" && chosen.length % POD > 0 && <p className="muted small ts-fill-note">Starter decks fill the empty seats.</p>}
      </section>
      <Results deck={deck} live={live} runs={runs} onRemove={(run) => { store(runs.filter((other) => other !== run)); toast("Result deleted", { action: { label: "Undo", run: () => store(runs) } }); }} />
      {!runs.length && !live && <p className="muted small ts-caveat">The simulator gives estimates. Use them to compare versions of your deck.</p>}
      {picking && <DeckPicker title="Choose opponents" multiple kind={kind} chosen={chosen.map((opponent) => opponent.id)} onPick={setChosen} onClose={() => setPicking(false)} />}
    </div>
  );
}
