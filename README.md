# MTG Automated Playtesting Platform

A self-hostable automated playtesting and deck-analysis platform for Magic: The Gathering.

## Current Status

The project is in the **Phase 0 planning stage**. No web application, simulation runner, Forge integration, database, or frontend has been implemented yet.

The current repository content is:

- [`AGENTS.md`](AGENTS.md): collaboration and delegation guidance.
- [`docs/ROADMAP.md`](docs/ROADMAP.md): the approved Phase 0 Forge feasibility-spike plan.

## Current Scope

The next implementation milestone is a Docker-first command-line proof of concept that runs repeated, headless Forge AI-vs-AI Standard games between fixed 60-card decks. It will establish technical feasibility, telemetry access, reproducibility, performance, fault isolation, and GPL-3.0 distribution considerations before any production web-app architecture is adopted. The deployment target is a Linux machine.

## Documentation

- [Roadmap](docs/ROADMAP.md)
- [Agent guidance](AGENTS.md)

## Keeping Documentation Current

Update this README with the implemented capabilities and execution instructions as work lands. Update `docs/ROADMAP.md` when a roadmap milestone is completed, revised, or added.
