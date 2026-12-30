# ADR 0005: Use the script simulator for one-on-one Commander estimates

Accepted on 2026-12-29. [ADR 0006](0006-commander-pods.md) changes the default, pod routing, history and timeouts.

## Evidence

DeckLab's table simulator identifies effects through patterns in printed text. The duel simulator compiles Forge card scripts and applies shared rules to the resulting instructions. The question was which better predicts Java Forge playing both seats.

On a held-out set of 24 decks and 72 matchups, the mean absolute difference from Java Forge's matchup win rate was 17.1 percentage points for the script simulator and 20.7 for the table simulator. The paired reduction was 3.6 points with a standard error of 1.5. This comparison was made after the [development rounds](../research/script-sim.md). It supports switching the tested format. It does not validate pods, other formats or play against humans.

A single matchup can still be off by around 15 points or more. The sampling interval shown for a run describes variation between simulated games. It cannot account for missing rules or different decisions by the bots. When this was decided the compiler reported full support for 36.65% of potential commanders. A later round raised that to 60.27% of commanders and 81.84% of popularity weight. These percentages measure recognized instructions, not correct play.

## Decision

Start Matchups in one-on-one mode unless a preference is saved. When both seats are Commander decks, run the script simulator with Forge-style card use. Keep four-player pods, other formats, opening-hand tests, the playable table and its bots on their existing paths. The separate Test → Forge feature is unchanged.

A worker verifies and compiles the two decks once. Up to four workers play games using seeds derived from each game's index. Combine results in that order. Keep the simulator's work and object limits. Show unfinished attempts and exclude them from win rates and loss analysis. Stop terminates the pool. A missing commander script, corrupt file, worker failure, 15-second load timeout or 5-second game timeout discards provisional results and retries the complete matchup using the table simulator. Label that fallback.

Save the simulator with each run. Read older runs as table results. Split mixed batches and only compare results from the same simulator. Show which cards in the selected deck have unsupported instructions. Omit diagnoses based on unspent mana, missing colors or stranded cards for script games because alternative costs and discounts make those estimates unreliable. Removal counts are approximate and do not drive a displayed diagnosis.

## Static distribution

Use the optional [Forge 2.0.14 script pack](../../README.md#commander-matchup-scripts). It holds every usable Forge script, including banned and joke cards, because casual decks contain them. The pack does not determine deck legality. Up to five cards per deck without a script are played as blanks and listed as partly understood. A missing commander or more unknown cards use the fallback. See [licensing and source](../licensing.md#commander-matchup-scripts).

Across 90 development pairs the measured cold payloads, including the manifest and shared data, were as follows. Bytes are gzip payload only.

| Shards | Median requests | Median bytes | 95th percentile requests | 95th percentile bytes |
| ---: | ---: | ---: | ---: | ---: |
| 2,048 | 155 | 434,608 | 167 | 462,608 |
| 4,096 | 159 | 378,476 | 170 | 396,716 |

Choose 4,096 shards. Four more median requests save about 56 kB per cold matchup. The pack has 4,100 files totaling 15,452,691 bytes. The largest is 274,598 bytes. The packer checks the 20,000-file and 25 MiB static hosting limits and reserves 256 files for the build. The loader permits 12 concurrent requests, revalidates the manifest and verifies the SHA-256 digest of each requested shard. Hashed files can stay in the HTTP cache.

In local headless Chrome with a simulated 10 Mbps connection and 40 ms latency for script requests, a starter pair fetched 343,279 compressed bytes in 134 requests. The first 100 games finished in about 1.36 seconds at desktop and 390 px widths. Repeat runs revalidated only the manifest. These are local measurements on one machine. Mobile hardware, production caching and network conditions can change the timing. Across 1,360 seeded development games the packed and unpacked scripts produced identical per-seat turn statistics.
