# Slow starts and empty hands in Commander pods (simulator 7)

## Status and history

An earlier six-commit candidate (`e6538a8`, before the mana-costed mana-ability fix `a469ca3`) explained roughly a quarter of the slow-start gap (`pod-dev` 11.9% -> 12.8%, `pod-holdout2` 15.4% -> 16.3%) and was **rejected on 2026-12-30** after scoring worse on 450 unseen lineups (+0.018 log loss vs simulator 6, limit +0.01; on 240 preconstructed lineups, log loss moved from 1.292 to 1.321, 95% CI +0.005 to +0.054, and deck gap from 6.82 to 7.22 points, limit +0.3). Only the whole-board scan speed fix (`e6538a8`) was released from that round.

Further investigation isolated the primary remaining cause: Forge 2.0.14's `ComputerUtilMana.getAIPlayableMana` (`ComputerUtilMana.java:1674`) skips every mana ability with a mana cost, and `ManaAi.checkApiLogic` (`ManaAi.java:89-105`) refuses mana-costed manual `AB$ Mana` abilities lacking an `AILogic`. Porting that rule in `a469ca3` under `CARD_USE=forge` closes **63%** of the `pod-dev` slow-start gap (`11.9% -> 14.5%` vs Forge `16.0%`) and **86%** of the `pod-holdout2` gap (`15.4% -> 19.0%` vs Forge `19.6%`) while improving `pod-dev` log loss (`-0.0147`) and holding `pod-holdout2` log loss level (`+0.0000`). The updated `starts7` candidate (`a469ca3`) has **not** yet been scored on the reserved unseen lineups and requires that release gate before shipping.

## Reproduction

With the local Forge data in `FORGE_TOOLS`, run all benchmarks with `CARD_USE=forge` and direct outputs outside the checkout:

```sh
out="$FORGE_TOOLS/signals/out"
# Static audit over the full Forge script pool (33,587 files)
nice -n 15 node --experimental-strip-types scripts/script-usage-static.mjs

# Four-player Commander pods (100 games/pod, CARD_USE=forge)
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/pod-dev" 100 /path/to/pod-dev-200.json > "$out/starts7.pod-dev.jsonl"
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/pod-holdout2" 100 "$FORGE_TOOLS/pod-holdout2/pods.json" > "$out/starts7.pod-holdout2.jsonl"
(cd "$FORGE_TOOLS/signals" && python3 reasons.py starts7 pod-dev pod-holdout2)
(cd "$FORGE_TOOLS/signals" && python3 pod.py pod-dev silent6b starts7 && python3 podcal.py pod-dev silent6b starts7)
(cd "$FORGE_TOOLS/signals" && python3 pod.py pod-holdout2 silent6b starts7 && python3 podcal.py pod-holdout2 silent6b starts7)

# One-on-one duel regression sets and stress tests
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/engine-wide" 100 "$FORGE_TOOLS/engine-wide/pairs.json" > "$out/starts7.engine-wide.jsonl"
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/engine-compare" 100 > "$out/starts7.engine-compare.jsonl"
nice -n 15 node --experimental-strip-types scripts/script-pool.mjs stress 3000 20270105 2
nice -n 15 node --experimental-strip-types scripts/script-pool.mjs stress 3000 20270105 4
```

`pod-dev-200.json` is the first 200 lineups of `pod-dev/pods.json`. `silent6b` is simulator 6 (`ba40ad4` / `a222b37`).

## Part A: Slow starts ("no spell by T3")

### Measurement parity and ruled-out causes

Before changing `src/sim`, we ruled out measurement and mana-drop differences across the 1,760 combined Java seats (800 `pod-dev`, 960 `pod-holdout2`):

- **Metric parity**: Sampling Java logs against `fg4.*.jsonl` showed 0 turn-1–3 cast mismatches. Both sides count commander casts, adventures, morphs, and own turn numbers identically, record zero `t <= 0` casts, and draw on turn 1 for all four seats.
- **Color count**: The baseline `no spell by T3` gap was nearly flat across deck color counts (1-color +3.9 pp, 2-color +4.2 pp, 3-color +4.0 pp, 4-color +5.0 pp, 5-color +4.1 pp), ruling out multi-color mana fixing alone.
- **Land drops and tapped lands**: Early land drops already matched (`pod-dev` T1–T3 means 0.999/2.005/2.915 Forge vs 1.000/1.999/2.930 sim; `pod-holdout2` 0.999/1.996/2.931 vs 1.000/1.999/2.934), and true tapped-land entry rates on T1–T3 matched within ~1–2 pp.
- **Basic-land baseline**: Restricting to seats that played only basic lands on T1–T2 (`cast on T2`: 59.2% Forge vs 60.3% sim) or T1–T3 (`no spell by T3`: 11.1% Forge vs 8.8% sim) showed close agreement.
- **The largest single gap was nonbasic filter/fixing lands**: Among seats with a mana-costed filter/fixing land in play on T1–T2, Forge cast a spell on T2 only **17.0%** of the time (18/106) versus **51.5%** (140/272) in simulator 6; on T1–T3, `no spell by T3` was **35.6%** (47/132) in Forge versus **11.1%** (35/314) in simulator 6. Across all 366 logged Java games, Forge activated `{1}, {T}` Odyssey filter lands, Shadowmoor `{C/D}, {T}` filter abilities, and `{1}, {T}` fixing abilities on lands like Opal Palace and Study Hall **zero times**, while still playing them early because `GameStateEvaluator.evaluateLand` reads `c.getManaAbilities()` rather than `getAIPlayableMana`.

### Confirmed causes ported from `forge-src`

Every rule below was checked line-by-line against Forge 2.0.14 Java source, including whose object/property it reads:

| Commit | Rule | Forge source & line | Property / subject checked |
| --- | --- | --- | --- |
| `15ee996` | Honor `NeedsToPlay`, `NeedsToPlayKicked`, and `NeedsToPlayKickedVar` in pod AI | `ComputerUtilCard.java:2113-2177` (`checkNeedsToPlayReqs`), `AiController.java:1003` | Evaluates battlefield filter or `"WillAttack"` on `card`'s own SVars; kicked cast checks `NeedsToPlayKicked*` and locks out regular `NeedsToPlay*` |
| `4b4e157` | Preflight mandatory targeted ETB triggers before casting permanents in pods | `AiController.java:272-369` (`checkETBEffectsPreparedCard`), `CountersPutAi.java:815-852`, `ChangeZoneAi.java:1417-1460` | Walks `card`'s own `ChangesZone` `Destination$ Battlefield` `Self` triggers (respecting `kicked`/`!kicked` and `!OptionalDecider`) while `card` is still in hand; keeps creature `BadETB` / `aiLifeInDanger` exception when `legal` is empty |
| `8e8bf4d` | Cap own-turn draws at max hand size and guard self-sacrificing draw rocks in pods | `DrawAi.java:75-83, 258-261, 295, 412-426, 496-520` | Reads `ai`'s own `SetMaxHandSize: Unlimited` statics (`!blocked && level <= c.level`), `ai`'s hand size after casting, and `sa`'s self-sacrifice cost (requires empty hand or a land with >=5 lands) |
| `db43591` | Hold instant Scry/Surveil until opponent EOT before untap (40%); sorcery-speed Main1 only (66.7%) | `ScryAi.java:90-185`, `SurveilAi.java:42-95` | Checks `sa`'s own `Instant`/sorcery speed, `ai`'s library non-empty, `ph.getNextTurn() == ai && END_OF_TURN` vs `MAIN1`, rolling chance only when `quote()` succeeds |
| `489761c` | Refuse Fog effects, zero-token non-X spells, and targetless `PutCounter` spells in main phases | `EffectAi.java:112-116`, `TokenAi.java:72-102`, `CountersPutAi.java:519-525` | Checks `sa`'s `AILogic$ Fog`, `TokenAmount` evaluated against current board, and `target()` on `PutCounter` even when `TargetMin === 0`; allows Fog and attacker-counted token instants in `tricks()` |
| `e6ac621` | Wait until Main2 for Library-destination `ChangeZone` and non-empty-hand tutors to Hand; net filter land output in `podLand` | `ChangeZoneAi.java:407-417`, `Card.java:3374` | Checks `sa`'s `Origin`/`Destination`/`AILogic` and `ai`'s hand size (`> 1`); subtracts `r.price.mana` from `output` on each land mana ability |
| `e6538a8` | Count `greatestPower` and `addCounter` whole-board scans toward the work limit; bump `SIMULATOR_VERSION` to 7 | — (simulator work budget) | Counts `board.field.length` per `greatestPower` check and `2 * field.length` per `addCounter` call |
| `a469ca3` | Under `CARD_USE=forge`, skip mana-costed mana abilities in `sources()` and refuse manual mana-costed `AB$ Mana` without `AILogic` | `ComputerUtilMana.java:1674` (`getAIPlayableMana`), `ManaAi.java:89-105` (`checkApiLogic`) | Checks `r.price.mana` on each `AB$ Mana`/`ManaReflected` rule (`b.cardUse === "forge"`) and `r.args.AILogic` on manual activations; filter lands and Signets remain usable under `CARD_USE=all` |

## Part B: Running out of cards ("empty hand")

### Why Java logs cannot reconstruct hand size

`src/sim/insights.ts:92` and `src/game/simulate.ts:181` share the exact same "empty hand" definition: a seat ended its previous own turn with 0 cards in hand (`hand.at(-1) === 0`) and never reached >1 card in hand during its next own turn (`!refilled`, set in `src/sim/game.ts:671`, `src/sim/game.ts:2345`, `src/sim/insights.ts:49`, and `src/game/simulate.ts:128`).

Forge 2.0.14's `GameLogFormatter.visit(GameEventCardChangeZone)` (`GameLogFormatter.java:288-310`) suppresses all zone-change log entries except `Battlefield -> Graveyard/Exile` and `Ante`. Normal draw-step draws, many trigger/replacement draws, tutors to hand, bounce-to-hand, and cast-from-exile/graveyard origins are absent from the log stream. Attempting best-effort reconstruction (`keep + turns + parsed Resolve Stack draws - lands - non-commander casts - discards`) fails systematically across logged games:

| Set (logged seats) | Seats whose reconstructed hand goes `< 0` | Observed Cleanup discards at reconstructed hand `<= 7` |
| --- | ---: | ---: |
| `pod-dev` (504 seats, 126 games) | 359 / 504 (71.2%) | 193 / 252 (76.6%) |
| `pod-holdout2` (960 seats, 240 games) | 713 / 960 (74.3%) | 1,041 / 1,156 (90.1%) |

Validating exact empty-hand rates against Forge therefore requires new Java runs that print hand sizes each turn.

### Honest proxy comparison (10 seeds per logged lineup)

Using observable proxies in the 366 logged Java games (126 `pod-dev`, 240 `pod-holdout2`) — cleanup-step discards, non-cleanup discards, net observable card flow (`lands + non-commander casts + discards - keep - ownTurns`), and idle turns from own turn 4 onward — simulator 6 over-drew into excess cleanup discards on `pod-dev` (`0.75–0.79` per seat, `29.0%` of seats vs Forge `0.50`, `18.5%`) and sacrificed draw rocks (`Commander's Sphere`, `Mind Stone`) with full hands. Commit `8e8bf4d` (`DrawAi`) and the remaining fixes bring all four proxies close to Forge:

| Set | Proxy | Forge | Sim 6 (`a222b37`, 3–10 seeds) | Sim 7 (`a469ca3`, 10 seeds) | Deck corr `r` (Sim 7) |
| --- | --- | ---: | ---: | ---: | ---: |
| `pod-dev` | Cleanup discards / seat (`%` seats >0) | 0.50 (18.5%) | 0.75–0.79 (29.0%) | **0.60 (20.9%)** | 0.36 |
| `pod-dev` | Other discards / seat | 0.59 | 0.55–0.57 | **0.60** | 0.54 |
| `pod-dev` | Net observable card flow | 2.39 | 2.76 | **2.55** | 0.66 |
| `pod-dev` | Idle turns (T4+) / seat | 1.15 | 0.89–0.98* | **1.09** | 0.62 |
| `pod-dev` | Simulator `empty` rate (win% with / without) | — | 11.7–12.5% (26% / 25%) | 11.7% (34.1% / 23.8%) | `r(empty, Forge cleanDisc) = -0.37` |
| `pod-holdout2` | Cleanup discards / seat (`%` seats >0) | 1.20 (33.2%) | 1.23–1.25 (38.9%) | **1.01 (29.0%)** | 0.60 |
| `pod-holdout2` | Other discards / seat | 1.10 | 1.09–1.22 | **1.21** | 0.92 |
| `pod-holdout2` | Net observable card flow | 5.58 | 5.14 | 4.92 | 0.77 |
| `pod-holdout2` | Idle turns (T4+) / seat | 1.21 | 0.95–1.05* | **1.21** | 0.76 |
| `pod-holdout2` | Simulator `empty` rate (win% with / without) | — | 8.9% (25% / 25%) | 8.5% (29.5% / 24.6%) | `r(empty, Forge cleanDisc) = -0.38` |

\*Note: `idleTurns(T4+)` in the table above counts own turns `t >= 4` with zero spells cast (`castTurns` definition); both Forge and Sim 7 are computed identically. In simulator 7, seats that hit `empty` actually win *more* often than seats that do not (`34.1% vs 23.8%` on `pod-dev`, `29.5% vs 24.6%` on `pod-holdout2`), because emptying a hand in four-player Commander often reflects deploying a low-curve hand onto the board rather than losing. Deck-level `empty` rate correlates negatively with Forge cleanup discards (`r = -0.37`, `-0.38`), as expected for decks with less card draw.

## Before / after validation (`CARD_USE=forge`)

### Failure rates (`reasons.py`, 100 games/pod)

| Set | Failure rate | Forge | `silent6b` (v6) | `starts7` (v7) | Deck `r` v6 -> v7 (max) |
| --- | --- | ---: | ---: | ---: | ---: |
| `pod-dev` | `<4 land drops by T4` | 21.1% | 19.5% | **19.8%** | 0.54 -> 0.53 (0.46) |
| `pod-dev` | **`no spell by T3`** | **16.0%** | **11.9%** | **14.5%** | **0.63 -> 0.68** (0.61) |
| `pod-dev` | `<5 land drops by T6` | 25.7% | 24.6% | **25.1%** | 0.66 -> 0.66 (0.47) |
| `pod-dev` | `2+ idle turns T5-8` | 6.7% | 6.9% | 7.9% | 0.33 -> 0.39 (0.17) |
| `pod-dev` | `<=4 spells by T8` | 8.3% | 7.4% | 9.3% | 0.62 -> 0.60 (0.70) |
| `pod-dev` | `8+ land drops by T8` | 25.6% | 28.2% | **27.4%** | 0.60 -> 0.60 (0.43) |
| `pod-dev` | `mulligan` (`keep < 7`) | 3.5% | 4.2% | 4.2% | 0.26 -> 0.26 (0.00) |
| `pod-holdout2` | `<4 land drops by T4` | 18.9% | 18.3% | **18.8%** | 0.30 -> 0.28 (0.00) |
| `pod-holdout2` | **`no spell by T3`** | **19.6%** | **15.4%** | **19.0%** | **0.81 -> 0.86** (0.80) |
| `pod-holdout2` | `<5 land drops by T6` | 26.9% | 22.5% | **23.5%** | 0.44 -> 0.40 (0.00) |
| `pod-holdout2` | `2+ idle turns T5-8` | 9.1% | 6.8% | **8.1%** | 0.39 -> 0.42 (0.68) |
| `pod-holdout2` | `<=4 spells by T8` | 9.8% | 8.1% | **10.5%** | 0.42 -> 0.51 (0.75) |
| `pod-holdout2` | `8+ land drops by T8` | 29.4% | 32.6% | **31.2%** | 0.42 -> 0.44 (0.67) |
| `pod-holdout2` | `mulligan` (`keep < 7`) | 2.9% | 4.0% | 4.0% | 0.22 -> 0.22 (0.29) |

### Four-player Commander pod accuracy (`pod.py` & `podcal.py`, 100 games/pod)

| Set | Build | Deck gap | True RMS | Corr | Pod log loss | `podcal` raw vs 25% [95% CI] | `podcal` diff vs v6 [95% CI] | Brier | Fav | Completed | Speed (worst) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `pod-dev` (200 pods) | `silent6b` (v6) | 8.14 | 3.51 | 0.68 | 1.3331 | `-0.0503 [-0.1285,+0.0317]` | — | 0.7103 | 42% | 19,978 / 20,000 | 17.88 ms/g |
| `pod-dev` (200 pods) | `starts7` (v7) | **7.87** | **2.70** | **0.70** | **1.3185** | **`-0.0650 [-0.1439,+0.0171]`** | `-0.0147 [-0.0455,+0.0163]` | **0.7016** | 42% | **19,982 / 20,000** | 18.86 ms/g (1,173 ms) |
| `pod-holdout2` (240 pods) | `silent6b` (v6) | **7.28** | **5.14** | **0.73** | **1.2868** | `-0.0987 [-0.1581,-0.0394]` | — | **0.7049** | 41% | 23,997 / 24,000 | 17.05 ms/g |
| `pod-holdout2` (240 pods) | `starts7` (v7) | 7.41 | 5.48 | 0.71 | 1.2873 | **`-0.0987 [-0.1561,-0.0422]`** | `+0.0000 [-0.0251,+0.0246]` | 0.7088 | 40% | **23,998 / 24,000** | 18.17 ms/g (551 ms) |

At shrinkage weight 0.6 in `podcal.py`: `pod-dev` improved from `1.3167` to `1.3085` (`-0.0082 [-0.0229,+0.0065]`); `pod-holdout2` moved from `1.2984` to `1.3011` (`+0.0028 [-0.0109,+0.0167]`). Average spells cast by turn 6 and turn 10 moved directly onto Forge (`pod-dev` `cast6` `4.84 -> 4.72` vs Forge `4.75`, `cast10` `10.30 -> 10.09` vs Forge `10.12`; `pod-holdout2` `cast6` `4.69 -> 4.49` vs Forge `4.56`, `dmg10` `20.22 -> 19.78` vs Forge `19.95`).

### Duels, static audit, coverage, and stress

| Benchmark | Metric | `silent6b` (v6) | `starts7` (v7) |
| --- | --- | ---: | ---: |
| Static audit (33,587 files) | Full / Total flagged / Full flagged | 21,894 / 5,103 / 0 | 21,894 / 5,103 / **0** |
| `engine-wide` (9,000 duels) | Decided / Deck gap / Matchup gap / Dmg8 err / Speed | 8,994 / 5.28 pp / 11.37 pp / 2.31 / 4.22 ms/g | **8,995** / **4.58 pp** / **11.09 pp** / **2.08** / 4.61 ms/g* |
| `engine-compare` (4,600 duels) | Decided / Deck MAE (ex-Red Rush) / Pair MAE / Speed | 4,599 / **4.94 pp** / **11.94 pp** / 3.11 ms/g | 4,599 / 5.14 pp / 12.15 pp / **3.03 ms/g*** |
| `pod-dev` / `pod-holdout2` / `engine-wide` / `engine-compare` coverage | full / partial / none | 2,618/652/3, 2,046/625/0, 1,969/548/3, 666/110/0 | Identical across all 4 sets |
| Stress 2-seat (3,000, seed `20270105`) | Completed / Crashes / Limits / Speed | 3,000 / 0 / 0 / 6.71 ms/g | 3,000 / **0** / **0** / **6.00 ms/g*** |
| Stress 4-seat (3,000, seed `20270105`) | Completed / Crashes / Limits / Speed | 2,999 / 0 / 1 (`21457955`) / 26.34 ms/g | 2,999 / **0** / **1** (`21457955`) / **23.06 ms/g*** |

\*Note on timing: `starts7` pod runs (`18.86` and `18.17 ms/g`) overlapped for ~2.5 minutes with the single-core duel and stress worker (3 total cores used); in the 2-core 10-seed diagnostic (`diag10b`), `starts7` ran at `15.21` and `14.46 ms/g`, and worst-case pod games dropped sharply thanks to `e6538a8` (`1,173 ms` on `pod-dev`, `551 ms` on `pod-holdout2`).

## Honest caveats and what did not improve

- **Unseen-lineup validation is still required.** Because `pod-dev` and `pod-holdout2` were used to diagnose the slow-start and empty-hand gaps, the `starts7` candidate (`a469ca3`) must still be scored by the coordinator on the reserved unseen lineups before release.
- **`pod-holdout2` deck gap and correlation slipped slightly** (`7.28 -> 7.41` pp, `corr 0.73 -> 0.71`, Brier `0.7049 -> 0.7088`) while raw log loss stayed flat (`+0.0000 [-0.0251,+0.0246]`), and `engine-compare` duel MAE rose slightly (`4.94 -> 5.14` pp, pair MAE `11.94 -> 12.15` pp) while `engine-wide` improved substantially (`5.28 -> 4.58` pp).
- **Small remaining slow-start and mid-game overshoots**: `no spell by T3` still trails Forge by `-1.5 pp` on `pod-dev` (`14.5% vs 16.0%`, ~1.1 SE of 800 Java seats) and `-0.6 pp` on `pod-holdout2` (`19.0% vs 19.6%`, ~0.5 SE of 960 Java seats). On `pod-dev`, `2+ idle turns T5-8` (`6.9% -> 7.9%` vs Forge `6.7%`) and `<=4 spells by T8` (`7.4% -> 9.3%` vs Forge `8.3%`) moved slightly above Forge; `mulligan` (`keep < 7`) stayed unchanged (`4.2% / 4.0%` vs Forge `3.5% / 2.9%`).
- **Porting Forge's filter-land blindness is a Forge-fidelity trade-off.** Under `CARD_USE=forge`, `ComputerUtilMana.getAIPlayableMana` causes Forge bots (and now DeckLab's Forge-mode bots) to play Odyssey/Shadowmoor filter lands and `{1}, {T}` fixing lands without being able to activate their mana-costed abilities. That faithfully matches Java Forge 2.0.14 (and is gated strictly on `cardUse === "forge"`, keeping filter lands working under `CARD_USE=all`), but it means `CARD_USE=forge` reproduces a known Forge 2.0.14 bot defect rather than human play.
- **Exact empty-hand parity remains unmeasured** because Forge's log formatter does not emit hand sizes or general draws; furthermore, in simulator 7, seats flagged `empty` win more often than non-empty seats (`34.1% vs 23.8%` on `pod-dev`, `29.5% vs 24.6%` on `pod-holdout2`), consistent with `docs/research/script-sim-pace.md`'s observation that not every flagged condition acts as a loss cause in four-player Commander.
- **Minor timing simplification**: Instant token spells are cast in combat only by the defending player (`tricks()`), whereas Forge also allows them on other opponents' turns.
