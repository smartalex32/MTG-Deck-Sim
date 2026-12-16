// Command Palette model (Seam C): pure registry, filtering, clamped keyboard navigation,
// Guest lock reasons, shortcut guards, and UI-reachability invariant checks.

import {
  WORKSPACE_DESTINATIONS,
  WORKSPACE_REGIONS,
  type DensityMode,
  type DepthLevel,
  type RolePreview,
  type WorkspaceDestination,
} from "./model.ts";
import type { VariantPresetId } from "./variant-rules.ts";

export type PaletteGroup = "Navigate" | "Table" | "Deck" | "Analysis" | "View";

export const PALETTE_GROUP_ORDER: readonly PaletteGroup[] = [
  "Navigate",
  "Table",
  "Deck",
  "Analysis",
  "View",
];

export type AnalysisSourceMode = "sample" | "import";

export type PaletteIntent =
  | { readonly type: "navigate"; readonly destination: WorkspaceDestination; readonly subtab?: "printings" | "drafts" }
  | { readonly type: "openTable"; readonly presetId: VariantPresetId; readonly mode?: string; readonly walkthroughs?: boolean }
  | { readonly type: "setAnalysisSource"; readonly source: AnalysisSourceMode }
  | { readonly type: "importReport" }
  | { readonly type: "setDepth"; readonly depth: DepthLevel }
  | { readonly type: "setDensity"; readonly density: DensityMode }
  | { readonly type: "setRole"; readonly role: RolePreview };

export type UiReachableControlId =
  | "rail.home"
  | "rail.decks"
  | "rail.games"
  | "rail.table"
  | "rail.lab"
  | "rail.system"
  | "home.quick-launch"
  | "home.saved-games"
  | "home.decks"
  | "home.analysis"
  | "home.deep-control"
  | "decks.import"
  | "decks.printings"
  | "decks.drafts"
  | "lab.source"
  | "lab.import"
  | "top-bar.depth"
  | "system.preferences";

/** Registry of every visible UI control that backs a Command Palette action. */
export const UI_REACHABLE_CONTROLS: Readonly<Record<UiReachableControlId, {
  readonly destination: WorkspaceDestination;
  readonly regionId: string;
  readonly label: string;
}>> = {
  "rail.home": { destination: "home", regionId: "home.launch", label: "Primary navigation · Home" },
  "rail.decks": { destination: "decks", regionId: "decks.import", label: "Primary navigation · Decks" },
  "rail.games": { destination: "games", regionId: "games.planned", label: "Primary navigation · Games" },
  "rail.table": { destination: "home", regionId: "home.launch", label: "Primary navigation · Table" },
  "rail.lab": { destination: "lab", regionId: "lab.summary", label: "Primary navigation · Lab" },
  "rail.system": { destination: "system", regionId: "system.preferences", label: "Rail footer · System" },
  "home.quick-launch": { destination: "home", regionId: "home.launch", label: "Home · Quick launch" },
  "home.saved-games": { destination: "home", regionId: "home.saved-games", label: "Home · Saved games preview" },
  "home.decks": { destination: "home", regionId: "home.decks", label: "Home · Deck drafts" },
  "home.analysis": { destination: "home", regionId: "home.analysis", label: "Home · Playtest analysis" },
  "home.deep-control": { destination: "home", regionId: "home.deep-control", label: "Home · Deep control" },
  "decks.import": { destination: "import", regionId: "import.paste", label: "Decks · Import pasted decklist" },
  "decks.printings": { destination: "decks", regionId: "decks.printings", label: "Decks · Card printing picker" },
  "decks.drafts": { destination: "decks", regionId: "decks.import", label: "Decks · Saved Deck drafts" },
  "lab.source": { destination: "lab", regionId: "lab.summary", label: "Lab · Analysis data source" },
  "lab.import": { destination: "lab", regionId: "lab.summary", label: "Lab · Import report" },
  "top-bar.depth": { destination: "system", regionId: "system.preferences", label: "Top bar · Depth dial" },
  "system.preferences": { destination: "system", regionId: "system.preferences", label: "System · Preferences" },
};

export interface PaletteCommand {
  readonly id: string;
  readonly group: PaletteGroup;
  readonly label: string;
  readonly intent: PaletteIntent;
  readonly uiControl: UiReachableControlId;
  readonly locked: boolean;
  readonly lockedReason: string | null;
}

export interface BuildPaletteContext {
  readonly role: RolePreview;
  readonly destination: WorkspaceDestination;
  readonly hasImportedReport?: boolean;
}

interface CommandTemplate {
  readonly id: string;
  readonly group: PaletteGroup;
  readonly label: string;
  readonly intent: PaletteIntent;
  readonly uiControl: UiReachableControlId;
  readonly guestLockReason?: string;
}

const COMMAND_TEMPLATES: readonly CommandTemplate[] = [
  // Navigate
  {
    id: "nav-home",
    group: "Navigate",
    label: "Workspace home",
    intent: { type: "navigate", destination: "home" },
    uiControl: "rail.home",
  },
  {
    id: "nav-decks",
    group: "Navigate",
    label: "Deck library & Deck drafts",
    intent: { type: "navigate", destination: "decks" },
    uiControl: "rail.decks",
  },
  {
    id: "nav-import",
    group: "Navigate",
    label: "Import a pasted decklist",
    intent: { type: "navigate", destination: "import" },
    uiControl: "decks.import",
  },
  {
    id: "nav-games",
    group: "Navigate",
    label: "Private game lobby (Planned multiplayer)",
    intent: { type: "navigate", destination: "games" },
    uiControl: "rail.games",
  },
  {
    id: "nav-lab",
    group: "Navigate",
    label: "Playtest analysis lab",
    intent: { type: "navigate", destination: "lab" },
    uiControl: "rail.lab",
  },
  {
    id: "nav-system",
    group: "Navigate",
    label: "System & preferences",
    intent: { type: "navigate", destination: "system" },
    uiControl: "rail.system",
  },

  // Table
  {
    id: "table-ffa",
    group: "Table",
    label: "Open sample table · Commander FFA",
    intent: { type: "openTable", presetId: "ffa", mode: "board" },
    uiControl: "home.quick-launch",
  },
  {
    id: "table-2hg",
    group: "Table",
    label: "Open sample table · 2HG Commander (Team battlefield)",
    intent: { type: "openTable", presetId: "2hg", mode: "team" },
    uiControl: "home.quick-launch",
  },
  {
    id: "table-3hg",
    group: "Table",
    label: "Open sample table · 3HG Commander (2 teams of 3)",
    intent: { type: "openTable", presetId: "3hg", mode: "team" },
    uiControl: "home.quick-launch",
  },
  {
    id: "table-pinnacle",
    group: "Table",
    label: "Open sample table · Pinnacle (5 fixed seats)",
    intent: { type: "openTable", presetId: "pin", mode: "pin" },
    uiControl: "home.quick-launch",
  },
  {
    id: "table-walkthroughs",
    group: "Table",
    label: "Open sample table · Walkthroughs & guides",
    intent: { type: "openTable", presetId: "ffa", walkthroughs: true },
    uiControl: "home.quick-launch",
  },

  // Deck
  {
    id: "deck-printings",
    group: "Deck",
    label: "Choose Card printings (per-copy art)",
    intent: { type: "navigate", destination: "decks", subtab: "printings" },
    uiControl: "decks.printings",
    guestLockReason: "Guest preview uses default card art. Switch to Account preview to choose Card printings.",
  },
  {
    id: "deck-drafts",
    group: "Deck",
    label: "Manage locally autosaved Deck drafts",
    intent: { type: "navigate", destination: "decks", subtab: "drafts" },
    uiControl: "decks.drafts",
    guestLockReason: "Guest preview keeps pasted decklists in this tab only. Switch to Account preview for local autosave.",
  },
  {
    id: "deck-repair",
    group: "Deck",
    label: "Review & repair pasted decklist",
    intent: { type: "navigate", destination: "import" },
    uiControl: "decks.import",
  },

  // Analysis
  {
    id: "analysis-sample",
    group: "Analysis",
    label: "Switch Playtest analysis to Sample data",
    intent: { type: "setAnalysisSource", source: "sample" },
    uiControl: "home.analysis",
  },
  {
    id: "analysis-imported",
    group: "Analysis",
    label: "Switch Playtest analysis to Imported report",
    intent: { type: "setAnalysisSource", source: "import" },
    uiControl: "home.analysis",
  },
  {
    id: "analysis-import-file",
    group: "Analysis",
    label: "Import Forge report.json from device",
    intent: { type: "importReport" },
    uiControl: "lab.import",
  },

  // View
  {
    id: "view-depth-calm",
    group: "View",
    label: "Depth · Calm surface",
    intent: { type: "setDepth", depth: 1 },
    uiControl: "top-bar.depth",
  },
  {
    id: "view-depth-inspect",
    group: "View",
    label: "Depth · Inspect",
    intent: { type: "setDepth", depth: 2 },
    uiControl: "top-bar.depth",
  },
  {
    id: "view-depth-instrument",
    group: "View",
    label: "Depth · Instrument",
    intent: { type: "setDepth", depth: 3 },
    uiControl: "top-bar.depth",
  },
  {
    id: "view-density-comfort",
    group: "View",
    label: "Density · Comfort",
    intent: { type: "setDensity", density: "comfort" },
    uiControl: "home.deep-control",
  },
  {
    id: "view-density-compact",
    group: "View",
    label: "Density · Compact",
    intent: { type: "setDensity", density: "compact" },
    uiControl: "home.deep-control",
  },
  {
    id: "view-role-account",
    group: "View",
    label: "Role preview · Account preview",
    intent: { type: "setRole", role: "account" },
    uiControl: "home.deep-control",
  },
  {
    id: "view-role-guest",
    group: "View",
    label: "Role preview · Guest preview",
    intent: { type: "setRole", role: "guest" },
    uiControl: "home.deep-control",
  },
];

/** Derives the typed Command Palette registry for the current workspace role and destination. */
export function buildPaletteCommands(context: BuildPaletteContext): readonly PaletteCommand[] {
  const isGuest = context.role === "guest";
  return COMMAND_TEMPLATES.map((template) => {
    const locked = Boolean(isGuest && template.guestLockReason);
    return {
      id: template.id,
      group: template.group,
      label: template.label,
      intent: template.intent,
      uiControl: template.uiControl,
      locked,
      lockedReason: locked ? (template.guestLockReason ?? null) : null,
    };
  });
}

/** Validates that every palette command maps cleanly to a visible UI control and valid destination/region. */
export function validatePaletteReachability(commands: readonly PaletteCommand[]): readonly string[] {
  const problems: string[] = [];
  const seenIds = new Set<string>();
  const regionIds = new Set(WORKSPACE_REGIONS.map((region) => region.id));
  const destinations = new Set<string>(WORKSPACE_DESTINATIONS);

  for (const command of commands) {
    if (seenIds.has(command.id)) {
      problems.push(`duplicate command id "${command.id}"`);
    }
    seenIds.add(command.id);

    const surface = UI_REACHABLE_CONTROLS[command.uiControl];
    if (!surface) {
      problems.push(`command "${command.id}" references unknown uiControl "${command.uiControl}"`);
      continue;
    }
    if (!destinations.has(surface.destination)) {
      problems.push(`command "${command.id}" uiControl targets unknown destination "${surface.destination}"`);
    }
    if (!regionIds.has(surface.regionId)) {
      problems.push(`command "${command.id}" uiControl references unknown workspace region "${surface.regionId}"`);
    }
    if (command.intent.type === "navigate" && !destinations.has(command.intent.destination)) {
      problems.push(`command "${command.id}" navigates to unknown destination "${command.intent.destination}"`);
    }
    if (command.locked && (!command.lockedReason || !command.lockedReason.trim())) {
      problems.push(`locked command "${command.id}" must explain why it is locked`);
    }
  }

  return problems;
}

/** Case-insensitive substring filter over command group and label. */
export function filterPaletteCommands(commands: readonly PaletteCommand[], query: string): readonly PaletteCommand[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return commands;
  return commands.filter((command) => `${command.group} ${command.label}`.toLowerCase().includes(normalized));
}

export interface PaletteCommandGroup {
  readonly group: PaletteGroup;
  readonly items: readonly { readonly command: PaletteCommand; readonly flatIndex: number }[];
}

/** Groups filtered commands in canonical group order while retaining each item's flat keyboard index. */
export function groupPaletteCommands(filtered: readonly PaletteCommand[]): readonly PaletteCommandGroup[] {
  const byGroup = new Map<PaletteGroup, { command: PaletteCommand; flatIndex: number }[]>();
  filtered.forEach((command, flatIndex) => {
    const list = byGroup.get(command.group);
    if (list) list.push({ command, flatIndex });
    else byGroup.set(command.group, [{ command, flatIndex }]);
  });

  const groups: PaletteCommandGroup[] = [];
  for (const group of PALETTE_GROUP_ORDER) {
    const items = byGroup.get(group);
    if (items && items.length > 0) {
      groups.push({ group, items });
    }
  }
  return groups;
}

/** Clamps a highlight index into [0, count - 1], or -1 when the filtered list is empty. */
export function clampPaletteIndex(index: number, count: number): number {
  if (count <= 0) return -1;
  if (!Number.isFinite(index)) return 0;
  if (index < 0) return 0;
  if (index >= count) return count - 1;
  return Math.trunc(index);
}

export const PALETTE_EMPTY_SUGGESTIONS: readonly string[] = [
  "pinnacle",
  "printings",
  "guest",
  "depth",
  "report",
];

export interface PaletteState {
  readonly open: boolean;
  readonly query: string;
  readonly activeIndex: number;
  readonly blockedMessage: string | null;
}

export type PaletteAction =
  | { readonly type: "open" }
  | { readonly type: "close" }
  | { readonly type: "setQuery"; readonly query: string }
  | { readonly type: "move"; readonly delta: -1 | 1 }
  | { readonly type: "setActiveIndex"; readonly index: number }
  | { readonly type: "applySuggestion"; readonly suggestion: string };

export function initialPaletteState(): PaletteState {
  return { open: false, query: "", activeIndex: 0, blockedMessage: null };
}

export function reducePaletteState(
  state: PaletteState,
  action: PaletteAction,
  commands: readonly PaletteCommand[],
): PaletteState {
  switch (action.type) {
    case "open":
      return {
        open: true,
        query: "",
        activeIndex: clampPaletteIndex(0, commands.length),
        blockedMessage: null,
      };
    case "close":
      return {
        ...state,
        open: false,
        blockedMessage: null,
      };
    case "setQuery": {
      const filtered = filterPaletteCommands(commands, action.query);
      return {
        ...state,
        query: action.query,
        activeIndex: clampPaletteIndex(0, filtered.length),
        blockedMessage: null,
      };
    }
    case "applySuggestion": {
      const filtered = filterPaletteCommands(commands, action.suggestion);
      return {
        ...state,
        query: action.suggestion,
        activeIndex: clampPaletteIndex(0, filtered.length),
        blockedMessage: null,
      };
    }
    case "move": {
      const filtered = filterPaletteCommands(commands, state.query);
      if (filtered.length === 0) {
        return { ...state, activeIndex: -1 };
      }
      const base = state.activeIndex < 0 ? 0 : state.activeIndex;
      return {
        ...state,
        activeIndex: clampPaletteIndex(base + action.delta, filtered.length),
        blockedMessage: null,
      };
    }
    case "setActiveIndex": {
      const filtered = filterPaletteCommands(commands, state.query);
      return {
        ...state,
        activeIndex: clampPaletteIndex(action.index, filtered.length),
      };
    }
  }
}

export interface PaletteExecutionResult {
  readonly state: PaletteState;
  readonly executed: PaletteCommand | null;
  readonly blockedReason: string | null;
}

/** Executes the highlighted (or explicitly chosen) command; closes on run, or reports Guest lock reason without executing. */
export function executePaletteCommand(
  state: PaletteState,
  commands: readonly PaletteCommand[],
  explicitIndex?: number,
): PaletteExecutionResult {
  const filtered = filterPaletteCommands(commands, state.query);
  const index = clampPaletteIndex(explicitIndex ?? state.activeIndex, filtered.length);
  if (index < 0 || index >= filtered.length) {
    return { state, executed: null, blockedReason: null };
  }
  const command = filtered[index];
  if (command.locked) {
    const reason = command.lockedReason ?? "This command is unavailable in Guest preview.";
    return {
      state: { ...state, activeIndex: index, blockedMessage: reason },
      executed: null,
      blockedReason: reason,
    };
  }
  return {
    state: { ...state, open: false, blockedMessage: null },
    executed: command,
    blockedReason: null,
  };
}

export interface ShortcutKeyInput {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey?: boolean;
  readonly targetTagName?: string | null;
  readonly targetIsContentEditable?: boolean;
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Determines whether a keydown event should open/toggle the Command Palette.
 * Accepts ⌘K / Ctrl+K everywhere, and `/` outside editable fields.
 * Never binds browser-reserved digit shortcuts (⌘1–⌘9 / Ctrl+1–Ctrl+9).
 */
export function shouldOpenPaletteFromKeyEvent(event: ShortcutKeyInput): boolean {
  const key = event.key;
  const altKey = Boolean(event.altKey);

  // Never intercept browser-reserved tab shortcuts (⌘1–⌘9 / Ctrl+1–9).
  if ((event.metaKey || event.ctrlKey) && /^[1-9]$/.test(key)) {
    return false;
  }

  // ⌘K or Ctrl+K
  if ((event.metaKey || event.ctrlKey) && !altKey && key.toLowerCase() === "k") {
    return true;
  }

  // Plain `/` outside text inputs, textareas, selects, and contentEditable regions.
  if (key === "/" && !event.metaKey && !event.ctrlKey && !altKey) {
    const tag = (event.targetTagName ?? "").toUpperCase();
    if (EDITABLE_TAGS.has(tag) || event.targetIsContentEditable) {
      return false;
    }
    return true;
  }

  return false;
}
