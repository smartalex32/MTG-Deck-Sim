# ADR 0006: Use the Commander simulator for four-player Matchups

Accepted on 2026-12-29 after the independent Forge comparison below. Extends [ADR 0005](0005-commander-matchups.md).

## Evidence and release gate

The [development measurements](../research/script-sim.md#four-player-commander-after-the-coverage-merge) used the same decks for diagnosis and scoring. They do not establish accuracy on new decks. The independent evaluation freezes simulator revision `e5c3345`. Changing the simulator before scoring would invalidate that comparison.

The comparison used 32 preconstructed decks that no development run had opened, 240 fixed lineups and 240 decided Java games. Each prediction used 100 simulations per lineup. The release rule was set before scoring: beat the basic simulator on both deck error and log loss.

| Prediction | Mean deck error, points | Noise-corrected error, points | Correlation | Log loss | Brier |
| --- | ---: | ---: | ---: | ---: | ---: |
| Script simulator | 6.96 | 4.77 | 0.76 | 1.3123 | 0.7108 |
| Basic simulator | 9.72 | 8.24 | 0.55 | 1.3646 | 0.7301 |
| Uniform 25% | 10.73 | 10.42 | n/a | 1.3863 | 0.7500 |

**Released.** The rule passed. A deck error covers about 30 games across different lineups, so a single lineup can miss by more. Resampling lineups gives a log loss advantage of 0.060 over the basic simulator (95% interval −0.033 to +0.158) and 0.070 over uniform (−0.011 to +0.151). Both intervals include zero, so the single-game evidence remains weak. Of 24,000 simulated games, 20 reached a work limit. Accuracy against Java bots cannot establish accuracy against humans.

One rule changed after scoring. Triggers limited to the first combat phase of a turn ignored that limit, so Genji Glove created endless combats. The fix covers all cards with that condition, and a turn now stops as unfinished after 50 combats. No evaluation deck contains Genji Glove. A replay of 600 evaluation games was identical.

### Second unseen comparison, 2026-12-30

Simulator version 3 changed bot attacks, spell timing and several card rules. It was frozen at `0ed787d` and compared with version 2 on 32 further unused precons, 240 lineups and 240 decided Java games. The rule, set before scoring, allowed a loss of at most 0.01 log loss and 0.3 points of deck error, and required damage, eliminations and game length to move toward Java.

| Prediction | Mean deck error, points | Correlation | Log loss | Damage by turn 10 | First elimination | Rounds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Java | | | | 19.95 | 9.93 | 14.89 |
| Version 3 | 9.62 | 0.52 | 1.3479 | 19.92 | 10.13 | 15.20 |
| Version 2 | 9.83 | 0.49 | 1.3748 | 18.46 | 10.36 | 15.52 |
| Uniform 25% | 11.15 | n/a | 1.3863 | | | |

**Released.** The paired log loss gain is 0.028 (95% interval −0.001 to +0.054). This set was much harder than the first. Across both sets, 64 decks, version 3 misses by 8.5 points on average, so the result screen now says about 9 instead of 7. The largest misses underrate decks that goad or reward opponents for attacking each other (Killian, Breena).

### Version 4, 2026-12-30

Version 4 implements rules missing from the worst decks of the second comparison, so that set is now development data and its improvement (9.62 to 7.86 points, log loss 1.348 to 1.299) is not independent evidence. On 450 lineups whose results were not used for these fixes, versions 3 and 4 tie: log loss changes by 0.0001 (95% interval −0.006 to +0.007). The stated error stays at about 9 points until another unseen comparison.

### Version 5, 2026-12-30

Version 5 fixes rules found by comparing how often each card is cast, triggers and deals damage in both simulators (see `docs/research/script-usage.md`). On 450 lineups whose results were not used for these fixes, it met the release limits set before scoring. On 240 lineups of preconstructed decks, log loss moved from 1.317 to 1.301 (95% interval of the change −0.037 to +0.002) and the deck gap from 7.40 to 7.12 points. On the other 210, both were level (1.228 and 5.1 points). This is consistent with a small gain but does not establish one. These lineups have now scored several versions, so the stated error stays at about 9 points.

### Version 6, 2026-12-30

Version 6 finds cards that counted as fully supported while part of their script was ignored (see `docs/research/script-silent.md`). It implements the most common causes, including Encore, Graft, monstrosity and Auras that enchant players, and reports the rest as partly understood. It met the release limits set before scoring on the 450 lineups not used for these fixes. On 240 lineups of preconstructed decks, log loss moved from 1.301 to 1.292 (95% interval of the change −0.030 to +0.012) and the deck gap from 7.12 to 6.82 points. The other 210 were level. Accuracy did not demonstrably change, so the stated error stays at about 9 points.

### Rejected candidate, 2026-12-30

A seventh version ported more of Forge's rules for holding cheap cards, because our bots cast a spell by their third turn about 4 percentage points too often. It narrowed that difference but failed the limits set before scoring: log loss was about 0.018 worse than version 6 on the 450 comparison lineups (limit 0.01) and the preconstructed deck gap 0.4 points worse (limit 0.3). It stays unreleased on the branch `codex/sim-starts`. Its speed fix was released separately. All 24,000 games of one development set ended exactly as before, so the version number is unchanged.

### Version 7, 2026-12-30

Forge's bots never use a mana ability that itself costs mana (`ComputerUtilMana.getAIPlayableMana`), such as filter lands and Signets. None of 16,031 logged mana activations did. Version 7 applies that one rule under the Forge card policy. It was scored alone, with the limits set beforehand, because the rejected candidate had combined several rules.

| Four-player lineups | Log loss, v6 to v7 | Deck gap, v6 to v7 | No spell by turn 3: Forge, v6, v7 |
| --- | --- | --- | --- |
| 240 preconstructed, not used for the change | 1.292 to 1.287 | 6.82 to 6.66 | 17.4%, 13.9%, 16.2% |
| 210 private, not used for the change | 1.229 to 1.222 | 5.17 to 5.20 | 12.2%, 8.2%, 8.6% |
| 200 development (pod-dev) | 1.333 to 1.334 | 8.14 to 7.92 | 16.0%, 11.9%, 13.8% |
| 240 development (pod-holdout2) | 1.287 to 1.280 | 7.28 to 7.24 | 19.6%, 15.4%, 18.3% |

Every interval of the log loss change includes zero, so the stated error stays at about 9 points. The rule copies a weakness of Forge's bots. A person would use these lands, so decks that rely on them look slower than they are in human hands.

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
