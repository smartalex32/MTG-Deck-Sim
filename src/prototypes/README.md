# Commander tabletop visual prototype

**Throwaway evidence on `codex/tabletop-prototype`; in development.**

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

This opens `/src/prototypes/tabletop.prototype.html` in Vite. `npm run dev` also
works when you open that path. The root URL remains the older dashboard.
Alternatively open `tabletop.prototype.html` directly, keeping the neighboring
scripts, stylesheet and `tabletop-art` folder with it. All sample art is local.

## Try it

- Start at your personal battlefield with your hand, command zone, and card-sized
  library, graveyard and exile spots beneath the commander at the right. Exile
  uses a horizontal card footprint. A compact header includes board navigation.
  Your hand overlaps a reserved strip of the board, with your name/life to its
  left and common actions to its right. Life buttons have larger click targets.
- Use **A / D** or **left / right** to scout seats, click the minimap/player list,
  and use **Space** or **Home** to return to your board. Keyboard navigation is
  suspended while typing or choosing a select option. Browsing leaves your seat
  and its information permissions unchanged.
- Opponent hands use the same card size as your hand, inverted at the top; active
  Giant teammates retain the agreed hand visibility. Your own hand remains
  available while scouting. Short viewports crop the far edge of the opponent's
  fan to leave more battlefield room.
- Hover a visible card for a preview in the reserved bottom-right sidebar area.
  The preview scales with the sidebar and never covers board cards. Table controls
  scroll independently above it. Click cards for manual actions. Try a counter,
  a tap, a zone move, a draw, and a life adjustment. Tapped cards rotate a full
  90 degrees and reserve a sideways footprint.
- Drag controlled battlefield cards between **four unnamed areas** above the
  **land bar**. Empty areas shrink to narrow drop targets; occupied areas grow
  according to their card count. The land bar sits immediately above the hand.
  These areas do not change card types, ownership or control.
  Moving a card from a hand or another game zone is still a logged zone move;
  organizing a card already in play stays within the battlefield and supports
  Undo. Cross-player control changes still use the confirmation tools.
- Lands with the same name and controller form layered stacks, including mixed
  printings. Use the stack's count button to expand/collapse it and select, tap,
  inspect or drag each copy separately. Tapped and untapped copies form separate
  groups so orientation stays clear; grouping never combines game-card objects.
- Click your library, then **Find cards** to view the entire library privately.
  A public notice and seat status tell the table you are viewing it, without
  exposing identities to opponents, Giant teammates, or spectators. Filter by
  card name, select a card, and use **To hand** for a manual tutor. **Done viewing**
  closes the view; **Shuffle & finish** also shuffles. Closing the zone or opening
  full card tools ends this private view. Other seats cannot search your library.
- **Manual tools** opens the existing full action workbench; **Walkthroughs**
  includes the ten original scenarios. Escape dismisses a drawer or card view.
- The gear menu changes sample presets or explicitly simulates another player's
  seat. Giant minimaps show opposing sides. Outside combat, each player has a
  personal board, including when scouting teammates. **Enter combat** or advancing
  the phase marker to Combat brings both teams' boards together, with individual
  controller labels. **Leave combat** advances to Second main and restores the
  personal view. This only changes presentation/phase markers; rules resolution
  remains manual. A team combat board's personal-zone selector chooses whose
  piles to inspect. Dense lanes scroll.
- Compare the three layouts from the gear menu or **Shift + arrows**:
  **A / Focus** is the intended single-board scouting view; **B / Duel** keeps
  both sides visible; **C / Atlas** shows a table overview. Giant Combat uses the
  combined team view in all studies.
  The `?variant=A`, `?variant=B`, and `?variant=C` URLs preserve layout choice on
  reload. The default Vite production build excludes this prototype route.

## Limits and verdict

Sample decks are deliberately representative rather than legal decklists.
Actions resolve manually. This is a local in-memory demonstration, without
networking, accounts, a rules engine or durable saves. Perspective masking here
is a visual test, not secure multiplayer isolation. Reload clears game changes.

**Verdict pending owner testing.** Judge card readability, zone clarity, scouting
and returning home, hidden-hand presentation, team-board density, and whether
common actions feel comfortable from the board. Record feedback on
[Test a manual Commander tabletop that covers unusual game actions](https://github.com/smartalex32/MTG-Deck-Sim/issues/11).

Card attribution and printing/source details are in
[`tabletop-art/README.md`](tabletop-art/README.md) and
[`tabletop-art/manifest.json`](tabletop-art/manifest.json).
The reference for Arena's contextual card presentation is Wizards'
[behind-the-scenes article](https://magic.wizards.com/en/news/mtg-arena/we-put-battles-on-mtg-arena-what-was-that-like).
