# DeckLab design

**In development.** The workspace and tabletop share the **Verdigris Atlas** design language, defined once in `src/prototypes/decklab-theme.css`. It replaces the earlier Obsidian Felt & Burnished Brass palette. Fraunces headings and Manrope controls carry the identity across both routes.

## Tokens

Ink-graphite surfaces give card artwork a neutral background: `--i0` canvas, `--i1` mat, `--i2` surface, `--i3` elevated, `--i4` raised, with `--ln`/`--ln2` hairlines. Warm vellum text steps `--t1` (primary), `--t2` (secondary), `--t3` (muted). Semantic roles: verdigris `--v` for primary actions and selection (`--vd` is the ink on it), amber `--l` for caution, coral `--r` for danger or blocking, sky `--s` for keyboard focus and seat scouting, and violet `--p`. Mana colors (`--mW`…`--mC`) identify cards only, never status. Legacy `--accent-brass*` aliases map onto verdigris for older rules.

## Contrast and color

Text meets WCAG AA on every ink surface (muted text is at least 4.84:1). Color never carries meaning alone: each semantic color is paired with a sign and a word (for example ◐ In development, ⛔ Blocking). Sky focus rings are always visible.

## Depth

Depth is a UI preference, not a domain term (see ADR 0001 and `GLOSSARY.md`, which are unchanged). Three levels govern disclosure, with **Inspect** as the default:

- **Calm** — essentials only: the main task and anything that blocks you.
- **Inspect** — adds supporting detail such as breakdowns, evidence and settings.
- **Instrument** — adds raw instrumentation and diagnostics.

Essential and blocking regions are never hidden by Depth; blocking regions show at Calm. Density (Comfort/Compact) and Role preview (Account/Guest) are separate preferences.

## Status pills

The status taxonomy is closed; labels are never invented per screen. Each pill has an icon and a one-line meaning (`STATUS_PILL_CATALOG` in `src/workspace/model.ts`): ◐ In development, ▣ Local autosave, ◇ Sample data, ⇪ Imported report, ◌ Planned multiplayer, ⚑ Standard · Forge fixture, ⚖ House-rule deck, ⛔ Blocking. Together they separate representative data, local saves, imported evidence and unbuilt features.

## Workspace

Destinations are Home, Decks, Import, Games, Lab and System, reached from a desktop sidebar, tablet header or compact phone tabs, plus a command palette. Home is a hub with quick launch. Decks is a three-pane library and builder with local **Deck revision**s, a printing picker and a client-side **Deck insights** rail. Import is a line-by-line review with highlighting. Games previews the **Planned multiplayer** lobby and Saved games shell. Lab frames Forge simulation with sample or imported-report provenance. System explains Depth.

## Tabletop

The battlefield leads. Desktop has a table rail, art preview and pointer shortcuts. Tablet and phone layouts keep seat scouting, Stack, life, phase markers and manual actions, and phones add a companion bar with sheets. Card selection reveals actions without relying on hover. The workspace and tabletop have separate URLs. Reloading the tabletop resets the local sample game.

## Assets

Local [card artwork credits](src/prototypes/tabletop-art/manifest.json) and [counter artwork credits](src/prototypes/tabletop-counter-art/manifest.json) travel with the tabletop. [Fraunces](src/prototypes/decklab-fonts/Fraunces-OFL.txt) and [Manrope](src/prototypes/decklab-fonts/Manrope-OFL.txt) are bundled with their license files.
