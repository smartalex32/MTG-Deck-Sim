# MTG Automated Playtesting Platform

A Magic: The Gathering deck workspace and private online tabletop in development, with automated playtesting and deck analysis retained as future capabilities.

## Current Status

**All current features are In development.** This includes the Forge CLI, result parsing/reporting, dashboard, deck controls, metrics, matchups, insights, and simulation queue controls. Prior feasibility results describe prototype evidence, not released product capabilities.

The Forge feasibility work supports retaining Forge as a replaceable external simulation engine, using native batches for normal throughput and isolated reruns for investigation. The DeckLab dashboard is a responsive React/Vite prototype with representative local data; it is not yet connected to the CLI, persistent storage, or a job queue.

The current repository content is:

- [`AGENTS.md`](AGENTS.md): collaboration and delegation guidance.
- [`docs/ROADMAP.md`](docs/ROADMAP.md): the Commander-first planning direction and original simulation track.
- **In development:** a Windows/Node-first TypeScript CLI foundation for one-process-per-game Forge simulations.
- **In development:** result parsing and JSON report generation for game status, winner, turns, process duration, exit status, Linux peak RSS, deck content hashes/provenance, outcome rates, duration/turn percentiles, telemetry-event coverage, and known Forge card-script warnings.
- Historical prototype evidence: a completed local Windows smoke game using Forge 2.0.14, with per-game Forge user-data isolation.
- **In development:** a responsive DeckLab dashboard with deck summary, performance metrics, matchup drill-down, evidence-based insights, simulation activity, and UI-only controls for queuing a batch or filtering matchups.

## Current Scope

The current planning priority is a Commander-first deck workspace and private manual tabletop for 2–6 players, including team variants and the owner's Pinnacle variant. Deck import/creation, card art, accounts and guests, invitation links, and resumable games are being specified in [Map the Commander deck workspace and private multiplayer tabletop](https://github.com/smartalex32/MTG-Deck-Sim/issues/4).

The original simulation/API/queue direction remains future work. The existing Linux deployment target remains provisional for the new multiplayer architecture, which the map will decide. No new gameplay or import capabilities have been implemented by this planning pass.

## Running the Dashboard

Install dependencies once, then start the local development server:

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). Use `npm run build` for a production build. The existing Forge CLI remains available through `npm run simulate -- <arguments>`.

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
