# Activated ability timing in Commander pods (simulator 8)

## Problem

In 80 four-player `pod-dev` games, simulator 6 spent mana on activated abilities in different phases and on different kinds of abilities than Java Forge 2.0.14 (`Default.ai`):

- Forge activates in its own upkeep (`2.17/game`), own combat (`1.50/game`), and on other players' turns (`1.89/game`, mostly end step `0.70`, declare attackers `0.30`, upkeep `0.28`, postcombat main `0.21`), spending `20.6` mana on its own turn and `4.7` on others' turns.
- Simulator 6 activated `0.00/game` in own upkeep, `0.45/game` in own combat, `0.09/game` on other players' turns, and over-activated in Main1 (`4.39` vs `2.62`) and Main2 (`4.89` vs `1.55`), spending `24.1` mana on its own turn and `0.1` on others' turns.
- As a result, simulator 6 bots cast more spells earlier and ran out of cards twice as often (`13.7%` of players vs `6.9%` in Forge across 160 `pod-dev` games).

## Causes in `forge-ai`

Inspection of Forge 2.0.14 (`forge-ai` and `forge-game`) explains each discrepancy through general rules:

1. **No self-tapping for mana (`ComputerUtilMana.java:328`) and `AnimateAi` timing (`AnimateAi.java:114-227`):** `chooseManaAbility` skips mana abilities hosted by the activated ability's own card (`ma.getHostCard() == saHost`), so a manland cannot tap itself to animate itself. `AnimateAi.checkPhaseRestrictions` restricts instant-speed non-permanent `Animate` on own turn to `COMBAT_BEGIN` (not `MAIN1`), and `checkApiLogic` requires `ComputerUtilCard.doesSpecifiedCreatureAttackAI` on the animated copy.
2. **Upkeep priority and per-API phase gates (`PhaseHandler.java:1056`, `SpellAbilityAi.java:78-170`, `ComputerUtil.java:1127-1365`):** Forge gives the active player priority in Upkeep. Instant-speed abilities without a phase gate blocking Upkeep (`DigUntilAi`, `SetStateAi`, `ChangeZoneAi` Library/Graveyard->Battlefield, `CopyPermanentAi` without `AtEOT`, `DestroyAi`, `UntapAi`, `CountersProliferateAi`, curse `PumpAi`, `PlayAi`) activate in Upkeep before Main1 casts. Repeatable mana abilities are bounded by `ComputerUtil.preventRunAwayActivations` (10/turn) rather than capped at 1/turn.
3. **Other players' turn windows and off-turn API rules (`PhaseHandler.java:1056`, `SpellAbilityAi.playReusable`):**
   - `TokenAi.java:124-128`: Instant-speed non-haste token abilities never activate on own turn; they activate on opponents' turns from `COMBAT_DECLARE_ATTACKERS` onward.
   - `RollDiceAi.java:35-38`, `ScryAi.java:82-86`, `SurveilAi.java:42-46`, `InvestigateAi.java:21`, `DigAi.java:83-90`, `ChangeZoneAi.java:1038-1046` (Graveyard->Exile/Library): Wait for `END_OF_TURN` on the turn immediately before the AI's own turn (`ph.getNextTurn().equals(ai)`).
   - `TapAi.java:26-44`: With `PLAY_AGGRO=false` (`Default.ai`), instant-speed `Tap` does not activate on own turn; it activates on an opponent's turn before `COMBAT_DECLARE_ATTACKERS` (e.g. opponent's Upkeep).
   - `DrawAi.java:138`: Draw abilities without `AILogic` activate from `MAIN2` onward on own or opponents' turns (subject to `ComputerUtil.waitForBlocking`).
4. **Main1 and combat ability timing + unified spell/ability priority (`EffectAi.java:314-354`, `PumpAi.java:81-94`, `ComputerUtilCard.java:1555-1660`, `CountersPutAllAi.java:47-51`, `ComputerUtilAbility.java:209-388`):**
   - `EffectAi` `AILogic$ MakeUnblockable` activates in own `MAIN1` when an opponent has blockers and making an attacker unblockable is lethal or turns a non-attacker into an attacker.
   - Instant `Pump` / `PumpAll` activates in `COMBAT_BEGIN` (non-tap pumps that create an attacker or grant evasion) and `COMBAT_DECLARE_BLOCKERS` (winning/surviving combat or adding unblocked damage).
   - `CountersPutAllAi` `AILogic$ AtEOTOrBlock` activates in `COMBAT_DECLARE_BLOCKERS` and `END_OF_TURN`.
   - `ComputerUtilAbility.saEvaluator` orders spells and abilities together by mana cost + priority (with `Attach` getting `-1` after `COMBAT_DECLARE_BLOCKERS`).
5. **Cost willingness checks (`DrawAi.java:69-77`, `ComputerUtilCost.java:136-176,274-395`, `Default.ai`):**
   - `DrawAi` only activates self-sacrificing draws (`isSacrificeSelfCost`) when hand is empty (or a land with >= 5 lands).
   - `ComputerUtilCost.checkDiscardCost` requires excess hand size or a card matching `DiscardMe` / `AIPreference:DiscardCost` (or `isWorseThanDraw` for `DrawAi`).
   - `ComputerUtilCost.checkSacrificeCost` (with `SACRIFICE_DEFAULT_PREF_ENABLE=false` in `Default.ai`) requires a permanent matching `AIPreference:SacCost`, `SacMe`, or threatened status.

## Per-rule evaluation

Each rule is committed separately with a regression test and scored on `pod-dev` (first 200 pods, 100 sims/pod) and `pod-holdout2` (240 pods, 100 sims/pod) with `CARD_USE=forge`. Rules that worsen both sets are dropped.

| Rule / label | Commit | Upkeep | Main1 | Main2 | Combat | Other | Mana own/other | pod-dev log loss (vs base 95% CI) | pod-dev gap | pod-holdout2 log loss (vs base 95% CI) | pod-holdout2 gap | ms/game (dev / ho2) | Status |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: | --- |
| Forge (80 / 200 / 240 games) | — | 2.17 | 2.62 | 1.55 | 1.50 | 1.89 | 20.6 / 4.7 | — | — | — | — | — | Reference |
| Baseline (`act8_base`, sim 6) | `3442292` | 0.00 | 4.39 | 4.89 | 0.45 | 0.09 | 24.1 / 0.1 | `1.3331` (`-0.0503 [-0.1285,+0.0317]` vs 25%) | 8.14 | `1.2868` (`-0.0987 [-0.1581,-0.0394]` vs 25%) | 7.28 | 18.4 / 20.5 | Baseline |
| Rule 1 (`act8_r1`): `AnimateAi` + no self-tap | `005791c` | 0.00 | 3.19 | 5.00 | 0.71 | 0.09 | 21.3 / 0.1 | `1.3230` (`-0.0102 [-0.0244,+0.0034]`) | 8.19 | `1.2935` (`+0.0069 [-0.0023,+0.0160]`) | 7.37 | 19.1 / 19.2 | Kept |
