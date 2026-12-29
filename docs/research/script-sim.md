# Do Forge scripts improve matchup estimates?

This is a local, headless experiment. It has no imports from the playable table into the simulator apart from the pure mana utilities and types. Nothing in the app imports the experiment. No Java process, script bundle, card data, network request or server is needed at game time.

## Run it

Use Node 22.6 or newer and the project's dependencies. Set `FORGE_TOOLS` to a local directory containing `forge-scripts/<letter>/*.txt` and `forge-2.0.14/res/tokenscripts/*.txt`. The default is `.tools`. The input directory holds `decks.json`, an array of objects with a `name` and a DeckLab game deck copy in `game`. An optional `pairs.json` is an array of zero-based index pairs such as `[[0,1],[0,2]]`. Without pairs the runner plays every compatible unordered pair. It assumes prepared, legal decks. The Commander color mask comes from the union of commander color identities.

```sh
export FORGE_TOOLS=/path/to/local/tools
node --experimental-strip-types scripts/script-sim.mjs coverage /path/to/input > coverage.json
MISSES=encounters.json node --experimental-strip-types scripts/script-sim.mjs play /path/to/input 100 /path/to/input/pairs.json > script.jsonl
```

Keep output outside the checkout for private decks. The coverage report, records, traces and encounters contain names. Scripts and results stay local. The runner only reads the input directories. For a replay set `SEED` and `TRACE=1`, supply a one-pair file and change 100 to 1. Each pair starts at seed 1 by default and advances by 7919. The starting seat uses the seed modulo the number of seats, giving each side 50 starts in a 100-game pair. The summary on stderr measures the game loop, excluding input, compilation and JSON output.

Each stdout line has `a`, `b`, `win` (seat or null), `status`, `first` and seat records in `s`. Seat turns, land plays, casts, combat damage, kept hand size and end hand sizes use the local benchmark conventions. The baseline runner measures net combat life loss, whereas this interpreter logs individual combat hits. In a separate results directory with `forge.jsonl`, `current.jsonl` and `script.jsonl`, run the local benchmark's `python3 /path/to/report.py current script`. The report excludes games without winners. For aggregate Java files with only wins and losses, compare predicted first-seat win rates to wins divided by wins plus losses per ordered pair. For a deck's rate sum its wins in both seats and divide by its decided games. Report mean absolute differences in percentage points across decks and across pairs.

## What the counters mean

The catalog compiles once per face name and once per token identifier. The compiler resolves SVar references, prices, masks, count expressions, target filters, subabilities and result tables before games. It does not interpret Oracle text. Coverage counts each distinct front card once per deck. A card marked full has no diagnostic from this compiler. Partial means the compiler recognizes a body, basic mana or some of the script. None means no recognized piece. This measures vocabulary and detected variants, not rules completeness. A recognized block can still behave differently from Java. Rankings overlap because a card can have many unsupported pieces.

The optional encounters file counts the occasions on which a card with diagnostics was kept, drew into a hand, started in command, became playable from exile or otherwise entered play. Each record gives the card, count and unsupported names. It estimates exposure to incomplete scripts. It does not imply that each unsupported branch would have resolved. Use traces to check actual decisions. Limit statuses identify unfinished games and the CLI prints pairs and seeds for those games. The prototype bounds reference recursion, actions, object counts, pending triggers, repeat choices and turns. Hitting a game limit gives no win credit.

## Scope and provenance

The implementation adapts the semantics and decision rules of [Forge 2.0.14](https://github.com/Card-Forge/forge), copyright the Forge contributors, GPL-3.0. See [the GPL text](../../scripts/forge-web/GPL-3.0.txt) and [DeckLab licensing](../licensing.md). The relevant Java sources include forge-game's trigger checks, RollDiceEffect, VentureEffect, ChangeZoneEffect and forge-ai's ComputerUtil.scoreHand, PlayerControllerAi, AiController, AiCardMemory, AiAttackController, AiBlockController and ability policies. The TypeScript port uses its own data model, resolver and seeded policy. No upstream card files are reproduced. This experiment does not change the integration decisions for the Java runner or browser build.

- The rules loop uses a stack, active-player ordering, state checks, fresh identities after zone changes, a subset of layers, and entry and die replacements. It supports a single primary target with legality checks at announcement and resolution. Some modal and linked targets are chosen later. Choice ordering, dependencies, simultaneous events, replacement ordering, delayed effects and multiple targets remain approximate.
- The policy uses its hand, known deck composition, public cards and legal choices. It scores London mulligans, missing land colors, spell timing, activations, removal, mana reservations, blocks, trades and combat tricks. It does not reproduce Java profiles, full memory, threat forecasts, all response windows, hidden-card inference or individual ability AIs. It takes one fixed path in each of two dungeons, uses simplified initiative handling and usually activates each ability at most once per turn.
- The simulator models two-seat matchups. Several seats can participate in combat and Myriad, but elimination cleanup, opponent selection and multiplayer politics are incomplete. Commander tax and damage, command-zone returns and color-identity mana are modeled. It does not revalidate deck construction. Some conditional costs, copied abilities, protection, type predicates, face changes, effects granting play permissions and planeswalker combat remain incomplete. Use Java for rulings.
- Measurements on decks used during implementation are development results. Test on untouched decks with more Java games before changing the default. Do not fit scoring constants to deck names or match records.

## Development measurements

On the 30-precon benchmark the first measured interpreter had 10.10 points of mean absolute deck error and 17.52 points of matchup error. Traces showed missing explore and cast-history expressions, triggered costs resolving for free, and token quantities being recomputed while tokens entered. A face-down return brought a sacrifice ability back repeatedly. The resolver now skips that unsupported return, evaluates token amounts before creation, pays triggered costs and recognizes more of the shared expressions. The policy also reserves mana creatures for postcombat spells. No deck-specific rules or calibration constants were added.

The final comparison used 100 games per pair for each TypeScript engine, a fresh baseline from main at `601891c`, and 50 starts per side in the prototype. Main used its existing starting-player logic. Java supplied 900 game records for the precons and 1,095 decided games grouped into 46 pairs for the older benchmark. Win-rate errors are percentage points.

| Set | Engine | Deck error | Pair error | Combat damage through turn 8 | Damage error | Seat turns |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 30 precons | Main | 7.15 | 15.28 | 14.16 | 3.63 | 11.20 |
| 30 precons | Scripts | 6.79 | 13.29 | 17.66 | 2.80 | 9.96 |
| 30 precons | Java | — | — | 15.58 | — | 10.10 |
| 12 older decks | Main | 9.04 | 13.48 | — | — | 8.88 |
| 12 older decks | Scripts | 11.82 | 17.09 | — | — | 8.47 |

The older reference has no per-turn records. Its aggregate win rates include a single non-Commander pair. On the precons, damage still runs high and the biggest individual deck errors exceed 15 points. The precon Java sample has only ten games per pair. These mixed results do not justify replacing the current engine.
