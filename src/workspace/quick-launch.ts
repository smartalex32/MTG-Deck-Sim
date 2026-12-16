// Quick launch, mini seating geometry, Saved games preview, and Deck draft summaries (Seam C + Seam E).
// Pure, DOM-free module suitable for both UI rendering and node:test verification.

import type { CardCatalog } from "../decks/catalog.ts";
import { evaluateDeckReadiness, type DeckDraft } from "../decks/import.ts";
import { DEFAULT_DEPTH, buildTabletopHref, type DepthLevel } from "./model.ts";
import {
  PRESETS,
  PRESET_ORDER,
  getPinnacleRelationships,
  getPreset,
  getTeamIndex,
  normalizePresetId,
  validateFfaSeats,
  type VariantPreset,
  type VariantPresetId,
  type VariantPresetInput,
} from "./variant-rules.ts";

export const FFA_MIN_SEATS = 2;
export const FFA_MAX_SEATS = 6;
export const FFA_DEFAULT_SEATS = 4;

/** Ordered list of the four confirmed Issue #8 table variant presets. */
export const QUICK_LAUNCH_PRESETS: readonly VariantPreset[] = PRESET_ORDER.map((id) => PRESETS[id]);

/** Clamps an FFA seat count to the confirmed 2–6 range, defaulting non-finite inputs to 4. */
export function clampFfaSeats(seats: unknown): number {
  if (seats === null || seats === undefined || seats === "" || typeof seats === "boolean") {
    return FFA_DEFAULT_SEATS;
  }
  const numeric = Number(seats);
  if (!Number.isFinite(numeric)) {
    return FFA_DEFAULT_SEATS;
  }
  const rounded = Math.round(numeric);
  if (rounded < FFA_MIN_SEATS) return FFA_MIN_SEATS;
  if (rounded > FFA_MAX_SEATS) return FFA_MAX_SEATS;
  return rounded;
}

/** Steps an FFA seat count by +1 or -1 within the 2–6 range. */
export function stepFfaSeats(current: number, delta: -1 | 1): number {
  return clampFfaSeats(clampFfaSeats(current) + delta);
}

/** Resolves the validated seat count for any variant preset. */
export function resolveQuickLaunchSeats(presetInput: VariantPresetInput, ffaSeats?: unknown): number {
  const preset = getPreset(presetInput);
  if (preset.fixedSeats) {
    return preset.defaultSeats;
  }
  return clampFfaSeats(ffaSeats);
}

/** Maps a canonical variant preset + seat count to the query preset id the static tabletop accepts. */
export function resolveTabletopPresetParam(presetId: VariantPresetId, seats: number): string {
  if (presetId === "ffa") {
    return validateFfaSeats(seats) === 6 ? "six" : "commander";
  }
  return PRESETS[presetId].tabletopPresetId;
}

export interface QuickLaunchHrefOptions {
  presetId: VariantPresetInput;
  seats?: unknown;
  depth?: DepthLevel;
  mode?: string;
  walkthroughs?: boolean;
}

/** Builds a relative tabletop launch URL carrying the tabletop preset, validated seat count, and Depth. */
export function buildQuickLaunchHref({
  presetId,
  seats,
  depth = DEFAULT_DEPTH,
  mode,
  walkthroughs,
}: QuickLaunchHrefOptions): string {
  const canonicalId = normalizePresetId(presetId);
  const resolvedSeats = resolveQuickLaunchSeats(canonicalId, seats);
  const tabletopPreset = resolveTabletopPresetParam(canonicalId, resolvedSeats);
  return buildTabletopHref({
    preset: tabletopPreset,
    seats: resolvedSeats,
    depth,
    mode,
    walkthroughs,
  });
}

/** Formats a single-line rules summary including seats, life, poison, commander damage, and Manual resolution. */
export function formatPresetRulesSummary(presetInput: VariantPresetInput, ffaSeats?: unknown): string {
  const preset = getPreset(presetInput);
  const seats = resolveQuickLaunchSeats(preset.id, ffaSeats);
  const scopePrefix = preset.per === "team" ? "team " : "";
  const seatSummary =
    preset.id === "ffa"
      ? `${preset.label} · ${seats} seats`
      : preset.summary;
  return `${seatSummary} · ${preset.life} ${scopePrefix}life · ${preset.poison} ${scopePrefix}poison · ${preset.commanderDamage} commander damage · Manual resolution`;
}

/** Formats concise preset card subtitle text using authoritative Seam E rules. */
export function formatPresetSubtitle(preset: VariantPreset): string {
  if (preset.id === "ffa") return `${preset.minSeats}–${preset.maxSeats} seats FFA`;
  if (preset.teamCount > 0) return `${preset.defaultSeats} seats · ${preset.teamCount} teams of ${preset.teamSize}`;
  return `${preset.defaultSeats} fixed seats`;
}

export type SeatColorRole = "self" | "other" | "sun" | "moon";

export interface MiniSeatNode {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly teamIndex: number;
  readonly colorRole: SeatColorRole;
}

export interface MiniSeatLink {
  readonly from: number;
  readonly to: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface MiniSeatingDiagram {
  readonly presetId: VariantPresetId;
  readonly seatCount: number;
  readonly seats: readonly MiniSeatNode[];
  readonly opponentLinks: readonly MiniSeatLink[];
}

/** Computes 40x40 SVG ring coordinates, Giant team groupings, and Pinnacle non-neighbor Opponent lines. */
export function buildMiniSeatingDiagram(presetInput: VariantPresetInput, ffaSeats?: unknown): MiniSeatingDiagram {
  const preset = getPreset(presetInput);
  const seatCount = resolveQuickLaunchSeats(preset.id, ffaSeats);
  const cx = 20;
  const cy = 20;
  const radius = 14;

  const seats: MiniSeatNode[] = [];
  for (let i = 0; i < seatCount; i += 1) {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / seatCount;
    const x = Number((cx + radius * Math.cos(angle)).toFixed(1));
    const y = Number((cy + radius * Math.sin(angle)).toFixed(1));
    const teamIndex = getTeamIndex(preset.id, i);
    const colorRole: SeatColorRole =
      teamIndex === 0 ? "sun" : teamIndex === 1 ? "moon" : i === 0 ? "self" : "other";
    seats.push({ index: i, x, y, teamIndex, colorRole });
  }

  const opponentLinks: MiniSeatLink[] = [];
  if (preset.id === "pin") {
    const seatIds = ["S0", "S1", "S2", "S3", "S4"];
    const seenPairs = new Set<string>();
    for (let i = 0; i < seatIds.length; i += 1) {
      const rel = getPinnacleRelationships(seatIds, seatIds[i]);
      for (const oppId of rel.opponents) {
        const j = seatIds.indexOf(oppId);
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        opponentLinks.push({
          from: i,
          to: j,
          x1: seats[i].x,
          y1: seats[i].y,
          x2: seats[j].x,
          y2: seats[j].y,
        });
      }
    }
  }

  return { presetId: preset.id, seatCount, seats, opponentLinks };
}

// ---- Saved games preview (Planned multiplayer) ------------------------------

export type SavedGameStateKind = "active" | "individual_elimination" | "disconnected";

export interface SavedGamePreview {
  readonly id: string;
  readonly name: string;
  readonly presetId: VariantPresetId;
  readonly seats: number;
  readonly meta: string;
  readonly stateKind: SavedGameStateKind;
  readonly stateIcon: string;
  readonly stateLabel: string;
  readonly stateDetail: string;
  readonly actionLabel: "Open preview";
  readonly tabletopMode: "board" | "team" | "pin";
  readonly artKeys: readonly string[];
}

export const SAMPLE_SAVED_GAMES: readonly SavedGamePreview[] = [
  {
    id: "thursday-pod",
    name: "Thursday pod",
    presetId: "ffa",
    seats: 4,
    meta: "Commander FFA · 4 seats · Turn 9 · paused 2d ago",
    stateKind: "active",
    stateIcon: "●",
    stateLabel: "4 Active",
    stateDetail: "All 4 seats active in local preview",
    actionLabel: "Open preview",
    tabletopMode: "board",
    artKeys: ["thrasios", "yuriko", "wilhelt", "krenko"],
  },
  {
    id: "giants-night",
    name: "Giants night",
    presetId: "2hg",
    seats: 4,
    meta: "2HG Commander · 4 seats (2 teams of 2) · Turn 6",
    stateKind: "individual_elimination",
    stateIcon: "✕",
    stateLabel: "Jun eliminated · teammate continues",
    stateDetail: "Individual elimination on a Giant team",
    actionLabel: "Open preview",
    tabletopMode: "team",
    artKeys: ["aesi", "giada", "wilhelt", "muldrotha"],
  },
  {
    id: "pinnacle-test",
    name: "Pinnacle test",
    presetId: "pin",
    seats: 5,
    meta: "Pinnacle · 5 fixed seats · Turn 4",
    stateKind: "disconnected",
    stateIcon: "◌",
    stateLabel: "Rae disconnected",
    stateDetail: "Seat recovery link waiting in local preview",
    actionLabel: "Open preview",
    tabletopMode: "pin",
    artKeys: ["tymna", "giada", "yuriko", "krenko"],
  },
];

// ---- Deck draft summary cards -----------------------------------------------

export interface HomeDeckDraftSummary {
  readonly id: string;
  readonly name: string;
  readonly totalCards: number;
  readonly blockerCount: number;
  readonly houseRuleNoticeCount: number;
  readonly isHouseRuleDeck: boolean;
  readonly hasCapturedGameDeckCopy: boolean;
  readonly mixedPrintingCards: number;
  readonly artKeys: readonly string[];
  readonly destination: "decks" | "import";
  readonly source: "local" | "sample";
  readonly statusSummary: string;
  readonly updatedLabel: string;
}

/** Summarizes locally autosaved Deck drafts for the Home command hub. */
export function summarizeLocalDeckDrafts(
  drafts: readonly DeckDraft[],
  catalog: CardCatalog,
): readonly HomeDeckDraftSummary[] {
  return drafts.map((draft) => {
    const readiness = evaluateDeckReadiness(draft, catalog);
    const totalCards = draft.cards.reduce((sum, card) => sum + card.copies.length, 0);
    const mixedPrintingCards = draft.cards.filter((card) => new Set(card.copies.map((copy) => copy.printingId)).size > 1).length;

    const artKeys: string[] = [];
    const commanderCards = draft.cards.filter((card) => card.commander);
    const sourceCards = commanderCards.length > 0 ? commanderCards : draft.cards;
    for (const card of sourceCards) {
      const record = catalog.getByGameplayId(card.gameplayId);
      const firstPrintingId = card.copies[0]?.printingId;
      const printing = record?.printings.find((p) => p.printingId === firstPrintingId) ?? record?.printings[0];
      if (printing?.artKey && !artKeys.includes(printing.artKey)) {
        artKeys.push(printing.artKey);
      }
      if (artKeys.length >= 2) break;
    }

    const parts: string[] = [`${totalCards}/100`];
    if (readiness.blockers.length > 0) {
      parts.push(`${readiness.blockers.length} blocking ${readiness.blockers.length === 1 ? "entry" : "entries"}`);
    } else if (readiness.isHouseRuleDeck) {
      parts.push(`House-rule deck · ${readiness.warnings.length} ${readiness.warnings.length === 1 ? "notice" : "notices"}`);
    } else {
      parts.push("Ready for Game deck copy");
    }
    if (mixedPrintingCards > 0) {
      parts.push(`${mixedPrintingCards} mixed ${mixedPrintingCards === 1 ? "printing" : "printings"}`);
    }

    return {
      id: draft.id,
      name: draft.name,
      totalCards,
      blockerCount: readiness.blockers.length,
      houseRuleNoticeCount: readiness.warnings.length,
      isHouseRuleDeck: readiness.isHouseRuleDeck,
      hasCapturedGameDeckCopy: false,
      mixedPrintingCards,
      artKeys,
      destination: readiness.blockers.length > 0 ? "import" : "decks",
      source: "local",
      statusSummary: parts.join(" · "),
      updatedLabel: "Local autosave",
    };
  });
}

/** Sample preview Deck drafts shown only when no locally autosaved Deck drafts exist on this device yet. */
export const SAMPLE_DECK_DRAFT_PREVIEWS: readonly HomeDeckDraftSummary[] = [
  {
    id: "sample-thrasios-tymna",
    name: "Thrasios & Tymna",
    totalCards: 98,
    blockerCount: 0,
    houseRuleNoticeCount: 2,
    isHouseRuleDeck: true,
    hasCapturedGameDeckCopy: false,
    mixedPrintingCards: 1,
    artKeys: ["thrasios", "tymna"],
    destination: "decks",
    source: "sample",
    statusSummary: "98/100 · House-rule deck · 2 notices",
    updatedLabel: "Sample data",
  },
  {
    id: "sample-aesi-landfall",
    name: "Aesi Landfall",
    totalCards: 97,
    blockerCount: 3,
    houseRuleNoticeCount: 1,
    isHouseRuleDeck: false,
    hasCapturedGameDeckCopy: false,
    mixedPrintingCards: 0,
    artKeys: ["aesi"],
    destination: "import",
    source: "sample",
    statusSummary: "3 blocking import entries",
    updatedLabel: "Sample data",
  },
  {
    id: "sample-yuriko-ninjas",
    name: "Yuriko Ninjas",
    totalCards: 100,
    blockerCount: 0,
    houseRuleNoticeCount: 0,
    isHouseRuleDeck: false,
    hasCapturedGameDeckCopy: true,
    mixedPrintingCards: 0,
    artKeys: ["yuriko"],
    destination: "decks",
    source: "sample",
    statusSummary: "100/100 · Game deck copy captured",
    updatedLabel: "Sample data",
  },
  {
    id: "sample-muldrotha-value",
    name: "Muldrotha Value",
    totalCards: 100,
    blockerCount: 0,
    houseRuleNoticeCount: 0,
    isHouseRuleDeck: false,
    hasCapturedGameDeckCopy: false,
    mixedPrintingCards: 2,
    artKeys: ["muldrotha"],
    destination: "decks",
    source: "sample",
    statusSummary: "100/100 · 2 Card printings mixed",
    updatedLabel: "Sample data",
  },
];

/** Formats an honest local-device greeting eyebrow with the true autosaved Deck draft count. */
export function formatLocalDraftCountEyebrow(localDraftCount: number): string {
  const safeCount = Math.max(0, Math.floor(localDraftCount));
  return `Workspace · ${safeCount} Deck ${safeCount === 1 ? "draft" : "drafts"} autosaved on this device`;
}
