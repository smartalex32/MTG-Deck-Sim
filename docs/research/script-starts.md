# Slow starts in Commander pods (candidate, not released)

**Outcome, 2026-12-30: rejected.** On 450 lineups not used for these changes, log loss was about 0.018 worse than simulator 6 (limit 0.01). On the 240 lineups of preconstructed decks it moved from 1.292 to 1.321 (95% interval of the change +0.005 to +0.054) and the deck gap from 6.82 to 7.22 points (limit +0.3). Slow starts moved closer to Forge there too (17.4% in Forge, 13.9% to 14.4%). Only the speed fix was released.

Simulator 6 matched Java Forge on missed land drops, idle turns and mulligans, but its bots cast a spell by their third turn too often. This was true in every set of four-player lineups, by about 4 percentage points.

## Causes

Forge's bots hold more cheap cards than ours did. Each rule below is ported from `forge-ai` and applies to games with more than two players and to Forge's own card policy.

| Rule | Forge source |
| --- | --- |
| A card can require something in play before it is cast, with separate requirements when kicked | `ComputerUtilCard.checkNeedsToPlayReqs` |
| A permanent stays in hand when its mandatory entry trigger has no useful target | `AiController.checkETBEffectsPreparedCard` |
| No draw spell that would overfill the hand on the bot's own turn; draw artifacts are sacrificed only with an empty hand | `DrawAi` |
| Scry and surveil spells wait for their phase and are cast with a 66.7% (sorcery speed) or 40% (instant speed) chance | `ScryAi`, `SurveilAi` |
| Searches that put a card in the library or hand wait for the second main phase | `ChangeZoneAi` |
| No fog outside combat, no spell that makes zero tokens, no counters without a target | `EffectAi`, `TokenAi`, `CountersPutAi` |
| Land choice counts mana after the cost of making it | `Card.getMaxManaProduced` |

One simplification remains: instant token spells are cast in combat only by a player being attacked. Forge also allows them on other opponents' turns.

## Result

Share of players without a spell by their own third turn, on the two development sets:

| Set | Forge | Simulator 6 | Simulator 7 |
| --- | ---: | ---: | ---: |
| pod-dev | 16.0% | 11.9% | 12.8% |
| pod-holdout2 | 19.6% | 15.4% | 16.3% |

About a quarter of the difference is explained. The rest is open.

## Speed

Two whole-board scans did not count toward the work limit: the "greatest power" filter and counters placed on every creature. One pod took 16 seconds. Both now count. The slowest of the 17 games that hit the work or action limit on pod-dev stops in about 1.5 seconds.

## Not measured: running out of cards

Forge's logs do not record ordinary draws, and optional draws do not say whether the card was drawn. Hand size cannot be reconstructed reliably, so the "empty hand" reason has not been compared with Forge. That needs new Java games that print hand size each turn.
