# Commander deck workspace and private tabletop

Terms for creating decks and playing private Magic games with friends.

## Language

**Deck library**:
A player's saved decks on their device, available for editing and choosing for a game.
_Avoid_: Collection, which could imply ownership of physical cards.

**Deck draft**:
An editable work-in-progress deck that may contain unresolved import entries or construction warnings.

**Deck revision**:
A restorable historical version of a saved deck.

**Game deck copy**:
The fixed starting list, commanders, quantities and printing choices captured when a player becomes ready for a game. Later deck-library edits do not alter it; actions during play change game state rather than the saved starting list.
_Avoid_: Live deck link, which would imply that library edits change an existing game.

**Card printing**:
A particular published edition and presentation of a card, including its artwork. Different copies of the same card in a deck may use different printings without becoming different cards for deck construction.

**House-rule deck**:
A deck that departs from the default Commander construction rules for private play.

**Guest**:
A player who joins a private game by invitation, with a deck from their own library or a pasted decklist.

**Organizer**:
The participant responsible for managing admission to a private game and applying logged public-state corrections or fallback elimination cleanup when necessary. The organizer's browser also runs the game. This role can pass to another participant and grants no special access to hidden cards or another player's seat.

**Game invitation**:
A shareable invitation to join a private game's lobby and claim an available seat before play begins. It does not recover or transfer an occupied seat.
_Avoid_: Rejoin link, which recovers an existing participant's seat.

**Seat recovery link**:
A private rejoin link that lets a guest recover their existing seat, including on another device.
_Avoid_: Game invitation, which is shared with people joining the lobby.

**Spectator**:
An invited observer or eliminated player who has completed elimination cleanup and can watch public game information without ordinary game-editing controls. Spectators have no special access to hands or unrevealed cards.

**Delegated control**:
Explicit permission for another player to act on a player's behalf. This does not change the game's card ownership or controller relationships.

**Game**:
A private shared tabletop session for a group of players using an agreed variant.
_Avoid_: Simulation, which refers to automated play rather than this session.

**Bot**:
A computer player that can take any seat. Bots follow the same permissions as people and see only what their seat may see.

**Test game**:
An automated game between bots, played to measure decks. **Forge matchup** is the same idea run by the external Forge engine under full rules.

**Seat**:
A player's position at the table; its relationship to other seats matters in variants such as Pinnacle.

**Opponent**:
A player considered an opponent by the chosen variant, rather than every other participant in the game.

**Team battlefield**:
A combined Giant team's board on which attacks and defense concern the team as a group, while every card retains its individual owner and controller. Sharing the board does not let teammates freely spend each other's mana or activate each other's permanents.
_Avoid_: Shared control, which changes who can use a card rather than how the team shares its board.

**Individual elimination**:
A player leaving the game without necessarily defeating their Giant team. The player's remaining teammates can continue after an individual loss such as decking, a card effect, or concession.

**Elimination cleanup**:
The immediate removal of an eliminated player's owned cards from the active game, initiated by that player through a remove-all action. The organizer can perform the cleanup as a logged fallback when the player is unavailable, without gaining access to hidden cards.

**Pinnacle**:
The owner's five-player variant in which each player's two non-neighbor opponents are fixed by the original seating, even after eliminations. A player still in the game qualifies to win when both opponents have been eliminated regardless of cause; the game ends in that player's victory or a draw if multiple players qualify simultaneously.
_Avoid_: Kill credit, which is not required for an opponent's elimination to count.

**Manual resolution**:
Players use the tabletop controls to carry out effects that the table cannot settle or that they choose to handle themselves.

**Saved game**:
A retained game state that the group can return to and resume later.
