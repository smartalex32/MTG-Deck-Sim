// What one seat may know. The view lists what is allowed, so a new field on
// GameState stays private until it is added here.
import { teammatesOf } from "./presets.ts";
import { seesFace, shownTo } from "./table.ts";
import type { CardId, CardView, GameCard, GameState, GameView, LogEntry, PlayerView, Seat } from "./types.ts";

/** The viewer as a player: spectators and eliminated players only get public information. */
function participant(state: GameState, seat: Seat | null): Seat | null {
  return seat !== null && state.players[seat] && !state.players[seat].eliminated ? seat : null;
}

export function viewFor(state: GameState, seat: Seat | null, { canUndo = false, thisTurn = false }: { canUndo?: boolean; thisTurn?: boolean } = {}): GameView {
  const me = participant(state, seat);
  const partners = me === null ? [] : teammatesOf(state, me).filter((other) => !state.players[other].eliminated);
  const searched = me !== null && state.searching === me ? state.searchOf ?? me : null;
  const cards: Record<CardId, CardView> = {};
  const defs: GameView["defs"] = {};

  const commandZoneCasts = state.players.map(() => 0);
  const list = (card: GameCard, identified: boolean) => {
    if (card.isCommander) commandZoneCasts[card.owner] += card.commanderCasts;
    if (identified) defs[card.defId] = state.defs[card.defId];
    if (identified && (card.revealedTo.length === 0 || card.owner === me)) cards[card.id] = card;
    else {
      // Who else was shown the card is private, and so is everything that hints at its identity.
      const revealedTo = shownTo(card, me) && me !== null ? [me] : [];
      cards[card.id] = identified ? { ...card, revealedTo } : { ...card, revealedTo, defId: null, face: 0, isCommander: false, commanderCasts: 0 };
    }
  };

  const players = state.players.map((player): PlayerView => {
    const { library, hand } = player;
    const inspecting = state.waiting?.find((item) => item.how === "inspect" && item.seat === me && item.player === player.seat);
    const seesHand = player.seat === me || partners.includes(player.seat);
    const visibleHand = seesHand ? hand : hand.filter((id) => inspecting?.privateHand?.includes(id) || shownTo(state.cards[id], me));
    if (!seesHand) for (const id of hand) {
      const card = state.cards[id];
      if (card.isCommander && !visibleHand.includes(id)) commandZoneCasts[card.owner] += card.commanderCasts;
    }
    for (const id of visibleHand) list(state.cards[id], true);
    for (const id of player.battlefield) {
      const card = state.cards[id];
      list(card, seesFace(card, me));
    }
    for (const id of player.graveyard) list(state.cards[id], true);
    for (const id of player.command) list(state.cards[id], true);
    for (const id of player.exile) list(state.cards[id], seesFace(state.cards[id], me));

    let ownLibrary: CardId[] | null = null;
    if (player.seat === searched) {
      // Alphabetical, also in `cards` and `defs`: looking through a library must not teach its order.
      ownLibrary = library.map((id) => ({ id, key: sortKey(state, id) })).sort((a, b) => a.key.localeCompare(b.key)).map(({ id }) => id);
      for (const id of ownLibrary) list(state.cards[id], true);
    } else {
      const seen: CardId[] = [];
      for (const id of library) {
        const card = state.cards[id];
        if (card.revealedTo.length && shownTo(card, me)) seen.push(id);
        else if (card.isCommander) commandZoneCasts[card.owner] += card.commanderCasts;
      }
      if (player.seat === me && seen.length > 0) ownLibrary = [...seen];
      for (const id of seen.sort()) list(state.cards[id], true);
    }
    return { ...player, libraryCount: library.length, handCount: hand.length, hand: visibleHand, library: ownLibrary };
  });
  for (const item of state.stack) {
    const card = item.kind === "spell" && item.cardId ? state.cards[item.cardId] : undefined;
    if (card) list(card, seesFace(card, me));
    if (item.defId) defs[item.defId] = state.defs[item.defId];
  }
  for (const item of state.waiting ?? []) defs[item.defId] = state.defs[item.defId];
  if (state.resolved) defs[state.resolved.defId] = state.defs[state.resolved.defId];

  // Bots only consult this turn's actions. Older entries can include
  // private information too, so filter the same way for either view.
  let start = 0;
  if (thisTurn) {
    start = state.log.length;
    while (start && state.log[start - 1].turn === state.turn) start--;
  }
  const log = (start ? state.log.slice(start) : state.log).map((entry) => filterEntry(entry, me));
  return {
    schema: state.schema, id: state.id, preset: state.preset, rules: state.rules, status: state.status, revision: state.revision, turn: state.turn, round: state.round, first: state.first,
    active: state.active, phase: state.phase, combatStep: state.combatStep, blocksDone: state.blocksDone, defs, stack: state.stack, outcome: state.outcome, decided: state.decided,
    searching: state.searching, searchOf: state.searchOf, organizer: state.organizer, resolved: state.resolved, drawnTurn: state.drawnTurn,
    extraTurns: state.extraTurns, resumeAfter: state.resumeAfter,
    waiting: state.waiting?.map((item) => {
      if (!item.privateHand || item.seat === me) return item;
      const { privateHand: _, ...publicItem } = item;
      return publicItem;
    }), handled: state.handled, delayed: state.delayed, permits: state.permits, fromGrave: state.fromGrave,
    viewer: seat, commandZoneCasts, players, cards, log, canUndo,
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
