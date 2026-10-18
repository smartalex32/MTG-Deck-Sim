# Manual controls for Commander and multiplayer variants

**Verification date:** 2026-10-18.  This is a tabletop-assist inventory, not a
rules engine specification. “Control” below means a user can record or perform
the action; it does **not** promise that the application validates legality,
automatically resolves cards, or derives rules consequences.

## Rules facts that shape the inventory

- The current [Magic Comprehensive Rules (CR), effective 2026-09-25](https://media.wizards.com/2026/downloads/MagicCompRules%2020260925.txt)
  define seven normal zones; libraries, hands, and graveyards belong to
  individual players, while the other zones are shared (CR 400.1). Libraries
  and hands are hidden zones, while graveyards, battlefield, stack, exile, and
  command are public by default (CR 400.2). Face-down exile is an important
  exception (CR 406.3).
- Commander starts each player at 40 life (CR 103.4c), puts the commander face
  up in the command zone before shuffling (CR 103.2c), retains the commander
  designation across zone changes and copying/face-down status (CR 903.3), and
  makes a player lose after 21 combat damage from the same commander (CR
  903.10). The [official Commander rules](https://mtgcommander.net/index.php/rules/)
  also state the deck, color-identity, command-zone casting, and commander-zone
  replacement rules.
- Multiplayer can continue when a player leaves; their owned objects leave,
  control effects end, and remaining controlled objects are handled as CR
  800.4a specifies. The ordinary player win condition is that all opponents
  have left (CR 104.2a).
- Official Two-Headed Giant (2HG) is exactly two teams of two (CR 810.1), has
  shared team turns (CR 810.2), shared life starting at 30, and shared poison
  counters but otherwise individual resources (CR 810.4–5). Shared team turns
  require adjacent teammates and have a primary-player tie breaker (CR
  805.1–2). The CR defines no “Three-Headed Giant” variant; 3HG therefore needs
  a chosen house-variant policy rather than an assertion of official behavior.

## Proposed generic manual-control surface

These primitives cover Commander for 2–6 seats and make future automated rules
possible without making automation a prerequisite.

| Control | Manual capability | Why it is needed |
| --- | --- | --- |
| Seats and relationships | Add 2–6 ordered seats; mark active/eliminated; set team, opponent, teammate, adjacency, and turn order. Show shared-team memberships and a configurable primary player. | Players, opponents, and turn order are distinct game concepts (CR 102, 103); teams change target and win semantics. |
| Zones and visibility | Per-player library, hand, graveyard; shared battlefield, stack, exile, command; move an identified card between zones; mark a card public, revealed to selected seats, or face down; record who may inspect it. | Preserves normal ownership and hidden information rather than treating every card as public. |
| Library operations | Draw; mill; discard; search with an explicit viewer and selected result; reveal; shuffle; cut; reorder known cards; place on top/bottom; and perform London mulligans, including the multiplayer first-free mulligan. | CR 103.3–5 and 401 govern shuffling, library order, and mulligans; a manual tool must record results without exposing a library. |
| Card identity and faces | Identify a physical/card-instance identity; choose a visible face; transform, convert/turn face down or up, flip, phase, and track tapped/untapped. | A permanent has independent status values including tapped, flipped, face-up/down, and phased in/out (CR 110.5); commander identity survives those changes. |
| Ownership and control | Record immutable owner, current controller, controller changes, and leave-game cleanup. | Ownership and control can differ; departure has material cleanup rules (CR 800.4a). |
| Battlefield composition | Create card copies and tokens with source/creator, copy-of reference, chosen characteristics/notes, controller, and zone destination; add or remove arbitrary objects. | Tokens and copies must be distinguishable instances even when they share visible text. |
| Attachments and designations | Attach/detach one object to/from an object or player; show attachment graph; record object/player designations and emblems (for example monarch, initiative, Ring-bearer, protector). | Attachments, emblems, and designations are durable state that ordinary card placement alone cannot express. |
| Counters and annotations | Add, remove, and set counts for named counters on cards and players; make **+1/+1** prominent; support loyalty, poison, energy, experience, stun, shield, custom counters, damage marked, and arbitrary notes. | Counters may be on objects or players and are not tokens (CR 122.1); the long tail requires a typed name plus free-form annotation. |
| Player state | Edit life, mana, poison, energy, experience, rad, and custom player counters; record loss/win/concession and a reason. Support a team-shared life total and poison counter display while retaining individual player resources. | 2HG shares life and poison only (CR 810.4–5); Commander and normal loss conditions remain visible manual state. |
| Commander state | Select one or more commanders; display color identity; track each card’s commander designation, command-zone casts/tax, movement-choice notes, and a matrix of `commander card × damaged player → combat damage`. | Commander damage is per *same commander* and damaged player, including after control changes (CR 903.3, 903.10). |
| Stack and choices | Add/remove/reorder stack entries; distinguish spell, activated ability, triggered ability, and manual entry; identify controller/source; record targets, modes, costs, X, division, choices, and resolution/countering notes. | The stack has ordered spells and abilities (CR 405.1–3). This supports manual resolution rather than pretending rules text is automated. |
| Combat | Declare attackers with a defender (player, planeswalker, or battle); declare blockers; record attack/block restrictions, combat damage assignments, trample/first-strike steps, and post-combat status. | Multiplayer combat requires an explicit chosen defender; 2HG also has coordinated attacks/blocks. |
| Manual override and audit | Let a table apply arbitrary state edits, annotations, and a short reason; retain a chronological action log with actor and affected objects, plus undo/revert where feasible. | Card text, casual variants, and unresolved rulings exceed a fixed schema; an explicit override is safer than silently inventing rules. |

## Scenario checklist

- **Free-for-all Commander (2–6):** setup player order, commanders/color
  identities, 40 life, separate hidden hands/libraries, free mulligan; draw,
  search/reveal/shuffle, cast/target/resolve manually; create token/copy,
  attach equipment/aura, add counters; conduct multiplayer combat; update the
  commander-damage matrix; eliminate a player and apply owner/control cleanup.
- **2HG Commander:** configure two adjacent teams; 30 shared life and shared
  poison per team; show teammates’ hands only to teammates; take a shared turn
  with individual lands, permanents, mana, and commanders; coordinate attackers
  and blockers; retain per-player commander damage and ownership/control.
- **3HG house variant:** configure teams of three, choose whether to use shared
  turns, a primary-player tie-breaker, shared life/poison, hand visibility, and
  team loss/win handling. Reuse the same per-player zones and resources unless
  a chosen policy says otherwise. These are product choices, not official 3HG
  rules.
- **Pinnacle house variant:** configure exactly five seats in a circle. Record
  each player’s two adjacent players as players who are **not opponents**, and
  the two non-neighbors as opponents. Display its stated win goal (“kill both
  opponents”) and loss condition (“someone else kills their own opponents”) as
  table-managed state. Do not infer official multiplayer semantics from this
  variant.

## Deliberately unresolved product decisions

- Pinnacle attribution: what records or proves that a player “killed” an
  opponent, particularly for state-based actions, concessions, shared causes,
  control-changing effects, or simultaneous events.
- Pinnacle seat behavior after an elimination, including whether adjacency and
  opponent relationships recompute, remain fixed, or end the game.
- Pinnacle simultaneous wins/losses and precedence when multiple players meet a
  condition together.
- The exact 3HG rules listed in the scenario checklist, Commander-in-team
  interactions, and any target/range policy beyond manual table agreement.
- Whether the first delivery should enforce even basic operations (for example,
  command-zone replacement and commander tax) or only record user-confirmed
  actions. This report recommends the latter initially.

## Sources

1. [Magic: The Gathering Comprehensive Rules, effective September 25, 2026](https://media.wizards.com/2026/downloads/MagicCompRules%2020260925.txt): CR 102–104, 110, 122, 400–408, 405, 800, 805, 810, and 903.
2. [Magic rules download page](https://magic.wizards.com/en/rules), the publisher’s current distribution point for the Comprehensive Rules.
3. [Official Commander Rules](https://mtgcommander.net/index.php/rules/), deck construction and play rules.
4. [Wizards: Battlebond Mechanics](https://magic.wizards.com/en/news/feature/battlebond-mechanics-2018-05-21), practical official description of 2HG shared life, shared turns, hand visibility, and individual resources.
