import { useEffect, useRef, type RefObject } from "react";

export interface DragItem { readonly image: string; readonly count: number }
const HOLD_MS = 320;
const TOP = 170;
const BOTTOM = 190;

/**
 * Drags elements marked data-drag to elements marked data-drop inside `root`.
 * Mouse drags start after a few pixels, touch after a long press so lists still scroll.
 * Near the top or bottom edge the element marked data-scroller scrolls, or the page when that has nothing to scroll.
 * The ghost is moved outside React to stay at full frame rate.
 */
export function useCardDrag(root: RefObject<HTMLElement | null>, options: { describe: (key: string) => DragItem | null; /** What the drop leads to, or null when nothing would happen. */ nameDrop: (key: string, target: string) => string | null; onDrop: (key: string, target: string) => void }) {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let start: { key: string; x: number; y: number; id: number; touch: boolean } | null = null;
    let ghost: HTMLElement | null = null;
    let label: HTMLElement | null = null;
    let pointed: Element | null = null;
    let over: Element | null = null;
    let point = { x: 0, y: 0 };
    let frame = 0;
    let hold = 0;
    const scroller = element.querySelector("[data-scroller]")!;

    const mark = (next: Element | null) => {
      if (next === pointed) return;
      pointed = next;
      over?.removeAttribute("data-over");
      const name = next && start && latest.current.nameDrop(start.key, next.getAttribute("data-drop")!);
      over = name ? next : null;
      over?.setAttribute("data-over", "");
      if (label) label.textContent = name;
    };
    const tick = () => {
      if (!ghost) return;
      ghost.style.transform = `translate3d(${point.x}px, ${point.y}px, 0)`;
      mark(document.elementFromPoint(point.x, point.y)?.closest("[data-drop]") ?? null);
      // The dock of boards covers the bottom edge, so only a group below the fold scrolls down.
      const speed = point.y < TOP ? point.y - TOP : point.y > innerHeight - BOTTOM && !over?.matches("[data-dock]") ? point.y - innerHeight + BOTTOM : 0;
      if (speed) (scroller.scrollHeight > scroller.clientHeight ? scroller : document.scrollingElement!).scrollTop += speed / 5;
      frame = requestAnimationFrame(tick);
    };
    const begin = () => {
      const item = start && latest.current.describe(start.key);
      if (!item) return;
      ghost = document.createElement("div");
      ghost.className = start!.touch ? "db-ghost above" : "db-ghost";
      const image = document.createElement("img");
      image.src = item.image;
      image.alt = "";
      ghost.append(image);
      if (item.count > 1) ghost.append(Object.assign(document.createElement("span"), { textContent: String(item.count) }));
      label = document.createElement("strong");
      ghost.append(label);
      document.body.append(ghost);
      document.documentElement.classList.add("db-dragging");
      tick();
    };
    const end = () => {
      clearTimeout(hold);
      cancelAnimationFrame(frame);
      ghost?.remove();
      ghost = label = null;
      start = null;
      mark(null);
      document.documentElement.classList.remove("db-dragging");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", end);
      removeEventListener("keydown", key, true);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== start?.id) return;
      point = { x: event.clientX, y: event.clientY };
      if (ghost || Math.hypot(point.x - start.x, point.y - start.y) < 6) return;
      if (start.touch) end();
      else begin();
    };
    const up = () => {
      if (ghost && start) {
        const target = over?.getAttribute("data-drop");
        const source = start.key;
        // The click that ends a drag must not open the card.
        const swallow = (event: Event) => { event.stopPropagation(); event.preventDefault(); };
        addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener("click", swallow, true));
        if (target) latest.current.onDrop(source, target);
      }
      end();
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && ghost) { event.stopPropagation(); end(); } };
    const down = (event: PointerEvent) => {
      const handle = (event.target as Element).closest("[data-drag]");
      if (!handle || event.button !== 0 || !event.isPrimary) return;
      start = { key: handle.getAttribute("data-drag")!, x: event.clientX, y: event.clientY, id: event.pointerId, touch: event.pointerType !== "mouse" };
      point = { x: event.clientX, y: event.clientY };
      if (start.touch) hold = window.setTimeout(begin, HOLD_MS);
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", end);
      addEventListener("keydown", key, true);
    };
    const keepStill = (event: TouchEvent) => { if (ghost) event.preventDefault(); };
    element.addEventListener("pointerdown", down);
    element.addEventListener("touchmove", keepStill, { passive: false });
    return () => {
      end();
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("touchmove", keepStill);
    };
  }, [root]);
}
