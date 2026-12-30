# Do Forge scripts improve matchup estimates?

The experiments below used a local, headless runner. The later [decision for Commander duels](../decisions/0005-commander-matchups.md) supersedes their provisional recommendations and packaging estimates. Matchups now runs the same interpreter in workers with an optional [static script pack](../../README.md#commander-matchup-scripts). The command-line tests still use local scripts and need no Java process or server.

## Run it

Use Node 22.6 or newer and the project's dependencies. Set `FORGE_TOOLS` to a local directory containing `forge-scripts/**/*.txt` and `forge-2.0.14/res/tokenscripts/*.txt`. The default is `.tools`. The input directory holds `decks.json`, an array of objects with a `name` and a DeckLab game deck copy in `game`. An optional `pairs.json` is an array of zero-based index pairs such as `[[0,1],[0,2]]`. Without a pod or pair schedule the runner plays every compatible unordered pair. It assumes prepared, legal decks. The Commander color mask comes from the union of commander color identities.

```sh
export FORGE_TOOLS=/path/to/local/tools
node --experimental-strip-types scripts/script-sim.mjs coverage /path/to/input > coverage.json
MISSES=encounters.json node --experimental-strip-types scripts/script-sim.mjs play /path/to/input 100 /path/to/input/pairs.json > script.jsonl
```

The loader scans every script subdirectory including upcoming cards, and indexes split faces and variant names. Exact front names win over aliases. Ambiguous back faces stay unresolved. A missing card prints a warning and a missing commander makes coverage exit unsuccessfully. Use `CARD_USE=forge` (the default) for the Forge AI comparison or `CARD_USE=all` to let the AI consider cards Forge filters out. This changes AI decisions only. Both modes pay costs and enforce the same legality checks.

Keep output outside the checkout for private decks. The coverage report, records, traces and encounters contain names. Scripts and results stay local. The runner only reads the input directories. For a replay set `SEED` and `TRACE=1`, supply a one-pair file and change 100 to 1. Each pair starts at seed 1 by default and advances by 7919. The starting seat uses the seed modulo the number of seats, giving each side 50 starts in a 100-game pair. The summary on stderr measures the game loop, excluding input, compilation and JSON output.

Each duel stdout line has `a`, `b`, `win` (seat or null), `status`, `first` and seat records in `s`. Seat turns, land plays, casts, combat damage, kept hand size and end hand sizes use the local benchmark conventions. The baseline runner measures net combat life loss, whereas this interpreter logs individual combat hits. In a separate results directory with `forge.jsonl`, `current.jsonl` and `script.jsonl`, run the local benchmark's `python3 /path/to/report.py current script`. The report excludes games without winners. For aggregate Java files with only wins and losses, compare predicted first-seat win rates to wins divided by wins plus losses per ordered pair. For a deck's rate sum its wins in both seats and divide by its decided games. Report mean absolute differences in percentage points across decks and across pairs.

## What the counters mean

The catalog compiles once per face name and once per token identifier. The compiler resolves SVar references, prices, masks, count expressions, target filters, subabilities and result tables before games. It does not interpret Oracle text. Coverage counts each distinct front card once per deck. A card marked full has no diagnostic from this compiler. Partial means the compiler recognizes a body, basic mana or some of the script. None means no recognized piece. This measures vocabulary and detected variants, not rules completeness. A recognized block can still behave differently from Java. Rankings overlap because a card can have many unsupported pieces.

The optional encounters file counts the occasions on which a card with diagnostics was kept, drew into a hand, started in command, became playable from exile or otherwise entered play. Each record gives the card, count and unsupported names. It estimates exposure to incomplete scripts. It does not imply that each unsupported branch would have resolved. Use traces to check actual decisions. Limit statuses identify unfinished games and the CLI prints pairs and seeds for those games. The prototype bounds reference recursion, actions, object counts, pending triggers, repeat choices and turns. Hitting a game limit gives no win credit.

## Scope and provenance

The implementation adapts the semantics and decision rules of [Forge 2.0.14](https://github.com/Card-Forge/forge), copyright the Forge contributors, GPL-3.0. See [the GPL text](../../scripts/forge-web/GPL-3.0.txt) and [DeckLab licensing](../licensing.md). The relevant Java sources include forge-game's trigger checks, RollDiceEffect, VentureEffect, ChangeZoneEffect and forge-ai's ComputerUtil.scoreHand, PlayerControllerAi, AiController, AiCardMemory, AiAttackController, AiBlockController and ability policies. The TypeScript port uses its own data model, resolver and seeded policy. No upstream card files are reproduced. This experiment does not change the integration decisions for the Java runner or browser build.

- The rules loop uses a stack, active-player ordering, state checks, fresh identities after zone changes, a subset of layers, and entry and die replacements. Ordinary targets and Charm modes are announced before payment. Legal targets are rechecked on resolution. Generated branches such as die results choose later. Dependencies, simultaneous events, replacement ordering, divided damage and delayed effects remain approximate.
- The policy uses its hand, known deck composition, public cards and legal choices. It scores London mulligans, missing land colors, spell timing, activations, removal, mana reservations, blocks, trades and combat tricks. It does not reproduce Java profiles, full memory, threat forecasts, all response windows, hidden-card inference or individual ability AIs. It takes one fixed path in each of two dungeons, uses simplified initiative handling and usually activates each ability at most once per turn.
- The simulator models duels and [four-player free-for-all Commander](#four-player-commander-development-baseline). The browser integration remains limited to duels. Commander tax and damage, command-zone returns and color-identity mana are modeled. It does not revalidate deck construction. Some conditional costs, copied abilities, protection, type predicates, face changes, effects granting play permissions and planeswalker combat remain incomplete. Use Java for rulings.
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

## Round four — coverage, scale and match insights

This round used only the two development sets and the same Java records as round three. No hidden benchmark or private deck data informed the changes. The branch still leaves the table, its AI, saved games and the Matchups default alone.

### Coverage and remaining work

The same priority snapshot and definition of a diagnostic-free card give the following results. The compiler recognized 1,124 more fronts. The two targets of 80% weighted coverage and 65% of commanders remain unmet.

| Measure | Round three | Round four |
| --- | ---: | ---: |
| Card fronts | 14,833 / 31,782 (46.67%) | 15,957 / 31,782 (50.21%) |
| Potential commanders | 1,098 / 3,471 (31.63%) | 1,272 / 3,471 (36.65%) |
| Popularity weight | 299,713,066 / 482,927,718 (62.06%) | 334,579,822 / 482,927,718 (69.28%) |
| Precon cards | 1,541 / 2,520 | 1,669 / 2,520 |
| Older deck cards | 569 / 776 | 601 / 776 |
| Development commanders | 29 / 40 | 29 / 40 |

There were no missing scripts. Precons have 839 partial and 12 unsupported entries, older decks 174 partial and one unsupported. The priority report now gives `pair`, `commanderPair` and `weightPair` alongside the sole-blocker counts. Each blocker on a two-diagnostic card gets the full weight of that card, so these columns overlap. Rank each column independently. For example, to reproduce the first two rows below, save the priority output to a local file.

```sh
node scripts/script-pool.mjs priority > /tmp/priority.json
node -e 'const {ranked}=require("/tmp/priority.json"); for (const k of ["weightAlone","weightPair"]) console.log(k, ranked.sort((a,b)=>b[k]-a[k]).slice(0,5).map(x=>[x.name,x[k]]))'
```

| Ranking | Largest remaining blockers, descending |
| --- | --- |
| Popularity, sole blocker | PayLife variants 689,669 · Storm 635,079 · Cumulative upkeep 599,055 · AddSVar 553,799 · other movement replacement 535,133 |
| Popularity, one other blocker | Effect 1,478,845 · ChangeTargets 1,157,081 · TapsForMana 1,069,452 · Num 1,026,224 · Static 940,627 |
| Commander, sole blocker | Return cost, LibraryPosition and RestrictValid 9 each · DividedAsYouChoose, combined CantAttack/CantBlock, Firebending and Sneak 8 each |
| Commander, one other blocker | Num 21 · ValidSA 16 · Effect 14 · Doctor's companion 13 · Triggers 10 |
| Commander, any number of blockers | AffectedZone 98 · ValidSA 90 · Effect 63 · RememberObjects 43 · MayPlay 40 |
| All fronts, sole blocker | DividedAsYouChoose 65 · Graveyard zone 58 · AddSVar 57 · RemoveCreatureTypes 51 · RestrictValid 46 |

The new paths cover subsets of spell permissions and costs, delayed and remembered objects, sacrifices, triggered and conditional payments, draw and cast counts, distinct powers and names, transformation, copying, Manifest, Goad, Living Weapon, Dredge, Overload, creature and player predicates, generic choices, Connive, off-turn untaps and graveyard effects. Many variants still produce diagnostics, especially stack statics, cost filters and alternate faces. Forge 2.0.14 references include `CardFactoryUtil.java`, `SpellAbilityEffect.registerDelayedTrigger`, `TriggerDrawn.java`, `StaticAbilityPanharmonicon.java`, `StaticAbilityUntapOtherPlayer.java` and `ConniveEffect.java`. The compiler distinguishes display and AI-only inputs from rules parameters. Examples include `SacMessage` in `SacrificeEffect`, `AdditionalDescription` in `CharmEffect` and the `PowerUp` hint in `SpellAbility`. A recognized optional reveal with a valid match takes the reveal. AI target filters affect decisions separately from legality.

The first 60-script review (seed 20270106) exposed an incorrect maximum mana value count and an overloaded negative pump treated as beneficial. A utility activation hidden behind a pump also exposed a timing gap. The next 60 newly diagnostic-free cards (seed 20270107 against the round-three snapshot) exposed **three confirmed rules errors**. Damage multipliers ignored combat, source and recipient restrictions, an active-player hand-size filter never matched, and tokens with a delayed sacrifice survived their creator's upkeep. All three have fixes and synthetic tests. This manual audit checks script interpretation against source. It cannot exclude undiscovered errors, prove AI choices or substitute for executing the same situations in Java.

### Locating the precon regression

The table shows mean absolute deck and matchup win-rate error in percentage points against the same 900 Java games. Rows use 200 games per pairing with balanced starts. The second block of 200 starts at seed 20,000,001 rather than 1. A dash means the second block was not run.

| Revision | First deck / pair | Second deck / pair |
| --- | ---: | ---: |
| Round two `f71211f` | 5.88 / 12.21 | 5.67 / 12.46 |
| Loader and counters `d0621cd`, all | 5.88 / 12.18 | — |
| Same revision, forge | 6.15 / 12.17 | — |
| Combat `8bb70e1` | 5.84 / 11.71 | 5.59 / 11.87 |
| Broader rules `2abe996` | 6.21 / 11.96 | 6.26 / 12.20 |
| Play permissions, stack, graveyard and choices `c62c888` | 7.50 / 12.22 | — |
| Follow-up `5c3039c` | 7.44 / 12.28 | — |
| Round three `c9a5b2c` | 7.44 / 12.28 | 7.57 / 12.83 |

The largest jump was +1.29 deck points at `c62c888`. From `2abe996` through the end of round three the increase was +1.23 and +1.31 across the two seed blocks. Grand Larceny and Plunder the Graves contributed the largest increases in both blocks. These results point to a repeatable simulation change on this fixed sample. The commit includes both rules and AI decisions. This experiment cannot identify one responsible ability or determine how much of the measured penalty would survive more Java games. No deck-specific corrections were applied.

### Match insights and browser loading

`play(...).result` is assignable to the table simulator's `GameResult`. Its `perSeat` entries use the existing problem labels and sampling windows for land and color problems, flood, early pace, empty hands, held and repeatedly playable cards, idle turns and mana left over. Extra fields give opposing permanents removed, losses to removal, final life, creatures, power, lands, tokens and the elimination cause. The result distinguishes draws, turn limits and other safeguards. Benchmark JSONL remains unchanged. Color estimates use printed costs and available sources. Alternative payments, spell discounts and timing can change actual playability. Removal here counts direct destruction and opposing non-blink zone changes. Combat, damage-based removal and forced sacrifices are outside that count.

Build the experimental static pack outside the checkout in an empty directory. The optional benchmark input needs both deck and pair files.

```sh
node scripts/script-pack.mjs /tmp/forge-static /path/to/input
```

The pack includes the available script tree, a superset of the Commander pool, including aliases, common type data and referenced tokens. A worker can call `loadDeckScripts(deckCopies, readText)` from `src/sim/pack.ts`, then pass the returned decks and token map to `play`. The caller provides the transport. The pack stores text in hashed JSON buckets and compiles on demand. It does not require shipping a complete name index. A browser-platform Rolldown build of both entry points resolved only local chunks, with no Node builtin or external runtime import.

| Measurement | Files | Bytes | Gzip bytes | JSON parse and compile |
| --- | ---: | ---: | ---: | ---: |
| Full pack | 35,593 | 30,393,139 | 14,658,169 | — |
| Median across 90 precon pairs | 161 | 134,064 | 66,355 | 5.24 ms |
| 95th percentile | 172 | 149,888 | 72,224 | 10.33 ms |

These are independently compressed files. The timer used in-memory strings on this Mac, excluding disk, transfer, decompression and cold worker startup. The high request count warrants batching and real browser measurement before use. No generated data is tracked or deployed.

For distribution follow the [licensing record](../licensing.md). Preserve Card-Forge contributor notices and GPL v3 text for Forge 2.0.14 scripts and derived logic, identify modifications and dates, and provide corresponding sources including the exact scripts and build steps. Keep DeckLab's AGPL-3.0-or-later notice, license and source offer. Keep the Wizards ownership and unofficial fan content notices. This path does not include the separate Manabrew runtime.

### Wide boards and combat

I grouped the 42 development decks into equal thirds by card copies including commanders, breaking ties in input order. A token source here has a direct `TokenScript` reference or printed Myriad. Creature counts use the front type line. These are coarse deck features. They miss some indirect token engines and include spells that create tokens only incidentally. Values below are the mean across decks of simulated damage less Java damage through each seat's eighth turn, using decided games in which the seat reached that turn. Each column uses the Forge card-use policy unless marked otherwise.

| Groups of 14 | Round three | Round four | Round four, all |
| --- | ---: | ---: | ---: |
| Token sources, 0–7 | +0.28 | +0.59 | +0.91 |
| Token sources, 7–10 | -1.48 | -1.39 | -1.52 |
| Token sources, 11–32 | -1.79 | -1.77 | -1.64 |
| Creatures, 21–30 | -1.43 | -1.38 | -1.26 |
| Creatures, 30–35 | -0.88 | -0.80 | -0.35 |
| Creatures, 36–49 | -0.68 | -0.39 | -0.63 |
| Power 5 or more, 0–3 | -1.35 | -1.35 | -1.11 |
| Power 5 or more, 3–7 | -0.76 | -0.71 | -0.77 |
| Power 5 or more, 8–23 | -0.88 | -0.51 | -0.35 |

The high token group was 1.77 damage below Java on average, with a signed win-rate difference of +0.25 points. The high creature group was 0.39 damage below and 2.20 win points above. Large creatures use a front-face numeric power of at least five. These sets do not reproduce a general excess of 4–11 damage from token-heavy decks. The Java logs lack board snapshots, individual block choices and hand contents. They cannot establish whether a given answer was held or drawn. No blanket token or attack penalty was applied.

A cast comparison did reveal a problem specific to timing. The simulator held positive team pumps until after blocks, leaving sorceries uncast. `PumpAllAi.checkApiLogic` and `ComputerUtilCard.shouldPumpCard` (lines 1444–1500) check whether a creature would attack before playing such a sorcery. The new policy forecasts attackers without assigning planeswalker targets and checks the affected creatures. Instant-speed combat tricks still wait for combat. Using spells with a leading PumpAll or a Pump defined on a creature group, casts by turn eight per decided game rose from 0.011 to 0.022 on precons (Java 0.018) and from 0.032 to 0.076 on older decks (Java 0.057). They now overshoot in both groups. The final Forge policy cast 0.107 and 0.029 spells per game whose leading effect was DestroyAll, DamageAll or ChangeZoneAll, against 0.117 and 0.047 in Java. These are coarse effect categories. Some mass changes are beneficial. The AI still uses a simplified net board value for sweepers and a limited search for gang blocks, chumps, removal and tricks.

Landfall traces of the round-three limit records explain the exceptional boards. With one copy and 16 lands returning simultaneously, the script queued 16 additional copies, giving 17. Later separate entries yielded 34, 68, 136 and 272. In a separate game 32 ready copies reached 128 after two land entries. Only 32 could attack that turn. The next two simultaneous entries each saw 128, consistent with a total of 384 before losses. Token multiplication and summoning sickness in those cases matched the scripts. Attack taxes now check the defender, available mana and per-attacker cost before declaration, following `AiAttackController.doAssault`. They can keep a finite large board alive longer.

### Final benchmarks

Each script row uses 200 games per pair with balanced starts, including both card-use policies before and after. The before records are the round-three measurements. Main is the unchanged 100-game-per-pair baseline at `601891c`. Java supplied 10 or 20 games per pair. Figures use the same `report.py` conventions described above, including exclusion of records without winners. The two sets are development samples. Differences of a fraction of a point do not establish generalization. Timings exclude loading, compilation and output and include contention from concurrent work.

#### 30 precons, 90 pairs

| Run | Deck error | Pair error | Damage through turn 8 | Damage error | Seat turns | ms/game |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | — | — | 15.58 | — | 10.10 | — |
| Main | 7.15 | 15.28 | 14.16 | 3.63 | 11.20 | — |
| Round three, forge | 7.44 | 12.28 | 14.66 | 2.23 | 10.88 | 3.09 |
| Round four, forge | 7.23 | 12.45 | 14.70 | 2.29 | 10.86 | 4.63 |
| Round three, all | 6.90 | 12.28 | 14.75 | 2.35 | 10.88 | 3.21 |
| Round four, all | 6.39 | 12.15 | 14.80 | 2.33 | 10.81 | 4.76 |

#### 12 older decks, 46 pairs

| Run | Deck error | Pair error | Damage through turn 8 | Damage error | Seat turns | ms/game |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | — | — | 18.78 | — | 9.15 | — |
| Main | 4.76 | 10.11 | 18.73 | 2.07 | 8.88 | — |
| Round three, forge | 4.12 | 8.49 | 17.60 | 2.99 | 9.22 | 2.53 |
| Round four, forge | 4.46 | 8.66 | 17.98 | 2.60 | 9.10 | 3.36 |
| Round three, all | 4.19 | 9.05 | 17.71 | 3.23 | 9.21 | 2.62 |
| Round four, all | 3.88 | 8.54 | 18.12 | 2.90 | 9.09 | 3.46 |

For precons the Forge policy cast a commander at least once in 80.5% of observations, first on turn 6.07 with 0.438 repeats per game. Java had 77.5%, 5.94 and 0.373. For older decks these figures were 77.1%, 5.39 and 0.227 against 79.0%, 5.25 and 0.270. The unrestricted policy reached 83.2%, 6.05 and 0.453 on precons and 77.8%, 5.37 and 0.231 on older decks.

### Stress and limits

All 5,000 randomized games at seed 20270105 completed, averaging 8.66 ms with invariant checks, with no crash, violated invariant or limit. Earlier passes exposed a missing flying counter on return, an ignored total mana-value ceiling for graveyard returns, an unsupported conditional counter applied unconditionally and an unsupported attack restriction applied too widely. The simulator now bounds cumulative work using field, pending and stack sizes, retaining a 12,000 action backstop. The raw ceilings increased from 350 battlefield objects and 500 queued items to 2,048 and 4,096, with a cumulative work budget of 8 million. This change accommodates finite bursts and contributes to the improved completion rate. It does not eliminate exponential boards.

Every one of the 29 previous limit records completed on replay. Among 54,400 final benchmark games, 54,365 had a winner, 33 were completed draws, two hit the work limit and none crashed. Both were precon pair 3/10, seed 831496, once in each mode. An extra landfall trigger tripled the number of copies on early entries. An attack tax later restricted how many could attack. The final two entries on global turn 23 saw 620 then 1,240 copies. The budget stopped the game with 1,637 permanents and 879 queued items. Neither run earned win credit.

**Recommendation — retain the existing default pending a fresh independent evaluation.** Both policies outperform main on matchup error in these two sets. The Forge policy improved precon deck error from 7.44 to 7.23, still above main's 7.15, and matchup error rose 0.17 points from round three on each set. The unrestricted mode did better here on win-rate errors but departs from the verified Forge action filter. The unseen-deck question remains open. Remaining commander gaps, timing differences, extreme board costs and actual browser loading need attention before a default switch.

## Four-player Commander development baseline

Use four independent seats for new headless Commander research. Browser Matchups still uses duels. A directory with both files defaults to `pods.json`. An explicit path selects the desired schedule. Each pod row is `[a,b,c,d,seed]` with deck indices in seat order. Example commands with `FORGE_TOOLS` already set are below.

```sh
nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/pod-dev" 20 > /tmp/pods.jsonl
nice -n 15 node --experimental-strip-types scripts/script-pool.mjs stress 3000 20270105 4
```

The pod runner preserves the input `seed` for scoring, starts game `i` at `gameSeed = 1 + 31 * seed + 7919 * i` and rotates the start using the unsigned game seed modulo four. That gives each seat five starts in 20 games. Java picks its own start. Use a one-row schedule, one game and `SEED=<gameSeed>` for a replay. The emitted `p`, `names`, `win`, `status`, `first`, global `turns` and four `s` entries follow the table runner. Each `dmg` entry is an own turn, amount and defending seat. The script runner also includes final `life` and `lost` with the **game end** turn and cause. Use `s[i].t` for personal turns. A draw or safeguard produces a null winner.

### Rules and policy

- Forge 2.0.14's `mulligan/MulliganService.java:29–40`, `LondonMulligan.java:35–40` and `phase/PhaseHandler.java:219–223` give pods one free redraw and the first player a draw. The first redraw still counts in mulligan observations. The stack queues active-player triggers first and other seats' triggers around the table. Responses start with the caster after casting and the active player after resolution. Surviving seats keep their original indices.
- `Game.java:859–1011` and rule 800.4 guide simultaneous departures. Owned objects disappear, control grants end, foreign objects still controlled by the departing player go to exile, and spells and abilities are removed as appropriate. Surviving controllers see leave events without a graveyard move. The active player or next survivor inherits the monarch and initiative. Commander damage uses the physical commander and victim across zone and controller changes. Empty draws, life and commander damage are checked together. Next-turn durations expire as skipped seats pass.
- `TriggerAttacks`, `TriggerAttackersDeclared`, `AttackRequirement`, `ChooseGenericEffect.resolve` and `VoteEffect.java:52–178` inform defender-specific triggers, goad, choices and votes. Attack costs are paid by defender group. Each defender blocks its own attackers. Myriad copies enter attacking the other opponents without being declared again. Player targeting checks hexproof separately from effects for each opponent.
- `AiAttackController.java:198–238,768–838,889–938,1279–1338` and `ComputerUtil.java:2928–2970` score public boards, forecast loss, low life, monarch and initiative. The seeded choice is among opponents within 10 plus the global turn of the best score. The normal plan focuses on one defender, with planeswalker assignments, forced attacks and creatures entering combat able to split damage. `ComputerUtilCard.getBestPlaneswalkerToDamage` guides walker priority. `AiAttackController.notNeededAsBlockers` and `ComputerUtil.predictNextCombatsRemainingLife` motivate checking each possible counterattack separately. The port reserves blockers greedily and omits Java's full search and deck profiles.
- `ComputerUtilCard.evaluateRemovalTargetPriority`, `DamageDealAi`, `DestroyAllAi.doMassRemovalLogic`, `ChoosePlayerAi`, `VoteAi` and `ComputerUtil.vote` guide removal, lethal damage, sweeper timing and supported political hints. Forge's mass removal path returns on its first opponent comparison. Comparing one army with all three opposing armies together would overvalue symmetric wipes. Random voting without a hint and random choices use the game generator. No deck identities or measured win rates affect decisions.
- `play(...).result.perSeat` freezes observations at elimination, including `ownTurns`, cause and board. Unreached checkpoints such as turn-four lands remain null. `lossInsights(results, seat)` reports decided games, wins and win-rate shortfall per observed problem against the equal-seat rate (25% in pods, 50% in duels). These are associations. Problems overlap and the observations cannot establish causation.

### Development comparison

The development schedule contains 600 lineups from 40 decks. The initial script run used the instrumented original rules at `4a0a2f0`. It attempted 20 games per lineup and recorded 11,957 wins, 35 draws and seven limits. One crash left no record. Replaying that seed showed that sacrificing the permanent granting exile permission returned the spell before it could reach the stack. The updated run uses the same schedule and seeds. The table runner played 5,600 games across 280 lineups (every third plus the rest of the first 120), covering all available reference seeds. Both runners followed the same seed schedule, with different starting-player logic.

The following tables use only decided games for lineups with a decided Java result. I checked all four deck indices and names in seat order for every matched record. The local `pod.py` scorer pools wins by deck for mean absolute gap in percentage points. For log loss and multiclass Brier score it adds one win per seat within each lineup before normalizing. Lower is better for all three measures. A tied favourite counts as a hit. The uniform baseline has no unique favourite. The single-observation variance correction was guarded against division by zero and the corrected RMS estimate is omitted. The Java run was still in progress, so these scores are provisional.

At the scoring cutoff Java had 45 decided games across 45 different lineups and all 40 decks. The mean Java time was 115.4 seconds per game. Every Java result has one observed winner, so using it to predict itself would be misleading.

| Prediction | Matched games | Deck gap | Log loss | Brier | Favourite hit |
| --- | ---: | ---: | ---: | ---: | ---: |
| Even seats | — | 13.00 | 1.3863 | 0.7500 | — |
| Table engine | 900 | 16.39 | 1.4356 | 0.7856 | 24% |
| Scripts before | 895 | 14.59 | 1.4676 | 0.7604 | 36% |
| Scripts after | 900 | 15.19 | 1.4100 | 0.7486 | 51% |

Rounds are the largest personal turn count. The first two exits are estimated with the two smallest personal counts, including ties. First win means the starting player's share of wins. The last two columns give cumulative lands played, spells cast and combat damage dealt for seats reaching the listed turn.

| Engine | Global turns | Rounds | First exit | Second exit | First win | Keep | Through 6 | Through 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Java | 46.04 | 13.49 | 8.93 | 10.76 | 22.22% | 6.96 | 5.15 / 4.72 / 6.77 | 7.31 / 9.89 / 29.53 |
| Table | 44.35 | 13.44 | 7.90 | 10.10 | 27.78% | 6.69 | 5.19 / 5.40 / 7.56 | 7.39 / 10.53 / 33.04 |
| Before | 42.30 | 12.99 | 7.16 | 9.68 | 28.27% | 6.73 | 5.15 / 4.81 / 7.81 | 7.55 / 10.38 / 36.97 |
| After | 50.87 | 14.80 | 9.62 | 12.14 | 24.22% | 6.95 | 5.18 / 4.82 / 5.65 | 7.56 / 10.14 / 22.67 |

Mean land plays, casts and combat damage **on** each personal turn among seats that reached it are below. Later turns have fewer observations. The table adapter measures net combat life loss and estimates kept size from mulligan count. Java and the script runner log individual damage and actual kept size.

| Turn | Java | Table | Before | After |
| ---: | --- | --- | --- | --- |
| 2 | 1.02 / 0.52 / 0.04 | 1.00 / 0.63 / 0.05 | 1.00 / 0.56 / 0.05 | 1.00 / 0.56 / 0.05 |
| 4 | 0.82 / 0.96 / 1.32 | 0.84 / 1.12 / 1.20 | 0.83 / 0.96 / 1.27 | 0.84 / 0.95 / 0.97 |
| 6 | 0.66 / 1.23 / 3.04 | 0.66 / 1.29 / 3.54 | 0.67 / 1.20 / 3.60 | 0.68 / 1.18 / 2.52 |
| 8 | 0.55 / 1.30 / 4.48 | 0.55 / 1.31 / 6.13 | 0.59 / 1.33 / 6.17 | 0.61 / 1.34 / 3.85 |
| 10 | 0.50 / 1.47 / 7.89 | 0.51 / 1.26 / 7.78 | 0.58 / 1.39 / 11.01 | 0.59 / 1.42 / 5.76 |
| 12 | 0.57 / 1.54 / 6.92 | 0.47 / 1.15 / 7.51 | 0.61 / 1.35 / 8.96 | 0.59 / 1.36 / 7.04 |
| 14 | 0.40 / 1.20 / 8.76 | 0.48 / 1.08 / 6.54 | 0.59 / 1.28 / 8.55 | 0.58 / 1.35 / 11.40 |

The Java records lack board snapshots and a running life log. The **leader proxy** starts each seat at 40, subtracts only recorded combat hits in turn order and credits damage aimed at the highest estimated life among opponents at the start of that attack. Ties give fractional credit. Repeat damage hits a victim of that seat's preceding damaging turn, conditional on a prior hit. Both shares use only the common window through the smallest personal turn count. They measure damage destinations, so blocked attacks are invisible. Opponents hit counts distinct victims over the whole game, averaged across all seats.

| Engine | Leader proxy | Repeat damage | Opponents hit | Losses by life / commander / library / other |
| --- | ---: | ---: | ---: | --- |
| Java | 26.8% | 59.6% | 1.83 | 129 / 5 / 0 / 1 |
| Table | 15.5% | 57.8% | 2.15 | No cause field. 2,667 ended at zero life or less, 33 above zero |
| Before | 5.7% | 91.2% | 1.80 | 2,614 / 58 / 13 / 0 |
| After | 20.0% | 60.5% | 1.85 | 2,578 / 94 / 28 / 0 |

The original plan kept attacking the same opponent and eliminated the first seat early. Forge's threat choice and independent counterattack estimates brought repeated damage and opponent counts close to Java. The free mulligan brought kept size close. Damage now builds too slowly through turn ten and the second exit is late. Some attacks depend on unsupported evasion, team buffs or triggers. The logs cannot separate those effects from the port's simplified trades and blocker forecasts.

### Duel regression

Each version played 100 games per pair at identical seeds. The wide set has 90 pairs and 900 Java games. The older comparison set has 46 pairs and 920 Java games. Every script game completed. Errors are mean absolute win-rate gaps in percentage points, using decided games.

| Set | Script games | Deck gap before → after | Pair gap before → after | Mean own turns before → after | Changed records | Changed winners |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| engine-wide | 9,000 | 7.327 → 6.927 | 12.475 → 12.347 | 10.83 → 10.77 | 630 | 138 |
| engine-compare | 4,600 | 5.612 → 5.594 | 8.835 → 8.814 | 9.09 → 9.09 | 28 | 5 |

Duels keep the same random start, mulligan cost, first draw skip, target scoring, attack policy and output format. They share rules fixes. Traces showed an opponent-only damage alias hitting the caster (comparison pair 39, seed 158381), a skipped second library search (wide pair 12, seed 783982) and a missing player choice followed by effects on the chosen player (wide pair 19, seed 79191). Other shared corrections cover attack and defending-player predicates, scoped mass effects, token recipients, group choices, physical commander identity, empty draws, flip returns, copy retargeting and moving an exiled spell onto the stack before sacrificing its source of permission. The counts above compare complete JSON records. Only selected differences were traced individually.

### Limits and recommendation

All runs used the Forge action filter. The first checked 3,000-game run found seven action limits. Replays exposed a returning creature that needed its flipped face and copies retargeting a pending copy spell. The interpreter now supports one-way flip and uses the exclusion in `CopySpellAbilityAi.java:61`. The manifest check stamps each physical card in its final zone at stable priority boundaries and after departure. A card with a departed owner must be absent. A surviving physical card must appear once and keep its owner and underlying definition. The check also rejects abilities and battlefield objects controlled by departed seats.

The cumulative work budget scales from 8 to 16 million and the action budget from 12,000 to 24,000 for twice as many seats. The global turn ceiling is 60 per initial seat. The 2,048 battlefield and 4,096 stack-plus-pending ceilings stay fixed because mass events and combat searches can grow quadratically. These are deterministic work limits. They do not guarantee a wall-clock deadline. The common filter and continuous-effect paths avoid redundant scans, including full-board scans for single-object attachments.

The final checked stress run completed 3,000 of 3,000 random four-deck games at seed 20270105. It had zero crashes, invariant failures and limits, averaging 20.17 ms with a 365.43 ms maximum. The extra zone checks exceed the 15 ms target. The timings below measure the ordinary game loop on the development schedule, excluding loading, compilation and output. The initial run's crash interrupted timing, so its 19.69 ms figure covers only the remaining 6,119 games.

The final run averaged **14.03 ms/game** with a 2,023 ms maximum. Of 12,000 games, 11,989 had a winner, one drew, two reached the work limit and eight reached the object limit. The limit rate was 0.083%. No game crashed. Each seat started 3,000 games. These low-priority timings include contention from concurrent work.

**Use pods as the headless development baseline and keep them out of the UI for now.** The new policy improved log loss, Brier score and favourite hits against the initial simulator and table engine on this sample. The deck gap grew compared with the initial simulator, and uniform predictions still have a smaller deck gap and lower log loss. One Java game per lineup makes these rankings fragile. Re-score after the reference run finishes and check unseen decks before relying on pod probabilities. Remaining gaps include unsupported card scripts and alternative wins, extra votes and uncommon political choices, simplified replacement and trigger ordering, limited response windows, approximated block and sweeper decisions, and long tails on large token boards.

## Four-player follow-up • Forge attack decisions and the runtime tail

This follow-up compares the same 600 four-seat lineups and 20 seeds per lineup with the previous script baseline at `f3632f4`. It leaves the UI alone. The policy does not inspect opposing hands or use deck names, card names or parameters fitted to the reference wins.

### Source audit and behavior

- In Forge 2.0.14, `SimulateMatch.java:115–153` names the seats Ai(1) through Ai(4) and accepts per-seat `-a` overrides. The seat number supplies the avatar index. With no override, `GamePlayerUtil.java:72–99` uses the saved `UI_CURRENT_AI_PROFILE`, whose shipped preference is Default. The reference records do not report command-line overrides or preferences. The port assumes the shipped profile for all seats.
- `forge-gui/res/ai/Default.ai` sets PLAY_AGGRO false and CHANCE_TO_ATTACK_INTO_TRADE to **0**, overriding the 40 in `AiProps`. Its tapped-out flag is false, its lower-pressure check true and the extra chance against open mana 30%. The latter checks cannot enable a trade with a zero initial chance. Both evasion predictions are on. The profile also avoids certain blocks, reserves postcombat mana at 100%, and has a 65% chance to delay eligible tricks. The port reserves mana for a postcombat play and still simplifies trick timing.
- `Match.java:327`, `PlayerControllerAi.java:72–73` and `Deck.java:785–805` identify slower decks by a nonland average above three. Java divides integers and counts distinct entries in main and command. The simulator uses compiled definitions and omits the deck-name shortcut.
- `AiAttackController.java:347–497,578–765,1007–1266,1369–1550` covers strongest-first blocker release, lethal assaults, lone exalted attacks and five ordinary aggression levels. Races compare life divided by projected damage. Attrition pairs potential blockers including tapped creatures that can untap, with evasion considered first. There is no method named `doesHumanHaveEnoughBlockers` in this source tree. The corresponding decisions are in `doAssault`, `declareAttackers` and `SpellAbilityFactors`. `ComputerUtilCombat.java:171–190,1141–1250,2367` motivates forecasting attack-only stat changes and untargeted attack pumps before committing. Forecasts leave the real attackers unchanged.
- `ComputerUtil.java:2928–2970,3181–3235` evaluates a public board and checks **separate** possible attacks, reusing defenders across hypothetical combats. The threatening opponent contributes squared projected life loss, with lethal danger capped at 20 below zero. The port considers commander danger and public creature modifiers from `CreatureEvaluator.java:31–223`. It uses greedy block forecasts. It does not simulate every activation, attack cost, stack response or gang block in each hypothetical combat.
- `AiBlockController.java:610–644,1275–1361` allows seeded defensive trades for eligible blockers with enough creatures or a replacement in hand. Java integer division makes the nominal 30–70% profile range yield 35% at 40 life and 65% at ten life or less. The separate planeswalker save roll is 70%. The port matches these probabilities, without attempting to reproduce Java's RNG stream.

### Library losses

Replaying the previous run's 393 library losses across all 12,000 games gave a median of 16 personal turns and 60 global turns at game end. The earliest losses occurred before turn ten. Of those losing seats, 116 had moved cards out of the library through Explore. A draw outside a script effect was the final failed draw in 154 cases. The other common final sources included Kindred Discovery (49), Tatyova, Benthic Druid (28) and Teval's Judgment (22). Those are trace labels, not policy rules. A final failed draw does not establish which earlier effect depleted the library.

`ExploreAi.shouldPutInGraveyard` and `ComputerUtilMana.getAvailableManaSources` now guide pod Explore decisions. A full hand alone no longer causes discards. With two or fewer producing lands and none in hand, dig for land. Otherwise compare mana value to predicted sources plus two. Following `DrawAi.java:505–513`, voluntary direct draws that would leave three or fewer cards are declined. Mandatory draws still happen. Compound effects, repeated draws during one resolution, self-mill and opposing effects can still empty a library.

Across the full schedule, library losses fell from 393 to 335. The median personal count remained 16. Explorers of the Deep fell from 113 to 53 library losses, while Teval accounted for 66 in the revised run. These describe the full schedule. The smaller Java-matched subset saw a slight increase.

### Development comparison

At the cutoff there were 74 decided Java games from 74 different lineups covering 40 decks. The table engine's existing 5,600-game run covered every one. Both script versions played all 12,000 games. Each predictor had exactly 1,480 decided games on those 74 lineups. All names and deck indices matched in order. Java averaged 146.4 seconds per game. Scoring uses the same per-seat add-one smoothing, tied-favourite convention and deck gap in percentage points as above.

| Prediction | Deck gap | Log loss | Brier | Favourite hit |
| --- | ---: | ---: | ---: | ---: |
| Uniform | 14.78 | 1.3863 | 0.7500 | — |
| Table | 16.57 | 1.4859 | 0.7958 | 31% |
| Previous scripts | 12.98 | 1.3765 | 0.7287 | 50% |
| Revised scripts | 14.12 | 1.4027 | 0.7546 | 34% |

Each bootstrap sample draws 74 Java games with replacement and uses the same draws for every predictor. The intervals are the 2.5th and 97.5th percentiles of 10,000 paired resamples with seed 20270105. They condition on the simulated probabilities, so they omit Monte Carlo uncertainty in the 20 predictions per lineup and do not correct for shared decks. A negative difference favours the revised scripts.

| Comparison | Log loss [95% interval] | Brier [95% interval] |
| --- | --- | --- |
| Revised | 1.4027 [1.2658, 1.5469] | 0.7546 [0.6863, 0.8239] |
| Revised minus uniform | +0.0164 [−0.1205, +0.1606] | +0.0046 [−0.0637, +0.0739] |
| Revised minus table | −0.0831 [−0.2058, +0.0441] | −0.0412 [−0.0970, +0.0161] |
| Revised minus previous | +0.0262 [−0.0545, +0.1095] | +0.0259 [−0.0135, +0.0648] |

The exit estimates use the two smallest own-turn counts. The last two columns give cumulative land plays, spells cast and combat damage among surviving seats.

| Engine | Turns | Rounds | First exit | Second exit | Starter wins | Keep | Through 6 | Through 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Java | 47.27 | 13.70 | 9.30 | 11.16 | 29.73% | 6.96 | 5.18 / 4.78 / 6.90 | 7.37 / 10.01 / 27.29 |
| Table | 44.39 | 13.50 | 7.86 | 10.05 | 26.76% | 6.68 | 5.18 / 5.39 / 7.58 | 7.37 / 10.48 / 33.48 |
| Previous | 51.51 | 14.98 | 9.77 | 12.30 | 25.07% | 6.95 | 5.20 / 4.82 / 5.53 | 7.57 / 10.15 / 21.59 |
| Revised | 52.84 | 15.34 | 10.03 | 12.65 | 26.01% | 6.95 | 5.20 / 4.82 / 5.01 | 7.58 / 10.16 / 20.59 |

Per-turn land plays, casts and combat damage use the same survival condition.

| Own turn | Java | Table | Previous | Revised |
| ---: | --- | --- | --- | --- |
| 2 | 1.01 / 0.53 / 0.04 | 1.00 / 0.64 / 0.05 | 1.00 / 0.56 / 0.05 | 1.00 / 0.56 / 0.05 |
| 4 | 0.84 / 0.96 / 1.24 | 0.84 / 1.11 / 1.21 | 0.84 / 0.96 / 0.94 | 0.84 / 0.96 / 0.86 |
| 6 | 0.66 / 1.23 / 3.07 | 0.65 / 1.28 / 3.57 | 0.68 / 1.19 / 2.46 | 0.68 / 1.18 / 2.24 |
| 8 | 0.56 / 1.30 / 4.25 | 0.55 / 1.29 / 6.20 | 0.61 / 1.35 / 3.65 | 0.61 / 1.36 / 3.44 |
| 10 | 0.53 / 1.46 / 7.30 | 0.50 / 1.25 / 7.89 | 0.58 / 1.42 / 5.40 | 0.58 / 1.42 / 4.99 |
| 12 | 0.59 / 1.46 / 5.58 | 0.48 / 1.15 / 7.51 | 0.58 / 1.37 / 6.64 | 0.57 / 1.39 / 6.66 |
| 14 | 0.48 / 1.26 / 9.04 | 0.48 / 1.07 / 6.48 | 0.59 / 1.31 / 10.43 | 0.57 / 1.31 / 8.08 |

The leader proxy still uses only combat damage through the common turn window. The Java records omit 5 loss causes.

| Engine | Leader proxy | Repeat damage | Opponents hit | Life / commander / library / other / unknown |
| --- | ---: | ---: | ---: | --- |
| Java | 24.2% | 57.9% | 1.83 | 207 / 9 / 0 / 1 / 5 |
| Table | 15.4% | 58.4% | 2.14 | 4,385 at nonpositive life and 55 above zero, no cause field |
| Previous | 20.2% | 61.1% | 1.84 | 4,258 / 140 / 42 / 0 / 0 |
| Revised | 20.3% | 62.7% | 1.79 | 4,277 / 120 / 43 / 0 / 0 |

The revised policy moved the leader proxy slightly closer. The midgame gap grew even though land and spell counts stayed close. A separate 1,200-game experiment with `ComputerUtilCard.useRemovalNow` also failed to close the gap and was dropped. The reference data cannot distinguish missing attackers from profitable blocks, damage prevention or missing script effects. Record declared attackers, eligible creatures, blockers and combat power in a later Java run to separate those causes.

### Duel checks and runtime

The paired duel regression at 100 games per pair was byte-for-byte identical to `f3632f4`. All 9,000 wide and 4,600 comparison games completed. The wide deck and pair gaps remained 6.927 and 12.347 percentage points against 900 Java games. The comparison gaps remained 5.594 and 8.814 against 920 Java games. The respective mean personal turn counts remained 10.77 and 9.09.

Profiling identified repeated layer scans during landfall copies, repeated trigger-multiplier searches and validity checks on entire token armies. The interpreter now distinguishes grants that can observe entry from other abilities, reuses the trigger-multiplier list per event, skips known-inapplicable land triggers and counts common validity expressions without allocating a filtered list. It checks every alternative for a required controller before excluding an opponent. Counter activations use a single battlefield scan per response window. The action, work and object budgets are unchanged.

The separate checked stress run at seed 20270105 completed 3,000 four-deck games with no crashes, invariant failures or limits. It averaged 20.26 ms and peaked at 497.51 ms including zone checks.

The full development run averaged **14.78 ms/game** (median 11.58, p95 29.90, p99 54.13, maximum 722.10). Completed games peaked at 569.84 ms. The preceding version averaged 14.03 ms and peaked at 2,023 ms. The game loop excludes startup, compilation and output. The machine was shared, so these are observations, not wall-clock guarantees. The 120 consecutive batches of 100 games averaged 1.478 seconds serially. Assigning the measured durations to the next available one of four workers gives an idealized mean of 0.402 seconds and a maximum of 0.960 seconds. This excludes startup, scheduling, serialization and contention. No four-worker test was run because of the three-core limit.

All seats started exactly 3,000 times. There were 11,977 wins, three draws, 17 object limits and three work limits. The 20 limits (0.167%) exceed the 0.1% goal and the previous ten. Nineteen involved Desert Bloom, which had the longest mean games at 25.50 ms, followed by Painbow at 17.06 and Growing Threat at 16.72. Replays showed exponential landfall copies. The remaining limit at seed 3106449 came from a Goblin army exceeding 2,048 permanents. The pre-declaration forecast can apply opposing attack penalties too broadly when a third party owns the effect. Forge's `ComputerUtilCombat.combatTriggerWillTrigger` at lines 732–787 also has limited defender information before declaration. The actual trigger checks the attacked player.

**Recommendation.** Keep the prior policy as the prediction benchmark. The revised port is useful for testing specific Forge decisions, and the runtime optimizations brought the observed maximum under one second without reducing the budgets. Revised point estimates beat the table engine on both probability scores, but every paired interval for the revised policy spans zero. Damage through turn ten remains too low, and the first two exits are later. Reassess with at least 200 Java games and independent decks before using four-seat win estimates in the UI.

## Commander coverage round

This round raised script coverage by general mechanism following Forge 2.0.14 Java semantics, ranked over the whole Commander-legal pool with commanders first and popularity weight second, without card-name rules. Both targets (at least 60% of commanders and 80% of popularity weight) were reached.

### Coverage before and after

| Measure | Before (`e1af553`) | After (`bd5360e`) | Change |
| --- | ---: | ---: | ---: |
| Card fronts | 15,957 / 31,782 (50.21%) | 21,206 / 31,782 (66.72%) | +5,249 (+16.51 pp) |
| Potential commanders | 1,272 / 3,471 (36.65%) | 2,092 / 3,471 (60.27%) | +820 (+23.62 pp) |
| Popularity weight | 334,579,822 / 482,927,718 (69.28%) | 395,242,927 / 482,927,718 (81.84%) | +60,663,105 (+12.56 pp) |
| Precon cards (30 decks) | 1,669 / 2,520 (66.23%) | 1,930 / 2,520 (76.59%) | +261 (+10.36 pp) |
| Older deck cards (12 decks) | 601 / 776 (77.45%) | 668 / 776 (86.08%) | +67 (+8.63 pp) |
| Development commanders | 29 / 40 | 32 / 40 | +3 |

Both development sets have zero missing scripts (precons: 587 partial, 3 none; older decks: 108 partial, 0 none).

### Mechanics added

- **Statics and permissions**: `AffectedZone` (`Stack`/`Library`/`Graveyard`/`Exile`) with `MayPlay` (`MayPlayLimit`, `MayPlayIgnoreColor`, `MayPlayAltCost`, `MayPlayRaiseCost`), `ValidSA` cost and cast-permission filters (`ReduceCost`, `RaiseCost`, `CantBeCast`, `CantBeActivated`, `CantPlayLand`, `CastWithFlash`, `CantTarget`, `CantChangeLife`, `CantAttack`/`CantBlock`), `AddSVar`, type/color removal and overwrite (`RemoveCardTypes`, `RemoveCreatureTypes`, `RemoveLandTypes`, `OverwriteColors`, `SetColor`, `AddAllCreatureTypes`), and `PumpZone=Graveyard` flashback grants.
- **Effects and replacements**: `Effect` with `RememberObjects`, triggers, replacements, and `Duration` lifetimes; `ChangeTargets`; `DividedAsYouChoose`; `Phases`; `RemoveCounter`; `RemoveAllAbilities`; `AnimateAll` and `TapOrUntap`; `Clone` and `Goad`; `GenericChoice` and `KWChoice`; `ChooseCard` and `ChoosePlayer`; `Manifest`, `Amass`, `Discover`, `Airbend`, `Earthbend`, `RingTemptsYou`, `Incubate`, `AlterAttribute`, `Fog`, `WinsGame`/`LosesGame`, `Imprint`, and `ManaReflected` `Is`/`Produced`; `DamageDone`, `Moved`, `Untap`, `AddCounter`, `GainLife`, and `Draw` replacements.
- **Costs, triggers, and keywords**: `Return`, `Exile`, `PayLife<X>`, `PayEnergy`, `RemoveAnyCounter`, and `AlternateAdditionalCost`; `TapsForMana` static doublers, `TriggersWhenSpent`, `SpellCastOrCopy`, `AbilityCast`, `DiscardedAll`, `LifeLost`, `DamageDealtOnce`, `TokenCreatedOnce`, `Scry`, `RingTemptsYou`, `CommitCrime`, `Exhaust`, and `FirstTime` / `ResolvedLimit` per-turn limits; `Storm`, `Cumulative upkeep`, `Echo`, `Offspring`, `Madness`, `Mayhem`, `Warp`, `Web-slinging`, `Firebending`, `Station`, `Extort`, `Riot`, `Buyback`, `Spectacle`, `Surge`, `Delve`, `Dash`, `Rebound`, `Umbra armor`, `Bushido`, `Evolve`, `Undying`, `Living metal`, `More Than Meets the Eye`, `Saddle`, `Casualty`, `Modular`, `Fabricate`, `Soulshift`, `Infect`, `Toxic`, `Shield`/`Stun` counters, `Protection from everything`, and `MayEffectFromOpeningHand`.

### Audits and stability

Eleven consecutive manual audits each sampled 60 newly diagnostic-free cards (30 commanders and 30 non-commanders) against their Forge scripts and Java implementations, fixing all discovered root causes and adding synthetic regression tests before re-sampling with a fresh seed:

| Audit round | Seed | Errors / 60 (Cmd / Non) | Key root-cause fixes |
| ---: | ---: | :---: | --- |
| 1 | `20260701` | 10 (6 / 4) | `CopyPermanent` `SetPower`, `ChooseCard` `WorstCard`, `Effect` draw replacement, `RaiseCost` `ValidTarget`, `PayLife<X>` SVar, `Obzedat` LKI return, player `CounterAddedOnce`, `UnlessCost` bounce, `RepeatEach` remembered, Role SBA |
| 2 | `20260702` | 8 (4 / 4) | `AsLongAsInPlay` immediate expiry, `Moved` `Exile` `ExiledWithSource`, `ReduceCost` on X, `Dig` `RememberRevealed`, `ChooseType` `Basic Land`, `ChangeZone` `AttachedTo`, `ActivationPhases` ranges |
| 3 | `20260703` | 10 (5 / 5) | Stack `wasCastByYou`, `ResolvedThisTurn` root rule, `CopySpellAbility` `AddTypes`, `Hand` `MayPlayLimit`, dynamic `Valid` thresholds, card-level remembered, `!IsRemembered`, `Clone` target, one-shot `Command` `Effect`, `DamagedBy` |
| 4 | `20260704` | 7 (1 / 6) | Self `Discarded` trigger, `AffectedX` `Other` host, `AtEOT` `Hand`, multi-owner `Token`, `Effect` `CreateToken` replacement, `PutCounter` layers before `SubAbility`, `targetedBy` |
| 5 | `20260705` | 5 (4 / 1) | `RedSource` color filter, granted static abilities across layers, `ParentTarget` in multi-step branch, `PlayerCountOpponents` `HasPropertyLostLifeThisTurn` |
| 6 | `20260706` | 5 (3 / 2) | `Moved` replacement `SubAbility`, `ManaReflected` `Produced`, `GainControl` graveyard targeting, `ReduceCost` `Phases`/`PlayerTurn You`, resolving spell self-move |
| 7 | `20260707` | 4 (2 / 2) | Root-rule `ResolvedThisTurn` before `condition()`, `nonChosenCard` filter, targeted-player filtering on `*All` effects, `DestroyAll`/`DamageAll`/`Mill`/`SacrificeAll` AI opponent targeting |
| 8 | `20260708` | 11 (8 / 3) | `Number` math modifiers, `Player.Other` on `Seat`, `ValidSA` `ManaFromTreasure` fallthrough, comma-separated `CantBeCast` `EffectZone`, multi-step `Defined$ Targeted`, `AttackersDeclared` power, `greatestPower`, activated/triggered `CopySpellAbility`, `AnimateAll`/`PumpAll` player filter, `Taps` actor, `AttachAILogic:Curse` |
| 9 | `20260709` | 6 (4 / 2) | Case-insensitive `normalizeCounter()` preserving Title Case keywords, scoped `CardCounters`, `MayPlaySource` stack-to-field buffs and self-replacement, `Animate` layers before `SubAbility`, Charm self-tuck AI scoring |
| 10 | `20260710` | 5 (4 / 1) | Full-chain `recipients("Targeted")`, keeping `Effect` ETB replacements until after `enter()`, graveyard-return `event.after` mapping and self-sac target exclusion, GY exile into `CopyPermanent` AI, `Animate RemoveAllAbilities` removal scoring, `ControlledBy TriggeredActivator` |
| 11 | `20260711` | **3 (2 / 1)** | `TargetedPlayer$LifeLostThisTurn`, `GainControl Defined$ Self ValidTgts$ Opponent` reading `ctx.targets`, `CopyPermanent` AI avoiding legend-rule self-copies |

An initial 3,000-game randomized stress run (`scripts/script-pool.mjs stress 3000 20270201`) had zero crashes and zero invariant errors, with 2 turn limits caused by `Uba Mask` (`Dig` not linking exiled cards to `host.linked` and `enteredThisTurn` not set/cleared on exile moves). After fixing that cause and optimizing hot paths in `compile.ts`, `model.ts`, `mana.ts`, and `game.ts`, `stress 3000 20270201` completed **3,000 / 3,000** games with zero crashes, zero limits, and zero invariant failures in **5.89 ms/game** including invariant checks.

### One-on-one benchmarks

100 games per pair, balanced starts, `CARD_USE=forge`, measured sequentially on a single core at `nice -n 15` against `fg.engine-compare.jsonl` and `fg.engine-wide.jsonl`:

| Set | Run | Deck error | Pair error | Favored | Dmg8 (err) | Turns | Completed | ms/game |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 older decks (46 pairs) | Java | — | — | — | 18.78 (—) | 9.15 | — | — |
| 12 older decks (46 pairs) | Before (`e1af553`) | 5.61 | 8.84 | 35 / 46 | 18.03 (2.68) | 9.09 | 4,600 / 4,600 | 2.96 |
| 12 older decks (46 pairs) | After (`bd5360e`) | **4.35** | **8.25** | **37 / 46** | 17.60 (**2.65**) | 9.06 | 4,600 / 4,600 | **2.19** |
| 30 precons (90 pairs) | Java | — | — | — | 15.58 (—) | 10.10 | — | — |
| 30 precons (90 pairs) | Before (`e1af553`) | 7.33 | 12.47 | 64 / 90 | 14.62 (2.64) | 10.83 | 9,000 / 9,000 | 4.42 |
| 30 precons (90 pairs) | After (`bd5360e`) | **5.79** | **12.18** | **70 / 90** | **15.08** (**2.49**) | **10.51** | 8,998 / 9,000 | **3.10** |

The two unfinished precon games were both pair 3/10 (`seed 237571` and `seed 641440`, `limit work` from Scute Swarm token bursts). Paired matchup-gap change (`gap.py`): `-0.58` points (SE `0.58`) on older decks and `-0.30` points (SE `0.63`) on precons. Precomputed filter term codes, core type bitmasks, continuous layer masks, and hoisted static scans cut `ms/game` by 26% on older decks and 30% on precons relative to `e1af553` despite executing 16.5 pp more card scripts.

### Largest remaining gaps

| Ranking | Top remaining blockers |
| --- | --- |
| Commander, sole blocker | `kw Sneak` (9) · `param PersistentMana` (6) · `param ValidSA` (5) · `cost SubCounter` (4) · `param GainControl` (4) · `param PumpZone` (4) · `cost Sac` (4) · `kw Ninjutsu` (4) |
| Commander, with one other | `param ValidSA` (13) · `param ValidCreature` (12) · `static MustAttack` (11) · `face alternate` (8) · `static MinMaxBlocker` (8) · `param Max` (7) · `zone Graveyard` (7) · `zone Stack` (7) |
| Popularity, sole blocker | `kw Ninjutsu` (449,417) · `kw Suspend` (394,406) · `fx AddTurn` (368,834) · `zone All` (364,232) · `kw Shadow` (336,080) · `cost Draw` (279,675) · `param AIXMax` (270,513) · `param Target` (260,095) |
| Popularity, with one other | `param ValidCreature` (596,941) · `static MustAttack` (584,606) · `param Num` (497,098) · `expression SVar` (458,798) · `param ModeCost` (425,285) · `zone Graveyard` (423,931) · `param ValidSA` (414,200) · `count X` (401,327) |
| All fronts, sole blocker | `kw Suspend` (43) · `param GainControl` (37) · `kw Shadow` (34) · `cost SubCounter` (32) · `kw Bestow` (32) · `kw Banding` (32) · `defined player Targeted` (31) · `kw Foretell` (31) |
| All fronts, any count | `replace DamageDone variant` (197) · `param ValidSA` (190) · `param ValidCreature` (174) · `expression SVar` (168) · `static MustAttack` (156) · `param RememberObjects` (118) · `face alternate` (91) · `cost SubCounter` (89) |

## Four-player Commander after the coverage merge

The new baseline is the round-one attack and block policy on top of the expanded script interpreter from `a6c9c57`. The round-two voluntary draw checks and Explore decisions remain in pods. This section supersedes the policy recommendation above. It describes the headless runner only.

### Reproducing the combat comparison

```sh
nice -n 15 node scripts/script-sim.mjs combat "$FORGE_TOOLS/pod-dev" 3 > /tmp/combat.jsonl
nice -n 15 node scripts/script-combat.mjs < /tmp/combat.jsonl
```

The first command reads only the lineups with a completed `logs/<seed>.log.gz` in that input directory. It emits one JSON record per game, with the lineup seed and a row per observed combat turn. A count of zero reads only the Forge logs. The second command accumulates raw numerators and denominators for each group. Use `active / n`, `sent / eligible`, `blocked / attackers`, `damage / attackers`, `deaths / attackers`, `creatures / known` and `power / known`. No division by zero is necessary when a group has no observations.

- Forge 2.0.14 `GameLogFormatter.visit(GameEventAttackersDeclared)` and `visit(GameEventBlockersDeclared)` emit just one Combat prefix for a multiline event. The parser reads all continuation lines, including split attacks, multiple blockers, face-down IDs and explicit unblocked attackers. It counts direct combat damage to players and participating creatures put into the graveyard during combat. This includes removal during combat. It excludes extra-combat turns and turns that never reached declaration.
- The diagnostic observer snapshots all four armies immediately before declarations. It records actual declarations after attack costs, then blocks, damage and deaths. Creatures that enter attacking can deal damage without being declared. Power is printed or at resolution, **not** a reconstruction of counters, equipment and continuous effects.
- Ordinary Java creature resolutions usually omit IDs. The parser links casting seats to resolutions and binds IDs when an object first attacks, blocks, taps for mana or leaves. It handles fixed-size creature token batches. Ambiguous duplicate names, tokens of unknown quantity, uncertain control changes and untracked combatants exclude affected armies from subsequent inferred counts. Eligibility approximates sickness, haste, defender and visible mana taps. Silent entries, other taps and temporary effects can still be missed. Living opponents are estimated from logged life, so commander damage, alternate losses and players surviving at zero can affect those buckets.
- Direct counts remain usable when an army is unknown. Relative size compares creature count to the largest opposing army, only when all remaining armies are known. Those rows disproportionately describe earlier turns and simpler boards. Differences in total board size on this subset cannot establish a general shortage of creatures.

### Mechanic and policy checks

Seat-scoped searches use the relevant library for each player. A multi-target sweeper uses all selected seats. `AbilityUtils.getDefinedPlayers` distinguishes the current mode's targets from its parent's. `TriggerAttackersDeclared.setTriggeringObjects` keeps just the matching attackers and their defenders. A player leaving ends their grants of control, removes their owned phased-out cards and prevents command-zone triggers from reappearing under their control. Effects with an ordinary duration can outlive them and expire at their skipped turn. A single-faced copy of a transforming permanent retains its physical identity.

On turns 5–8, the simulator sent fewer attackers and dealt less damage per attacker. In the initial read of 113 Java logs, eligible flyers went in 75.1% of the time versus 75.8% here. Among creatures matched to deck scripts with implemented attack triggers, it was 52.6% of 171 eligible observations versus 45.5% of 885. The Java denominator excludes uncertain boards and the sample is small. Haste creatures attacked at least as often here. Block rates and deaths per attacker were close. There was no support for relaxing the block policy or making every deck more aggressive.

For the narrower test, `ComputerUtilCombat.predictPowerBonusOfAttacker` and `predictToughnessBonusOfAttacker` prompted a change to consider non-targeted attack pumps and attacking-only statics when comparing a possible trade. This uses a temporary view and leaves actual triggers to resolve once. `AiAttackController.declareAttackers` and `SpellAbilityFactors.calculate` supply forced-attack and combat-effect hints. The simulator still approximates conditional buffs, gang blocks and counterattacks. It does not see hidden opposing cards. The earlier broad aggression rewrite stayed out.

The **113 common log seeds** below have 337 completed simulator games per build from three attempts per lineup. The merged diagnostic run includes the elimination fixes and performance changes made before testing the narrow combat change. Its decisions use the restored round-one AI. The later run also includes rules fixes. The initial read omitted a few face-down IDs, which the final parser represents as opaque IDs. Java direct counts here use the corrected parser. Early means personal turns 1–4, middle 5–8 and late 9 onward.

| Group | Turns | Known boards | Attack % | Sent % | Blocked % | Damage/attacker | Deaths/attacker | Creatures | Power | Attackers/turn |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| all · Java | 5346 | 3276 | 35.5 | 43.5 | 21.3 | 3.74 | 0.18 | 1.06 | 2.64 | 1.00 |
| all · Merged | 17167 | 17167 | 34.2 | 41.9 | 19.8 | 3.49 | 0.18 | 2.51 | 5.88 | 0.97 |
| all · Final | 17093 | 17093 | 34.4 | 42.6 | 19.4 | 3.36 | 0.19 | 2.49 | 5.83 | 0.98 |
| early · Java | 1808 | 1754 | 11.7 | 63.5 | 2.3 | 2.33 | 0.03 | 0.23 | 0.44 | 0.14 |
| early · Merged | 5391 | 5391 | 12.7 | 58.2 | 3.6 | 2.28 | 0.01 | 0.33 | 0.54 | 0.15 |
| early · Final | 5391 | 5391 | 12.8 | 58.4 | 3.9 | 2.28 | 0.01 | 0.33 | 0.54 | 0.15 |
| middle · Java | 1761 | 1124 | 46.6 | 45.1 | 12.3 | 3.85 | 0.15 | 1.67 | 4.17 | 0.89 |
| middle · Merged | 5246 | 5246 | 41.2 | 39.8 | 11.7 | 3.45 | 0.14 | 2.20 | 5.07 | 0.79 |
| middle · Final | 5246 | 5246 | 41.3 | 40.1 | 11.7 | 3.46 | 0.14 | 2.20 | 5.07 | 0.79 |
| late · Java | 1777 | 398 | 48.7 | 34.9 | 26.6 | 3.79 | 0.21 | 2.97 | 8.01 | 1.99 |
| late · Merged | 6530 | 6530 | 46.3 | 41.8 | 23.8 | 3.59 | 0.21 | 4.55 | 10.95 | 1.78 |
| late · Final | 6456 | 6456 | 46.8 | 42.8 | 23.2 | 3.40 | 0.21 | 4.53 | 10.87 | 1.81 |
| opponents 3 · Java | 4197 | 3036 | 31.0 | 45.0 | 17.4 | 3.48 | 0.20 | 0.91 | 2.20 | 0.62 |
| opponents 3 · Merged | 13241 | 13241 | 29.2 | 37.3 | 17.3 | 3.18 | 0.19 | 1.73 | 3.94 | 0.58 |
| opponents 3 · Final | 13206 | 13206 | 29.4 | 38.0 | 17.3 | 3.14 | 0.19 | 1.71 | 3.89 | 0.59 |
| opponents 2 · Java | 733 | 177 | 50.2 | 36.3 | 24.8 | 3.91 | 0.19 | 2.90 | 8.15 | 1.83 |
| opponents 2 · Merged | 2462 | 2462 | 46.7 | 39.9 | 24.2 | 3.62 | 0.21 | 4.48 | 11.01 | 1.69 |
| opponents 2 · Final | 2431 | 2431 | 47.1 | 40.7 | 24.1 | 3.57 | 0.21 | 4.51 | 11.05 | 1.73 |
| opponents 1 · Java | 416 | 63 | 54.1 | 41.7 | 25.0 | 4.03 | 0.14 | 2.95 | 8.19 | 3.45 |
| opponents 1 · Merged | 1464 | 1464 | 58.1 | 55.5 | 20.0 | 3.89 | 0.15 | 6.22 | 14.88 | 3.24 |
| opponents 1 · Final | 1456 | 1456 | 58.6 | 56.4 | 18.6 | 3.54 | 0.15 | 6.13 | 14.74 | 3.24 |
| behind · Java | 942 | 942 | 10.2 | 40.1 | 5.2 | 4.27 | 0.06 | 0.35 | 0.87 | 0.12 |
| behind · Merged | 10144 | 10144 | 26.4 | 27.3 | 25.8 | 3.75 | 0.30 | 1.82 | 4.64 | 0.46 |
| behind · Final | 10106 | 10106 | 26.7 | 28.0 | 25.8 | 3.72 | 0.31 | 1.79 | 4.57 | 0.47 |
| equal · Java | 990 | 990 | 10.0 | 49.6 | 5.9 | 3.64 | 0.06 | 0.29 | 0.64 | 0.12 |
| equal · Merged | 4147 | 4147 | 25.2 | 39.8 | 18.8 | 3.50 | 0.19 | 1.18 | 2.73 | 0.42 |
| equal · Final | 4112 | 4112 | 25.2 | 40.1 | 18.0 | 3.48 | 0.19 | 1.15 | 2.67 | 0.42 |
| ahead · Java | 189 | 189 | 76.2 | 72.1 | 4.0 | 2.78 | 0.04 | 2.38 | 5.11 | 1.33 |
| ahead · Merged | 2876 | 2876 | 74.4 | 56.3 | 17.1 | 3.37 | 0.13 | 6.85 | 14.80 | 3.53 |
| ahead · Final | 2875 | 2875 | 74.5 | 57.0 | 16.7 | 3.18 | 0.13 | 6.85 | 14.77 | 3.57 |

Values in the next table are Java / merged / final. Turns are personal. Known is the number of usable Java armies. Simulator armies are fully observed.

| Turn | Known | Attack % | Sent % | Blocked % | Damage/attacker | Deaths/attacker | Creatures | Power |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 452/452 | 0.4 / 0.4 / 0.4 | 100.0 / 85.7 / 85.7 | 0.0 / 0.0 / 0.0 | 1.50 / 1.50 / 1.50 | 0.00 / 0.00 / 0.00 | 0.01 / 0.01 / 0.01 | 0.01 / 0.01 / 0.01 |
| 2 | 447/452 | 5.1 / 4.7 / 4.7 | 75.0 / 77.4 / 77.4 | 0.0 / 4.6 / 4.6 | 1.31 / 1.25 / 1.25 | 0.00 / 0.00 / 0.00 | 0.06 / 0.07 / 0.07 | 0.07 / 0.07 / 0.07 |
| 3 | 438/452 | 14.6 / 15.6 / 15.7 | 67.1 / 62.0 / 62.3 | 2.6 / 3.8 / 4.2 | 1.87 / 1.87 / 1.86 | 0.05 / 0.02 / 0.02 | 0.27 / 0.37 / 0.37 | 0.44 / 0.52 / 0.52 |
| 4 | 417/452 | 26.5 / 30.2 / 30.4 | 60.4 / 54.7 / 54.9 | 2.6 / 3.5 / 3.6 | 2.74 / 2.61 / 2.60 | 0.02 / 0.01 / 0.01 | 0.63 / 0.87 / 0.87 | 1.29 / 1.55 / 1.55 |
| 5 | 369/451 | 35.9 / 35.9 / 35.8 | 52.7 / 46.4 / 46.4 | 4.7 / 5.5 / 5.7 | 3.31 / 3.16 / 3.15 | 0.06 / 0.07 / 0.07 | 1.03 / 1.40 / 1.40 | 2.40 / 2.81 / 2.81 |
| 6 | 309/448 | 48.7 / 42.0 / 41.9 | 50.1 / 41.9 / 42.1 | 8.3 / 7.7 / 7.7 | 3.56 / 3.55 / 3.56 | 0.10 / 0.11 / 0.11 | 1.50 / 1.96 / 1.96 | 3.61 / 4.46 / 4.45 |
| 7 | 253/444 | 48.0 / 42.6 / 42.7 | 40.0 / 37.8 / 38.2 | 12.4 / 11.9 / 12.2 | 3.95 / 3.58 / 3.57 | 0.16 / 0.16 / 0.16 | 2.07 / 2.48 / 2.47 | 5.28 / 5.84 / 5.83 |
| 8 | 193/418 | 54.3 / 44.3 / 45.0 | 40.9 / 37.2 / 37.5 | 18.3 / 17.9 / 17.6 | 4.21 / 3.44 / 3.49 | 0.21 / 0.20 / 0.20 | 2.66 / 3.03 / 3.03 | 6.98 / 7.35 / 7.35 |
| 9 | 137/380 | 49.5 / 43.6 / 43.7 | 32.8 / 36.2 / 36.5 | 20.9 / 17.9 / 17.6 | 3.35 / 3.60 / 3.57 | 0.22 / 0.20 / 0.19 | 2.91 / 3.54 / 3.55 | 7.84 / 8.47 / 8.51 |
| 10 | 90/334 | 50.6 / 44.5 / 44.6 | 38.7 / 38.1 / 38.7 | 21.4 / 21.2 / 21.7 | 3.86 / 3.45 / 3.42 | 0.20 / 0.22 / 0.23 | 3.00 / 4.07 / 4.07 | 7.92 / 9.75 / 9.76 |
| 11 | 67/296 | 45.6 / 46.5 / 46.9 | 36.0 / 39.7 / 40.3 | 21.3 / 23.8 / 22.6 | 3.43 / 3.84 / 3.74 | 0.16 / 0.23 / 0.23 | 2.75 / 4.26 / 4.30 | 7.67 / 10.13 / 10.12 |
| 12 | 37/221 | 44.8 / 46.5 / 48.2 | 45.8 / 43.8 / 45.9 | 27.8 / 24.2 / 24.4 | 4.13 / 4.24 / 3.75 | 0.23 / 0.21 / 0.20 | 3.57 / 4.86 / 4.88 | 10.00 / 11.47 / 11.38 |
| 13 | 22/168 | 47.0 / 47.7 / 47.8 | 33.3 / 42.0 / 43.7 | 27.1 / 27.3 / 26.2 | 4.35 / 3.63 / 3.43 | 0.17 / 0.23 / 0.23 | 2.95 / 4.83 / 4.85 | 7.73 / 11.98 / 11.87 |
| 14 | 14/116 | 50.9 / 48.7 / 49.8 | 15.2 / 45.3 / 47.4 | 29.4 / 26.1 / 26.9 | 5.26 / 4.02 / 3.35 | 0.25 / 0.22 / 0.24 | 2.79 / 5.19 / 5.08 | 7.50 / 12.62 / 12.46 |

### Prediction and pace

The final snapshot has **196 decided Java games**, one per lineup across 40 decks. The merged runner attempted 12,000 games across all 600 scheduled lineups. The final runner attempted 4,800 across the first 240, including every reference lineup. The table engine also covers every scored lineup. All comparisons use 20 attempts per matched lineup. The supplied scorer excludes draws and limits, uses one pseudo-win per seat for probability scores and counts a tied favourite as a hit. The deck gap is the mean absolute difference in win rate in percentage points. Uniform has no unique favourite.

| Prediction | Decisions | Deck gap | Log loss | Brier | Favourite hit |
| --- | ---: | ---: | ---: | ---: | ---: |
| Uniform | — | 10.66 | 1.3863 | 0.7500 | — |
| Table | 3919 | 12.27 | 1.4326 | 0.7668 | 34% |
| Merged | 3909 | 8.80 | 1.3727 | 0.7322 | 37% |
| Final | 3908 | 8.82 | 1.3881 | 0.7380 | 38% |

Exits use the two lowest own-turn counts. First win is the starting player’s win rate. The last two columns are mean land plays / casts / player combat damage through that personal turn among seats that reached it.

| Engine | Global turns | Rounds | First exit | Second exit | First win | Keep | Through 6 | Through 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | 47.68 | 13.78 | 9.28 | 11.37 | 23.98% | 6.96 | 5.15 / 4.75 / 6.23 | 7.39 / 10.11 / 25.92 |
| Table | 44.41 | 13.49 | 7.89 | 10.06 | 26.74% | 6.68 | 5.16 / 5.37 / 7.49 | 7.34 / 10.49 / 32.50 |
| Merged | 51.09 | 14.81 | 9.78 | 12.20 | 26.38% | 6.95 | 5.19 / 4.88 / 5.63 | 7.54 / 10.37 / 21.15 |
| Final | 50.91 | 14.76 | 9.75 | 12.16 | 26.46% | 6.95 | 5.19 / 4.88 / 5.66 | 7.54 / 10.37 / 21.33 |

The same three quantities **on** each turn, with no imputation after elimination, are below.

| Turn | Java | Table | Merged | Final |
| --- | ---: | ---: | ---: | ---: |
| 2 | 1.01 / 0.52 / 0.06 | 1.00 / 0.64 / 0.05 | 1.00 / 0.57 / 0.06 | 1.00 / 0.57 / 0.06 |
| 4 | 0.83 / 0.96 / 1.03 | 0.84 / 1.11 / 1.23 | 0.84 / 0.98 / 0.98 | 0.84 / 0.98 / 0.98 |
| 6 | 0.65 / 1.22 / 2.96 | 0.65 / 1.28 / 3.51 | 0.67 / 1.20 / 2.51 | 0.67 / 1.20 / 2.52 |
| 8 | 0.59 / 1.34 / 4.97 | 0.54 / 1.31 / 6.11 | 0.60 / 1.39 / 3.70 | 0.60 / 1.39 / 3.74 |
| 10 | 0.53 / 1.48 / 6.66 | 0.50 / 1.25 / 7.84 | 0.58 / 1.46 / 5.29 | 0.58 / 1.46 / 5.36 |
| 12 | 0.57 / 1.41 / 6.83 | 0.49 / 1.15 / 7.62 | 0.57 / 1.46 / 7.24 | 0.58 / 1.46 / 7.26 |
| 14 | 0.51 / 1.35 / 10.95 | 0.49 / 1.07 / 7.07 | 0.59 / 1.42 / 8.40 | 0.59 / 1.42 / 8.16 |

The life-leader proxy and repeat share use the combat-only method above through the first exit. Opponents hit counts distinct players per seat over the whole game.

| Engine | Leader proxy | Repeat damage | Opponents hit |
| --- | ---: | ---: | ---: |
| Java | 22.6% | 59.7% | 1.84 |
| Table | 15.4% | 59.1% | 2.15 |
| Merged | 21.1% | 58.7% | 1.83 |
| Final | 21.1% | 58.7% | 1.84 |

### Duel verification

Both branches replayed 100 seeds per pair against the same local Java results. Mean absolute errors are in percentage points.

| Set | Java games | Replays each | Main pair | Final pair | Main deck | Final deck | Changed wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| engine-wide | 900 | 9,000 | 12.032 | 12.072 | 5.885 | 6.007 | 36 |
| engine-compare | 920 | 4,600 | 8.382 | 8.382 | 4.045 | 4.045 | 0 |

The wide run hit one work limit on each version. There were 258 changed wide records and three changed comparison records. The new combat forecast and multiplayer opponent selection are disabled in duels. To check the other differences, the first diverging action was traced in each changed wide game. Of the 36 winner changes, 16 first diverged at modes of Prismari Command, whose player-targeted effects now resolve using the current mode. Six diverged at Genestealer Locus, whose “attacked you” and “attacked an opponent” triggers now check different defenders. Both are examples of general script semantics. Other differences included giving every searcher the library search specified by the effect. The wide run is close to main but is not seed-identical.

### Runtime and safeguards

The merged CPU profile showed repeated layer evaluation, trigger dispatch and checks for permission to play from other zones. In particular, enumerating playable cards scanned the entire battlefield separately for each graveyard and exiled card, then scanned it again for top-of-library effects. The optimized path gathers granting permanents once per enumeration. It avoids enumerating all those zones again for an ordinary card in hand, narrows trigger dispatch and short-circuits the creature-type lookup. The combat forecast shares a prototype across its temporary card views.

A sequential check used the same 60 lineups and ten seeds per lineup for each build. It excludes catalog compilation and includes one work limit in every run.

| 600 games per build | Mean ms | Slowest ms |
| --- | ---: | ---: |
| Merge | 27.65 | 534 |
| With only the speed changes | 26.07 | 523 |
| New rules and forecast, before changing the view prototype | 40.61 | 951 |
| Final | 27.32 | 553 |

All 600 merge records were byte-identical after the isolated speed changes. All 600 forecast records were byte-identical after changing the prototype. Time varied considerably under concurrent reference work. These sequential samples are more comparable than the longer runs. The **15 ms target is unmet**.

For the first 240 lineups at 20 games each, the original merge averaged 53.56 ms, median 39.83, p95 116.27, maximum 2,785. The prediction run with the narrow forecast, before the prototype optimization, averaged 38.72 ms, median 29.74, p95 70.77, maximum 1,833. The two runs differed in load. They had 14 and 15 limits respectively, with two additional draws in the latter. Across all 600 lineups the merge had 16 object and five work limits, five draws and one game taking 9.34 seconds. Large waves of copies still exceed the desired limit rate on the development schedules.

The random-deck test initially exposed stale triggers, control grants to victims of lethal damage and transformation of a single-faced copy. The invariant check caught the last case when the card no longer matched its original physical definition. Three slow games reached the old 60-turn-per-seat cutoff. A pod now allows 100 turns per seat, enough draw steps to exhaust a normal Commander deck in a stall. This changes neither duel turns nor the independent work, action, live-object and queue caps. Those are bounds on interpreter work, not a wall-clock guarantee.

The final random-deck run used seed 20270105 and checked card-zone invariants, including after eliminations. Timing includes those checks.

| Seats | Games | Crashes | Limits | Mean ms | Slowest ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 | 3,000 | 0 | 0 | 45.48 | 761 |
| 2 | 2,000 | 0 | 0 | 8.78 | 135 |

### Interpretation and recommendation

Through turn ten the narrow change recovered 0.18 damage per seat of the 4.77 gap to Java. The final simulator still runs about one personal turn long. In the 196 Java games there were 548 life losses, 15 commander kills, four spell-effect losses, one poison loss and one empty-library loss. Nineteen losers lacked a recorded reason. In the 3,908 matched final decisions the counts in the same order were 11,233, 388, eight, four and 91. The table engine did not supply comparable reasons.

Paired percentile intervals use 10,000 resamples of the 196 Java lineups, holding the predictions from the 20 attempts fixed. Final minus merged log loss was +0.0154 (95% interval −0.0025 to +0.0339), and Brier was +0.0058 (−0.0018 to +0.0133). Lower is better for both. Even the merged log loss advantage over uniform was uncertain (−0.0136, interval −0.0922 to +0.0682). These intervals omit simulation noise from rerunning the same lineups and cannot establish generalization to new decks.

Use the merged round-one attack policy as the prediction baseline. Keep the rules fixes, performance work and diagnostics. The branch includes the narrow attack forecast for evaluation, but its small improvement in midgame pace does not justify promoting it on these results. Keep pods out of the UI pending independent testing, more complete board observations and further work on expensive copy chains.

## Matchups integration candidate

A subsequent development rescore by the project owner used 100 attempts per lineup and 199 Java outcomes. It found log loss of 1.338 for the final forecast, 0.006 lower than the merged policy. With more attempts the preferred candidate changed to `e5c3345`. This is still a development comparison. The browser implementation keeps that candidate fixed, with no fitted shrinkage, pending the [independent evaluation in ADR 0006](../decisions/0006-commander-pods.md).

For the integration check, the first 25 development lineups ran with their first two seats and with all four seats. Each had ten seeds per size, using `1 + 31 * lineupSeed + 7919 * gameIndex`. Both the archived revision and the candidate loaded the same local packed scripts, then played with Forge-style card use. The JSON lines containing each seed, the complete game record and the complete per-seat result matched byte for byte. Both 500-line files were 1,585,204 bytes with SHA-256 `1c049f4830f667ebca8679b2586273eef50271493b118758c62321d2859d701b`. The worker pool tests separately check that one and four workers aggregate by seed index.

The history adapter pools the counts for each observed problem. With a fixed table size this preserves the per-game calculation exactly. For example, one win and nine losses with a problem in a four-seat game give a win rate of 10% and a shortfall of 15 points relative to 25%. Winner and loser observations exclude draws, limits and timeouts. Alternative costs can invalidate a printed-mana comparison, so the script summary removes flags for unused cards and missing colors, and omits the estimate of unspent mana.

## Pod pace and loss observations, simulator version 3

Each of the first 200 development lineups has one decided Java game and 100 attempts per simulator version with Forge card use. The [combat and cleanup audit](script-sim-pace.md) uses the 126 lineups with complete raw logs and the first ten simulation seeds per lineup. All turn windows refer to the seat’s own turns, except when citing a log event.

The largest difference was deciding whether to attack. For example, in game 100173 on global turn 25, Avenger of Zendikar attacked past Meren and Diviner of Mist for five. In 100097 on turn 22, two blockers killed Brimaz. In a lone or trailing attack, the old forecast rejected a possible lethal group even if the defender would decline it. The new forecast follows `AiAttackController` through `ComputerUtilCard.canBeBlockedProfitably` and reuses the simulator’s approximation of `AiBlockController.makeGangBlocks`. The default profile gives random attacks into trades a zero chance. No aggression multiplier was added.

In 100199 on turns 22, 26 and 30, creature spells grew Animar before combat. `ComputerUtil.castPermanentInMain1` checks battlefield `BuffedBy`, evolve and haste effects. The interpreter also handles distinct graveyard card types and nested strength expressions (Barrowgoyf), commander mana value across zones (Cactus Preserve hit for eight in 100070), repeated exploration with reveal triggers and counter replacements, and separate printed and granted melee bonuses. Pod land choices follow `AiController.filterLandsToPlay` for spare discard fodder, cycling lands and modal spells. The new decision rules apply only in pods. Shared card rules also affect duels.

| Run | Decided | Deck gap (pp) | Corrected RMS | Log loss | Brier | Hits | Damage by 6 / 10 | First exit | Rounds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | 200 | | | | | | 6.24 / 25.80 | 9.32 | 13.83 |
| Main (`merged2`) | 19,966 | 8.05 | 2.59 | 1.3379 | .7150 | 39% | 5.69 / 21.32 | 9.74 | 14.75 |
| Combat and scripts (`pace`) | 19,972 | 7.84 | 2.15 | 1.3373 | .7114 | 44% | 6.68 / 24.49 | 9.24 | 14.11 |
| Including land holds (archived as `pace1final`) | 19,984 | 7.91 | 2.64 | 1.3421 | .7147 | 40% | 6.69 / 24.47 | 9.24 | 14.13 |

Turn-ten land plays moved from 7.54 to 7.44 (Java 7.40), casts from 10.34 to 10.33 (Java 10.12). Damage now runs high early and remains low later. The add-one score above and the half-win `podcal.py` paired estimate both leave changes in log loss within noise. Final minus main with half a win was +0.0039 (95% interval −0.0283 to +0.0366). These development outcomes give no evidence for changing probability calibration.

Attacks on turns 5–12 rose from 42.9% to 50.3% of seat-turns, overshooting Java’s 47.1%. Damage per unblocked attacker stayed low (4.00 against 4.39). Restrict the next investigation to the smaller attacks that got through, their bonuses and the tricks held until blocks. The cleanup audit found reasonable cross-deck agreement on commander timing and early casts. Idle turns in losses remain substantially undercounted (0.27 against 0.52). The logs cannot validate empty hands or flood.

Random pod seed 38634266 exposed a work limit. Chronozoa copies entered without time counters and repeatedly copied themselves under Leyline of Singularity. Following `CardFactoryUtil`, numbered Vanishing now supplies fresh counters on entry, upkeep removes one, and removing the last one triggers a sacrifice. This fix followed scoring. No input deck in the three scored sets had a printed Vanishing card.

The 20,000-game final prediction run averaged 15.26 ms per game with 11 work or object limits and five draws. Stress seed 20270105 completed all 3,000 games at each table size after the Vanishing fix, with zero crashes, limits or invariant failures (6.08 ms for two seats, 22.33 ms for four, including checks).

After that fix, 2,000 replays still matched the final scored records exactly and averaged 18.30 ms versus 18.34 ms on main for the same observation schedule. In 9,000 wide duels the mean deck and pair errors fell from 5.934 and 12.256 to 5.871 and 12.029 percentage points. Both versions reached one work limit. All 4,600 older comparison duels kept their winners, with errors of 4.378 and 8.295 points.

### Second pass on pace and idle turns

The [follow-up audit](script-sim-pace.md#follow-up-on-attack-decisions-bonuses-and-idle-turns) separates attack frequency from damage per hit and ranks missing bonuses by attacker. Replaying 100 games per lineup contradicted an apparent two-damage penalty for land selection in the first ten seeds. The full comparison found 0.02. Retain the round-one holds, including cycling lands. The full run with the new land evaluator had a higher deck gap but lower log loss than the preceding policy.

| Development run | Deck gap (pp) | Corrected RMS | Deck r | Log loss | Brier | Hits | Damage by 6 / 10 | First exit | Rounds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | | | | | | | 6.24 / 25.80 | 9.32 | 13.83 |
| Main (`merged2`) | 8.05 | 2.59 | .70 | 1.3379 | .7150 | 39% | 5.69 / 21.32 | 9.74 | 14.75 |
| First run (`pace1final`) | 7.91 | 2.64 | .69 | 1.3421 | .7147 | 40% | 6.69 / 24.47 | 9.24 | 14.13 |
| Before new land selection (`pace2preland`) | 8.11 | 3.56 | .68 | 1.3544 | .7202 | 40% | 5.91 / 23.52 | 9.48 | 14.38 |
| With land selection (`pace2guards`) | 8.33 | 3.92 | .67 | 1.3461 | .7167 | 41% | 5.83 / 23.50 | 9.50 | 14.38 |
| With safer block forecast (`pace2`) | 8.32 | 4.00 | .67 | 1.3493 | .7159 | 42% | 6.07 / 23.85 | 9.40 | 14.27 |

The final forecast discounts chump blocks that `AiBlockController` declines at high life. The last run also fixes a stress failure. A temporary control effect expired after the original controller left. A surviving owner’s permanent now goes to exile at that point. The two reproductions used seeds 21204547 and 30089665. Before the forecast change, this fix preserved the 2,000 replay records.

Win prediction remains weaker than the first run. The paired half-win log-loss difference was +0.0085 (95% interval −0.0298 to +0.0452), and +0.0124 against main (−0.0230 to +0.0478). The final 20,000 games averaged 16.04 ms, with 19,984 decisions, four draws and twelve limits. At turn ten, lands and casts averaged 7.42 and 10.28 (Java 7.40 and 10.12).

Wide duel deck and pair errors were 5.838 and 12.007 points. The older comparison improved on decks to 4.323 and slipped on pairs from 8.295 to 8.317. All five changed comparison winners involved Shared Animosity. The net pair difference is one result in 4,600. The source-backed type match remains a separate commit.

The final 2,000 recorded replays matched the scored records exactly. Stress seed 20270105 ran 3,000 games per size with zero crashes or invariant failures. All duels finished (6.10 ms per game). In pods 2,998 finished (22.89 ms per attempt with checks). Seed 21457955 exceeded the object limit with Human Soldier tokens and 39901306 reached the turn limit. Neither limit was raised.

## Four-player Commander misses, simulator version 4

The [deck-by-deck audit](script-sim-misses.md) compares 240 Java logs with matched simulations. Forge's entry assessment, friendly Aura checks, per-defender rewards, radiation, mill triggers, corrupted and miracle reduced the deck gap from 9.62 to 7.86 percentage points on those development lineups. The first 200 pod-dev lineups moved from 8.32 to 8.23 points with an inconclusive increase in log loss. Duel errors held steady or improved after limiting the new attack declarations to pods. The remaining concerns include Dihada's loyalty choices, Mothman's excess damage and long turns on large copy boards.
