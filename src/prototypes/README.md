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

- Start at your battlefield with your hand, lands, other permanents, command zone,
  library, graveyard and exile visible.
- Use **A / D** or **left / right** to scout seats, click the minimap/player list,
  and use **Space** or **Home** to return to your board. Keyboard navigation is
  suspended while typing or choosing a select option. Browsing leaves your seat
  and its information permissions unchanged.
- Opponent hands show individual card backs; active Giant teammates retain the
  agreed hand visibility. Your own hand remains available while scouting.
- Hover a visible card to zoom. Click for manual actions. Try a counter, a tap,
  a zone move, a draw, and a life adjustment. Drag controlled cards onto labeled
  zones. Cross-player control changes still use the confirmation tools.
- **Manual tools** opens the existing full action workbench; **Walkthroughs**
  includes the ten original scenarios. Escape dismisses a drawer or card view.
- The gear menu changes sample presets or explicitly simulates another player's
  seat. Giant battlefields combine permanents and label each controller; the
  personal-zone selector chooses whose piles to inspect. Dense lanes scroll.
- Compare the three layouts with the bottom switcher or **Shift + arrows**:
  **A / Focus** is the intended single-board scouting view; **B / Duel** keeps
  both sides visible; **C / Atlas** shows a table overview with a vertical hand.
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
