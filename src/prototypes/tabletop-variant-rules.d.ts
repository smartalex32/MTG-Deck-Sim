export type VariantPresetId = "ffa" | "2hg" | "3hg" | "pin";

export type VariantPresetInput =
  | VariantPresetId
  | "commander"
  | "six"
  | "two"
  | "three"
  | "pinnacle"
  | (string & {});

export type ThresholdScope = "player" | "team";

export type TeamName = "Sun" | "Moon";

export interface VariantPreset {
  readonly id: VariantPresetId;
  readonly label: string;
  readonly summary: string;
  readonly minSeats: number;
  readonly maxSeats: number;
  readonly defaultSeats: number;
  readonly fixedSeats: boolean;
  readonly life: number;
  readonly poison: number;
  readonly commanderDamage: number;
  readonly per: ThresholdScope;
  readonly teamCount: number;
  readonly teamSize: number;
  readonly tabletopPresetId: "commander" | "two" | "three" | "pinnacle";
  readonly aliases: readonly string[];
}

export type VariantPresetMap = Readonly<Record<VariantPresetId, VariantPreset>>;

export interface PinnacleRelationships {
  readonly seatId: string;
  readonly neighbors: readonly string[];
  readonly opponents: readonly string[];
}

export interface PinnacleSeatState {
  readonly id?: string;
  readonly status?: string;
  readonly eliminated?: boolean;
}

export type PinnacleSeatStateCollection =
  | Readonly<Record<string, PinnacleSeatState>>
  | readonly (PinnacleSeatState & { readonly id: string })[];

export interface PinnacleSeatEvaluation {
  readonly seatId: string;
  readonly eliminated: boolean;
  readonly neighbors: readonly string[];
  readonly opponents: readonly string[];
  readonly eliminatedOpponents: readonly string[];
  readonly eliminatedOpponentCount: number;
  readonly qualifies: boolean;
}

export type PinnacleOutcomeKind = "none" | "win" | "draw";

export interface PinnacleOutcome {
  readonly winners: readonly string[];
  readonly outcome: PinnacleOutcomeKind;
  readonly perSeat: Readonly<Record<string, PinnacleSeatEvaluation>>;
}

export type DamageSeverity = "normal" | "warning" | "threshold";

export type NoticeTone = "lumen" | "rose";

export type CommanderDamageEntry =
  | number
  | {
      readonly name?: string;
      readonly damage: number;
    };

export interface ThresholdTarget {
  readonly id: string;
  readonly label?: string;
  readonly poison?: number;
  readonly commanderDamage?: Readonly<Record<string, CommanderDamageEntry>>;
}

export interface ThresholdOverrides {
  readonly poison?: number;
  readonly commanderDamage?: number;
}

export interface ThresholdNotice {
  readonly kind: "poison" | "commanderDamage";
  readonly scope: ThresholdScope;
  readonly targetId: string;
  readonly targetLabel: string;
  readonly commanderId: string | null;
  readonly commanderName: string | null;
  readonly amount: number;
  readonly threshold: number;
  readonly severity: Exclude<DamageSeverity, "normal">;
  readonly tone: NoticeTone;
  readonly autoEliminate: false;
  readonly message: string;
}

export interface CleanupCardInput {
  readonly id?: string;
  readonly cardId?: string;
  readonly name?: string;
  readonly label?: string;
  readonly zone: string;
  readonly owner: string;
  readonly controller?: string;
  readonly down?: boolean;
  readonly faceDown?: boolean;
  readonly hidden?: boolean;
  readonly revealed?: boolean | readonly string[];
}

export interface CleanupCardSelection {
  readonly cardId: string;
  readonly zone: string;
  readonly owner: string;
  readonly controller: string;
  readonly concealed: boolean;
  readonly label: string;
}

export interface TeammateHandSeat {
  readonly id: string;
  readonly seatIndex?: number;
  readonly team?: string | null;
  readonly status?: string;
  readonly eliminated?: boolean;
}

export type ActionLogViewerRole = "me" | "table" | "spectator";

export interface ActionLogEntry {
  readonly id?: string;
  readonly publicText: string;
  readonly privateText?: string | null;
  readonly spectatorText?: string | null;
  readonly privateTo?: string | null;
  readonly timestamp?: string | number;
}

export interface FilteredActionLogEntry {
  readonly id?: string;
  readonly text: string;
  readonly viewerRole: ActionLogViewerRole;
  readonly redacted: boolean;
  readonly privateVisible: boolean;
  readonly timestamp?: string | number;
}

export type TabletopModeId =
  | "board"
  | "team"
  | "pin"
  | "stack"
  | "tutor"
  | "fan"
  | "cmd"
  | "elim";

export interface TabletopModeDescriptor {
  readonly id: TabletopModeId;
  readonly label: string;
  readonly variantOnly: "giant" | "pin" | null;
}

export type TabletopDepthLevel = 1 | 2 | 3;

export interface TabletopLaunchParams {
  readonly presetId: VariantPresetId;
  readonly tabletopPresetId: "commander" | "six" | "two" | "three" | "pinnacle";
  readonly seats: number;
  readonly depth: TabletopDepthLevel;
  readonly mode: TabletopModeId;
  readonly walkthroughs: boolean;
}

export interface CardPowerToughnessInput {
  readonly name?: string;
  readonly basePower?: number | string | null;
  readonly baseToughness?: number | string | null;
  readonly power?: number | string | null;
  readonly toughness?: number | string | null;
  readonly powerMod?: number;
  readonly toughnessMod?: number;
  readonly counters?: Readonly<Record<string, number>>;
}

export interface ComputedPowerToughness {
  readonly basePower: number;
  readonly baseToughness: number;
  readonly power: number;
  readonly toughness: number;
  readonly deltaPower: number;
  readonly deltaToughness: number;
  readonly trend: "up" | "down" | "neutral";
}

export interface TableCommandDescriptor {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  readonly keywords?: string;
}

export interface DeckLabVariantRulesApi {
  readonly PRESETS: VariantPresetMap;
  readonly PRESET_ORDER: readonly VariantPresetId[];
  readonly TEAM_NAMES: readonly TeamName[];
  readonly DELEGATABLE_CAPABILITIES: readonly string[];
  readonly TABLETOP_MODES: readonly TabletopModeDescriptor[];
  readonly DEPTH_LEVELS: readonly TabletopDepthLevel[];
  normalizePresetId(id: VariantPresetInput | null | undefined): VariantPresetId;
  getPreset(id: VariantPresetInput | null | undefined): VariantPreset;
  validateFfaSeats(seats: unknown): number;
  getTeamIndex(presetId: VariantPresetInput | null | undefined, seatIndex: number): number;
  getTeamCount(presetId: VariantPresetInput | null | undefined): number;
  getTeamName(teamIndex: number): TeamName | null;
  getPinnacleRelationships(originalSeatIds: readonly string[], focusSeatId: string): PinnacleRelationships;
  evaluatePinnacleOutcome(
    originalSeatIds: readonly string[],
    seatStates: PinnacleSeatStateCollection
  ): PinnacleOutcome;
  getDamageSeverity(amount: number, threshold: number): DamageSeverity;
  evaluateThresholdNotices(
    presetId: VariantPresetInput | null | undefined,
    targets: readonly ThresholdTarget[],
    overrides?: ThresholdOverrides
  ): readonly ThresholdNotice[];
  selectEliminationCleanupCards(
    cards: readonly CleanupCardInput[],
    ownerId: string
  ): readonly CleanupCardSelection[];
  isDelegationCapabilityAllowed(capability: string): boolean;
  canViewTeammateHand(
    presetId: VariantPresetInput | null | undefined,
    viewerSeat: TeammateHandSeat | null | undefined,
    ownerSeat: TeammateHandSeat | null | undefined
  ): boolean;
  filterActionLogEntry(
    entry: ActionLogEntry,
    viewerRole: ActionLogViewerRole,
    viewerSeatId?: string | null
  ): FilteredActionLogEntry;
  getAvailableTabletopModes(presetId: VariantPresetInput | null | undefined): readonly TabletopModeDescriptor[];
  resolveTabletopMode(presetId: VariantPresetInput | null | undefined, requestedMode: string | null | undefined): TabletopModeId;
  normalizeDepthLevel(value: unknown, fallback?: TabletopDepthLevel): TabletopDepthLevel;
  parseTabletopLaunchParams(search: string | null | undefined, storedDepth?: unknown): TabletopLaunchParams;
  computeCardPowerToughness(card: CardPowerToughnessInput | null | undefined): ComputedPowerToughness | null;
  formatDelegatedActor(delegateName: string, ownerName: string): string;
  filterTableCommands<T extends TableCommandDescriptor>(commands: readonly T[], query: string | null | undefined): readonly T[];
}

declare global {
  var DeckLabVariantRules: DeckLabVariantRulesApi;
}
