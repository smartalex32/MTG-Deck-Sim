// What one seat may know. The view lists what is allowed, so a new field on
// GameState stays private until it is added here.
import { teammatesOf } from "./presets.ts";
import type { CardId, CardView, GameCard, GameState, GameView, LogEntry, PlayerView, Seat } from "./types.ts";

/** The viewer as a player: spectators and eliminated players only get public information. */
function participant(state: GameState, seat: Seat | null): Seat | null {
  return seat !== null && state.players[seat] && !state.players[seat].eliminated ? seat : null;
}

export function viewFor(state: GameState, seat: Seat | null, { canUndo = false }: { canUndo?: boolean } = {}): GameView {
  const me = participant(state, seat);
  const partners = me === null ? [] : teammatesOf(state, me).filter((other) => !state.players[other].eliminated);
  const searching = me !== null && state.searching === me;
  const cards: Record<CardId, CardView> = {};
  const defs: GameView["defs"] = {};

  const shown = (card: GameCard) => (me !== null && card.revealedTo.includes(me)) || (card.revealedTo.length > 0 && card.revealedTo.length === state.players.length);
  const list = (card: GameCard, identified: boolean) => {
    if (identified) defs[card.defId] = state.defs[card.defId];
    if (identified && (card.revealedTo.length === 0 || card.owner === me)) cards[card.id] = card;
    else {
      // Who else was shown the card is private, and so is everything that hints at its identity.
      const revealedTo = shown(card) && me !== null ? [me] : [];
      cards[card.id] = identified ? { ...card, revealedTo } : { ...card, revealedTo, defId: null, face: 0, isCommander: false, commanderCasts: 0 };
    }
  };

  const players = state.players.map((player): PlayerView => {
    const { library, hand, ...open } = player;
    const seesHand = player.seat === me || partners.includes(player.seat);
    const visibleHand = seesHand ? hand : hand.filter((id) => shown(state.cards[id]));
    for (const id of visibleHand) list(state.cards[id], true);
    for (const id of player.battlefield) {
      const card = state.cards[id];
      list(card, !card.faceDown || card.controller === me || shown(card));
    }
    for (const id of player.graveyard) list(state.cards[id], true);
    for (const id of player.command) list(state.cards[id], true);
    for (const id of player.exile) list(state.cards[id], !state.cards[id].faceDown || shown(state.cards[id]));

    let ownLibrary: CardId[] | null = null;
    if (player.seat === me && searching) {
      // Alphabetical: looking through a library must not teach its order.
      ownLibrary = [...library].sort((a, b) => sortKey(state, a).localeCompare(sortKey(state, b)));
      for (const id of library) list(state.cards[id], true);
    } else {
      const seen = library.filter((id) => state.cards[id].revealedTo.length > 0 && shown(state.cards[id]));
      for (const id of seen) list(state.cards[id], true);
      if (player.seat === me && seen.length > 0) ownLibrary = seen;
    }
    return { ...open, libraryCount: library.length, handCount: hand.length, hand: visibleHand, library: ownLibrary };
  });
  for (const item of state.stack) {
    const card = item.kind === "spell" && item.cardId ? state.cards[item.cardId] : undefined;
    if (card) list(card, !card.faceDown || card.controller === me || shown(card));
    if (item.defId) defs[item.defId] = state.defs[item.defId];
  }
  if (state.resolved) defs[state.resolved.defId] = state.defs[state.resolved.defId];

  return {
    schema: state.schema, id: state.id, preset: state.preset, rules: state.rules, status: state.status, revision: state.revision, turn: state.turn,
    active: state.active, phase: state.phase, combatStep: state.combatStep, blocksDone: state.blocksDone, defs, stack: state.stack, outcome: state.outcome,
    searching: state.searching, organizer: state.organizer, resolved: state.resolved, drawnTurn: state.drawnTurn,
    viewer: seat, players, cards, log: state.log.map((entry) => filterEntry(entry, me)), canUndo,
    requests: seat === null ? [] : state.requests.filter((r) => r.from === seat || r.to === seat || state.players[r.to].delegate === seat || (seat === state.organizer && !state.players[r.to].connected)),
  };
}

const sortKey = (state: GameState, id: CardId): string => `${state.defs[state.cards[id].defId].name}\u0000${id}`;

function filterEntry(entry: LogEntry, me: Seat | null): LogEntry {
  if (entry.visibleTo === null) return entry;
  if (me !== null && entry.visibleTo.includes(me)) return entry;
  const { seq, seat, turn, kind, publicText = "" } = entry;
  return { seq, seat, turn, kind, text: publicText, visibleTo: null };
}
