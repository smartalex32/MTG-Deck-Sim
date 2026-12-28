# Official tabletop counter art

This directory contains local, offline extracts of the official *Ikoria: Lair
of Behemoths* punch-out keyword-counter sheet. The original 768 × 487 RGBA
PNG is retained as `ikoria-keyword-counters-source.png` so the extracts can be
audited or regenerated without downloading an unofficial replacement.

## Provenance

Wizards of the Coast published the source sheet in its first-party
[Ikoria mechanics article](https://magic.wizards.com/en/news/feature/ikoria-lair-behemoths-mechanics-2020-04-02).
That article says, immediately before the image, that Wizards made
“punch-out counters” to track the keyword abilities. Its image is hosted on
Wizards' own CDN at
`https://media.wizards.com/2020/images/daily/3me4gK9Z89.png`.

The source sheet contains the nine unique keyword-counter designs below. It
also has printed `+1/+1` counters, which are deliberately not extracted:
numeric power/toughness modifiers are shown as values by the tabletop UI.

| Counter | Local asset |
| --- | --- |
| Deathtouch | `deathtouch.png` |
| First strike | `first-strike.png` |
| Flying | `flying.png` |
| Hexproof | `hexproof.png` |
| Lifelink | `lifelink.png` |
| Menace | `menace.png` |
| Reach | `reach.png` |
| Trample | `trample.png` |
| Vigilance | `vigilance.png` |

`catalog.js` publishes this exact mapping as `globalThis.TabletopCounterArt`.
All paths are relative to the tabletop prototype directory, so it works from
`file://` without a network request.

## Extraction

Each output is a 112 × 112 RGBA PNG cropped from the retained source sheet.
The crop offsets, source checksum, output checksums, and the transparency
masking procedure are recorded in `manifest.json`. Masking only clears the
surrounding punch-sheet and adjacent-counter fragments; it does not draw or
alter the counter design.

Magic: The Gathering, its counter artwork, and associated intellectual
property are © Wizards of the Coast. These files are retained solely as
prototype reference assets from Wizards' publicly served media.

## Coverage and fallbacks

This is verified official art only for the nine listed designs. Do not present
community icon sets as official replacements. Use the tabletop's text badge
fallback for all other counter names, including double strike, indestructible,
shield, stun, loyalty, and numeric `+N/+N` / `-N/-N` modifiers, until an
equally verifiable first-party source is added.
