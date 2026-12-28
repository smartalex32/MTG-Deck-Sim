// Cards travelling between zones, combat strikes and floating numbers. Positions are read
// just before React draws the next view, then ghosts fly over the finished layout.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { currentPlan } from "../../game/combat.ts";
import { groupOf } from "../../game/presets.ts";
import type { CardFace } from "../../cards/types.ts";
import type { AttackTarget, CardId, CardView, GameView, Seat, Zone } from "../../game/types.ts";
import type { RoomClient } from "../../net/index.ts";
import { shownFace } from "./faces.ts";
import { BOARD_RATIO, RATIO } from "./model.ts";
import { hovered } from "./signals.ts";
import { play as playSound, type Sound } from "./sound.ts";

const FLIGHT_MS = 280;
const MAX_FLIGHTS = 14;
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

/** Where the pointer let go of a dragged card, so it flies on from there. */
export const releasedAt = new Map<CardId, DOMRect>();

/** The main button shakes its head at a press it does not take. */
export function refuse() {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelector(".tb-main")?.animate(calm ? [{ opacity: 1 }, { opacity: 0.5 }, { opacity: 1 }] : [0, -5, 5, -3, 0].map((x) => ({ translate: `${x}px 0` })), 200);
}

export const cardElement = (root: ParentNode, id: CardId) => root.querySelector<HTMLElement>(`[data-ids~="${id}"]`);
export const seatElement = (root: ParentNode, seat: Seat) => root.querySelector<HTMLElement>(`[data-face="${seat}"]`) ?? root.querySelector<HTMLElement>(`[data-seat="${seat}"]`);
export const targetElement = (root: ParentNode, target: AttackTarget) => (target.kind === "seat" ? seatElement(root, target.seat) : cardElement(root, target.id));

function pileRect(root: ParentNode, seat: Seat, zone: Zone): DOMRect | undefined {
  return (root.querySelector(`[data-pile="${seat}:${zone}"]`) ?? seatElement(root, seat))?.getBoundingClientRect();
}

interface Flight { id: CardId | null; face: CardFace | undefined; from: DOMRect; to: { seat: Seat; zone: Zone } | null; delay: number; /** How it lay on the board it leaves. */ left: "upright" | "turned" | null }
interface Scene { flights: Flight[]; floats: { rect: DOMRect; text: string; good: boolean; delay: number }[]; strikes: { id: CardId; dx: number; dy: number; at: DOMRect }[]; sounds: Set<Sound> }

const spot = (card: CardView) => ({ seat: card.zone === "battlefield" || card.zone === "stack" ? card.controller : card.owner, zone: card.zone });

function capture(root: HTMLElement, before: GameView, after: GameView): Scene {
  const scene: Scene = { flights: [], floats: [], strikes: [], sounds: new Set() };
  const struck = before.combatStep === "damage" && after.combatStep !== "damage" && before.turn === after.turn;
  const wait = struck ? 145 : 0;
  const fly = (id: CardId | null, face: CardFace | undefined, from: DOMRect | undefined, to: Flight["to"], delay = 0, was?: CardView) => {
    if (from && scene.flights.length < MAX_FLIGHTS) scene.flights.push({ id, face, from, to, delay, left: was?.zone !== "battlefield" ? null : was.tapped ? "turned" : "upright" });
  };
  if (struck) {
    for (const { card, target } of currentPlan(before).attacks) {
      const blocker = Object.values(before.cards).find((other) => other.blocking === card);
      const from = cardElement(root, card)?.getBoundingClientRect();
      const to = (blocker ? cardElement(root, blocker.id) : targetElement(root, target))?.getBoundingClientRect();
      if (from && to) scene.strikes.push({ id: card, dx: (to.x + to.width / 2 - from.x - from.width / 2) * 0.35, dy: (to.y + to.height / 2 - from.y - from.height / 2) * 0.35, at: to });
    }
    if (scene.strikes.length) scene.sounds.add("hit");
  }

  let dealt = 0;
  for (const id in after.cards) {
    const now = after.cards[id];
    const was = before.cards[id] as CardView | undefined;
    if (was && was.zone === now.zone && (was.controller === now.controller || now.zone === "hand")) {
      if (now.zone !== "battlefield") continue;
      if (now.damage > was.damage) {
        const rect = cardElement(root, id)?.getBoundingClientRect();
        if (rect) scene.floats.push({ rect, text: `-${now.damage - was.damage}`, good: false, delay: wait });
      }
      if (now.tapped !== was.tapped) scene.sounds.add("tap");
      continue;
    }
    if (now.zone === "library") continue;
    const face = shownFace(after, now);
    const to = spot(now);
    const origin = was ? spot(was) : { seat: now.owner, zone: now.zone === "stack" || (now.zone === "battlefield" && !now.isToken) ? "hand" as const : "library" as const };
    if (!was && now.isToken) continue; // made on the spot: it fades in by itself
    const from = releasedAt.get(id) ?? (was && cardElement(root, id)?.getBoundingClientRect()) ?? pileRect(root, origin.seat, origin.zone);
    releasedAt.delete(id);
    fly(id, face, from, to, now.zone === "hand" ? dealt++ * 55 : wait, was);
    scene.sounds.add(now.zone === "stack" ? "cast" : now.zone === "hand" ? "draw" : "play");
  }
  for (const id in before.cards) {
    const was = before.cards[id];
    if (after.cards[id] || was.zone !== "battlefield") continue;
    fly(null, shownFace(before, was), cardElement(root, id)?.getBoundingClientRect(), was.isToken ? null : { seat: was.owner, zone: after.players[was.owner].handCount > before.players[was.owner].handCount ? "hand" : "library" }, wait, was);
  }

  const counted = new Set<Seat>();
  for (const player of after.players) {
    const was = before.players[player.seat];
    const drawn = player.handCount - was.handCount;
    if (player.hand.length < player.handCount && drawn > 0 && player.libraryCount < was.libraryCount) {
      for (let i = 0; i < Math.min(3, drawn); i++) fly(null, undefined, pileRect(root, player.seat, "library"), { seat: player.seat, zone: "hand" }, i * 60);
    }
    if (player.life === was.life || counted.has(player.seat)) continue;
    for (const seat of groupOf(after, player.seat)) counted.add(seat);
    const rect = seatElement(root, player.seat)?.getBoundingClientRect();
    const change = player.life - was.life;
    if (rect) scene.floats.push({ rect, text: change > 0 ? `+${change}` : `${change}`, good: change > 0, delay: wait });
    if (change < 0) scene.sounds.add("hit");
  }
  if (after.turn > before.turn && after.active !== before.active && after.viewer !== null && after.players[after.active].team === after.players[after.viewer].team && (after.active === after.viewer || after.players[after.viewer].team !== null)) scene.sounds.add("turn");
  return scene;
}

function perform(root: HTMLElement, layer: HTMLElement, scene: Scene, calm: boolean) {
  if (scene.strikes.length) { // the survivors close ranks after the blow, not under it
    root.dataset.struck = "";
    setTimeout(() => { delete root.dataset.struck; }, 100);
  }
  for (const { id, dx, dy, at } of scene.strikes) {
    const card = cardElement(root, id);
    const lunge = card?.animate([{ translate: "0 0" }, { translate: `${dx}px ${dy}px`, easing: "ease-out" }, { translate: "0 0" }], { duration: 290, easing: "cubic-bezier(0.5, 0, 0.9, 0.4)" });
    const half = card?.closest<HTMLElement>(".tb-half");
    if (lunge && half) { // over the phase names on the way
      half.style.zIndex = "3";
      lunge.onfinish = lunge.oncancel = () => { half.style.zIndex = ""; };
    }
    const burst = document.createElement("span");
    burst.className = "tb-burst";
    burst.style.cssText = `left:${at.x + at.width / 2}px;top:${at.y + at.height / 2}px`;
    layer.append(burst);
    const spread = burst.animate([{ transform: "translate(-50%, -50%) scale(0.3)", opacity: 0.95 }, { transform: "translate(-50%, -50%) scale(1.25)", opacity: 0 }], { duration: 290, delay: 145, easing: EASE });
    spread.onfinish = spread.oncancel = () => burst.remove();
  }
  if (scene.strikes.length) {
    for (const field of root.querySelectorAll(".tb-field")) field.animate([{ translate: "0 0" }, { translate: "0 -5px" }, { translate: "0 3px" }, { translate: "0 0" }], { duration: 220, delay: 145, easing: "ease-out" });
  }
  for (const { id, face, from, to, delay, left } of scene.flights) {
    const goal = id && to?.zone !== "graveyard" && to?.zone !== "exile" ? cardElement(root, id) : null;
    const rect = goal?.getBoundingClientRect() ?? (to ? pileRect(root, to.seat, to.zone) : from);
    if (!rect || !rect.width) continue;
    // Ghosts are card shaped, whatever they land on. On a board they show the same part of the card as the rest.
    const ratio = (goal ? goal.closest(".tb-board") : left) ? BOARD_RATIO : RATIO;
    const width = Math.min(rect.width, rect.height / ratio) || 60;
    const height = width * ratio;
    const ghost = document.createElement("span");
    ghost.className = `mtg tb-ghost ${face ? "" : "back"}`;
    ghost.style.cssText = `width:${width}px;height:${height}px;left:${rect.x + (rect.width - width) / 2}px;top:${rect.y + (rect.height - height) / 2}px`;
    if (face?.image) {
      const image = document.createElement("img");
      image.src = Math.max(width, from.width) * devicePixelRatio > 170 ? face.image : face.imageSmall;
      image.alt = "";
      ghost.append(image);
    }
    layer.append(ghost);
    const dx = from.x + from.width / 2 - rect.x - rect.width / 2;
    const dy = from.y + from.height / 2 - rect.y - rect.height / 2;
    const scale = from.width / width || 1;
    const start = { transform: `translate(${dx}px, ${dy}px) scale(${scale})${left === "turned" && !goal ? " rotate(90deg) scale(0.92)" : ""}`, opacity: 1 };
    const leaves = !goal;
    const timing: KeyframeAnimationOptions = { duration: FLIGHT_MS, delay, easing: EASE, fill: "backwards" };
    const flight = ghost.animate(to
      ? [start, { transform: "none", opacity: leaves ? 0.4 : 1 }]
      : [start, { transform: `translate(${dx}px, ${dy}px) scale(${scale * 0.86})`, opacity: 0 }], timing);
    if (goal && to?.zone === "battlefield") goal.animate([{ scale: 1.07 }, { scale: 1 }], { duration: 200, delay: delay + FLIGHT_MS, easing: "ease-out" });
    goal?.animate([{ opacity: 0 }, { opacity: 0 }], { duration: FLIGHT_MS, delay, fill: "backwards" });
    flight.onfinish = flight.oncancel = () => ghost.remove();
  }
  for (const { rect, text, good, delay } of scene.floats) {
    const float = document.createElement("span");
    float.className = `tb-float num ${good ? "good" : ""}`;
    float.textContent = text;
    float.style.cssText = `left:${rect.x + rect.width / 2}px;top:${rect.y + rect.height / 2}px`;
    layer.append(float);
    const at = (y: number, scale: number) => (calm ? "translate(-50%, -60%)" : `translate(-50%, ${y}%) scale(${scale})`);
    const rise = float.animate([
      { transform: at(-20, 0.7), opacity: 0 },
      { transform: at(-60, 1.12), opacity: 1, offset: 0.18 },
      { transform: at(-70, 1), opacity: 1, offset: 0.7 },
      { transform: at(-120, 1), opacity: 0 },
    ], { duration: 1150, delay, easing: "ease-out", fill: "backwards" });
    rise.onfinish = rise.oncancel = () => float.remove();
  }
}

export function useMotion(room: RoomClient, view: GameView, rootRef: RefObject<HTMLElement | null>, layerRef: RefObject<HTMLElement | null>) {
  const scenes = useRef<Scene[]>([]);
  useLayoutEffect(() => {
    let last = room.view;
    return room.subscribe(() => {
      const next = room.view;
      const before = last;
      last = next;
      const under = hovered.get();
      if (under && next && next.cards[under.id]?.zone !== before?.cards[under.id]?.zone) hovered.set(null);
      if (!before || !next || before === next || before.id !== next.id || before.viewer !== next.viewer || !rootRef.current || document.hidden) return;
      // A new game or an undo that jumps far has no story to tell.
      if (before.status !== next.status || before.revision > next.revision) return;
      scenes.current.push(capture(rootRef.current, before, next));
    });
  }, [room, rootRef]);
  useLayoutEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const scene of scenes.current.splice(0)) {
      perform(rootRef.current!, layerRef.current!, calm ? { ...scene, flights: [], strikes: [] } : scene, calm);
      for (const sound of scene.sounds) playSound(sound);
    }
  }, [view, rootRef, layerRef]);
}
