# Four-player Commander misses on the second development set

All 240 previously unseen lineups are now development data. Each deck appeared in 30 Java games, so a win rate near 25% has a standard error of about eight percentage points. Selecting the largest misses exaggerates the apparent size of the problems. These diagnoses cannot establish accuracy on new decks.

## What the logs show

Each pair is Java / version 3. Rates and damage use the same 240 lineups, one logged game and 100 simulator attempts each, excluding undecided games. The trigger and declaration audit used all 240 logs and the first ten simulation seeds per lineup. The simulator observer recorded announced abilities and actual draw events. Java's formatter omits normal draws. Draw triggers, spells cast and draw-step casts are observable proxies. Ability counts include announcements that later fail. Names identify trace examples only.

Ranked roughly by confidence in a mechanism large enough to affect outcomes. Spell and trigger counts below are per 30 games rounded to whole events. A game with many repeats can dominate the counts.

| Commander | Evidence and assessment |
| --- | --- |
| Anikthea | **0 / 68** casts, **0 / 98** targeted exile triggers. Forge preflights entry even with zero required targets. The simulator made Zombie copies, repeatedly triggering enchantment payoffs. Eidolon of Blossoms triggered 61 / 131 times, Doomwake Giant 37 / 135. The simulator also lost 261 games to empty libraries. |
| The Wise Mothman | 271 targeted counter triggers in Java, no working mill trigger in the simulator. In 400001 the commander hit for 7, 11, 14 and 18 on consecutive attacks. Five commander-damage exits in its nine winning games. Radiation, batch mill and counter placement were missing. |
| Killian | 242 targeted and 132 untargeted commander triggers in Java. The simulator announced 158 targeted taps but could not recognize an attacking creature enchanted by a friendly Aura. Changing Loyalty casts 40 / 7, Raffine’s Guidance 23 / 7. Replicate and graveyard recasts remain partial. |
| Breena | 65 / 0 commander triggers and 25 / 0 Combat Calligrapher triggers. The missing reward changes power and gives the attacker cards. Citadel Siege 86 / 0 remains unresolved. |
| Aminatou | 123 / 127 upkeep triggers but no miracle casts in the simulator. The Java draw step included five Nightmare Shepherds, three Sigils of the Empty Throne and four Entreat the Angels. Soaring Lightbringer triggered 49 / 0 times. Room cards remain partial. |
| Ixhel | 28 of 36 exits in Java wins were poison, versus 64% of simulated exits in wins. Repeated access to opponents’ cards was missing. Java activated Contagion Clasp and Karn’s Bastion just 4 and 3 times versus 14 and 13. Increasing proliferate frequency would move away from Java. |
| Dihada | 24 / 50 commander casts. Of 44 Java activations, 11 included a targeting list. All 45 simulated activations were Dig. The port skips loyalty pumps in its main loop. Odric triggered 32 / 67 times. Excess early board and damage are real signals, but target and mode choice need a separate policy investigation. |
| Sidar Jabari | 148 / 154 untargeted loot triggers, 20 / 52 targeted Knight returns. More attacks, bodies and cards cast in the simulator. Java also used Ethersworn Adjudicator 37 / 10 times. No evidence that a successful hit should categorically decline recursion. |
| Tegwyll | Death triggers 84 / 93. Shadow Puppeteers 12 / 91 and Faerie Conclave activations 18 / 42. Java actually cast the commander earlier and more often. Late token bursts and a small sample of each payoff make attribution weak. |
| Zimone | 93 / 112 commander triggers, Fractal Harness 0 / 8 casts, Expansion Algorithm 14 / 5. Early damage taken differs by ten despite similar incoming attack shares. Base power misses X counters. A few large hits and the sample size could explain the gap. |
| Obuun | 267 / 228 commander triggers. Java targeted Obuun 49 times and basic lands 101 times. Needle Spires activated 10 / 51 times but Java dealt **more** early damage. No general failure to use landfall or animate lands. The win gap could be noise. |

### Timing, damage and targeting

First cast is conditional on casting the commander. Recasts, spells, simulated cards drawn and distinct opponents damaged are per game. Damage is combat to players through each attacker's tenth personal turn, with no imputation after a loss. Incoming share counts attackers sent at this seat among all player-directed attackers sent by other seats through their eighth turns, including attacks that were blocked. Loss turn is the loser's last own turn. Most losses were to life, including all Java losses by Ixhel and Sidar.

| Deck | First cast | Recasts | Spells | Sim draws | Dealt | Taken | Incoming % | Victims | Loss turn |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Killian | 5.9/5.3 | 1.4/1.2 | 21/16 | 18 | 25/21 | 15/22 | 32/38 | 2.2/2.2 | 12.1/12.9 |
| Breena | 5.7/5.5 | 1.8/1.2 | 18/16 | 20 | 25/17 | 16/18 | 24/33 | 2.0/2.1 | 13.2/13.0 |
| Aminatou | 6.4/6.9 | 0.7/0.8 | 17/16 | 20 | 19/10 | 15/18 | 37/31 | 1.9/1.6 | 11.4/12.8 |
| Mothman | 6.6/6.3 | 0.7/1.0 | 12/14 | 16 | 23/20 | 18/24 | 33/40 | 2.1/1.9 | 11.1/12.0 |
| Ixhel | 5.3/6.1 | 1.8/1.3 | 19/16 | 18 | 12/12 | 14/17 | 27/33 | 2.1/2.1 | 12.8/13.2 |
| Dihada | 8.5/7.8 | 0.3/0.9 | 14/16 | 18 | 21/32 | 22/23 | 38/39 | 1.7/2.1 | 10.3/10.6 |
| Anikthea | —/6.1 | 0/1.3 | 16/18 | 30 | 18/38 | 19/23 | 38/50 | 1.8/2.2 | 11.0/10.9 |
| Obuun | 7.3/8.1 | 0.9/0.7 | 17/15 | 19 | 19/14 | 15/16 | 26/24 | 1.9/1.8 | 12.7/13.1 |
| Zimone | 5.7/5.4 | 1.2/1.2 | 15/14 | 19 | 21/23 | 31/21 | 31/35 | 1.8/1.9 | 13.3/12.4 |
| Sidar | 6.0/6.7 | 0.6/0.9 | 13/15 | 24 | 24/31 | 21/20 | 34/41 | 2.4/2.2 | 10.9/10.7 |
| Tegwyll | 4.1/5.3 | 1.5/0.9 | 14/15 | 20 | 25/28 | 21/21 | 50/42 | 2.1/2.2 | 10.6/11.4 |

Both Silverquill decks received fewer early attacks in Java. Killian's share was close to an even third. Breena's was lower, but these observations include different board states and eliminations. There was no matching voluntary reward preference in `AiAttackController`. Keep the existing forced goad destinations. Of 23 Martial, Coercive and Ghoulish Impetus targets, 20 names occurred in Killian's own deck, versus just one of 11 Parasitic Impetus targets. This agrees with the scripts’ Pump versus Curse hints. Names are a proxy for control, especially with tokens and theft.

The ordinary Forge action filter already skips `AI:RemoveDeck:All`. The six overpredicted decks respectively contained 2, 3, 2, 7, 2 and 6 flagged cards in the order Dihada, Anikthea, Obuun, Zimone, Sidar and Tegwyll. Some were lands, which use a different path. No commander here carried the flag. Java's failure to cast Anikthea has a separate explanation.

### Draw evidence and ways to win

The first column counts Java stack resolutions mentioning a draw per game, attributed to the controller of the corresponding ability or spell. Some instructions are optional, draw multiple cards or benefit another player. Ordinary draws are absent. This column measures access to draw effects and cannot be subtracted from the simulator's actual draws above. The next columns show the percentage of recorded opponent exits in wins and own losses caused by zero life, Java / version 3. Winning a pod does not imply dealing every lethal blow. Unknown loss causes stay in the own-loss denominator.

| Deck | Java draw instructions | Life exits in wins % | Own life losses % |
| --- | ---: | ---: | ---: |
| Killian | 9.8 | 96/91 | 87/88 |
| Breena | 5.9 | 93/94 | 94/92 |
| Aminatou | 3.6 | 94/96 | 82/91 |
| The Wise Mothman | 2.5 | 77/86 | 95/94 |
| Ixhel | 3.5 | 22/33 | 100/93 |
| Dihada | 4.8 | 100/99 | 83/92 |
| Anikthea | 12.3 | 100/94 | 87/74 |
| Obuun | 1.8 | 100/96 | 88/94 |
| Zimone | 2.7 | 100/91 | 81/90 |
| Sidar Jabari | 9.4 | 92/95 | 100/94 |
| Tegwyll | 5.6 | 100/97 | 88/92 |

### Board estimates

Each cell is mean creature count and summed base power at declaration, Java / simulator. The [combat log parser](../../scripts/script-combat.mjs) excludes uncertain boards. The active seat must reach the turn. Between 20 and 28 Java boards per deck remained on turn five and only 2–12 on turn ten. The base estimates omit many bonuses and animating lands can make the board unobservable. The late rows are especially biased toward simple positions.

| Deck | Turn 5 | Turn 6 | Turn 7 | Turn 8 | Turn 9 | Turn 10 |
| --- | --- | --- | --- | --- | --- | --- |
| Killian | 1.0 2.2 / 1.6 3.2 | 1.7 3.8 / 1.9 4.1 | 2.4 5.0 / 2.2 4.6 | 2.1 4.3 / 2.6 5.2 | 2.5 4.8 / 2.8 5.7 | 3.8 7.6 / 2.8 5.7 |
| Breena | 0.6 0.8 / 1.0 2.0 | 0.9 2.1 / 1.3 2.9 | 1.1 2.3 / 1.7 4.0 | 1.5 3.8 / 1.8 4.7 | 1.8 4.2 / 2.1 5.5 | 1.6 4.1 / 2.4 6.1 |
| Aminatou | 1.0 2.6 / 0.7 1.9 | 1.2 3.0 / 1.0 2.6 | 1.6 4.1 / 1.2 3.7 | 1.3 3.9 / 1.7 5.1 | 1.2 3.4 / 2.0 6.2 | 1.2 3.6 / 2.0 6.5 |
| The Wise Mothman | 0.7 1.8 / 1.0 2.6 | 1.0 2.5 / 1.4 3.7 | 1.4 3.5 / 1.6 4.6 | 1.4 4.2 / 1.9 5.6 | 1.7 5.1 / 2.1 6.2 | 2.6 7.2 / 2.4 6.9 |
| Ixhel | 1.0 2.1 / 1.1 2.2 | 1.0 2.2 / 1.4 3.2 | 1.3 3.2 / 1.7 3.9 | 1.1 2.7 / 2.0 4.9 | 1.8 4.2 / 2.2 5.5 | 2.2 6.1 / 2.5 6.3 |
| Dihada | 0.8 2.6 / 1.1 2.5 | 0.6 1.2 / 1.5 3.4 | 1.1 3.6 / 2.1 5.0 | 1.3 4.1 / 2.7 6.5 | 1.6 6.2 / 3.5 8.2 | 2.0 6.2 / 4.5 10.5 |
| Anikthea | 1.2 2.5 / 1.5 3.2 | 1.6 3.7 / 2.1 5.2 | 1.9 5.6 / 2.8 6.8 | 1.7 5.8 / 4.0 10.2 | 1.9 4.8 / 5.1 13.4 | 4.2 9.8 / 6.5 16.9 |
| Obuun | 0.3 0.8 / 0.9 1.5 | 0.8 1.8 / 1.3 2.5 | 1.1 3.1 / 1.7 3.6 | 0.9 2.7 / 2.2 4.5 | 0.6 2.2 / 2.7 5.8 | 1.5 5.2 / 3.3 7.1 |
| Zimone | 1.3 0.5 / 1.4 0.7 | 1.5 1.1 / 1.8 1.3 | 1.4 0.7 / 2.3 1.6 | 1.4 0.9 / 2.6 1.8 | 1.6 1.0 / 2.8 2.0 | 1.5 1.0 / 3.1 2.1 |
| Sidar Jabari of Zhalfir | 1.0 3.2 / 1.3 3.2 | 1.5 4.8 / 1.9 4.9 | 1.7 5.3 / 2.6 6.7 | 2.2 7.3 / 3.8 9.9 | 2.4 7.2 / 5.1 12.9 | 2.7 8.3 / 5.8 14.4 |
| Tegwyll | 1.2 2.7 / 1.5 3.1 | 1.7 3.4 / 2.0 4.2 | 2.1 5.0 / 2.6 5.7 | 2.4 6.2 / 3.2 7.1 | 3.3 8.3 / 3.7 8.3 | 4.5 8.0 / 4.1 9.2 |

## Rules and scope

A local scan compiled 33,587 raw script files, including variants and cards outside Commander. Counts below are overlapping script matches, not claims of full support.

- `AiController.checkETBEffectsPreparedCard`, `ComputerUtilAbility.isFullyTargetable` and `ChangeZoneAi` (lines 1072–1114) explain the entry refusal. During a pod's ordinary Forge cast assessment, a mandatory self-entry graveyard exile with zero required targets still needs an opposing candidate, unless the script permits own targets. A zero minimum is always fully targetable, so the emergency creature exception does not apply. There were 26 candidate scripts before checking legal targets. Optional entry triggers and casts by effect remain separate.
- `CardProperty` (lines 458–487) tests the attached Aura's controller or identity. Seven scripts use these two restrictions. This does not implement every attack prohibition or every last-known attachment.
- `PhaseHandler` (lines 625–645) and `TriggerAttackersDeclared` separate groups by defender before the all-attacker event. Thirty scripts have a top-level per-defender trigger. Attacker counts, attacked-player life checks on declaration and resolution, non-targeted single counter choices and the destination of attacking tokens are now honored in pods. Multi-choice distributions are still partial. The new declaration dispatch and count check are scoped to pods after the duel check below.
- `RadiationEffect`, `Player.createRadiationEffect`, `InternalRadiationEffect`, `GameAction.mill` and `TriggerMilledAll` specify rad counters, precombat-main timing, nonland life loss and a single filtered batch per mill instruction. There are 22 radiation scripts, one gain-life replacement and three batch triggers. Individual `Milled` triggers and `milledThisTurn` targeting remain partial. `CountersProliferateAi.chooseSingleEntity` chooses poisoned opponents or unpoisoned friendly players with energy or experience. All their existing counter kinds increase. The 100 proliferate scripts share the resolver. This does not retune activation frequency.
- `PlayerProperty` uses positive poison for poisoned and three for corrupted. Eight scripts mention these properties. Matching opponents can now supply cards for existing exile permissions. Complex graveyard-controller filters remain partial.
- `CardFactoryUtil` (lines 1463–1485) and `RevealAi` model the first draw, reveal decision and immediate play. Seventeen printed miracles and three hand grants were found. The simulator checks affordability, preserves colored costs and requires the same card to remain in hand. It does not reproduce all Java spell evaluations or the full choice of top-card order.

## Version 4 results

The baseline is `62309c5` (`pace2`). The new records are `miss4`. Both used `CARD_USE=forge`, 100 attempts per lineup, the first 200 lineups of `pod-dev` and all 240 of `pod-holdout2`. All 44,000 seeds, seats and deck names match across runs. A change in a deck’s opponents can change its score. These are combined results, without separate pod estimates for each rule.

| Deck | Java % | pace2 % | miss4 % | Direct change |
| --- | ---: | ---: | ---: | --- |
| Killian | 50.00 | 21.64 | 30.42 | Friendly Aura checks |
| Breena | 46.67 | 24.47 | 28.12 | Per-defender rewards |
| Aminatou | 43.33 | 20.84 | 24.81 | Miracle |
| The Wise Mothman | 30.00 | 13.24 | 30.80 | Radiation and mill triggers |
| Ixhel | 40.00 | 28.41 | 30.84 | Corrupted and proliferate |
| Dihada | 20.00 | 41.63 | 40.57 | None for loyalty or legend choices |
| Anikthea | 23.33 | 42.43 | 31.12 | Entry assessment |
| Obuun | 13.33 | 28.85 | 27.18 | None for land animation |
| Zimone | 13.33 | 26.53 | 25.13 | None for X spells |
| Sidar Jabari | 30.00 | 43.07 | 41.91 | None for recursion |
| Tegwyll | 13.33 | 25.07 | 23.51 | None for Faerie tokens |

Damage through turn ten tells a different story from some of the win rates. Anikthea moved from 38.0 to 24.3 (Java 17.9), Breena from 17.0 to 23.0 (24.8) and Killian from 20.7 to 23.6 (24.7). Incoming damage **rose** for Breena from 17.9 to 19.4 (16.0) and Killian from 21.5 to 22.3 (15.0). Mothman went from 19.8 to **35.6** (22.7). Investigate counter recipient choice and repeated mill batches before trusting that apparent win-rate match. Dihada still deals 31.7 (21.0). Check loyalty mode selection and commander cast timing next.

| Set | Run | Decided | Deck gap (pp) | Corrected RMS | Deck r | Log loss | Brier | Hits | Damage by 6 / 10 | First exit | Rounds |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pod-holdout2 | Java | 240 | | | | | | | 4.27 / 19.95 | 9.93 | 14.89 |
| | pace2 | 23,996 | 9.62 | 9.24 | .52 | 1.3479 | .7350 | 38% | 4.61 / 19.92 | 10.13 | 15.20 |
| | miss4 | 23,991 | 7.86 | 6.07 | .68 | 1.2990 | .7105 | 42% | 4.71 / 20.07 | 10.00 | 15.02 |
| pod-dev | Java | 200 | | | | | | | 6.24 / 25.80 | 9.32 | 13.83 |
| | pace2 | 19,984 | 8.32 | 4.00 | .67 | 1.3493 | .7159 | 42% | 6.07 / 23.85 | 9.40 | 14.27 |
| | miss4 | 19,983 | 8.23 | 3.88 | .67 | 1.3506 | .7154 | 43% | 6.08 / 24.00 | 9.39 | 14.25 |

The table uses `pod.py`. With half a win per seat in `podcal.py`, log loss on the diagnosed set moved from 1.3500 to 1.2996. The paired change was −.0503 (95% bootstrap interval −.0847 to −.0175). On pod-dev it moved from 1.3532 to 1.3546, +.0014 (−.0080 to +.0117). The latter is inconclusive. At 60% prediction weight the paired changes were −.0255 and +.0003. Calibration is unchanged.

### Duels, speed and limits

| Duel set | Attempts | Main deck / pair gap (pp) | Shared declarations | Final deck / pair gap (pp) |
| --- | ---: | ---: | ---: | ---: |
| engine-wide | 9,000 | 5.838 / 12.007 | 5.816 / 11.984 | 5.816 / 11.996 |
| engine-compare | 4,600 | 4.323 / 8.317 | 4.397 / 8.323 | 4.323 / 8.317 |

Applying the new attack declarations to duels as well (`51d6bdd`, measured with the other rules through `c13241b`) changed 26 older winners. A solo attack lost a Tide Skimmer draw in seed 178. Neyali granted exile access with incomplete attack-history support in 1817. Even enabling only the per-defender event changed 21 older winners, all involving Banner Charge. Commit `06fd013` keeps both changes in pods. Final older records matched main byte for byte. Seven wide winners changed. Both wide runs reached the work limit at seed 641440.

Sequential replays of the first ten seeds per pod-dev lineup averaged 21.51 ms on main and 18.93 ms here. All 2,000 records matched each version's full run exactly. The concurrent prediction runs averaged 21.59 ms on pod-dev (four draws, 13 limits) and 21.69 ms on pod-holdout2 (eight draws, one object limit). Timing depends on machine load. In lineup 400144, seed 13156770, Miracle Worker dealt 1,312 combat damage events. The 51.8-second outlier reproduced in 39.7 seconds with the same record. Profiling showed repeated layer evaluation, state checks and target selection. Large copy boards remain a runtime risk.

Stress seed 20270105 had no crashes or invariant failures in 3,000 games per table size. All duels completed. Four-player seeds 21457955 and 39901306 reached the same object and turn limits as main.
