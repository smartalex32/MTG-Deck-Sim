import type { Phase } from "../../game/types.ts";
import { isMyTurn, roundOf, speakTo } from "./model.ts";
import { useTableApi } from "./useTable.ts";

const STEPS: readonly { phase: Phase; label: string }[] = [
  { phase: "upkeep", label: "Upkeep" }, { phase: "draw", label: "Draw" }, { phase: "main1", label: "Main" }, { phase: "combat", label: "Combat" }, { phase: "main2", label: "Main 2" }, { phase: "end", label: "End" },
];
const COMBAT = { attackers: "Attackers", blockers: "Blockers", damage: "Damage" };

/** The line between the boards: whose turn it is and how far along. */
export function Phases() {
  const { view, me, home, act } = useTableApi();
  const mine = isMyTurn(view, me);
  const { team, name } = view.players[view.active];
  const owner = mine ? (team === null ? "Your turn" : "Your team's turn") : speakTo(view, home, team === null ? `${name}'s turn` : `${name}'s team`);
  const round = roundOf(view);
  const turn = `Turn ${view.turn}`;
  return (
    <div className="tb-mid">
      <p className="tb-turnname" aria-live="polite" title={view.turn ? turn : undefined}><strong className={`truncate ${mine ? "mine" : ""}`}>{view.turn ? owner : "Opening hands"}</strong>{view.turn > 0 && (round || view.players.length < 3) && <span className="num">{round ? `Round ${round}` : turn}</span>}</p>
      <ol className="tb-phases">
        {STEPS.map(({ phase, label }) => {
          const now = view.phase === phase && view.status === "playing";
          const text = now && phase === "combat" && view.combatStep ? COMBAT[view.combatStep] : label;
          return <li key={phase}><button type="button" className={now ? "now" : ""} aria-current={now ? "step" : undefined} disabled={!mine || now} onClick={() => void act({ type: "setPhase", phase })}>{text}</button></li>;
        })}
      </ol>
    </div>
  );
}
