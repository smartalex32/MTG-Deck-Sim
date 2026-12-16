// Workspace model (Seam C): pure, deterministic routing, preferences and disclosure rules.

export type WorkspaceDestination = "home" | "decks" | "import" | "games" | "lab" | "system";
export type DepthLevel = 1 | 2 | 3;
export type DensityMode = "comfort" | "compact";
export type RolePreview = "account" | "guest";

export const WORKSPACE_DESTINATIONS: readonly WorkspaceDestination[] = ["home", "decks", "import", "games", "lab", "system"];
export const DESTINATION_LABELS: Record<WorkspaceDestination, string> = {
  home: "Home", decks: "Decks", import: "Import", games: "Games", lab: "Lab", system: "System",
};
export const DEPTH_LEVELS: readonly DepthLevel[] = [1, 2, 3];
export const DEPTH_NAMES: Record<DepthLevel, "Calm" | "Inspect" | "Instrument"> = { 1: "Calm", 2: "Inspect", 3: "Instrument" };
export const DEPTH_DESCRIPTIONS: Record<DepthLevel, string> = {
  1: "Essentials only: the main task, plus anything that blocks you.",
  2: "Adds supporting detail such as breakdowns, evidence and settings.",
  3: "Adds raw instrumentation and diagnostics for close inspection.",
};
export const DENSITY_MODES: readonly DensityMode[] = ["comfort", "compact"];
export const ROLE_PREVIEWS: readonly RolePreview[] = ["account", "guest"];
export const ROLE_LABELS: Record<RolePreview, string> = { account: "Account preview", guest: "Guest preview" };

export const DEFAULT_DEPTH: DepthLevel = 2;
export const DEFAULT_DENSITY: DensityMode = "comfort";
export const DEFAULT_ROLE: RolePreview = "account";

export interface Preferences { depth: DepthLevel; density: DensityMode; role: RolePreview }
export const DEFAULT_PREFERENCES: Preferences = { depth: DEFAULT_DEPTH, density: DEFAULT_DENSITY, role: DEFAULT_ROLE };

// ---- Routing ----------------------------------------------------------------

const HASH_ALIASES: Record<string, WorkspaceDestination> = { workspace: "home", simulations: "lab" };

export function resolveDestinationFromHash(hash: string): WorkspaceDestination {
  const key = hash.replace(/^#/, "").trim().toLowerCase();
  if ((WORKSPACE_DESTINATIONS as readonly string[]).includes(key)) return key as WorkspaceDestination;
  return HASH_ALIASES[key] ?? "home";
}

export function buildTabletopHref({
  preset,
  seats,
  depth,
  mode,
  walkthroughs,
}: {
  preset: string;
  seats?: number;
  depth?: DepthLevel;
  mode?: string;
  walkthroughs?: boolean;
}): string {
  const params = new URLSearchParams({ preset });
  if (seats !== undefined) params.set("seats", String(seats));
  params.set("depth", String(depth ?? DEFAULT_DEPTH));
  if (mode) params.set("mode", mode);
  if (walkthroughs) params.set("walkthroughs", "1");
  return `tabletop/?${params.toString()}`;
}

// ---- Preferences storage ----------------------------------------------------

export interface PreferenceStorage { load(): Preferences; save(preferences: Preferences): void }
export type StorageLike = Pick<Storage, "getItem" | "setItem">;
export const PREFERENCES_KEY = "decklab.workspace.preferences.v1";

export function normalizePreferences(value: unknown): Preferences {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    depth: (DEPTH_LEVELS as readonly unknown[]).includes(v.depth) ? (v.depth as DepthLevel) : DEFAULT_DEPTH,
    density: (DENSITY_MODES as readonly unknown[]).includes(v.density) ? (v.density as DensityMode) : DEFAULT_DENSITY,
    role: (ROLE_PREVIEWS as readonly unknown[]).includes(v.role) ? (v.role as RolePreview) : DEFAULT_ROLE,
  };
}

export function createBrowserPreferenceStorage(storage: StorageLike | null | undefined): PreferenceStorage {
  return {
    load() {
      try {
        const raw = storage?.getItem(PREFERENCES_KEY);
        if (!raw) return { ...DEFAULT_PREFERENCES };
        return normalizePreferences(JSON.parse(raw));
      } catch {
        return { ...DEFAULT_PREFERENCES };
      }
    },
    save(preferences) {
      try {
        storage?.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
      } catch {
        // Storage may be blocked or full; preferences stay in memory for this session.
      }
    },
  };
}

/** Safe lookup of window.localStorage, which can itself throw when blocked. */
export function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

// ---- Status pills -----------------------------------------------------------

export interface StatusPill { label: string; icon: string; meaning: string }
export const STATUS_PILL_CATALOG: readonly StatusPill[] = [
  { label: "In development", icon: "◐", meaning: "This workspace is a work in progress; behavior may change." },
  { label: "Local autosave", icon: "▣", meaning: "Changes are saved in this browser only." },
  { label: "Sample data", icon: "◇", meaning: "Representative figures, not from a real run." },
  { label: "Imported report", icon: "⇪", meaning: "Opened from a file on this device; reloading clears it." },
  { label: "Planned multiplayer", icon: "◌", meaning: "Not built yet. Shown so you know where it will live." },
  { label: "Standard · Forge fixture", icon: "⚑", meaning: "A bundled Standard deck used by the Forge simulator." },
  { label: "House-rule deck", icon: "⚖", meaning: "Deck construction departs from official format rules." },
  { label: "Blocking", icon: "⊘", meaning: "Something must be fixed before you can continue." },
];
export const STATUS_PILL_LABELS: readonly string[] = STATUS_PILL_CATALOG.map((pill) => pill.label);

// ---- Disclosure registry ----------------------------------------------------

export interface WorkspaceRegion {
  id: string;
  destination: WorkspaceDestination;
  minDepth: DepthLevel;
  essential: boolean;
  blocking: boolean;
}
const region = (id: string, destination: WorkspaceDestination, minDepth: DepthLevel, essential = false, blocking = false): WorkspaceRegion => ({ id, destination, minDepth, essential, blocking });

export const WORKSPACE_REGIONS: readonly WorkspaceRegion[] = [
  region("home.launch", "home", 1, true),
  region("home.saved-games", "home", 1),
  region("home.decks", "home", 1, true),
  region("home.deep-control", "home", 1),
  region("home.analysis", "home", 2),
  region("home.diagnostics", "home", 3),
  region("decks.import", "decks", 1, true),
  region("decks.readiness-blockers", "decks", 1, true, true),
  region("decks.printings", "decks", 2),
  region("decks.raw-lines", "decks", 3),
  region("import.paste", "import", 1, true),
  region("import.readiness-blockers", "import", 1, true, true),
  region("import.printings", "import", 2),
  region("games.planned", "games", 1, true),
  region("games.seat-notes", "games", 2),
  region("games.engine-notes", "games", 3),
  region("lab.summary", "lab", 1, true),
  region("lab.report-error", "lab", 1, true, true),
  region("lab.warnings-banner", "lab", 1, true),
  region("lab.games", "lab", 1, true),
  region("lab.queue-preview", "lab", 1),
  region("lab.matchups", "lab", 2),
  region("lab.evidence", "lab", 2),
  region("lab.warning-filter", "lab", 2),
  region("lab.cli", "lab", 3),
  region("lab.wilson-ci", "lab", 3),
  region("lab.telemetry-details", "lab", 3),
  region("system.preferences", "system", 1, true),
  region("system.legend", "system", 1, true),
  region("system.credits", "system", 1),
  region("system.depth-explainer", "system", 2),
];

export function isRegionVisible(regionOrId: WorkspaceRegion | string, depth: DepthLevel): boolean {
  const found = typeof regionOrId === "string" ? WORKSPACE_REGIONS.find((r) => r.id === regionOrId) : regionOrId;
  if (!found) return false;
  return found.blocking || found.minDepth <= depth;
}

export function validateDisclosureRegistry(regions: readonly WorkspaceRegion[] = WORKSPACE_REGIONS): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const r of regions) {
    if (seen.has(r.id)) problems.push(`duplicate region "${r.id}"`);
    seen.add(r.id);
    if (!(DEPTH_LEVELS as readonly number[]).includes(r.minDepth)) problems.push(`region "${r.id}" has invalid minDepth`);
    if (r.essential && r.minDepth === 3) problems.push(`essential region "${r.id}" is restricted to Instrument depth`);
    if (r.blocking && r.minDepth !== 1) problems.push(`blocking region "${r.id}" must be visible at Calm depth`);
  }
  for (const destination of WORKSPACE_DESTINATIONS) {
    if (!regions.some((r) => r.destination === destination && r.minDepth === 1)) problems.push(`destination "${destination}" has no region visible at Calm depth`);
  }
  return problems;
}

// ---- State ------------------------------------------------------------------

export interface WorkspaceState extends Preferences { destination: WorkspaceDestination }
export interface WorkspaceDeps { storage: PreferenceStorage }
export type WorkspaceAction =
  | { type: "hashChanged"; hash: string }
  | { type: "setDepth"; depth: DepthLevel }
  | { type: "setDensity"; density: DensityMode }
  | { type: "setRole"; role: RolePreview };

export function initialWorkspace(deps: WorkspaceDeps & { hash?: string }): WorkspaceState {
  return { destination: resolveDestinationFromHash(deps.hash ?? ""), ...deps.storage.load() };
}

export function reduceWorkspace(state: WorkspaceState, action: WorkspaceAction, deps: WorkspaceDeps): WorkspaceState {
  let next: WorkspaceState;
  switch (action.type) {
    case "hashChanged": {
      const destination = resolveDestinationFromHash(action.hash);
      return destination === state.destination ? state : { ...state, destination };
    }
    case "setDepth":
      next = (DEPTH_LEVELS as readonly unknown[]).includes(action.depth) ? { ...state, depth: action.depth } : state;
      break;
    case "setDensity":
      next = (DENSITY_MODES as readonly unknown[]).includes(action.density) ? { ...state, density: action.density } : state;
      break;
    case "setRole":
      next = (ROLE_PREVIEWS as readonly unknown[]).includes(action.role) ? { ...state, role: action.role } : state;
      break;
  }
  if (next === state) return state;
  deps.storage.save({ depth: next.depth, density: next.density, role: next.role });
  return next;
}

export interface WorkspaceView {
  destination: WorkspaceDestination;
  title: string;
  breadcrumb: string;
  documentTitle: string;
  depthName: string;
  roleLabel: string;
  visibleRegionIds: readonly string[];
  statusPills: readonly StatusPill[];
  persistentPill: StatusPill;
  tabletopHref: string;
}

export function selectWorkspaceView(state: WorkspaceState, _deps?: WorkspaceDeps): WorkspaceView {
  const title = DESTINATION_LABELS[state.destination];
  return {
    destination: state.destination,
    title,
    breadcrumb: `Workspace / ${title}`,
    documentTitle: `DeckLab · ${title}`,
    depthName: DEPTH_NAMES[state.depth],
    roleLabel: ROLE_LABELS[state.role],
    visibleRegionIds: WORKSPACE_REGIONS.filter((r) => r.destination === state.destination && isRegionVisible(r, state.depth)).map((r) => r.id),
    statusPills: STATUS_PILL_CATALOG,
    persistentPill: STATUS_PILL_CATALOG[0],
    tabletopHref: buildTabletopHref({ preset: "commander", depth: state.depth }),
  };
}
