# Phase 0 Fixtures

These fixtures are immutable input snapshots for the Forge feasibility spike. Forge ignores sideboards during the current best-of-one simulations.

| Fixture | Source | Event/date | Main deck | Sideboard |
| --- | --- | --- | ---: | ---: |
| `mono-green-landfall.dck` | [MTGGoldfish deck 7917387](https://www.mtggoldfish.com/deck/7917387) | Standard Challenge 32, 2026-08-18 | 60 | 15 |
| `dimir-midrange.dck` | [MTGGoldfish deck 7915408](https://www.mtggoldfish.com/deck/7915408) | Standard Challenge 32, 2026-08-16 | 60 | 15 |

The original text decklists were retrieved on 2026-08-23 and converted only by adding Forge section headers and fixture names. Their card contents must not be edited in place; add a new fixture file instead.

`manifest.json` is the machine-readable provenance record. Every CLI report hashes the input decks and includes the matching manifest metadata when a deck is run from this directory.
