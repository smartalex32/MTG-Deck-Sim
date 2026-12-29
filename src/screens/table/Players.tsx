// People at the table: the full panel beside a board, and the compact tile in the strip.
import { Bug, Crown, Ghost, Hand as HandIcon, Mountain, PawPrint, Shapes, Skull, Swords, WifiOff } from "lucide-react";
import { memo } from "react";
import type { CombatPreview } from "../../game/combat.ts";
import { MANA_KINDS } from "../../game/mana.ts";
import { activeSeats, groupOf, opponentsOf, TEAM_NAMES } from "../../game/presets.ts";
import { isType } from "../../game/text.ts";
import type { GameView, Seat } from "../../game/types.ts";
import { CardImage, Mana } from "../../ui/index.tsx";
import { coverArt, shownFace } from "./faces.ts";
import { poolSize } from "./model.ts";
import { libraryMenu } from "./menus.tsx";
import { useTableApi } from "./useTable.ts";

/** Life this seat would have after the combat on the table, or null when it stays the same. */
function lifeAfter(view: GameView, seat: Seat, preview: CombatPreview | null): number | null {
  if (!preview) return null;
  const group = groupOf(view, seat);
  const lost = preview.damageToPlayers.filter((hit) => group.includes(hit.seat) && !hit.infect).reduce((sum, hit) => sum + hit.amount, 0);
  const gained = preview.lifegain.filter((gain) => group.includes(gain.seat)).reduce((sum, gain) => sum + gain.amount, 0);
  return lost || gained ? view.players[seat].life - lost + gained : null;
}

function Avatar({ view, seat }: { view: GameView; seat: Seat }) {
  const art = coverArt(view, seat);
  return <span className="tb-avatar">{art ? <img crossOrigin="anonymous" src={art} alt="" draggable={false} /> : <span aria-hidden>{view.players[seat].name.slice(0, 1).toUpperCase()}</span>}</span>;
}

/** Only totals that matter: poison, the worst commander damage, and named counters. */
function Marks({ view, seat }: { view: GameView; seat: Seat }) {
  const { poison, commanderDamage, counters } = view.players[seat];
  const worst = Math.max(0, ...Object.values(commanderDamage));
  const others = Object.entries(counters).filter(([, n]) => n > 0);
  if (!poison && !worst && !others.length) return null;
  return (
    <span className="tb-marks num">
      {poison > 0 && <span title="Poison" aria-label={`${poison} poison`}><Bug />{poison}</span>}
      {worst > 0 && <span title="Most commander damage from one commander" aria-label={`${worst} commander damage`}><Crown />{worst}</span>}
      {others.slice(0, 2).map(([name, n]) => <span key={name}>{n} {name}</span>)}
    </span>
  );
}

function status(view: GameView, seat: Seat): string | null {
  const player = view.players[seat];
  if (player.eliminated) return "Out";
  if (!player.connected) return "Offline";
  if (view.searching === seat) return "Searching";
  if (view.status === "mulligan" && !player.kept) return "Choosing a hand";
  return null;
}

/** What the combat on the table would do to their life. */
const Change = ({ by }: { by: number }) => <em className={by < 0 ? "bad" : "good"}>{by < 0 ? `−${-by}` : `+${by}`}</em>;

export function PlayerPanel({ seat, far = false, preview }: { seat: Seat; far?: boolean; preview: CombatPreview | null }) {
  const table = useTableApi();
  const { view, me, set, ui } = table;
  const player = view.players[seat];
  const mine = seat === me;
  const after = lifeAfter(view, seat, preview);
  const note = status(view, seat);
  const about = note ?? (player.team !== null ? `Team ${TEAM_NAMES[player.team]}` : view.preset === "pinnacle" && me !== null && opponentsOf(view, me).includes(seat) ? "Your opponent" : null);
  const active = activeSeats(view).includes(seat) && view.status === "playing";
  const legal = ui.targeting?.plan.fits({ kind: "seat", seat });
  const newest = view.cards[player.graveyard.at(-1) ?? ""];
  const exiled = view.cards[player.exile.at(-1) ?? ""];
  const command = view.cards[player.command[0] ?? ""];
  const openZone = (zone: "graveyard" | "exile") => () => set({ dialog: { kind: "zone", seat, zone } });
  return (
    <div className={`tb-panel ${far ? "far" : "near"} ${active ? "active" : ""} ${player.eliminated ? "out" : ""}`}>
      <div className={`tb-person ${legal ? "can" : ""}`} data-seat={seat} data-face={seat} role="button" tabIndex={0} aria-label={`${player.name}, ${player.life} life${active ? ", taking their turn" : ""}`}>
        <Avatar view={view} seat={seat} />
        <span className="tb-person-text">
          <span className="tb-life num">{player.life}{after !== null && <Change by={after - player.life} />}</span>
          <span className="tb-name truncate">{player.name}</span>
          {about && <span className="tb-note truncate">{about}</span>}
          {mine && !note && <span className="tb-note tb-handnote num">{player.handCount} in hand</span>}
        </span>
        <Marks view={view} seat={seat} />
      </div>
      <div className="tb-piles">
        <button type="button" className="tb-pilebtn" data-pile={`${seat}:library`} disabled={!mine} aria-label={`Library, ${player.libraryCount} cards`} title="Library"
          onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); set({ menu: { anchor: { x: rect.left, y: rect.top, rect }, items: libraryMenu(table) } }); }}>
          <CardImage back small /><span className="num">{player.libraryCount}</span>
        </button>
        <button type="button" className="tb-pilebtn" data-pile={`${seat}:graveyard`} aria-label={`Graveyard, ${player.graveyard.length} cards`} title="Graveyard" onClick={openZone("graveyard")}>
          {newest ? <CardImage face={shownFace(view, newest)} small eager /> : <span className="mtg tb-empty"><Skull /></span>}<span className="num">{player.graveyard.length}</span>
        </button>
        <button type="button" className="tb-pilebtn" data-pile={`${seat}:exile`} aria-label={`Exile, ${player.exile.length} cards`} title="Exile" onClick={openZone("exile")}>
          {exiled ? <CardImage face={shownFace(view, exiled)} back={exiled.faceDown} small eager /> : <span className="mtg tb-empty"><Ghost /></span>}<span className="num">{player.exile.length}</span>
        </button>
        {!mine && (
          <button type="button" className="tb-pilebtn" data-pile={`${seat}:hand`} aria-label={`Hand, ${player.handCount} cards`} title="Hand" disabled={!player.hand.length} onClick={() => set({ dialog: { kind: "zone", seat, zone: "hand" } })}>
            <CardImage back small /><HandIcon className="tb-pileicon" /><span className="num">{player.handCount}</span>
          </button>
        )}
        {!mine && command && <span className="tb-pilebtn tb-commander" data-ids={command.id} data-pile={`${seat}:command`} role="button" tabIndex={0} aria-label={`Command zone: ${shownFace(view, command)?.name}`}><CardImage face={shownFace(view, command)} small eager /><Crown className="tb-pileicon" /></span>}
      </div>
      {poolSize(view, seat) > 0 && (
        <button type="button" className="tb-pool" aria-label="Mana pool" disabled={!mine} onClick={() => set({ dialog: { kind: "player", seat } })}>
          {MANA_KINDS.filter((kind) => player.mana[kind] > 0).map((kind) => <span key={kind} className="num"><Mana cost={`{${kind}}`} />{player.mana[kind]}</span>)}
        </button>
      )}
    </div>
  );
}

export const SeatTile = memo(function SeatTile({ view, seat, home, watched, legal, holds, preview, aimed }: { view: GameView; seat: Seat; home: Seat; watched: boolean; legal: boolean; /** Something on this board can be chosen. */ holds: boolean; preview: CombatPreview | null; aimed: boolean }) {
  const player = view.players[seat];
  const cards = player.battlefield.map((id) => view.cards[id]);
  const lands = cards.filter((card) => isType(view, card, "land")).length;
  const creatures = cards.filter((card) => isType(view, card, "creature")).length;
  const after = lifeAfter(view, seat, preview);
  const active = activeSeats(view).includes(seat) && view.status === "playing";
  const note = status(view, seat);
  const relation = view.preset === "pinnacle" && opponentsOf(view, home).includes(seat) ? "Your opponent" : player.team !== null ? (player.team === view.players[home].team ? "Your team" : `Team ${TEAM_NAMES[player.team]}`) : null;
  return (
    <div className={`tb-tile ${active ? "active" : ""} ${watched ? "watched" : ""} ${legal ? "can" : ""} ${holds ? "holds" : ""} ${aimed ? "aimed" : ""} ${player.eliminated ? "out" : ""}`} data-seat={seat} role="button" tabIndex={0} aria-pressed={watched}
      aria-label={`${player.name}${relation ? `, ${relation}` : ""}, ${player.life} life, ${player.handCount} cards in hand, ${creatures} creatures, ${lands} lands${active ? ", taking their turn" : ""}${note ? `, ${note}` : ""}`}>
      <Avatar view={view} seat={seat} />
      <span className="tb-tile-text">
        <span className="tb-tile-top"><span className="tb-name truncate">{player.name}</span>{relation === "Your opponent" && <span className="tb-foe"><Swords />Opponent</span>}<Marks view={view} seat={seat} /></span>
        {note && !player.kept ? <span className="tb-tile-facts">{note}</span> : note === "Offline" || note === "Out" ? <span className="tb-tile-facts">{note === "Offline" && <WifiOff />}{note}</span> : (
          <span className="tb-tile-facts num">
            <span><HandIcon />{player.handCount}</span><span><PawPrint />{creatures}</span><span><Mountain />{lands}</span><span className="wide"><Shapes />{cards.length - lands - creatures}</span>
          </span>
        )}
      </span>
      <span className="tb-life num">{player.life}{after !== null && <Change by={after - player.life} />}</span>
    </div>
  );
});

