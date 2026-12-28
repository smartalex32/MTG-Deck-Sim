// What you see between pressing Start and the first hand.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cardStore } from "../../cards/store.ts";
import { importDecklist } from "../../deck/import.ts";
import { library } from "../../deck/library.ts";
import { STARTER_DECKS } from "../../deck/starters.ts";
import { Button, toast } from "../../ui/index.tsx";
import { useLeaveFirst } from "./LeaveFirst.tsx";

/** Runs one start at a time. Render `node`; leaving the screen cancels. */
export function useStarting() {
  const [job, setJob] = useState<{ ids: readonly string[]; control: AbortController } | null>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const leave = useLeaveFirst();
  const run = (ids: readonly string[], begin: (signal: AbortSignal) => Promise<void>) => leave.ask(() => start(ids, begin));
  const start = (ids: readonly string[], begin: (signal: AbortSignal) => Promise<void>) => {
    const control = new AbortController();
    current.current = control;
    setJob({ ids, control });
    begin(control.signal)
      .catch((error) => { if (!control.signal.aborted) toast(error instanceof Error ? error.message : "The game could not start. Try again.", { tone: "bad" }); })
      .finally(() => setJob((now) => (now?.control === control ? null : now)));
  };
  return { run, busy: job !== null, node: job ? <Starting ids={job.ids} onCancel={() => { job.control.abort(); setJob(null); }} /> : leave.node };
}

/** One test per card slot: is it here yet? */
function slotsOf(id: string): { qty: number; here: () => boolean }[] {
  const own = library.get(id);
  if (own) return own.entries.map((entry) => ({ qty: entry.qty, here: () => cardStore.lookup(entry) !== undefined }));
  const starter = STARTER_DECKS.find((deck) => deck.id === id);
  return starter ? importDecklist(starter.list).lines.map((line) => ({ qty: line.qty ?? 0, here: () => cardStore.getByName(line.name) !== undefined })) : [];
}

function Starting({ ids, onCancel }: { ids: readonly string[]; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []); // newer browsers return a promise
  useSyncExternalStore(cardStore.subscribe, cardStore.version);
  const slots = useMemo(() => ids.flatMap(slotsOf), [ids]);
  const count = (list: typeof slots) => list.reduce((sum, slot) => sum + slot.qty, 0);
  const total = count(slots);
  const done = count(slots.filter((slot) => slot.here()));
  return (
    <dialog ref={ref} className="pl-starting" aria-labelledby="pl-starting-title" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <h2 id="pl-starting-title">{ids.length === 1 ? "Loading your deck" : `Loading ${ids.length} decks`}</h2>
      <progress max={total} value={done} aria-label="Cards loaded" />
      <p className="muted small num">{done} of {total} cards</p>
      <Button onClick={onCancel}>Cancel</Button>
    </dialog>
  );
}
