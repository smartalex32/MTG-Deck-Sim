// Planned multiplayer Private game lobby preview (Seam C). Pure, deterministic, non-networked state machine.
// State is in-memory only and resets on reload. Codes, URLs and QRs are non-functional preview placeholders.

import type { CardCatalog } from "../decks/catalog.ts";
import {
  createGameDeckCopy,
  evaluateDeckReadiness,
  type DeckDraft,
  type GameDeckCopy,
} from "../decks/import.ts";
import { clampFfaSeats } from "./quick-launch.ts";
import {
  getPinnacleRelationships,
  getPreset,
  getTeamIndex,
  getTeamName,
  type VariantPreset,
  type VariantPresetId,
} from "./variant-rules.ts";

export const LOBBY_TAGLINE = "Private lobby · invite-only · no public matchmaking";
export const PLACEHOLDER_NOTICE = "Preview placeholder · not functional";
export const MAX_RULE_VALUE = 999;

export type SeatKind = "you" | "guest" | "open";
export type SeatReadiness = "not_ready" | "ready";
export type SeatStatus = "not_ready" | "ready" | "stale";
export type RuleField = "life" | "poison" | "commanderDamage";

export interface RuleValues { readonly life: number; readonly poison: number; readonly commanderDamage: number }

export interface LobbySeat {
  readonly index: number;
  readonly kind: SeatKind;
  readonly name: string;
  readonly readiness: SeatReadiness;
  /** Revision of the linked Deck draft the Game deck copy was captured from. */
  readonly copyRevision: number | null;
  /** Current revision of the linked Deck draft (advances when the draft is edited). */
  readonly draftRevision: number;
  readonly copy: GameDeckCopy | null;
  readonly blockers: readonly string[];
}

export type GuestStep = "join" | "seat" | "deck" | "ready";
export const GUEST_STEPS: readonly GuestStep[] = ["join", "seat", "deck", "ready"];

export interface GuestJoinState {
  readonly step: GuestStep;
  readonly pasted: string;
  readonly repairedCode: string | null;
  readonly error: string | null;
  readonly seatIndex: number | null;
  readonly deckCaptured: boolean;
}

export interface LobbyState {
  readonly presetId: VariantPresetId;
  readonly ffaSeats: number;
  readonly overrides: Partial<RuleValues>;
  readonly seats: readonly LobbySeat[];
  readonly selectedSeat: number;
  readonly organizerSeat: number;
  readonly spectatorName: string;
  readonly invitationVersion: number;
  readonly joiningLocked: boolean;
  readonly recoveryVersion: number;
  readonly recoveryRevealed: boolean;
  readonly guest: GuestJoinState;
  readonly notice: string | null;
}

const GUEST_NAMES = ["Jun", "Rae", "Ines", "Theo", "Mara"] as const;

// ---- placeholders -----------------------------------------------------------

export function previewInvitationCode(version: number): string {
  return `PREVIEW-INVITE-${String(version).padStart(4, "0")}`;
}
export function previewRecoveryCode(version: number): string {
  return `PREVIEW-SEAT-${String(version).padStart(4, "0")}`;
}
/** Deterministic 11x11 decorative grid. Deliberately has no finder patterns, so it can never scan. */
export function previewQrCells(seed: string, size = 11): readonly (readonly boolean[])[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => {
    h = Math.imul(h ^ (r * 31 + c + 1), 2654435761) >>> 0;
    return ((h >>> 13) & 1) === 1;
  }));
}
export function isPreviewPlaceholder(value: string): boolean {
  return /^PREVIEW-[A-Z]+-\d{4}$/.test(value) && !value.includes("://") && !/^(https?|wss?):/i.test(value);
}

// ---- construction -----------------------------------------------------------

function buildSeats(presetId: VariantPresetId, ffaSeats: number): readonly LobbySeat[] {
  const preset = getPreset(presetId);
  const count = preset.fixedSeats ? preset.defaultSeats : clampFfaSeats(ffaSeats);
  return Array.from({ length: count }, (_, index) => {
    const kind: SeatKind = index === 0 ? "you" : index === count - 1 ? "open" : "guest";
    const name = kind === "you" ? "You" : kind === "open" ? "Open seat" : GUEST_NAMES[(index - 1) % GUEST_NAMES.length];
    return { index, kind, name, readiness: "not_ready", copyRevision: null, draftRevision: 1, copy: null, blockers: [] };
  });
}

const INITIAL_GUEST: GuestJoinState = { step: "join", pasted: "", repairedCode: null, error: null, seatIndex: null, deckCaptured: false };

export function createLobby(presetId: VariantPresetId = "ffa"): LobbyState {
  const id = getPreset(presetId).id;
  return {
    presetId: id,
    ffaSeats: 4,
    overrides: {},
    seats: buildSeats(id, 4),
    selectedSeat: 0,
    organizerSeat: 0,
    spectatorName: "Sam (invited spectator)",
    invitationVersion: 1,
    joiningLocked: false,
    recoveryVersion: 1,
    recoveryRevealed: false,
    guest: INITIAL_GUEST,
    notice: null,
  };
}

// ---- rules / preset editing ---------------------------------------------------

export function effectiveRules(state: LobbyState): RuleValues {
  const p = getPreset(state.presetId);
  return {
    life: state.overrides.life ?? p.life,
    poison: state.overrides.poison ?? p.poison,
    commanderDamage: state.overrides.commanderDamage ?? p.commanderDamage,
  };
}

/** True when any life / poison / commander damage value differs from the shared preset. Distinct from House-rule deck. */
export function isEditedPreset(state: LobbyState): boolean {
  const p: VariantPreset = getPreset(state.presetId);
  const r = effectiveRules(state);
  return r.life !== p.life || r.poison !== p.poison || r.commanderDamage !== p.commanderDamage;
}

export function clampRuleValue(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.min(MAX_RULE_VALUE, Math.max(0, n));
}

// ---- relationships ------------------------------------------------------------

export type SeatRelation = "self" | "neighbor" | "opponent" | "teammate" | "opposing" | "none";

export function seatRelations(presetId: VariantPresetId, seatCount: number, focus: number): readonly SeatRelation[] {
  const preset = getPreset(presetId);
  const out: SeatRelation[] = Array.from({ length: seatCount }, () => "none");
  if (focus < 0 || focus >= seatCount) return out;
  out[focus] = "self";
  if (preset.id === "pin") {
    const ids = Array.from({ length: seatCount }, (_, i) => `S${i}`);
    const rel = getPinnacleRelationships(ids, `S${focus}`);
    rel.neighbors.forEach((id) => { out[ids.indexOf(id)] = "neighbor"; });
    rel.opponents.forEach((id) => { out[ids.indexOf(id)] = "opponent"; });
  } else if (preset.teamCount > 0) {
    const mine = getTeamIndex(preset.id, focus);
    for (let i = 0; i < seatCount; i += 1) {
      if (i !== focus) out[i] = getTeamIndex(preset.id, i) === mine ? "teammate" : "opposing";
    }
  } else {
    for (let i = 0; i < seatCount; i += 1) if (i !== focus) out[i] = "opponent";
  }
  return out;
}

export function describeSeatRelations(state: LobbyState): string {
  const rel = seatRelations(state.presetId, state.seats.length, state.selectedSeat);
  const names = (r: SeatRelation) => state.seats.filter((s) => rel[s.index] === r).map((s) => s.name).join(", ") || "none";
  const me = state.seats[state.selectedSeat]?.name ?? "Seat";
  if (state.presetId === "pin") return `${me}: Neighbors ${names("neighbor")} · Opponents ${names("opponent")}`;
  if (getPreset(state.presetId).teamCount > 0) {
    const team = getTeamName(getTeamIndex(state.presetId, state.selectedSeat));
    return `${me} (${team} team): Teammates ${names("teammate")} · Opposing team ${names("opposing")}`;
  }
  return `${me}: Opponents ${names("opponent")}`;
}

/** Groups seat indexes by Giant team (2 teams of 3 for 3HG); empty for non-team presets. */
export function teamGroups(presetId: VariantPresetId): readonly (readonly number[])[] {
  const preset = getPreset(presetId);
  if (preset.teamCount === 0) return [];
  const groups: number[][] = Array.from({ length: preset.teamCount }, () => []);
  for (let i = 0; i < preset.defaultSeats; i += 1) groups[getTeamIndex(preset.id, i)].push(i);
  return groups;
}

// ---- readiness ----------------------------------------------------------------

export function seatStatus(seat: LobbySeat): SeatStatus {
  if (seat.readiness !== "ready") return "not_ready";
  return seat.copyRevision !== null && seat.copyRevision < seat.draftRevision ? "stale" : "ready";
}
export function seatStatusLabel(seat: LobbySeat): string {
  const s = seatStatus(seat);
  if (seat.kind === "open") return "Open";
  if (s === "ready") return `Ready (Game deck copy, r${seat.copyRevision})`;
  if (s === "stale") return `Stale (copy r${seat.copyRevision}, draft r${seat.draftRevision})`;
  return "Not ready";
}
export function canStartGame(state: LobbyState): boolean {
  return state.seats.every((s) => s.kind !== "open" && seatStatus(s) === "ready");
}
export function startBlockers(state: LobbyState): readonly string[] {
  return state.seats.filter((s) => s.kind === "open" || seatStatus(s) !== "ready").map((s) => `${s.name === "Open seat" ? `Seat ${s.index + 1} is open` : `${s.name}: ${seatStatusLabel(s)}`}`);
}

// ---- actions ------------------------------------------------------------------

export type LobbyAction =
  | { type: "setPreset"; presetId: VariantPresetId }
  | { type: "setFfaSeats"; seats: number }
  | { type: "setRule"; field: RuleField; value: number }
  | { type: "resetPreset" }
  | { type: "selectSeat"; seat: number }
  | { type: "readyYou"; draft: DeckDraft; catalog: CardCatalog; revision: number; now?: string }
  | { type: "readyGuest"; seat: number }
  | { type: "unready"; seat: number }
  | { type: "advanceRevision"; seat: number }
  | { type: "seatGuest"; seat: number }
  | { type: "copyInvitation" }
  | { type: "regenerateInvitation" }
  | { type: "toggleJoinLock" }
  | { type: "removeParticipant"; seat: number }
  | { type: "handoffOrganizer"; seat: number }
  | { type: "revealRecovery" }
  | { type: "hideRecovery" }
  | { type: "regenerateRecovery" }
  | { type: "upgradeGuest" }
  | { type: "guestPaste"; text: string }
  | { type: "guestPickSeat"; seat: number }
  | { type: "guestCaptureDeck" }
  | { type: "guestBack" }
  | { type: "guestReady" }
  | { type: "guestReset" };

function mapSeat(state: LobbyState, index: number, fn: (s: LobbySeat) => LobbySeat): readonly LobbySeat[] {
  return state.seats.map((s) => (s.index === index ? fn(s) : s));
}

/** Strips pasted hints (URL scheme/host, query/hash, surrounding words, brackets) down to a normalized code. */
export function repairInvitationPaste(text: string): string | null {
  const match = text.toUpperCase().match(/PREVIEW-INVITE-\d{4}/);
  return match ? match[0] : null;
}
export function openSeats(state: LobbyState): readonly LobbySeat[] {
  return state.seats.filter((s) => s.kind === "open");
}
export function currentInvitation(state: LobbyState): string { return previewInvitationCode(state.invitationVersion); }
export function recoveryDisplay(state: LobbyState): string {
  return state.recoveryRevealed ? previewRecoveryCode(state.recoveryVersion) : "••••••••••••••";
}

export function reduceLobby(state: LobbyState, action: LobbyAction): LobbyState {
  switch (action.type) {
    case "setPreset": {
      const id = getPreset(action.presetId).id;
      return { ...createLobby(id), ffaSeats: state.ffaSeats, seats: buildSeats(id, state.ffaSeats), invitationVersion: state.invitationVersion, recoveryVersion: state.recoveryVersion, notice: null };
    }
    case "setFfaSeats": {
      if (state.presetId !== "ffa") return state;
      const n = clampFfaSeats(action.seats);
      return { ...state, ffaSeats: n, seats: buildSeats("ffa", n), selectedSeat: 0, organizerSeat: 0 };
    }
    case "setRule": {
      const value = clampRuleValue(action.value);
      const preset = getPreset(state.presetId);
      const overrides = { ...state.overrides };
      if (value === preset[action.field]) delete overrides[action.field]; else overrides[action.field] = value;
      return { ...state, overrides };
    }
    case "resetPreset": return { ...state, overrides: {} };
    case "selectSeat":
      return action.seat >= 0 && action.seat < state.seats.length ? { ...state, selectedSeat: action.seat } : state;
    case "readyYou": {
      const you = state.seats.find((s) => s.kind === "you");
      if (!you) return state;
      const readiness = evaluateDeckReadiness(action.draft, action.catalog);
      if (!readiness.ready) {
        const blockers = readiness.blockers.map((b) => b.message);
        return { ...state, seats: mapSeat(state, you.index, (s) => ({ ...s, readiness: "not_ready", copy: null, copyRevision: null, draftRevision: action.revision, blockers })) };
      }
      const copy = createGameDeckCopy(action.draft, action.catalog, { copyId: `lobby-copy-${action.draft.id}-r${action.revision}`, now: action.now });
      return { ...state, seats: mapSeat(state, you.index, (s) => ({ ...s, readiness: "ready", copy, copyRevision: action.revision, draftRevision: action.revision, blockers: [] })) };
    }
    case "readyGuest":
      return { ...state, seats: mapSeat(state, action.seat, (s) => s.kind === "guest" ? { ...s, readiness: "ready", copyRevision: s.draftRevision, blockers: [] } : s) };
    case "unready":
      return { ...state, seats: mapSeat(state, action.seat, (s) => s.kind === "open" ? s : { ...s, readiness: "not_ready", copy: null, copyRevision: null, blockers: [] }) };
    case "advanceRevision":
      return { ...state, seats: mapSeat(state, action.seat, (s) => s.kind === "open" ? s : { ...s, draftRevision: s.draftRevision + 1 }) };
    case "seatGuest":
      return { ...state, seats: mapSeat(state, action.seat, (s) => s.kind === "open" ? { ...s, kind: "guest", name: `Guest ${s.index + 1}`, readiness: "not_ready", copyRevision: null, copy: null, blockers: [] } : s) };
    case "copyInvitation":
      return { ...state, notice: `Copied ${currentInvitation(state)} (preview placeholder, nothing was copied)` };
    case "regenerateInvitation":
      return { ...state, invitationVersion: state.invitationVersion + 1, notice: "Invitation regenerated · the previous preview code no longer works" };
    case "toggleJoinLock":
      return { ...state, joiningLocked: !state.joiningLocked };
    case "removeParticipant": {
      const target = state.seats[action.seat];
      if (!target || target.kind === "open") return state;
      if (action.seat === state.organizerSeat) return { ...state, notice: "The Organizer can't be removed. Hand off first." };
      return { ...state, seats: mapSeat(state, action.seat, (s) => ({ ...s, kind: "open", name: "Open seat", readiness: "not_ready", copyRevision: null, copy: null, blockers: [], draftRevision: 1 })), notice: null };
    }
    case "handoffOrganizer": {
      const target = state.seats[action.seat];
      if (!target || target.kind === "open" || action.seat === state.organizerSeat) return state;
      return { ...state, organizerSeat: action.seat, notice: `${target.name} is now the Organizer` };
    }
    case "revealRecovery": return { ...state, recoveryRevealed: true };
    case "hideRecovery": return { ...state, recoveryRevealed: false };
    case "regenerateRecovery": return { ...state, recoveryVersion: state.recoveryVersion + 1, recoveryRevealed: false };
    case "upgradeGuest": return { ...state, notice: "Upgrade guest → account is a preview action. No account was created." };
    case "guestPaste": {
      if (state.joiningLocked) return { ...state, guest: { ...state.guest, pasted: action.text, repairedCode: null, error: "Joining is locked by the Organizer." } };
      const repaired = repairInvitationPaste(action.text);
      const ok = repaired === currentInvitation(state);
      const error = !action.text.trim() ? null : repaired === null ? "No invitation code found in that text." : ok ? null : "That invitation was regenerated. Ask the Organizer for the current one.";
      const hasOpen = openSeats(state).length > 0;
      return { ...state, guest: { ...state.guest, pasted: action.text, repairedCode: ok ? repaired : null, error: error ?? (ok && !hasOpen ? "No open seats." : null), step: ok && hasOpen ? "seat" : "join" } };
    }
    case "guestPickSeat": {
      if (state.guest.step !== "seat" && state.guest.step !== "deck") return state;
      const seat = state.seats[action.seat];
      if (!seat || seat.kind !== "open") return state; // invitations never claim an occupied seat
      return { ...state, guest: { ...state.guest, seatIndex: action.seat, step: "deck" } };
    }
    case "guestCaptureDeck":
      return state.guest.seatIndex === null ? state : { ...state, guest: { ...state.guest, deckCaptured: true, step: "ready" } };
    case "guestBack": {
      const i = GUEST_STEPS.indexOf(state.guest.step);
      return i <= 0 ? state : { ...state, guest: { ...state.guest, step: GUEST_STEPS[i - 1], deckCaptured: i - 1 < 2 ? false : state.guest.deckCaptured } };
    }
    case "guestReady": {
      const g = state.guest;
      if (g.step !== "ready" || !g.deckCaptured || g.seatIndex === null) return state;
      const seat = state.seats[g.seatIndex];
      if (!seat || seat.kind !== "open") return state;
      const seated = mapSeat(state, g.seatIndex, (s) => ({ ...s, kind: "guest", name: "Guest (you, preview)", readiness: "ready", copyRevision: 1, draftRevision: 1, blockers: [] }));
      return { ...state, seats: seated, guest: { ...g, step: "ready" } };
    }
    case "guestReset": return { ...state, guest: INITIAL_GUEST };
  }
}

export function organizerCount(state: LobbyState): number {
  return state.seats.filter((s) => s.index === state.organizerSeat && s.kind !== "open").length;
}

// ---- seating diagram ----------------------------------------------------------

export interface LobbyDiagramSeat { readonly index: number; readonly x: number; readonly y: number; readonly teamIndex: number }
export interface LobbyDiagramLink { readonly from: number; readonly to: number; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly relation: SeatRelation }

/** Ring geometry (40x40 space) plus relationship lines from the selected seat. */
export function buildLobbyDiagram(state: LobbyState): { seats: readonly LobbyDiagramSeat[]; links: readonly LobbyDiagramLink[] } {
  const n = state.seats.length;
  const seats = state.seats.map((s) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * s.index) / n;
    return { index: s.index, x: Number((20 + 15 * Math.cos(angle)).toFixed(2)), y: Number((20 + 15 * Math.sin(angle)).toFixed(2)), teamIndex: getTeamIndex(state.presetId, s.index) };
  });
  const rel = seatRelations(state.presetId, n, state.selectedSeat);
  const from = seats[state.selectedSeat];
  const links = seats.filter((s) => rel[s.index] !== "self" && rel[s.index] !== "none").map((s) => ({ from: from.index, to: s.index, x1: from.x, y1: from.y, x2: s.x, y2: s.y, relation: rel[s.index] }));
  return { seats, links };
}
