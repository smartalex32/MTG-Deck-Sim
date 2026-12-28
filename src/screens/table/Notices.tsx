// Things to know or settle that are not the next step: other people's requests, warnings, missing players.
import { useState } from "react";
import { losingSeats, suggestedOutcome, thresholdNotices } from "../../game/engine.ts";
import { Button, MenuButton } from "../../ui/index.tsx";
import { absentEntries } from "./menus.tsx";
import { speakTo } from "./model.ts";
import { requestFor } from "./nextStep.ts";
import { useTableApi } from "./useTable.ts";

interface Notice { key: string; text: string; yes?: { label: string; run: () => void }; no?: { label: string; run: () => void }; menu?: React.ReactNode }

export function Notices() {
  const table = useTableApi();
  const { view, me, home, act, snapshot } = table;
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const later = (key: string, label = "Not now") => ({ label, run: () => setDismissed((now) => new Set(now).add(key)) });
  const seat = snapshot.seat;
  const notices: Notice[] = [];
  if (seat === null || view.status === "mulligan" || view.outcome) return null;
  const self = view.players[seat];

  const asked = requestFor(view, me); // answered with the main button
  for (const request of view.requests) {
    if (request === asked) continue;
    const from = view.players[request.from].name;
    if (request.from === seat) notices.push({ key: request.id, text: `Waiting for ${view.players[request.to].name} to allow: ${request.summary}`, no: { label: "Withdraw", run: () => void act({ type: "answer", request: request.id, accept: false }) } });
    else notices.push({ key: request.id, text: `${from} asks: ${request.summary}`, yes: { label: "Allow", run: () => void act({ type: "answer", request: request.id, accept: true }) }, no: { label: "Decline", run: () => void act({ type: "answer", request: request.id, accept: false }) } });
  }

  if (self.eliminated && self.cleanupPending) notices.push({ key: "cleanup", text: "You are out. Your cards leave the table with you.", yes: { label: "Remove all my cards", run: () => void act({ type: "removeMyCards" }) } });
  if (me !== null && view.status === "playing") {
    for (const notice of thresholdNotices(view)) {
      const key = `${notice.kind}:${notice.text}`;
      const mine = losingSeats(view, notice).includes(me);
      if (mine) {
        if (notice.level === "warning") notices.push({ key, text: notice.text, no: later(key, "Got it") }); // decisions() asks about a loss
      } else if (notice.level === "lost" && view.players[notice.seat].kind !== "bot") { // bots leave by themselves
        const organize = me === view.organizer && !view.players[notice.seat].connected;
        notices.push({ key, text: organize ? `${notice.text}. That loses the game.` : `${notice.text}. They decide when they are out.`, yes: organize ? { label: "Take them out", run: () => void act({ type: "eliminate", seat: notice.seat, reason: notice.text }) } : undefined, no: later(key, "Not yet") });
      }
    }
  }
  if (seat === view.organizer) {
    for (const player of view.players) {
      if (player.eliminated && player.cleanupPending && player.seat !== seat && player.kind !== "bot" && !player.connected) notices.push({ key: `clean:${player.seat}`, text: `${player.name} is out`, yes: { label: "Remove their cards", run: () => void act({ type: "removeMyCards", seat: player.seat }) } });
      const key = `away:${player.seat}`;
      const entries = player.delegate === seat ? [] : absentEntries(table, player.seat);
      if (entries.length) notices.push({ key, text: `${player.name} lost their connection`, no: later(key, "Wait"), menu: <MenuButton items={entries}>Play on</MenuButton> });
    }
    // The game ends by itself once everyone who is out has cleaned up. Don't make the winner wait for that.
    const waiting = self.eliminated || view.players.some((player) => player.cleanupPending && player.kind !== "bot");
    const outcome = view.status === "playing" && waiting ? suggestedOutcome(view) : null;
    if (outcome) notices.push({ key: "outcome", text: outcome.text, yes: { label: "End the game", run: () => void act({ type: "declareOutcome", kind: outcome.kind, seats: outcome.seats }) } });
  }
  const shown = notices.filter((notice) => !dismissed.has(notice.key));
  if (!shown.length) return null;
  return (
    <div className="tb-notices" role="region" aria-label="Decisions" aria-live="polite">
      {shown.slice(0, 4).map((notice) => (
        <div key={notice.key} className="tb-notice"><p>{speakTo(view, home, notice.text)}</p>{notice.menu}{notice.no && <Button variant="ghost" onClick={notice.no.run}>{notice.no.label}</Button>}{notice.yes && <Button onClick={notice.yes.run}>{notice.yes.label}</Button>}</div>
      ))}
    </div>
  );
}
