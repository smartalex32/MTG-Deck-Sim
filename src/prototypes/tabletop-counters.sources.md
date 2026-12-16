# Tabletop counter catalog sources

Snapshot: 2026-10-19.

`tabletop-counters.js` is a catalog of named counter choices for the manual
tabletop prototype. It contains 273 unique, case-normalized display names,
sorted with the English numeric collation used by the prototype.

## Method and sources

1. Downloaded the current [Scryfall Oracle Cards bulk data
   index](https://api.scryfall.com/bulk-data) on 2026-10-19, then processed its
   `oracle_cards` JSONL snapshot dated `2026-10-19T21:02:28.398+00:00`.
   The extraction reviewed every English Oracle-text occurrence of `counter` or
   `counters`, then retained named counter types after removing grammatical
   phrases such as “any kind of counter.” Scryfall's Oracle Cards dataset gives
   one current Oracle record per card Oracle ID.
2. Checked the resulting catalog against Wizards of the Coast's [Magic:
   The Gathering Comprehensive Rules](https://magic.wizards.com/en/rules),
   effective 2026-09-25. Rule 122.1 defines counters; rule 122.1a covers
   numeric power/toughness counters; rule 122.1b enumerates keyword counters;
   rules 122.1c–j define shield, stun, loyalty, poison, defense, finality, rad,
   and hone counters. Rules 107.14 and 107.17 establish energy and ticket
   counters. Rule 728 establishes rad counters.
3. Included the printed numeric power/toughness forms found in that Oracle
   snapshot (`+0/+1`, `+0/+2`, `+1/+0`, `+1/+1`, `+1/+2`, `+2/+2`, `-0/-1`,
   `-0/-2`, `-1/-0`, `-1/-1`, `-2/-1`, and `-2/-2`) as direct choices.

The catalog includes current Oracle cards regardless of tournament legality,
including unusual casual and acorn-card counter names. That makes “Custom” a
fallback for house rules, future printings, and numeric power/toughness forms
not printed in this snapshot.

## Coverage limit

Magic does not maintain a closed rules-level list of every named counter:
Oracle text can introduce new names, and rule 122.1a permits arbitrary numeric
`+X/+Y` and `-X/-Y` forms. The catalog is therefore exhaustive for the named,
current Oracle counter forms in the stated Scryfall snapshot after manual
classification, not a claim that future cards or every mathematically possible
power/toughness pair are present.
