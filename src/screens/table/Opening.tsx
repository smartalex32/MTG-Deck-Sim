// The opening hand, and the end of the game.
import { Lightbulb } from "lucide-react";
import { useEffect, useState } from "react";
import { closeRoom, hostingOthers } from "../../app/room.ts";
import { navigate } from "../../app/router.ts";
import { adviseOpening } from "../../game/advice.ts";
import { mulliganBottom, suggestedOutcome } from "../../game/engine.ts";
import { TEAM_NAMES } from "../../game/presets.ts";
import type { CardId } from "../../game/types.ts";
import { plural } from "../../format.ts";
import { Button, CardImage, toast } from "../../ui/index.tsx";
import { readableFace } from "./faces.ts";
import { Hint } from "./Hint.tsx";
import { speakTo } from "./model.ts";
import { useTableApi } from "./useTable.ts";

export function Mulligan() {
  const { view, me, act, snapshot } = useTableApi();
  const [bottom, setBottom] = useState<readonly CardId[]>([]);
  const [hint, setHint] = useState(false);
  const seat = me ?? snapshot.seat;
  const player = seat === null ? null : view.players[seat];
  const first = view.players[view.active];
  const starts = first.team !== null ? `Team ${TEAM_NAMES[first.team]} goes first` : view.active === me ? "You go first" : `${first.name} goes first`;
  const count = seat === null ? 0 : Math.min(player!.hand.length, mulliganBottom(view, seat));
  useEffect(() => { setBottom([]); setHint(false); }, [seat, player?.mulligans]);
  if (!player || me === null || player.kept) {
    const open = view.players.filter((each) => !each.kept && !each.eliminated).map((each) => each.name);
    return <div className="tb-opening wait"><h1>{starts}</h1><p className="muted" role="status">Waiting for {open.join(", ")}</p></div>;
  }
  const toggle = (id: CardId) => setBottom((now) => (now.includes(id) ? now.filter((other) => other !== id) : now.length < count ? [...now, id] : [...now.slice(1), id]));
  const left = count - bottom.length;
  const free = view.rules.freeMulligan && player.mulligans === 0;
  return (
    <div className="tb-opening">
      <h1>{count ? `Choose ${count} to put on the bottom` : snapshot.controls.length > 1 ? `${player.name}, keep this hand?` : "Keep this hand?"}</h1>
      <p className="muted">{starts}</p>
      <div className="tb-openhand" style={{ "--n": player.hand.length } as React.CSSProperties}>
        {player.hand.map((id) => {
          const face = readableFace(view, view.cards[id]);
          const at = bottom.indexOf(id);
          return count
            ? <button key={id} type="button" className={`tb-pick ${at >= 0 ? "down" : ""}`} aria-pressed={at >= 0} aria-label={`${face?.name}, to the bottom`} onClick={() => toggle(id)}><CardImage face={face} eager /></button>
            : <div key={id}><CardImage face={face} eager /></div>;
        })}
      </div>
      <div className="row">
        <Button size="lg" disabled={mulliganBottom(view, me) >= view.rules.startingHand} onClick={() => void act({ type: "mulligan" })}>{free ? "Free mulligan" : `Mulligan to ${view.rules.startingHand - mulliganBottom(view, me) - (free ? 0 : 1)}`}</Button>
        <Button size="lg" variant="primary" disabled={left > 0} onClick={() => void act({ type: "keep", bottom: [...bottom] })}>{left > 0 ? `Choose ${left} more` : `Keep ${player.hand.length - count}`}</Button>
      </div>
      {hint ? <Hint advice={adviseOpening(view, me)} onClose={() => setHint(false)} /> : <Button variant="ghost" onClick={() => setHint(true)}><Lightbulb />Should I keep this?</Button>}
    </div>
  );
}

export function Outcome({ onHide }: { onHide: () => void }) {
  const { view, home, snapshot, host, act, room } = useTableApi();
  const text = (words: string) => speakTo(view, home, words);
  const outcome = view.outcome!;
  const won = snapshot.seat !== null && outcome.kind === "win" && outcome.seats.includes(snapshot.seat);
  const title = outcome.kind === "draw" ? "Draw" : won ? "You win" : snapshot.seat === null ? text(outcome.text) : "You lose";
  const rematch = async () => {
    const alone = !hostingOthers();
    let result = host!.rematch();
    // Nobody to wait for in the lobby: straight to the next opening hand.
    for (const seat of alone ? snapshot.controls : []) {
      if (result.ok && snapshot.controls.length > 1) result = host!.setActingSeat(seat);
      if (result.ok) result = await room.setReady(true);
    }
    if (result.ok && alone) result = host!.start();
    if (!result.ok) toast(result.error, { tone: "bad" });
    navigate({ name: room.view ? "table" : "play" }, { replace: true });
  };
  return (
    <div className="tb-outcome" role="dialog" aria-label="Game over">
      <h1>{title}</h1>
      <p className="muted">{text(outcome.text)}. {plural(view.turn, "turn")}.</p>
      <ul>{view.players.map((player) => <li key={player.seat} className={outcome.seats.includes(player.seat) ? "winner" : ""}><span className="truncate">{player.name}</span><span className="muted small truncate">{player.deckName}</span><span className="num">{player.life}</span></li>)}</ul>
      <div className="row wrap">
        <Button variant="ghost" onClick={onHide}>View board</Button>
        {host && !suggestedOutcome(view) && <Button variant="ghost" onClick={() => void act({ type: "reopen" })}>Keep playing</Button>}
        <Button variant={host ? undefined : "primary"} onClick={() => { closeRoom(); navigate({ name: "decks" }); }}>Back to decks</Button>
        {host && <Button variant="primary" onClick={() => void rematch()}>Rematch</Button>}
      </div>
    </div>
  );
}
