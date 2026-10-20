# Token catalog snapshot

Generated 2026-10-19 for the throwaway tabletop prototype.

The local catalog contains **789 token variants** across **445 names**, alphabetized by name and variant. It comes from 1006 results of [Scryfall's token-layout search](https://api.scryfall.com/cards/search?q=layout%3Atoken+or+layout%3Adouble_faced_token&unique=cards&order=name). All pages were read, token faces expanded, and nonpermanent advertisements, helper cards and non-token faces excluded. Entries retain their source card URL.

Variants are deduplicated by name, type line, power/toughness, colors, Oracle text and loyalty; equivalent self-references such as “this artifact” / “this token” are normalized. The newest representation is preferred. Double-faced card keywords are included only when present in that face’s text. Artwork and printing changes alone do not create another choice. Labels distinguish stats, colors, types, subtypes and abilities, using an Oracle-text excerpt when needed. Named token copies, artifact creatures, enchantment creatures, lands and planeswalkers are included. Data is cached locally; loading or searching the picker makes no network requests.

Sources: [Scryfall search API](https://scryfall.com/docs/api/cards/search), [card objects and token layouts](https://scryfall.com/docs/api/cards), and the API response linked above. Card names, characteristics and rules text belong to Wizards of the Coast; Scryfall supplies the catalog.

This is a snapshot of printed token representations in Scryfall, not every token a Magic effect can construct. Copy effects, variable characteristics and arbitrary chosen names can require the explicit Custom option. Token characteristics are recorded for manual play; no ability resolves automatically. New releases require refreshing the snapshot.
