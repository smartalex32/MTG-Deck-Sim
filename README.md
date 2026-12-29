# DeckLab

Build Magic: The Gathering decks, play them against bots or friends, and measure how they run. Everything happens in the browser: no account, no server, nothing to install.

**Open it:** [smartalex32.github.io/MTG-Deck-Sim](https://smartalex32.github.io/MTG-Deck-Sim/) (deployed from `main`). DeckLab is in development.

## What it does

**Decks.** Build in stacks, grid, table or text view. Group by category, type, mana value, color or role; drag cards between categories; set category targets. Search all of Scryfall with filters, get suggestions for your commander, choose the exact printing and finish of every copy, and see the curve, mana sources, draw odds, price, legality and Commander bracket. Every change can be undone, and versions can be restored or compared.

**Import and export.** Paste a list or drop files from Arena, MTGO, Moxfield, Archidekt, a CSV or Forge. The review shows every line, and anything it can't match stays in the deck until you fix it. Archidekt and Moxfield links import directly when you run DeckLab locally. The hosted site can't read those sites, so it shows you how to copy the list instead. Export to all of those formats, or to a DeckLab file that keeps everything.

**Play.** Duels, 2 to 6 player Commander, Two- and Three-Headed Giant, and five-player Pinnacle, with any mix of friends and bots. Not sure what to do? The light bulb says what a sensible player would do now and why, from the opening hand on. The table handles common triggers for casts, arrivals, deaths, draws, life changes and cards leaving the graveyard. It asks you to choose targets, creature types and how to pay common extra costs, including sacrifices, discards and life. Bots weigh commander damage when attacking or holding back blockers. They can spend creature tokens with a simple sacrifice-for-mana ability, counter spells and protect creatures in response to removal or combat. The table tracks extra land plays, conditional tapped lands, landcycling, common discounts, experience counters and some abilities that count spells cast this turn. It handles Ravenous and effects that let defenders attack or use toughness for combat damage. Bots can explore, populate, use outlast and choose from some groups of revealed cards. People make those choices by hand. Cards that let you play from your graveyard or from exile put those cards next to your hand. It pays mana, moves cards, tracks turns, combat, counters and commander damage, and offers buttons for common card text. You decide everything else by hand: DeckLab is not a full rules engine.

**Test.** Run bot games between your decks for win rates and opening-hand statistics. **Test → Matchups** starts Commander with four players and remembers your choice. Choose one on one to play each opponent separately. Both modes use the [script pack](#commander-matchup-scripts). The basic simulator handles 60-card decks and takes over if the script simulator is unavailable. The result tells you when that happens. The playable table is unchanged.

Four equal decks would each win 25% of games. The range shows how much the estimate can vary between samples. Bots can miss plays or misunderstand cards. Expand the list of partly understood cards before changing your deck. Compare saved results only for the same opponents, table size, simulator and simulator version. Old results remain available.

Under **Why it loses**, choose a deck to compare wins and losses. After 10 losses, a four-player script result highlights problems that occurred in at least 10 games and came with a win rate below 25%. A deck's numbers stop when it leaves. Unfinished games count toward progress but stay out of win rates and loss analysis. Draws count as finished games and stay out of the win and loss breakdown.

On sites with browser Forge installed, **Test → Forge** runs two decks under full rules in this tab. GitHub Pages can open saved reports but lacks the headers needed to run Forge.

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
npm run cards:update  # optional local card data
npm run dev      # development server
npm test         # all tests
npm run build    # static site in dist/
npm run preview  # serve the build
npm run serve    # build, then serve only the result
```

To let other devices or people in, for example over Tailscale, share `npm run serve -- --port <port>`, not the development server: that one hands out the project's files. The preview server supports link import and local Java Forge, one Java run at a time with at most three more waiting. It has no login, so share it only on a private network.

Add `?net=local` before the `#` to play several seats in tabs of one browser, without a network.

### Card data

Run `npm run cards:update` before development or a production build to include the card catalog. It streams about 88 MB from [Scryfall bulk data](https://scryfall.com/docs/api/bulk-data) and writes about 7 MB to the ignored `public/card-data/` folder. Run it again to update prices and cards. A failed update leaves the last catalog usable. Without a catalog the app uses Scryfall directly.

Run `npm run cards:coverage` after the catalog update to audit the shared table and bot readers. It reports the top 1,000, top 5,000 and all Commander-legal cards by EDHREC rank, with the most common missed instructions. Each card counts once across all faces, including lands and cards with no rules text. A partial read means the readers recognize some of the text. The audit checks individual abilities against a sample board, so it can miss context-dependent instructions and cannot certify that a whole card plays correctly.

The first lookup loads the catalog in a worker. Starter decks, names, deck imports, most filters, token searches and play can then work without the Scryfall API. Pictures still come from Scryfall. Set searches, advanced expressions and other printings need a connection. If a saved printing is unavailable, the deck can use another copy until the original loads again. Searches can match the price or rarity of another printing. The builder shows the bundled printing and its own price.

**Hosting.** Serve the entire `dist/` folder, including the manifest and the hashed `.part` file, over HTTPS. Serve the file as ordinary bytes. The worker verifies and decompresses it. Revalidate the manifest and cache the hashed file long term, as in [the Cloudflare headers](public/_headers). [GitHub Pages](.github/workflows/deploy-pages.yml) refreshes the catalog after tests on each deployment and every Monday. Other hosts need to run the update before building. See [Scryfall attribution and terms](docs/licensing.md#card-data-and-images).

### Commander matchup scripts

To include the Commander simulator data in a static build, use Node 22.6 or newer. The packer needs Forge 2.0.14 and its extracted card scripts. For a fresh checkout on macOS or Linux, prepare these once.

```sh
./scripts/setup-forge.sh
unzip -q .tools/forge-2.0.14/res/cardsfolder/cardsfolder.zip -d .tools/forge-scripts
```

If both directories already exist, skip setup. Set `FORGE_TOOLS` to their parent directory to reuse a local installation from another checkout. Build the release from the checkout that has the desired card catalog.

```sh
npm ci
npm run scripts:pack
npx tsc --noEmit
npm test
npm run build
```

Serve all of `dist/` over HTTPS. The packer replaces old hashed folders in the ignored `public/card-scripts/` directory. Revalidate its manifest and cache hashed files as in [the headers](public/_headers). Include the [notices and source](docs/licensing.md#commander-matchup-scripts). Builds without this step in a clean checkout still work and use the basic simulator. No Java runtime or browser Forge installation is needed to play these games. See the decisions for [duels](docs/decisions/0005-commander-matchups.md) and [four players](docs/decisions/0006-commander-pods.md).

### Forge

**Browser.** The first matchup downloads about 24 MB. DeckLab checks the files and caches them if browser storage is available. Leave the Forge screen open. Stop keeps the games that finished. This can take several gigabytes of memory, so a desktop is best. Chrome may hold on to some of it until you close the tab. When both engines are available, Browser is selected by default.

To include the browser engine in a build, run `npm run forge:install` after `npm ci` and before `npm run dev` or `npm run build`. This needs Node and `tar`. The installer checks the DeckLab release archive and every compressed part, then installs into the ignored `public/forge-web/` folder. Without it the rest of the app builds and runs normally.

Maintainers create the release with **Actions → Build browser Forge → Run workflow**. The [workflow](.github/workflows/forge-web.yml) builds Manabrew and its Forge submodule from the [pinned commit](scripts/forge-web/commit), verifies the upstream package and publishes `forge-web-<commit>` in this repository. Run it before the first install and after changing the pin. For development only, `npm run forge:package` packages a locally built Manabrew package in `.tools/forge-web/`. It marks that binary as local. Replace it with the verified release before hosting.

**Hosting.** Build after installation and serve `dist/` over HTTPS. [Wrangler](wrangler.jsonc) serves static assets only. Cloudflare reads [the isolation and caching headers](public/_headers). Vite dev and preview use the same isolation policy on localhost. Other hosts need those headers on pages and workers. Keep the source and notices available as described in [Licensing](docs/licensing.md).

**Java.** On macOS or Linux, `./scripts/setup-forge.sh` puts Java 17 and Forge 2.0.14 in the git-ignored `.tools/` folder (about 350 MB). Then open **Test → Forge** while `npm run dev` or `npm run preview` is running. Set `FORGE_JAR` and `FORGE_JAVA` to use another install. Runs are written to `runs/lab/`.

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
| `src/cards` | Card store, local catalog worker, query parser, Scryfall client and card roles |
| `src/download.ts` | Verified, cached assets for card data and Forge |
| `scripts/cards` | Bulk card and tag importer, compressed catalog build |
| `src/deck` | Deck model, library, import, export, statistics |
| `src/game` | Table rules, bots and table simulation |
| `src/sim` | Commander script compiler, simulator, pack loader and worker |
| `src/net` | Rooms, peer connections, saved games |
| `src/screens` | One folder per screen, plus `shared` |
| `src/ui` | Design tokens and shared controls |
| `src/format.ts` | Counts, dates and percentages as text |
| `src/forge` | Java runner, reports and command line |
| `src/forge/web` | Browser matchup runner, Manabrew adapter and verified downloads |
| `scripts/forge-web` | Browser engine revision, packaging and installation |
| `vite` | Local-only endpoints for Forge and deck links |
| `tests` | Mirrors `src` |

## Documentation

[Product](PRODUCT.md) · [Design rules](DESIGN.md) · [Glossary](GLOSSARY.md) · [Roadmap](docs/ROADMAP.md) · Decisions: [Forge as an external process](docs/decisions/0001-forge-process-integration.md), [Peer-to-peer play](docs/adr/0002-peer-to-peer-play.md), [Browser Forge](docs/adr/0003-browser-forge.md) · [Local card data](docs/adr/0004-card-data.md) · [Licensing](docs/licensing.md) · [Agent guidance](AGENTS.md)

DeckLab is [AGPL-3.0-or-later](LICENSE). DeckLab is unofficial fan content and is not affiliated with Wizards of the Coast. Card data and images come from [Scryfall](https://scryfall.com).
