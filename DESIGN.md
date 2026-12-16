# DeckLab design

**In development.** The workspace and tabletop share the **Verdigris Atlas** design language, defined once in `src/prototypes/decklab-theme.css`. It replaces the earlier Obsidian Felt & Burnished Brass palette. Fraunces headings and Manrope controls carry the identity across both routes.

## Tokens

Ink-graphite surfaces give card artwork a neutral background: `--i0` canvas, `--i1` mat, `--i2` surface, `--i3` elevated, `--i4` raised, with `--ln`/`--ln2` hairlines. Warm vellum text steps `--t1` (primary), `--t2` (secondary), `--t3` (muted). Semantic roles: verdigris `--v` for primary actions and selection (`--vd` is the ink on it), amber `--l` for caution, coral `--r` for danger or blocking, sky `--s` for keyboard focus and seat scouting, and violet `--p`. Mana colors (`--mW`…`--mC`) identify cards only, never status. Legacy `--accent-brass*` aliases map onto verdigris for older rules.

## Contrast and color

Text meets WCAG AA on every ink surface (muted text is at least 4.84:1). Color never carries meaning alone: each semantic color is paired with a sign and a word (for example ◐ In development, ⊘ Blocking). Sky focus rings are always visible.

## Depth

Depth is a UI preference, not a domain term (see ADR 0001 and `GLOSSARY.md`, which are unchanged). Three levels govern disclosure, with **Inspect** as the default:

- **Calm** — essentials only: the main task and anything that blocks you.
- **Inspect** — adds supporting detail such as breakdowns, evidence and settings.
- **Instrument** — adds raw instrumentation and diagnostics.

Essential and blocking regions are never hidden by Depth; blocking regions show at Calm. Density (Comfort/Compact) and Role preview (Account/Guest) are separate preferences.

## Status pills

The status taxonomy is closed; labels are never invented per screen. Each pill has an icon and a one-line meaning (`STATUS_PILL_CATALOG` in `src/workspace/model.ts`): ◐ In development, ▣ Local autosave, ◇ Sample data, ⇪ Imported report, ◌ Planned multiplayer, ⚑ Standard · Forge fixture, ⚖ House-rule deck, ⊘ Blocking. Together they separate representative data, local saves, imported evidence and unbuilt features.

## Workspace

Destinations are Home, Decks, Import, Games, Lab and System, reached from a desktop sidebar, tablet header or compact phone tabs, plus a command palette. One header row carries the page title, search (⌘K) and the Depth dial; there is no breadcrumb or footer, and a Guest preview pill appears only when that role is active. Home is four panels: Start a table, Saved games, Deck drafts and Playtest analysis. Decks is a three-pane library, builder and **Deck insights** rail with local **Deck revision**s and a printing picker; Import replaces those panes while it is open. Games is a private lobby (setup, seating, seats & readiness, invitation, recovery) with Mobile guest and Saved games tabs. Lab frames Forge simulation with sample or imported-report provenance. System explains Depth.

## Layout

On desktop (at least 1024 × 760) every workspace screen and the tabletop fit the viewport: the page never scrolls, and long content scrolls inside its own panel (the Lab games table, the seat list, the deck library). Shorter windows fall back to normal page scrolling, and phones keep a single scrolling column. Text truncates with an ellipsis instead of wrapping inside rows, and badges never wrap.

## Mobile

Phones get the platform details a native app has. Touch controls are at least 44 px tall (`@media (pointer: coarse)` restores the height that desktop trims). There is no tap-highlight flash, taps fire without the double-tap-zoom delay (`touch-action: manipulation`), and holding a control doesn't select its label. Inputs are 16 px on touch so iOS doesn't zoom. Inner scrollers use `overscroll-behavior: contain`; the tabletop also blocks pull-to-refresh, because a reload wipes the local game. Modal sheets lock the page behind them and return focus to the element that was tapped (not `document.activeElement`, which iOS Safari leaves on `<body>`). Layouts are checked at 320 px wide, in landscape (844 × 390) and at 150 % text. User-typed names (deck drafts, cards) can be one unbroken string, so grids that hold them use `minmax(0, 1fr)` columns and the text breaks with `overflow-wrap: anywhere`.

## Motion

Motion is functional and fast. Every pressable scales to 0.97 on `:active` (160 ms, `--ease-out`). Hover styles apply only on fine pointers (`@media (hover: hover) and (pointer: fine)`), so taps never leave a stuck hover. Easing tokens live in the theme: `--ease-out`, `--ease-in-out` and `--ease-drawer`; nothing uses `ease-in`. Only `transform` and `opacity` (or the `translate` property) animate. Reduced motion removes movement but keeps opacity and colour fades.

## Tabletop

The battlefield leads. Desktop has a table rail, art preview and pointer shortcuts. Tablet and phone layouts keep seat scouting, Stack, life, phase markers and manual actions, and phones add a companion bar with sheets. Card selection reveals actions without relying on hover. The workspace and tabletop have separate URLs. Reloading the tabletop resets the local sample game.

## Assets

Local [card artwork credits](src/prototypes/tabletop-art/manifest.json) and [counter artwork credits](src/prototypes/tabletop-counter-art/manifest.json) travel with the tabletop. [Fraunces](src/prototypes/decklab-fonts/Fraunces-OFL.txt) and [Manrope](src/prototypes/decklab-fonts/Manrope-OFL.txt) are bundled with their license files.
