# DeckLab design

The workspace and tabletop share Gemini’s Obsidian Felt & Burnished Brass palette. Slate surfaces give card artwork a neutral background. Vellum text, Fraunces headings, and Manrope controls carry the identity across both routes. Brass marks primary actions. Sky identifies keyboard focus and seat scouting. Signs and text accompany semantic color.

## Workspace

The first screen opens a manual Commander sample table with a selected preset. The card fan shows the local card art used at the table. Decks includes Commander pasted-list import, line-by-line review/repair, per-copy **Card printing** selection (or **Guest** default art), **House-rule deck** notices, and immutable **Game deck copy** readiness alongside the two pinned Standard fixtures. Simulations shows sample analysis or an imported local Forge report. Navigation uses a desktop sidebar, tablet header, and compact phone tabs.

## Tabletop

The battlefield leads. Desktop has a table rail, art preview, and pointer shortcuts. Tablet and phone layouts retain seat scouting, Stack, life, phase markers, and manual actions. Card selection reveals actions without relying on hover. The workspace and tabletop have separate URLs. Reloading the tabletop resets the local sample game.

## Assets

Shared tokens and font declarations live in `src/prototypes/decklab-theme.css`. Local [card artwork credits](src/prototypes/tabletop-art/manifest.json) and [counter artwork credits](src/prototypes/tabletop-counter-art/manifest.json) travel with the tabletop. [Fraunces](src/prototypes/decklab-fonts/Fraunces-OFL.txt) and [Manrope](src/prototypes/decklab-fonts/Manrope-OFL.txt) are bundled with their license files.
