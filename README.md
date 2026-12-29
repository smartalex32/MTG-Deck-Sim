# DeckLab

Build Magic: The Gathering decks, play them against bots or friends, and measure how they run. Everything happens in the browser: no account, no server, nothing to install.

**Open it:** [smartalex32.github.io/MTG-Deck-Sim](https://smartalex32.github.io/MTG-Deck-Sim/) (deployed from `main`). DeckLab is in development.

## What it does

**Decks.** Build in stacks, grid, table or text view. Group by category, type, mana value, color or role; drag cards between categories; set category targets. Search all of Scryfall with filters, get suggestions for your commander, choose the exact printing and finish of every copy, and see the curve, mana sources, draw odds, price, legality and Commander bracket. Every change can be undone, and versions can be restored or compared.

**Import and export.** Paste a list or drop files from Arena, MTGO, Moxfield, Archidekt, a CSV or Forge. The review shows every line, and anything it can't match stays in the deck until you fix it. Archidekt and Moxfield links import directly when you run DeckLab locally. The hosted site can't read those sites, so it shows you how to copy the list instead. Export to all of those formats, or to a DeckLab file that keeps everything.

**Play.** Duels, 2 to 6 player Commander, Two- and Three-Headed Giant, and five-player Pinnacle, with any mix of friends and bots. Not sure what to do? The light bulb says what a sensible player would do now and why, from the opening hand on. Cards that react to draws, life loss, discards and the like do so by themselves, and the table asks when there is something to choose. Cards that let you play from your graveyard or from exile put those cards next to your hand. It pays mana, moves cards, tracks turns, combat, counters and commander damage, and offers buttons for common card text. You decide everything else by hand: DeckLab is not a full rules engine.

**Test.** Run hundreds of bot games between your decks for win rates and opening-hand statistics. On your own computer you can also run matchups through [Forge](https://github.com/Card-Forge/forge), a full rules engine.

## Playing with friends

Choose **Play**, then **Friends**, and share the link. The organizer's browser runs the game and the others connect to it directly.

- Players' browsers connect to each other, so their network addresses are visible to one another. Only play with people you know.
- Some strict networks block direct connections. If someone can't join, another network or a phone hotspot usually helps.
- The organizer's tab must stay open. Hosting can be handed to another player, and every game is saved on the organizer's device to resume later.
- Each player only receives what they may see. The organizer's browser holds the whole game, so someone determined could look there.

## Run it locally

Node 22 or newer.

```sh
npm ci
npm run dev      # development server
npm test         # all tests
npm run build    # static site in dist/
npm run preview  # serve the build
npm run serve    # build, then serve only the result
```

To let other devices or people in, for example over Tailscale, share `npm run serve -- --port <port>`, not the development server: that one hands out the project's files. The served build still has link import and Forge, one run at a time with at most three more waiting. It has no login, so share it only on a private network.

Add `?net=local` before the `#` to play several seats in tabs of one browser, without a network.

### Forge

On macOS or Linux, `./scripts/setup-forge.sh` puts Java 17 and Forge 2.0.14 in the git-ignored `.tools/` folder (about 350 MB). Then open **Test → Forge** while `npm run dev` or `npm run preview` is running. Set `FORGE_JAR` and `FORGE_JAVA` to use another install. Runs are written to `runs/lab/`.

The same runner works from the command line, including on Windows:

```sh
npm run simulate -- --primary fixtures/mono-green-landfall.dck --opponent fixtures/dimir-midrange.dck \
  --java <path to java> --forge-jar <path to forge.jar> \
  --games 10 --batch-size 10 --seed 1 --output runs/first-run
```

`--format commander` plays Commander, `--batch-size 1` isolates each game in its own process, and `--full-log` records what happened in each game. `report.json` can be opened under **Test → Forge**.

## Code map

| Folder | Holds |
| --- | --- |
| `src/app` | Shell, routes, settings, the open room |
| `src/cards` | Scryfall client, card cache, card roles |
| `src/deck` | Deck model, library, import, export, statistics |
| `src/game` | The game engine, bots and simulation. Pure: no browser code |
| `src/net` | Rooms, peer connections, saved games |
| `src/screens` | One folder per screen, plus `shared` |
| `src/ui` | Design tokens and shared controls |
| `src/format.ts` | Counts, dates and percentages as text |
| `src/forge` | Forge runner, reports and command line |
| `vite` | Local-only endpoints for Forge and deck links |
| `tests` | Mirrors `src` |

## Documentation

[Product](PRODUCT.md) · [Design rules](DESIGN.md) · [Glossary](GLOSSARY.md) · [Roadmap](docs/ROADMAP.md) · Decisions: [Forge as an external process](docs/decisions/0001-forge-process-integration.md), [Peer-to-peer play](docs/adr/0002-peer-to-peer-play.md) · [Forge licensing](docs/licensing.md) · [Agent guidance](AGENTS.md)

DeckLab is unofficial fan content and is not affiliated with Wizards of the Coast. Card data and images come from [Scryfall](https://scryfall.com).
