// All pointer work happens here, once for the whole table: click, drag, lasso, long press and right-click.
import { useEffect, useRef, type RefObject } from "react";
import { cardElement, releasedAt } from "./motion.ts";
import { hovered, mouse, underMouse } from "./signals.ts";
import { livingOpponents } from "../../game/presets.ts";
import { permitFor } from "../../game/table.ts";
import { isType } from "../../game/text.ts";
import { manaChoices } from "../../game/mana.ts";
import type { CardId, Seat, Zone } from "../../game/types.ts";
import { abilitiesOf, type TableApi } from "./useTable.ts";
import { cardMenu, groupMenu, seatMenu } from "./menus.tsx";

const DRAG_PX = 7;
const PRESS_MS = 430;
const HOVER_MS = 260;
const AIM_MS = 700; // while choosing, the large card should not cover the choices

type Drag =
  | { kind: "card"; id: CardId; ghost: HTMLElement; source: HTMLElement }
  | { kind: "arrow"; id: CardId; line: SVGSVGElement }
  | { kind: "lasso"; box: HTMLElement };

const idsOf = (element: Element | null): CardId[] => element?.closest<HTMLElement>("[data-ids]")?.dataset.ids?.split(" ") ?? [];
const seatOf = (element: Element | null): Seat | null => {
  const seat = element?.closest<HTMLElement>("[data-seat]")?.dataset.seat;
  return seat === undefined ? null : Number(seat);
};
const BUSY = "button, a, input, textarea, select, dialog, [popover]";

export function clickCard(table: TableApi, ids: readonly CardId[], element: HTMLElement, more: boolean) {
  const { view, me, ui, role } = table;
  const id = ids[0];
  const card = view.cards[id];
  if (!card) return;
  if (ui.targeting) return table.pickTarget({ kind: "card", id });
  if (card.zone === "hand" || card.zone === "command") {
    if (card.owner !== me) return table.inspect(id);
    return ui.armed === id ? table.play(id) : table.set({ armed: id, selected: new Set() });
  }
  if (element.dataset.handCard && me !== null && permitFor(view, me, card)) return ui.armed === id ? table.play(id) : table.set({ armed: id, selected: new Set() });
  if (card.zone !== "battlefield") return table.inspect(id);
  if (more && card.controller === me && role !== "attack") return table.toggleSelected(ids);
  if (role === "attack") {
    if (card.controller === me && isType(view, card, "creature")) return table.attackWith(more ? ids : [id]);
    if (card.controller !== me && (isType(view, card, "planeswalker") || isType(view, card, "battle"))) return table.set({ aim: { kind: "card", id } });
  }
  if (role === "block") {
    if (card.controller === me && isType(view, card, "creature")) return table.chooseBlocker(id);
    if (card.attacking && ui.blocker) return table.block(ui.blocker, id);
  }
  if (card.controller !== me) return table.inspect(id);
  if (ui.selected.size) return table.toggleSelected(ids);
  const rect = element.getBoundingClientRect();
  if (abilitiesOf(view, id).length) return table.openMenu(rect, cardMenu(table, id, true));
  if (!card.tapped && manaChoices(view, card).length) return table.tapForMana(id, rect);
  void table.act({ type: "tap", cards: [id], tapped: !card.tapped });
}

export function clickStack(table: TableApi, id: string) {
  if (table.ui.targeting) return table.pickTarget({ kind: "stack", id });
  const card = table.view.stack.find((item) => item.id === id)?.cardId;
  if (card && table.view.cards[card]) table.inspect(card);
}

export function clickSeat(table: TableApi, seat: Seat) {
  const { targeting } = table.ui;
  if (targeting?.plan.fits({ kind: "seat", seat })) return table.pickTarget({ kind: "seat", seat });
  if (targeting) return table.set({ overview: false, ...(seat !== table.home && { pinned: seat }) }); // look for the target on their board
  const attacked = table.role === "attack" && livingOpponents(table.view, table.me!).includes(seat);
  if (attacked) table.set({ aim: { kind: "seat", seat } });
  if (table.ui.overview) return attacked ? undefined : table.set({ overview: false, ...(seat !== table.home && { pinned: seat }) });
  if (seat === table.home) return table.set({ dialog: { kind: "player", seat } });
  if (table.focus === seat && table.role !== "attack") return table.set({ dialog: { kind: "player", seat } });
  table.set({ pinned: seat, overview: false });
}

/** What letting go of a card over this element means. */
function drop(table: TableApi, id: CardId, over: Element | null, rect: DOMRect) {
  const { view, me } = table;
  const card = view.cards[id];
  if (!card) return;
  const pile = over?.closest<HTMLElement>("[data-pile]")?.dataset.pile?.split(":")[1] as Exclude<Zone, "stack"> | undefined;
  if (card.zone === "hand" && pile === "hand") {
    const others = [...document.querySelectorAll<HTMLElement>("[data-hand-card]")].filter((element) => element.dataset.handCard !== id);
    const index = others.filter((element) => { const box = element.getBoundingClientRect(); return box.x + box.width / 2 < rect.x + rect.width / 2; }).length;
    return void table.act({ type: "reorder", card: id, index });
  }
  const permit = me !== null && permitFor(view, me, card) !== undefined;
  if (permit && pile === "hand") return; // put back where it was taken from
  if (pile && pile !== card.zone && !(card.zone === "command" && pile === "hand")) return void table.act({ type: "move", cards: [id], to: pile });
  if (card.zone === "battlefield") {
    const seat = seatOf(over);
    if (seat !== null && seat !== card.controller) return void table.act({ type: "giveControl", card: id, to: seat });
    const host = idsOf(over)[0];
    if (host && host !== id && view.cards[host]?.zone === "battlefield" && (isType(view, card, "equipment") || isType(view, card, "aura"))) void table.act({ type: "attach", card: id, to: host });
    return;
  }
  if ((card.owner === me || permit) && !pile) {
    releasedAt.set(id, rect);
    setTimeout(() => releasedAt.delete(id), 500);
    table.play(id);
  }
}

export function usePointer(table: TableApi, rootRef: RefObject<HTMLElement | null>, layerRef: RefObject<HTMLElement | null>) {
  const now = useRef(table);
  now.current = table;
  useEffect(() => {
    const root = rootRef.current!;
    const layer = layerRef.current!;
    let press: { x: number; y: number; target: Element; ids: CardId[]; touch: boolean; timer: number } | null = null;
    let drag: Drag | null = null;
    let hoverTimer = 0;
    let resting: CardId | null = null; // card the mouse is on, shown or not

    const stop = () => {
      if (press) clearTimeout(press.timer);
      press = null;
      if (drag?.kind === "card") { drag.ghost.remove(); drag.source.style.opacity = ""; }
      else if (drag?.kind === "arrow") drag.line.remove();
      else if (drag?.kind === "lasso") drag.box.remove();
      drag = null;
      delete root.dataset.drag;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", stop);
    };

    const start = (): Drag | null => {
      const { view, me, role } = now.current;
      const [id] = press!.ids;
      const card = view.cards[id];
      if (!id) {
        if (press!.touch || !press!.target.closest("[data-own]")) return null;
        const box = document.createElement("div");
        box.className = "tb-lasso";
        layer.append(box);
        return { kind: "lasso", box };
      }
      const mine = card && me !== null && (card.zone === "battlefield" ? card.controller : card.owner) === me || (card && me !== null && permitFor(view, me, card) !== undefined);
      if (!mine || card.zone === "stack") return null;
      if (card.zone === "battlefield" && role) {
        const line = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        line.setAttribute("class", "tb-drag-arrow");
        line.append(document.createElementNS("http://www.w3.org/2000/svg", "path"));
        layer.append(line);
        return { kind: "arrow", id, line };
      }
      const source = cardElement(root, id)!;
      const ghost = document.createElement("span");
      const width = Math.max(110, Math.min(source.offsetWidth, 190));
      ghost.className = "mtg tb-drag";
      ghost.style.width = `${width}px`;
      const image = source.querySelector("img");
      if (image) { const copy = document.createElement("img"); copy.src = image.src; copy.alt = ""; ghost.append(copy); }
      layer.append(ghost);
      source.style.opacity = "0.25";
      root.dataset.drag = card.zone;
      return { kind: "card", id, ghost, source };
    };

    const move = (event: PointerEvent) => {
      if (!press) return;
      if (!press.touch && !event.buttons) return stop(); // let go outside the window
      if (!drag) {
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_PX) return;
        clearTimeout(press.timer);
        hovered.set(null);
        drag = start();
        if (!drag) return stop();
      }
      const { x, y } = press;
      if (drag.kind === "card") drag.ghost.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -55%)`;
      else if (drag.kind === "arrow") {
        const box = cardElement(root, drag.id)?.getBoundingClientRect();
        if (box) drag.line.firstElementChild!.setAttribute("d", curve(box.x + box.width / 2, box.y + box.height / 2, event.clientX, event.clientY));
      } else drag.box.style.cssText = `left:${Math.min(x, event.clientX)}px;top:${Math.min(y, event.clientY)}px;width:${Math.abs(event.clientX - x)}px;height:${Math.abs(event.clientY - y)}px`;
    };

    const up = (event: PointerEvent) => {
      const table = now.current;
      const pressed = press;
      const dragged = drag;
      const rect = dragged?.kind === "card" ? dragged.ghost.getBoundingClientRect() : dragged?.kind === "lasso" ? dragged.box.getBoundingClientRect() : null;
      stop();
      if (!pressed) return;
      const over = document.elementFromPoint(event.clientX, event.clientY);
      if (!dragged) {
        const item = pressed.target.closest<HTMLElement>("[data-stack]")?.dataset.stack;
        if (item) clickStack(table, item);
        else if (pressed.ids.length) clickCard(table, pressed.ids, cardElement(root, pressed.ids[0]) ?? root, event.shiftKey || event.metaKey);
        else if (seatOf(pressed.target) !== null) clickSeat(table, seatOf(pressed.target)!);
        else if (!event.shiftKey) { if (table.ui.selected.size) table.set({ selected: new Set() }); if (table.ui.armed) table.set({ armed: null }); }
        return;
      }
      if (dragged.kind === "card") return drop(table, dragged.id, over, rect!);
      if (dragged.kind === "lasso") {
        const caught = [...root.querySelectorAll<HTMLElement>("[data-own] [data-ids]")].filter((element) => { const box = element.getBoundingClientRect(); return box.right > rect!.left && box.left < rect!.right && box.bottom > rect!.top && box.top < rect!.bottom; });
        return table.set({ selected: new Set(caught.flatMap(idsOf)), armed: null });
      }
      const other = idsOf(over)[0];
      const seat = seatOf(over);
      if (table.role === "block" && other && table.view.cards[other]?.attacking) table.block(dragged.id, other);
      else if (table.role === "attack" && other && other !== dragged.id && table.view.cards[other].controller !== table.me && isType(table.view, table.view.cards[other], "planeswalker")) table.attackWith([dragged.id], { kind: "card", id: other });
      else if (table.role === "attack" && (seat !== null || other)) table.attackWith([dragged.id], { kind: "seat", seat: seat ?? table.view.cards[other].controller });
    };

    const down = (event: PointerEvent) => {
      const target = event.target as Element;
      if (event.button !== 0 || press || !root.contains(target) || target.closest(BUSY)) return;
      const ids = idsOf(target);
      const touch = event.pointerType !== "mouse";
      if (!touch) event.preventDefault(); // no text selection while dragging
      const held = () => {
        stop();
        navigator.vibrate?.(12);
        const seat = seatOf(target);
        if (ids.length) now.current.inspect(ids[0]);
        // Once the finger is up again: lifting it would close the menu.
        else if (seat !== null) addEventListener("pointerup", () => setTimeout(() => openSeatMenu(seat, event.clientX, event.clientY)), { once: true });
      };
      press = { x: event.clientX, y: event.clientY, target, ids, touch, timer: touch ? window.setTimeout(held, PRESS_MS) : 0 };
      hide();
      resting = ids[0] ?? null;
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", stop);
    };

    const openSeatMenu = (seat: Seat, x: number, y: number) => now.current.set({ menu: { anchor: { x, y }, items: seatMenu(now.current, seat) } });
    const context = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target.closest("input, textarea, dialog")) return;
      event.preventDefault();
      stop();
      hide();
      const table = now.current;
      const ids = idsOf(target);
      const seat = seatOf(target);
      const anchor = { x: event.clientX, y: event.clientY };
      if (ids.length && table.ui.selected.size > 1 && table.ui.selected.has(ids[0])) table.set({ menu: { anchor, items: groupMenu(table) } });
      else if (ids.length && table.view.cards[ids[0]]) table.set({ menu: { anchor, items: cardMenu(table, ids[0]) } });
      else if (seat !== null) openSeatMenu(seat, anchor.x, anchor.y);
    };

    const over = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || press || (event.clientX === mouse.x && event.clientY === mouse.y)) return;
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      const element = (event.target as Element).closest<HTMLElement>("[data-ids]");
      // Hand cards grow by themselves.
      const id = element && !element.dataset.handCard ? idsOf(element)[0] : null;
      if (id === resting) return;
      resting = id;
      clearTimeout(hoverTimer);
      if (!id) return hovered.set(null);
      const show = () => { if (underMouse(id)) hovered.set({ id, rect: element!.getBoundingClientRect() }); };
      if (hovered.get() && !now.current.ui.targeting) show(); else hoverTimer = window.setTimeout(show, now.current.ui.targeting || now.current.role ? AIM_MS : HOVER_MS);
    };
    const hide = () => { clearTimeout(hoverTimer); hovered.set(null); };
    const leave = () => { resting = null; hide(); };

    root.addEventListener("pointerdown", down);
    root.addEventListener("contextmenu", context);
    root.addEventListener("pointermove", over);
    root.addEventListener("pointerleave", leave);
    // Keyboard users get the large card too.
    const focus = (event: FocusEvent) => {
      const element = (event.target as HTMLElement).closest<HTMLElement>("[data-ids]");
      if (element?.matches(":focus-visible") && !element.dataset.handCard) hovered.set({ id: idsOf(element)[0], rect: element.getBoundingClientRect() });
    };
    root.addEventListener("focusin", focus);
    root.addEventListener("focusout", leave);
    return () => {
      stop();
      leave();
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("contextmenu", context);
      root.removeEventListener("pointermove", over);
      root.removeEventListener("pointerleave", leave);
      root.removeEventListener("focusin", focus);
      root.removeEventListener("focusout", leave);
    };
  }, [rootRef, layerRef]);

  // The large card goes once the game moves on, something opens, or its card slides away from the mouse.
  const { view, ui: { dialog, menu } } = table;
  useEffect(() => hovered.set(null), [view.turn, view.outcome, view.searching, dialog, menu]);
  useEffect(() => {
    const check = () => {
      const id = hovered.get()?.id;
      if (id && !underMouse(id) && !document.activeElement?.matches(`[data-ids~="${id}"]:focus-visible`)) hovered.set(null);
    };
    const timer = setTimeout(check, 300); // after the board has settled
    return () => clearTimeout(timer);
  }, [view]);
}

/** A gently bent arrow between two points. */
export function curve(x1: number, y1: number, x2: number, y2: number): string {
  const bend = Math.min(60, Math.hypot(x2 - x1, y2 - y1) * 0.16);
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const cx = (x1 + x2) / 2 + ((y2 - y1) / length) * bend;
  const cy = (y1 + y2) / 2 - ((x2 - x1) / length) * bend;
  return `M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}`;
}
