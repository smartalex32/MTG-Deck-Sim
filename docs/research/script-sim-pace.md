# Commander pace and loss audit

This supplements the [version 3 results](script-sim.md#pod-pace-and-loss-observations-simulator-version-3). Among the first 200 development lineups, 126 had complete Java logs. The diagnostic replays used ten seeds per lineup on main (5c81db4) and the first version 3 run, with 1,257 and 1,256 completed games respectively. A separate observation run sampled ten seeds for all 200 lineups on each version. The compact records matched the corresponding scored records exactly.

## Combat by personal turn

Rows pool counts across seats that reached declaration. The observer linked damage to attackers by card ID, summing repeated strikes. The audit excludes turns with extra combat phases or incomplete declarations. Player combat damage excludes damage to planeswalkers. Army estimates use only known active boards and printed or resolution power. Attacker power, printed evasion and net bonus use declarations matched by name to a creature in the scripts. Evasion includes flying, fear, intimidate, horsemanship, menace and shadow. Net bonus divides the sum of damage above or below printed power on connecting hits by the number of matched unblocked declarations. It includes counters, equipment, double strike, damage modifiers and other changes. It cannot isolate the contribution of pump spells.

| Turn | Version | Turns | Known boards | Board power | Eligible power | Attack % | Attackers per attack | Power per matched attacker | Matched % | Blocked % | Damage per unblocked | Evasion % | Net bonus | Damage per turn | Walker % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | Forge | 503 | 416 | 2.44 | 1.92 | 36.18 | 1.43 | 2.72 | 84.23 | 5.00 | 3.35 | 25.11 | 0.92 | 1.69 | 3.08 |
| 5 | Main | 5018 | 5018 | 2.80 | 2.47 | 38.02 | 1.48 | 2.47 | 85.59 | 6.05 | 3.13 | 25.31 | 0.90 | 1.75 | 1.24 |
| 5 | Round 1 | 5014 | 5014 | 3.01 | 2.55 | 44.30 | 1.48 | 2.48 | 86.00 | 5.43 | 3.21 | 22.66 | 0.95 | 2.08 | 1.07 |
| 5 | Round 2 | 5022 | 5022 | 2.93 | 2.48 | 38.97 | 1.48 | 2.53 | 86.06 | 5.57 | 3.31 | 24.23 | 1.02 | 1.90 | 1.07 |
| 6 | Forge | 500 | 350 | 3.67 | 3.15 | 48.20 | 1.65 | 2.89 | 80.35 | 8.31 | 3.79 | 25.08 | 1.39 | 2.82 | 3.53 |
| 6 | Main | 4986 | 4986 | 4.20 | 3.79 | 42.24 | 1.72 | 2.82 | 82.40 | 7.93 | 3.60 | 30.61 | 1.11 | 2.52 | 2.46 |
| 6 | Round 1 | 4972 | 4972 | 4.51 | 3.90 | 49.60 | 1.74 | 2.78 | 82.86 | 7.66 | 3.59 | 26.86 | 1.14 | 2.99 | 1.91 |
| 6 | Round 2 | 4986 | 4986 | 4.47 | 3.87 | 44.00 | 1.77 | 2.81 | 81.77 | 8.69 | 3.71 | 29.04 | 1.30 | 2.77 | 1.86 |
| 7 | Forge | 496 | 285 | 5.19 | 4.54 | 47.38 | 1.95 | 3.19 | 75.60 | 12.42 | 4.14 | 32.28 | 1.73 | 3.68 | 1.52 |
| 7 | Main | 4919 | 4919 | 5.66 | 5.19 | 42.49 | 2.00 | 3.04 | 77.80 | 12.34 | 3.82 | 33.90 | 1.33 | 2.97 | 2.72 |
| 7 | Round 1 | 4867 | 4867 | 6.00 | 5.35 | 50.79 | 2.01 | 3.04 | 79.78 | 12.21 | 3.92 | 28.98 | 1.34 | 3.67 | 2.48 |
| 7 | Round 2 | 4862 | 4862 | 6.10 | 5.39 | 46.61 | 2.08 | 3.06 | 79.01 | 13.20 | 4.00 | 31.64 | 1.39 | 3.54 | 2.50 |
| 8 | Forge | 469 | 222 | 6.84 | 6.09 | 54.16 | 2.36 | 3.17 | 76.80 | 18.70 | 4.83 | 30.87 | 2.24 | 5.29 | 1.00 |
| 8 | Main | 4720 | 4720 | 7.11 | 6.68 | 43.77 | 2.32 | 3.18 | 74.49 | 17.36 | 3.93 | 35.76 | 1.43 | 3.53 | 2.54 |
| 8 | Round 1 | 4608 | 4608 | 7.54 | 6.81 | 52.04 | 2.34 | 3.12 | 75.33 | 17.52 | 4.02 | 31.27 | 1.50 | 4.26 | 2.30 |
| 8 | Round 2 | 4628 | 4628 | 7.54 | 6.80 | 47.71 | 2.40 | 3.14 | 74.62 | 18.48 | 4.32 | 32.77 | 1.67 | 4.29 | 2.22 |
| 9 | Forge | 428 | 158 | 7.96 | 7.27 | 50.23 | 2.83 | 3.24 | 71.92 | 21.51 | 4.25 | 35.16 | 1.87 | 5.00 | 1.31 |
| 9 | Main | 4450 | 4450 | 8.25 | 7.73 | 43.17 | 2.74 | 3.20 | 71.16 | 19.90 | 4.06 | 35.42 | 1.74 | 4.12 | 2.05 |
| 9 | Round 1 | 4257 | 4257 | 8.79 | 7.98 | 51.75 | 2.73 | 3.15 | 71.45 | 20.45 | 4.19 | 32.40 | 1.82 | 5.01 | 2.38 |
| 9 | Round 2 | 4273 | 4273 | 8.80 | 8.06 | 48.80 | 2.78 | 3.15 | 72.46 | 18.73 | 4.21 | 32.25 | 1.83 | 4.92 | 2.36 |
| 10 | Forge | 379 | 107 | 8.27 | 7.46 | 49.60 | 3.27 | 3.33 | 67.15 | 22.44 | 4.62 | 28.33 | 2.15 | 6.25 | 1.63 |
| 10 | Main | 4032 | 4032 | 9.55 | 9.04 | 43.55 | 3.29 | 3.24 | 66.30 | 22.76 | 4.23 | 34.61 | 1.93 | 5.17 | 1.75 |
| 10 | Round 1 | 3778 | 3778 | 9.81 | 8.96 | 51.48 | 3.17 | 3.17 | 68.35 | 22.63 | 4.21 | 30.38 | 2.00 | 5.79 | 1.90 |
| 10 | Round 2 | 3833 | 3833 | 9.98 | 9.10 | 49.23 | 3.18 | 3.16 | 68.99 | 21.39 | 4.42 | 31.39 | 2.07 | 5.88 | 2.11 |
| 11 | Forge | 338 | 79 | 8.34 | 7.70 | 45.86 | 3.75 | 3.32 | 66.44 | 22.55 | 4.28 | 31.35 | 2.33 | 5.96 | 2.24 |
| 11 | Main | 3526 | 3526 | 10.48 | 9.92 | 45.09 | 3.75 | 3.17 | 64.36 | 23.55 | 4.41 | 32.45 | 2.12 | 6.19 | 1.71 |
| 11 | Round 1 | 3239 | 3239 | 10.80 | 9.86 | 51.93 | 3.56 | 3.17 | 67.12 | 24.17 | 4.56 | 30.79 | 2.34 | 6.89 | 1.71 |
| 11 | Round 2 | 3283 | 3283 | 11.15 | 9.91 | 48.80 | 3.65 | 3.19 | 67.45 | 23.04 | 4.49 | 31.14 | 2.34 | 6.70 | 1.76 |
| 12 | Forge | 257 | 42 | 10.74 | 10.12 | 45.52 | 4.05 | 3.37 | 71.31 | 29.75 | 5.52 | 34.32 | 3.42 | 7.51 | 0.63 |
| 12 | Main | 2966 | 2966 | 11.88 | 11.18 | 47.37 | 4.36 | 3.11 | 62.92 | 22.63 | 4.25 | 31.99 | 2.10 | 7.52 | 1.14 |
| 12 | Round 1 | 2659 | 2659 | 11.93 | 10.88 | 52.99 | 4.04 | 3.13 | 65.54 | 24.08 | 4.01 | 30.23 | 2.02 | 7.19 | 1.30 |
| 12 | Round 2 | 2716 | 2716 | 12.03 | 10.98 | 49.59 | 4.12 | 3.24 | 66.04 | 23.29 | 4.70 | 31.61 | 2.29 | 8.03 | 1.69 |
| all | Forge | 3370 | 1659 | 5.15 | 4.54 | 47.09 | 2.52 | 3.19 | 73.11 | 18.93 | 4.39 | 30.72 | 2.01 | 4.46 | 1.73 |
| all | Main | 34617 | 34617 | 7.04 | 6.57 | 42.88 | 2.60 | 3.06 | 71.32 | 18.05 | 3.99 | 32.86 | 1.60 | 3.93 | 1.92 |
| all | Round 1 | 33394 | 33394 | 7.26 | 6.54 | 50.30 | 2.50 | 3.03 | 73.38 | 17.95 | 4.00 | 29.53 | 1.63 | 4.42 | 1.92 |
| all | Round 2 | 33603 | 33603 | 7.34 | 6.58 | 46.26 | 2.57 | 3.06 | 73.26 | 17.78 | 4.20 | 30.86 | 1.75 | 4.40 | 2.00 |
| matched | Forge | 1659 | 1659 | 5.15 | 4.54 | 40.15 | 1.77 | 3.05 | 89.40 | 14.76 | 4.46 | 31.88 | 1.86 | 2.88 | 2.29 |
| matched | Main | 15680 | 15680 | 5.17 | 4.79 | 40.87 | 2.07 | 2.87 | 77.22 | 14.15 | 3.84 | 32.88 | 1.48 | 2.92 | 1.97 |
| matched | Round 1 | 15395 | 15395 | 5.41 | 4.83 | 48.37 | 2.04 | 2.83 | 78.94 | 14.46 | 3.86 | 28.80 | 1.53 | 3.41 | 1.99 |
| matched | Round 2 | 15494 | 15494 | 5.53 | 4.88 | 43.78 | 2.09 | 2.86 | 79.31 | 14.21 | 3.98 | 31.00 | 1.66 | 3.30 | 2.01 |

Matched rows restrict all versions to lineup, seat and turn combinations with an identifiable Java army. Board recovery favors simpler games. Eligibility can miss taps, counters and dynamic restrictions.

## Where the missing damage went

The headline comparison uses all 200 lineups and includes turns 1–10 for seats reaching turn ten. To connect it to the attack decisions, restrict to turns 5–10 of those seats in the log sample. Multiply observed turns per seat, attack frequency, attackers per attack, unblocked share and damage per unblocked attacker. Allocate the product difference in proportion to each factor’s log ratio (logarithmic mean decomposition). Add player damage by blocked attackers and by sources outside the declarations separately. Positive entries mean Java did more damage.

| Java minus simulator, damage per seat | Main | Round 1 |
| --- | ---: | ---: |
| Turns observed | +0.00 | +0.00 |
| Frequency of attacking | +2.04 | −1.17 |
| Attackers per attack | +0.81 | +1.30 |
| Unblocked share | −0.19 | −0.16 |
| Damage per unblocked attacker | +1.28 | +1.16 |
| Damage through blocks | +0.45 | +0.38 |
| Other sources, including creatures entering attacking | −0.13 | −0.13 |
| **Logged window** | **4.26** | **1.38** |
| Earlier turns, sample and excluded combats | +0.22 | −0.05 |
| **All 200 lineups through turn ten** | **4.48** | **1.33** |

Within damage per unblocked attacker, split the mean into matched creatures and other declarations. Weight each group’s change by its average share across the two engines, and the share change by their average difference in damage. Split matched damage into printed power plus the net bonus above, subtracting printed power for nonconnecting attackers. Converting to the same per-seat units, printed power accounts for +0.31 on main and +0.59 in round one, net bonus for +0.87 and +0.71, and nonconnections, composition and other attackers together for +0.10 and −0.14. A separate split grouping all unblocked declarations by visible printed evasion gives a mix effect of −0.11 and +0.02. It overlaps the preceding split. Unknown keywords count as absent. Board power and evasion also influence declarations and blocks, so none of these differences establish independent causal effects.

Game 100079 on global turn 39 shows Kalemne attacking Jared Carthalion. Walker attacks account for under 2% of all declarations here. In 100184 on turn 23 Java used Flawless Maneuver before Adriana attacked. The simulator still handles instant combat tricks after blocks. Forge’s default profile allows holding tricks, and the decision in `ComputerUtilCard.shouldPumpCard` depends on the ability and targets. A blanket chance to pump before attacking would ignore these conditions.

## Agreement with observed games

Each entry gives the pooled seat average and Pearson correlation across deck averages. Java contributed 504 seats and 378 losses. Command timing conditions on a cast (39 decks), elimination on a loss (40 decks). Other rows cover 40 decks. The small number of Java games per deck makes even these correlations noisy.

| Observation | Java | Main (r) | Round 1 (r) | Java losses | Main losses (r) | Round 1 losses (r) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Missed drops, turns 1–5 | 0.518 | 0.483 (.41) | 0.483 (.40) | 0.532 | 0.499 (.21) | 0.493 (.32) |
| Idle turns from turn 4 | 0.472 | 0.258 (.35) | 0.270 (.41) | 0.524 | 0.260 (.32) | 0.272 (.35) |
| Casts by turn 3 | 1.458 | 1.581 (.62) | 1.582 (.62) | 1.463 | 1.583 (.51) | 1.595 (.52) |
| No casts by turn 3 | 17.46% | 11.16% (.38) | 11.11% (.39) | 16.93% | 10.60% (.28) | 10.30% (.31) |
| First commander cast | 6.25 | 6.39 (.69) | 6.26 (.71) | 6.07 | 6.28 (.64) | 6.13 (.65) |
| Commander cast at all | 88.10% | 89.06% (.88) | 88.59% (.85) | 86.77% | 87.68% (.72) | 87.13% (.68) |
| Elimination turn | | | | 11.45 | 12.13 (.24) | 11.56 (.33) |
| Fewer than three lands played by turn 4 | 5.56% | 3.63% (.31) | 3.62% (.30) | 6.35% | 3.93% (.02) | 3.85% (.05) |

Use the raw turn owner and cleanup boundaries. An off-turn response can have the same personal turn number as a completed idle turn. A second land play cannot erase a previous miss. Use the seat’s last personal turn for elimination. The compact lost field carries the game end. Commander names come from each input deck.

The slow-start flag occurred less often here, but seats with it won 27.3% in Forge and 30.5% in the first version 3 run. Neither aggregate supports treating it as a general loss cause. The early land-play proxy was associated with fewer wins (14.3% and 20.3%), but the displayed land shortage uses lands actually controlled, which can include ramp and losses. Forge’s `GameLogFormatter` omits normal draws and many zone changes. Exact land shortage, hand sizes, empty-hand streaks and flood cannot be validated from these logs. The UI excludes color and stuck-card flags for script pods.

## Follow-up on attack decisions, bonuses and idle turns

The first version 3 run above is archived as `pace1final`. The second run uses `pace2`, the same lineups and seeds, and the same observation windows. The Java sample has 504 seats and 4,446 completed personal turns from turn four. On those turns Java made zero, one and multiple casts 13.0%, 55.4% and 31.6% of the time. The first run gave 9.7%, 58.5% and 31.8%. The second gave 10.7%, 58.1% and 31.1%. The discrepancy was mostly extra single-spell turns. Activated abilities do not count as spells. A commander, Adventure or face-down cast does, including seven nameless cast records in the logs. The idle window ends at the active seat’s cleanup, while early casts include off-turn responses up to the third cleanup. Assigning responses by personal turn number instead changes 51 idle totals and 12 early cast totals.

Nine completed turns had no land play and an explicit discard followed by a cycling-land activation in main two after at least five earlier land plays. Examples include Barren Moor in 100079 on global turn 34 and Smoldering Crater in 100125 on turn 33. Keep the land hold. Neither the full hand nor the exact discard-outlet threshold is recoverable. Java kept seven cards in 486 of 504 seats. The first simulation kept seven in 95.5% across all 200 lineups. Forge’s default mulligan cutoff, land evaluation and refusal to cast an unkicked zero-cost Multikicker permanent now apply in pods. `DrawAi`, `DigAi` and `PermanentCreatureAi` also hold ordinary instant draw and flash bodies until just before untapping. The rules use phase and card conditions. No random turn skip was added.

With all opposing armies identifiable, trailing the largest enemy army by two creatures gave 21% attacks in Java and 42% in the first simulation. Leading by one gave 73% and 72%. Only 543 Java turns have those comparisons, disproportionately simple boards. In 100142 on global turn 21 Korozda Guildmage stayed back even after gaining intimidate, with Lovestruck Beast on another board. `notNeededAsBlockers` tests the extra damage from the worst single opponent when releasing a guard, strongest first. Eight decks meet the defensive profile. The simulator uses its existing projected blocks for that comparison. A lone or trailing attack now declines a lethal single block at low aggression. Defender scoring, the monarch and initiative bonuses and the default zero chance of forcing a trade already matched the policy in outline.

### Which hits were missing damage?

Rank by the first run’s deficit in bonus per unblocked attacker times Java declarations, requiring three Java and five simulated observations. Each cell gives count / mean bonus. The second run has 1,258 completed diagnostic games. The names identify examples to inspect. A single extreme hit can dominate this ranking.

| Creature | Java | First run | Round 2 |
| --- | ---: | ---: | ---: |
| Laelia, the Blade Reforged | 4 / 26.50 | 23 / 3.48 | 35 / 3.83 |
| Kalemne, Disciple of Iroas | 26 / 7.92 | 145 / 6.20 | 124 / 5.99 |
| Enduring Scalelord | 10 / 7.00 | 35 / 2.80 | 55 / 5.64 |
| Fallaji Wayfarer | 7 / 6.00 | 15 / 0.33 | 19 / 3.63 |
| Merfolk Cave-Diver | 9 / 14.00 | 48 / 10.23 | 55 / 7.80 |
| Goblin Piledriver | 6 / 8.83 | 9 / 3.44 | 12 / 7.00 |
| Éomer, King of Rohan | 5 / 11.00 | 10 / 4.80 | 18 / 9.11 |
| Ghost of Ramirez DePietro | 12 / 3.67 | 47 / 1.34 | 42 / 1.02 |
| Ikra Shidiqi, the Usurper | 4 / 8.00 | 35 / 1.54 | 32 / 1.75 |
| Diregraf Captain | 5 / 6.80 | 24 / 1.71 | 25 / 1.84 |
| Inferno Titan | 4 / 6.50 | 11 / 0.27 | 21 / 4.19 |

In 100142 on global turn 46, Laelia hit for 69 after repeated exile triggers. Forge’s cascade and sequential exile-until effects group zone changes per card. An ordinary dig still groups them together. In 100155 Shared Animosity counts other attackers sharing a creature subtype once each. In 100167 Jared Carthalion grants counters by each recipient’s own color count before combat. In 100164 on turn 42 Inferno Titan activated its pump four times. The simulator can now repeat a mana-only self-pump after blocks using the extra-damage calculation in `ComputerUtilCard.shouldPumpCard`. Equipment activations were already more likely to occur precombat here (86% versus Java’s 80%). Forge’s default profile moves equipment only from a useless creature. No general acceleration of equipment was warranted. Kalemne and Cave-Diver still have large unresolved differences.

The first forecast treated even chump blocks as guaranteed savings at 40 life. After applying `AiBlockController`’s safe-block and trade checks, attack frequency for the defensive decks moved from 43.8% to 48.0% (Java 47.7%, first run 53.0%). Across all decks, attacks when trailing by two fell to 35.2%. With just one eligible attacker, the second run undershot Java (43.0% versus 45.4%).

In the logged turn 5–10 window, the new gap was 1.98. Attack frequency contributed +0.63, group size +0.71, unblocked share −0.15, damage per unblocked attacker +0.45, blocked hits +0.41, other sources −0.08 and observed turns +0.01. The +0.45 includes +0.43 from printed power, +0.41 from net bonus and −0.39 from composition, nonconnections and other attackers. Evasion mix contributed −0.05 on the overlapping split. Earlier turns, sampling and exclusions account for −0.03 of the 1.95 headline gap.

### Second-run agreement

| Observation | Java | Round 2 (r) | Java losses | Round 2 losses (r) |
| --- | ---: | ---: | ---: | ---: |
| Missed drops, turns 1–5 | 0.518 | 0.483 (0.35) | 0.532 | 0.504 (0.25) |
| Idle turns from turn 4 | 0.472 | 0.306 (0.38) | 0.524 | 0.309 (0.35) |
| Casts by turn 3 | 1.458 | 1.550 (0.63) | 1.463 | 1.574 (0.52) |
| No casts by turn 3 | 17.46% | 12.54% (0.43) | 16.93% | 11.53% (0.27) |
| First commander cast | 6.252 | 6.362 (0.66) | 6.067 | 6.231 (0.60) |
| Commander cast at all | 88.10% | 87.84% (0.86) | 86.77% | 85.85% (0.69) |
| Elimination turn |  |  | 11.450 | 11.602 (0.41) |
| Fewer than three lands played by turn 4 | 5.56% | 3.70% (0.17) | 6.35% | 3.97% (0.04) |

These counts remain imperfect proxies for why a seat lost. Of seats without a cast by the third cleanup, 27.3% won in Java and 31.1% in round two. The early land-play proxy has essentially no cross-deck correlation among losses. The logs still cannot verify the empty-hand or flood flags.
