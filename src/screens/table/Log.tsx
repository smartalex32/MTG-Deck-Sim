// Turn log, chat, emotes and dice in one side panel.
import { Dices, Send, Shuffle, X } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import type { LogEntry } from "../../game/types.ts";
import { MAX_CHAT } from "../../net/index.ts";
import { Button, IconButton, MenuButton, RulesText, toast } from "../../ui/index.tsx";
import { speakTo } from "./model.ts";
import { useTableApi } from "./useTable.ts";

export const EMOTES = ["Hello", "Nice play", "Thinking", "Oops", "Your turn", "Good game"];

const Line = memo(function Line({ kind, name, text }: { kind: LogEntry["kind"]; name: string | null; text: string }) {
  return <li className={kind}>{kind === "chat" ? <><strong>{name}: </strong>{text}</> : <RulesText text={text} />}</li>;
});

export function Log() {
  const { view, room, me, home, act, set, snapshot } = useTableApi();
  const [text, setText] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const bottom = useRef(true);
  useEffect(() => {
    // One frame later: on phones the sheet around it opens first.
    const frame = requestAnimationFrame(() => { if (bottom.current && list.current) list.current.scrollTop = list.current.scrollHeight; });
    return () => cancelAnimationFrame(frame);
  }, [view.log]);
  const send = async () => {
    const result = await room.chat(text);
    if (result.ok) setText(""); else toast(result.error, { tone: "bad" });
  };
  const roll = (kind: "d6" | "d20" | "coin" | "opponent") => () => void act({ type: "random", kind });
  // Spectators talk in the lobby chat.
  const watchers = snapshot.lobby?.chat.filter((line) => line.seat === null).slice(-20) ?? [];
  return (
    <aside className="tb-log" aria-label="Log and chat">
      <header><h2>Log and chat</h2><IconButton label="Close log" onClick={() => set({ log: false })}><X /></IconButton></header>
      <ul ref={list} className="scroll" onScroll={(event) => { const { scrollTop, scrollHeight, clientHeight } = event.currentTarget; bottom.current = scrollHeight - scrollTop - clientHeight < 40; }}>
        {view.log.slice(-250).map((entry) => <Line key={entry.seq} kind={entry.kind} name={entry.seat === null ? null : view.players[entry.seat].name} text={entry.kind === "chat" ? entry.text : speakTo(view, home, entry.text)} />)}
        {watchers.map((line, i) => <li key={`w${i}`} className="chat"><strong>{line.name}: </strong>{line.text}</li>)}
      </ul>
      <div className="tb-emotes">{EMOTES.map((emote) => <button key={emote} type="button" onClick={() => room.emote(emote)}>{emote}</button>)}</div>
      <form onSubmit={(event) => { event.preventDefault(); if (text.trim()) void send(); }}>
        {me !== null && <MenuButton label="Dice and coins" className="icon" variant="ghost" items={[
          { label: "Roll a d6", icon: <Dices />, onSelect: roll("d6") }, { label: "Roll a d20", icon: <Dices />, onSelect: roll("d20") }, { label: "Flip a coin", icon: <Dices />, onSelect: roll("coin") }, { label: "Pick a random opponent", icon: <Shuffle />, onSelect: roll("opponent") },
        ]}><Dices /></MenuButton>}
        <input className="input" value={text} maxLength={MAX_CHAT} placeholder="Message" aria-label="Message" onChange={(event) => setText(event.target.value)} />
        <Button type="submit" className="icon" aria-label="Send" disabled={!text.trim()}><Send /></Button>
      </form>
    </aside>
  );
}
