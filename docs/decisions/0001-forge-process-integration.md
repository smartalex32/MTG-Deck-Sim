# ADR 0001: Keep Forge as a Replaceable External Simulation Process

Status: accepted for the local Java runner. [Browser Forge](../adr/0003-browser-forge.md) and [the Commander script simulator](0005-commander-matchups.md) have separate distribution and execution decisions.

## Context

DeckLab's own bots play a simplified game. Testing a deck under the full rules needs a complete engine with repeatable AI-versus-AI runs, raw evidence that is kept, bounded failures and enough telemetry for aggregate analysis. Forge 2.0.14 was evaluated for this.

## Decision

Use Forge only as an external Java process. Application code supplies deck files through an isolated Forge user-data directory, invokes the pinned `sim` CLI through a structured child-process API, enforces a host timeout, and consumes application-owned reports and normalized logs. Use native batches as the normal execution mode; split their stable terminal records into game-level artifacts and rerun selected games in isolated mode when needed.

Do not import Forge Java code into application services. Keep the exact Forge release, Java runtime, deck hashes, source fixture provenance, seed, raw stdout/stderr, and parsed report with every run.

## Consequences

- Each game can fail or time out without corrupting later scheduled games.
- The current telemetry parser is useful but deliberately limited to stable textual log forms. It supports aggregate event analysis, not authoritative full game-state reconstruction.
- Forge card-script warnings are surfaced as diagnostics. Any benchmark containing affected cards is a control-path result, not proof of complete rules fidelity.
- Native Forge batch mode is the normal high-throughput path. Batch stderr is retained once at batch scope, while stable per-game results and full-log telemetry are split into game artifacts. A single batch failure can still affect later games, so retry and investigation use isolated mode.
- Forge is GPL-3.0-covered. Any Forge fork, JSONL instrumentation patch, or redistributed runtime requires a separate packaging and legal-review decision.

## Evidence

Measured with Forge 2.0.14 and Temurin 17 on Windows 11, using the two pinned Standard fixtures:

- **Throughput:** 25 games in one batch took 101 seconds (14.8 games a minute). One process per game managed about 1.8 a minute.
- **Replay:** two isolated runs with the same seed gave the same winner, final turn and identical normalized events. A batch shares one random stream, so its games can't be replayed individually.
- **Failures:** invalid decks and host timeouts were classified correctly, and later games still ran.
- **Card scripts:** Forge reports script warnings for `We Say Thee Nay!` and `Mightform Harmonizer`. Reports list such warnings per card.
- **Decks:** Forge reads `.dck` files only from its own user-data folder, so the runner gives each game or batch a separate one.

Commander matchups have since been run on macOS. Linux is untested.

## Limits to respect

- Treat results as estimates from Forge's AI, not predictions about people.
- Rerun a game alone (`--batch-size 1 --full-log`) when its details matter.
- See the [licensing note](../licensing.md) before modifying or redistributing Forge.
