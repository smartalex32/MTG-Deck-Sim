import { X } from "lucide-react";
import { useState } from "react";
import type { CardData } from "../../../cards/types.ts";
import { cardStore } from "../../../cards/store.ts";
import type { UnresolvedLine } from "../../../deck/types.ts";
import { Button, IconButton, toast } from "../../../ui/index.tsx";
import { CardNameInput } from "./CardNameInput.tsx";
import "./import.css";

const REASONS: Record<UnresolvedLine["reason"], string> = {
  unknown: "No card has this name",
  ambiguous: "Several cards match",
  invalid: "This line can't be read",
  offline: "Not looked up yet. DeckLab keeps trying",
};

/** Lines that are not cards yet, each with a way to fix it. */
export function UnresolvedList({ lines, onResolve, onDrop }: {
  lines: readonly UnresolvedLine[]; onResolve: (lineId: string, card: CardData) => void; onDrop: (lineId: string) => void;
}) {
  return <ul className="im-lines">{lines.map((line) => <Row key={line.id} line={line} onResolve={onResolve} onDrop={onDrop} />)}</ul>;
}

function Row({ line, onResolve, onDrop }: { line: UnresolvedLine; onResolve: (lineId: string, card: CardData) => void; onDrop: (lineId: string) => void }) {
  const [busy, setBusy] = useState(false);
  const pick = async (name: string) => {
    setBusy(true);
    // The list may have named the exact printing by id. It counts only for the card that was picked.
    if (line.printingId) await cardStore.ensure([line.printingId]);
    const listed = line.printingId ? cardStore.get(line.printingId) : undefined;
    const { matches } = await cardStore.resolveNames([{ name, ...(line.set && { set: line.set }), ...(line.set && line.collectorNumber && { collectorNumber: line.collectorNumber }) }]);
    setBusy(false);
    if (matches[0]) onResolve(line.id, listed?.oracleId === matches[0].card.oracleId ? listed : matches[0].card);
    else toast("Couldn't load that card. Check your connection and try again.", { tone: "bad" });
  };
  return (
    <li aria-busy={busy}>
      <div className="im-line-text"><strong className="truncate" title={line.raw}>{line.raw}</strong><span className="small muted">{REASONS[line.reason]}</span></div>
      <div className="im-line-fix">
        {line.suggestions.slice(0, 3).map((name) => <Button key={name} disabled={busy} onClick={() => pick(name)}><span className="truncate">{name}</span></Button>)}
        <CardNameInput label={`Find the card for ${line.raw}`} onPick={pick} />
        <IconButton label={`Remove line ${line.raw}`} onClick={() => onDrop(line.id)}><X /></IconButton>
      </div>
    </li>
  );
}
