# Do Forge scripts improve matchup estimates?

This is a local, headless experiment. It has no imports from the playable table into the simulator apart from the pure mana utilities and types. Nothing in the app imports the experiment. No Java process, script bundle, card data, network request or server is needed at game time.

## Run it

Use Node 22.6 or newer and the project's dependencies. Set `FORGE_TOOLS` to a local directory containing `forge-scripts/**/*.txt` and `forge-2.0.14/res/tokenscripts/*.txt`. The default is `.tools`. The input directory holds `decks.json`, an array of objects with a `name` and a DeckLab game deck copy in `game`. An optional `pairs.json` is an array of zero-based index pairs such as `[[0,1],[0,2]]`. Without pairs the runner plays every compatible unordered pair. It assumes prepared, legal decks. The Commander color mask comes from the union of commander color identities.

```sh
export FORGE_TOOLS=/path/to/local/tools
node --experimental-strip-types scripts/script-sim.mjs coverage /path/to/input > coverage.json
MISSES=encounters.json node --experimental-strip-types scripts/script-sim.mjs play /path/to/input 100 /path/to/input/pairs.json > script.jsonl
```

The loader scans every script subdirectory including upcoming cards, and indexes split faces and variant names. Exact front names win over aliases. Ambiguous back faces stay unresolved. A missing card prints a warning and a missing commander makes coverage exit unsuccessfully. Use `CARD_USE=forge` (the default) for the Forge AI comparison or `CARD_USE=all` to let the AI consider cards Forge filters out. This changes AI decisions only. Both modes pay costs and enforce the same legality checks.

Keep output outside the checkout for private decks. The coverage report, records, traces and encounters contain names. Scripts and results stay local. The runner only reads the input directories. For a replay set `SEED` and `TRACE=1`, supply a one-pair file and change 100 to 1. Each pair starts at seed 1 by default and advances by 7919. The starting seat uses the seed modulo the number of seats, giving each side 50 starts in a 100-game pair. The summary on stderr measures the game loop, excluding input, compilation and JSON output.

Each stdout line has `a`, `b`, `win` (seat or null), `status`, `first` and seat records in `s`. Seat turns, land plays, casts, combat damage, kept hand size and end hand sizes use the local benchmark conventions. The baseline runner measures net combat life loss, whereas this interpreter logs individual combat hits. In a separate results directory with `forge.jsonl`, `current.jsonl` and `script.jsonl`, run the local benchmark's `python3 /path/to/report.py current script`. The report excludes games without winners. For aggregate Java files with only wins and losses, compare predicted first-seat win rates to wins divided by wins plus losses per ordered pair. For a deck's rate sum its wins in both seats and divide by its decided games. Report mean absolute differences in percentage points across decks and across pairs.

## What the counters mean

The catalog compiles once per face name and once per token identifier. The compiler resolves SVar references, prices, masks, count expressions, target filters, subabilities and result tables before games. It does not interpret Oracle text. Coverage counts each distinct front card once per deck. A card marked full has no diagnostic from this compiler. Partial means the compiler recognizes a body, basic mana or some of the script. None means no recognized piece. This measures vocabulary and detected variants, not rules completeness. A recognized block can still behave differently from Java. Rankings overlap because a card can have many unsupported pieces.

The optional encounters file counts the occasions on which a card with diagnostics was kept, drew into a hand, started in command, became playable from exile or otherwise entered play. Each record gives the card, count and unsupported names. It estimates exposure to incomplete scripts. It does not imply that each unsupported branch would have resolved. Use traces to check actual decisions. Limit statuses identify unfinished games and the CLI prints pairs and seeds for those games. The prototype bounds reference recursion, actions, object counts, pending triggers, repeat choices and turns. Hitting a game limit gives no win credit.

## Scope and provenance

The implementation adapts the semantics and decision rules of [Forge 2.0.14](https://github.com/Card-Forge/forge), copyright the Forge contributors, GPL-3.0. See [the GPL text](../../scripts/forge-web/GPL-3.0.txt) and [DeckLab licensing](../licensing.md). The relevant Java sources include forge-game's trigger checks, RollDiceEffect, VentureEffect, ChangeZoneEffect and forge-ai's ComputerUtil.scoreHand, PlayerControllerAi, AiController, AiCardMemory, AiAttackController, AiBlockController and ability policies. The TypeScript port uses its own data model, resolver and seeded policy. No upstream card files are reproduced. This experiment does not change the integration decisions for the Java runner or browser build.

- The rules loop uses a stack, active-player ordering, state checks, fresh identities after zone changes, a subset of layers, and entry and die replacements. Ordinary targets and Charm modes are announced before payment. Legal targets are rechecked on resolution. Generated branches such as die results choose later. Dependencies, simultaneous events, replacement ordering, divided damage and delayed effects remain approximate.
- The policy uses its hand, known deck composition, public cards and legal choices. It scores London mulligans, missing land colors, spell timing, activations, removal, mana reservations, blocks, trades and combat tricks. It does not reproduce Java profiles, full memory, threat forecasts, all response windows, hidden-card inference or individual ability AIs. It takes one fixed path in each of two dungeons, uses simplified initiative handling and usually activates each ability at most once per turn.
- The simulator models two-seat matchups. Several seats can participate in combat and Myriad, but elimination cleanup, opponent selection and multiplayer politics are incomplete. Commander tax and damage, command-zone returns and color-identity mana are modeled. It does not revalidate deck construction. Some conditional costs, copied abilities, protection, type predicates, face changes, effects granting play permissions and planeswalker combat remain incomplete. Use Java for rulings.
- Measurements on decks used during implementation are development results. Test on untouched decks with more Java games before changing the default. Do not fit scoring constants to deck names or match records.

## Pool coverage and audit

The pool command needs the same script directories plus Forge's local edition files and Commander format definition. Save a snapshot before changing the compiler. The audit samples newly diagnostic-free cards without replacement, so the snapshot and the installed scripts must stay fixed.

```sh
node --experimental-strip-types scripts/script-pool.mjs rank > /tmp/before.json
# After changing the compiler
node --experimental-strip-types scripts/script-pool.mjs rank > /tmp/after.json
node --experimental-strip-types scripts/script-pool.mjs audit /tmp/before.json 20261229
node --experimental-strip-types scripts/script-pool.mjs priority /tmp/before.json > /tmp/priority-before.json
node --experimental-strip-types scripts/script-pool.mjs priority > /tmp/priority-after.json
node --experimental-strip-types scripts/script-pool.mjs stress 5000 20261230
TRACE=1 node --experimental-strip-types scripts/script-pool.mjs stress 1 33343417
```

The pool counts distinct card fronts including upcoming scripts. It excludes Commander bans, funny and online-only printings identified by edition metadata, and nonstandard types such as planes, schemes and conspiracies. Cards printed in both ordinary and excluded editions stay in scope. Edition names, aliases and upcoming printings make this a reproducible approximation of legality. Each missing name gets one vote per card. Sort by the number of cards for which it is the only blocker, then by total affected cards.

| Compiler | Full | In scope | Share |
| --- | ---: | ---: | ---: |
| Round one, `00262a1` | 8,690 | 31,782 | 27.34% |
| First expansion, `26ec085` | 12,321 | 31,782 | 38.77% |
| Round two, `1c79acc` | 13,641 | 31,782 | 42.92% |

The expansion removed all detected blockers from 4,951 more cards. It missed the 75% goal by 10,196 cards. The first blockers were sacrifice choices (293 cards with that one blocker), Charm (187), chapters (167), cycling (148) and granted abilities (145). Following previously opaque references exposes more costs and effects. Forge's `TargetRestrictions`, effect description methods, `SpellAbility`, `CardRules` and `AchievementTracker` distinguish prompts, cost descriptions, flavor names and the Ultimate achievement flag from rule inputs. The AI can still use the Ultimate hint. The interpreter handles the revealed window for Dig rather than treating visibility as a description.

| Remaining diagnostic | Only blocker | Total |
| --- | ---: | ---: |
| RestrictValid | 66 | 117 |
| ChangesZoneAll batches | 58 | 113 |
| DividedAsYouChoose | 56 | 121 |
| AddSVar | 51 | 119 |
| RemoveCreatureTypes | 48 | 171 |
| Graveyard trigger zones | 46 | 175 |
| PresentZone | 44 | 135 |
| Echo | 44 | 51 |
| Number parameter | 43 | 78 |
| Changeling | 40 | 71 |

Two manual audits used seed 20261229 and the round-one snapshot, with the eligible pool recomputed after expansion. They checked scripts against the Java implementations and targeted scenarios. They did not replay full Java games for each card. The samples can overlap.

- The first pass found 12 errors among 60 cards. These involved default self references, Surveil amount, checking all blockers, historic and Adventure filters, sacrifice without tapping, sorcery timing, all-counter totals and a missing optional target. The fixes are in the first expansion.
- The final sample found **7 errors in 60 cards** before correction. Indices 1, 7, 12, 23, 24, 29 and 37 exposed player hexproof, entering this turn, two instances of shuffling after positioning a tutor result, the wrong attachment source, an entry trigger granted too late, and the Outlaw type group. The fixes use Forge's `CardProperty`, `CardType`, `StaticAbilityContinuous` and `ChangeZoneEffect` semantics. Invented regression scenarios cover all six causes. This is a development audit. A fresh holdout sample is needed to estimate residual errors.

## Stability

Each game seed advances by 7,919 from the requested seed. A game draws two fresh commanders and singleton spells within their inferred color identities, then adds 12 nonbasic and 25 basic lands per seat. The generator uses printed mana symbols, basic types and color indicators from both faces and ignores reminder text. This is a legal-ish stress distribution, without synergy selection or a full deck legality checker. Oracle symbols are used only by the local deck generator. The simulation still operates on compiled script data.

The runner tracks physical identities across new zone objects and checks the original manifest, owners, zone membership, unique physical cards and finite nonnegative integral mana at setup, after mulligans, at priority boundaries and on completion. Stack spells count as physical cards. Tokens and copies need no manifest entry. A failed game prints its seed.

Of the first 5,000 games, 20 failed to finish. Eight invariant reports occurred when a limit interrupted spell resolution with the spell temporarily off the stack. The remaining failures were four action limits and eight turn limits. Replays exposed a repeat whose optional graveyard payment never cleared its flag, unsupported repeat guards treated as zero, a transformed return bringing back the wrong face, and global combat locks. The resolver now pays the supported switched cost, runs its failure branch when payment stops, skips unsafe loops and face changes, scopes mass tap effects and rejects unsupported defender restrictions. The AI remembers activations by physical identity through zone changes. Checks run at stable boundaries, excluding aborted mid-resolution states. The limits were unchanged.

The final checked run completed **5,000 of 5,000** games with zero crashes, limits or invariant errors, averaging 4.99 ms per game including checks. The precon benchmark separately hit one action limit in 9,000 games at pair indices 5 and 12, seed 467222. A life-scaled token burst with several triggers per entry exceeded the pending-trigger budget. It received no win credit. All 4,600 older-deck games finished.

## Decisions and measurements

The second round uses simplified policies from `ComputerUtil.isWorseThanDraw`, `DrawAi`, `ChangeZoneAi`, `CharmAi`, `SpellAbilityAi`, `AiAttackController`, `AiBlockController`, `ComputerUtilCombat.lifeInDanger` and `AiProps`. It cycles poor draws at the opponent's end step, prioritizes useful legal modes and targets, reserves mana for some answers and postcombat plays, and scores loyalty abilities. Attackers account for available blocks, potential retaliation and planeswalkers. Blocking considers double and triple blocks, trample and the default danger threshold of four life. The policy simplifies Java's attack aggression profiles, randomized trades, planeswalker threat evaluation, alternative-cost planning and repeated activations. It cannot anticipate every legal trick or make all timing choices. No benchmark-specific scores or card-name rules are used.

Both TypeScript rounds played 100 games per pair, 50 starts per side. The comparison reuses the unchanged main baseline at `601891c` with its existing starting-player logic. Java supplied 900 per-turn records for 90 precon pairs and 920 for 46 older pairs. The latter come from `fg.engine-compare.jsonl` and supersede the older aggregate reference. The report excludes draws and other games without winners. Deck and pair errors are mean absolute win-rate errors in percentage points. Damage and its error use the report's deck averages for seats reaching turn eight. Time excludes loading, compilation and JSON output.

### 30 precons

| Engine | Deck error | Pair error | Damage through turn 8 | Damage error | Seat turns | ms/game |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Main | 7.15 | 15.28 | 14.16 | 3.63 | 11.20 | — |
| Scripts, round one | 6.79 | 13.29 | 17.66 | 2.80 | 9.96 | 1.82 |
| Scripts, round two | 6.30 | 12.39 | 15.95 | 2.48 | 10.65 | 2.32 |
| Java | — | — | 15.58 | — | 10.10 | — |

### 12 older decks

| Engine | Deck error | Pair error | Damage through turn 8 | Damage error | Seat turns | ms/game |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Main | 4.76 | 10.11 | 18.73 | 2.07 | 8.88 | — |
| Scripts, round one | 8.62 | 14.16 | 21.26 | 3.59 | 8.47 | 1.50 |
| Scripts, round two | 7.10 | 13.16 | 19.10 | 3.25 | 8.99 | 1.74 |
| Java | — | — | 18.78 | — | 9.15 | — |

**Keep the existing engine as the default.** Both script comparisons improved over round one. The prototype leads on precons and remains behind main on the older decks. Average early damage is close to Java on both sets, but individual deck errors can cancel in that average. With only 10–20 Java games per pair and substantial residual script gaps, a default change needs independent decks and more Java games.

## Round three

### How Forge selects cards

Forge 2.0.14 marks `AI:RemoveDeck:All` on 2,525 scripts. Despite the name this affects decisions during games. In forge-core, `CardRules.java:712–715` sets the AI removal flag for All. Random and NonCommander have different meanings. In forge-ai, `ComputerUtilCard.java:2260–2261` reads that flag and `AiController.java:1558–1577` removes abilities hosted by such cards from the ordinary action list. Land drops have a separate path. With a spell or ability on the stack the AI considers counters and enter-the-battlefield counters **before** that filter. Triggers and direct casts during resolution also bypass normal action selection. See forge-game's `PlayEffect.java:451` and forge-ai's `PlayerControllerAi.java:1344–1353`. The separate check at `PlayEffect.java:136` concerns random copies.

Of 64 Java casts of flagged cards, 45 were counters, including 29 Stifles and 16 Swan Songs. The other 19 include sequences consistent with cascade or access to another player's cards. The reference records list turn and card, so they cannot establish the casting route of each one. The prototype filters voluntary actions, allows supported counters and casts from resolving effects, and keeps land plays and triggers separate. It does not reproduce all Java counter searches, AI target hints or individual play-from-effect policies. The unrestricted mode also relaxes supported AI-only target preferences.

### Why commander cast rates changed

The extra two generic mana per prior command-zone cast was already in place. See forge-game's `CostAdjustment.java:57–62` and `Player.java:2869–2879`. Forge usually returns a commander to command, with exceptions for hand and temporary exile (`ChangeZoneAi.java:1802–1847`). The port now follows recognized blink chains. Special cases remain incomplete.

A 25-game-per-pair probe before combat changes recorded the last departure leading to each simulated repeat cast. State checks while attacking or blocking accounted for 1,804 of 3,208 repeats on precons and 514 of 1,160 on older decks. These are simulator observations. Java records contain no death or block log. Timing and combat trades were better-supported explanations than a special recast penalty. The simulator had given commanders extra priority and applied main-phase timing hints too broadly. It now uses spell-specific timing, more selective attacks, a forecast of the return attack and life-dependent blocking decisions. References in forge-ai include `ComputerUtilAbility.java:245–260,328–375`, `ComputerUtil.java:1139–1296`, `AiAttackController.java:1066–1179,1232–1259,1386–1449`, `AiBlockController.java:261–292,1056` and `CreatureEvaluator.java:32–176`. These are simplified deterministic decisions. The prototype still makes different trades, plays tricks at fewer opportunities and sometimes spends an answer on a low-value threat.

### Coverage and auditing

The priority command reads the local `res/deckgendecks/Commander.dat` matrix with a limited data reader and uses `res/lists/TypeLists.txt` for Changeling. The optional argument rescales an earlier rank snapshot with the same pool and weights. The commander approximation follows forge-core's `CardRules.canBeCommander` (lines 322–335) using front-face metadata. The popularity proxy sums positive associations over 1,023 commander rows of up to 300 related cards, following forge-gui's `CardRelationMatrixGenerator.updateLegendMatrix` (lines 185–213). These weights approximate popularity among frequent picks. They do not represent actual draws or an unbiased sample of decklists. There were 17,099 matched weighted names and 287,068 units of unmatched weight excluded.

| Diagnostic-free share | Before | After |
| --- | ---: | ---: |
| Card fronts | 13,641 / 31,782 (42.92%) | 14,833 / 31,782 (46.67%) |
| Potential commanders | 880 / 3,471 (25.35%) | 1,098 / 3,471 (31.63%) |
| Popularity weight | 275,473,550 / 482,927,718 (57.04%) | 299,713,066 / 482,927,718 (62.06%) |
| Precon deck cards | 1,438 / 2,520 (57.06%) | 1,541 / 2,520 (61.15%) |
| Older deck cards | 531 / 776 (68.43%) | 569 / 776 (73.32%) |
| Commanders in these sets | 18 / 40 | 29 / 40 |

Both targets remain unmet (85% commanders and 80% weighted). Of the changed classifications, 1,257 became full and 65 gained diagnostics. Both development sets have zero missing card scripts. The remaining 960 partial and 19 unsupported precon entries and 206 partial and one unsupported older entry have scripts.

The most common blockers among commanders are AffectedZone (116), alternate faces (99), ValidSA (92), Transform (61), Effect (57), RememberObjects and MayPlay (53 each). The leading sole blockers for commanders are RestrictValid (12), PowerUp (11), MayChooseTarget and Number (10 each), then Sneak (8). By sole-blocker association weight, AITgts (2,373,228), TriggersWhenSpent (1,685,277), Overload (1,623,584), LibraryPosition2 (1,275,995) and ReduceCost (1,150,768) lead. Across all card fronts the leading sole blockers are RestrictValid (74), DividedAsYouChoose (61), kicked filters (58), Graveyard zones (55) and AddSVar (53).

The additions include common alternative costs, Kicker and Multikicker, Evoke, Improvise, Wither, Persist, Ascend, Changeling, face-down play, player and object counts, devotion, delayed objects, grouped changes, counter and discard triggers, token replacements, trigger multipliers, Branch, color choice, top-of-library and graveyard permissions, Hideaway, revealed piles, play without payment, reanimation and stack targets. Each family has unsupported variants. For example, a supported front half of a split spell can now be used while Aftermath still produces a diagnostic.

Manual audits compared freshly sampled newly full scripts with the implementation, using seeds 20261230, 20261231 and 20270101 through 20270104. Samples may overlap. Early passes exposed issues with conditional follow-ups, combined targets, unsupported transformations, delayed objects, restricted hexproof and cast counts. The penultimate 60 contained one confirmed rules error (a counter ignoring its exile destination) plus two AI concerns (always accepting an optional replacement and missing a modal response). The final fresh 60 contained one confirmed rules error, a grouped zone-change trigger reading zero instead of the number of objects. Both rules errors now have synthetic regression tests. This was a script review, not differential execution of every card in Java. Recognition can still overstate fidelity.

### Round three measurements

Each script row uses 200 games per pair with balanced starts. The original round-two commit `f71211f` had no policy switch. The two early-policy rows use `d0621cd` with the recursive loader and stack counter changes, before the combat and coverage work. The last two rows use `0ef7f76`. The main baseline is the unchanged 100-game-per-pair run described above. Both sets use the same Java references and report conventions as round two. All reported times are on this Mac, with concurrent jobs, and exclude compilation and output.

#### 30 precons, 90 pairs

| Engine | Deck error | Pair error | Damage through turn 8 | Damage error | Seat turns | ms/game |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | — | — | 15.58 | — | 10.10 | — |
| Main | 7.15 | 15.28 | 14.16 | 3.63 | 11.20 | — |
| Round two | 5.88 | 12.21 | 15.84 | 2.34 | 10.66 | 2.25 |
| Early policy, all | 5.88 | 12.18 | 15.85 | 2.35 | 10.66 | 2.35 |
| Early policy, forge | 6.15 | 12.17 | 15.71 | 2.41 | 10.69 | 2.27 |
| Round three, all | 6.90 | 12.28 | 14.75 | 2.35 | 10.88 | 3.21 |
| Round three, forge | 7.44 | 12.28 | 14.66 | 2.23 | 10.88 | 3.09 |

#### 12 older decks, 46 pairs

| Engine | Deck error | Pair error | Damage through turn 8 | Damage error | Seat turns | ms/game |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | — | — | 18.78 | — | 9.15 | — |
| Main | 4.76 | 10.11 | 18.73 | 2.07 | 8.88 | — |
| Round two | 6.79 | 12.50 | 18.98 | 3.13 | 9.03 | 1.66 |
| Early policy, all | 6.75 | 12.43 | 18.97 | 3.12 | 9.03 | 1.77 |
| Early policy, forge | 6.76 | 12.92 | 18.86 | 2.93 | 9.04 | 1.71 |
| Round three, all | 4.19 | 9.05 | 17.71 | 3.23 | 9.21 | 2.62 |
| Round three, forge | 4.12 | 8.49 | 17.60 | 2.99 | 9.22 | 2.53 |

#### Cast behavior

Each observation is a commander in a game, excluding decks without commanders. These rates include games without a winner. First turn averages only games where that commander was cast, and repeat turn averages only subsequent casts. The logs identify cards by name and do not distinguish command-zone recasts from later casts out of hand.

| Set | Run | Cast at least once | First turn | Repeat casts/game | Repeat turn |
| --- | --- | ---: | ---: | ---: | ---: |
| Precons | Java | 77.5% | 5.94 | 0.373 | 9.84 |
| Precons | Round two | 89.0% | 5.51 | 0.678 | 10.19 |
| Precons | Early policy, forge | 85.6% | 5.59 | 0.661 | 10.30 |
| Precons | Round three, forge | 80.6% | 6.08 | 0.433 | 10.86 |
| Precons | Round three, all | 83.3% | 6.06 | 0.455 | 10.86 |
| Older | Java | 79.0% | 5.25 | 0.270 | 9.03 |
| Older | Round two | 91.5% | 4.64 | 0.510 | 8.66 |
| Older | Early policy, forge | 90.6% | 4.69 | 0.496 | 8.68 |
| Older | Round three, forge | 77.8% | 5.44 | 0.235 | 9.11 |
| Older | Round three, all | 78.5% | 5.41 | 0.241 | 9.04 |

Flagged names accounted for 64 of 32,208 Java casts (0.20%), 526 of 528,066 with the Forge policy (0.10%) and 27,147 of 552,621 unrestricted (4.91%). The policy accounts for much of the difference on Signets and Faithless Looting. The excluded precon commander now goes uncast, matching Java. All eight previously absent example spells appeared in simulations. Fact or Fiction, Villainous Wealth and Extract Brain are still underplayed. Using the reference card comparison's per-deck averaging, Morph remains at 0.14 casts against 0.53 for Java. The largest remaining commander difference is Yuma, 1.63 casts against 0.91 in decided games. On all games its first turn is 7.56 against 8.57, with 0.80 repeats against 0.28. The changes brought Goreclaw and Zurgo within 0.03 casts per game of Java on the supplied sample.

#### Limits and recommendation

The final 5,000-game stress run (seed 20261230) completed without a crash, limit or invariant violation in 6.33 ms/game including checks. Earlier runs found a return missing its counters and type, an unsupported Aura transformation causing repeated returns, and reciprocal optional counter triggers. The fixes apply supported return modifications, skip unsafe transformations and decline revisiting a source in a chain of optional counter triggers. No resource limits were raised.

Both final older-deck runs completed all 9,200 games. Precons completed 17,988 of 18,000 with the Forge policy and 17,983 unrestricted. Replaying all 29 limit records showed hundreds of Scute Swarm copies. In 26 games the battlefield crossed 350 objects and in three the combined stack and pending count exceeded 500. All were excluded from win scoring. No final benchmark crashed.

**Keep the current default.** The Forge-policy prototype reduced pair error against main on both sets and improved older-deck error substantially over round two. It regressed against round two on precons, and precon deck error now exceeds main by 0.29 points. The policy improves agreement with individual casting decisions without consistently improving win rates. Use this as an optional comparison alongside the existing engine. Prioritize remaining commander diagnostics, underplayed face-down spells and better handling of large token boards before a new independent evaluation. Neither development set establishes how the gains generalize.
