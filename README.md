# MTG Automated Playtesting Platform

A self-hostable automated playtesting and deck-analysis platform for Magic: The Gathering.

## Current Status

**Phase 0 — Forge feasibility is complete.** The decision is to proceed with Forge as a replaceable external simulation engine, using native batches for normal throughput and isolated reruns for investigation. The web application, database, queue, and frontend have not been implemented.

The current repository content is:

- [`AGENTS.md`](AGENTS.md): collaboration and delegation guidance.
- [`docs/ROADMAP.md`](docs/ROADMAP.md): the approved Phase 0 Forge feasibility-spike plan.
- A Windows/Node-first TypeScript CLI foundation for one-process-per-game Forge simulations.
- Result parsing and JSON report generation for game status, winner, turns, process duration, exit status, Linux peak RSS, deck content hashes/provenance, outcome rates, duration/turn percentiles, telemetry-event coverage, and known Forge card-script warnings.
- A completed local Windows smoke game using Forge 2.0.14, with per-game Forge user-data isolation.

## Current Scope

The next implementation work is to obtain pinned Standard fixtures and a pinned Forge release, then run the CLI locally on Windows. That validation will establish telemetry access, reproducibility, performance, fault isolation, and GPL-3.0 distribution considerations before any production web-app architecture is adopted. The deployment target remains a Linux machine; Docker portability validation is deferred until the local spike is proven.

## Running the Phase 0 CLI on Windows

The local environment needs Node 22, Java 17, and a directory containing the pinned Forge `forge.jar`. Run:

```powershell
node --experimental-strip-types .\src\cli.ts `
  --primary .\fixtures\mono-green-landfall.dck `
  --opponent .\fixtures\dimir-midrange.dck `
  --java .\.tools\temurin-17-jre\jdk-17.0.20+8-jre\bin\java.exe `
  --forge-jar .\.tools\forge-2.0.14\forge-gui-desktop-2.0.14-jar-with-dependencies.jar `
  --games 10 `
  --batch-size 10 `
  --seed 20260823 `
  --output .\runs\first-run
```

By default each game is executed in an isolated Java process. Set `--batch-size <count>` to run that many games in one Forge JVM; the runner retains the batch's raw logs and splits Forge's terminal records into individual game results. The command writes `report.json`, including immutable SHA-256 deck pins and fixture provenance when available, plus a deterministic `summary` section and per-game stdout/stderr logs below the output directory. With `--full-log`, it also writes a conservative `telemetry.json` event stream per game and reports event coverage by type. The current parser deliberately marks an unrecognized Forge result as failed instead of guessing an outcome.

`--host-timeout-seconds` remains a per-game budget. In batch mode the runner multiplies it by the number of games in that batch, preventing an otherwise healthy long batch from being terminated at the single-game limit.

Use `--seed <integer>` to make the run reproducible; each successive game uses the next integer seed. Add `--full-log` when investigating Forge's detailed turn, cast, combat, life, and zone-change log entries.

Docker artifacts remain in the repository for later Linux portability work, but Docker is not required for the current Windows testing path.

## Batch-Mode Finding

Forge's native `sim -n <count>` mode reuses one JVM and is substantially faster than the isolated runner: the pinned fixtures completed 25 batch games at 14.8 games/minute on the Phase 0 Windows machine, versus roughly 1.8 games/minute with one JVM per game. The CLI supports this through `--batch-size`; it retains raw batch logs and creates game-level results and telemetry artifacts. Use isolated runs (`--batch-size 1`) for retry, debugging, and targeted full-log investigation.

## Documentation

- [Roadmap](docs/ROADMAP.md)
- [Forge feasibility findings](docs/forge-feasibility.md)
- [Forge licensing note](docs/licensing.md)
- [Forge integration decision](docs/decisions/0001-forge-process-integration.md)
- [Phase 0 decision](docs/phase-0-decision.md)
- [Agent guidance](AGENTS.md)

## Keeping Documentation Current

Update this README with the implemented capabilities and execution instructions as work lands. Update `docs/ROADMAP.md` when a roadmap milestone is completed, revised, or added.
