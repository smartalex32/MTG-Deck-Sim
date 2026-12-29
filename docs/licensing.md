# DeckLab, card data and Forge licensing

DeckLab is offered under the [GNU Affero General Public License, version 3 or later](../LICENSE). Settings links to the [DeckLab source](https://github.com/smartalex32/MTG-Deck-Sim). Keep the source for each deployed version, including local changes and build instructions, available to everyone using it. Point the source offer at your own corresponding tree when distributing a fork.

## Card data and images

Card data, tags and images come from [Scryfall](https://scryfall.com). Follow [Scryfall’s API and image terms](https://scryfall.com/docs/api). Keep the credit in Settings. Access to the data must stay free, without a paywall, required subscription or other conditions. Do not simply repackage, republish or proxy Scryfall’s data. DeckLab uses a reduced catalog to build, check and play Magic decks. Keep the raw bulk downloads out of the site. Images remain on Scryfall.

Magic names, rules text, symbols and artwork belong to Wizards of the Coast and their respective owners. DeckLab’s software license grants no rights to them. DeckLab is unofficial fan content.

## Commander matchup scripts

The optional Matchups pack uses the card and token scripts, creature types and Commander pool metadata from [Forge 2.0.14](https://github.com/Card-Forge/forge/tree/forge-2.0.14) by Card-Forge contributors, under GPL version 3. DeckLab adapts parts of Forge's rules and AI in TypeScript. Keep the attribution in the source. The Wizards of the Coast notice above applies here too.

The [packer](../scripts/script-pack.mjs) selects Commander scripts and their token dependencies, removes display metadata and groups the remaining text into hashed files. The pack includes `card-scripts/GPL-3.0.txt` and `card-scripts/NOTICE.txt` with the contributors, changes, date and upstream source link. Distribute both with the manifest and shards. Preserve the corresponding Forge release sources and the DeckLab revision used to make the pack, including the [build instructions](../README.md#commander-matchup-scripts). Keep links and modification dates current if the inputs or transformation change.

## Browser distribution

A browser build with Forge sends executable code and card scripts to players. The [browser decision](adr/0003-browser-forge.md) covers this distribution.

- [Manabrew](https://github.com/witchesofthehill/manabrew) and its contributors supply the WebAssembly harness, worker and JavaScript bridge under AGPL-3.0-or-later.
- [Forge](https://github.com/Card-Forge/forge) and its contributors supply the rules engine, AI and card scripts under the GPL. Preserve the [GPL version 3 text](../scripts/forge-web/GPL-3.0.txt) and upstream notices. Manabrew’s tree pins its Forge fork as the `forge` submodule.

The [release workflow](../.github/workflows/forge-web.yml) checks out the [pinned revision](../scripts/forge-web/commit) recursively and builds from source. DeckLab supplies its own adapter and splits the compressed WebAssembly module for transport. The release includes both license texts, notices, a manifest and a link to the exact Manabrew tree. Test → Forge links to the source and notices. Clone the linked revision with its pinned submodule, then follow the workflow to reproduce the build and [README](../README.md#forge) to install it.

For each release, preserve the corresponding sources, submodules, toolchain details and build and installation scripts for as long as the binaries are offered. Check that source links remain accessible, including after moving a repository. Include any patches and their dates. Review dependency and card-data rights before public distribution. Local test binaries are excluded from version control and must never be published.

## Local Java runner

[ADR 0001](decisions/0001-forge-process-integration.md) still applies to the separate Java process. The setup script installs Forge 2.0.14 and Java locally. DeckLab supplies deck files and consumes captured output. The static site omits that Java installation. Redistributing a Java runtime or a modified Forge build requires its own notices and source review.

This is an engineering record. See the [AGPL](https://www.gnu.org/licenses/agpl-3.0.html) and [GPL](https://www.gnu.org/licenses/gpl-3.0.html), especially sections 4–6 and 13.
