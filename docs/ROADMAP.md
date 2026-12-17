# Roadmap

**All current features are In development.** Existing experiments and local validation remain useful evidence; they do not mark a capability as released.

## Commander-first planning direction — In development

The immediate planning priority is deck import and creation with card art, followed by private online manual play for 2–6 friends. The original simulation and analysis direction remains future work.

The canonical decision map is [Map the Commander deck workspace and private multiplayer tabletop](https://github.com/smartalex32/MTG-Deck-Sim/issues/4). It records the confirmed requirements, open child decisions, research evidence, and dependencies for an implementation-ready specification. It includes Commander, team variants, and the owner's five-player Pinnacle rules, account/guest boundaries, and resumable games.

The phases below retain the original simulation-track plan and historical findings. The CLI and browser dashboard are in development. Server-side simulation integration and a job queue remain planned work.

## Verdigris Atlas workspace — In development

The unified workspace (Home, Decks, Import, Games, Lab, System), Deck revisions and Deck insights (local, client-side), the Import review, the **Planned multiplayer** lobby and Saved games preview shell, the Playtest Lab with imported `report.json` provenance, and the eight-mode tabletop with a mobile companion are all **In development**. None is released: there is no multiplayer service, server persistence, account system or automated rules resolution. Forge stays an external process (ADR 0001).

### Issue #14 reconciliation

[#14](https://github.com/smartalex32/MTG-Deck-Sim/issues/14) asked for the navigation and In development treatment of every feature. Verdigris Atlas answers it: a sidebar/header/tab navigation with a command palette; the closed status-pill set (In development, Local autosave, Sample data, Imported report, Planned multiplayer, Standard · Forge fixture, House-rule deck, Blocking) separates historical CLI evidence and sample figures from imported or locally saved data; and this roadmap and the README carry the readiness statement. Issue #14 stays open until the owner confirms the treatment.

## Phase 0 — Forge Feasibility Spike

Build a containerized TypeScript CLI prototype—not the web app—that runs repeated 1v1 Standard AI-vs-AI games through a pinned Forge release. This spike determines whether Forge can serve as a process-isolated dependency for Phase 1.

### Progress

- **In development — prototype foundation:** Windows/Node-first TypeScript CLI foundation, process-isolated and native-batch execution modes, raw batch and per-game output retention, host timeout handling, Linux RSS sampling, conservative result parsing, seeded replay controls, opt-in full Forge logs, normalized telemetry prototype, immutable deck pinning/provenance, and JSON reporting with aggregate outcome, performance, turn, telemetry-coverage, and known card-script-warning metrics.
- **Validated locally:** parser unit tests, CLI help output, portable Java 17, Forge 2.0.14 startup, isolated Forge user-data directories, completed bundled-deck and Standard-fixture smoke games, same-seed replay (matching winner, turn count, and byte-identical normalized telemetry across independent processes), two-game invalid-deck/host-timeout continuation drills, and a 25-game native-batch CLI run with 25/25 completed games.
- **Decision:** [Proceed with limitations](phase-0-decision.md). Forge is the external rules engine; batch runs provide normal throughput, while isolated full-log reruns support investigations. Current evidence applies only to the pinned 1v1 fixtures and Windows.
- **Deferred to Phase 1+:** Linux/Docker validation, user-supplied deck benchmarking, Commander/multiplayer behavior, an authoritative Forge event hook, and any production web-app architecture.
- **Deferred portability work:** Docker build and Linux validation, after the local spike is proven.

### Implementation

- Create a Windows/Node-first CLI such as `simulate --primary deck-a.dck --opponent deck-b.dck --games 100`, run with Java 17 and a pinned Forge release or commit. Port the proven CLI to a Linux/Docker container afterward.
- Use structured process invocation (no shell interpolation), an isolated writable run directory per game, read-only Forge assets, a Forge clock of 60 seconds, and a host timeout of 75 seconds. Classify timeout, nonzero exit, malformed output, and missing winner as distinct failed-game reasons.
- Start with two pinned public Standard decklists from distinct archetypes, recording deck source URL, exact list, legality date, Forge version, and card-data hash. Repeat the final benchmark using one user-supplied decklist.
- Execute each game in its own Forge process for failure isolation; also benchmark Forge's native `-n` batch mode to quantify startup overhead versus recovery cost. The local validation supports batch mode as the normal high-throughput path, with isolated reruns for retries and diagnostics. Batch reports split Forge's stable terminal records into individual game results and, with full logs enabled, game-level telemetry files.
- Implement only application-owned result parsing for primary/opponent winner, turns, draw/timeout status, elapsed time, exit status, and raw stdout/stderr artifact locations. Do not create a database, API, queue, UI, or production telemetry schema.
- Investigate telemetry in escalating order: CLI logs; existing Forge observers, event listeners, and logging hooks; then the smallest GPL-compatible Forge instrumentation patch that emits newline-delimited JSON at game end and for selected game events, only if necessary.
- Investigate reproducibility by locating Forge's RNG initialization and running same-input repeat trials. Report exact reproducibility only if equal seeds demonstrably reproduce the relevant outcome or event trace.
- Benchmark 10 warm-up games plus three 100-game runs for each fixture pairing. Capture completed/failed games, games per minute, p50/p95 duration, timeout rate, Forge process RSS peak, CPU use, startup overhead, and disk footprint.
- Add fixtures that deliberately exercise invalid deck input, unsupported or poorly handled cards, timeout handling, parser failure, and worker/process crash recovery.

### Decision Gate and Deliverables

- Produce a feasibility report covering headless execution, deck loading, output/telemetry availability, seed findings, benchmark results, failure behavior, AI suitability limits, and known unsupported interactions.
- Produce a licensing note: Forge is GPL-3.0; document local/private-use and distribution implications, required notices/source obligations for the chosen distribution, and the need for legal review before making non-GPL-compatible distribution claims.
- Recommend one outcome for Phase 1:
  - **Proceed:** headless games are reliable for the fixtures, outcomes and turns parse reliably, timeout isolation works, and telemetry is accessible or has a contained instrumentation path.
  - **Proceed with limitations:** retain Forge for aggregate results while telemetry or seed reproducibility remains unavailable; Phase 1 must reflect those limits.
  - **Stop/evaluate alternatives:** unacceptable failure/timeout rate, no viable telemetry hook, or licensing/distribution incompatibility.
- Deliver run instructions, pinned fixtures, benchmark commands and output format, raw-run retention policy for the spike, and an architecture decision record. Do not commit to Phase 1 production architecture until this gate is completed.

### Test Plan

- Run the CLI successfully for 1, 10, and 100 games with both curated fixtures.
- Verify every terminal game is classified exactly once as completed, draw, timed out, or failed.
- Verify deck source and pinning metadata is emitted with every run.
- Verify malformed decks cannot alter process arguments or access paths outside the run directory.
- Kill a Forge process and confirm later games continue and the aggregate report remains internally consistent.
- Repeat same-input runs to establish or reject deterministic replay.
- Run the final benchmark with one user-provided Standard deck.

### Assumptions

- Phase 0 uses current Standard 60-card, best-of-one, no-sideboard fixtures.
- Windows is the authoritative Phase 0 development environment. Docker on Linux is deferred until local Forge behavior is proven.
- The production deployment target is a Linux machine. Docker Compose will be used to provide repeatable setup and operation after the local spike is validated.
- GPL-compatible distribution is acceptable in principle, subject to documented obligations and legal review.
- Forge remains a replaceable external process; no product code directly imports Forge internals.

## Phase 1 — Application Foundation

Turn the validated simulation spike into the first usable deck-analysis workspace while retaining Forge as an external, replaceable process.

### Progress

- **In development — browser workspace:** The responsive dashboard and manual Commander tabletop share one static build. The workspace includes Commander pasted-decklist import/review/repair into locally autosaved **Deck draft**s (with **House-rule deck** warnings, per-copy **Card printing**s, **Guest** default-art enforcement, and immutable **Game deck copy** capture using an offline fixture catalog), representative matchup data, pinned fixture decklists, and local Forge report import with outcome, telemetry, and per-game views.
- **In development — real decks in the Lab:** Unknown cards in pasted decklists are looked up on Scryfall (batched exact names, fuzzy fallback) and cached in browser storage. The Lab's **Run in Forge** tab runs two saved Deck drafts as 1v1 Commander games through a local dev-server endpoint and a one-at-a-time job queue, then loads the report as matchups. `scripts/setup-forge.sh` installs a portable Java 17 and Forge 2.0.14 on macOS/Linux; Commander runs were validated locally on macOS.
- **Current limitation:** Forge runs need the local dev or preview server; the hosted site has no backend. There is no account service or persisted multiplayer games, and Scryfall cards have no curated role tags or local art.

### Original simulation track — future work

- Define a small application API around immutable deck inputs and the existing CLI report format.
- Add a local job queue that runs native Forge batches and retains logs/artifacts safely.
- Persist decks, run metadata, results, and normalized telemetry, then replace dashboard mock data with real reports.
- Add run-detail views that support the product's main questions: actions taken, matchup performance, and underperforming cards or game states.
- Validate the end-to-end workflow locally before packaging it for Linux with Docker.
