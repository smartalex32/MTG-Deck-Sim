# DeckLab

DeckLab is a Magic: The Gathering workspace for building Commander decks and exploring manual play. Players manage decks, review imports, inspect simulation evidence and practice at a local tabletop. **Everything here is In development.**

## Current experience

The **Verdigris Atlas** workspace has six destinations: Home, Decks, Import, Games, Lab and System. A Depth preference (Calm, Inspect, Instrument) controls how much detail shows, and status pills mark what is sample, local, imported or planned.

- **Decks** is a three-pane library and builder. Players paste plain-text Commander lists, review and repair them against an offline fixture catalog, pick per-copy **Card printing**s (or **Guest** default art), see **House-rule deck** notices and capture an immutable **Game deck copy**. Local **Deck revision**s keep history on this device, and client-side **Deck insights** summarize the list. Pinned Standard Forge fixtures sit alongside.
- **Games** shows a **Planned multiplayer** private-game lobby and a Saved games preview. They are a design shell: there is no networking, server persistence or accounts.
- **Lab** shows sample analysis or an imported local Forge `report.json`. Imported results carry provenance (schema, seeds, deck pins) and say what the report cannot answer. Queued runs are a preview; Forge still runs only through the CLI.
- **Tabletop** is a manual Commander table with eight modes: board, team, Pinnacle, Stack, Tutor, graveyard/exile fan, commander damage and elimination. Desktop shows the battlefield, hand and rail together. Phones use a companion bar with Stack, Card and Counters sheets.

Commander **Deck draft**s and Deck revisions use a local fixture catalog and device storage. The tabletop runs in one browser tab and resets on reload. Released multiplayer, server persistence, account services, live card-catalog sync and automated rules resolution are future work; the tabletop never decides legality.
