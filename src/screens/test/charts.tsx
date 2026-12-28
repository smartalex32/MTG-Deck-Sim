import type { CSSProperties } from "react";
import { percent } from "../../format.ts";
import { type Rate } from "./history.ts";

const at = (share: number) => `${share * 100}%`;

/** Win rate from 0 to 100%, with its 95% range and an earlier result to compare with. */
export function RateBar({ rate, even, earlier, quiet }: { rate: Rate | null; even: number; earlier?: Rate | null; quiet?: boolean }) {
  return (
    <span className={`ts-rate ${quiet ? "quiet" : ""}`} role="img" aria-label={rate ? `${percent(rate.rate)} wins, likely between ${percent(rate.low)} and ${percent(rate.high)}${earlier ? `, earlier ${percent(earlier.rate)}` : ""}` : "No result yet"}>
      <span className="ts-even" style={{ left: at(even) }} />
      {rate && <span className="ts-fill" style={{ "--to": rate.rate } as CSSProperties} />}
      {rate && <span className="ts-range" style={{ left: at(rate.low), width: at(rate.high - rate.low) }} />}
      {earlier && <span className="ts-earlier" style={{ left: at(earlier.rate) }} />}
    </span>
  );
}

/** One value per turn as columns, with round gridlines. */
export function Columns({ title, values, max, format }: { title: string; values: readonly (number | null)[]; max: number; format: (value: number) => string }) {
  const best = values.reduce<number>((top, value, index) => ((value ?? 0) > (values[top] ?? 0) ? index : top), 0);
  return (
    <figure className="ts-chart">
      <figcaption><h3>{title}</h3></figcaption>
      <div className="ts-plot" role="img" aria-label={`${title}: ${values.map((value, index) => `turn ${index + 1} ${value === null ? "none" : format(value)}`).join(", ")}`}>
        {[1, 0.5, 0].map((line) => <span key={line} className="ts-line" style={{ bottom: at(line) }}><span className="num">{format(max * line).replace(".0", "")}</span></span>)}
        <div className="ts-columns">
          {values.map((value, index) => (
            <span key={index} className="ts-column">
              <span className="ts-bar" style={{ "--to": Math.min(1, (value ?? 0) / max) } as CSSProperties} />
              <span className={`ts-value num ${index === best ? "best" : ""}`} style={{ bottom: at(Math.min(1, (value ?? 0) / max)) }}>{value === null ? "None" : format(value)}</span>
            </span>
          ))}
        </div>
      </div>
      <div className="ts-turns num" aria-hidden><span className="ts-axis">Turn</span>{values.map((_, index) => <span key={index}>{index + 1}</span>)}</div>
    </figure>
  );
}
