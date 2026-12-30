# Card use in Commander pods (simulator 5)

## Reproduction and interpretation

With the local Forge installation in `FORGE_TOOLS`, direct output outside the checkout.

```sh
out="$FORGE_TOOLS/signals/out"
nice -n 15 node --single-threaded scripts/script-usage.mjs 10 > "$out/usageFinal.jsonl"
nice -n 15 node --single-threaded scripts/script-usage.mjs summary "$out/usageBefore.jsonl" "$out/usageFinal.jsonl"
nice -n 15 node --single-threaded scripts/script-usage-static.mjs > "$out/usageStatic5.jsonl"
```

The baseline uses 773cf1e with the input adapter, observer setup and audit copied in. For each completed Java log among the first 200 development and 240 second holdout lineups, replay the same seats using the first ten seeds of the scoring schedule. This gives 126 + 240 Java games. Exclude unfinished replays. The sample doubles as development data because the audit informed the fixes.

Each JSON line gives one card and event, in descending order of investigation priority. `available` counts games including the card in at least one deck. `perGame` and `perGame95` use that denominator. Within `java` and `sim`, `n` counts games with public evidence of that name, including commanders from the start. `used` counts games with the event. `rate` and `ci` condition on being seen. This misses unplayed cards in hand. Rates have approximate 95% intervals combining lineup-clustered standard errors and a Poisson score interval to avoid false certainty at zero. `incidence95` is the Wilson interval for the fraction of seen games with any use. One explosive game can dominate a count despite these precautions.

Forge 2.0.14 `GameLogFormatter` prints stack additions, land plays, combat declarations, damage to players and permanents, and battlefield exits to graveyard or exile. It does not give a general token, counter, draw or zone-change stream. Poison and radiation messages do not give a general card-attributed counter count. Mana payments, resolution prose and targets are not proof of effects. Simulator-only effect counts use the resolving host and have null Java counterparts. Damage includes combat and noncombat. Names collapse copies. Stack additions count even if countered. Individual labels use a unique description or target signature where possible, with `?` for ambiguity. Stack descriptions can be interleaved with other messages. Treat the total as more reliable than the split.

Groups are zero simulator uses, at least twofold differences in either direction, and zero Java uses. Zero means unobserved. The score multiplies absolute use gap per available game by 3 for commanders and 2 for abilities, divides damage by 5 and weights by the square root of lineup count. Below five games of use on the more active side (in Java-equivalent games), downweight proportionally. These are triage choices independent of win rates. Overall agreement is one minus summed absolute count gaps divided by summed counts, with simulations scaled to Java opportunities, damage divided by five, and each stack addition counted once.

## What changed

| Mechanism and Forge source | Script scope |
| --- | ---: |
| Remember the origin in every destination and require a move this turn (`CardProperty`, ThisTurnEnteredFrom) | 37 |
| Take the highest single player's loss including eliminated registered seats (`AbilityUtils.playerXCount`) | 5 |
| Filter the damage table once per combat damage step, collect distinct sources and targets (`TriggerDamageAll`). Noncombat batches remain partial. | 8 |
| Store the chosen description before resolving the mode, honor matching AI instructions and apply ChosenMode filters (`ChooseGenericEffect`, `ChooseGenericAi`, `CardProperty`) | 15 |
| Recheck evolve at resolution and emit Evolved on a successful counter (`Trigger`, `Card.addCounter`) | 23 evolve, 2 listeners |
| Compile each Backup instance and grant the referenced ability only to another creature (`CardFactoryUtil`). Avoid applying temporary grants twice in layers. | 26 Backup, 311 potential animated grants |
| Rank loyalty spending and ultimates, look for useful untap targets and consider lasting pumps (`ComputerUtilAbility.getSpellAbilityPriority`, `UntapAi`, `PumpAi`, `ComputerUtilCard.shouldPumpCard`). Pod AI only. | 345 loyalty, 18 untap, 51 pump |

Scope counts are raw script matches, including partial cards, and can overlap. Additional rows cover 46 player Auras, 13 Graft, 36 Monstrosity, 26 Encore, 182 tap-type costs, 3 clone choices, 4 attacker animations, 32 target restrictions and 3 damage-recipient definitions or counts. All names are in the `scope …` rows of the local static output, including cards absent from these lineups.

## Static audit

Of 33,587 script files, 21,826 compile without missing features. The scan flagged 6,826 files including 1,171 called fully supported. On version 4 it flagged 6,846 including 1,170 of 21,786 marked full. The extra full-script warning is Optional on Doomskar Warrior after Backup support. It walks nested rules, compares events and phases against emitters, checks recipients, filters, amount dispatch and conditions, and looks for argument names with no apparent runtime read. Categories overlap.

| Check | All | Marked full |
| --- | ---: | ---: |
| Filter vocabulary | 1,644 | 314 |
| Parameter review | 3,918 | 861 |
| Unemitted phase | 46 | 4 |
| Missing event | 869 | 0 |
| Unhandled count | 946 | 0 |
| Defined recipient | 491 | 0 |
| Condition | 7 | 1 |
| Contradiction / missing effect | 1 / 1 | 0 / 0 |

For example, 31 full scripts use DefenderCtrl. Java checks the defender in combat (`CardProperty`), while the port checks a type name. For Rick, Steadfast Leader, the chosen static keyword pair reads a compiled constant zero despite StoreSVar. Four full scripts reference an unannounced Untap phase. Check for equivalent expiry logic before calling these broken. The 413 full scripts with Optional deserve inspection, including Shadow Puppeteers. Unread flags can reflect a policy choice or compiler transformation. Treat these counts as leads for manual inspection.

## Highest-priority discrepancies on version 4

The counts are Java / miss4 / version 5, summed over eligible Java games with simulator rates rescaled to the same opportunities. Damage is reported in points. These are investigation leads. An observed association with attacks or casts does not establish the cause of a policy difference.

| # | Card and event | Counts | Cause or next check |
| ---: | --- | ---: | --- |
| 1 | Y'shtola, damage | 2631 / 993 / 1134 | Draw engine restored. One Java game supplied 1,834 damage. |
| 2 | Bright-Palm, damage | 1722 / 271 / 526 | Backup restored. One Java game supplied 1,320 damage. |
| 3 | Y'shtola, end-step draw | 143 / 0 / 176 | Fixed missing maximum life loss. Now high. |
| 4 | Teferi, Dig | 23 / 137 / 13 | Loyalty priority fixed. Untap now wins too often. |
| 5 | Nelly Borca, draw | 61 / 0 / 39 | Fixed damage batch. Opponents hitting other opponents still matter. |
| 6 | Watchful Radstag, evolve | 256 / 4.9 / 35 | Copies can now evolve. Long growth chains still scarce. |
| 7 | Watchful Radstag, copy | 251 / 0 / 35 | Fixed missing Evolved event. Ten Java appearances. |
| 8 | Teferi, Untap | 83 / 0 / 132 | Useful minus enabled. Check whether untapping lands enables a play. |
| 9 | Captain N'ghathrod, mill | 107 / 53 / 60 | More stolen bodies. Horror hits still low. |
| 10 | Cloud, damage | 519 / 1263 / 1224 | Excess attacks (76 / 121 / 120). Check equipment. |
| 11 | Scute Swarm, copy | 1 / 318 / 316 | One Java appearance. Copy cascades dominate. |
| 12 | Bright-Palm, all triggers | 97 / 31 / 87 | Fixed missing Backup entry. |
| 13 | Captain N'ghathrod, return | 34 / 0 / 31 | Fixed graveyard origin despite prior full support. |
| 14 | Protector of the Wastes, damage | 32 / 1597 / 1601 | One 2,575-point hit with 2,570 counters. Check growth and Monstrosity. |
| 15 | Fraying Sanity, mill | 136 / 0 / 0 | Player Aura and enchanted-player definition unsupported. |
| 16 | Trostani, populate | 36 / 10 / 11 | Fewer casts and more attacks compete with tap cost. |
| 17 | Soul of Eternity, damage | 1988 / 207 / 207 | Life-based power, missing Encore and only three Java appearances. |
| 18 | Zimone, damage | 244 / 616 / 597 | Excess attacks (44 / 71 / 68) despite similar casts. |
| 19 | Lossarnach Captain, entry tap | 94 / 25 / 24 | Fewer casts (6 / 2.5 / 2.6). Check Human entrants. |
| 20 | Laelia, exile trigger | 107 / 15 / 17 | Two Java appearances. Check individual exile batches. |
| 21 | Galecaster Colossus, bounce | 129 / 27 / 28 | Once-per-turn activation policy limits tapping other Wizards. |
| 22 | Dina, sacrifice | 5 / 38 / 37 | Review sacrifice cost decisions. |
| 23 | Kaalia of the Vast, attack trigger | 19 / 40 / 40 | Tracks excess attacks almost exactly. |
| 24 | Conclave Sledge-Captain, damage | 1333 / 85 / 189 | Three Backup grants restored. All Java damage came in one game. |
| 25 | Kalemne, experience | 37 / 18 / 17 | Review qualifying large spells while present. |
| 26 | Citadel Siege, tap | 119 / 0 / 117 | Fixed mode storage and Dragons choice. |
| 27 | Llanowar Reborn, transfer | 112 / 0 / 0 | Graft unsupported. Check optional decisions before implementing. |
| 28 | Sidar Jabari, damage | 234 / 508 / 473 | Excess attacks and Knight returns. |
| 29 | The Mimeoplasm, cast | 0 / 64 / 64 | Clone source unsupported. Check two-card graveyard preflight. |
| 30 | Shadow Puppeteers, flying attack | 7 / 94 / 100 | Two Java appearances. Inspect token swarms and attack choices. |

Across 366 Java games and 3,658 completed replays per version, overall usage agreement rose from **73.95% to 74.32%**. The number of simulator-zero, at least twofold different, and Java-zero rows moved from 406 / 3,821 / 3,719 to 398 / 3,763 / 3,750. A zero from a single exposure deserves much less weight than a repeated commander trigger.

## Prediction checks

`CARD_USE=forge`, 100 seeds per lineup. The final loyalty timing change required replaying all 50 lineups containing a loyalty pump (20 development and 30 second holdout). Other records carry over from the preceding full run. There were 19,982 / 20,000 and 23,990 / 24,000 decided replays, versus 19,983 and 23,991 on miss4. The last compatibility change affects duels only.

| Set / version | Deck MAE pp | True RMS pp | Correlation | Log loss | Brier | Favorite won | Half-prior loss | 60% weight |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development / miss4 | 8.23 | 3.88 | .67 | 1.3506 | .7154 | 43% | 1.3546 | 1.3231 |
| Development / 5 | 8.01 | 3.23 | .68 | 1.3383 | .7123 | 43% | 1.3415 | 1.3200 |
| Second holdout / miss4 | 7.86 | 6.07 | .68 | 1.2990 | .7105 | 42% | 1.2996 | 1.3087 |
| Second holdout / 5 | 7.03 | 5.14 | .73 | 1.2868 | .7038 | 42% | 1.2878 | 1.2967 |

`pod.py` uses one prior win per seat. With half a win (`podcal.py`), paired log-loss changes were −.0131 [−.0323, +.0049] for development and −.0119 [−.0314, +.0086] for the second holdout. Both intervals include zero. At 60% prediction weight they were −.0031 [−.0133, +.0068] and −.0120 [−.0241, −.0009]. Calibration is unchanged.

For Y'shtola, Java / miss4 / 5 win percentages were 53.33 / 42.21 / 53.87. Bright-Palm moved from 22.37 to 28.42 against 33.33 and Captain N'ghathrod from 11.95 to 18.40 against 25. Nelly still trails at 15.50 against 40. Individual misses also grew, including Dihada (40.57 to 42.30 against 20), Teferi (16.84 to 17.50 against 13.33) and Coven Counters (27.10 to 28.26 against 20).

The remaining `podcal.py` weights (20%, 40%, 50%, 80%) gave development losses of 1.3520 / 1.3313 / 1.3256 / 1.3286 on miss4 and 1.3522 / 1.3305 / 1.3238 / 1.3217 on version 5. On the second holdout they gave 1.3520 / 1.3264 / 1.3166 / 1.2991 and 1.3463 / 1.3169 / 1.3057 / 1.2861 respectively.

## Four open questions

- **Mothman.** Deck combat damage to players through personal turn ten, counting every game, was 22.7 / 35.6 / 35.8. Across the 30 logs there were 275 targeted stack additions (274 matching mill descriptions and one fizzle), versus 267 / 270 simulated. The target list contained the same card name 217 / 199 / 202 times. A separate source pass found 325 early points from Mothman during that deck’s turns in 30 logs and 3,173 from that seat in 300 replays. The excess is elsewhere. Zombie Mutant tokens alone dealt 1,857 early points in those replays and none in the Java sample. Inspect Vault 12 and Screeching Scorchbeast exposure before changing the commander.
- **Dihada.** On the ten-seed sample, casts were 24 / 44.5 / 45.2, Dig 33 / 42.7 / 50.9 and pump 11 / 0 / 19.6. The first experiment allowed a precombat pump on any available attacker and gave 72.1 pumps and a 49.73% win rate. Requiring an actual power increase for the automatic precombat choice (092c823) reduced that overshoot. Across 100 seeds per lineup, first cast when cast is still 7.81 versus Java's 8.50 and v4's 7.80. Check walker survival and the decision to recast.
- **Sidar Jabari.** 43 / 75 / 74 attacks and 20 / 52 / 52 targeted Knight returns. The two identical loot descriptions are ambiguous in Java. A separate count found 41 versus 62.8 player hits. Check the Knight pool after each discard as well as attack decisions. The script requires a return on a legal hit.
- **Shadow Puppeteers.** Java printed four entries, seven flying-attack triggers and one Ward across just two visible games. The ten-seed audit gives 106.3 / 112.8 total announcements per 30 games, with as many as 125 in a single replay. One optional Animate decision happens after announcement. It cannot directly explain the number put on the stack.

I isolated the pump policy in 092c823. Replaying the same 50 affected lineups without pumps gave development MAE 8.01 and log loss 1.3389, versus 8.01 and 1.3383 with pumps. Second holdout MAE and log loss worsened from 6.97 and 1.2863 without pumps to 7.03 and 1.2868 with them. Dihada alone rose from 39.93% to 42.30%. The rule restores an observed action, with a small prediction cost on this sample.

## Duels and runtime

| Duel benchmark | Attempts | miss4 deck / pair MAE pp | Version 5 | Changed winners |
| --- | ---: | ---: | ---: | ---: |
| engine-wide | 9,000 | 5.816 / 11.996 | 5.247 / 11.505 | 175 |
| engine-compare | 4,600 | 4.323 / 8.317 | 4.323 / 8.317 | 0 |

Both wide runs hit the existing work limit at 641440. All comparison records were identical. Deduplicating temporary grants in duels as well changed six older winners and raised deck error to 4.397. At seed 47515 a granted land attack trigger formerly made two tokens. Commit 8c84da0 retains that known duplicate in duels for compatibility. Pods grant it once.

Sequential single-threaded replays of ten seeds on each development lineup averaged 30.13 ms on 773cf1e and 30.42 ms here (+1.0%). In the 39.4-second copy-board profile, 7,371 of 14,889 samples included layers and 3,544 included legal-target discovery. These overlap with state checks. Cache the list of target restrictions within one query and count actual effect/recipient visits against a separate allowance equal to the existing work budget. The first attempt (9347e6c) charged every target check and cut off three ordinary completed development games. Its replacement (ced922e) stops seed 13156770 in lineup 400144 at the work limit in 1.26 seconds.

With only the performance changes on version 4, all other 43,999 records matched miss4 byte for byte. Stress at seed 20270105 completed 3,000 duels and 2,998 four-seat games without crashes or invariant failures. The two existing pod limits were objects at 21457955 and turns at 39901306.

Next, inspect the zombie-token damage gap, loyalty recasts and unrecognized filter properties. Compare additional Java samples before making policy changes based on the largest hits. For example, one game accounts for 70% of Java Y'shtola damage.
