// Shared table contract. The engine is pure and deterministic: one GameState, one
// apply() entry point, and per-seat views that never contain hidden information.
import type { CardFace, Color, ManaKind, RelatedToken } from "../cards/types.ts";

export type Seat = number; // 0..5, original circle order
/** In `revealedTo`: shown to the whole room, spectators included. */
export const EVERYONE: Seat = -1;
export type CardId = string; // opaque and random; replaced whenever a card enters a library
export type Zone = "library" | "hand" | "battlefield" | "graveyard" | "exile" | "command" | "stack";
export type PresetId = "duel" | "ffa" | "2hg" | "3hg" | "pinnacle";
export type Phase = "untap" | "upkeep" | "draw" | "main1" | "combat" | "main2" | "end";
export const PHASES: readonly Phase[] = ["untap", "upkeep", "draw", "main1", "combat", "main2", "end"];
export type CombatStep = "attackers" | "blockers" | "damage";
export type ManaPool = Record<ManaKind, number>;

/** Printed characteristics. Immutable and shared by all copies. */
export interface CardDef {
  readonly id: string; // printing id
  readonly oracleId: string;
  readonly name: string;
  readonly layout: string;
  readonly faces: readonly CardFace[];
  readonly cmc: number;
  readonly colors: readonly Color[];
  readonly colorIdentity: readonly Color[];
  readonly producedMana: readonly ManaKind[];
  readonly keywords: readonly string[];
  readonly tokens: readonly RelatedToken[];
}

export interface GameCard {
  readonly id: CardId;
  readonly defId: string;
  owner: Seat;
  controller: Seat;
  zone: Zone;
  face: number; // index into def.faces
  faceDown: boolean;
  tapped: boolean;
  counters: Record<string, number>;
  damage: number;
  /** Turn number it came under this controller; drives summoning sickness. */
  sinceTurn: number;
  attachedTo: CardId | null;
  isCommander: boolean;
  isToken: boolean;
  /** Times this commander was cast from the command zone (tax = 2x). */
  commanderCasts: number;
  attacking: AttackTarget | null;
  blocking: CardId | null;
  /** Attacker that was blocked; stays true if its blockers leave. */
  blocked?: boolean;
  /** Manual P/T modifier until cleared, e.g. a pump spell. Cleared at end of turn. */
  pumpP: number;
  pumpT: number;
  /** Seats that may see this card although it is in a hidden zone or face down; EVERYONE when shown to the whole room. */
  revealedTo: Seat[];
  phasedOut: boolean;
  note: string;
  /** Sort key inside its zone / battlefield row. */
  order: number;
}

export type AttackTarget = { readonly kind: "seat"; readonly seat: Seat } | { readonly kind: "card"; readonly id: CardId };
export type TargetRef = { readonly kind: "card"; readonly id: CardId } | { readonly kind: "seat"; readonly seat: Seat } | { readonly kind: "stack"; readonly id: string };

export interface StackItem {
  readonly id: string;
  readonly kind: "spell" | "ability";
  readonly controller: Seat;
  /** Spell: the card on the stack. Ability: its source. */
  readonly cardId: CardId | null;
  readonly text: string;
  targets: TargetRef[];
  /** Value chosen for X. */
  readonly x?: number;
  /** Spell: where it was cast from. */
  readonly from?: Zone;
  /** Ability: what its source was, in case it left. */
  readonly defId?: string;
  readonly face?: number;
  /** Seats that asked the table to wait before this resolves. */
  holds: Seat[];
  /** Seats that said they have no response. */
  oks: Seat[];
}

export interface PlayerState {
  readonly seat: Seat;
  name: string;
  kind: "human" | "bot";
  team: number | null;
  deckName: string;
  houseRule: boolean;
  /** For giant presets this mirrors the shared team total. */
  life: number;
  poison: number;
  counters: Record<string, number>; // energy, experience...
  mana: ManaPool;
  /** Combat damage taken, by commander card key "<ownerSeat>:<commander name>". */
  commanderDamage: Record<string, number>;
  landsPlayed: number;
  mulligans: number;
  kept: boolean;
  eliminated: boolean;
  /** Tried to draw from an empty library. */
  drewEmpty?: boolean;
  /** Cards still to be removed by "Remove all my cards". */
  cleanupPending: boolean;
  connected: boolean;
  /** Seat this player lets act for them, or null. */
  delegate: Seat | null;
  library: CardId[]; // index 0 = top
  hand: CardId[];
  graveyard: CardId[]; // last = newest
  exile: CardId[];
  command: CardId[];
  battlefield: CardId[];
}

export interface TableRules {
  life: number;
  poison: number;
  commanderDamage: number;
  startingHand: number;
  freeMulligan: boolean;
  /** true: untap, draw and mana payment are done for you. */
  autoSteps: boolean;
  /** "ask": changing another player's cards or life needs their OK. "trust": applies at once, logged. */
  consent: "ask" | "trust";
}

export interface ConsentRequest {
  readonly id: string;
  readonly from: Seat;
  readonly to: Seat;
  readonly summary: string;
  readonly action: Action;
}

export interface LogEntry {
  readonly seq: number;
  readonly seat: Seat | null;
  readonly turn: number;
  readonly text: string;
  readonly kind: "action" | "turn" | "chat" | "notice" | "override";
  /** Null = public. Otherwise only these seats see `text`; everyone else sees `publicText`. */
  readonly visibleTo: Seat[] | null;
  readonly publicText?: string;
  readonly cardId?: CardId;
}

/** The last thing that resolved or land that was played, while its player carries out the effects by hand. */
export interface ResolvedItem {
  readonly seat: Seat;
  readonly kind: "spell" | "ability" | "land";
  readonly cardId: CardId | null;
  readonly defId: string;
  readonly face: number;
  /** Ability text; empty for spells and lands. */
  readonly text: string;
  readonly targets: readonly TargetRef[];
  readonly x: number;
  /** Actions this player has taken since. */
  done: number;
  /** The table already carried out everything it says. */
  applied?: boolean;
}

export interface GameState {
  readonly schema: 1;
  readonly id: string;
  readonly preset: PresetId;
  rules: TableRules;
  status: "mulligan" | "playing" | "finished";
  /** Bumped on every applied action. */
  revision: number;
  turn: number;
  active: Seat; // giant teams: first seat of the active team
  /** Times around the table, counted from `first`, who took the first turn. Missing in games saved before it was kept. */
  round?: number;
  first?: Seat;
  phase: Phase;
  combatStep: CombatStep | null;
  /** Defending seats that finished declaring blocks. */
  blocksDone: Seat[];
  players: PlayerState[];
  cards: Record<CardId, GameCard>;
  defs: Record<string, CardDef>;
  stack: StackItem[];
  requests: ConsentRequest[];
  log: LogEntry[];
  outcome: { kind: "win" | "draw"; seats: Seat[]; text: string } | null;
  /** Set by the elimination that decided the game; it becomes the outcome once everyone who is out has cleaned up. */
  decided?: GameState["outcome"];
  /** Seat privately searching its library right now, shown to the table. */
  searching: Seat | null;
  organizer: Seat;
  /** Public. Cleared when the phase changes. */
  resolved?: ResolvedItem | null;
  /** Last turn whose draw step was done automatically. */
  drawnTurn?: number;
  rng: number;
}

/** Who performs the action. The caller authenticates the seat. */
export type Action =
  // setup
  | { type: "mulligan" }
  | { type: "keep"; bottom: CardId[] }
  // turn
  | { type: "setPhase"; phase: Phase }
  | { type: "nextPhase" }
  | { type: "endTurn" }
  // casting and playing
  | { type: "playLand"; card: CardId; face?: number }
  | { type: "cast"; card: CardId; face?: number; targets?: TargetRef[]; x?: number; /** skip mana payment */ free?: boolean; faceDown?: boolean }
  | { type: "activate"; card: CardId; text: string; targets?: TargetRef[]; x?: number; /** skip paying the cost written before the colon */ free?: boolean }
  | { type: "resolve"; item: string }
  | { type: "counterItem"; item: string }
  | { type: "respond"; item: string; response: "ok" | "hold" | "release" }
  | { type: "setTargets"; item: string; targets: TargetRef[] }
  // cards
  | { type: "tap"; cards: CardId[]; tapped: boolean }
  | { type: "tapForMana"; card: CardId; color: ManaKind }
  | { type: "untapAll" }
  | { type: "move"; cards: CardId[]; to: Exclude<Zone, "stack">; position?: "top" | "bottom" | number; faceDown?: boolean; tapped?: boolean; /** battlefield only; defaults to actor */ controller?: Seat; /** battlefield only: the side that is up */ face?: number }
  | { type: "reorder"; card: CardId; index: number } // own hand, or own battlefield row
  | { type: "counters"; card: CardId; name: string; delta: number }
  | { type: "damageCard"; card: CardId; amount: number }
  | { type: "pump"; card: CardId; power: number; toughness: number }
  | { type: "attach"; card: CardId; to: CardId | null }
  | { type: "flip"; card: CardId; face?: number; faceDown?: boolean }
  | { type: "phase"; card: CardId; out: boolean }
  | { type: "note"; card: CardId; text: string }
  | { type: "giveControl"; card: CardId; to: Seat }
  | { type: "reveal"; cards: CardId[]; to: Seat[] | "all" }
  | { type: "createToken"; def: CardDef; count: number; tapped?: boolean }
  | { type: "copyCard"; card: CardId; count: number }
  // library
  | { type: "draw"; count: number }
  | { type: "mill"; count: number; seat?: Seat }
  | { type: "shuffle" }
  | { type: "search"; open: boolean }
  /** Look at the top N (scry/surveil/look). Then `arrange` puts them back. */
  | { type: "lookTop"; count: number }
  | { type: "arrange"; top: CardId[]; bottom: CardId[]; graveyard: CardId[]; hand: CardId[] }
  // players
  | { type: "life"; seat: Seat; delta: number }
  | { type: "poison"; seat: Seat; delta: number }
  | { type: "playerCounter"; seat: Seat; name: string; delta: number }
  | { type: "commanderDamage"; seat: Seat; key: string; delta: number }
  | { type: "mana"; color: ManaKind; delta: number }
  | { type: "emptyMana" }
  // combat
  | { type: "declareAttackers"; attacks: { card: CardId; target: AttackTarget }[] }
  | { type: "declareBlockers"; blocks: { blocker: CardId; attacker: CardId }[] } // sent by a defender, marks them done
  | { type: "combatDamage" } // applies previewCombat()
  | { type: "endCombat" }
  // table
  | { type: "random"; kind: "d6" | "d20" | "coin" | "opponent" }
  | { type: "chat"; text: string }
  | { type: "answer"; request: string; accept: boolean }
  | { type: "delegate"; to: Seat | null }
  | { type: "concede" }
  | { type: "eliminate"; seat: Seat; reason: string } // self, or organizer
  | { type: "removeMyCards"; seat?: Seat } // own cleanup, or organizer fallback
  | { type: "declareOutcome"; kind: "win" | "draw"; seats: Seat[] }
  | { type: "reopen" } // undo a declared outcome
  | { type: "setRules"; rules: Partial<TableRules> } // organizer
  | { type: "passOrganizer"; to: Seat };

export type ApplyResult = { readonly ok: true; readonly state: GameState } | { readonly ok: false; readonly error: string };

/* What one seat (or a spectator, seat = null) may know. Safe to send over the network. */

export interface CardView extends Omit<GameCard, "defId" | "revealedTo"> {
  /** Null when the viewer may not know what the card is. */
  readonly defId: string | null;
  readonly revealedTo: Seat[];
}

export interface PlayerView extends Omit<PlayerState, "library" | "hand"> {
  readonly libraryCount: number;
  readonly handCount: number;
  /** Own hand in order; for others only cards this viewer has been shown. */
  readonly hand: CardId[];
  /** Only while this viewer is searching or looking at the top of their own library. */
  readonly library: CardId[] | null;
}

export interface GameView extends Omit<GameState, "players" | "cards" | "log" | "rng" | "requests"> {
  readonly viewer: Seat | null;
  readonly players: PlayerView[];
  /** Every card the viewer can see as an object. Hidden hand/library cards are not listed. */
  readonly cards: Record<CardId, CardView>;
  readonly log: LogEntry[]; // already filtered
  readonly requests: ConsentRequest[]; // from or to the viewer
  readonly canUndo: boolean;
}
