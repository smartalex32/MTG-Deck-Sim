# Do Forge scripts improve matchup estimates?

This is a local, headless experiment. It has no imports from the playable table into the simulator apart from the pure mana utilities and types. Nothing in the app imports the experiment. No Java process, script bundle, card data, network request or server is needed at game time.

## Run it

Use Node 22.6 or newer and the project's dependencies. Set `FORGE_TOOLS` to a local directory containing `forge-scripts/<letter>/*.txt` and `forge-2.0.14/res/tokenscripts/*.txt`. The default is `.tools`. The input directory holds `decks.json`, an array of objects with a `name` and a DeckLab game deck copy in `game`. An optional `pairs.json` is an array of zero-based index pairs such as `[[0,1],[0,2]]`. Without pairs the runner plays every compatible unordered pair. It assumes prepared, legal decks. The Commander color mask comes from the union of commander color identities.

```sh
export FORGE_TOOLS=/path/to/local/tools
node --experimental-strip-types scripts/script-sim.mjs coverage /path/to/input > coverage.json
MISSES=encounters.json node --experimental-strip-types scripts/script-sim.mjs play /path/to/input 100 /path/to/input/pairs.json > script.jsonl
```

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
node --experimental-strip-types scripts/script-pool.mjs stress 5000 20261229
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
