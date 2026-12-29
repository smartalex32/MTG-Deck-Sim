// Card browsers: graveyards, exile, shown hands, the library search, and the top of the library.
import { ArrowDownToLine, ArrowUpToLine, Hand, Search, Skull } from "lucide-react";
import { useMemo, useState } from "react";
import { choicesFor } from "../../../game/choices.ts";
import { permitFor, publicName } from "../../../game/table.ts";
import { matchesFilter } from "../../../game/text.ts";
import type { CardId, GameView, Seat, Waiting, Zone } from "../../../game/types.ts";
import { plural } from "../../../format.ts";
import { Button, CardImage, Dialog, Switch } from "../../../ui/index.tsx";
import { readableFace } from "../faces.ts";
import { useTableApi } from "../useTable.ts";

type Place = Exclude<Zone, "stack">;
const TITLES = { graveyard: "graveyard", exile: "exile", hand: "hand" };

const matches = (view: GameView, id: CardId, query: string) => {
  if (!query) return true;
  const face = readableFace(view, view.cards[id]);
  const text = `${publicName(view, view.cards[id])} ${face?.typeLine ?? ""} ${face?.oracleText ?? ""}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
};

function Grid({ cards, picked, onPick, stacked }: { cards: readonly CardId[]; picked: ReadonlySet<CardId>; onPick: (id: CardId) => void; stacked?: boolean }) {
  const { view } = useTableApi();
  // In a library copies are interchangeable, so they share one picture.
  const piles = new Map<string, CardId[]>();
  for (const id of cards) { const key = (stacked && view.cards[id].defId) || id; piles.set(key, [...(piles.get(key) ?? []), id]); }
  return (
    <div className="tb-cardgrid">
      {[...piles].map(([key, ids]) => {
        const face = readableFace(view, view.cards[ids[0]]);
        const n = ids.filter((id) => picked.has(id)).length;
        const next = ids.find((id) => !picked.has(id));
        return (
          <button key={key} type="button" className={`tb-pick ${n ? "on" : ""}`} aria-pressed={n > 0} aria-label={`${face?.name ?? "Face-down card"}${ids.length > 1 ? `, ${ids.length} copies` : ""}${n ? `, ${n} selected` : ""}`} onClick={() => (next && (ids.length > 1 || !n) ? onPick(next) : ids.filter((id) => picked.has(id)).forEach(onPick))}>
            <CardImage face={face} back={!face} />
            {ids.length > 1 && <span className="tb-copies num">{n ? `${n} of ${ids.length}` : `×${ids.length}`}</span>}
          </button>
        );
      })}
    </div>
  );
}

function usePicked() {
  const [picked, setPicked] = useState<ReadonlySet<CardId>>(new Set());
  const toggle = (id: CardId) => setPicked((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  return { picked, toggle, clear: () => setPicked(new Set()) };
}

export function ZoneDialog({ seat, zone, onClose }: { seat: Seat; zone: "graveyard" | "exile" | "hand"; onClose: () => void }) {
  const { view, me, act, inspect, play } = useTableApi();
  const [query, setQuery] = useState("");
  const { picked, toggle, clear } = usePicked();
  const all = [...view.players[seat][zone]].reverse();
  const cards = all.filter((id) => matches(view, id, query));
  const chosen = [...picked].filter((id) => all.includes(id));
  const send = (to: Place, position?: "top" | "bottom") => { void act({ type: "move", cards: chosen, to, position }); clear(); };
  const own = seat === me ? "Your" : `${view.players[seat].name}'s`;
  return (
    <Dialog title={`${own} ${TITLES[zone]}, ${plural(all.length, "card")}`} onClose={onClose} width={920} footer={me !== null && chosen.length > 0 && (
      <>
        <span className="tb-footnote num">{chosen.length} selected</span>
        {chosen.length === 1 && <Button variant="ghost" onClick={() => inspect(chosen[0])}>Open</Button>}
        {chosen.length === 1 && zone !== "hand" && (seat === me || permitFor(view, me, view.cards[chosen[0]])) && <Button onClick={() => play(chosen[0])}>Cast</Button>}
        {zone !== "hand" && <Button onClick={() => send("hand")}>Hand</Button>}
        <Button onClick={() => send("battlefield")}>Battlefield</Button>
        {zone !== "graveyard" && <Button onClick={() => send("graveyard")}>Graveyard</Button>}
        {zone !== "exile" && <Button onClick={() => send("exile")}>Exile</Button>}
        <Button onClick={() => send("library", "top")}>Library top</Button>
        <Button onClick={() => send("library", "bottom")}>Library bottom</Button>
      </>)}>
      {all.length > 12 && <div className="input-icon tb-filter"><Search /><input className="input" type="search" value={query} placeholder="Name, type or text" aria-label="Filter cards" onChange={(event) => setQuery(event.target.value)} /></div>}
      {cards.length ? <Grid cards={cards} picked={picked} onPick={toggle} /> : <p className="empty muted">{all.length ? "No card matches" : "No cards here yet"}</p>}
    </Dialog>
  );
}

/** Open while the player is searching. Closing shuffles. */
export function LibrarySearch() {
  const { view, me, act, ui, set } = useTableApi();
  const hint = ui.search;
  const [query, setQuery] = useState("");
  const [fitting, setFitting] = useState(true);
  const [to, setTo] = useState<Place>(hint?.to ?? "hand");
  const [tapped, setTapped] = useState(hint?.tapped ?? false);
  const { picked, toggle, clear } = usePicked();
  const all = view.players[me!].library ?? [];
  const cards = useMemo(() => all.filter((id) => matches(view, id, query) && (!hint || !fitting || matchesFilter(view, me!, view.cards[id], hint.what))), [all, view, query, hint, fitting, me]);
  const chosen = [...picked].filter((id) => all.includes(id));
  const done = async () => { set({ search: null }); await act({ type: "shuffle" }); };
  // Cultivate and friends: the first card goes to the battlefield, the rest to hand.
  const split = hint?.rest && to === hint.to && chosen.length > 1;
  const take = async () => {
    if (to === "library") {
      // Held aside while the rest is shuffled, then put on top.
      if (!(await act({ type: "move", cards: chosen, to: "hand" }))) return;
      await done();
      return void act({ type: "move", cards: chosen, to: "library", position: "top" });
    }
    if (!(await act({ type: "move", cards: split ? chosen.slice(0, 1) : chosen, to, tapped: to === "battlefield" ? tapped : undefined }))) return;
    if (split) await act({ type: "move", cards: chosen.slice(1), to: "hand" });
    clear();
    await done();
  };
  const where: Record<string, string> = { hand: "into your hand", battlefield: "onto the battlefield", graveyard: "into the graveyard", exile: "into exile", library: "on top" };
  const names: Record<string, string> = { hand: "Hand", battlefield: "Battlefield", graveyard: "Graveyard", exile: "Exile", library: "Top of library" };
  return (
    <Dialog title="Search your library" onClose={() => void done()} width={980} footer={
      <>
        <select className="input tb-dest" value={to} aria-label="Destination" onChange={(event) => setTo(event.target.value as Place)}>
          {Object.entries(names).map(([zone, name]) => <option key={zone} value={zone}>{name}</option>)}
        </select>
        {to === "battlefield" && <Switch checked={tapped} onChange={setTapped}>Tapped</Switch>}
        <span className="spacer" />
        <Button variant="ghost" onClick={() => void done()}>Close and shuffle</Button>
        <Button variant="primary" disabled={!chosen.length} onClick={() => void take()}>{split ? `Put 1 ${where[to]}, ${chosen.length - 1} into your hand` : `Put ${chosen.length || "cards"} ${where[to]}`}</Button>
      </>}>
      <div className="row wrap tb-filter">
        <div className="input-icon"><Search /><input className="input" type="search" data-autofocus value={query} placeholder={`Filter ${all.length} cards by name, type or text`} aria-label="Filter cards" onChange={(event) => setQuery(event.target.value)} /></div>
        {hint && <Switch checked={fitting} onChange={setFitting}>Only what fits</Switch>}
      </div>
      {cards.length ? <Grid cards={cards} picked={picked} onPick={toggle} stacked /> : <p className="empty muted">No card matches</p>}
    </Dialog>
  );
}

/** The library a card like Scheming Symmetry or Opposition Agent lets you search. The card says where the finds go. */
export function LibrarySeek({ item }: { item: Waiting }) {
  const { view, act } = useTableApi();
  const [query, setQuery] = useState("");
  const { picked, toggle } = usePicked();
  const owner = item.player ?? item.seat;
  const options = useMemo(() => choicesFor(view, item), [view, item]);
  const cards = options.filter((id) => matches(view, id, query));
  const chosen = [...picked].filter((id) => options.includes(id));
  const most = item.count ?? 1;
  const pick = (id: CardId) => { if (!picked.has(id) && chosen.length >= most) toggle(chosen[0]); toggle(id); };
  const answer = (ids: readonly CardId[]) => void act({ type: "answerTrigger", id: item.id, ...(ids.length ? { targets: ids.map((id) => ({ kind: "card" as const, id })) } : { skip: true }) });
  const where = item.to === "graveyard" ? "Put in graveyard" : item.to === "tapped" ? "Put into play tapped" : item.to === "battlefield" ? "Put into play" : item.to === "top" ? "Put on top" : item.to === "exile" ? "Exile, to play later" : "Exile face down";
  return (
    <Dialog title={owner === item.seat ? "Search your library" : `Search ${view.players[owner].name}'s library`} onClose={() => void act({ type: "search", open: false })} width={980} footer={
      <>
        <span className="tb-footnote num">{most > 1 ? `Up to ${plural(most, "card")}` : "One card"}</span>
        <span className="spacer" />
        <Button variant="ghost" onClick={() => answer([])}>Find nothing</Button>
        <Button variant="primary" disabled={!chosen.length} onClick={() => answer(chosen)}>{where}</Button>
      </>}>
      <div className="input-icon tb-filter"><Search /><input className="input" type="search" data-autofocus value={query} placeholder={`Filter ${options.length} cards by name, type or text`} aria-label="Filter cards" onChange={(event) => setQuery(event.target.value)} /></div>
      {cards.length ? <Grid cards={cards} picked={picked} onPick={pick} stacked /> : <p className="empty muted">No card matches</p>}
    </Dialog>
  );
}

type Bin = "top" | "bottom" | "graveyard" | "hand";
const BINS: readonly { bin: Bin; label: string; icon: React.ReactNode }[] = [
  { bin: "top", label: "Top", icon: <ArrowUpToLine /> }, { bin: "bottom", label: "Bottom", icon: <ArrowDownToLine /> }, { bin: "graveyard", label: "Graveyard", icon: <Skull /> }, { bin: "hand", label: "Hand", icon: <Hand /> },
];

/** Open while the player looks at the top of their library. Every card needs a place. */
export function Arrange({ cards }: { cards: readonly CardId[] }) {
  const { view, act } = useTableApi();
  const [places, setPlaces] = useState<ReadonlyMap<CardId, Bin>>(new Map());
  const [order, setOrder] = useState<readonly CardId[]>(cards);
  const [dragged, setDragged] = useState<CardId | null>(null);
  const ids = [...order.filter((id) => cards.includes(id)), ...cards.filter((id) => !order.includes(id))];
  const placeOf = (id: CardId) => places.get(id) ?? "top";
  const inBin = (bin: Bin) => ids.filter((id) => placeOf(id) === bin);
  const put = (id: CardId, bin: Bin, before?: CardId) => {
    setPlaces((now) => new Map(now).set(id, bin));
    setOrder(() => { const rest = ids.filter((other) => other !== id); rest.splice(before ? rest.indexOf(before) : rest.length, 0, id); return rest; });
  };
  const finish = () => void act({ type: "arrange", top: inBin("top"), bottom: inBin("bottom"), graveyard: inBin("graveyard"), hand: inBin("hand") });
  return (
    <Dialog title={cards.length === 1 ? "Top card of your library" : `Top ${cards.length} cards of your library`} onClose={finish} width={Math.min(980, 420 + cards.length * 130)} footer={<Button variant="primary" onClick={finish}>Done</Button>}>
      <div className="tb-arrange">
        {BINS.map(({ bin, label, icon }) => (
          <section key={bin} className={`tb-bin ${inBin(bin).length ? "" : "none"}`} aria-label={label} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (dragged) put(dragged, bin); setDragged(null); }}>
            <h3>{icon}{label}{bin === "top" && inBin(bin).length > 1 && <span className="muted">first card is drawn first</span>}</h3>
            <div>
              {inBin(bin).map((id) => (
                <div key={id} className="tb-looked" draggable onDragStart={() => setDragged(id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.stopPropagation(); if (dragged && dragged !== id) put(dragged, bin, id); setDragged(null); }}>
                  <CardImage face={readableFace(view, view.cards[id])} eager />
                  <div className="tb-lookbar">{BINS.filter((other) => other.bin !== bin).map((other) => <button key={other.bin} type="button" title={other.label} aria-label={`${readableFace(view, view.cards[id])?.name}: ${other.label}`} onClick={() => put(id, other.bin)}>{other.icon}</button>)}</div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
