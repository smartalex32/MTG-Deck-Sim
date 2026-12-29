// The table: your board at the bottom, the one you watch on top, everyone else as tiles.
import { CopyPlus, LayoutGrid, Lightbulb, Menu as MenuIcon, MessageSquare, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { currentPlan, previewCombat, type CombatPreview } from "../../game/combat.ts";
import { teammatesOf } from "../../game/presets.ts";
import type { CardId, GameView, Seat } from "../../game/types.ts";
import type { RoomClient, RoomSnapshot } from "../../net/index.ts";
import { Button, Dialog, IconButton, Menu, useMedia } from "../../ui/index.tsx";
import { Actions } from "./Actions.tsx";
import { Arrows } from "./Arrows.tsx";
import { Board } from "./Board.tsx";
import { CardSheet } from "./dialogs/CardSheet.tsx";
import { ConfirmDialog, FaceDialog, NumberDialog, PickDialog, TextDialog } from "./dialogs/Choices.tsx";
import { PlayerSheet } from "./dialogs/PlayerSheet.tsx";
import { Shortcuts } from "./dialogs/Shortcuts.tsx";
import { TableSheet } from "./dialogs/TableSheet.tsx";
import { Tokens } from "./dialogs/Tokens.tsx";
import { Arrange, LibrarySearch, LibrarySeek, ZoneDialog } from "./dialogs/Zones.tsx";
import { coverArt, useTokenPictures } from "./faces.ts";
import { Hand } from "./Hand.tsx";
import { Log } from "./Log.tsx";
import { seatsAround } from "./model.ts";
import { cardElement, seatElement, useMotion } from "./motion.ts";
import { nextStep, useSteady } from "./nextStep.ts";
import { Notices } from "./Notices.tsx";
import { Mulligan, Outcome } from "./Opening.tsx";
import { Phases } from "./Phases.tsx";
import { PlayerPanel, SeatTile } from "./Players.tsx";
import { Preview } from "./Preview.tsx";
import { usePrompts } from "./prompts.ts";
import { Armed, Selection } from "./Selection.tsx";
import { Stack } from "./Stack.tsx";
import { useAutoDamage, useAutopilot, useSeatInPlay } from "./useAutopilot.ts";
import { useKeys } from "./useKeys.ts";
import { usePointer } from "./usePointer.ts";
import { TableProvider, useTable, type TableApi } from "./useTable.ts";

/** The combat on the table, with the player's own plan mixed in. */
function usePreview({ view, role, ui }: TableApi): CombatPreview | null {
  return useMemo(() => {
    const declared = currentPlan(view);
    if (view.phase !== "combat") return null;
    const attacks = role === "attack" ? [...declared.attacks, ...[...ui.attacks].map(([card, target]) => ({ card, target }))] : declared.attacks;
    if (!attacks.length) return null;
    if (role === null && declared.blocks.length === 0 && view.combatStep === "damage") return previewCombat(view);
    const blocks = role === "block" ? [...declared.blocks, ...[...ui.blocks].map(([blocker, attacker]) => ({ blocker, attacker }))] : declared.blocks;
    return previewCombat(view, { attacks, blocks });
  }, [view, role, ui.attacks, ui.blocks]);
}

function Dialogs({ table }: { table: TableApi }) {
  const { ui, set, view, me } = table;
  const { dialog } = ui;
  const close = () => set({ dialog: null });
  const seek = me !== null && view.searching === me ? view.waiting?.find((item) => item.how === "seek" && item.seat === me && (item.player ?? me) === (view.searchOf ?? me)) : undefined;
  if (seek) return <LibrarySeek key={seek.id} item={seek} />;
  if (me !== null && view.players[me].library) {
    if (view.searching === me) return <LibrarySearch />;
    return <Arrange cards={view.players[me].library} />;
  }
  switch (dialog?.kind) {
    case "card": return <CardSheet key={dialog.id} id={dialog.id} onClose={close} />;
    case "zone": return <ZoneDialog seat={dialog.seat} zone={dialog.zone} onClose={close} />;
    case "player": return <PlayerSheet seat={dialog.seat} onClose={close} />;
    case "tokens": return <Tokens onClose={close} />;
    case "table": return <TableSheet onClose={close} />;
    case "shortcuts": return <Shortcuts onClose={close} />;
    case "number": return <NumberDialog key={dialog.title} state={dialog} onClose={close} />;
    case "text": return <TextDialog state={dialog} onClose={close} />;
    case "pick": return <PickDialog key={dialog.title} state={dialog} onClose={close} />;
    case "face": return <FaceDialog state={dialog} onClose={close} />;
    case "confirm": return <ConfirmDialog state={dialog} onClose={close} />;
    default: return null;
  }
}

/** Emotes, pings, chat and dice appear where they happen and fade. */
function useCalls(room: RoomClient, root: React.RefObject<HTMLElement | null>, layer: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const show = (element: Element | null, text: string, ring: boolean) => {
      const box = element?.getBoundingClientRect();
      if (!box) return;
      const bubble = document.createElement("span");
      bubble.className = ring ? "tb-ping" : "tb-emote";
      const words = ring ? bubble.appendChild(document.createElement("b")) : bubble;
      if (ring) words.className = "truncate";
      words.textContent = text;
      bubble.style.cssText = ring ? `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px` : `left:${Math.max(8, Math.min(box.x + 20, innerWidth - 160))}px;top:${Math.max(8, box.bottom - 12 > innerHeight - 60 ? box.top - 40 : box.bottom - 12)}px`;
      layer.current!.append(bubble);
      setTimeout(() => bubble.remove(), 2600);
    };
    const offPing = room.onPing(({ name, target }) => {
      const element = target.kind === "seat" ? seatElement(root.current!, Number(target.id)) : cardElement(root.current!, target.id);
      const owner = target.kind === "card" ? room.view?.cards[target.id]?.controller : undefined;
      show(element ?? (owner === undefined ? null : seatElement(root.current!, owner)), name, true);
    });
    const offEmote = room.onEmote(({ from, name, emote }) => show(from === null ? root.current!.querySelector(".tb-mid") : seatElement(root.current!, from), from === null ? `${name}: ${emote}` : emote, false));
    let heard = room.lobby?.chat.at(-1);
    let seen = room.view?.log.at(-1)?.seq ?? 0;
    const offLog = room.subscribe(() => {
      const line = room.lobby?.chat.at(-1);
      if (line && line.seat === null && (line.name !== heard?.name || line.text !== heard.text)) show(root.current!.querySelector(".tb-turnname"), `${line.name}: ${line.text}`, false);
      heard = line;
      const fresh = room.view?.log.filter((entry) => entry.seq > seen).slice(-3) ?? [];
      for (const { seq, seat, kind, text } of fresh) {
        seen = seq;
        if (kind === "chat" && seat !== null && seat !== room.seat) show(seatElement(root.current!, seat), text.length > 90 ? `${text.slice(0, 90)}…` : text, false);
        else if (/ (?:rolls a d\d+|flips a coin|picks an opponent at random): /.test(text) && kind === "action") show(root.current!.querySelector(".tb-turnname"), text, false);
      }
    });
    return () => { offPing(); offEmote(); offLog(); };
  }, [room, root, layer]);
}

/** The playmat takes its colour from the player's commander. */
function Mat({ view, seat, far = false }: { view: GameView; seat: Seat; far?: boolean }) {
  const art = coverArt(view, seat);
  return art ? <img crossOrigin="anonymous" key={art} className={`tb-mat ${far ? "far" : "near"}`} src={art} alt="" aria-hidden draggable={false} /> : null;
}

const NO_CARDS: ReadonlySet<CardId> = new Set();

export function Table({ room, snapshot, view }: { room: RoomClient; snapshot: RoomSnapshot; view: GameView }) {
  const table = useTable(room, snapshot, view);
  const { ui, set, me, home, focus, role } = table;
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [outcomeHidden, setOutcomeHidden] = useState(false);
  const wide = useMedia("(min-width: 720px) and (min-aspect-ratio: 1/1)");
  const touch = useMedia("(pointer: coarse)");
  const { lead, rest } = usePrompts(table);
  const auto = useAutopilot(table);
  useSeatInPlay(table);
  const next = nextStep(table, lead, auto);
  useAutoDamage(table, rest.length ? null : next);
  const step = useSteady(next);
  const preview = usePreview(table);
  useTokenPictures();
  useMotion(room, view, root, layer);
  usePointer(table, root, layer);
  useKeys(table, step, root);
  useCalls(room, root, layer);
  useEffect(() => setOutcomeHidden(false), [view.outcome]);

  useEffect(() => { root.current?.querySelector(".tb-tile.watched")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [focus, wide]);

  const others = useMemo(() => seatsAround(view, home), [view.players.length, home]);
  const duel = view.players.length === 2;
  const maxWidth = 210;
  const board = (seat: Seat, mirrored: boolean) => (
    <Board key={seat} view={view} seat={seat} me={me} role={role} mirrored={mirrored} maxWidth={maxWidth} selected={seat === me ? ui.selected : NO_CARDS} attacks={ui.attacks} blocks={ui.blocks} blocker={ui.blocker} targeting={ui.targeting} preview={preview} />
  );
  // Teams fight side by side, so combat shows both teams in full.
  const together = view.phase === "combat" && view.players[home].team !== null && wide;
  const side = (seat: Seat) => (together ? [seat, ...teammatesOf(view, seat).filter((other) => !view.players[other].eliminated)] : [seat]);
  const half = (seat: Seat, mirrored: boolean) => {
    const seats = side(seat);
    return (
      <section className={`tb-half ${mirrored ? "far" : "near"}`}>
        {seats.map((each) => <div key={each} className="tb-field">{seats.length > 1 && <span className="tb-fieldname truncate">{view.players[each].name}</span>}{board(each, mirrored)}</div>)}
      </section>
    );
  };
  const tile = (seat: Seat) => (
    <SeatTile key={seat} view={view} seat={seat} home={home} watched={!ui.overview && seat === focus} legal={ui.targeting?.plan.fits({ kind: "seat", seat }) ?? false} holds={ui.targeting !== null && view.players[seat].battlefield.some((id) => ui.targeting!.plan.fits({ kind: "card", id }))} preview={preview}
      aimed={role === "attack" && [...ui.attacks.values()].some((target) => target.kind === "seat" && target.seat === seat)} />
  );
  const mulligan = view.status === "mulligan";
  const flat = !wide;

  return (
    <TableProvider value={table}>
      <div ref={root} className={`tb-root ${wide ? "wide" : "tall"} ${duel ? "duel" : ""} ${ui.targeting ? "targeting" : ""} ${ui.log ? "logged" : ""} ${ui.overview ? "over" : ""}`}>
        <h1 className="sr-only">Table</h1>
        {!ui.overview && <Mat view={view} seat={focus} far />}
        <Mat view={view} seat={home} />
        {!duel && !ui.overview && <nav className="tb-strip scroll" aria-label="Players">{others.map(tile)}</nav>}
        {ui.overview ? (
          <div className="tb-overview" data-n={view.players.length}>
            {[...others, home].map((seat) => (
              <section key={seat} className="tb-cell">
                {tile(seat)}
                <div className="tb-field"><Board view={view} seat={seat} me={me} role={role} maxWidth={140} selected={seat === me ? ui.selected : NO_CARDS} attacks={ui.attacks} blocks={ui.blocks} blocker={ui.blocker} targeting={ui.targeting} preview={preview} /></div>
              </section>
            ))}
          </div>
        ) : (
          <>
            <PlayerPanel key={`far${focus}`} seat={focus} far preview={preview} />
            {half(focus, true)}
            {half(home, false)}
          </>
        )}
        <Phases />
        <PlayerPanel seat={home} preview={preview} />
        {me !== null && !mulligan ? <Hand view={view} me={me} armed={ui.armed} aiming={ui.targeting?.source ?? null} flat={flat} /> : <div className="tb-hand" />}
        <aside className="tb-rail">
          <div className="tb-tools">
            {me !== null && !mulligan && <IconButton label="What should I do?" pressed={ui.hint} disabled={view.status !== "playing"} onClick={() => set({ hint: !ui.hint })}><Lightbulb /></IconButton>}
            <IconButton label="Undo" disabled={!view.canUndo} onClick={() => void table.undo()}><Undo2 /></IconButton>
            {me !== null && <IconButton className="tb-maketoken" label="Create a token" disabled={view.status !== "playing"} onClick={() => set({ dialog: { kind: "tokens" } })}><CopyPlus /></IconButton>}
            {!duel && <IconButton label="All boards" pressed={ui.overview} onClick={() => set({ overview: !ui.overview })}><LayoutGrid /></IconButton>}
            <IconButton label="Log and chat" pressed={ui.log} onClick={() => set({ log: !ui.log })}><MessageSquare /></IconButton>
            <IconButton label="Table menu" onClick={() => set({ dialog: { kind: "table" } })}><MenuIcon /></IconButton>
          </div>
          <Stack />
          {!mulligan && <Actions step={step} prompts={rest} lead={lead} brief={flat} />}
        </aside>
        <Notices />
        {ui.targeting && <p className="tb-banner" role="status">{ui.targeting.title}</p>}
        {ui.selected.size > 0 && <Selection table={table} />}
        {mulligan && <Mulligan />}
        {view.outcome && !outcomeHidden && <Outcome onHide={() => setOutcomeHidden(true)} />}
        {view.outcome && outcomeHidden && <Button className="tb-showresult" variant="primary" onClick={() => setOutcomeHidden(false)}>Show result</Button>}
        {snapshot.status === "reconnecting" && snapshot.role !== "host" && <p className="tb-offline" role="status">Connection lost. Trying to get back in.</p>}
        <Arrows table={table} rootRef={root} />
        <div ref={layer} className="tb-layerfx" aria-hidden />
        <Preview view={view} />
        {touch && ui.armed && <Armed id={ui.armed} />}
        {ui.log && (wide ? <Log /> : <Dialog title="Log and chat" className="tb-logsheet" onClose={() => set({ log: false })}><Log /></Dialog>)}
        <Dialogs table={table} />
        {ui.menu && <Menu anchor={ui.menu.anchor} items={ui.menu.items} onClose={() => set({ menu: null })} />}
      </div>
    </TableProvider>
  );
}
