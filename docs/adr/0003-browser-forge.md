# ADR 0003 — Run Forge matchups in the browser

Accepted, 28 December 2026. This extends [ADR 0001](../decisions/0001-forge-process-integration.md), which still governs the local Java runner.

## Decision

Use Manabrew’s GraalVM WebAssembly build for two-deck AI matchups on isolated static sites. Keep the DeckLab table, bots and network protocol independent of Forge. A DeckLab game engine interface accepts two decklists, a seed and an abort signal. Only the adapter knows Manabrew’s worker API. Both runners produce version 1 reports. Browser reports carry the build and upstream revision, use null for process-only fields and have no Java logs or script-warning feed. Reports from different builds open separately.

One worker plays successive games. Use at most two on desktops reporting at least eight hardware threads and 8 GB of memory. Phones and devices with unknown memory use one. Terminate a worker on failure, timeout (180 seconds per game), cancellation or exit. A forced end is a failure even when an earlier state looked decisive. Stop preserves completed game records. Seeds control shuffling, while AI choices can vary with timing.

Use the [pinned upstream revision](../../scripts/forge-web/commit) with its Forge submodule. The published 0.2.0 package lacks AI-only games. Fetch the small manifest on opening Forge and load the runtime only on Play. Split one gzip stream into pieces no larger than 20 MiB for Cloudflare’s 25 MiB file limit. Verify every piece before use, including cache hits. Serve versioned files immutably and revalidate the manifest.

The [shared headers](../../public/_headers) use COOP same-origin and COEP require-corp for shared memory. Safari lacks credentialless support. Cross-origin artwork and symbols use anonymous CORS, including the two builder images that used to be CSS backgrounds. Fonts are local. GitHub Pages keeps the existing deployment and can still open reports.

## Evidence and limits

See the [initial research](../research/forge-in-the-browser.md) for memory measurements and alternatives. The following checks used the staged test binary on this Mac in headless Chrome against a Vite production build. Its gzip stream was 24,273,879 bytes. Its exact binary provenance is unknown. The CI-built release was tested separately, as described below.

| Engine | Mono-Green Landfall wins | Dimir Midrange wins | Mean turns | Draws | Failed or timed out |
| --- | ---: | ---: | ---: | ---: | ---: |
| Manabrew browser build, two runs of 50 | 34 | 66 | 8.13 | 0 | 0 |
| Forge 2.0.14, Java 17, ten batches of 10 | 43 | 57 | 8.54 | 0 | 0 |

Both deck hashes matched the fixtures. Means use individual game records before the report’s rounding. The browser’s Mono-Green win rate was nine percentage points lower in this sample. The runs used different builds and seeds. These samples cannot establish equivalent results or explain the gap. Java reported script warnings for Mightform Harmonizer and We Say Thee Nay!

A separate 20-game duel and five two-player Commander games (Wild Stampede against Goblin Riot) finished. Stop kept two games in a partial run. Later runs used the cached parts. Chrome also loaded Scryfall art and joined tables with PeerJS and local tabs on one Mac. Safari, Firefox, phones, a deployed Cloudflare site, individual card rulings and cross-network play remain untested here. The engine can exceed a gigabyte per worker.

A review added earlier samples of the same matchup, including browser-engine games run in Node. Mono-Green won 114 of 290 WebAssembly games (39%) and 59 of 130 Java games (45%). That gap is within sampling noise (z = 1.2), but it does not prove the engines are equivalent.

The review also drove the built screen in headless Chrome. After Stop, both workers ended within about 2.5 seconds. A damaged cached part was fetched again, and a blocked download showed an error and recovered on retry. The tab held 1.6 to 2.2 GB after a run even with no workers left. Four runs in a row did not raise that, and a forced garbage collection brought it to about 1 GB. Closing the tab frees it.

The [first release](https://github.com/smartalex32/MTG-Deck-Sim/releases/tag/forge-web-c990fc0b5b431ea4d9e1e3a7f4ed44ff17cb4992) was built by GitHub Actions on 2026-12-29 (UTC). Its three check games matched the staged binary's winners and turn counts for the same seeds. Installed with `forge:install`, it passed the same headless Chrome checks: repeated runs, Stop, a damaged cached part, a blocked download and retry. The larger comparison with Java was not repeated.
