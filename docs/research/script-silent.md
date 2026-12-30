# Silent script misses (simulator 6)

## Reproduction

With the local Forge data in `FORGE_TOOLS`, run all benchmarks with `CARD_USE=forge` and direct outputs outside the checkout:

```sh
out="$FORGE_TOOLS/signals/out"
# Static audit over the full Forge script pool (33,587 files)
nice -n 15 node --experimental-strip-types scripts/script-usage-static.mjs

# Four-player Commander pods (100 games/pod, CARD_USE=forge)
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/pod-dev" 100 /path/to/pod-dev-200.json > "$out/silent6b.pod-dev.jsonl"
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/pod-holdout2" 100 "$FORGE_TOOLS/pod-holdout2/pods.json" > "$out/silent6b.pod-holdout2.jsonl"
(cd "$FORGE_TOOLS/signals" && python3 pod.py pod-dev usage5 silent6 silent6b && python3 podcal.py pod-dev usage5 silent6b)
(cd "$FORGE_TOOLS/signals" && python3 pod.py pod-holdout2 usage5 silent6 silent6b && python3 podcal.py pod-holdout2 usage5 silent6b)

# One-on-one duel regression sets and stress tests
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/engine-wide" 100 "$FORGE_TOOLS/engine-wide/pairs.json" > "$out/silent6b.engine-wide.jsonl"
CARD_USE=forge nice -n 15 node --experimental-strip-types scripts/script-sim.mjs play "$FORGE_TOOLS/engine-compare" 100 > "$out/silent6b.engine-compare.jsonl"
nice -n 15 node --experimental-strip-types scripts/script-pool.mjs stress 3000 20270105 2
nice -n 15 node --experimental-strip-types scripts/script-pool.mjs stress 3000 20270105 4
```

`pod-dev-200.json` is the first 200 pods of `pod-dev/pods.json` (matching `docs/research/script-usage.md`). `usage5` was generated from `main` (`07c2dd1`, simulator 5). `silent6` was measured at `64f6a20`; `silent6b` is the final measurement at `ba40ad4` after four additional `src/sim` fixes (see below).

## Static audit before and after

Across 33,587 Forge scripts, simulator 5 compiled 21,826 as fully supported (`missing: []`) while flagging 6,826 scripts overall and **1,171** full scripts for unread parameters, unknown filter tokens, unemitted phases, or unhandled conditions. Simulator 6 raises full scripts to **21,894** (`+68`), cuts total flagged scripts to **5,103** (`-1,723`), and reduces full-script silent flags to **0** (`-1,171`).

| Audit category | Version 5 (`07c2dd1`) all / full | Version 6 (`ba40ad4`) all / full |
| --- | ---: | ---: |
| Filter vocabulary | 1,644 / 314 | 1,008 / 0 |
| Parameter review | 3,918 / 861 | 2,494 / 0 |
| Unemitted phase | 46 / 4 | 39 / 0 |
| Condition | 7 / 1 | 1 / 0 |
| Missing event | 869 / 0 | 850 / 0 |
| Unhandled count | 946 / 0 | 946 / 0 |
| Defined recipient | 491 / 0 | 481 / 0 |
| Contradiction / missing effect | 1 / 0, 1 / 0 | 1 / 0, 1 / 0 |
| **Total flagged (non-scope)** | **6,826 / 1,171** | **5,103 / 0** |
| **Full scripts** | **21,826** | **21,894** |

### False alarms removed from the static audit

Manual inspection against `src/sim/compile.ts` and Forge's Java source confirmed 311 full-script warnings were false alarms of `scripts/script-usage-static.mjs` rather than missing behavior:

- **Compiler-consumed parameters**: `TriggersWhenSpent`, `VoteTiedAbility`, `Separator`, `ChosenPile`, `UnchosenPile`, `UntapUpTo`, `ExtraPhase`, `AfterPhase`, `FollowedBy`, and `Play` `Controller$ You` (all translated into `Rule` edges or enforced in `compile.ts`).
- **UI / visibility-only Forge flags**: `MayLookAt`, `WithMayLook`, `ExileFaceDown`, `NoLooking`, `NoPeek`, `ShuffleNonMandatory`, `ChooseCounter`, `RevealOptional`, `Reorder` (pure prompt/display hints in Forge with no gameplay or AI effect).
- **Ability-domain filters**: `ValidSpell` and `RestrictValid` carry `SpellAbilityProperty` tokens (`Activated`, `Triggered`, `NonMana`, `Kicked`, etc.) rather than `CardProperty` tokens, so checking them against `matches()` card properties produced spurious warnings.
- **Player filter list**: `LostLifeThisTurn` is handled in the `Seat` branch of `matches()` (`PlayerProperty.java:187`), so it was added to the audit's `players` allowlist.

## Mechanics implemented

Ordered by scripts affected (counts are raw script matches across the Forge script pool; categories overlap):

| Mechanism | Forge authority | Scripts (full / all) | Notes |
| --- | --- | ---: | --- |
| `Optional` on `Animate`, `Sacrifice`, `Discard`, `ChangeZone` + `OppNonRememberedController` | `AnimateAi.confirmAction`, `ComputerUtil.choosePermanentsToSacrifice`, `DiscardEffect.java:147,164,189,258`, `DiscardAi.java:203`, `AiController.java:1071`, `ComputerUtil.java:2292`, `AbilityUtils.java:1074` | 413 / 871 | `Animate` skips Main2; opponents decline non-lethal optional sacrifices; `Discard` follows Forge per-mode rules (`Defined`/`Hand`/`Random` always confirm; chosen-card modes set `min=0` so self-chosen discards return empty unless `AILogic$ Always`/`UnlessAtLife.<N>`, while `YouChoose` on an opponent still discards); `OppNonRememberedController` restores follow-up penalties when opponents decline. |
| `NeedsToPlayVar` + ETB `ChooseCardAi` preflight + `Clone` from `ChosenCard` | `ComputerUtilCard.checkNeedsToPlayReqs`, `AiController.java:273`, `SpellAbilityAi.java:210`, `ChooseCardAi.java:46-80,135` | 294 `NeedsToPlayVar`, 3 clone-choice | `Clone` reads `Defined$ ChosenCard`; `ChooseCard` honors `AILogic$ Clone`; under `CARD_USE=forge`, `worth()` evaluates `NeedsToPlayVar` and walks ETB replacement chains calling `ChooseCardAi.checkAiLogic` against current board state (reproducing Forge 2.0.14 declining `The Mimeoplasm`). |
| `CharacteristicDefining` P/T ordering | CR 613.4a/b (layer 7a before 7b) | 177 / 248 | Layer 3 runs `CharacteristicDefining$ True` statics before non-CDA `SetPower`/`SetToughness` effects. |
| Repeated `tapXType` activations | `CostTapType`, `ComputerUtilAbility` | 140 / 182 | Non-mana abilities with `tapXType` costs may activate repeatedly in one turn while untapped matching helpers remain (safety cap 20/turn); `Mana`/`ManaReflected` excluded to avoid redundant mana loops. |
| `StoreSVar` host persistence & dynamic SVar lookup | `StoreSVarEffect`, `AbilityUtils.calculateAmount` | 68 | Stores computed values on `Card.vars` and resolves dynamic SVar references plus `Type$ Calculate`/`CountSVar` (e.g., `Rick, Steadfast Leader`). |
| Player Auras (`K:Enchant:Player`) | `AttachEffect`, `AttachAi.attachToPlayerAIPreferences`, `PlayerProperty.java:247`, `CardProperty.java:237` | 46 | Adds `Card.attachedPlayer`, SBA detachment when enchanted player leaves, `Player.EnchantedBy`/`EnchantedPlayer`, `EnchantedPlayerCtrl`/`EnchantedPlayerOwn`, and curse vs beneficial player targeting in `ai.ts`. |
| `Monstrosity` & `BecomeMonstrous` | `CountersPutEffect`, `CountersPutAi`, `CardProperty.java:1820` | 36 | Tracks `Card.monstrous`, prevents re-triggering monstrosity once monstrous, emits `BecomeMonstrous`, and handles `IsMonstrous`. |
| `DefenderCtrl` & `DefenderCtrlForRemembered` | `CardProperty.java:196-211`, `Combat.java:452-463` | 31 / 41 | Resolves defending player for the attacking host, attached attacker, combat event, or first remembered attacker. |
| `EffectSource` | `CardProperty.java:423-430` | 30 / 58 | Matches the original card hosting a Command-zone `Effect` entry. |
| `Encore` | `CardFactoryUtil.java:3485`, `CopyPermanentAi.java:53` | 26 | Compiles graveyard Encore activation, creates one hasted token per living opponent with forced `mustAttack` target, schedules end-step sacrifice, and restricts AI activation to Main1. |
| `Graft` & `MoveCounter` | `CountersMoveEffect`, `CountersMoveAi.java:193-206` | 13 | Compiles `K:Graft:N` entry counters and transfer trigger; under `CARD_USE=forge`, ports Forge 2.0.14's exact `DontMoveCounterIfLethal` gate in `CountersMoveAi` (so cards lacking `AIGraftPreference`, like `Llanowar Reborn`, decline moving the counter). |
| `NoShuffle` on `ChangeZone` & `Untap` phase expiry | `ChangeZoneEffect`, `TriggerPhase` | 12 / 30 | Preserves library order when `NoShuffle$ True`; threads `ctx.effectEntry` so Command-zone `Untap`-phase `ExileEffect` triggers remove their sibling `DontUntap` statics (e.g. `Exhaustion`, `Icebreaker Kraken`, `Mana Vapors`, `Misstep`). |
| Combat, targeting, attachment, card-property, name, subtype, and zone-state filters | `CardProperty.java`, `CardStateProperty.java`, `PlayerProperty.java`, `AbilityUtils.java` | ~220+ | Full key-by-key verification table below. |

## Verification of every filter key added in `src/sim/model.ts`

Every filter key added or modified in `src/sim/model.ts` on `codex/sim-silent` was audited line-by-line against Forge's Java source (`CardProperty.java`, `CardStateProperty.java`, `PlayerProperty.java`, `AbilityUtils.java`, `Card.java`, `Combat.java`). Keys marked **Corrected** were found defective during the post-`78f3b7c` audit and fixed before `silent6b`:

| Filter key | Forge source & line | Subject / timing semantics | Audit status |
| --- | --- | --- | --- |
| `Player.EnchantedBy` / `EnchantedPlayer` | `PlayerProperty.java:247`, `AbilityUtils.java:1109` | Player is enchanted by `host` now (`host.attachedPlayer`) | Verified |
| `Player.withMostLife` | `PlayerProperty.java:351-363` | Player tied for max life among active players now | Verified |
| `Player.isMonarch` | `PlayerProperty.java:85-88` | Player is currently the monarch | Verified |
| `Player.LostLifeThisTurn` | `PlayerProperty.java:187-200` | Player lost `>= 1` life this turn (`lifeLostThisTurn > 0`) | **Corrected**: removed erroneous duplicate from Card switch (`CardProperty` has no `LostLifeThisTurn`) |
| `Targeted` / `TargetedCard` (prefix & bare) | `AbilityUtils.java:833-849` | Prefix rebinds `localHost` to first targeted card and checks remaining terms; bare matches targeted card only | **Corrected**: required `group.length > 1` before rebinding so bare `Targeted`/`TargetedCard` cannot match every card |
| `DefenderCtrl` | `CardProperty.java:196-211`, `Combat.java:452-463` | Card's controller is defending player related to attacking `host` (or attached attacker) in combat | Verified |
| `DefenderCtrlForRemembered` | `CardProperty.java:200-206` | Card's controller is defending player for first remembered attacker in combat | Verified |
| `EffectSource` | `CardProperty.java:423-430` | Card equals the Effect's source card (`c === host` on Command-zone `Effect` entries) | Verified (caveat: does not check `source.isImmutable()`) |
| `EnchantedPlayerCtrl` | `CardProperty.java:237-246` | Card's controller equals `host.attachedPlayer` | Verified |
| `EnchantedPlayerOwn` | `CardProperty.java:237-246` | Card's owner equals `host.attachedPlayer` | Verified |
| `EnchantedControllerCtrl` | `CardProperty.java:247-256` | Card's controller equals controller of `host.attached` | Verified |
| `OwnedBy EnchantedController` | `CardProperty.java:300-307`, `PlayerProperty.java:251-255` | Card's owner equals controller of `host.attached` | Verified |
| `blockingTriggeredAttacker` | `CardProperty.java:1561-1580` | Card is currently blocking `ctx.event.card` | Verified |
| `attackingYou` | `CardProperty.java:1503` | Card is currently attacking `me` (or `me`'s planeswalker) | Verified |
| `NotDefinedTargeted` | `CardProperty.java:2049-2053` | Card is not in targeted cards (current or parent SA) | Verified |
| `NotDefinedTriggeredCard` | `CardProperty.java:2049-2053` | Card is not `ctx.event.card` | Verified |
| `NotDefinedTriggeredTarget` | `CardProperty.java:2049-2053` | Card is not `ctx.event.victim` | Verified |
| `ControlledBy TargetedController` | `CardProperty.java:308-315` | Card's controller equals targeted card's controller | Verified |
| `OwnedBy TargetedController` | `CardProperty.java:300-307` | Card's owner equals targeted card's controller | Verified |
| `OwnedBy TargetedPlayer` / `TargetedPlayerOwn` | `CardProperty.java:296-307` | Card's owner equals targeted player | Verified |
| `OwnedBy TriggeredAttackingPlayer` | `CardProperty.java:300-307` | Card's owner equals `ctx.event.player` on attack trigger | Verified |
| `AttachedTo Creature` | `CardProperty.java:440-452` | Card is attached to a creature now | Verified |
| `AttachedTo Creature.EnchantedBy` / `EquippedBy` | `CardProperty.java:440-452` | Card is attached to the creature `host` is attached to now | **Corrected**: added `host.attached.creature` check |
| `AttachedTo Player` | `CardProperty.java:440-452` | Card is attached to any player now | Verified |
| `AttachedTo Player.EnchantedBy` | `CardProperty.java:440-452` | Card is attached to `host.attachedPlayer` now | Verified |
| `MonoColor` | `CardStateProperty.java:55-56` | Card has exactly one color | Verified |
| `AllColors` | `CardStateProperty.java:53-54` | Card has all 5 colors (`(colors & 31) === 31`) | Verified |
| `ColorlessSource` | `CardStateProperty.java:19-38` | Card is colorless (`(colors & 31) === 0`) | Verified |
| `sharesNameWith TriggeredCard` | `CardProperty.java:852-861` | Card shares name with `ctx.event.card` | Verified |
| `sharesNameWith Imprinted` | `CardProperty.java:862-865` | Card shares name with a card imprinted on `host` | Verified |
| `sharesNameWith Targeted` | `CardProperty.java:862-865` | Card shares name with targeted card | Verified |
| `sharesNameWith NonToken` | `CardProperty.java:849-851` | Shares name with a nontoken permanent on the battlefield | Verified |
| `sharesNameWith Graveyard` | `CardProperty.java:825-826` | Shares name with a card in any graveyard | Verified |
| `CanEnchantSource` | `CardProperty.java:493-505` | Candidate Aura can legally attach to `host` | **Corrected**: required `c.is("Aura")` so Equipment `Attach` rules cannot match |
| `CrewedThisTurn` | `CardProperty.java:1808-1809` | Candidate creature crewed `host` this turn (`host.crewedByThisTurn.has(c)`) | **Corrected**: replaced global `c.crewedThisTurn` boolean with per-vehicle set cleared at cleanup/start of turn |
| `CrewedBySourceThisTurn` | `CardProperty.java:1810-1811` | Candidate Vehicle was crewed by `host` this turn (`c.crewedByThisTurn.has(host)`) | **Added**: moved out of `UNSUPPORTED_FILTER_KEYS` |
| `SaddledThisTurn` | `CardProperty.java:1840-1841` | Candidate creature saddled `host` this turn (`host.saddledByThisTurn.has(c)`) | **Corrected**: previously returned `c.saddled` (the mount's own `IsSaddled` state); now tracks per-mount `saddledByThisTurn` set |
| `tokenCreated` | `CardProperty.java:1339-1346` | Token permanent not created by copying a permanent spell (`c.token && !c.castFrom`) | **Corrected**: added `!c.castFrom` exclusion for copied permanent spells |
| `sharesCreatureTypeWith` / `... TriggeredCard` | `CardProperty.java:711-744` | Shares a creature subtype with `localHost` or `ctx.event.card` (including Changeling) | Verified |
| `ChosenCardStrict` | `CardProperty.java:101-109` | Card in `host.chosenCards` with timestamp identity (`move()` creates new `Card` per zone change) | Verified |
| `NoAbilities` | `CardProperty.java:1878-1881`, `Card.java:3428-3458` | Card currently has no rules or keywords (`!c.rules.length && !c.keys.length`) | Verified (caveat: basic land intrinsic mana abilities) |
| `TopGraveyard` / `BottomGraveyard` / `TopGraveyardCreature` | `CardProperty.java:580-608` | Most recent / oldest card (or creature) in owner's graveyard | Verified |
| `IsNotChosenType` | `CardStateProperty.java:98-99` | Card does not have `host.chosen` type | Verified |
| `IsRingbearer` | `CardProperty.java:158-161` | Card is its controller's ring-bearer now | Verified |
| `withCycling` / `withTypeCycling` | `CardProperty.java:1017-1024` | Has `Cycling` vs `TypeCycling` unhidden keyword | **Corrected**: separated `c.has("Cycling")` from `c.has("TypeCycling")` instead of sharing `!!c.def.cycle` |
| `Transformed` | `CardProperty.java:142-145`, `Card.java:1156-1161` | Transforming DFC currently on its back face | **Corrected**: changed to `!!c.front?.transform && c.def === c.front.transform` so modal DFC back faces do not match |
| `DoubleFaced` | `CardProperty.java:126-129` | Card has a transform or modal back face | Verified |
| `DiscardedThisTurn` | `CardProperty.java:983-989` | Card entered current zone via discard this turn | Verified |
| `powerLTtoughness` | `CardProperty.java:1388-1391` | Current net power `<` current net toughness | Verified |
| `basePower<OP><N>` / `baseToughness<OP><N>` | `CardProperty.java:1432-1441`, `Card.java:4469-4477` | Base P/T after layer 7a/7b (before +X/+Y buffs & counters) | **Corrected**: generalized beyond `EQ1` and switched from static `c.def.power` to layer-7b `c.basePower`/`c.baseToughness` |
| `Damaged` | `CardProperty.java:1125-1135` | Candidate dealt damage to `host` this turn (`localHost.damagedBy.has(c)`, preserving dies LKI) | **Corrected**: previously checked `c.damage > 0` (wrong direction) |
| `ThisTurnCast` | `CardProperty.java:930-936`, `CardUtil.java:128-130` | Card was cast this turn (by physical card identity across Stack -> Battlefield) | **Corrected**: matched `x.physical === c.physical` because `move()` allocates a new `Card` on zone transfer |
| `withVigilance` | `CardProperty.java:1017-1024` | Card has `Vigilance` keyword | Verified |
| `IsMonstrous` | `CardProperty.java:1820-1823` | Card is monstrous (`c.monstrous`) | **Corrected**: removed dead lowercase `isMonstrous` (0 Forge scripts) |
| `named<Name>` | `CardProperty.java:61-67` | Card name equals `<Name>` (`;` -> `,`, `_` -> space) | Verified |

## Marked unsupported in `src/sim/compile.ts`

To make the partial-card count honest rather than silently ignoring script semantics, `compile.ts` now reports as `missing`:

- **41 unimplemented filter keys** in `UNSUPPORTED_FILTER_KEYS`: `BorderColorSilver`, `BorderColorBlack`, `BorderColorWhite`, `Above`, `DirectlyAbove`, `PairedWith`, `foretold`, `suspended`, `withFlashback`, `withFreerunning`, `EquippedByEnchanted`, `Chosen`, `Remembered`, `RememberedPlayerOwn`, `Triggered`, `TriggeredDefendingPlayer`, `Defined`, `SharesColorWith`, `SharesColorWith MostProminentColor`, `canProduceManaColor Colorless`, `ControllerControlsIsland`, `ControllerControlsMoreLand`, `DrawnThisTurn`, `EnteredSinceYourLastTurn`, `ThisTurnEnteredYourHand`, `CostsPhyrexianMana`, `SecondSpellCastThisTurn`, `CanEnchantEquippedBy`, `NotDefinedReplacedSimultaneousETB`, `NotDefinedOriginalHost`, `ExiledWith`, `Sacrificed`, `greatestCMC_Artifact`, `attacking RememberedPlayer`, `EnchantedPlayerCtr`, `Kicked`, `ClassLevelUp`, `Equip`, `Disturb`, `PowerUp`, `Ability`.
- **Filters embedded inside numeric `Amount` expressions** (`Count$Valid ...`, etc.) and non-ability remainder terms on `RestrictValid`.
- **Unread parameters removed from allowlists**: `AnyNumber` on `Phases`, `Natural` on `RollDice`, and `TapperController` on `TapAll`.

## Before / after validation (`CARD_USE=forge`)

### Four-player Commander pods (100 games/pod)

| Set | Build | Deck gap | True RMS | Corr | Pod log loss | `podcal` raw vs 25% [95% CI] | `podcal` diff vs v5 [95% CI] | Brier | Fav | Completed | Speed |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `pod-dev` (200 pods) | `usage5` (`07c2dd1`) | **8.01** | **3.23** | 0.68 | 1.3383 | `-0.0448 [-0.1207,+0.0374]` | — | 0.7123 | 43% | 19,986 / 20,000 | 16.71 ms/g |
| `pod-dev` (200 pods) | `silent6` (`64f6a20`) | 8.17 | 3.54 | 0.68 | **1.3331** | `-0.0504` | `-0.0056 [-0.0257,+0.0149]` | 0.7110 | 42% | 19,978 / 20,000 | 16.19 ms/g |
| `pod-dev` (200 pods) | `silent6b` (`ba40ad4`) | 8.14 | 3.51 | 0.68 | **1.3331** | **`-0.0503 [-0.1285,+0.0321]`** | `-0.0055 [-0.0268,+0.0162]` | **0.7103** | 42% | 19,978 / 20,000 | 17.88 ms/g |
| `pod-holdout2` (240 pods) | `usage5` (`07c2dd1`) | **7.03** | **5.14** | **0.73** | **1.2868** | `-0.0985 [-0.1607,-0.0356]` | — | **0.7038** | 42% | 23,997 / 24,000 | 16.21 ms/g |
| `pod-holdout2` (240 pods) | `silent6` (`64f6a20`) | 7.75 | 5.66 | 0.70 | 1.2886 | `-0.0971` | `+0.0014 [-0.0204,+0.0224]` | 0.7054 | 41% | 23,997 / 24,000 | 15.39 ms/g |
| `pod-holdout2` (240 pods) | `silent6b` (`ba40ad4`) | 7.28 | **5.14** | **0.73** | **1.2868** | **`-0.0987 [-0.1591,-0.0396]`** | `-0.0002 [-0.0165,+0.0163]` | 0.7049 | 41% | 23,997 / 24,000 | 17.05 ms/g |

At shrinkage weight 0.6 in `podcal.py`: `pod-dev` improved from `1.3200` to `1.3167` (`-0.0033 [-0.0137,+0.0076]`); `pod-holdout2` moved from `1.2967` to `1.2984` (`+0.0017 [-0.0075,+0.0107]`). On `pod-dev`, average damage dealt by turn 10 moved closer to Java (`24.10 -> 25.31` vs Java `25.80`) and first elimination moved from `9.40 -> 9.35` (Java `9.32`).

Why `silent6b` recovered `pod-holdout2` from `silent6` (`7.75 -> 7.28` deck gap, `5.66 -> 5.14` true RMS, `0.70 -> 0.73` corr): `silent6` had two genuine Forge-source omissions (`OppNonRememberedController` missing for optional-sacrifice life loss, and missing `AiController.checkETBEffectsPreparedCard` -> `ChooseCardAi("Clone")` preflight on ETB replacement chains) plus the per-mode `Optional Discard` and `CardProperty` filter bugs fixed in `78f3b7c..ba40ad4`.

### One-on-one duel sets, coverage, and stress

| Set | Metric | Version 5 (`07c2dd1`) | Version 6 (`ba40ad4`) |
| --- | --- | ---: | ---: |
| `engine-wide` (9,000 duels) | Decided / Deck MAE / Matchup MAE / Speed | 8,990 / 5.25 pp / 11.51 pp / 4.02 ms/g | 8,994 / 5.28 pp / **11.37 pp** / 4.22 ms/g |
| `engine-compare` (4,600 duels) | Decided / Deck MAE (ex-Red Rush) / Pair MAE / Speed | 4,599 / 4.97 pp / 12.11 pp / 2.84 ms/g | 4,599 / **4.94 pp** / **11.94 pp** / 3.11 ms/g |
| `pod-dev` coverage | full / partial / none | 2,607 / 663 / 3 | **2,618** / 652 / 3 |
| `pod-holdout2` coverage | full / partial / none | 2,049 / 621 / 1 | 2,046 / 625 / **0** |
| `engine-wide` coverage | full / partial / none | 1,955 / 562 / 3 | **1,969** / 548 / 3 |
| `engine-compare` coverage | full / partial / none | 669 / 107 / 0 | 666 / 110 / 0 |
| Stress 2-seat (3,000, seed `20270105`) | Completed / Crashes / Limits / Speed | 3,000 / 0 / 0 | 3,000 / **0** / **0** / 6.71 ms/g |
| Stress 4-seat (3,000, seed `20270105`) | Completed / Crashes / Limits / Speed | 2,998 / 0 / 2 | 2,999 / **0** / **1** (`limit objects` at `21457955`) / 26.34 ms/g |

Note on timing: `silent6b` ran two concurrent workers (`pod-dev` alongside `pod-holdout2`), adding ~1 ms/game of contention compared to solo `silent6` (`16.19` and `15.39 ms/game`, both faster than `usage5`'s `16.71` and `16.21 ms/game`).

## Honest assessment and open caveats

- **Four-player Commander win-rate accuracy did not meaningfully improve over version 5.** Log loss shifted by `-0.0055 [-0.0268,+0.0162]` on `pod-dev` and `-0.0002 [-0.0165,+0.0163]` on `pod-holdout2` (well inside bootstrap noise), while deck gap rose slightly (`+0.13` and `+0.25` pp). One-on-one matchup MAE improved slightly on both duel sets (`-0.14` and `-0.17` pp), and the main gain of simulator 6 is eliminating all 1,171 silent full-script misses (`fullFlagged: 1,171 -> 0`) while keeping stability, speed, and parity intact.
- **`pod-dev` object limits increased from 13 to 19 (out of 20,000 games)**, with `limit work` rising from 1 to 3. The extra object limits come from decks that now repeatedly activate `tapXType` token/ability loops in long games. No crashes occurred anywhere, and 4-seat stress limits fell from 2 to 1.
- **Minor semantic approximations that remain**:
  - `EffectSource` matches `c === host` without checking an `isImmutable()` flag (safe on Command-zone `Effect` entries, which are the only Forge scripts that use it).
  - `NoAbilities` checks `!c.rules.length && !c.keys.length`; basic lands have synthesized mana rules in `compile.ts`, so a land animated into a creature without losing abilities will still be treated as having abilities (matching Magic rules).
  - `DefenderCtrl` falls back to `ctx.event?.defendingPlayer ?? ctx.event?.card?.attacking` when `host` itself is neither attacking nor attached to an attacker, which is slightly more permissive than Forge's `combat.getDefendingPlayerRelatedTo(source)` on non-attacking static hosts during combat.
  - Forge 2.0.14 AI quirks ported under `CARD_USE=forge` (`Graft` declining without `AIGraftPreference`; `ChooseCardAi("Clone")` declining `The Mimeoplasm` at cast time) match Java Forge 2.0.14 rather than optimal human play; under `CARD_USE=all`, both mechanics resolve normally.
