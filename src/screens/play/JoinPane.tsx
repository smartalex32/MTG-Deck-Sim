import { LoaderCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import { closeRoom } from "../../app/room.ts";
import { navigate } from "../../app/router.ts";
import { updateSettings, useSettings } from "../../app/settings.ts";
import { browserSeats } from "../../net/seats.ts";
import { parseInvite, type RoomSnapshot } from "../../net/index.ts";
import { Button } from "../../ui/index.tsx";
import { useLeaveFirst } from "./LeaveFirst.tsx";
import { joinTable, leaveTable, wasJoining } from "./setup.ts";

/** Opened from an invitation: a name, then straight into the lobby. A returning player skips the question. */
export function JoinPane({ code, secret }: { code: string; secret?: string }) {
  const { playerName } = useSettings();
  const valid = parseInvite(code) !== null;
  const known = valid && (secret !== undefined || browserSeats.get(code)?.sure === true || wasJoining(code));
  const leave = useLeaveFirst();
  const back = () => navigate({ name: "play" });
  const tried = useRef(false);
  useEffect(() => { if (known && !tried.current) { tried.current = true; leave.ask(() => joinTable(code, { secret }), back); } }, [known, code, secret]);
  if (known) return <><Waiting text="Returning to your seat" onCancel={back} />{leave.node}</>;
  if (!valid) return <Stopped title="That is not a table code" text="Codes have 6 letters and numbers. Check the link, or ask the organizer to send it again." />;
  return (
    <form className="pl-gate" onSubmit={(event) => { event.preventDefault(); leave.ask(() => joinTable(code)); }}>
      <h1>Join table <span className="num">{code}</span></h1>
      <label className="field"><span>Your name</span><input className="input" autoFocus required maxLength={24} autoComplete="nickname" value={playerName} onChange={(event) => updateSettings({ playerName: event.target.value })} /></label>
      <div className="row">
        <Button type="submit" variant="primary" size="lg" className="pl-grow">Join</Button>
        <Button size="lg" onClick={() => leave.ask(() => joinTable(code, { watch: true }))}>Just watch</Button>
      </div>
      <p className="muted small">Players connect directly and can see each other's network address.</p>
      {leave.node}
    </form>
  );
}

export function Waiting({ text, detail, onCancel }: { text: string; detail?: string | null; onCancel: () => void }) {
  return (
    <div className="pl-gate" role="status">
      <h1 className="row"><LoaderCircle className="spin" />{text}</h1>
      {detail && <p className="muted">{detail}</p>}
      <div className="row"><Button onClick={onCancel}>Cancel</Button></div>
    </div>
  );
}

/** The table is closed, was never there, or removed this player. */
export function Stopped({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <div className="pl-gate" role="alert">
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <div className="row">
        {onRetry && <Button variant="primary" onClick={onRetry}>Try again</Button>}
        <Button variant={onRetry ? undefined : "primary"} onClick={leaveTable}>Back to Play</Button>
      </div>
    </div>
  );
}

export function AlreadyStarted({ snapshot }: { snapshot: RoomSnapshot }) {
  const names = snapshot.lobby!.seats.map((seat) => seat.name).join(", ");
  const over = snapshot.lobby!.status === "finished";
  return (
    <div className="pl-gate">
      <h1>{over ? "This game is over" : "This game has started"}</h1>
      <p className="muted">{names}. {over ? "You can look at the final table." : "You can watch, but not take a seat."}</p>
      <div className="row"><Button variant="primary" onClick={() => navigate({ name: "table" })}>{over ? "See the table" : "Watch"}</Button><Button onClick={leaveTable}>Leave</Button></div>
    </div>
  );
}

export const retryJoin = (code: string, secret?: string) => { closeRoom(); joinTable(code, { secret }); };
