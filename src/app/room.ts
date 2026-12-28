// The one game room open in this tab. Play opens it, Table shows it.
import { useSyncExternalStore } from "react";
import { defaultTransport, joinRoom, resumeGame, type RoomClient, type RoomSnapshot } from "../net/index.ts";

/** Enough to get back to the same table after a page reload. */
type Reopen = { kind: "host"; id: string; online: boolean } | { kind: "join"; code: string; name: string };
const KEY = "decklab.room.v1";

let room: RoomClient | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const getRoom = () => room;

/** Replaces the open room. The previous one is left first. */
export function openRoom(next: RoomClient) {
  if (room && room !== next) room.leave();
  room = next;
  emit();
}

export function closeRoom() {
  room?.leave();
  room = null;
  remember(null);
  emit();
}

export function remember(value: Reopen | null) {
  try {
    if (value) sessionStorage.setItem(KEY, JSON.stringify(value));
    else sessionStorage.removeItem(KEY);
  } catch { /* blocked storage: a reload just goes back to Play */ }
}

/** After a reload: rejoins or resumes the remembered room. Null when there is none. */
export async function reopenRoom(): Promise<RoomClient | null> {
  if (room) return room;
  let saved: Reopen | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { /* treat as none */ }
  if (!saved) return null;
  const next = saved.kind === "host"
    ? await resumeGame(saved.id, { transport: saved.online ? defaultTransport() : null })
    : joinRoom({ code: saved.code, name: saved.name, transport: defaultTransport() });
  openRoom(next);
  return next;
}

const NONE = () => null;
/** The open room and its latest snapshot; re-renders on every change. */
export function useRoom(): { room: RoomClient; snapshot: RoomSnapshot } | null {
  const current = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, getRoom);
  const snapshot = useSyncExternalStore(current ? (listener) => current.subscribe(listener) : () => () => {}, current ? () => current.getSnapshot() : NONE);
  return current && snapshot ? { room: current, snapshot } : null;
}
