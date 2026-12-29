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
  /** Until end of turn: it has no abilities and this base size, "0/2". */
  blank?: string;
  /** Until end of turn: keywords it was given. */
  gains?: string[];
  /** Came back as an enchantment that is no creature, like Enduring Tenacity. */
  uncreature?: boolean;
  /** The card exiled with it, for Chrome Mox. */
  linked?: CardId;
  /** Cards to return when this permanent leaves play. */
  returns?: CardId[];
  /** Control of the enchanted permanent before this Aura took it. */
  previousController?: Seat;
  /** Creature type chosen as this permanent entered. */
  chosenType?: string;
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
  readonly kicked?: boolean;
  readonly bargained?: boolean;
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
  /** Colorless mana due at the beginning of this player's next main phase. */
  nextMainMana?: number;
  /** Combat damage taken, by commander card key "<ownerSeat>:<commander name>". */
  commanderDamage: Record<string, number>;
  landsPlayed: number;
  mulligans: number;
  kept: boolean;
  eliminated: boolean;
  /** Life lost and gained and cards drawn this turn, for cards that ask. */
  lostLife?: number;
  gainedLife?: number;
  drewCards?: number;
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
  /** For a triggered ability: who "that player" is and how much "that much" is. */
  readonly player?: Seat;
  readonly amount?: number;
  readonly kicked?: boolean;
  readonly bargained?: boolean;
  /** Actions this player has taken since. */
  done: number;
  /** The table already carried out everything it says. */
  applied?: boolean;
}

/** What an ability can wait for besides steps, attacks and cards entering or leaving. */
export type EventKind = "draws" | "gains" | "loses" | "discards" | "buried" | "sacrifices" | "damages" | "cast" | "enters" | "dies" | "leaves" | "landfall" | "leavesGrave" | "playExile";

/** Something that just happened, for the abilities that watch for it. */
export interface GameEvent {
  readonly kind: EventKind;
  /** Who drew, lost life, was hit, or whose card it was. */
  readonly seat: Seat;
  /** Life or damage each time. */
  readonly amount: number;
  readonly times: number;
  /** The card it happened to, or the source of the damage, as it was then. */
  readonly card?: GameCard;
  readonly from?: Zone;
  /** buried: it was a creature with its abilities until then. */
  readonly died?: boolean;
  /** draws: cards this player had drawn this turn before, and whether the first is the regular one of their draw step. */
  readonly before?: number;
  readonly regular?: boolean;
}

/**
 * What a "choose" question is about, and what no means:
 * creatureType: name a type for this permanent. returnLand: pick one of your lands to return to hand.
 * payLife: pay `count` life or it stays tapped. discardFor, sacrificeFor: give up `what` or it goes to the graveyard.
 * imprint: exile `what` from hand with it. begin: start the game with it by exiling a card.
 * offer: sacrifice `what`; then each opponent gets a "match": a permanent of a shared type, or `amount` life and a card for `player`.
 * revive: creature cards with different mana values up to `amount`. regrow: `what` from the graveyard to hand.
 * free: one of the opponents' cards with a void counter. castFound: cast `subject` for nothing, or put it into hand.
 * retarget: a new target for the spell `subject`. seek: cards from the library of `player`, to go to `to`.
 */
export type ChoiceKind = "returnLand" | "creatureType" | "payLife" | "discardFor" | "sacrificeFor" | "imprint" | "begin" | "offer" | "match" | "revive" | "regrow" | "free" | "castFound" | "retarget" | "seek" | "counterTax" | "inspect" | "showHand" | "attacking";

/** A card someone may play although it is not in their hand. */
export interface Permit {
  readonly seat: Seat;
  readonly card: CardId;
  readonly free?: boolean;
  /** Mana of any type pays for it. */
  readonly anyMana?: boolean;
  /** Becomes a turn number at the start of this seat's next turn. */
  readonly untilNextTurn?: boolean;
  /** Last turn it counts; missing = for as long as the card stays in exile. */
  readonly turn?: number;
}

/** Something a player still has to choose: how a triggered ability goes, or what to give up. Public. */
export interface Waiting {
  readonly id: string;
  /** Who chooses. */
  readonly seat: Seat;
  /**
   * trigger: use the ability, on something or not at all. discard, sacrifice: `count` cards.
   * punish: lose `count` life unless they sacrifice a nonland permanent or discard a card.
   */
  readonly kind: "trigger" | "discard" | "sacrifice" | "punish" | "choose";
  /** choose: which question it is. */
  readonly how?: ChoiceKind;
  /** seek: where the cards go. "cast": exiled, and cast for nothing when the spell was bargained. */
  readonly to?: "top" | "cast" | "exile" | "hand" | "battlefield" | "tapped" | "graveyard";
  readonly bargained?: boolean;
  /** The card that asks. */
  readonly cardId: CardId | null;
  readonly defId: string;
  readonly face: number;
  readonly text: string;
  readonly player?: Seat;
  readonly amount?: number;
  /** The card that was discarded, sacrificed... */
  readonly subject?: CardId;
  readonly count?: number;
  /** sacrifice: what kind of permanent, "creature". */
  readonly what?: string;
  times: number;
  /** A search that may be declined without shuffling. */
  readonly optional?: boolean;
  /** Snapshot for a private hand choice. Removed from public views. */
  readonly privateHand?: readonly CardId[];
  /** The event itself could not be verified. */
  readonly unsure?: boolean;
  /** Bullets already chosen, of "choose any number". */
  used?: number[];
}

/** Cards in exile that come back to hand at an end step, as for Necropotence and Memory Jar. */
export interface Delayed {
  /** Whose end step; null: the next one. */
  readonly seat: Seat | null;
  readonly cards: readonly { readonly id: CardId; readonly to: Seat }[];
  /** These players discard their hands first. */
  readonly discard: readonly Seat[];
  readonly name: string;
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
  /** Whose library that is, when it is not their own. */
  searchOf?: Seat;
  organizer: Seat;
  /** Public. Cleared when the phase changes. */
  resolved?: ResolvedItem | null;
  /** Last turn whose draw step was done automatically. */
  drawnTurn?: number;
  /** Happened during this action and not looked at yet. Never kept between actions. */
  events?: GameEvent[];
  waiting?: Waiting[];
  /** Beginning-of-step abilities the table already carried out this turn. */
  handled?: string[];
  /** Seats that took the regular draw of this draw step. */
  drew?: Seat[];
  delayed?: Delayed[];
  permits?: Permit[];
  /** Most recently granted turn first. Resume normal order from the last regular turn. */
  extraTurns?: Seat[];
  resumeAfter?: Seat;
  /** Seats that may play from their graveyard this turn, and whose cards are exiled instead of going there. */
  fromGrave?: Seat[];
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
  | { type: "cast"; card: CardId; face?: number; targets?: TargetRef[]; x?: number; /** skip mana payment */ free?: boolean; kicked?: boolean; faceDown?: boolean; /** sacrificed for bargain */ bargain?: CardId; paymentCard?: CardId; payLife?: boolean }
  | { type: "activate"; card: CardId; text: string; targets?: TargetRef[]; x?: number; /** skip paying the cost written before the colon */ free?: boolean }
  | { type: "resolve"; item: string }
  | { type: "counterItem"; item: string; tax?: number; nextMainMana?: boolean }
  | { type: "respond"; item: string; response: "ok" | "hold" | "release" }
  | { type: "setTargets"; item: string; targets: TargetRef[] }
  // cards
  | { type: "tap"; cards: CardId[]; tapped: boolean }
  | { type: "tapForMana"; card: CardId; color: ManaKind }
  | { type: "untapAll" }
  | { type: "move"; cards: CardId[]; to: Exclude<Zone, "stack">; position?: "top" | "bottom" | number; faceDown?: boolean; tapped?: boolean; /** battlefield only; defaults to actor */ controller?: Seat; /** battlefield only: the side that is up */ face?: number; /** to the graveyard as a sacrifice */ sacrifice?: boolean; until?: CardId; basicSearch?: "tapped" | "battlefield" }
  | { type: "reorder"; card: CardId; index: number } // own hand, or own battlefield row
  | { type: "counters"; card: CardId; name: string; delta: number }
  | { type: "damageCard"; card: CardId; amount: number }
  | { type: "pump"; card: CardId; power: number; toughness: number }
  /** Until end of turn: creatures of this player lose all abilities and get a base size. */
  | { type: "blank"; seat: Seat; power: number; toughness: number }
  | { type: "grant"; cards: CardId[]; keywords: string[] }
  | { type: "attach"; card: CardId; to: CardId | null }
  | { type: "flip"; card: CardId; face?: number; faceDown?: boolean }
  | { type: "phase"; card: CardId; out: boolean }
  | { type: "note"; card: CardId; text: string }
  | { type: "giveControl"; card: CardId; to: Seat; aura?: CardId }
  | { type: "reveal"; cards: CardId[]; to: Seat[] | "all" }
  | { type: "createToken"; seat?: Seat; def: CardDef; count: number; tapped?: boolean }
  | { type: "copyCard"; card: CardId; count: number }
  // library
  | { type: "draw"; count: number; seat?: Seat }
  | { type: "mill"; count: number; seat?: Seat }
  /** Gives up the whole hand and draws as many cards, minus `less`. */
  | { type: "redraw"; seat: Seat; how: "discard" | "bottom"; less: number }
  /** Exiles cards face down until an end step: their own next one, or simply the next. `discard`: the hand goes first. */
  | { type: "setAside"; seat: Seat; from: "top" | "hand"; count: number; until: "own" | "next"; discard?: boolean }
  | { type: "exileGraveyard"; seat: Seat }
  /** Asks a player to choose cards to give up. */
  | { type: "demand"; seat: Seat; kind: "discard" | "sacrifice" | "punish"; count: number; what?: string; times?: number }
  /** Answers something that waits for this player. `modes`: the bullets chosen. */
  | { type: "answerTrigger"; id: string; creatureType?: string; targets?: TargetRef[]; modes?: number[]; skip?: boolean }
  | { type: "shuffle" }
  | { type: "search"; open: boolean; /** another library, when a card lets you */ of?: Seat }
  /** Look at the top N (scry/surveil/look). Then `arrange` puts them back. */
  | { type: "exileTop"; count: number; untilNextTurn: boolean }
  | { type: "extraLand" }
  | { type: "lookTop"; count: number }
  | { type: "arrange"; top: CardId[]; bottom: CardId[]; graveyard: CardId[]; hand: CardId[] }
  // players
  | { type: "life"; seat: Seat; delta: number; /** separate gains or losses of this much */ times?: number }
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
  /** Only while this viewer is searching it, or looking at the top of their own. */
  readonly library: CardId[] | null;
}

export interface GameView extends Omit<GameState, "players" | "cards" | "log" | "rng" | "requests" | "events" | "drew"> {
  /** Public totals, even while a commander is in a hidden zone. */
  readonly commandZoneCasts?: readonly number[];
  readonly viewer: Seat | null;
  readonly players: PlayerView[];
  /** Every card the viewer can see as an object. Hidden hand/library cards are not listed. */
  readonly cards: Record<CardId, CardView>;
  readonly log: LogEntry[]; // already filtered
  readonly requests: ConsentRequest[]; // from or to the viewer
  readonly canUndo: boolean;
}
