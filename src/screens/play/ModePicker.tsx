import { opponentsOf, PRESET_IDS, PRESETS } from "../../game/presets.ts";
import type { PresetId } from "../../game/types.ts";
import { Segmented } from "../../ui/index.tsx";
import { places, seatTable } from "./SeatMap.tsx";

/** You are the filled seat; lines lead to the players you have to beat. */
function Diagram({ preset, count }: { preset: PresetId; count: number }) {
  const at = places(preset, count, 0).map(({ x, y }) => ({ x: 24 + (x - 50) * 0.46, y: 18 + (y - 50) * 0.42 }));
  const { teamSize } = PRESETS[preset];
  return (
    <svg className="pl-diagram" viewBox="0 0 48 36" aria-hidden>
      {teamSize > 0 && [0, teamSize].map((first) => <line key={first} className="team" x1={at[first].x} y1={at[first].y} x2={at[first + teamSize - 1].x} y2={at[first + teamSize - 1].y} />)}
      {teamSize === 0 && opponentsOf(seatTable(preset, count), 0).map((seat) => <line key={seat} x1={at[0].x} y1={at[0].y} x2={at[seat].x} y2={at[seat].y} />)}
      {at.map((place, seat) => <circle key={seat} className={seat === 0 ? "you" : undefined} cx={place.x} cy={place.y} r={3.6} />)}
    </svg>
  );
}

const SHORT: Partial<Record<PresetId, string>> = { "2hg": "2-Headed", "3hg": "3-Headed" };

export function ModePicker({ preset, seats, onChange }: { preset: PresetId; seats: number; onChange: (preset: PresetId, seats: number) => void }) {
  const move = (step: number) => onChange(PRESET_IDS[(PRESET_IDS.indexOf(preset) + step + PRESET_IDS.length) % PRESET_IDS.length], seats);
  return (
    <div className="pl-modes">
      <div role="radiogroup" aria-label="Mode" className="pl-mode-list" onKeyDown={(event) => {
        const step = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        move(step);
        const options = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
        options[(PRESET_IDS.indexOf(preset) + step + options.length) % options.length].focus();
      }}>
        {PRESET_IDS.map((id) => (
          <button key={id} type="button" role="radio" className="pl-mode" aria-checked={id === preset} tabIndex={id === preset ? 0 : -1} onClick={() => onChange(id, seats)}>
            <Diagram preset={id} count={id === "ffa" ? seats : PRESETS[id].defaultSeats} />
            <span><strong><span className="pl-long">{PRESETS[id].label}</span><span className="pl-short" aria-hidden>{SHORT[id] ?? PRESETS[id].label}</span></strong><span className="pl-mode-about">{PRESETS[id].summary}</span></span>
          </button>
        ))}
      </div>
      {preset === "ffa" && (
        <div className="pl-count">
          <span className="field-label">Players</span>
          <Segmented label="Players" value={String(seats)} onChange={(value) => onChange("ffa", Number(value))} options={["2", "3", "4", "5", "6"].map((value) => ({ value, label: value }))} />
        </div>
      )}
    </div>
  );
}
