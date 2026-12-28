# DeckLab design

One idea: **the cards are the interface.** Surfaces are neutral ink so card art carries the colour. The player always sees one obvious next step, and everything else stays quiet until asked for.

## Tokens

Defined in `src/ui/tokens.css`; primitives in `src/ui/ui.css` and `src/ui/index.tsx`. Use tokens, never raw hex, in feature CSS.

- **Surfaces** `--bg`, `--s1` to `--s4`. Depth comes from surface steps, not borders. Use `--line` only where two equal surfaces meet.
- **Text** `--text`, `--text-2`, `--text-3`. All meet WCAG AA on `--s2`.
- **Ember** (`--ember`) marks the single next action on a screen. One primary button per view.
- **Glow** (`--glow`) means "you can use this now": playable cards, legal targets, focus rings.
- **Good / warn / bad** always come with a word or icon.
- **Mana colours** (`--mana-*`) identify cards and chart series, never status.
- **Type** is Instrument Sans throughout. Headings use a narrower width and heavier weight. Numbers that change use `.num`.

## Rules

- Sentence case. Plain words. Buttons say what happens ("Start game"). No eyebrow labels, no status pills for things that simply work, no badges that repeat the heading.
- No panels inside panels. Prefer spacing and one surface step.
- Every action has a visible control. Keyboard shortcuts, drag and right-click are faster paths, never the only path.
- Destructive actions apply at once and offer Undo in a toast.
- Empty states offer the action that fills them.
- Loading reserves the final size. Card slots always keep the 488:680 ratio.
- Errors say what happened and what to do.

## Motion

Only `transform` and `opacity`. `--ease-out` under 250 ms for UI; `--ease-drawer` for sheets. Keyboard actions do not animate. On the table, cards travel between zones (about 260 ms) because the movement explains what happened. Reduced motion keeps fades and drops movement.

## Layout

- Desktop first at 1280 to 1920 wide, correct down to 360. The table fits the viewport without page scroll.
- Touch targets are at least 44 px on coarse pointers (`--ctl`).
- Inputs are 16 px on touch so iOS does not zoom.
