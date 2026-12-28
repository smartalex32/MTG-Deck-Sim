import { Copy, KeyRound, Lock, LockOpen, RefreshCw, Send, Share2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MAX_CHAT, type LobbyState, type RoomClient } from "../../net/index.ts";
import { Button, IconButton, toast } from "../../ui/index.tsx";
import { say } from "./Lobby.tsx";

export async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("The browser did not allow copying. Select the text and copy it by hand.", { tone: "bad" });
  }
}

export function LobbySide({ room, lobby, seated, inviting }: { room: RoomClient; lobby: LobbyState; seated: boolean; inviting: boolean }) {
  const { host } = room;
  const invite = room.inviteLink()!;
  const variant = inviting ? "primary" as const : undefined;
  const recovery = seated ? room.recoveryLink() : null;
  return (
    <aside className="pl-aside">
      <section className="pl-invite" aria-label="Invitation">
        <span className="field-label">Table code</span>
        <output className="pl-code num">{lobby.code}</output>
        <div className="row">
          {"share" in navigator && matchMedia("(pointer: coarse)").matches
            ? <Button variant={variant} className="pl-grow" onClick={() => void navigator.share({ title: "DeckLab table", url: invite }).catch(() => {})}><Share2 />Share link</Button>
            : <Button variant={variant} className="pl-grow" onClick={() => void copy(invite, "Invitation link copied")}><Copy />Copy link</Button>}
          {host && <IconButton label={lobby.locked ? "Unlock table" : "Lock table: nobody new can sit down"} pressed={lobby.locked} onClick={() => host.setLocked(!lobby.locked)}>{lobby.locked ? <Lock /> : <LockOpen />}</IconButton>}
          {host && <IconButton label="New code: the old one stops working" onClick={() => { if (say(host.newInvitation())) toast("New code. The old one no longer works."); }}><RefreshCw /></IconButton>}
        </div>
        {lobby.locked && <p className="muted small">Locked. Nobody new can sit down.</p>}
      </section>
      {recovery && (
        <section>
          <Button variant="ghost" className="pl-recovery" onClick={() => void copy(recovery, "Private seat link copied")}><KeyRound />Copy private seat link</Button>
          <p className="muted small">Opens your seat on another device. Do not share it.</p>
        </section>
      )}
      {lobby.spectators.length > 0 && (
        <section>
          <h3>Watching</h3>
          <ul className="pl-watchers">{lobby.spectators.map((person) => (
            <li key={person.id}><span className="truncate">{person.name}</span>{host && <IconButton label={`Remove ${person.name}`} onClick={() => void say(host.kickSpectator(person.id))}><X /></IconButton>}</li>
          ))}</ul>
        </section>
      )}
      <Chat room={room} lobby={lobby} />
    </aside>
  );
}

function Chat({ room, lobby }: { room: RoomClient; lobby: LobbyState }) {
  const [text, setText] = useState("");
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { list.current!.scrollTop = list.current!.scrollHeight; }, [lobby.chat.length]);
  return (
    <section className="pl-chat">
      <h3>Chat</h3>
      <ul ref={list} className="scroll" aria-live="polite">
        {lobby.chat.map((line, index) => <li key={index}><strong>{line.name}</strong> {line.text}</li>)}
      </ul>
      <form className="row" onSubmit={async (event) => {
        event.preventDefault();
        if (text.trim() && say(await room.chat(text.trim()))) setText("");
      }}>
        <input className="input" aria-label="Message" placeholder="Message" maxLength={MAX_CHAT} value={text} onChange={(event) => setText(event.target.value)} />
        <IconButton label="Send" type="submit" disabled={!text.trim()}><Send /></IconButton>
      </form>
    </section>
  );
}
