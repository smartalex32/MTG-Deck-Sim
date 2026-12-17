# DeckLab

A Magic: The Gathering workspace for deck analysis and local manual Commander play.

## Current Status

**DeckLab is in development.** The web workspace includes a playtest dashboard and a manual Commander tabletop. Both run in the browser from the same static build.

- **Dashboard.** Explore the sample matchup suite and the two pinned Standard fixtures. Import a local Forge `report.json` to see real outcomes, turns, telemetry, warnings, and individual games. The browser reads the file locally, calculates metrics from its game records, and clears it when the page reloads.
- **Commander Deck drafts (In development).** Paste plain-text Commander decklists into the Decks workspace (Archidekt, Moxfield, Arena, or hand-typed: section and category headers like `Commander (1)` or `Creature (12)`, blank lines, bullets, and bare card names without a quantity are all handled), edit them in a compact list grouped by type, mana value, or role, preview every line without silent drops, look up cards the local fixture catalog does not know on Scryfall (cached in this browser) and repair any that are still unknown or ambiguous, surface non-blocking **House-rule deck** construction warnings, choose per-copy or bulk **Card printing**s for signed-in drafts (or enforce deterministic default art in **Guest** paste mode), autosave locally on this device, export plain text, and capture an immutable **Game deck copy** at readiness.
- **Run in Forge (In development, local dev server only).** In the Lab, pick two saved Deck drafts and run them against each other as 1v1 Commander games in a local Forge install. The results load into the Lab as matchups; runs that share a primary deck stack up.
- **Tabletop.** Try sample Commander games, including team and Pinnacle presets. Scout seats, manage cards and zones, adjust life, and resolve effects manually. State lives in one browser tab and resets on reload.
- **Forge CLI.** Run seeded isolated or batched games and emit JSON reports with deck provenance, outcomes, performance, and optional telemetry. Forge remains a separate Java process.

Private multiplayer, account-backed **Deck library** persistence, loading captured **Game deck copy** snapshots into the tabletop, and Forge runs on the hosted site are future work. See the [Commander planning map](https://github.com/smartalex32/MTG-Deck-Sim/issues/4).

## Running DeckLab

```sh
npm ci
npm run dev
```

Open the printed Vite URL for the dashboard. Choose **Open tabletop** or visit `/tabletop/` directly. The [tabletop walkthrough](src/prototypes/README.md) covers the sample controls. `npm run build` writes both pages to `dist/`, and `npm run preview` serves that build locally. On a static host, serve the tabletop with its trailing slash so that its local assets resolve.

**Live preview (GitHub Pages · In development):** `main` deploys automatically via [deploy-pages.yml](.github/workflows/deploy-pages.yml) to [https://smartalex32.github.io/MTG-Deck-Sim/](https://smartalex32.github.io/MTG-Deck-Sim/) (workspace) and [https://smartalex32.github.io/MTG-Deck-Sim/tabletop/](https://smartalex32.github.io/MTG-Deck-Sim/tabletop/) (local Commander tabletop). The hosted site serves static browser features only; the Forge CLI remains local.

To inspect a run, finish the CLI command below and choose **Import report** on the dashboard. Select the `report.json` from the run’s output directory.

### Running decks against each other (Lab → Run in Forge)

On macOS or Linux, install a portable Java 17 runtime and the pinned Forge release into the git-ignored `.tools/` folder (about 350 MB, nothing installed system-wide):

```sh
./scripts/setup-forge.sh
npm run dev
```

Save at least two Commander decks in **Decks** (signed-in mode), open **Lab → Run in Forge**, choose the decks and game count, and press **Run matchup**. The dev server (and `npm run preview`) runs Forge through `POST /api/forge/runs` and writes each run under `runs/lab/`. To use another Forge or Java install, set `FORGE_JAR` and `FORGE_JAVA`. The hosted static site has no Forge endpoint. Unresolved deck lines and sideboards are left out of the Forge deck.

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

Add `--format commander` to run Commander games (decks need a `[Commander]` section). By default each game is executed in an isolated Java process. Set `--batch-size <count>` to run that many games in one Forge JVM; the runner retains the batch's raw logs and splits Forge's terminal records into individual game results. The command writes `report.json`, including immutable SHA-256 deck pins and fixture provenance when available, plus a deterministic `summary` section and per-game stdout/stderr logs below the output directory. With `--full-log`, it also writes a conservative `telemetry.json` event stream per game and reports event coverage by type. The current parser deliberately marks an unrecognized Forge result as failed instead of guessing an outcome.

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
