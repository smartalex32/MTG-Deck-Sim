// One permanent: the printed card plus what the table knows about it.
import { Hourglass, Skull, StickyNote } from "lucide-react";
import { memo } from "react";
import type { CardFace } from "../../cards/types.ts";
import { CardImage } from "../../ui/index.tsx";
import { counterArt } from "./counters.ts";

export interface PermanentProps {
  readonly ids: string;
  readonly face: CardFace | undefined;
  readonly name: string;
  readonly small: boolean;
  readonly tapped: boolean;
  /** "4/4", loyalty or defense. */
  readonly size: string;
  /** Compared with the printed value. */
  readonly tone: "up" | "down" | "hurt" | "";
  /** "Flying:1|+1/+1:3" */
  readonly counters: string;
  readonly count: number;
  readonly sick: boolean;
  readonly noted: boolean;
  /** Who it attacks, with their picture. */
  readonly aim: string;
  readonly aimArt: string;
  /** Space separated states for the outline: can, picked, selected, pay, doomed, fight, phased. */
  readonly marks: string;
}

export const CardOnTable = memo(function CardOnTable({ ids, face, name, small, tapped, size, tone, counters, count, sick, noted, aim, aimArt, marks }: PermanentProps) {
  const chips = counters ? counters.split("|").map((chip) => { const at = chip.lastIndexOf(":"); return { name: chip.slice(0, at), n: Number(chip.slice(at + 1)) }; }) : [];
  const doomed = marks.includes("doomed");
  const label = [count > 1 ? `${count} ${name}` : name, size, tapped && "tapped", sick && "summoning sick", ...chips.map((chip) => `${chip.n} ${chip.name}`), doomed && "will die", aim ? `attacks ${aim}` : marks.includes("fight") && "in combat"].filter(Boolean).join(", ");
  return (
    <div className={`tb-card ${marks}`} data-ids={ids} data-tapped={tapped || undefined} role="button" tabIndex={0} aria-label={label} aria-pressed={/picked|selected/.test(marks) || undefined}>
      <div className="tb-turn"><CardImage face={face} back={!face} small={small} eager /></div>
      {chips.length > 0 && (
        <span className="tb-chips">
          {chips.slice(0, 4).map((chip) => { const art = counterArt(chip.name); return art ? <img key={chip.name} src={art} alt="" /> : <span key={chip.name} className="tb-chip num">{/^[+-]/.test(chip.name) ? `${chip.n > 1 ? `${chip.n}× ` : ""}${chip.name}` : `${chip.n} ${chip.name}`}</span>; })}
        </span>
      )}
      {size && <span className={`tb-size num ${tone}`}>{size}</span>}
      {count > 1 && <span className="tb-count num">×{count}</span>}
      {sick && <Hourglass className="tb-sick" />}
      {noted && <StickyNote className="tb-noted" />}
      {aim && <span className="tb-aim">{aimArt ? <img crossOrigin="anonymous" src={aimArt} alt="" draggable={false} /> : <b>{aim.slice(0, 1).toUpperCase()}</b>}</span>}
      {doomed && <span className="tb-doom"><Skull /></span>}
    </div>
  );
});
