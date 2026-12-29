# Roadmap

DeckLab is in development. The planning map is [issue #4](https://github.com/smartalex32/MTG-Deck-Sim/issues/4).

## In place

- Weekly card data for starter decks, imports, search and play when Scryfall’s API is unavailable. Images, other printings and advanced searches still use Scryfall.
- Deck builder with categories, printings, statistics, history, suggestions and bracket estimate
- Import from and export to Arena, MTGO, Moxfield, Archidekt, CSV, Forge and DeckLab files
- Table for all agreed formats: duel, Commander for 2 to 6, Two- and Three-Headed Giant, Pinnacle
- Hints on the opening hand and every turn, with reasons
- Cards that react to drawing, life changes, discards, sacrifices, damage and cards going to a graveyard: carried out when there is nothing to choose, asked about otherwise
- Cards with a choice of their own: giving something up to keep a permanent, searching in someone else's place, casting for free, playing from a graveyard or exile, new targets, protection from everything, split second and bargain
- Common cast and zone-change triggers, extra land plays, land entry conditions, discounts, fixed mana kicker costs, cycling and chosen creature types for some anthems
- Common sacrifices, discards and life payments when casting, filtered counterspells, protection in combat, reanimation, control Auras, exile until the source leaves, token copies and extra turns
- Counted entry counters, Ravenous, experience counters, counter-based creature bonuses, toughness-based combat damage, landcycling and temporary permission to play exiled cards
- Bot choices for explore, populate, outlast, paired land searches and some reveals that put matching cards in hand
- A local card text coverage report by EDHREC rank with the most common unread instructions
- Bots in any seat, and bot-against-bot testing in the browser
- [One-on-one Commander estimates](decisions/0005-commander-matchups.md) from card scripts, with separate results for the basic simulator and a list of partly understood cards
- Bots weigh commander damage, handle fixed annihilator counts and choose between attacking and tapping to make creatures
- Creature tokens with a fixed mana ability and counterspells that provide colorless mana in the next main phase
- Private games between browsers, with guests, spectators, seat recovery, host transfer and saved games
- Full-rules Forge matchups in the browser on isolated hosts, plus local Java and command-line runs

## Next

- Validate [four-player Commander estimates](decisions/0006-commander-pods.md) on unseen decks before shipping the new default.
- Test the browser Forge release on Cloudflare, Safari, Firefox and phones. Check memory use and compare more matchups with Java.
- Try multiplayer across real networks and devices, and with Safari and Firefox as organizer. So far Chrome and simulated iPhone Safari have connected on one computer.
- A relay server for networks that block direct connections. This needs a paid or self-hosted service.
- Extend the table readers to handle convoke, variable kicker costs, copying spells, more ways to return cards from exile, restricted mana, more token abilities and additional combats.
- Bots that understand more combos and board states

## Later

- Decks that follow you between devices. This needs accounts and a server.
- Forge on Linux, and a review of its card-script warnings before trusting results that involve those cards
