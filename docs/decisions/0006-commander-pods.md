# ADR 0006: Use the Commander simulator for four-player Matchups

Proposed on 2026-12-29. Release depends on the independent Forge comparison below. Extends [ADR 0005](0005-commander-matchups.md).

## Evidence and release gate

The [development measurements](../research/script-sim.md#four-player-commander-after-the-coverage-merge) used the same decks for diagnosis and scoring. They do not establish accuracy on new decks. The independent evaluation freezes simulator revision `e5c3345`. Changing the simulator before scoring would invalidate that comparison.

- Unseen decks, lineups and decided Java games: **pending**
- Mean absolute error for deck win rates, in percentage points, with the basic simulator and a uniform prediction for comparison: **pending**
- Probability scores, uncertainty and release decision: **pending**

Before release, record the outcome here and set `POD_ERROR_POINTS` in `src/screens/test/Results.tsx` to the measured error in percentage points. While it is unset, the screen says the estimates are being checked. Accuracy against Java bots cannot establish accuracy against humans.

## Decision

Start Commander Matchups with four players when the browser has no saved choice. Earlier versions saved the one-on-one default whenever another option changed, so ignore the mode in those saved preferences once and keep the opponents and game count. Respect any mode saved after this release. Use the same verified script pack for exactly two or four Commander decks. Leave other formats, mixed tables, opening hands and playable games on their existing paths. The separate Forge tool remains independent.

Load and compile once per lineup. Send the compiled graph to up to four workers. Assign seeds by game index and aggregate in index order. Publish the first result, then update at most every 150 ms and always report completion. Stop terminates the pool immediately. If loading takes longer than 15 seconds, a script check fails, a required commander is absent or a worker fails, discard the provisional match and replay the entire lineup using the basic simulator. Keep the duel timeout from ADR 0005.

Allow each pod game 15 seconds, including worker startup. This gives slower devices several times the observed cost of a slow desktop game. On timeout terminate only that worker, count the attempt as unfinished and give its replacement the verified graph and the next seed. No timeouts or interpreter limits contribute to win rates, intervals or loss statistics. A draw is a finished game without a win or a loss diagnosis.

Store the engine and `SIMULATOR_VERSION` independently of the deck edit time. Bump this constant by hand for a release that changes how games play or how results are counted. Split mixed batches by engine. Match the mode, engine, version and shared opponent groups before comparing. Missing engine means basic simulator. Missing version means a legacy release, so old saved runs can open without being compared to current ones.

## Reading a pod result

The even line is 25%. The displayed interval measures sampling variation. The separate accuracy note describes measured disagreement with Forge. Report the tested player's actual turns through elimination. Four personal turn counts do not resolve simultaneous eliminations or identify the order of departures between turns, so omit finishing positions.

Pool the frozen observations by deck, keeping the tested seat separate from any mirror opponents. Use the same `lossInsights` calculation on the saved counts as on individual games. After ten losses, show problems seen in at least ten decided games with a win rate below 25%. These are associations. One loss can have several problems. Omit color, stranded cards and unspent mana for the reasons in ADR 0005. Report only the tested deck's partly understood cards.

## Local browser check

A production build ran in headless Chrome with temporary profiles, a local card catalog and the existing pack. Wild Stampede played Goblin Riot, Sky Patrol and Grave Growth. The harness let four workers take turns sharing two active game slots to respect the host's three-core budget. The shipped pool has no such harness restriction. Both widths used the same Mac. The narrow viewport measures layout, not phone hardware.

| Width | 100 games, cold pack | 500 games, warm pack | Stop to idle | 20 games, missing pack |
| --- | ---: | ---: | ---: | ---: |
| 1,440 px | 3.787 s | 8.804 s | 2.49 ms | 1.382 s |
| 390 px | 3.985 s | 7.997 s | 2.13 ms | 1.388 s |

Times run from Play to the saved result. Each cold run made 251 script requests and each warm run revalidated only the manifest. All four workers contributed and no game hit a limit. The two 500-game runs showed 52 and 48 progress updates, with maximum gaps of 316 and 278 ms. Chrome reported no main-thread tasks of 50 ms or longer during the runs. Stop left no active simulator workers.

Both widths showed the basic simulator when the manifest returned 404. The browser checks opened old results and verified that comparison choices excluded different versions and simulators. Reloading preserved a newly chosen one-on-one preference. The [integration replay](../research/script-sim.md#matchups-integration-candidate) checked the frozen simulator separately.
