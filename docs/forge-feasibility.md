# Forge Feasibility Findings

Status: in progress. This records observed behavior for the pinned Phase 0 engine, not a final go/no-go decision.

## Tested Environment

- Forge release: `forge-2.0.14`, source commit `a37a865a53280dd8ad6fad3384d69611e8c5a42f`
- Java: Eclipse Temurin 17.0.20+8
- Host: Windows 11, 12 logical CPUs, 8 GB maximum JVM-reported memory
- Fixtures: [Mono-Green Landfall](../fixtures/mono-green-landfall.dck) versus [Dimir Midrange](../fixtures/dimir-midrange.dck)

## Verified Behavior

- Headless `sim` mode runs AI-versus-AI constructed games from a Node-managed child process.
- Forge 2.0.14 loads `.dck` files only from its user-data constructed-deck directory. Its `-D` option is implemented for tournament deck-directory loading, not ordinary two-deck simulations.
- The runner creates a separate Forge `APPDATA` root for every game, copies each fixture to its constructed-deck directory, and uses only fixed command arguments.
- Forge supports `-s <seed>` and sets its shared `MyRandom` provider to `new Random(seed)`. Two separate isolated full-log runs with seed `424242` produced the same opponent winner and terminal turn 7; their normalized 79-event telemetry files were byte-for-byte identical (SHA-256 `d0cbcd4019a5d0bd6e16a047853c928e25b69aea2413bdcc1362993263941326`). This establishes replay for the currently normalized event subset, not for raw Forge logs or every engine state.
- Quiet mode emits terminal game outcomes. Full-log mode emits useful textual telemetry including turn starts, casts, land plays, combat, damage, life changes, mulligans, and zone changes.
- The source has typed `GameEvent` records and an `IGameEventVisitor` pipeline, including `GameEventGameOutcome`, `GameEventLandPlayed`, `GameEventSpellAbilityCast`, combat, damage, life, mulligan, and zone-change events. A future telemetry patch can subscribe there and emit application-owned JSONL; no such Forge modification has been made in Phase 0.
- A conservative Node telemetry prototype normalized one captured full log into 79 application-owned events: 2 mulligans, 14 turns, 12 land plays, 11 casts, 7 activations, 17 combat-damage events, 11 life changes, and 5 graveyard moves. It recognizes only stable log prefixes and preserves raw logs for all other information.
- Full-log runs now persist that normalized event stream as `telemetry.json` inside each game directory and expose its path, total, and per-event-type counts in `report.json`. The report also calculates completion and win rates plus average/p50/p95 process durations and terminal turns without modifying raw game artifacts. A seeded end-to-end Standard run recorded 79 persisted events, a 31.1-second process duration, and the expected opponent win on turn 7.

## Initial Measurements

Three isolated one-game Standard runs completed successfully with no timeouts or crashes:

| Metric | Result |
| --- | ---: |
| Primary wins | 1 / 3 |
| Opponent wins | 2 / 3 |
| Average terminal turns | 6.7 |
| Average wall time per isolated game | 16.9 seconds |

The wall-time figure includes JVM/Forge startup and card-data loading. It is an initial Windows baseline, not a throughput claim for a Linux deployment.

Forge's native `-n 3` batch mode completed the same fixture pairing in 27.1 seconds, compared with approximately 50.6 seconds for three isolated processes. A later measured `-n 25` batch completed in 101.3 seconds (14.8 games/minute; mean engine-reported game time 3.4 seconds, p95 11.2 seconds), compared with the isolated 10-game warm-up at roughly 1.8 games/minute. This is an approximately 8.3× Windows throughput improvement from reusing one JVM. Batch mode is therefore the recommended normal execution path, but it sacrifices per-game process isolation and needs a separate result splitter and retry strategy before it can replace the current executor.

## Engine Coverage Warnings

The native batch run emitted card-script warnings for `We Say Thee Nay!` (`SVar 'Any'`) and `Mightform Harmonizer` (`SVar 'Double'`). The runner now extracts the observed stable `SVar` warning forms from stdout/stderr into each game's `diagnostics` array and exposes totals plus affected cards in the report summary. Forge still completed the games, but these warnings mean this fixture pairing is suitable for control-path testing only until the affected interactions are manually verified or replaced with supported fixtures. Treat such warnings as structured engine-compatibility findings, not as silently acceptable output.

## Failure-Path Checks

- A non-deck text file copied as `primary.dck` produced Forge's deck-load error and is classified as `failed` with reason `invalid or unreadable deck`.
- A two-game invalid-deck drill classified both isolated children as `failed` with reason `invalid or unreadable deck` and still produced the aggregate report.
- A two-game run with a one-second host timeout terminated both Java children and classified each as `timed_out` with reason `host timeout`.
- Neither failure type prevented the next scheduled game from running or prevented aggregate report generation.

## Open Questions

- Implement or rule out a result splitter for native Forge `-n` batch mode.
- Decide whether raw-log and complete engine-state replay are needed beyond the verified normalized event subset.
- Define and test the minimum telemetry parser or JSONL hook needed for Phase 1.
- Exercise engine timeout, host timeout, invalid deck, and interrupted-process handling.
- Benchmark on the eventual Linux deployment target and complete the GPL-3.0 distribution assessment.
