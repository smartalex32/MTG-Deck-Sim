import type { ReactNode } from "react";
import { COLORS } from "../../cards/types.ts";
import type { ColorBalance, CurveBucket, CurveColor } from "../../deck/stats.ts";
import type { OddsRow } from "../../deck/odds.ts";
import { Mana } from "../../ui/index.tsx";

const CURVE_COLORS: readonly CurveColor[] = [...COLORS, "multi", "colorless"];
const CURVE_NAMES: Readonly<Record<CurveColor, string>> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", multi: "Multicolor", colorless: "Colorless" };
const tone = (color: CurveColor) => `var(--mana-${color === "multi" ? "M" : color === "colorless" ? "C" : color})`;
const percent = (value: number) => `${Math.round(value * 100)}%`;

export function Curve({ curve, active, onPick }: { curve: readonly CurveBucket[]; active: number | null; onPick: (manaValue: number) => void }) {
  const totals = curve.map((bucket) => bucket.permanents + bucket.spells);
  const top = Math.max(1, ...totals);
  const used = CURVE_COLORS.filter((color) => curve.some((bucket) => bucket.byColor[color]));
  return (
    <figure>
      <div className="db-curve">{curve.map((bucket, index) => {
        const parts = CURVE_COLORS.filter((color) => bucket.byColor[color]);
        const name = `Mana value ${bucket.manaValue}${bucket.manaValue === 7 ? " or more" : ""}`;
        return (
          <button key={bucket.manaValue} type="button" aria-pressed={active === bucket.manaValue} disabled={!totals[index]} onClick={() => onPick(bucket.manaValue)}
            title={`${name}: ${totals[index]} (${bucket.permanents} permanents, ${bucket.spells} instants and sorceries)`} aria-label={`${name}: ${parts.map((color) => `${bucket.byColor[color]} ${CURVE_NAMES[color].toLowerCase()}`).join(", ") || "none"}`}>
            <span className="db-curve-bar"><span className="num">{totals[index] || ""}</span>
              <span className="db-curve-stack" style={{ height: `${(totals[index] / top) * 100}%` }}>{parts.map((color) => <i key={color} style={{ flexGrow: bucket.byColor[color], background: tone(color) }} />)}</span></span>
            <span className="num muted">{bucket.manaValue}{bucket.manaValue === 7 && "+"}</span>
          </button>
        );
      })}</div>
      {used.length > 1 && <figcaption className="db-legend">{used.map((color) => <span key={color}><i style={{ background: tone(color) }} />{CURVE_NAMES[color]}</span>)}</figcaption>}
    </figure>
  );
}

/** Mana symbols against sources for each color, both as a share of their total. */
export function ColorBars({ colors }: { colors: readonly ColorBalance[] }) {
  const sources = Math.max(1, colors.reduce((sum, color) => sum + color.sources, 0));
  const top = Math.max(0.01, ...colors.map((color) => Math.max(color.pipShare, color.sources / sources)));
  return (
    <figure>
      <table className="db-colors">
        <thead><tr><th><span className="sr-only">Color</span></th><th><span className="sr-only">Share</span></th><th><i data-kind="pips" />Symbols</th><th><i data-kind="sources" />Sources</th></tr></thead>
        <tbody>{colors.map((color) => (
          <tr key={color.color}>
            <th scope="row"><Mana cost={`{${color.color}}`} className="lg" /></th>
            <td aria-hidden="true"><i data-kind="pips" style={{ width: `${(color.pipShare / top) * 100}%`, background: `var(--mana-${color.color})` }} /><i data-kind="sources" style={{ width: `${(color.sources / sources / top) * 100}%`, background: `var(--mana-${color.color})` }} /></td>
            <td className="num" title={`${percent(color.pipShare)} of all mana symbols`}>{color.pips}</td><td className="num" title={`${color.landSources} lands, ${color.sources - color.landSources} other cards`}>{color.sources}</td>
          </tr>))}</tbody>
      </table>
    </figure>
  );
}

export interface Bar { readonly name: string; readonly value: number; readonly label?: string; readonly target?: number | null }
/** Horizontal bars; a tick marks the target. */
export function Bars({ bars, active, onPick }: { bars: readonly Bar[]; active?: string | null; onPick?: (name: string) => void }) {
  const top = Math.max(1, ...bars.map((bar) => Math.max(bar.value, bar.target ?? 0)));
  return (
    <ul className="db-bars">{bars.map((bar) => {
      const body: ReactNode = <>
        <span className="truncate">{bar.name}</span>
        <span className="db-bar"><i style={{ width: `${(bar.value / top) * 100}%` }} />{bar.target ? <b style={{ left: `${(bar.target / top) * 100}%` }} /> : null}</span>
        <span className="num">{bar.label ?? bar.value}{bar.target ? <span className="muted">/{bar.target}</span> : null}</span>
      </>;
      return <li key={bar.name}>{onPick ? <button type="button" aria-pressed={active === bar.name} disabled={!bar.value} aria-label={`${bar.name}: ${bar.value}${bar.target ? `, target ${bar.target}` : ""}`} onClick={() => onPick(bar.name)}>{body}</button> : <div>{body}</div>}</li>;
    })}</ul>
  );
}

const TURNS = 8;
export function OddsLine({ rows, label }: { rows: readonly OddsRow[]; label: string }) {
  const shown = rows.slice(0, TURNS);
  const points = shown.map((row, index) => [((index + 0.5) / TURNS) * 320, 8 + (1 - row.chance) * 84] as const);
  return (
    <figure className="db-odds">
      <svg viewBox="0 0 320 100" role="img" aria-label={`${label}: ${shown.map((row) => `turn ${row.turn} ${percent(row.chance)}`).join(", ")}`}>
        <line x1="0" x2="320" y1="92" y2="92" /><line x1="0" x2="320" y1="50" y2="50" /><line x1="0" x2="320" y1="8" y2="8" />
        <polyline points={points.map((point) => point.join(",")).join(" ")} />
        {points.map(([x, y], index) => <circle key={index} cx={x} cy={y} r="4"><title>{`Turn ${shown[index].turn}: ${percent(shown[index].chance)}`}</title></circle>)}
      </svg>
      <div className="db-odds-row num" aria-hidden="true">{shown.map((row) => <span key={row.turn}><strong>{percent(row.chance)}</strong><span className="muted">T{row.turn}</span></span>)}</div>
    </figure>
  );
}

export function ColorOdds({ colors }: { colors: readonly ColorBalance[] }) {
  const turns = [1, 2, 3, 4, 5, 6];
  return (
    <table className="db-table num">
      <thead><tr><th><span className="sr-only">Color</span></th>{turns.map((turn) => <th key={turn} scope="col">T{turn}</th>)}</tr></thead>
      <tbody>{colors.map((color) => <tr key={color.color}><th scope="row"><Mana cost={`{${color.color}}`} className="lg" /></th>{turns.map((turn) => <td key={turn}>{percent(color.byTurn[turn - 1]?.chance ?? 0)}</td>)}</tr>)}</tbody>
    </table>
  );
}
