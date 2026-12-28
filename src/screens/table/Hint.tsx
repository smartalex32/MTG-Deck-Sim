// What to do now and why, for players who ask.
import { X } from "lucide-react";
import type { Advice } from "../../game/advice.ts";
import { IconButton, RulesText } from "../../ui/index.tsx";

export function Hint({ advice, onClose }: { advice: Advice; onClose: () => void }) {
  return (
    <section className="tb-hint scroll" aria-label="Hint">
      <div className="tb-hint-head"><strong role="status">{advice.title}</strong><IconButton label="Close hint" onClick={onClose}><X /></IconButton></div>
      <ul>{advice.why.map((reason) => <li key={reason}><RulesText text={reason} /></li>)}</ul>
    </section>
  );
}
