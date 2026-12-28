// The one game room open in this tab. Play opens it, Table shows it.
import { useSyncExternalStore } from "react";
import { defaultTransport, joinRoom, resumeGame, type RoomClient, type RoomSnapshot } from "../net/index.ts";
import { getSettings } from "./settings.ts";

/** Enough to get back to the same table after a page reload. */
type Reopen = { kind: "host"; id: string; online: boolean } | { kind: "join"; code: string; name: string };
const KEY = "decklab.room.v1";

let room: RoomClient | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const getRoom = () => room;

/** Whether other people sit at, or can still walk up to, a table this browser runs. */
export function hostingOthers(): boolean {
  const { lobby, controls } = room?.getSnapshot() ?? {};
  if (!room?.host || !lobby) return false;
  return lobby.spectators.length > 0 || lobby.seats.some((seat) => seat.kind === "open" || (seat.kind === "human" && !controls!.includes(seat.index)));
}

/** Replaces the open room. The previous one is left first. */
export function openRoom(next: RoomClient) {
  if (room && room !== next) room.leave();
  if (room !== next) follow(next);
  room = next;
  emit();
}

/** Stores the game, and only then promises that a reload brings it back. */
export async function rememberHost(host: RoomClient, online: boolean) {
  const id = await host.host!.save().catch(() => null);
  if (room === host && host.host) remember(id === null ? null : { kind: "host", id, online });
}

/** Keeps the reload record right when the table gets a new code or its organizer changes. */
function follow(next: RoomClient) {
  let { role } = next;
  let code = next.lobby?.code;
  next.subscribe(() => {
    if (room !== next || next.status === "closed" || !next.lobby) return;
    const was = { role, code };
    ({ role, lobby: { code } } = next as RoomSnapshot & { lobby: { code: string } });
    if (role === "host") {
      if (was.role !== "host") void rememberHost(next, true);
    } else if (was.role === "host" || was.code !== code) remember({ kind: "join", code, name: getSettings().playerName || "Guest" });
  });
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
export function reopenRoom(): Promise<RoomClient | null> {
  // Two screens may ask in a row. A second resume would find the game "open in another tab".
  return (reopening ??= reopen().finally(() => (reopening = null)));
}
let reopening: Promise<RoomClient | null> | null = null;

async function reopen(): Promise<RoomClient | null> {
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
