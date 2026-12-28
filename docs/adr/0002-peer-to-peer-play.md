# ADR 0002: The organizer's browser runs each game

Status: accepted.

## Context

Friends need private games for two to six players, with guests, hidden hands and games that can be resumed. DeckLab is a static site on GitHub Pages and has no server.

## Decision

The organizer's browser holds the game and is the only authority. Players connect to it over WebRTC through PeerJS, whose public broker is used only to introduce the browsers. Players send actions; the host checks and applies them, and sends each seat its own view with hidden cards removed.

Seats are recovered with a secret link. Rooms and saved games store only hashes of those secrets. The host saves after every change and can hand the game to another player, who must accept.

The engine in `src/game` knows nothing about networking, so the same code runs the table, the bots and the test games, and a server could host it later.

## Consequences

- No running costs, accounts or stored user data.
- Players' network addresses are visible to each other. The app says so before a game starts.
- Networks that block direct connections can't join without a relay server.
- If the organizer disappears without handing over or exporting, that game is lost.
- The organizer could inspect hidden cards in their own browser. This is acceptable among friends, not for competitive play.
- Everyone at a table must run the same protocol version; a mismatch asks them to reload.
