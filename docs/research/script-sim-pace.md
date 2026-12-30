# Commander pace and loss audit

This supplements the [version 3 results](script-sim.md#pod-pace-and-loss-observations-simulator-version-3). Among the first 200 development lineups, 126 had complete Java logs. The diagnostic replays used ten seeds per lineup on main (5c81db4) and final, with 1,257 and 1,256 completed games respectively. A separate observation run sampled ten seeds for all 200 lineups on each version. The compact records matched the corresponding scored records exactly.

## Combat by personal turn

Rows pool counts across seats that reached declaration. The observer linked damage to attackers by card ID, summing repeated strikes. The audit excludes turns with extra combat phases or incomplete declarations. Player combat damage excludes damage to planeswalkers. Army estimates use only known active boards and printed or resolution power. Attacker power, printed evasion and net bonus use declarations matched by name to a creature in the scripts. Evasion includes flying, fear, intimidate, horsemanship, menace and shadow. Net bonus divides the sum of damage above or below printed power on connecting hits by the number of matched unblocked declarations. It includes counters, equipment, double strike, damage modifiers and other changes. It cannot isolate the contribution of pump spells.

| Turn | Version | Turns | Known boards | Board power | Eligible power | Attack % | Attackers per attack | Power per matched attacker | Matched % | Blocked % | Damage per unblocked | Evasion % | Net bonus | Damage per turn | Walker % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | Forge | 503 | 416 | 2.44 | 1.92 | 36.18 | 1.43 | 2.72 | 84.23 | 5.00 | 3.35 | 25.11 | 0.92 | 1.69 | 3.08 |
| 5 | Main | 5018 | 5018 | 2.80 | 2.47 | 38.02 | 1.48 | 2.47 | 85.59 | 6.05 | 3.13 | 25.31 | 0.90 | 1.75 | 1.24 |
| 5 | Final | 5014 | 5014 | 3.01 | 2.55 | 44.30 | 1.48 | 2.48 | 86.00 | 5.43 | 3.21 | 22.66 | 0.95 | 2.08 | 1.07 |
| 6 | Forge | 500 | 350 | 3.67 | 3.15 | 48.20 | 1.65 | 2.89 | 80.35 | 8.31 | 3.79 | 25.08 | 1.39 | 2.82 | 3.53 |
| 6 | Main | 4986 | 4986 | 4.20 | 3.79 | 42.24 | 1.72 | 2.82 | 82.40 | 7.93 | 3.60 | 30.61 | 1.11 | 2.52 | 2.46 |
| 6 | Final | 4972 | 4972 | 4.51 | 3.90 | 49.60 | 1.74 | 2.78 | 82.86 | 7.66 | 3.59 | 26.86 | 1.14 | 2.99 | 1.91 |
| 7 | Forge | 496 | 285 | 5.19 | 4.54 | 47.38 | 1.95 | 3.19 | 75.60 | 12.42 | 4.14 | 32.28 | 1.73 | 3.68 | 1.52 |
| 7 | Main | 4919 | 4919 | 5.66 | 5.19 | 42.49 | 2.00 | 3.04 | 77.80 | 12.34 | 3.82 | 33.90 | 1.33 | 2.97 | 2.72 |
| 7 | Final | 4867 | 4867 | 6.00 | 5.35 | 50.79 | 2.01 | 3.04 | 79.78 | 12.21 | 3.92 | 28.98 | 1.34 | 3.67 | 2.48 |
| 8 | Forge | 469 | 222 | 6.84 | 6.09 | 54.16 | 2.36 | 3.17 | 76.80 | 18.70 | 4.83 | 30.87 | 2.24 | 5.29 | 1.00 |
| 8 | Main | 4720 | 4720 | 7.11 | 6.68 | 43.77 | 2.32 | 3.18 | 74.49 | 17.36 | 3.93 | 35.76 | 1.43 | 3.53 | 2.54 |
| 8 | Final | 4608 | 4608 | 7.54 | 6.81 | 52.04 | 2.34 | 3.12 | 75.33 | 17.52 | 4.02 | 31.27 | 1.50 | 4.26 | 2.30 |
| 9 | Forge | 428 | 158 | 7.96 | 7.27 | 50.23 | 2.83 | 3.24 | 71.92 | 21.51 | 4.25 | 35.16 | 1.87 | 5.00 | 1.31 |
| 9 | Main | 4450 | 4450 | 8.25 | 7.73 | 43.17 | 2.74 | 3.20 | 71.16 | 19.90 | 4.06 | 35.42 | 1.74 | 4.12 | 2.05 |
| 9 | Final | 4257 | 4257 | 8.79 | 7.98 | 51.75 | 2.73 | 3.15 | 71.45 | 20.45 | 4.19 | 32.40 | 1.82 | 5.01 | 2.38 |
| 10 | Forge | 379 | 107 | 8.27 | 7.46 | 49.60 | 3.27 | 3.33 | 67.15 | 22.44 | 4.62 | 28.33 | 2.15 | 6.25 | 1.63 |
| 10 | Main | 4032 | 4032 | 9.55 | 9.04 | 43.55 | 3.29 | 3.24 | 66.30 | 22.76 | 4.23 | 34.61 | 1.93 | 5.17 | 1.75 |
| 10 | Final | 3778 | 3778 | 9.81 | 8.96 | 51.48 | 3.17 | 3.17 | 68.35 | 22.63 | 4.21 | 30.38 | 2.00 | 5.79 | 1.90 |
| 11 | Forge | 338 | 79 | 8.34 | 7.70 | 45.86 | 3.75 | 3.32 | 66.44 | 22.55 | 4.28 | 31.35 | 2.33 | 5.96 | 2.24 |
| 11 | Main | 3526 | 3526 | 10.48 | 9.92 | 45.09 | 3.75 | 3.17 | 64.36 | 23.55 | 4.41 | 32.45 | 2.12 | 6.19 | 1.71 |
| 11 | Final | 3239 | 3239 | 10.80 | 9.86 | 51.93 | 3.56 | 3.17 | 67.12 | 24.17 | 4.56 | 30.79 | 2.34 | 6.89 | 1.71 |
| 12 | Forge | 257 | 42 | 10.74 | 10.12 | 45.52 | 4.05 | 3.37 | 71.31 | 29.75 | 5.52 | 34.32 | 3.42 | 7.51 | 0.63 |
| 12 | Main | 2966 | 2966 | 11.88 | 11.18 | 47.37 | 4.36 | 3.11 | 62.92 | 22.63 | 4.25 | 31.99 | 2.10 | 7.52 | 1.14 |
| 12 | Final | 2659 | 2659 | 11.93 | 10.88 | 52.99 | 4.04 | 3.13 | 65.54 | 24.08 | 4.01 | 30.23 | 2.02 | 7.19 | 1.30 |
| all | Forge | 3370 | 1659 | 5.15 | 4.54 | 47.09 | 2.52 | 3.19 | 73.11 | 18.93 | 4.39 | 30.72 | 2.01 | 4.46 | 1.73 |
| all | Main | 34617 | 34617 | 7.04 | 6.57 | 42.88 | 2.60 | 3.06 | 71.32 | 18.05 | 3.99 | 32.86 | 1.60 | 3.93 | 1.92 |
| all | Final | 33394 | 33394 | 7.26 | 6.54 | 50.30 | 2.50 | 3.03 | 73.38 | 17.95 | 4.00 | 29.53 | 1.63 | 4.42 | 1.92 |
| matched | Forge | 1659 | 1659 | 5.15 | 4.54 | 40.15 | 1.77 | 3.05 | 89.40 | 14.76 | 4.46 | 31.88 | 1.86 | 2.88 | 2.29 |
| matched | Main | 15680 | 15680 | 5.17 | 4.79 | 40.87 | 2.07 | 2.87 | 77.22 | 14.15 | 3.84 | 32.88 | 1.48 | 2.92 | 1.97 |
| matched | Final | 15395 | 15395 | 5.41 | 4.83 | 48.37 | 2.04 | 2.83 | 78.94 | 14.46 | 3.86 | 28.80 | 1.53 | 3.41 | 1.99 |

Matched rows restrict both versions to lineup, seat and turn combinations with an identifiable Java army. Board recovery favors simpler games. Eligibility can miss taps, counters and dynamic restrictions.

## Where the missing damage went

The headline comparison uses all 200 lineups and includes turns 1–10 for seats reaching turn ten. To connect it to the attack decisions, restrict to turns 5–10 of those seats in the log sample. Multiply observed turns per seat, attack frequency, attackers per attack, unblocked share and damage per unblocked attacker. Allocate the product difference in proportion to each factor’s log ratio (logarithmic mean decomposition). Add player damage by blocked attackers and by sources outside the declarations separately. Positive entries mean Java did more damage.

| Java minus simulator, damage per seat | Main | Final |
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

Within damage per unblocked attacker, split the mean into matched creatures and other declarations. Weight each group’s change by its average share across the two engines, and the share change by their average difference in damage. Split matched damage into printed power plus the net bonus above, subtracting printed power for nonconnecting attackers. Converting to the same per-seat units, printed power accounts for +0.31 on main and +0.59 on final, net bonus for +0.87 and +0.71, and nonconnections, composition and other attackers together for +0.10 and −0.14. A separate split grouping all unblocked declarations by visible printed evasion gives a mix effect of −0.11 and +0.02. It overlaps the preceding split. Unknown keywords count as absent. Board power and evasion also influence declarations and blocks, so none of these differences establish independent causal effects.

Game 100079 on global turn 39 shows Kalemne attacking Jared Carthalion. Walker attacks account for under 2% of all declarations here. In 100184 on turn 23 Java used Flawless Maneuver before Adriana attacked. The simulator still handles instant combat tricks after blocks. Forge’s default profile allows holding tricks, and the decision in `ComputerUtilCard.shouldPumpCard` depends on the ability and targets. A blanket chance to pump before attacking would ignore these conditions.

## Agreement with observed games

Each entry gives the pooled seat average and Pearson correlation across deck averages. Java contributed 504 seats and 378 losses. Command timing conditions on a cast (39 decks), elimination on a loss (40 decks). Other rows cover 40 decks. The small number of Java games per deck makes even these correlations noisy.

| Observation | Java | Main (r) | Final (r) | Java losses | Main losses (r) | Final losses (r) |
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

The slow-start flag occurred less often here, but seats with it won 27.3% in Forge and 30.5% in the final simulator. Neither aggregate supports treating it as a general loss cause. The early land-play proxy was associated with fewer wins (14.3% and 20.3%), but the displayed land shortage uses lands actually controlled, which can include ramp and losses. Forge’s `GameLogFormatter` omits normal draws and many zone changes. Exact land shortage, hand sizes, empty-hand streaks and flood cannot be validated from these logs. The UI excludes color and stuck-card flags for script pods.
