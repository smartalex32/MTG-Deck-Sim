# Commander tabletop visual prototype

**Local Commander tabletop; in development.**

It wears the **Verdigris Atlas** reskin shared with the workspace (tokens in
`decklab-theme.css`, tabletop rules in `tabletop-redesign.css`).

### Modes and shortcuts

The table has eight modes: **board** (personal board), **team**, **Pinnacle**,
**Stack**, **Tutor**, **graveyard/exile fan**, **commander damage** and
**elimination**. Team and Pinnacle appear only for matching presets.
Shortcuts: **A / D** scout seats, **Space** returns to your board, and **T**
taps or untaps the selected battlefield card when your seat may. They pause
while typing. On phones a **companion** card shows your board with a bottom
sheet for Stack, Card and Counters; the full table stays on desktop and tablet.

The question is whether a card-first battlefield, visible hand and seat scouting
make manual Commander play comfortable enough to evaluate. The owner's direction
is Arena-inspired card presentation and TFT-style navigation between boards.
Visual usability is part of the prototype's acceptance criteria; the earlier
control workbench alone did not answer the question.

## Open it

```sh
npm ci
npm run prototype:tabletop
```

This opens the tabletop in Vite. With `npm run dev`, choose **Open tabletop**
from the dashboard or visit `/tabletop/`. The production build ships the table
at `dist/tabletop/index.html`. The source HTML file also works directly when
kept with its neighboring scripts, stylesheets, and art folders. All sample
art is local.

## Using a phone or tablet

- Browse the seat strip to scout another battlefield. **Back to my seat** returns to the acting seat. To change who you are playing as in the demo, open **Table settings** and change **Acting seat**.
- Swipe across the hand to browse. Tap a card to play, tap or untap, move zones, change counters, or move that card earlier or later in your hand.
- The header keeps **Stack**, **Table settings**, and the tools available. The life and phase controls and the draw, mill, token, tutor, shuffle and undo actions stay with the board.

## Try it

- Start at your personal battlefield with your hand, command zone, and card-sized
  library, graveyard and exile spots beneath the commander at the right. Exile
  uses a horizontal card footprint. A compact header includes board navigation.
  Your hand overlaps a reserved strip of the board, with your name/life to its
  left. Common actions sit below the board, to the right of your hand. Life buttons
  have larger click targets. Phase steps sit underneath the hand: choose a phase
  directly or use Next phase / Next turn. These only move manual markers.
- Use **A / D** or **left / right** to scout seats, click the minimap/player list,
  and use **Space** or **Home** to return to your board. Keyboard navigation is
  suspended while typing or choosing a select option. Browsing leaves your seat
  and its information permissions unchanged.
- Every scouted seat uses the same board and bottom-hand layout as your own.
  Unknown hand cards show backs; cards you have seen remain visible in that hand.
  Returning a card to the library clears that knowledge. Active Giant teammates
  retain the agreed hand visibility. Scouting never changes who your action tray
  controls. The hand stays centered as a group, with an 860px maximum width.
  Cards stay grouped at comfortable spacing. Once that fan exceeds the available
  width, it becomes a single-row carousel, initially centered on the middle card.
  Scroll over the hand to browse (down for earlier cards, up for later cards);
  horizontal trackpad gestures follow left/right order. Cards fade at edges where
  more cards remain; scrolling stops once the first/last card is fully visible,
  with that terminal edge unfaded. There are no hand scrollbars or extra rows.
  Inspecting cards preserves the browsing position;
  changing the hand’s contents or order recenters it. Drag-to-reorder still works.
- The minimal sidebar keeps table orientation, compact player life totals, and
  a large card preview. Hover a visible card to zoom it without covering board
  cards. Click a player in the map or life totals to scout their board.
  **Stack** is a prominent button with an item count; it opens a separate view
  for cards on the stack, spell/ability/target annotations, and manual resolution.
  Click cards for manual actions. Try a counter,
  a tap, a zone move, a draw, and a life adjustment. The small counter icon on
  hover opens a picker with a typed counter name, a quantity, and add/remove controls.
  **+1/+1**, **-1/-1**, and **Loyalty** quick buttons fill the counter type; the
  quantity and Add/Remove buttons apply the change. Typing still shows matching
  catalog suggestions, with no dropdown arrow.
  Counter badges sit over the card illustration. Numeric P/T counters show their
  combined modifier without a leading plus: thirteen +1/+1 counters show
  **13/13**, twelve +2/+2 counters show **24/24**, and four -1/-1 counters show
  **-4/-4**. These are counter totals, separate from the card’s base P/T.
  Hovering a card spreads its badges into columns outside the card face; near a
  screen edge they use the available side. Badges return over the art on exit.
  Nine keyword counters use actual [Wizards punch-out artwork](tabletop-counter-art/README.md),
  cached locally for offline use. Other counters retain readable name/count badges.
  Tapped cards rotate a full
  90 degrees and reserve a sideways footprint.
- **Drag cards in your hand to rearrange them**. A gold insertion marker shows
  where a card will go; dropping past the last card puts it at the end. Draws and
  cards returned to hand append to your chosen order. Undo restores hand order
  without changing library order.
- The battlefield has **one adaptive snap grid above a separate land bar**.
  Board cards start about twice as large as the earlier layout and shrink as
  density increases. Grid cells use almost no padding and fill the available board.
  Drag a card from your hand onto an empty grid slot to play it there; drag a
  permanent to another empty slot to organize it. Rows and columns adapt to keep
  every card visible. No game zone scrolls. Drag to the land bar for land placement, or to the card-sized game-zone piles to move zones. Organization
  does not change card types, ownership or control. Zone moves and arrangement
  both support Undo. Cross-player control changes still use confirmation tools.
- Matching cards form clear horizontal fans in either the main grid or land bar.
  A fan has the same height as a single card; its count/expand button sits on the pile.
  Drop onto a matching card to stack it; drag a copy to an empty slot to separate
  it. Dropping into unused board space automatically finds a free slot or matching
  pile. The count button spreads copies into individual slots for inspection and
  dragging. Every copy remains a distinct game object. Stacks require the same
  name, owner, controller and game state, including tapping, counters,
  damage, face, notes, attachments and combat assignments. Changing one copy's state
  separates it automatically. Face-down cards stay separate, without comparing
  secret identities. Lands with the same name stack across different art/printings,
  including nonbasic lands such as Evolving Wilds. Nonland stacks also require
  matching printing/art.
- The library pile does nothing when clicked. Use **Tutor** in your action tray
  to view your library privately in alphabetical order. A public notice and seat
  status tell the table you are viewing it without exposing card identities.
  Filter by name, select multiple cards, choose hand, battlefield, graveyard,
  exile, library top or library bottom, then **Move selected**. Eight cards appear
  per page; selections survive paging and filtering. A brief note reminds you to
  shuffle on exit using the normal Shuffle action. Closing or moving selections
  ends private viewing without an automatic shuffle. Other seats cannot search
  your library.
- Graveyard and exile float as overlapping card fans over a darkened table, with
  the newest addition centered. Older cards extend to the left. Click a card or use
  the arrows / left-right keys to center it, without opening another card inspector.
  Use the scroll wheel anywhere over the open fan: down for older cards, up for
  newer cards. Horizontal trackpad gestures follow left/right order.
  Click a card to show move buttons underneath it: **To owner’s hand**,
  **To your battlefield**, and the opposite public pile (**To exile** or
  **To graveyard**). Active players can also use these on visible cards in
  another player’s piles to resolve stealing/reanimation effects manually.
  Ownership stays unchanged; hand and public-pile moves return to the owner,
  while battlefield moves give the acting player control. Face-down cards stay
  unavailable to players who cannot see them. Undo restores the prior state.
  No panel or zone scrollbar surrounds the cards.
- The bottom action tray beside the hand includes **Draw 1**, **Draw X**, **Mill 1**, **Mill X**,
  **Tutor**, **Token**, and **D20**, plus Shuffle and Undo. Bulk actions have quantity
  fields. The token picker offers 789 alphabetized variants across 445 names; type
  to find a token, then choose its stats/colors/abilities variant. Presets retain
  those characteristics for manual reference and remain distinct game objects
  even when stacked. Choose **Custom…** for an unlisted token name/kind.
  Counter inputs offer 273 alphabetized choices, including keyword and uncommon
  counters; type to filter or enter a custom name. Both catalogs work offline.
  See the [token snapshot](tabletop-tokens.sources.md) and
  [counter coverage](tabletop-counters.sources.md) for sources and refresh limits. Drawing or milling past the remaining library moves
  only the available cards; loss resolution remains manual.
- **Manual tools** opens the existing full action workbench; **Walkthroughs**
  includes the ten original scenarios. Escape or clicking outside dismisses
  Tutor, zone fans, Stack, card inspectors, counter pickers, and the tools/walkthrough
  panel. An outside click only dismisses the top surface; it does not activate
  a board action beneath it.
- The gear menu changes sample presets or explicitly simulates another player's
  seat. Giant minimaps show opposing sides. Outside combat, each player has a
  personal board, including when scouting teammates. **Enter combat** or advancing
  the phase marker to Combat brings both teams' boards together, with individual
  controller labels. **Leave combat** advances to Second main and restores the
  personal view. This only changes presentation/phase markers; rules resolution
  remains manual. A team combat board's personal-zone selector chooses whose
  piles to inspect. Dense grids shrink to fit. Compact team combat boards use a
  smaller pile strip with accessible zone names in place of repeated captions.
- **Focus** is the sole layout: a personal board with seat scouting and combined
  Giant combat. Layout switching and the alternate layouts have been removed.
  Old links with a `variant` query parameter also open Focus.

## Limits and verdict

Sample decks are deliberately representative rather than legal decklists.
Actions resolve manually. This is a local in-memory demonstration, without
networking, accounts, a rules engine or durable saves. Perspective masking here
is a visual test, not secure multiplayer isolation. Game state is local to one
browser tab (single-tab); reloading resets it, and nothing is saved or synced.

**Focus selected by the owner; interaction verdict pending further testing.**
Judge card readability, zone clarity, scouting
and returning home, hidden-hand presentation, team-board density, and whether
common actions feel comfortable from the board. Record feedback on
[Test a manual Commander tabletop that covers unusual game actions](https://github.com/smartalex32/MTG-Deck-Sim/issues/11).

Card attribution and printing/source details are in
[`tabletop-art/README.md`](tabletop-art/README.md) and
[`tabletop-art/manifest.json`](tabletop-art/manifest.json).
The reference for Arena's contextual card presentation is Wizards'
[behind-the-scenes article](https://magic.wizards.com/en/news/mtg-arena/we-put-battles-on-mtg-arena-what-was-that-like).
