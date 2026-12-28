import { useEffect, useState } from "react";
import { closeRoom, getRoom, reopenRoom, useRoom } from "../../app/room.ts";
import { navigate } from "../../app/router.ts";
import { Button } from "../../ui/index.tsx";
import { Table } from "./Table.tsx";
import "./table.css";
import "./dialogs.css";

export default function TableScreen() {
  const open = useRoom();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (getRoom()) return;
    let live = true;
    reopenRoom().then((room) => { if (live && !room) navigate({ name: "play" }, { replace: true }); }, (reason: Error) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, []);

  const snapshot = open?.snapshot;
  const lobby = snapshot && !snapshot.view && snapshot.lobby?.status === "lobby";
  // Before the start and after a rematch the lobby is on Play.
  useEffect(() => { if (lobby) navigate({ name: "play" }, { replace: true }); }, [lobby]);

  if (open && snapshot?.view && snapshot.status !== "closed") return <Table key={snapshot.view.id} room={open.room} snapshot={snapshot} view={snapshot.view} />;
  const problem = error ?? (snapshot?.status === "closed" ? snapshot.error ?? "This table is closed" : null);
  const leave = () => { closeRoom(); navigate({ name: "play" }, { replace: true }); };
  return (
    <main className="tb-connecting">
      {problem ? <><h1>{open ? "You're no longer at this table" : "Can't open the table"}</h1><p className="muted">{problem}</p><Button variant="primary" onClick={leave}>Back to play</Button></>
        : <><span className="tb-dots" aria-hidden><i /><i /><i /></span><p role="status">{snapshot?.error ?? "Getting the table ready"}</p><Button variant="ghost" onClick={leave}>Cancel</Button></>}
    </main>
  );
}
