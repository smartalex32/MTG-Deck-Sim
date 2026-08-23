# MTG Automated Playtesting Platform

A self-hostable automated playtesting and deck-analysis platform for Magic: The Gathering.

## Current Status

The project is in **Phase 0 — Forge feasibility**. The web application, database, queue, and frontend have not been implemented.

The current repository content is:

- [`AGENTS.md`](AGENTS.md): collaboration and delegation guidance.
- [`docs/ROADMAP.md`](docs/ROADMAP.md): the approved Phase 0 Forge feasibility-spike plan.
- A Docker-first TypeScript CLI foundation for one-process-per-game Forge simulations.
- Result parsing and JSON report generation for game status, winner, turns, process duration, exit status, and Linux peak RSS.

## Current Scope

The next implementation work is to obtain pinned Standard fixtures and a pinned Forge release, then run the CLI on the Linux deployment environment. That validation will establish telemetry access, reproducibility, performance, fault isolation, and GPL-3.0 distribution considerations before any production web-app architecture is adopted. The deployment target is a Linux machine.

## Running the Phase 0 CLI

The target environment needs Docker Compose and a directory containing the pinned Forge `forge.jar`. Set `FORGE_HOME` to that directory, then pass absolute-in-container deck paths:

```sh
FORGE_HOME=/srv/forge docker compose run --rm simulator \
  --primary /workspace/decks/primary.dck \
  --opponent /workspace/decks/opponent.dck \
  --forge-jar /forge/forge.jar \
  --games 10 \
  --output /workspace/runs/first-run
```

Each game is executed in an isolated Java process. The command writes `report.json` plus per-game stdout/stderr logs below the output directory. The current parser deliberately marks an unrecognized Forge result as failed instead of guessing an outcome.

## Documentation

- [Roadmap](docs/ROADMAP.md)
- [Agent guidance](AGENTS.md)

## Keeping Documentation Current

Update this README with the implemented capabilities and execution instructions as work lands. Update `docs/ROADMAP.md` when a roadmap milestone is completed, revised, or added.
