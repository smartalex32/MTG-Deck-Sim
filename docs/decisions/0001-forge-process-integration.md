# ADR 0001: Keep Forge as a Replaceable External Simulation Process

Status: accepted for Phase 1 exploration with limitations.

## Context

Phase 0 evaluates Forge 2.0.14 as the engine for automated Magic: The Gathering playtests. The product needs repeatable AI-versus-AI runs, durable raw evidence, bounded failure behavior, and enough telemetry to support aggregate analysis. It must eventually run on Linux, while Phase 0 validation is on Windows.

## Decision

Use Forge only as an external Java process. Application code supplies deck files through an isolated Forge user-data directory, invokes the pinned `sim` CLI through a structured child-process API, enforces a host timeout, and consumes application-owned reports and normalized logs. Use native batches as the normal execution mode; split their stable terminal records into game-level artifacts and rerun selected games in isolated mode when needed.

Do not import Forge Java code into application services, and do not make a Forge source patch a prerequisite for Phase 1. Keep the exact Forge release, Java runtime, deck hashes, source fixture provenance, seed, raw stdout/stderr, and parsed report with every run.

## Consequences

- Each game can fail or time out without corrupting later scheduled games. The process boundary also makes a Linux/Docker port mechanically straightforward after Windows validation.
- The current telemetry parser is useful but deliberately limited to stable textual log forms. It supports aggregate event analysis, not authoritative full game-state reconstruction.
- Forge card-script warnings are surfaced as diagnostics. Any benchmark containing affected cards is a control-path result, not proof of complete rules fidelity.
- Native Forge batch mode is the normal high-throughput path. Batch stderr is retained once at batch scope, while stable per-game results and full-log telemetry are split into game artifacts. A single batch failure can still affect later games, so retry and investigation use isolated mode.
- Forge is GPL-3.0-covered. Any Forge fork, JSONL instrumentation patch, or redistributed runtime requires a separate packaging and legal-review decision.

## Phase 1 Entry Conditions

- Keep a pinned, compatibility-reviewed fixture suite and exclude or clearly flag rules warnings.
- Preserve the external-process protocol and raw artifacts.
- Add Docker/Linux validation before deployment.
- Evaluate whether aggregate telemetry is sufficient before funding a Forge instrumentation patch.
- Do not treat AI results as competitive metagame predictions; expose them as engine-specific playtest estimates.
