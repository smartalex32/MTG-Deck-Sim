// The table seen from above: you at the bottom, everyone else around it.
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { opponentsOf, PRESETS, TEAM_NAMES, teamOf } from "../../game/presets.ts";
import type { PresetId, Seat } from "../../game/types.ts";
import { Button, MenuButton, type MenuEntry } from "../../ui/index.tsx";
import { Art } from "../shared/DeckPicker.tsx";

export interface Place { readonly x: number; readonly y: number }

/** Center of each seat in percent. Teams face each other; otherwise play goes clockwise. */
export function places(preset: PresetId, count: number, me: Seat): Place[] {
  const { teamSize } = PRESETS[preset];
  return Array.from({ length: count }, (_, seat) => {
    if (teamSize) {
      const near = teamOf(preset, seat) === teamOf(preset, me);
      const step = ((seat % teamSize) - (teamSize - 1) / 2) * (teamSize === 2 ? 36 : 32);
      return { x: 50 + (near ? step : -step), y: near ? 80 : 20 };
    }
    const angle = Math.PI * (0.5 + (2 * (seat - me)) / count);
    return { x: 50 + Math.cos(angle) * 37, y: 50 + Math.sin(angle) * 31 };
  });
}

/** Seats as only the mode matters: no names, no decks. */
export const seatTable = (preset: PresetId, count: number) => ({
  preset, players: Array.from({ length: count }, (_, seat) => ({ seat, team: teamOf(preset, seat), eliminated: false, name: "" })),
});

/** The two sides of a team table, yours first. Someone watching sees team names. */
function sides(preset: PresetId, me: Seat | null): string[] {
  if (!PRESETS[preset].teamSize) return [];
  return me === null ? TEAM_NAMES.map((name) => `Team ${name}`) : ["Your team", "Opponents"];
}

export interface SeatFace {
  readonly key: string | number;
  readonly art?: string;
  readonly name: string;
  readonly detail: ReactNode;
  readonly state?: ReactNode;
  /** What pressing the seat does, for screen readers. */
  readonly label: string;
  readonly open?: boolean;
  readonly items?: readonly MenuEntry[];
  readonly onPress?: () => void;
}

export function SeatMap({ preset, me, seats, children }: { preset: PresetId; me: Seat | null; seats: readonly SeatFace[]; children: ReactNode }) {
  const at = places(preset, seats.length, me ?? 0);
  const near = (seat: Seat) => teamOf(preset, seat) === teamOf(preset, me ?? 0);
  const teams = sides(preset, me);
  const rivals = preset === "pinnacle" && me !== null ? opponentsOf(seatTable(preset, seats.length), me) : [];
  return (
    <div className={`pl-map ${teams.length ? "teams" : ""}`} data-count={seats.length}>
      {teams.length ? <><div className="pl-felt near" /><div className="pl-felt far" /></> : <div className="pl-felt" />}
      {rivals.length > 0 && <svg className="pl-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{rivals.map((seat) => <line key={seat} x1={at[me!].x} y1={at[me!].y} x2={at[seat].x} y2={at[seat].y} />)}</svg>}
      <div className="pl-center">{children}</div>
      <ul className="pl-seats">
        {teams.map((name, side) => <li key={name} className={`pl-team ${side ? "far" : "near"}`}>{name}</li>)}
        {seats.map((seat, index) => (
          <li key={seat.key} className={`${index === me ? "pl-you" : ""} ${near(index) ? "near" : "far"}`} style={{ left: `${at[index].x}%`, top: `${at[index].y}%` }}>
            <SeatTile seat={seat} note={rivals.includes(index) ? "Your opponent" : null} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function SeatTile({ seat, note }: { seat: SeatFace; note: string | null }) {
  const menu = seat.items?.some(Boolean);
  const className = `pl-seat ${seat.open ? "open" : ""}`;
  const body = (
    <>
      {seat.open ? !seat.state && (menu || seat.onPress) && <Plus className="pl-plus" /> : <Art src={seat.art} />}
      <span className="pl-seat-top">{note && <span className="pl-note">{note}</span>}{seat.state}</span>
      <span className="pl-seat-text"><strong className="truncate">{seat.name}</strong><span className="truncate">{seat.detail}</span></span>
    </>
  );
  if (menu) return <MenuButton className={className} items={seat.items!} label={seat.label}>{body}</MenuButton>;
  return <Button className={className} aria-label={seat.label} disabled={!seat.onPress} onClick={seat.onPress}>{body}</Button>;
}
