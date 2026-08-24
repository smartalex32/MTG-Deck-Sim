# Phase 0 Decision: Proceed with Forge, with Explicit Limits

Decision: **proceed with limitations** into Phase 1.

Forge 2.0.14 successfully runs the pinned 1v1 Standard fixtures headlessly, produces reproducible normalized telemetry for the tested seed, and retains enough game-level evidence for primary-deck performance analysis. It remains an external, replaceable engine; the application will not implement a new Magic rules engine.

## Evidence

| Check | Result |
| --- | --- |
| Isolated smoke and warm-up | 10/10 completed; no timeouts or crashes |
| Seeded replay | Same winner, terminal turn, and byte-identical normalized 79-event trace across two independent runs |
| Failure recovery | Two invalid-deck and two host-timeout games all classified; later scheduled games continued |
| Native batch throughput | 25 games in 101.3 seconds (14.8 games/minute) |
| Isolated warm-up throughput | Roughly 1.8 games/minute |
| Batch CLI validation | 25/25 completed with per-game results; full-log batch smoke produced one telemetry file per game |

## Phase 1 Operating Model

- Use Forge native batches of 10–25 games for ordinary matchup simulation.
- Retain the raw batch stdout/stderr and split its stable `Game Result` records into individual game results. Enable full logs when collecting action-level telemetry.
- Rerun selected failures, outliers, and user-investigated losses in isolated/full-log mode. Do not present a batch-level process metric as a per-game process measurement.
- Treat normalized telemetry as application-owned evidence: mulligans, turns, lands, casts, abilities, combat damage, life changes, and graveyard moves. Use it to calculate primary-deck action rates and correlate them with outcomes.
- Keep exact deck hashes, fixture provenance, Forge/Java versions, batch seed, and raw artifacts with every simulation.

## Limitations and Required Follow-up

- Current telemetry is parsed from Forge logs, not an authoritative Forge event hook. It is suitable for aggregate action/performance insights but not complete game-state reconstruction.
- A batch has one RNG stream and one process. Individual batch games do not carry independent replay seeds; rerun a selected game in isolated mode when exact audit replay matters.
- The current fixture pairing emits Forge card-script warnings for `We Say Thee Nay!` and `Mightform Harmonizer`. Warnings must remain visible and affected cards should be replaced or compatibility-reviewed before product claims about rules fidelity.
- This decision is based on Windows and curated Standard fixtures only. Linux/Docker validation, a user-supplied deck benchmark, Commander/multiplayer behavior, and any Forge instrumentation patch are Phase 1+ work.
- Forge is GPL-3.0-covered. The external-process boundary does not remove the need for packaging and legal review if Forge is modified or redistributed; see the [licensing note](licensing.md).
