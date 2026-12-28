// Who attacks, blocks and targets whom. Follows the cards while they move.
import { useEffect, useRef, type RefObject } from "react";
import { livingOpponents } from "../../game/presets.ts";
import type { AttackTarget, CardId } from "../../game/types.ts";
import { targetKey } from "./model.ts";
import { cardElement, targetElement } from "./motion.ts";
import { curve } from "./usePointer.ts";
import type { TableApi } from "./useTable.ts";

interface Arrow { from: () => Element | null; to: () => Element | null; tone: "attack" | "block" | "target" }

const middle = (element: Element) => { const box = element.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

function nearest(elements: readonly (Element | null)[], to: Element | null): Element | null {
  if (!to) return null;
  const goal = middle(to);
  const distance = (element: Element) => { const { x, y } = middle(element); return Math.hypot(x - goal.x, y - goal.y); };
  return elements.reduce<Element | null>((best, element) => (element && (!best || distance(element) < distance(best)) ? element : best), null);
}

export function Arrows({ table, rootRef }: { table: TableApi; rootRef: RefObject<HTMLElement | null> }) {
  const ref = useRef<SVGSVGElement>(null);
  const { view, ui, role } = table;
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const card = (id: CardId) => () => cardElement(rootRef.current!, id);
  const aim = (target: AttackTarget) => () => {
    const element = targetElement(rootRef.current!, target);
    return element?.matches(".tb-person") ? element.firstElementChild : element; // the picture, not the wide row on phones
  };

  const arrows: Arrow[] = [];
  // One arrow per defender: every attacker already wears the picture of who it goes for.
  const blocked = new Set([...ui.blocks.values(), ...Object.values(view.cards).flatMap((each) => each.blocking ?? [])]);
  const groups = new Map<string, { target: AttackTarget; ids: CardId[] }>();
  const attack = (id: CardId, target: AttackTarget) => {
    if (blocked.has(id)) return; // its arrow comes from the blocker
    const { controller } = view.cards[id];
    // With a single opponent the direction is obvious.
    if (target.kind === "seat" && livingOpponents(view, controller).length < 2) return;
    const key = `${controller}>${targetKey(target)}`;
    const group = groups.get(key);
    if (group) group.ids.push(id); else groups.set(key, { target, ids: [id] });
  };
  for (const each of Object.values(view.cards)) {
    if (each.attacking && !ui.attacks.has(each.id)) attack(each.id, each.attacking);
    if (each.blocking && !ui.blocks.has(each.id)) arrows.push({ from: card(each.id), to: card(each.blocking), tone: "block" });
  }
  if (role === "attack") for (const [id, target] of ui.attacks) if (view.cards[id]) attack(id, target);
  for (const { target, ids } of groups.values()) arrows.push({ from: () => nearest(ids.map((id) => cardElement(rootRef.current!, id)), aim(target)()), to: aim(target), tone: "attack" });
  if (role === "block") for (const [id, attacker] of ui.blocks) arrows.push({ from: card(id), to: card(attacker), tone: "block" });
  const top = view.stack.at(-1);
  const stackElement = (id: string) => () => rootRef.current!.querySelector(`[data-stack="${id}"]`);
  for (const target of top?.targets ?? []) arrows.push({ from: stackElement(top!.id), to: target.kind === "stack" ? stackElement(target.id) : aim(target), tone: "target" });
  const source = ui.targeting ? ui.targeting.source : role === "block" ? ui.blocker : null;
  for (const target of ui.targeting?.picked ?? []) if (source) arrows.push({ from: card(source), to: target.kind === "stack" ? stackElement(target.id) : aim(target), tone: "target" });

  const latest = useRef({ arrows, source });
  latest.current = { arrows, source };
  const live = arrows.length > 0 || source !== null;

  useEffect(() => {
    if (!live) return;
    const svg = ref.current!;
    const follow = (event: PointerEvent) => { pointer.current = event.pointerType === "mouse" ? { x: event.clientX, y: event.clientY } : null; };
    addEventListener("pointermove", follow);
    let frame = 0;
    let drawn = "";
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const lines = new Set<string>();
      const center = (element: Element | null) => { const box = element?.getBoundingClientRect(); return box?.width ? { x: box.x + box.width / 2, y: box.y + box.height / 2, r: Math.min(box.width, box.height) / 2 } : null; };
      const add = (tone: string, a: ReturnType<typeof center>, b: { x: number; y: number; r?: number } | null) => {
        if (!a || !b || (a.x === b.x && a.y === b.y)) return;
        // Runs from edge to edge so both ends stay readable.
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
        const [out, stop] = [Math.min(length * 0.3, a.r), Math.min(length * 0.4, b.r ?? 0)];
        lines.add(`<path class="${tone}" marker-end="url(#tb-${tone})" d="${curve(Math.round(a.x + dx * out), Math.round(a.y + dy * out), Math.round(b.x - dx * stop), Math.round(b.y - dy * stop))}"/>`);
      };
      for (const arrow of latest.current.arrows) add(arrow.tone, center(arrow.from()), center(arrow.to()));
      if (latest.current.source && pointer.current) add("target", center(cardElement(rootRef.current!, latest.current.source)), pointer.current);
      const next = [...lines].join("");
      if (next !== drawn) svg.lastElementChild!.innerHTML = drawn = next;
    };
    draw();
    return () => { cancelAnimationFrame(frame); removeEventListener("pointermove", follow); svg.lastElementChild!.innerHTML = ""; };
  }, [live, rootRef]);

  return (
    <svg ref={ref} className="tb-arrows" aria-hidden>
      <defs>{["attack", "block", "target"].map((tone) => <marker key={tone} id={`tb-${tone}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse"><path className={`${tone} head`} d="M0 0L10 5L0 10z" /></marker>)}</defs>
      <g />
    </svg>
  );
}
