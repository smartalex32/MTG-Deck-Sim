// Before an online game: who sits where, with which deck, and what is still missing.
import { Bot, Check, Ellipsis, KeyRound, LoaderCircle, Settings2, WifiOff, X } from "lucide-react";
import { useState } from "react";
import { PRESETS } from "../../game/presets.ts";
import type { LobbySeat, Result, RoomClient, RoomSnapshot } from "../../net/index.ts";
import { Button, Dialog, toast, type MenuEntry } from "../../ui/index.tsx";
import { allDecks, coverFace, kindOf, loadGameDeck, pickRandom, RANDOM, useDecks, useNamedArt, type DeckKind } from "../shared/decks.ts";
import { DeckPicker } from "../shared/DeckPicker.tsx";
import { copyText } from "../shared/output.ts";
import { LobbySide } from "./LobbySide.tsx";
import { RulesDialog } from "./RulesDialog.tsx";
import { SeatMap, type SeatFace } from "./SeatMap.tsx";
import { botName, leaveTable, modeKind, oddDeck, readSetup, writeSetup } from "./setup.ts";

export function say(result: Result): boolean {
  if (!result.ok) toast(result.error, { tone: "bad" });
  return result.ok;
}

type Picking = { seat: number; bot: boolean } | null;

export function Lobby({ room, snapshot }: { room: RoomClient; snapshot: RoomSnapshot }) {
  const lobby = snapshot.lobby!;
  const { seats, preset } = lobby;
  const { host } = room;
  const me = snapshot.seat;
  const own = me === null ? null : seats[me];
  const decks = useDecks();
  const art = useNamedArt(seats.flatMap((seat) => seat.cover ?? []));
  const [picking, setPicking] = useState<Picking>(null);
  const [loading, setLoading] = useState<number | null>(null); // seat whose deck is on its way
  const [rules, setRules] = useState(false);
  const [closing, setClosing] = useState(false);

  const kind: DeckKind = own?.deckName ? (own.commanders.length ? "commander" : "sixty") : preset === "duel" ? "sixty" : "commander";
  const open = seats.filter((seat) => seat.kind === "open");
  const recovery = me === null ? null : room.recoveryLink();
  const guests = host && (lobby.spectators.length > 0 || seats.some((seat) => seat.kind === "human" && seat.index !== me));

  const giveDeck = async (seat: number, bot: boolean, id: string) => {
    setLoading(seat);
    try {
      const real = id === RANDOM ? pickRandom(kind, seats.flatMap((item) => decks.find((deck) => deck.name === item.deckName)?.id ?? [])) : id;
      const deck = await loadGameDeck(real);
      if (bot) {
        const used = seats.filter((item) => item.kind === "bot" && item.index !== seat).map((item) => item.name);
        const name = seats[seat].kind === "bot" ? seats[seat].name : [0, 1, 2, 3, 4].map(botName).find((item) => !used.includes(item))!;
        say(host!.addBot(seat, deck, name));
      } else if (say(await room.setDeck(deck))) {
        if (host) await room.setReady(true);
        else writeSetup({ ...readSetup(), deck: real });
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "That deck could not be loaded.", { tone: "bad" });
    }
    setLoading(null);
  };
  /** One after another, so every bot gets its own name and deck. */
  const fillWithBots = async () => {
    const pool = allDecks().filter((deck) => deck.starter && kindOf(deck) === kind);
    const free = pool.filter((deck) => !seats.some((seat) => seat.deckName === deck.name));
    setLoading(open[0].index);
    try {
      const names = [0, 1, 2, 3, 4].map(botName).filter((name) => !seats.some((seat) => seat.name === name));
      const loaded = await Promise.all(open.map((_, index) => loadGameDeck([...free, ...pool][index % (free.length + pool.length)].id)));
      open.forEach((seat, index) => { if (room.lobby?.seats[seat.index].kind === "open") say(host!.addBot(seat.index, loaded[index], names[index])); });
    } catch (error) {
      toast(error instanceof Error ? error.message : "The bots' decks could not be loaded.", { tone: "bad" });
    }
    setLoading(null);
  };
  const start = async () => {
    if (own && !own.ready && !say(await room.setReady(true))) return; // after a rematch
    if (say(host!.start())) void host!.save().catch(() => {}); // the table says so itself
  };

  const menuFor = (seat: LobbySeat): MenuEntry[] => {
    const swap = host && seats.filter((other) => other.index !== seat.index && (other.kind !== "open" || seat.kind !== "open"));
    return [
      seat.kind === "open" && { label: me === null ? "Sit here" : "Move here", onSelect: () => void room.claimSeat(seat.index).then(say) },
      host && seat.kind === "open" && { label: "Add a bot", icon: <Bot />, onSelect: () => setPicking({ seat: seat.index, bot: true }) },
      seat.index === me && { label: seat.deckName ? "Change deck" : "Choose deck", onSelect: () => setPicking({ seat: seat.index, bot: false }) },
      seat.index === me && recovery !== null && { label: "Copy link for my other device", icon: <KeyRound />, onSelect: () => void copyText(recovery, "Private link copied. Anyone who opens it takes your seat.") },
      seat.index === me && !host && { label: "Leave seat", onSelect: () => void room.leaveSeat().then(say) },
      host && seat.kind === "bot" && { label: "Change deck", onSelect: () => setPicking({ seat: seat.index, bot: true }) },
      host && seat.kind !== "open" && seat.index !== me && { label: seat.kind === "bot" ? "Remove bot" : `Remove ${seat.name}`, danger: true, onSelect: () => void say(host.kick(seat.index)) },
      swap && seat.kind !== "open" && swap.length > 0 && "separator",
      seat.kind !== "open" && swap && swap.length > 0 && { heading: "Swap places with" },
      ...(seat.kind !== "open" && swap ? swap.map((other) => ({ label: other.kind === "open" ? `Seat ${other.index + 1}, empty` : other.name, onSelect: () => void say(host.moveSeat(seat.index, other.index)) })) : []),
    ];
  };
  const face = (seat: LobbySeat): SeatFace => {
    if (loading === seat.index) return { key: seat.index, name: seat.name || "Open seat", detail: "Loading deck", state: <LoaderCircle className="spin" />, label: "Loading deck", open: true };
    if (seat.kind === "open") return { key: seat.index, open: true, name: "Open seat", detail: me === null ? "Sit here" : host ? "Add a bot" : "Move here", label: `Seat ${seat.index + 1}, open`, ...(host ? { items: menuFor(seat) } : { onPress: () => void room.claimSeat(seat.index).then(say) }) };
    const known = decks.find((deck) => deck.name === seat.deckName);
    const status = !seat.connected ? <span className="pl-state bad"><WifiOff />Offline</span>
      : seat.kind === "bot" ? <span className="pl-state"><Bot />Bot</span>
      : seat.ready ? <span className="pl-state good"><Check />Ready</span> : null;
    const items = menuFor(seat);
    const state = <span className="pl-states">{status}{items.some(Boolean) && <span className="pl-state"><Ellipsis /></span>}</span>;
    const odd = known && oddDeck(preset, known);
    return {
      key: seat.index, art: (seat.index === me || seat.kind === "bot" ? coverFace(known)?.art : undefined) ?? art(seat.cover ?? undefined), name: seat.index === me ? `${seat.name} (you)` : seat.name,
      detail: seat.deckName ? `${seat.deckName}${odd ? `, ${odd}` : ""}${seat.warnings.length ? ", house rules" : ""}` : "Choosing a deck",
      state, items, label: `${seat.name}, ${seat.deckName ?? "no deck yet"}${seat.ready ? ", ready" : ""}`,
    };
  };

  // Your own missing step is the button, and starting readies the organizer.
  const missing = [
    ...lobby.blockers.filter((text) => !/^Seat \d is empty\.$/.test(text) && !(own && (text === `${own.name} has not picked a deck.` || text === `${own.name} is not ready.`))),
    ...(open.length ? [open.length === 1 ? "One seat is empty." : `${open.length} seats are empty.`] : []),
  ];
  const canStart = missing.length === 0 && (own === null || own.deckName !== null);
  const status = !own && !host ? (open.length ? "You are watching. Pick a seat to play." : "Every seat is taken. You are watching.")
    : missing.length ? missing.join(" ") : own?.ready && !host ? "Waiting for the organizer to start." : "";
  return (
    <>
      <header className="page-head">
        <h1>{PRESETS[preset].label}</h1>
        {host && <Button aria-label="Table rules" onClick={() => setRules(true)}><Settings2 /><span className="pl-wide">Table rules</span></Button>}
        <Button variant="ghost" onClick={() => (guests ? setClosing(true) : leaveTable())}>{host ? <span>Close<span className="pl-wide"> table</span></span> : "Leave"}</Button>
      </header>
      {snapshot.error && <p role="status" className="pl-notice">{snapshot.status !== "online" && <LoaderCircle className="spin" />}{snapshot.error}</p>}
      {host && snapshot.unsaved && <p role="status" className="pl-notice warn">This browser can't save the table. Keep this page open.</p>}
      <div className="pl-lobby">
        <div className="pl-stage">
          <SeatMap preset={preset} me={me} seats={seats.map(face)}>
            <strong>{lobby.rules.life} life{PRESETS[preset].teamSize ? " per team" : ""}</strong>
            {lobby.rules.commanderDamage > 0 && <span>{lobby.rules.commanderDamage} commander damage</span>}
          </SeatMap>
          <div className="pl-bar">
            {host && open.length > 0 && <Button disabled={loading !== null} onClick={() => void fillWithBots()}><Bot />Fill with bots</Button>}
            {own?.ready && !host && <Button onClick={() => void room.setReady(false).then(say)}><X />Cancel ready</Button>}
            {own && !own.deckName ? <Button variant="primary" size="lg" disabled={loading !== null} onClick={() => setPicking({ seat: own.index, bot: false })}>Choose deck</Button>
              : host ? <Button variant={canStart ? "primary" : undefined} size="lg" disabled={!canStart || loading !== null} onClick={() => void start()}>Start game</Button>
              : own && !own.ready ? <Button variant="primary" size="lg" disabled={loading !== null} onClick={() => void room.setReady(true).then(say)}>Ready</Button>
              : null}
            <p className="pl-under" role="status">{status}</p>
          </div>
        </div>
        <LobbySide room={room} lobby={lobby} inviting={Boolean(host) && open.length > 0 && own?.deckName != null} />
      </div>
      {rules && host && <RulesDialog host={host} lobby={lobby} onClose={() => setRules(false)} />}
      {closing && <Dialog title="Close this table?" width={400} onClose={() => setClosing(false)} footer={<><Button onClick={() => setClosing(false)}>Keep it open</Button><Button variant="danger" onClick={leaveTable}>Close table</Button></>}><p className="muted">Everyone here is sent away and the code stops working.</p></Dialog>}
      {picking && <DeckPicker title={picking.bot ? "Choose the bot's deck" : "Choose your deck"} kind={picking.bot ? kind : (modeKind(preset) ?? kind)} random={picking.bot} chosen={decks.filter((deck) => deck.name === seats[picking.seat].deckName).slice(0, 1).map((deck) => deck.id)} onPick={([id]) => void giveDeck(picking.seat, picking.bot, id)} onClose={() => setPicking(null)} />}
    </>
  );
}

