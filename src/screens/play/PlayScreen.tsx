import { useEffect, useState } from "react";
import { closeRoom, getRoom, remember, reopenRoom, useRoom } from "../../app/room.ts";
import { navigate } from "../../app/router.ts";
import { library } from "../../deck/library.ts";
import { PRESETS } from "../../game/presets.ts";
import { Button } from "../../ui/index.tsx";
import { AlreadyStarted, JoinPane, retryJoin, Stopped, Waiting } from "./JoinPane.tsx";
import { useLeaveFirst } from "./LeaveFirst.tsx";
import { Lobby } from "./Lobby.tsx";
import { saveFile } from "../shared/output.ts";
import { SavedGames } from "./SavedGames.tsx";
import { SetupPane } from "./SetupPane.tsx";
import { followGame, leaveTable } from "./setup.ts";
import "./play.css";

export default function PlayScreen({ deckId, joinCode, recoverySecret }: { deckId?: string; joinCode?: string; recoverySecret?: string }) {
  const live = useRoom();
  const [ready, setReady] = useState(false);
  // An invitation replaces whatever was open; a table opened from it keeps showing here.
  const [before] = useState(() => (joinCode ? getRoom() : null));
  useEffect(() => {
    const reopening = joinCode ? null : reopenRoom().then((room) => { if (room) followGame(room); }, () => remember(null));
    void Promise.all([library.ready, reopening]).then(() => setReady(true));
  }, [joinCode]);

  return <div className="page pl-page">{ready && content()}</div>;

  function content() {
    const mine = live && (live.room !== before || live.snapshot.lobby?.code === joinCode) ? live : null;
    if (!mine) return joinCode ? <JoinPane code={joinCode} secret={recoverySecret} /> : <Start deckId={deckId} />;
    const { room, snapshot } = mine;
    const { lobby, status, error, role } = snapshot;
    if (status === "closed") {
      const code = lobby?.code ?? joinCode;
      return <Stopped title={lobby ? "You are no longer at the table" : error?.startsWith("There is no") ? "Table not found" : "You can't join this table"} text={error ?? "You left this table."} onRetry={code && role !== "host" && !/removed you|closed this table|was replaced/.test(error ?? "") ? () => retryJoin(code, recoverySecret) : undefined} />;
    }
    if (!lobby) return <Waiting text="Connecting" detail={error} onCancel={leaveTable} />;
    if (lobby.status === "lobby") return <Lobby room={room} snapshot={snapshot} />;
    if (joinCode && role === "spectator") return <AlreadyStarted snapshot={snapshot} />;
    return <Start deckId={deckId} open={{ title: `${PRESETS[lobby.preset].label}${snapshot.view?.turn ? `, turn ${snapshot.view.turn}` : ""}`, over: lobby.status === "finished", save: snapshot.unsaved ? room.host?.exportSave : undefined }} />;
  }
}

function Start({ deckId, open }: { deckId?: string; open?: { title: string; over: boolean; /** Set when this browser could not store the game. */ save?: () => string } }) {
  const leave = useLeaveFirst();
  return (
    <>
      {leave.node}
      {open && (
        <div className="pl-notice">
          <span><strong>{open.over ? "Your last game is finished." : "Your game is still open."}</strong> {open.title}{open.save && ". Not saved in this browser."}</span>
          <span className="spacer" />
          {open.save && <Button onClick={() => saveFile("decklab-game.json", open.save!())}>Export game</Button>}
          <Button onClick={() => navigate({ name: "table" })}>Return to table</Button>
          <Button variant="ghost" onClick={() => leave.ask(closeRoom)}>Close</Button>
        </div>
      )}
      <SetupPane key={deckId} deckId={deckId} />
      <SavedGames key={open ? "open" : "idle"} />
    </>
  );
}
