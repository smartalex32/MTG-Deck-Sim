// Forge 2.0.14 script conventions, Card-Forge contributors (GPL-3.0).
// Compile once. The interpreter sees data only, including resolved SVar edges.
import { costSize, parseCost, type Cost } from "../game/mana.ts";

export const bits: Record<string, number> = {
  W: 1,
  U: 2,
  B: 4,
  R: 8,
  G: 16,
  C: 32,
};
const basics: Record<string, number> = {
  Plains: 1,
  Island: 2,
  Swamp: 4,
  Mountain: 8,
  Forest: 16,
};
export const CORE_TYPE_BIT: Record<string, number> = {
  Creature: 1,
  Land: 2,
  Artifact: 4,
  Enchantment: 8,
  Planeswalker: 16,
  Instant: 32,
  Sorcery: 64,
  Legendary: 128,
  Basic: 256,
  Aura: 512,
  Equipment: 1024,
  Battle: 2048,
};
export function typeMask(types: string[]): number {
  let mask = 0;
  for (let i = 0; i < types.length; i++) mask |= CORE_TYPE_BIT[types[i]] ?? 0;
  return mask;
}
const TERM_COLOR_MASK: Record<string, number> = {
  White: 1,
  WhiteSource: 1,
  Blue: 2,
  BlueSource: 2,
  Black: 4,
  BlackSource: 4,
  Red: 8,
  RedSource: 8,
  Green: 16,
  GreenSource: 16,
};
const UNSUPPORTED_FILTER_KEYS = new Set([
  "BorderColorSilver",
  "BorderColorBlack",
  "BorderColorWhite",
  "Above",
  "DirectlyAbove",
  "PairedWith",
  "foretold",
  "suspended",
  "withFlashback",
  "withFreerunning",
  "EquippedByEnchanted",
  "Chosen",
  "Remembered",
  "RememberedPlayerOwn",
  "Triggered",
  "TriggeredDefendingPlayer",
  "Defined",
  "SharesColorWith",
  "SharesColorWith MostProminentColor",
  "canProduceManaColor Colorless",
  "ControllerControlsIsland",
  "ControllerControlsMoreLand",
  "DrawnThisTurn",
  "EnteredSinceYourLastTurn",
  "ThisTurnEnteredYourHand",
  "CostsPhyrexianMana",
  "SecondSpellCastThisTurn",
  "CanEnchantEquippedBy",
  "NotDefinedReplacedSimultaneousETB",
  "NotDefinedOriginalHost",
  "ExiledWith",
  "Sacrificed",
  "greatestCMC_Artifact",
  "attacking RememberedPlayer",
  "EnchantedPlayerCtr",
  "Kicked",
  "ClassLevelUp",
  "Equip",
  "Disturb",
  "PowerUp",
  "Ability",
]);
const SPECIAL_FILTER_KEYS = new Set([
  "EnchantedBy Aura.YouCtrl",
  "EnchantedBy Aura.Other",
  "AttachedTo Creature",
  "AttachedTo Creature.EnchantedBy",
  "AttachedTo Creature.EquippedBy",
  "AttachedTo Player",
  "AttachedTo Player.EnchantedBy",
  "Targeted",
  "TargetedCard",
  "blockingTriggeredAttacker",
  "NotDefinedTargeted",
  "NotDefinedTriggeredCard",
  "NotDefinedTriggeredTarget",
  "attackingYou",
  "ControlledBy TargetedController",
  "OwnedBy TargetedPlayer",
  "OwnedBy TargetedController",
  "OwnedBy EnchantedController",
  "OwnedBy TriggeredAttackingPlayer",
  "TargetedPlayerOwn",
  "EnchantedControllerCtrl",
  "MonoColor",
  "sharesNameWith TriggeredCard",
  "sharesNameWith Imprinted",
  "sharesNameWith Targeted",
  "sharesNameWith NonToken",
  "sharesNameWith Graveyard",
  "CanEnchantSource",
  "CrewedThisTurn",
  "CrewedBySourceThisTurn",
  "SaddledThisTurn",
  "tokenCreated",
  "sharesCreatureTypeWith",
  "sharesCreatureTypeWith TriggeredCard",
  "ChosenCardStrict",
  "NoAbilities",
  "TopGraveyardCreature",
  "TopGraveyard",
  "BottomGraveyard",
  "IsNotChosenType",
  "IsRingbearer",
  "withCycling",
  "withTypeCycling",
  "Transformed",
  "DiscardedThisTurn",
  "powerLTtoughness",
  "Damaged",
  "AllColors",
  "ColorlessSource",
  "DoubleFaced",
  "ThisTurnCast",
  "withVigilance",
  "ActivePlayerCtrl",
  "DefenderCtrl",
  "DefenderCtrlForRemembered",
  "DefendingPlayerCtrl",
  "EffectSource",
  "EnchantedPlayerCtrl",
  "EnchantedPlayerOwn",
  "RememberedPlayerCtrl",
  "wasCast",
  "wasCastByYou",
  "wasCastFromHand",
  "wasCastFromYourHand",
  "wasCastFromGraveyard",
  "wasCastFromCommand",
  "wasCastFromLibrary",
  "hasABasicLandType",
  "hasXCost",
  "greatestPower",
  "cmcM20",
  "cmcM21",
  "sharesCardTypeWith TriggeredCard",
  "ControlledBy TriggeredDefendingPlayer",
  "ControlledBy TriggeredTarget",
  "ControlledBy TriggeredActivator",
  "wasCastFromYourHandByYou",
  "wasCastFromYourGraveyard",
  "MayPlaySource",
  "CastSa Spell.MayPlaySource",
  "ThisTurnEnteredFrom_Battlefield",
  "ThisTurnEnteredFrom_Graveyard",
  "ThisTurnEnteredFrom_Exile",
  "ThisTurnEnteredFrom_Hand",
  "ThisTurnEnteredFrom_Library",
  "ThisTurnEnteredFrom_Command",
  "sharesCreatureTypeWith Commander",
  "TriggeredAttacker",
  "sharesCreatureTypeWith TriggeredAttacker",
  "IsGoaded",
  "IsMonstrous",
  "kicked",
  "TopLibrary",
  "inZoneStack",
  "TriggeredCards",
  "enchanted",
  "equipped",
  "modified",
  "faceDown",
  "turnedFaceUpThisTurn",
  "withoutDecayed",
  "ThisTurnEntered",
  "Outlaw",
  "Historic",
  "AdventureCard",
  "Any",
  "HasCounters",
  "withDevoid",
  "inZoneGraveyard",
  "attackedThisTurn",
  "wasCastFromExile",
  "TargetedPlayerCtrl",
  "targetedBy",
  "withDefender",
  "IsCommander",
  "ExiledWithSource",
  "YourGraveyard",
  "OppGraveyard",
  "IsRemembered",
  "IsTriggerRemembered",
  "DamagedBy",
  "IsImprinted",
  "IsSuspected",
  "IsSaddled",
  "IsChosenCard",
  "ChosenCard",
  "ChosenPlayerCtrl",
  "ChosenCtrl",
  "ChosenPlayerOwn",
  "ChosenOwn",
  "ExiledWithSourceLKI",
  "Attached",
  "ChosenColor",
  "attacking",
  "blocking",
  "withoutFlying",
  "withFlying",
  "Colorless",
  "MultiColor",
]);
export type Filter = {
  key: string;
  not: boolean;
  tk?: number;
  cm?: number;
  op?: string;
  value?: number;
  counter?: string;
  threshold?: Amount;
}[][];
export type Amount =
  | number
  | {
      kind: string;
      arg: string;
      filter?: Filter;
      zone?: string;
      from?: string;
      mask?: number;
      op?: string;
      by?: Amount;
      base?: Amount;
      value?: number;
      yes?: number;
      otherwise?: number;
    };
export interface Price {
  mana: Cost;
  x: number;
  tap: boolean;
  sac: boolean;
  loyalty: number;
  discardSelf?: boolean;
  discardHand?: boolean;
  exile?: { count: number; filter: Filter; hand: boolean };
  discard?: { count: number; filter: Filter };
  tapOthers?: { count: number; filter: Filter };
  returnSelf?: boolean;
  returnPerm?: { count: number; filter: Filter };
  exileSelf?: boolean;
  exilePerm?: { count: number; filter: Filter };
  counter?: { name: string; delta: number };
  removeAnyCounter?: {
    count: number;
    name?: string;
    filter?: Filter;
    self?: boolean;
  };
  crew?: number;
  isSaddle?: boolean;
  isLoyalty: boolean;
  sacrifice?: { count: number; filter: Filter };
  life: number;
  lifeX?: boolean;
  lifeCMC?: boolean;
  energy?: number;
  invalid: boolean;
  noCost: boolean;
}
export interface Rule {
  kind: string;
  op: string;
  level: number;
  args: Record<string, string>;
  price: Price;
  filters: Record<string, Filter>;
  nums: Record<string, Amount>;
  lists: Record<string, string[]>;
  produce: number[];
  next?: Rule;
  yes?: Rule;
  no?: Rule;
  run?: Rule;
  staticEffect?: Rule;
  grants?: Rule[];
  whenSpent?: Rule;

  unlessExile?: number;
  unlessMana?: Rule;
  unlessPrice?: Price;
  manualMana?: boolean;
  attackHint?: boolean;
  statics?: Rule[];
  results?: number[];
  choices: Rule[];
  rolls: { lo: number; hi: number; run: Rule }[];
  blocked: boolean;
  layerMask?: number;
  miracle?: Price | number;
  selfOnly?: boolean;
  attachedOnly?: boolean;
  youCtrlOnly?: boolean;
  hasCondition?: boolean;
  comparisons: Record<string, [string, number]>;
}
export interface Script {
  creatureTypes?: Set<string>;
  removedFromAI: boolean;
  curseAura?: boolean;
  printedName?: string;
  name: string;
  transform?: Script;
  dredge?: number;
  overload?: { price: Price; rule: Rule };
  landFace?: Script;
  otherFace?: Script;
  mode?: string;
  flashback?: Price;
  entwine?: Price;
  kicker?: Price;
  evoke?: Price;
  offspring?: Price;
  buyback?: Price;
  dash?: Price;
  moreThanMeets?: Price;
  spectacle?: Price;
  surge?: Price;
  warp?: Price;
  openingHand?: Rule;
  webSlinging?: Price;
  miracle?: Price;
  madness?: Price;
  mayhem?: Price;
  echo?: Price;
  cumulativeUpkeep?: Price;
  altAdditional?: [Price, Price];
  toxic?: number;
  partner?: string;
  hideaway?: number;
  cycle?: Rule;
  wards?: Rule[];
  morph?: Rule;
  faceDown?: Script;
  unearth?: Rule;
  protection?: Filter[];
  chapters?: (Rule | undefined)[];
  landwalk?: Filter[];
  affinity?: Filter[];
  types: string[];
  keywords: string[];
  power: number;
  toughness: number;
  colors: number;
  cost: Price;
  mv: number;
  loyalty: number;
  main1?: string;
  buffedBy?: Filter;
  combatEffect?: boolean;
  forceAttack?: boolean;
  priority: number;
  basicMana: number;
  baseTypeMask: number;
  needsLand: boolean;
  needsToPlay?: Filter | "WillAttack";
  needsToPlayVar?: { left: Amount; op: string; right: Amount };
  needsToPlayKicked?: Filter | "WillAttack";
  needsToPlayKickedVar?: { left: Amount; op: string; right: Amount };
  rules: Rule[];
  layerStatics?: Rule[];
  hasGraveyardStatic?: boolean;
  hasTriggers?: boolean;
  hasCostMod?: boolean;
  hasStackStatic?: boolean;
  hasCantBeActivated?: boolean;
  hasMayPlay?: boolean;
  hasMana?: boolean;
  hasTapsForMana?: boolean;
  hasSacMana?: boolean;
  hasUntapReplace?: boolean;
  zoneTriggers?: string[];
  missing: string[];
  blocks: string[];
  tokens: string[];
}
const supported = new Set<string>();
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
for (const [family, names] of Object.entries({
  fx: "MoveCounter Radiation Vote AlterAttribute Incubate ChooseCard ChoosePlayer ReplaceCounter Fog WinsGame LosesGame Amass Discover Airbend Earthbend RingTemptsYou ChangeTargets RearrangeTopOfLibrary Shuffle Phases RemoveCounter TapOrUntap AnimateAll Connive Manifest Clone Goad GenericChoice MultiplyCounter Play PeekAndReveal Reveal TwoPiles ChooseColor Branch ReplaceToken SetState Fight PreventDamage Animate Investigate Regenerate DigUntil DelayedTrigger ImmediateTrigger RepeatEach CopySpellAbility Explore Effect Mana ManaReflected Draw GainLife LoseLife Token Pump PumpAll Tap TapAll Untap UntapAll PutCounter PutCounterAll Destroy DestroyAll ChangeZone ChangeZoneAll Sacrifice SacrificeAll DealDamage DamageAll Mill Discard Dig Scry Surveil Cleanup Attach Level RollDice CopyPermanent TakeInitiative Venture AddPhase GainControl ChooseType Proliferate BecomeMonarch Counter Charm Repeat StoreSVar ReplaceEffect",
  on: "BecomeMonstrous Evolved DamageAll MilledAll LastTimeCounterRemoved Explores Scry RingTemptsYou CommitCrime AbilityCast DiscardedAll TapsForMana LifeLost TokenCreated TokenCreatedOnce DamageDealtOnce Transformed SpellCastOrCopy Discarded CounterAddedOnce TurnFaceUp Sacrificed BecomesTarget DamageDoneOnce AttackerBlocked Cycled Blocks Taps LandPlayed ChangesZoneAll ChangesZone Attacks AttackersDeclared AttackersDeclaredOneTarget SpellCast DamageDone Phase LifeGained Drawn RolledDie RolledDieOnce ClassLevelGained RoomEntered DungeonCompleted",
  static:
    "GainLifeRadiation CantTarget CantChangeLife UntapOtherPlayer CantAttackUnless AlternativeCost Panharmonicon CantBlock CantAttack CantAttack,CantBlock CantBlockBy Continuous ReduceCost RaiseCost CastWithFlash CantBeCast CantBeActivated CantPlayLand CombatDamageToughness CanAttackDefender",
  replace:
    "AddCounter CreateToken Moved RollDice BeginPhase Counter DamageDone Untap GainLife Draw",
  enter: "PutCounter Tap Untap Animate Clone Riot",
  kw: "Graft Encore Backup Miracle Vanishing Melee Saddle Casualty Modular Fabricate Soulshift Undying Companion Bushido Evolve Delve Dash Rebound MayEffectFromOpeningHand Station Storied Extort Riot Buyback Spectacle Surge Storm Infect Toxic Firebending Offspring Warp Web-slinging Mayhem Madness Echo AlternateAdditionalCost Overload Dredge Hideaway Evoke Kicker Multikicker Wither Persist Decayed Improvise Ascend Horsemanship Disguise Morph Megamorph Ward Protection Exalted Unearth Fear Intimidate Landwalk Cycling TypeCycling Flashback Entwine Chapter Convoke Affinity Crew Cascade Prowess Devoid Flying Vigilance Lifelink Trample Haste Menace Reach Deathtouch Indestructible Defender Hexproof Shroud Flash Equip Enchant Class ETBReplacement etbCounter Myriad Mobilize Partner",
  count:
    "ValidExile HighestValid HighestLifeTotal LowestLifeTotal HasPropertyIsCorrupted YouDrewThisTurn HasPropertyLostLifeThisTurn LifeOppsLostThisTurn CardsDiscardedThisTurn LifeLostThisTurn LandsPlayed DamageThisTurn DamageToOppsThisTurn OpponentsAttackedThisCombat OpponentsAttackedThisTurn HasPropertyBeenAttackedThisCombat HasPropertyActive SacrificedThisTurn ScryNum GreatestCardPower GreatestCardManaCost CounterNum CastTotalManaSpent ResolvedThisTurn Party Morbid wasCastFromYourHandByYou CardManaCostLKI ReplaceCount CardsInHand Domain Devotion DevotionDual TimesKicked Kicked IfCastInOwnMainPhase ThisTurnEntered Valid ValidHand ValidGraveyard ThisTurnCast CardNumColors YourCountersExperience TotalCommanderCastFromCommandZone CardManaCost UrzaLands xPaid CardPower CardToughness YourLifeTotal CardCounters DamageAmount LifeAmount LifeYouGainedThisTurn Amount AttackersDeclared YourStartingLife",
}))
  for (const name of words(names)) supported.add(family + " " + name);
for (const kw of [
  "HIDDEN This card doesn't untap during your next untap step.",
  "HIDDEN CARDNAME can't block.",
  "HIDDEN CARDNAME can't attack.",
  "Living Weapon",
  "Living metal",
  "More Than Meets the Eye",
  "Double Strike",
  "First Strike",
  "Choose a Background",
  "Doctor's companion",
  "Cumulative upkeep",
  "Split second",
  "Umbra armor",
  "Protection from everything",
  "Protection from each color",
  "Protection from white",
  "Protection from black",
  "Protection from red",
  "Protection from green",
  "Protection from blue",
])
  supported.add("kw " + kw);
const supportedCounters = new Set(
  words(
    "P1P1 M1M1 P1P0 P0P1 P1P2 P2P2 M1M0 M0M1 M2M2 Experience LOYALTY LORE BURDEN CHARGE STUN SHIELD FINALITY ENERGY POISON RAD AGE TIME OIL QUEST SPORE STORAGE DEPLETION VERSE KI BRICK BLOOD STUDY DIVINITY DOOM GOLD FEATHER PAGE SOUL WISH SLIME LUCK NET BLAZE HOPE BOUNTY FATE GEM ICE LEVEL OMEN PLOT PREY SILVER SLEEP SOOT SPARK STRIFE TASK TIDE TOWER TRAINING TREASURE VALOR VELOCITY VOID VOW VOYAGE WAGE WIND Flying Vigilance Deathtouch Haste Lifelink Trample Reach Indestructible Menace Hexproof Shadow Decayed Defender",
  ),
);
supportedCounters.add("First Strike");
supportedCounters.add("Double Strike");
export function normalizeCounter(name: string): string {
  if (supportedCounters.has(name)) return name;
  const upper = name.toUpperCase();
  if (supportedCounters.has(upper)) return upper;
  return name;
}
const knownFields = new Set(
  words(`
CostDesc PrecostDesc ValidDescription ValidTgtsDesc ValidCardsDesc ChoiceTitle Ultimate NoRegen AB DB SP Cost Mode Event Planeswalker Populate NumCopies ValidActivatingPlayer ResolvedLimit ActivationLimit Attacked Attacking DefinedPlayer IsCurse TargetType ValidPlayers RememberMilled ShareLandType DamageSource ConditionDefined Execute ReplaceWith SubAbility TriggerZones ActiveZones EffectZone TriggerDescription Description SpellDescription StackDescription AILogic TgtPrompt ChangeTypeDesc Secondary Optional OptionalDecider Mandatory Hidden Reveal Shuffle ShuffleNonMandatory NoLooking SelectPrompt CombatDamage ValidPlayer ValidActivatingPlayer Origin Destination ValidCard ValidCards ValidAttacker ValidBlocker SacValid ValidSource ValidTarget ValidTgts Affected ChangeType ChangeValid IsPresent ConditionPresent Valid Type Activator Defined Produced ReflectProperty ColorOrType ReplacementResult ETB Tapped TokenTapped TokenAttacking TokenOwner TokenScript AtEOT AddKeyword RemoveKeyword AddType RemoveType KW Phase ValidResult ClassLevel CounterType CharacteristicDefining SetMaxHandSize FirstAttack Alone ExtraPhase AfterPhase FollowedBy ResultSVar ResultSubAbilities IgnoreLower Choices ConditionCompare ConditionSVarCompare SVarCompare PresentCompare SorcerySpeed RememberChanged RememberLKI ClearRemembered DestinationZone DestinationZone2 RestRandomOrder NonLegendary RepeatCheckSVar RepeatSVarCompare RepeatSubAbility RepeatOptional SVar Expression VarName VarValue UnlessCost UnlessPayer`),
);
const definitions = new Set(
  words(
    "OppNonRememberedController Player.EnchantedBy EnchantedPlayer TriggeredTargets ChosenCard ChosenCards ChosenPlayer ChosenCardController ChosenCardOwner Imprinted ImprintedController ImprintedOwner ThisTargetedCard ThisTargetedPlayer ReplacedPlayer Parent Player.IsRemembered TriggeredSourceLKICopy TriggeredTargetLKICopy TargetedAndYou TriggeredActivator DefendingPlayer TriggeredDefender TriggeredAttackedTarget AttackingPlayer TriggeredAttackingPlayer TriggeredDefendingPlayer Player.Other DelayTriggerRemembered RememberedController Sacrificed ExiledWith DelayTriggerRememberedLKI RememberedLKI TriggeredSpellAbility Enchanted Equipped Attached Self You Player Player.Opponent Opponent Opponent.IsCorrupted Player.Opponent+IsCorrupted Targeted ParentTarget TargetedController TargetedOwner TriggeredPlayer TriggeredTarget TriggeredCardController TriggeredSourceController TriggeredCardLKICopy TriggeredAttackerLKICopy TriggeredCard TriggeredNewCardLKICopy Remembered ReplacedCard TopOfLibrary",
  ),
);
const fields = (s: string) => {
  const a: Record<string, string> = Object.create(null);
  for (const pair of s.split("|")) {
    const at = pair.indexOf("$");
    if (at > 0) a[pair.slice(0, at).trim()] = pair.slice(at + 1).trim();
  }
  return a;
};
export function filter(s: string): Filter {
  return s.split(",").map((part) =>
    part
      .trim()
      .replaceAll("CastSa Spell.MayPlaySource", "CastSaSpellMayPlaySource")
      // The qualifier describes the attached Aura, not its recipient.
      .replace(/EnchantedBy Aura\.(YouCtrl|Other)/g, "EnchantedBy Aura:$1")
      .replace(
        /AttachedTo (Creature|Player)\.(EnchantedBy|EquippedBy)/g,
        "AttachedTo $1:$2",
      )
      .split(/[.+]/)
      .map((rawKey) => {
        let key =
          rawKey === "CastSaSpellMayPlaySource"
            ? "CastSa Spell.MayPlaySource"
            : rawKey
                .replace("EnchantedBy Aura:", "EnchantedBy Aura.")
                .replace(
                  /AttachedTo (Creature|Player):(EnchantedBy|EquippedBy)/,
                  "AttachedTo $1.$2",
                );
        const not = key.startsWith("!") || /^non[A-Z]/.test(key);
        if (not) key = key.replace(/^!|^non/, "");
        const counters = key.match(/^counters_(GE|LE|EQ|GT|LT)(\d+)_(.+)$/);
        if (counters)
          return {
            key: "counters",
            not,
            tk: 19,
            op: counters[1],
            value: +counters[2],
            counter: normalizeCounter(counters[3]),
          };
        const m = key.match(
          /^(cmc|power|toughness|basePower|baseToughness)(GE|LE|EQ|GT|LT)(\d+)$/,
        );
        if (m) return { key: m[1], not, tk: 19, op: m[2], value: +m[3] };
        let tk = 18;
        let cm: number | undefined;
        switch (key) {
          case "Creature":
            tk = 1;
            break;
          case "YouCtrl":
          case "YourTeamCtrl":
            tk = 2;
            break;
          case "OppCtrl":
          case "YouDontCtrl":
            tk = 3;
            break;
          case "Other":
          case "StrictlyOther":
            tk = 4;
            break;
          case "Self":
          case "StrictlySelf":
            tk = 5;
            break;
          case "Card":
          case "SpellAbility":
            tk = 6;
            break;
          case "Permanent":
            tk = 7;
            break;
          case "tapped":
            tk = 8;
            break;
          case "untapped":
            tk = 9;
            break;
          case "token":
            tk = 10;
            break;
          case "EquippedBy":
          case "AttachedBy":
          case "EnchantedBy":
            tk = 11;
            break;
          case "ChosenType":
            tk = 12;
            break;
          case "inZoneBattlefield":
            tk = 14;
            break;
          case "YouOwn":
            tk = 15;
            break;
          case "OppOwn":
          case "YouDontOwn":
            tk = 16;
            break;
          case "Spell":
            tk = 17;
            break;
          default:
            if (key.startsWith("ChosenMode")) tk = 0;
            else if (key.startsWith("named") && key.length > 5) tk = 20;
            else if (TERM_COLOR_MASK[key]) {
              tk = 13;
              cm = TERM_COLOR_MASK[key];
            } else if (SPECIAL_FILTER_KEYS.has(key)) {
              tk = 20;
            } else if (CORE_TYPE_BIT[key]) {
              cm = CORE_TYPE_BIT[key];
            }
        }
        return cm !== undefined ? { key, not, tk, cm } : { key, not, tk };
      }),
  );
}
const filterKeys = words(
  "ValidAfterStack ValidCause ValidToken ValidAttackers ValidCard ValidCards ValidLKI ValidAttacker ValidBlocker SacValid ValidSource ValidTarget ValidTgts Affected ChangeType ChangeValid IsPresent ConditionPresent Valid ValidSA ValidSpell AllValid",
);
const numKeys = words(
  "Times PeekAmount BranchConditionSVar Amount NumCards NumDmg LifeAmount NumAtt NumDef AddPower AddToughness SetPower SetToughness ChangeNum TokenAmount TokenPower TokenToughness CounterNum DigNum ScryNum SurveilNum NumCycles Modifier Sides NumToMill CheckSVar ConditionCheckSVar MinCharmNum CharmNum NumTurns IgnoreLower NumCopies ClassLevel ActivationLimit ResolvedLimit Expression TargetMin TargetMax NumLimitEachTurn MinMana MayPlayLimit DividedAsYouChoose",
);
const listKeys = words(
  "KWChoice AddKWs ValidMode Origin Destination ExcludeDestination AddKeyword RemoveKeyword AddType RemoveType AddTypes AddKeywords PumpKeywords SetCreatureTypes KW Phase ValidResult TokenScript TriggerZones TargetType AffectedZone Phases ActivationPhases ConditionPhases",
);
const meta = words(
  "Name ManaCost Types PT Colors Oracle DeckHints DeckHas DeckNeeds AI Picture Text Loyalty HandSizeModifier LifeModifier SetInfo",
);
export function parseColorMask(s: string): number {
  let mask = 0;
  for (const raw of s.split(/\s*(?:,| & )\s*/)) {
    const c = raw.trim().toLowerCase();
    if (c === "white") mask |= 1;
    else if (c === "blue") mask |= 2;
    else if (c === "black") mask |= 4;
    else if (c === "red") mask |= 8;
    else if (c === "green") mask |= 16;
    else if (c === "all") mask |= 31;
    else if (c === "chosencolor") mask |= 128;
    else if (c === "colorless") continue;
    else return -1;
  }
  return mask;
}
const aiOnlySVars = new Set(
  words(
    "HasAttackEffect HasBlockEffect EquipMe EnchantMe AITapDown SacMe MustBeBlocked DestroyWhenDamaged DontEquip BuffedBy NonStackingEffect NonStackingAttachEffect RemAIDeck PlayMain1 AttachAILogic AttachAIValid AIRemoveDeck AIGraftPreference",
  ),
);
export function compile(text: string): Script {
  const alternate = text.match(/^ALTERNATE\s*\r?\n([\s\S]*)/m);
  const landFace =
    alternate &&
    /^AlternateMode:Modal\s*$/m.test(text) &&
    /^Types:.*\bLand\b/m.test(alternate[1])
      ? compile(alternate[1].split(/^ALTERNATE/m)[0])
      : undefined;
  const mode = text.match(/^AlternateMode:(.+)$/m)?.[1].trim();
  const transform =
    alternate && (mode === "DoubleFaced" || mode === "Flip")
      ? compile(alternate[1].split(/^ALTERNATE/m)[0])
      : undefined;
  const otherFace =
    alternate &&
    !landFace &&
    ["Adventure", "Split", "Modal"].includes(mode ?? "")
      ? compile(alternate[1].split(/^ALTERNATE/m)[0])
      : undefined;
  let cycle: Rule | undefined,
    chapters: Script["chapters"],
    flashback: Price | undefined,
    entwine: Price | undefined;
  const landwalk: Filter[] = [],
    affinity: Filter[] = [];
  const missing = new Set<string>(),
    blocks = new Set<string>(),
    tokens = new Set<string>();
  const vars: Record<string, string> = Object.create(null),
    data: Record<string, string> = Object.create(null);
  const roots: [string, string][] = [];
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (line.startsWith("ALTERNATE")) {
      const face = landFace ?? otherFace ?? transform;
      if (!face) missing.add("face alternate");
      else {
        for (const m of face.missing) missing.add(m);
        for (const id of face.tokens) tokens.add(id);
      }
      break;
    }
    if (!line.trim() || line.startsWith("#")) continue;
    const i = line.indexOf(":"),
      key = line.slice(0, i),
      v = line.slice(i + 1).trim();
    if (key === "Variant" && /^[^:]+:FlavorName:/.test(v)) continue;
    if (key === "SVar") {
      const j = v.indexOf(":");
      vars[v.slice(0, j)] = v.slice(j + 1);
    } else if (["A", "T", "S", "R", "K"].includes(key)) roots.push([key, v]);
    else if (meta.includes(key) || key === "AlternateMode") data[key] = v;
    else missing.add("field " + key);
  }
  function block(name: string) {
    blocks.add(name);
    if (!supported.has(name)) missing.add(name);
  }
  function price(s = ""): Price {
    let loyalty = 0,
      isLoyalty = false,
      discardSelf = false,
      discardHand = false,
      returnSelf = false,
      exileSelf = false,
      exile: Price["exile"],
      discard: Price["discard"],
      tapOthers: Price["tapOthers"],
      returnPerm: Price["returnPerm"],
      exilePerm: Price["exilePerm"],
      counter: Price["counter"],
      removeAnyCounter: Price["removeAnyCounter"],
      sacrifice: Price["sacrifice"];
    let tap = false,
      sac = false,
      life = 0,
      lifeX = false,
      lifeCMC = false,
      energy = 0,
      x = 0,
      invalid = false,
      mana = "";
    for (const w of words(
      s === "no cost"
        ? ""
        : s.replace(
            /(Sac|Discard|tapXType|ExileFromGrave|ExileFromHand|Exile|Return|PayLife)<([^/>]+)(?:\/([^/>]+))?(?:\/[^>]+)?>/g,
            (_, op, a, b) => (b ? `${op}<${a}/${b}>` : `${op}<${a}>`),
          ),
    )) {
      if (w === "T") tap = true;
      else if (w === "X") x++;
      else if (/^Sac<1\/CARDNAME(?:\/[^>]*)?>$/.test(w)) sac = true;
      else if (/^Return<1\/(CARDNAME|NICKNAME)>$/.test(w)) returnSelf = true;
      else if (/^Return<\d+\/[^>]+>$/.test(w)) {
        const [count, type] = w.slice(7, -1).split("/");
        returnPerm = {
          count: +count,
          filter: filter(type.replaceAll(";", ",")),
        };
      } else if (/^Exile<1\/(CARDNAME|NICKNAME)>$/.test(w)) exileSelf = true;
      else if (/^Exile<\d+\/[^>]+>$/.test(w)) {
        const [count, type] = w.slice(6, -1).split("/");
        exilePerm = {
          count: +count,
          filter: filter(type.replaceAll(";", ",")),
        };
      } else if (/^(Add|Sub)Counter<\d+\/LOYALTY>$/.test(w)) {
        isLoyalty = true;
        loyalty = (w.startsWith("Add") ? 1 : -1) * Number(w.match(/\d+/)![0]);
      } else if (/^(Add|Sub)Counter<\d+\/[^>]+>$/.test(w)) {
        const parts = w.slice(11, -1).split("/");
        const [n, rawName, rawValid] = parts;
        const name = normalizeCounter(rawName);
        if (!supportedCounters.has(name)) missing.add("counter " + rawName);
        if (
          w.startsWith("Sub") &&
          rawValid &&
          !["CARDNAME", "NICKNAME"].includes(rawValid)
        ) {
          removeAnyCounter = {
            count: +n,
            name,
            filter: filter(rawValid.replaceAll(";", ",")),
          };
        } else {
          counter = { name, delta: (w.startsWith("Add") ? 1 : -1) * Number(n) };
        }
      } else if (/^RemoveAnyCounter<\d+\/[^>]+>$/.test(w)) {
        const [n, rawName, rawValid] = w.slice(17, -1).split("/");
        const name = rawName === "Any" ? undefined : normalizeCounter(rawName);
        if (name && !supportedCounters.has(name))
          missing.add("counter " + rawName);
        const self = rawValid === "CARDNAME" || rawValid === "NICKNAME";
        removeAnyCounter = {
          count: +n,
          name,
          self,
          filter:
            !self && rawValid
              ? filter(rawValid.replaceAll(";", ","))
              : undefined,
        };
      } else if (/^PayEnergy<\d+>$/.test(w)) energy += Number(w.slice(10, -1));
      else if (/^Sac<\d+\/[^>]+>$/.test(w)) {
        const [count, type] = w.slice(4, -1).split("/");
        sacrifice = {
          count: +count,
          filter: filter(type.replaceAll(";", ",")),
        };
      } else if (/^Discard<1\/(CARDNAME|NICKNAME)>$/.test(w))
        discardSelf = true;
      else if (w === "Discard<1/Hand>") discardHand = true;
      else if (/^ExileFrom(?:Grave|Hand)<\d+\/[^>]+>$/.test(w)) {
        const [count, type] = w.slice(w.indexOf("<") + 1, -1).split("/");
        exile = {
          hand: w.startsWith("ExileFromHand"),
          count: +count,
          filter: filter(
            ["CARDNAME", "NICKNAME"].includes(type)
              ? "Card.Self"
              : type.replaceAll(";", ","),
          ),
        };
      } else if (/^(Discard|tapXType)<\d+\/[^>]+>$/.test(w)) {
        const [count, type] = w.slice(w.indexOf("<") + 1, -1).split("/");
        if (["Hand", "Random", "CARDNAME"].includes(type)) {
          invalid = true;
          missing.add("cost " + w);
          continue;
        }
        const choice = {
          count: +count,
          filter: filter(type.replaceAll(";", ",")),
        };
        if (w.startsWith("Discard")) discard = choice;
        else tapOthers = choice;
      } else if (/^[2WUBRG][WUBRGP]$/.test(w))
        mana += "{" + w[0] + "/" + w[1] + "}";
      else if (/^PayLife<\d+>$/.test(w)) life += Number(w.slice(8, -1));
      else if (w === "PayLife<X>") lifeX = true;
      else if (w === "PayLife<ConvertedManaCost>") lifeCMC = true;
      else if (/^(\d+|[WUBRGC]|[2WUBRG]\/([WUBRG]|P)(\/P)?)$/.test(w))
        mana += "{" + w + "}";
      else {
        invalid = true;
        missing.add("cost " + w.split("<")[0]);
      }
    }
    return {
      mana: parseCost(mana),
      tap,
      sac,
      life,
      lifeX: lifeX || undefined,
      lifeCMC: lifeCMC || undefined,
      energy: energy || undefined,
      x,
      invalid,
      noCost: s === "no cost",
      loyalty,
      discard,
      discardSelf,
      discardHand,
      returnSelf: returnSelf || undefined,
      returnPerm,
      exileSelf: exileSelf || undefined,
      exilePerm,
      exile,
      tapOthers,
      isLoyalty,
      counter,
      removeAnyCounter,
      sacrifice,
    };
  }
  const storedVars = new Set<string>();
  for (const m of text.matchAll(/StoreSVar\b[^\r\n]*?\bSVar\$\s*([^\s|]+)/g))
    storedVars.add(m[1]);
  function amount(v: string, depth = 0): Amount {
    if (depth > 8) {
      missing.add("recursive amount " + v);
      return 0;
    }
    if (/^[+-]?\d+$/.test(v)) return Number(v);
    if (v.startsWith("-") && (vars[v.slice(1)] || v === "-X"))
      return { kind: "negate", arg: "", by: amount(v.slice(1), depth + 1) };
    if (v === "All" || v === "Any") return Number.MAX_SAFE_INTEGER;
    if (v.startsWith("+")) v = v.slice(1);
    const [vBase, vMath, ...vExtra] = v.split("/");
    if (storedVars.has(vBase) && !vExtra.length) {
      const initMatch = vars[vBase]?.match(/^Number\$([+-]?\d+)$/);
      const init = initMatch ? Number(initMatch[1]) : 0;
      const [vOp, vBy] =
        vMath === "Twice"
          ? ["Times", "2"]
          : vMath === "Thrice"
            ? ["Times", "3"]
            : (vMath?.split(".") ?? []);
      return {
        kind: "variable",
        arg: vBase,
        value: init,
        op: vOp,
        by: vBy ? amount(vBy, depth + 1) : undefined,
      };
    }
    const raw = vars[v] ?? v;
    const [base, math, ...extra] = raw.split("/");
    if (!raw.includes("$") && !text.includes("ResultSVar$ " + v) && v !== "X")
      missing.add("variable " + v);
    const [prefix, body, aggregate] = base.split("$");
    const [kind, arg = ""] = (body ?? prefix).split(/\.(.*)/);
    const [op, by] =
      math === "Twice"
        ? ["Times", "2"]
        : math === "Thrice"
          ? ["Times", "3"]
          : (math?.split(".") ?? []);
    const branch = body?.match(
      /^Compare (\w+) (GE|GT|LE|LT|EQ|NE)(-?\d+)\.(-?\d+)\.(-?\d+)$/,
    );
    if (branch)
      return {
        kind: "Compare",
        arg: branch[2],
        by: amount(branch[1], depth + 1),
        value: +branch[3],
        yes: +branch[4],
        otherwise: +branch[5],
      };
    if (
      [
        "Kicked",
        "IfCastInOwnMainPhase",
        "Morbid",
        "wasCastFromYourHandByYou",
      ].includes(kind)
    ) {
      block("count " + kind);
      const [yes, no] = arg.split(".").map(Number);
      if (!Number.isFinite(yes) || !Number.isFinite(no))
        missing.add("predicate " + kind);
      return { kind, arg: "", by: yes || 0, otherwise: no || 0 };
    }
    if (kind === "Devotion" || kind === "DevotionDual") {
      block("count " + kind);
      const colors: Record<string, number> = {
        White: 1,
        Blue: 2,
        Black: 4,
        Red: 8,
        Green: 16,
      };
      const mask = arg.split(".").reduce((n, k) => n | colors[k], 0);
      if (!mask) missing.add("devotion " + arg);
      return {
        kind,
        arg,
        mask,
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    }
    if (
      kind === "HighestLifeLostThisTurn" &&
      (prefix === "PlayerCountDefinedRegistered" ||
        prefix === "PlayerCountRegisteredOpponents")
    )
      return {
        kind,
        arg: prefix,
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    if (kind === "UrzaLands") {
      block("count UrzaLands");
      const [yes, no] = arg.split(".").map(Number);
      return { kind, arg: "", by: yes, otherwise: no };
    }
    if (
      extra.length ||
      (aggregate &&
        ![
          "CardTypes",
          "CardTypesPermanent",
          "DifferentCardNames",
          "DifferentCardPower",
          "CardPower",
          "GreatestCardPower",
          "GreatestCardManaCost",
        ].includes(aggregate)) ||
      (math &&
        (!["Plus", "Minus", "Times", "DivideDown", "DivideUp"].includes(op) ||
          (!Number.isFinite(+by) && !vars[by])))
    )
      missing.add("math " + raw);
    // AbilityUtils.calculateAmount evaluates the referenced SVar before
    // the outer operator. The referenced amount can have its own math.
    if (prefix === "SVar" && body && vars[body])
      return {
        kind: "SVar",
        arg: "",
        base: amount(body, depth + 1),
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    if (body?.startsWith("ThisTurnCast_")) {
      block("count ThisTurnCast");
      return {
        kind: "ThisTurnCast",
        arg: aggregate,
        filter: filter(body.slice(13)),
      };
    }
    const entered = body?.match(
      /^ThisTurnEntered_(Battlefield|Graveyard|Exile|Hand)(?:_from_([A-Za-z]+))?_(.+)$/,
    );
    if (entered) {
      block("count ThisTurnEntered");
      if (aggregate) missing.add("entered " + aggregate);
      return {
        kind: "ThisTurnEntered",
        arg: "",
        zone: entered[1],
        from: entered[2],
        filter: filter(entered[3]),
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    }
    // AbilityUtils.xCount searches all zones for owned commanders.
    // This specific query needs only the public commander definitions.
    if (base === "Count$ValidAll Card.IsCommander+YouOwn$GreatestCardManaCost")
      return {
        kind: "GreatestCommanderManaCost",
        arg: "",
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    const valid = kind.match(/^Valid(Graveyard|Hand|Exile)? (.+)$/);
    if (valid) {
      if (
        ![
          "Count",
          "Remembered",
          "TriggeredCard",
          "TriggeredCardLKICopy",
          "TriggerObjectsCurrentCastSpells",
        ].includes(prefix)
      )
        missing.add("valid scope " + prefix);
      block("count Valid" + (valid[1] ?? ""));
      const parsedFilter = filter(body.slice(body.indexOf(" ") + 1));
      for (const clause of parsedFilter)
        for (const t of clause) {
          const dyn = t.key.match(
            /^(cmc|power|toughness)(GT|GE|LT|LE|EQ|NE)([A-Z])$/,
          );
          if (dyn && (dyn[3] === "X" || vars[dyn[3]])) {
            t.op = dyn[2];
            t.key = dyn[1];
            t.tk = 19;
            t.threshold = amount(dyn[3], depth + 1);
          }
        }
      return {
        kind: "Valid",
        arg: aggregate,
        zone:
          prefix === "TriggerObjectsCurrentCastSpells"
            ? "Cast"
            : prefix === "Remembered"
              ? "Remembered"
              : prefix === "TriggeredCard" || prefix === "TriggeredCardLKICopy"
                ? "TriggeredCard"
                : valid[1],
        filter: parsedFilter,
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    }
    if (
      (body === "Counters.RAD" &&
        ["TriggeredTarget", "PlayerCountPlayers"].includes(prefix)) ||
      (prefix === "Count" && body === "YourCountersRAD")
    )
      return {
        kind: "RadCounters",
        arg: prefix,
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    const life = kind.match(/^HasPropertylife(GT|GE|LT|LE|EQ|NE)([A-Z]|\d+)$/);
    if (prefix === "PlayerCountDefinedTriggeredAttackedTarget" && life)
      return {
        kind: "AttackedLife",
        arg: life[1],
        base: amount(life[2], depth + 1),
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    const highest = kind.match(
      /^HighestValid((?:Graveyard|Hand|Exile|Library|Battlefield)(?:,(?:Graveyard|Hand|Exile|Library|Battlefield))*)? (.+)$/,
    );
    if (
      highest &&
      ["PlayerCountOpponents", "PlayerCountPlayers"].includes(prefix)
    ) {
      block("count HighestValid");
      return {
        kind: "HighestValid",
        arg: prefix,
        zone: highest[1],
        filter: filter(body.slice(body.indexOf(" ") + 1)),
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    }
    if (
      prefix === "PlayerCountPropertyYou" &&
      kind === "SacrificedThisTurn" &&
      arg
    ) {
      block("count SacrificedThisTurn");
      return {
        kind: "SacrificedThisTurn",
        arg: "PlayerCountPropertyYou",
        filter: filter(arg),
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    }
    if (prefix === "Number") {
      const val = Number.isFinite(+kind) ? +kind : 0;
      return op
        ? {
            kind: "Number",
            arg: "",
            value: val,
            op,
            by: by ? amount(by, depth + 1) : undefined,
          }
        : val;
    }
    if (
      prefix === "ReplaceCount" &&
      ["DamageAmount", "LifeGained", "NumCards", "CounterNum"].includes(kind)
    ) {
      block("count ReplaceCount");
      return {
        kind: "ReplaceCount",
        arg: kind,
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    }
    if (!body && v === "X" && !vars[v] && !text.includes("ResultSVar$ X"))
      return { kind: "xPaid", arg: "" };
    if (
      body &&
      prefix !== "Count" &&
      ![
        "DungeonsCompleted",
        "PlayerCountPropertyYou",
        "TriggerObjectsAttackers",
        "Imprinted",
        "TriggerRemembered",
        "Targeted",
        "ParentTargeted",
        "Sacrificed",
        "TriggeredCard",
        "TriggeredCardLKICopy",
        "TriggeredAttackerLKICopy",
        "TriggeredPlayersDefenders",
        "TriggeredPlayersTargets",
        "TriggeredSpellAbility",
        "TriggeredDamageAmount",
        "TriggeredLifeAmount",
        "Remembered",
        "RememberedLKI",
        "TargetedPlayer",
        "PlayerCountOpponents",
        "PlayerCountPlayers",
        "TriggerCount",
      ].includes(prefix)
    )
      missing.add("expression " + prefix);
    if (prefix === "Sacrificed" && kind === "CardCounters")
      missing.add("sacrificed counters");
    if (body) block("count " + kind);
    return {
      kind: body ? kind : "variable",
      arg: body
        ? kind === "CardCounters"
          ? normalizeCounter(arg)
          : prefix === "Count"
            ? arg
            : prefix
        : v,
      zone:
        body && kind === "CardCounters" && prefix !== "Count"
          ? prefix
          : undefined,
      op,
      by: by ? amount(by, depth + 1) : undefined,
    };
  }
  const cache = new Map<string, Rule>(),
    visiting = new Set<string>();
  function ref(id: string, level: number): Rule | undefined {
    if (!id) return;
    const key = level + ":" + id;
    if (cache.has(key)) return cache.get(key);
    if (!vars[id] || visiting.has(key) || visiting.size > 48) {
      missing.add("reference " + id);
      return;
    }
    visiting.add(key);
    const a = fields(vars[id]);
    const result = rule(
      a.AB || a.DB || a.SP
        ? "fx"
        : a.Event
          ? "replace"
          : a.Mode
            ? a.Execute
              ? "on"
              : "static"
            : "fx",
      a,
      level,
    );
    visiting.delete(key);
    cache.set(key, result);
    return result;
  }
  // CardFactoryUtil builds the same attack trigger for each instance of
  // melee, including ones granted by another permanent.
  function melee() {
    const trigger = rule("on", { Mode: "Attacks", ValidCard: "Card.Self" });
    trigger.run = rule("fx", {
      DB: "Pump",
      Defined: "TriggeredAttackerLKICopy",
      NumAtt: "TriggeredPlayersDefenders$Amount",
      NumDef: "TriggeredPlayersDefenders$Amount",
    });
    return trigger;
  }
  function rule(kind: string, a: Record<string, string>, level = 1): Rule {
    const op = a.AB ?? a.SP ?? a.DB ?? a.Mode ?? a.Event ?? "?";
    block(kind + " " + op);
    const r: Rule = {
      kind,
      op,
      args: a,
      level,
      price: price(a.Cost),
      filters: {},
      nums: {},
      lists: {},
      produce: [],
      choices: [],
      rolls: [],
      blocked: !supported.has(kind + " " + op),
      comparisons: {},
    };
    const handled = new Set<string>();
    const allow = (...keys: string[]) => keys.forEach((k) => handled.add(k));
    // SpellAbility.isPowerUp exposes a classification to ability filters.
    // AdditionalDescription and ConditionDescription are text for prompts.
    allow("PowerUp", "AdditionalDescription");
    if (a.ValidPlayer === "Player.Opponent") a.ValidPlayer = "Opponent";
    if (a.ValidPlayers === "Player.Opponent") a.ValidPlayers = "Opponent";
    if (r.price.lifeX && !r.price.x && vars.X && vars.X !== "Count$xPaid")
      r.nums.LifeX = amount("X");
    if (a.ValidActivatingPlayer === "Player.Opponent")
      a.ValidActivatingPlayer = "Opponent";
    if (
      op === "Continuous" &&
      a.AffectedZone === "Hand" &&
      a.AddKeyword?.startsWith("Miracle:")
    ) {
      const [, cost, reduction] = a.AddKeyword.split(":");
      if (cost === "ManaCost" && /^\d+$/.test(reduction))
        r.miracle = +reduction;
      else if (cost && !reduction && !price(cost).invalid)
        r.miracle = price(cost);
      if (r.miracle !== undefined) allow("AffectedZone");
    }
    if (op === "Radiation" && a.Num) {
      allow("Num");
      r.nums.Num = amount(a.Num);
    }
    if (op === "Drawn" && a.Number && /^\d+$/.test(a.Number)) {
      allow("Number");
      r.nums.Number = +a.Number;
    }
    if (op === "Mana" && a.TriggersWhenSpent) {
      r.whenSpent = ref(a.TriggersWhenSpent, level);
      if (r.whenSpent?.op === "SpellCast" && (!a.Amount || a.Amount === "1"))
        allow("TriggersWhenSpent");
      else {
        missing.add("mana spend trigger");
        r.whenSpent = undefined;
      }
    }
    if (op === "SpellCast" || op === "SpellCastOrCopy") {
      if (a.ValidSA) {
        if (
          [
            "Spell.ManaSpent EQ0",
            "Spell.ManaFromTreasure",
            "Spell.ManaFromCard.StrictlySelf",
          ].includes(a.ValidSA) ||
          /^Spell\.ManaSpent (?:GE|GT|LE|LT|EQ)\d+$/.test(a.ValidSA) ||
          a.ValidSA.split(",").every((s) =>
            /^Spell(?:[.+!][A-Za-z0-9-]+)*$/.test(s.trim()),
          )
        )
          allow("ValidSA");
        else r.blocked = true;
      }
    }
    if (op === "AbilityCast") {
      if (
        !a.ValidSA ||
        a.ValidSA.split(",").every((s) =>
          [
            "Activated",
            "Activated.!ManaAbility",
            "Activated.Exhaust",
            "Activated.Loyalty",
            "Activated.Equip",
          ].includes(s.trim()),
        )
      )
        allow("ValidSA");
      else r.blocked = true;
    }
    if (op === "Vote") {
      allow(
        "EachVote",
        "VoteCard",
        "VotePlayer",
        "VoteSubAbility",
        "VoteTiedAbility",
        "VoteMessage",
      );
      if (a.VoteCard) r.filters.VoteCard = filter(a.VoteCard);
      if (a.StoreVoteNum || (a.Zone && a.Zone !== "Battlefield"))
        r.blocked = true;
      r.yes = ref(a.VoteSubAbility, level);
      r.no = ref(a.VoteTiedAbility, level);
    }
    if (op === "GenericChoice" && a.Choices)
      allow(
        "Choices",
        "ChoiceTitle",
        "AtRandom",
        "TempRemember",
        "SetChosenMode",
        "ShowChoice",
      );
    if (op === "CopySpellAbility" && a.MayChooseTarget === "True")
      allow("MayChooseTarget");
    if (op === "Sacrifice" || op === "SacrificeAll")
      allow("RememberSacrificed");
    if (op === "Token" || op === "CopyPermanent") allow("RememberTokens");
    if (op === "ChangeZone" && a.Destination === "Library") allow("Reorder");
    if (op === "ChangeZone" && a.Origin === "All" && a.Defined === "Remembered")
      a.Origin = "Any";
    if (op === "ChangeZone" || op === "Counter") allow("RememberTargets");
    if (op === "Dig") {
      if (a.LibraryPosition2 && /^(0|-1|\d+)$/.test(a.LibraryPosition2)) {
        allow("LibraryPosition2");
        r.nums.LibraryPosition2 = +a.LibraryPosition2;
      }
      if (a.LibraryPosition && /^(-1|\d+)$/.test(a.LibraryPosition)) {
        allow("LibraryPosition");
        r.nums.LibraryPosition = +a.LibraryPosition;
      }
      // NoReveal suppresses UI reveal prompts (DigEffect.java:352).
      allow("NoReveal", "RevealRandomOrder");
    }
    if (op === "DigUntil") allow("RevealRandomOrder", "NoReveal");
    if (op === "RearrangeTopOfLibrary") allow("MayShuffle");
    if (op === "Phases") allow("AllValid", "PhaseInOrOut");
    if (op === "Destroy" || op === "DestroyAll") allow("RememberDestroyed");
    if (op === "PutCounter" || op === "PutCounterAll") allow("Adapt");
    if (op === "MoveCounter" && (!a.Source || definitions.has(a.Source)))
      allow("Source");
    if (op === "PutCounter" && a.Monstrosity) {
      allow("Monstrosity");
      a.CounterType ??= "P1P1";
      a.CounterNum ??= a.Monstrosity;
      r.nums.CounterNum = amount(a.CounterNum);
    }
    if (op === "PutCounter" && a.CounterNumPerDefined) {
      allow("CounterNumPerDefined");
      r.nums.CounterNumPerDefined = amount(a.CounterNumPerDefined);
    }
    if (op === "ChangeTargets") allow("Optional");
    if ((op === "DealDamage" || op === "PutCounter") && a.DividedAsYouChoose)
      allow("DividedAsYouChoose");
    if (
      (op === "Charm" || op === "GenericChoice") &&
      ["ThisTurn", "ThisGame"].includes(a.ChoiceRestriction)
    )
      allow("ChoiceRestriction");
    if (
      a.TargetsWithDefinedController &&
      (definitions.has(a.TargetsWithDefinedController) ||
        a.TargetsWithDefinedController === "TriggeredDefendingPlayer")
    )
      allow("TargetsWithDefinedController");
    if (op === "Untap" && a.UntapUpTo === "True" && a.UntapType) {
      allow("UntapUpTo", "UntapType");
      r.filters.UntapType = filter(a.UntapType);
    }
    if (op === "Attach" && a.Object && definitions.has(a.Object))
      allow("Object");
    if (op === "Draw") allow("Upto");
    if (a.AB && a.ReduceCost) {
      allow("ReduceCost");
      r.nums.ReduceCost = amount(a.ReduceCost);
    }
    if (op === "DelayedTrigger" && a.Mode === "Phase" && a.NextTurn === "True")
      allow("NextTurn");
    if (op === "Animate" && a.staticAbilities) {
      allow("staticAbilities");
      for (const id of a.staticAbilities.split(",")) {
        const st = ref(id.trim(), level);
        if (st) (r.grants ??= []).push(st);
      }
    }
    if (op === "Animate" && a.Triggers) {
      allow("Triggers");
      for (const id of a.Triggers.split(",")) {
        const trigger = ref(id.trim(), level);
        if (trigger) (r.grants ??= []).push(trigger);
      }
    }
    if (
      op === "Continuous" &&
      a.AffectedZone === "Stack" &&
      a.AddKeyword &&
      !a.AddAbility &&
      !a.AddTrigger &&
      a.AddKeyword.split(/\s*(?:,| & )\s*/).every(
        (kw) =>
          [
            "Cascade",
            "Convoke",
            "Improvise",
            "Lifelink",
            "Deathtouch",
            "Storm",
          ].includes(kw) ||
          /^Affinity:[A-Za-z-]+$/.test(kw) ||
          /^Casualty:\d+$/.test(kw),
      )
    )
      allow("AffectedZone");
    if (a.NoColoredMana || a.WithTotalCardTypes) r.blocked = true;
    if (a.WithTotalCMC) {
      if (op === "ChangeZone" && /^\d+$/.test(a.WithTotalCMC)) {
        allow("WithTotalCMC", "AnyNumber");
        r.nums.WithTotalCMC = +a.WithTotalCMC;
      } else r.blocked = true;
    }
    if (op === "Clone") {
      if (a.Choices) {
        r.filters.Choices = filter(a.Choices);
        allow("Choices");
      }
      if (
        [
          "UntilEndOfTurn",
          "EndOfTurn",
          "EOT",
          "UntilYourNextTurn",
          "Permanent",
        ].includes(a.Duration)
      )
        allow("Duration");
      if (a.GainThisAbility === "True") allow("GainThisAbility");
      allow(
        "AddTypes",
        "AddKeywords",
        "PumpKeywords",
        "SetCreatureTypes",
        "RemoveCardTypes",
        "RemoveCreatureTypes",
        "RemoveLandTypes",
        "OverwriteColors",
        "NewName",
      );
      if (a.Colors && parseColorMask(a.Colors) >= 0) allow("Colors");
      if (a.SetColor && parseColorMask(a.SetColor) >= 0) allow("SetColor");
      if (
        ["EOT", "EndOfTurn", "UntilEndOfTurn", "Permanent"].includes(
          a.PumpDuration,
        )
      )
        allow("PumpDuration");
      if (
        !a.Choices &&
        !a.ValidTgts &&
        ![
          "Targeted",
          "TriggeredCard",
          "Self",
          "Remembered",
          "ChosenCard",
        ].includes(a.Defined)
      ) {
        missing.add("clone source");
        r.blocked = true;
      }
    }
    if (op === "Token" || op === "CopyPermanent") {
      if (op === "CopyPermanent" && a.ForEach === "Opponent") allow("ForEach");
      allow(
        "AddTypes",
        "AddKeywords",
        "PumpKeywords",
        "SetCreatureTypes",
        "RemoveCardTypes",
        "RemoveCreatureTypes",
        "RemoveLandTypes",
        "OverwriteColors",
        "NewName",
      );
      if (a.Colors && parseColorMask(a.Colors) >= 0) allow("Colors");
      if (a.SetColor && parseColorMask(a.SetColor) >= 0) allow("SetColor");
      if (
        ["EOT", "EndOfTurn", "UntilEndOfTurn", "Permanent"].includes(
          a.PumpDuration,
        )
      )
        allow("PumpDuration");
      if (
        ["EOT", "EndOfTurn", "UntilEndOfTurn", "Permanent"].includes(a.Duration)
      )
        allow("Duration");
      if (a.AttachedTo && definitions.has(a.AttachedTo)) allow("AttachedTo");
      if (
        a.AddSVars &&
        !a.GainThisAbility &&
        a.AddSVars.split(",").every(
          (k) => aiOnlySVars.has(k.trim()) || !!vars[k.trim()],
        )
      )
        allow("AddSVars");
      if (
        a.WithCountersType &&
        supportedCounters.has(normalizeCounter(a.WithCountersType))
      ) {
        a.WithCountersType = normalizeCounter(a.WithCountersType);
        allow("WithCountersType", "WithCountersAmount");
        if (a.WithCountersAmount)
          r.nums.WithCountersAmount = amount(a.WithCountersAmount);
      }
    }
    if (kind === "on" && op === "Phase")
      allow("WerewolfTransformCondition", "WerewolfUntransformCondition");
    if (op === "MultiplyCounter" && a.Multiplier) {
      allow("Multiplier");
      r.nums.Multiplier = amount(a.Multiplier);
    }
    if (op === "Continuous" && a.Goad === "True") allow("Goad");
    if (op === "Manifest") {
      allow("RememberManifested");
      if (a.DefinedPlayer === "You") allow("DefinedPlayer");
    }
    if (op === "Mana" && ["True", "!Permanent"].includes(a.AddsNoCounter))
      allow("AddsNoCounter");
    if (
      (op === "ChangeZone" || op === "ChangeZoneAll") &&
      a.WithCountersType &&
      !supportedCounters.has(normalizeCounter(a.WithCountersType))
    )
      r.blocked = true;
    if (op === "Play") {
      if (["You", undefined].includes(a.Controller)) allow("Controller");
      else r.blocked = true;
      if (
        !a.ValidSA ||
        /^Spell(?:\.cmc(?:LE|LT|EQ|GE|GT)(?:X|\d+))?$/.test(a.ValidSA)
      )
        allow("ValidSA");
      else r.blocked = true;
      if (["Exile", "Hand", "Graveyard", "Library"].includes(a.ValidZone))
        allow("ValidZone");
      allow(
        "WithoutManaCost",
        "ForgetRemembered",
        "ForgetPlayed",
        "RememberPlayed",
        "ImprintPlayed",
      );
      if (a.CopyCard === "True" && !a.AnySupportedCard && !a.PlayReduceCost)
        allow("CopyCard");
      if (a.ReplaceGraveyard === "Exile") allow("ReplaceGraveyard");
      if (
        !a.Defined &&
        !a.ValidTgts &&
        !a.Valid?.includes("IsRemembered") &&
        !a.Valid?.includes("ExiledWithSource") &&
        !(a.Valid && a.ValidZone === "Hand")
      ) {
        missing.add("play source");
        r.blocked = true;
      }
      if (
        a.PlayCost ||
        (a.CopyCard && !handled.has("CopyCard")) ||
        a.CopyOnce ||
        a.MadnessCost
      )
        r.blocked = true;
      if (a.PlayerTurn === "True") allow("PlayerTurn");
    }
    if (op === "PeekAndReveal" || op === "Reveal") {
      allow("RememberRevealed", "NoPeek", "NoReveal");
      if (a.RevealValid) {
        allow("RevealValid");
        r.filters.RevealValid = filter(a.RevealValid);
      }
      if (op === "PeekAndReveal" && !a.PeekAmount) {
        missing.add("peek amount");
        r.blocked = true;
      }
    }
    if (op === "TwoPiles") {
      if (
        a.DefinedCards === "Remembered" &&
        a.Separator === "Opponent" &&
        a.ChosenPile
      ) {
        allow("DefinedCards", "Separator", "ChosenPile", "UnchosenPile");
        r.yes = ref(a.ChosenPile, level);
        r.no = ref(a.UnchosenPile, level);
      } else {
        missing.add("pile selection");
        r.blocked = true;
      }
    }
    if (
      op === "Dig" &&
      a.DestinationZone === "Exile" &&
      a.WithMayLook === "True" &&
      a.ExileFaceDown === "True"
    )
      allow("WithMayLook", "ExileFaceDown");
    if (
      op === "Continuous" &&
      a.AffectedZone === "Library" &&
      a.Affected?.includes("TopLibrary") &&
      ["Player", "You", "True"].includes(a.MayLookAt)
    )
      allow("MayLookAt", "AffectedZone");
    if (
      op === "Continuous" &&
      a.MayPlay === "True" &&
      !a.MayPlayDontGrantZonePermissions &&
      (!a.RaiseCost ||
        (!a.MayPlayAltManaCost &&
          !price(a.RaiseCost).invalid &&
          !price(a.RaiseCost).x)) &&
      (!a.MayPlayPlayer ||
        ["You", "CardOwner", "Player"].includes(a.MayPlayPlayer)) &&
      (!a.MayPlayLimit || /^\d+$/.test(a.MayPlayLimit)) &&
      (!a.MayPlayAltManaCost ||
        a.MayPlayAltManaCost === "PayLife<ConvertedManaCost>" ||
        (!price(a.MayPlayAltManaCost).invalid &&
          !price(a.MayPlayAltManaCost).sacrifice &&
          !price(a.MayPlayAltManaCost).discard &&
          !price(a.MayPlayAltManaCost).exile &&
          !price(a.MayPlayAltManaCost).tap &&
          !price(a.MayPlayAltManaCost).sac &&
          !price(a.MayPlayAltManaCost).tapOthers &&
          !price(a.MayPlayAltManaCost).counter &&
          !price(a.MayPlayAltManaCost).x)) &&
      ((a.AffectedZone === "Library" && a.Affected?.includes("TopLibrary")) ||
        a.AffectedZone === "Graveyard" ||
        a.AffectedZone === "Hand" ||
        (a.AffectedZone === "Exile" &&
          (a.Affected === "Card.Self" ||
            a.Affected?.includes("IsRemembered") ||
            a.Affected?.includes("ExiledWithSource"))) ||
        (["Graveyard,Exile", "Exile,Graveyard", "Exile,Stack"].includes(
          a.AffectedZone,
        ) &&
          (a.Affected?.includes("IsRemembered") ||
            a.Affected?.includes("ExiledWithSource"))))
    ) {
      allow(
        "MayPlay",
        "AffectedZone",
        "MayPlayIgnoreType",
        "MayPlayIgnoreColor",
        "MayPlayWithoutManaCost",
        "MayPlayWithFlash",
        "MayPlayLimit",
        "MayPlayPlayer",
        "MayPlayAltManaCost",
        "RaiseCost",
      );
      if (a.ReplaceGraveyard === "Exile") allow("ReplaceGraveyard");
      if (
        a.ValidAfterStack &&
        /^Spell(?:[.+!][A-Za-z0-9-]+)*$/.test(a.ValidAfterStack)
      )
        allow("ValidAfterStack");
      if (
        a.MayPlayAltManaCost &&
        a.MayPlayAltManaCost !== "PayLife<ConvertedManaCost>"
      )
        r.price = price(a.MayPlayAltManaCost);
      else if (a.RaiseCost) r.price = price(a.RaiseCost);
      if (["Player", "You", "True"].includes(a.MayLookAt)) allow("MayLookAt");
    }
    if (op === "Continuous" && a.AddAllCreatureTypes === "True")
      allow("AddAllCreatureTypes");
    if (
      op === "Continuous" &&
      a.AddHiddenKeyword &&
      [
        "CARDNAME can't block.",
        "CARDNAME can't attack or block.",
        "This card doesn't untap during your next untap step.",
        "Other players can't gain control of CARDNAME.",
      ].includes(a.AddHiddenKeyword)
    )
      allow("AddHiddenKeyword");
    if (op === "AlterAttribute") {
      if (
        a.Attributes &&
        a.Attributes.split(",").every((x) =>
          ["Suspected", "Saddled"].includes(x.trim()),
        )
      )
        allow("Attributes");
      else r.blocked = true;
    }
    if (op === "Incubate") {
      tokens.add("incubator_c_0_0_a_phyrexian");
    }
    if (a.ThisDefinedAndTgts && definitions.has(a.ThisDefinedAndTgts))
      allow("ThisDefinedAndTgts");
    if (
      kind === "on" &&
      (op === "SpellCast" || op === "SpellCastOrCopy") &&
      a.ValidSAonCard
    ) {
      if (/^Spell\.ManaSpent (?:GE|GT|LE|LT|EQ)\d+$/.test(a.ValidSAonCard))
        allow("ValidSAonCard");
      else if (
        a.ValidSAonCard.split(",").every((s) =>
          /^Spell(?:[.+!][A-Za-z0-9-]+)*$/.test(s.trim()),
        )
      ) {
        allow("ValidSAonCard");
        r.filters.ValidSAonCard = filter(a.ValidSAonCard);
      } else r.blocked = true;
    }
    if (op === "CantTarget") {
      allow(
        "ValidTarget",
        "ValidSA",
        "SourceZone",
        "Activator",
        "AffectedZone",
      );
    }
    if (a.MayPlay && !handled.has("MayPlay")) r.blocked = true;
    if (kind === "replace" && op === "Counter") {
      if (
        a.Layer === "CantHappen" &&
        !a.ReplaceWith &&
        (!a.ActiveZones || ["Battlefield", "Stack"].includes(a.ActiveZones)) &&
        (!a.ValidSA ||
          a.ValidSA.split(",").every((s) =>
            /^Spell(?:[.+!][A-Za-z0-9-]+)*$/.test(s.trim()),
          ))
      ) {
        allow("Layer", "ValidSA", "ValidCause");
      } else {
        missing.add("replace Counter variant");
        r.blocked = true;
      }
    }
    if (op === "CastWithFlash") {
      const okCaster =
        !a.Caster ||
        ["You", "Opponent", "Player.Opponent", "Player"].includes(a.Caster);
      const okSA =
        !a.ValidSA ||
        a.ValidSA.split(",").every((s) =>
          /^(?:Spell(?:[.+!][A-Za-z0-9-]+)*|Activated(?:\.(?:Loyalty|Equip))?)$/.test(
            s.trim(),
          ),
        );
      if (
        okCaster &&
        okSA &&
        (!a.EffectZone ||
          ["All", "Battlefield", "Graveyard", "Hand", "Command"].includes(
            a.EffectZone,
          ))
      ) {
        allow("Caster", "ValidSA");
      } else {
        if (!okCaster) missing.add("caster " + a.Caster);
        if (!okSA) missing.add("validSA " + a.ValidSA);
        r.blocked = true;
      }
    }
    if (op === "CantBeCast") {
      const okCaster =
        !a.Caster ||
        [
          "You",
          "Opponent",
          "Player.Opponent",
          "Player",
          "Player.IsRemembered",
          "Player.ActivePlayer",
          "Player.NonActive",
        ].includes(a.Caster);
      const okPhases =
        !a.Phases ||
        a.Phases.split(",").every((p) =>
          [
            "BeginCombat->EndCombat",
            "Untap",
            "Upkeep",
            "Draw",
            "Main1",
            "BeginCombat",
            "EndCombat",
            "Main2",
            "End of Turn",
          ].includes(p.trim()),
        );
      const okZone =
        !a.EffectZone ||
        a.EffectZone.split(",").every((z) =>
          [
            "All",
            "Battlefield",
            "Graveyard",
            "Hand",
            "Exile",
            "Library",
            "Command",
            "Stack",
          ].includes(z.trim()),
        );
      if (okCaster && okPhases && !a.cmcGT && okZone) {
        allow("Caster", "NumLimitEachTurn", "OnlySorcerySpeed", "Phases");
      } else {
        if (!okCaster) missing.add("caster " + a.Caster);
        if (!okPhases) missing.add("phases " + a.Phases);
        if (!okZone) missing.add("zone " + a.EffectZone);
        if (a.cmcGT) missing.add("cmcGT");
        r.blocked = true;
      }
    }
    if (op === "CantBeActivated") {
      const okAct =
        !a.Activator ||
        [
          "You",
          "Opponent",
          "Player.Opponent",
          "Player",
          "Player.IsRemembered",
        ].includes(a.Activator);
      const okSA =
        !a.ValidSA ||
        a.ValidSA.split(",").every((s) =>
          [
            "Activated",
            "Activated.!ManaAbility",
            "Activated.Loyalty",
            "Activated.Equip",
            "SpellAbility",
            "SpellAbility.!ManaAbility",
          ].includes(s.trim()),
        );
      const okZone =
        !a.AffectedZone ||
        a.AffectedZone.split(",").every((z) =>
          ["Battlefield", "Graveyard", "Hand", "Exile", "Command"].includes(
            z.trim(),
          ),
        );
      if (okAct && okSA && okZone) allow("ValidSA", "AffectedZone");
      else {
        if (!okSA) missing.add("validSA " + a.ValidSA);
        r.blocked = true;
      }
    }
    if (op === "CantPlayLand") {
      if (
        !a.Player ||
        [
          "You",
          "Opponent",
          "Player.Opponent",
          "Player",
          "Player.IsRemembered",
        ].includes(a.Player)
      )
        allow("Player");
      else {
        missing.add("player " + a.Player);
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "DamageDone") {
      const okZone =
        !a.ActiveZones || ["Battlefield", "Command"].includes(a.ActiveZones);
      const okTarget =
        !a.DamageTarget && !a.RelativeToSource && !a.CauseIsSource;
      const okAmt =
        !a.DamageAmount || /^(GT|GE|LT|LE|EQ|NE)(-?\d+)$/.test(a.DamageAmount);
      if (
        okZone &&
        okTarget &&
        okAmt &&
        (a.Prevent === "True" || a.ReplaceWith)
      ) {
        allow("Prevent", "PreventionEffect", "IsCombat");
        if (a.DamageAmount) {
          allow("DamageAmount");
          const m = a.DamageAmount.match(/^(GT|GE|LT|LE|EQ|NE)(-?\d+)$/)!;
          r.comparisons.DamageAmount = [m[1], +m[2]];
        }
      } else {
        missing.add("replace DamageDone variant");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "Untap") {
      const okZone =
        !a.ActiveZones || ["Battlefield", "Command"].includes(a.ActiveZones);
      const okStep =
        !a.ValidStepTurnToController ||
        ["You", "Player.Activator", "Player"].includes(
          a.ValidStepTurnToController,
        );
      if (a.Layer === "CantHappen" && !a.ReplaceWith && okZone && okStep) {
        allow("Layer", "ValidStepTurnToController");
      } else {
        missing.add("replace Untap variant");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "AddCounter") {
      const okZone =
        !a.ActiveZones || ["Battlefield", "Command"].includes(a.ActiveZones);
      const okObj =
        !a.ValidObject ||
        a.ValidObject.split(",").every(
          (p) =>
            p.trim() === "Player" ||
            p.trim().startsWith("Permanent") ||
            p.trim().startsWith("Card") ||
            p.trim().startsWith("Creature"),
        );
      if (
        okZone &&
        okObj &&
        !a.Optional &&
        !a.ValidCause &&
        (a.Prevent === "True" || a.ReplaceWith)
      ) {
        allow("Prevent", "EffectOnly", "ValidCounterType", "ValidObject");
        if (a.ValidObject) {
          const cardParts = a.ValidObject.split(",")
            .map((p) => p.trim())
            .filter((p) => p !== "Player");
          if (cardParts.length)
            r.filters.ValidObject = filter(cardParts.join(","));
        }
        if (a.ValidCounterType)
          a.ValidCounterType = normalizeCounter(a.ValidCounterType);
      } else {
        missing.add("replace AddCounter variant");
        r.blocked = true;
      }
    }
    if (op === "ReplaceCounter") {
      allow("Amount", "ValidCounterType", "ValidSource", "ChooseCounter");
      if (a.ValidCounterType)
        a.ValidCounterType = normalizeCounter(a.ValidCounterType);
    }
    if (op === "GainControl") {
      if (
        a.LoseControl &&
        a.LoseControl.split(",").every((x) =>
          [
            "EOT",
            "LeavesPlay",
            "LoseControl",
            "Untap",
            "EndOfCombat",
            "UntilTheEndOfYourNextTurn",
          ].includes(x.trim()),
        )
      )
        allow("LoseControl");
      if (a.Untap === "True") allow("Untap");
      if (a.AddKWs) allow("AddKWs");
      if (a.NewController && definitions.has(a.NewController))
        allow("NewController");
      if (a.RememberControlled === "True") allow("RememberControlled");
      if (a.AllValid) allow("AllValid");
    }
    if (op === "Cleanup")
      allow("ClearImprinted", "ClearChosenCard", "ClearChosenPlayer");
    if (op === "ChoosePlayer") {
      allow(
        "Choices",
        "Random",
        "RememberChosen",
        "ForgetOtherRemembered",
        "DontNotify",
        "ChooseSubAbility",
        "CantChooseSubAbility",
      );
      if (a.ChooseSubAbility) r.yes = ref(a.ChooseSubAbility, level);
      if (a.CantChooseSubAbility) r.no = ref(a.CantChooseSubAbility, level);
      if (a.Secretly || a.Protect) r.blocked = true;
    }
    if (op === "ChooseCard") {
      const okZones =
        !a.ChoiceZone ||
        a.ChoiceZone.split(",").every((z) =>
          [
            "Battlefield",
            "Hand",
            "Graveyard",
            "Exile",
            "Library",
            "Stack",
            "Command",
          ].includes(z.trim()),
        );
      const okDefCards = !a.DefinedCards || definitions.has(a.DefinedCards);
      const okCtrl =
        !a.ControlledByPlayer || a.ControlledByPlayer === "Chooser";
      if (
        okZones &&
        okDefCards &&
        okCtrl &&
        !a.Secretly &&
        !a.ChosenMap &&
        !a.QuasiLibrarySearch
      ) {
        allow(
          "Choices",
          "ChoiceZone",
          "DefinedCards",
          "TargetControls",
          "ControlledByPlayer",
          "MinAmount",
          "Random",
          "RememberChosen",
          "ForgetChosen",
          "ForgetOtherRemembered",
          "ImprintChosen",
          "IncludeSpellsOnStack",
          "AllCards",
          "ChoiceDesc",
          "FromDesc",
          "RevealTitle",
        );
        if (a.Choices) r.filters.Choices = filter(a.Choices);
      } else {
        missing.add("choose card variant");
        r.blocked = true;
      }
    }
    if (
      ["ChangeZone", "ChangeZoneAll", "GainControl"].includes(op) &&
      a.Chooser &&
      definitions.has(a.Chooser)
    )
      allow("Chooser");
    if (op === "GainControl" && a.Choices) {
      allow("Choices");
      r.filters.Choices = filter(a.Choices);
    }
    if (op === "Pump") {
      if (a.ForgetImprinted && definitions.has(a.ForgetImprinted))
        allow("ForgetImprinted");
    }
    if (op === "RepeatEach") {
      if (a.UseImprinted === "True") allow("UseImprinted");
    }
    if (
      [
        "ChangeZone",
        "ChangeZoneAll",
        "Dig",
        "Mill",
        "DigUntil",
        "Effect",
      ].includes(op)
    ) {
      if (a.ForgetOtherRemembered === "True") allow("ForgetOtherRemembered");
      if (a.Imprint === "True") allow("Imprint");
      if (a.Unimprint === "True") allow("Unimprint");
      if (a.ImprintLast === "True") allow("ImprintLast");
      if (a.ImprintFound === "True") allow("ImprintFound");
      if (a.RememberFound === "True") allow("RememberFound");
      if (a.RememberRevealed === "True") allow("RememberRevealed");
    }
    if (kind === "replace" && op === "GainLife") {
      const okZone =
        !a.ActiveZones || ["Battlefield", "Command"].includes(a.ActiveZones);
      if (okZone && !a.Optional && (a.Prevent === "True" || a.ReplaceWith)) {
        allow("Prevent");
      } else {
        missing.add("replace GainLife variant");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "Draw") {
      const okZone =
        !a.ActiveZones || ["Battlefield", "Command"].includes(a.ActiveZones);
      if (
        okZone &&
        !a.Optional &&
        (a.Prevent === "True" || a.Layer === "CantHappen" || a.ReplaceWith)
      ) {
        allow("Layer", "Prevent", "NotFirstCardInDrawStep");
      } else {
        missing.add("replace Draw variant");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "Moved") {
      if (a.ExcludeDestination) allow("ExcludeDestination");
      if (a.EffectOnly === "True") allow("EffectOnly");
      if (a.ValidLKI) allow("ValidLKI");
    }
    if (a.OpponentTurn === "True" || a.OpponentTurn === "False")
      allow("OpponentTurn");
    if (a.ConditionPlayerTurn === "True" || a.ConditionPlayerTurn === "False")
      allow("ConditionPlayerTurn");
    if (a.TargetUnique === "True" && a.ValidTgts) allow("TargetUnique");
    if ((op === "Pump" || op === "PumpAll") && a.KWChoice) allow("KWChoice");
    if (
      kind === "on" &&
      a.TriggerController &&
      definitions.has(a.TriggerController)
    )
      allow("TriggerController");
    if (a.Exhaust === "True" && a.AB) allow("Exhaust");
    if (a.TargetsForEachPlayer === "True") allow("TargetsForEachPlayer");
    if (
      (op === "Pump" || op === "PumpAll") &&
      a.PumpZone === "Graveyard" &&
      a.KW === "Flashback"
    )
      allow("PumpZone");
    if (
      a.CheckDefinedPlayer &&
      (definitions.has(a.CheckDefinedPlayer) ||
        [
          "You.isMonarch",
          "Opponent.isMonarch",
          "You.hasInitiative",
          "You.withMostLife",
          "You.committedCrimeThisTurn",
        ].includes(a.CheckDefinedPlayer) ||
        /^You\.damageDoneSingleSource (GE|GT|EQ|LE|LT)\d+$/.test(
          a.CheckDefinedPlayer,
        ))
    )
      allow("CheckDefinedPlayer");
    const phaseOrder = [
      "Upkeep",
      "Draw",
      "Main1",
      "BeginCombat",
      "Declare Attackers",
      "Declare Blockers",
      "Combat Damage",
      "EndCombat",
      "Main2",
      "End of Turn",
    ];
    const phaseOk = (p: string) => {
      const s = p.trim();
      if (s === "Combat" || phaseOrder.includes(s)) return true;
      const m = s.match(/^(.+)->(.+)$/);
      return (
        !!m &&
        phaseOrder.includes(m[1].trim()) &&
        phaseOrder.includes(m[2].trim())
      );
    };
    if (a.ConditionPhases) {
      if (a.ConditionPhases.split(",").every(phaseOk)) allow("ConditionPhases");
      else r.blocked = true;
    }
    if (
      op === "Continuous" &&
      a.AffectedZone === "Graveyard" &&
      (a.AddType || a.RemoveType) &&
      !a.MayPlay &&
      !a.AddAbility &&
      !a.AddTrigger
    )
      allow("AffectedZone");
    if (kind === "on" && a.Static === "True") allow("Static");
    if (kind === "on" && a.FirstTime === "True") allow("FirstTime");
    if (kind === "on" && a.FirstCombat === "True") allow("FirstCombat");
    if (a.ConditionFirstCombat === "True") allow("ConditionFirstCombat");
    if (
      (op === "TokenCreated" || op === "TokenCreatedOnce") &&
      (!a.OnlyFirst || ["You", "Player", "Opponent"].includes(a.OnlyFirst))
    )
      allow("ValidToken", "OnlyFirst");
    if (a.ActivationPhases || a.ActivationFirstCombat || a.PlayerTurn) {
      const okPhases =
        !a.ActivationPhases || a.ActivationPhases.split(",").every(phaseOk);
      if (okPhases) {
        allow("ActivationPhases", "ActivationFirstCombat", "PlayerTurn");
      } else r.blocked = true;
    }
    if (op === "Explores" && a.ValidExplored) {
      allow("ValidExplored");
      r.filters.ValidExplored = filter(a.ValidExplored);
    }
    if (["Amass", "Discover", "Earthbend", "Explore"].includes(op)) {
      if (a.Num) {
        allow("Num");
        r.nums.Num = amount(a.Num);
      }
      if (op === "Earthbend" && !a.ValidTgts) {
        r.filters.ValidTgts = filter("Land.YouCtrl");
        a.ValidTgts = "Land.YouCtrl";
      }
    }
    if (op === "Airbend") {
      if (
        a.TgtZone === "Battlefield,Stack" ||
        a.TgtZone === "Stack,Battlefield"
      )
        allow("TgtZone");
    }
    if (
      a.PresentDefined &&
      [
        "Self",
        "TriggeredCard",
        "TriggeredCardLKICopy",
        "Targeted",
        "Remembered",
        "Enchanted",
        "Equipped",
        "Attached",
      ].includes(a.PresentDefined)
    )
      allow("PresentDefined");
    for (const condKey of [
      "Revolt",
      "Hellbent",
      "Threshold",
      "Metalcraft",
      "Delirium",
      "FatefulHour",
      "Monarch",
      "Blessing",
      "Bloodthirst",
      "EnduringStory",
    ]) {
      if (a[condKey] === "True" || a[condKey] === "False") allow(condKey);
    }
    if (op === "RaiseCost" || op === "ReduceCost") {
      const okType = !a.Type || ["Spell", "Ability"].includes(a.Type);
      const okAct =
        !a.Activator ||
        ["You", "Opponent", "Player.Opponent", "Player"].includes(a.Activator);
      const okZone =
        !a.AffectedZone ||
        a.AffectedZone.split(",").every((z) =>
          [
            "Battlefield",
            "Graveyard",
            "Hand",
            "Exile",
            "Library",
            "Command",
            "Stack",
          ].includes(z.trim()),
        );
      const okSpell =
        !a.ValidSpell ||
        a.ValidSpell.split(",").every((s) =>
          /^(?:Spell(?:[.+!][A-Za-z0-9-]+)*|Activated(?:\.(?:Loyalty|Equip))?)$/.test(
            s.trim(),
          ),
        );
      const okAmt =
        !a.Amount ||
        ![
          "Escalate",
          "Strive",
          "Spree",
          "Tiered",
          "AffectedX",
          "Undaunted",
        ].includes(a.Amount);
      const costOk =
        op !== "RaiseCost" ||
        !a.Cost ||
        (!r.price.invalid &&
          !r.price.tap &&
          !r.price.sac &&
          !r.price.discard &&
          !r.price.discardSelf &&
          !r.price.exile &&
          !r.price.sacrifice &&
          !r.price.tapOthers &&
          !r.price.counter &&
          !r.price.x);
      const colorOk =
        op !== "ReduceCost" ||
        !a.Color ||
        a.Color.split(/\s+/).every((c) => /^(\d+|[WUBRGC])$/.test(c));
      if (
        okType &&
        okAct &&
        okZone &&
        okSpell &&
        okAmt &&
        costOk &&
        colorOk &&
        !a.ForEachShard &&
        !a.UpTo &&
        !a.Relative
      ) {
        allow("AffectedZone", "ValidSpell", "ValidTarget");
        if (op === "ReduceCost")
          allow("OnlyFirstSpell", "MinMana", "Color", "IgnoreGeneric");
      } else {
        if (!okAmt) missing.add("cost amount " + a.Amount);
        else if (!costOk) missing.add("raise nonmana cost");
        else if (!colorOk) missing.add("reduce color " + a.Color);
        else missing.add("cost mod variant");
        r.blocked = true;
      }
    }
    if (
      op === "ChangeZone" &&
      a.TgtZone === "Stack,Battlefield" &&
      a.Origin === "Battlefield,Stack"
    )
      allow("TgtZone");
    if (op === "ChangeZone" && a.NoShuffle === "True") {
      allow("NoShuffle");
      a.Shuffle = "False";
    }
    if (op === "ChangeZone" && a.ForgetChanged === "True")
      allow("ForgetChanged");
    if (
      [
        "Counter",
        "Draw",
        "Token",
        "LoseLife",
        "DealDamage",
        "Destroy",
        "Discard",
      ].includes(op) &&
      (/^\d+$/.test(a.UnlessCost) || (a.UnlessCost === "X" && !!vars.X)) &&
      (!a.UnlessPayer ||
        [
          "TriggeredActivator",
          "TargetedController",
          "TriggeredCardController",
          "You",
          "Targeted",
        ].includes(a.UnlessPayer))
    ) {
      r.unlessMana = rule("fx", {
        DB: "Counter",
        Cost: a.UnlessCost === "X" ? "0" : a.UnlessCost,
      });
      if (a.UnlessCost === "X") r.nums.UnlessCost = amount("X");
    }
    if (
      op === "Animate" &&
      a.Keywords?.startsWith("Enchant:Creature.IsRemembered") &&
      a.RemoveKeywords?.startsWith("Enchant:Creature.inZoneGraveyard")
    ) {
      allow("RemoveKeywords");
      delete a.Keywords;
    }
    if (
      a.Static === "True" &&
      kind === "on" &&
      vars[a.Execute]?.startsWith("DB$ Cleanup")
    )
      allow("Static");
    if (a.StaticEffect) {
      r.staticEffect = ref(a.StaticEffect, level);
      const effect = r.staticEffect;
      if (
        ["ChangeZone", "ChangeZoneAll"].includes(op) &&
        effect?.args.Affected === "Card.IsRemembered" &&
        effect.op === "Continuous" &&
        !effect.blocked &&
        (!effect.lists.AddType?.includes("Aura") || !!a.AttachedTo) &&
        Object.keys(effect.args).every((k) =>
          [
            "Mode",
            "Affected",
            "SetPower",
            "SetToughness",
            "AddPower",
            "AddToughness",
            "AddType",
            "RemoveType",
            "AddKeyword",
            "RemoveKeyword",
            "RemoveCardTypes",
            "RemoveCreatureTypes",
            "RemoveLandTypes",
            "Colors",
            "AddColor",
            "SetColor",
            "OverwriteColors",
            "AddAbility",
            "AddTrigger",
            "AddStaticAbility",
            "AddSVar",
            "Description",
          ].includes(k),
        )
      )
        allow("StaticEffect");
      else {
        // A return that changes card types cannot safely use the printed
        // creature body when the requested transformation is unsupported.
        r.blocked = true;
      }
    }
    if (
      a.Defined === "Targeted" &&
      a.StaticEffect &&
      /TargetMin\$ 0/.test(text)
    )
      missing.add("combined targets");
    if (
      op === "Counter" &&
      a.Destination &&
      !["Exile", "Hand", "Graveyard"].includes(a.Destination)
    )
      missing.add("counter destination " + a.Destination);
    if (op === "Branch") {
      allow("TrueSubAbility", "FalseSubAbility", "BranchConditionSVarCompare");
      r.yes = ref(a.TrueSubAbility, level);
      r.no = ref(a.FalseSubAbility, level);
      if (!a.BranchConditionSVar) {
        missing.add("branch condition");
        r.blocked = true;
      }
    }
    if (
      op === "AlternativeCost" &&
      a.EffectZone === "All" &&
      (a.ValidSA === "Spell.Self" ||
        (a.ValidSA === "Spell" && a.ValidCard === "Card.Self")) &&
      (!a.ValidPlayer || a.ValidPlayer === "You")
    ) {
      allow("ValidSA");
      if (
        Object.keys(a).some(
          (k) =>
            ![
              "Mode",
              "ValidSA",
              "ValidCard",
              "ValidPlayer",
              "EffectZone",
              "Cost",
              "Description",
              "IsPresent",
              "PresentCompare",
              "CheckSVar",
              "SVarCompare",
              "Condition",
            ].includes(k),
        )
      ) {
        missing.add("conditional alternative");
        r.blocked = true;
      }
    } else if (op === "AlternativeCost") {
      missing.add("alternative scope");
      r.blocked = true;
    }
    if (
      op === "SetState" &&
      !["TurnFaceUp", "Transform", "Flip"].includes(a.Mode)
    ) {
      r.blocked = true;
      missing.add("state " + a.Mode);
    }
    if (op === "Panharmonicon") {
      allow("ValidMode", "ValidCause");
      if (!a.ValidCard || (a.ValidCause && !a.ValidMode)) {
        missing.add("trigger multiplier");
        r.blocked = true;
      }
    }
    if (op === "CreateToken" && !a.ValidToken) {
      r.blocked = true;
      missing.add("token predicate");
    }
    if (op === "CreateToken" && a.ValidToken) {
      allow("ValidToken", "EffectOnly");
    }
    if (
      op === "ReplaceToken" &&
      !["Amount", "AddToken", "ReplaceToken"].includes(a.Type)
    ) {
      r.blocked = true;
      missing.add("token replacement " + a.Type);
    }
    if (op === "ChooseColor" && (a.Choices || a.Random)) r.blocked = true;
    if (op === "Sacrifice" || op === "SacrificeAll") allow("SacMessage");
    if (op === "PeekAndReveal" && a.RevealOptional === "True" && a.RevealValid)
      allow("RevealOptional");
    if (op === "Connive" && a.ConniveNum) {
      allow("ConniveNum");
      r.nums.ConniveNum = amount(a.ConniveNum);
    }
    for (const [predicate, key] of [
      ["IsPresent", "PresentZone"],
      ["ConditionPresent", "ConditionPresentZone"],
    ]) {
      if (!a[predicate] || !a[key]) continue;
      if (
        ["Hand", "Graveyard", "Exile", "Command", "Battlefield"].includes(
          a[key],
        )
      )
        allow(key);
      else r.blocked = true;
    }
    if (op === "Discard") allow("RememberDiscarded");
    if (kind === "on") {
      if (a.PlayerTurn === "True" || a.PlayerTurn === "False")
        allow("PlayerTurn");
      if (a.NoResolvingCheck === "True") allow("NoResolvingCheck");
      if (
        a.ActivatorThisTurnCast &&
        (op === "SpellCast" || op === "SpellCastOrCopy")
      )
        allow("ActivatorThisTurnCast");
      if (op === "AttackersDeclared" || op === "AttackersDeclaredOneTarget") {
        if (
          ["You", "Player", "Opponent", "Player.Opponent"].includes(
            a.AttackingPlayer,
          )
        )
          allow("AttackingPlayer");
        allow("ValidAttackers", "AttackedTarget", "ValidAttackersAmount");
        if (a.AttackedTarget)
          r.filters.AttackedTarget = filter(a.AttackedTarget);
      }
    }
    if (
      op === "Mana" &&
      a.RestrictValid?.split(",").every((s) =>
        /^Spell(?:[.+][a-zA-Z]+)*$/.test(s),
      )
    )
      allow("RestrictValid");
    if (
      a.AITgts &&
      /^[A-Za-z0-9,.+!]+$/.test(a.AITgts) &&
      a.AITgts !== "BetterThanSource"
    ) {
      allow("AITgts");
      r.filters.AITgts = filter(a.AITgts);
    }
    allow("ConditionDescription", "AINoRecursiveCheck");
    if (a.ActivationZone) {
      if (
        a.AB &&
        ["Battlefield", "Graveyard", "Hand", "Command", "Exile"].includes(
          a.ActivationZone,
        )
      )
        allow("ActivationZone");
      else r.blocked = true;
    }
    if (a.Condition || a.Activation) {
      for (const key of ["Condition", "Activation"])
        if (a[key]) {
          if (
            [
              "Kicked",
              "NotKicked",
              "Blessing",
              "Threshold",
              "Delirium",
              "Metalcraft",
              "Hellbent",
              "Revolt",
              "FatefulHour",
              "Monarch",
              "EnduringStory",
              "PlayerTurn",
              "NotPlayerTurn",
            ].includes(a[key])
          )
            allow(key);
          else {
            missing.add(key + " " + a[key]);
            r.blocked = true;
          }
        }
    }
    if (a.TgtZone === "Battlefield" || a.TgtZone === "Graveyard")
      allow("TgtZone");
    if (
      op === "ChangeZone" &&
      a.WithCountersType &&
      supportedCounters.has(normalizeCounter(a.WithCountersType)) &&
      a.Destination === "Battlefield"
    ) {
      a.WithCountersType = normalizeCounter(a.WithCountersType);
      allow("WithCountersType", "WithCountersAmount");
      if (a.WithCountersAmount)
        r.nums.WithCountersAmount = amount(a.WithCountersAmount);
    }
    if (op === "ChangeZone" || op === "ChangeZoneAll") {
      allow("NoReveal");
      if (a.RandomOrder === "True" && a.Destination === "Library")
        allow("RandomOrder");
      if (a.Transformed === "True" && a.Destination === "Battlefield")
        allow("Transformed");
      if (
        a.AddSVars &&
        !a.GainThisAbility &&
        a.AddSVars.split(",").every(
          (k) => aiOnlySVars.has(k.trim()) || !!vars[k.trim()],
        )
      )
        allow("AddSVars");
      if (
        a.WithCountersType &&
        supportedCounters.has(normalizeCounter(a.WithCountersType))
      ) {
        a.WithCountersType = normalizeCounter(a.WithCountersType);
        allow("WithCountersType", "WithCountersAmount");
        if (a.WithCountersAmount)
          r.nums.WithCountersAmount = amount(a.WithCountersAmount);
      }
      if (a.GainControl === "True" || a.GainControl === "False")
        allow("GainControl");
      if (a.AttachedTo && definitions.has(a.AttachedTo)) allow("AttachedTo");
      if (a.LibraryPosition && /^(-1|\d+)$/.test(a.LibraryPosition)) {
        allow("LibraryPosition");
        r.nums.LibraryPosition = +a.LibraryPosition;
      }
    }
    if (
      op === "Mana" &&
      a.RestrictValid &&
      ([
        "CantCastNonArtifactSpells",
        "CumulativeUpkeep",
        "CostContainsX",
      ].includes(a.RestrictValid) ||
        /^(?:Spell|Activated)(?:[.+!][a-zA-Z0-9-]+)*(?:,(?:Spell|Activated)(?:[.+!][a-zA-Z0-9-]+)*)*$/.test(
          a.RestrictValid,
        ))
    )
      allow("RestrictValid");
    if (op === "SpellCast" && a.TargetsValid) {
      allow("TargetsValid");
      r.filters.TargetsValid = filter(a.TargetsValid);
    }
    if (op === "Dig" && a.ForceRevealToController === "True")
      allow("ForceRevealToController");
    if (op === "Continuous" && a.AddSVar) {
      const grantedText = [a.AddAbility, a.AddTrigger, a.AddStaticAbility]
        .filter(Boolean)
        .flatMap((x) => x.split(/\s*(?:,| & )\s*/))
        .map((id) => vars[id.trim()] ?? "")
        .join("\n");
      const svarIds = a.AddSVar.split(/\s*(?:,| & )\s*/).map((s) => s.trim());
      const allHandled = svarIds.every((id) => {
        const val = vars[id];
        if (!val) return false;
        const m = val.match(/^SVar:([^:]+):/);
        if (m && aiOnlySVars.has(m[1])) {
          if (m[1] === "HasAttackEffect") r.attackHint = true;
          return true;
        }
        // Compiler already resolves SVar references inside granted rules at compile time.
        if (
          grantedText &&
          new RegExp(
            "\\b" + id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b",
          ).test(grantedText)
        )
          return true;
        return false;
      });
      if (allHandled) allow("AddSVar");
    }
    if (
      ["ChangeZone", "ChangeZoneAll"].includes(op) &&
      a.Origin === "Battlefield" &&
      a.Destination === "Exile" &&
      a.Duration === "UntilHostLeavesPlay"
    )
      allow("Duration");
    if (op === "Continuous") {
      allow(
        "AddAbility",
        "AddTrigger",
        "AddStaticAbility",
        "AdjustLandPlays",
        "RemoveCardTypes",
        "RemoveCreatureTypes",
        "RemoveLandTypes",
        "RemoveAllAbilities",
        "OverwriteColors",
      );
      if (a.Colors && parseColorMask(a.Colors) >= 0) allow("Colors");
      if (a.AddColor && parseColorMask(a.AddColor) >= 0) allow("AddColor");
      if (a.SetColor && parseColorMask(a.SetColor) >= 0) allow("SetColor");
      for (const id of [a.AddAbility, a.AddTrigger, a.AddStaticAbility]
        .filter(Boolean)
        .flatMap((x) => x.split(/,| & /))) {
        const child = ref(id.trim(), level);
        if (child) (r.grants ??= []).push(child);
      }
      if (a.GainControl === "True") allow("GainControl");
      if (
        a.MayPlay === "True" &&
        ["Exile", "Graveyard"].includes(a.AffectedZone) &&
        (a.Affected?.includes("IsRemembered") ||
          a.Affected?.includes("ExiledWithSource"))
      )
        allow("MayPlay", "AffectedZone");
    }
    if (op === "Animate" || op === "AnimateAll") {
      allow(
        "Types",
        "Keywords",
        "Power",
        "Toughness",
        "RemoveCardTypes",
        "RemoveCreatureTypes",
        "RemoveLandTypes",
        "RemoveAllAbilities",
        "OverwriteColors",
      );
      if (a.Colors && parseColorMask(a.Colors) >= 0) allow("Colors");
      if (a.SetColor && parseColorMask(a.SetColor) >= 0) allow("SetColor");
      if (a.Triggers || a.Abilities || a.StaticAbilities) {
        allow("Triggers", "Abilities", "StaticAbilities");
        for (const id of [a.Triggers, a.Abilities, a.StaticAbilities]
          .filter(Boolean)
          .flatMap((x) => x.split(/,| & /))) {
          const child = ref(id.trim(), level);
          if (child && !(r.grants ??= []).includes(child)) r.grants.push(child);
        }
      }
      for (const k of ["Types", "Keywords"])
        if (a[k]) r.lists[k] = a[k].split(/,| & /).map((x) => x.trim());
      for (const k of ["Power", "Toughness"])
        if (a[k]) r.nums[k] = amount(a[k]);
      for (const key of r.lists.Keywords ?? []) block("kw " + key);
    }
    if (op === "Investigate") {
      tokens.add("c_a_clue_draw");
      if (a.Num) {
        allow("Num");
        r.nums.Num = amount(a.Num);
      }
    }
    if (
      ["Effect", "Animate", "AnimateAll", "Pump", "PumpAll"].includes(op) &&
      [
        "UntilYourNextTurn",
        "UntilYourNextUpkeep",
        "UntilYourNextEndStep",
        "UntilTheEndOfYourNextUntap",
        "UntilUntaps",
        "AsLongAsControl",
        "AsLongAsInPlay",
        "EndOfTurn",
        "UntilHostLeavesPlay",
        "UntilHostLeavesPlayOrEOT",
        "UntilTheEndOfYourNextTurn",
        "UntilEndOfCombat",
        "UntilEndOfTurn",
        "EOT",
        "Permanent",
      ].includes(a.Duration)
    )
      allow("Duration");
    if (op === "Effect") {
      // Name and Image are display metadata (EffectEffect.java:118-163).
      allow(
        "StaticAbilities",
        "Triggers",
        "ReplacementEffects",
        "Name",
        "Image",
        "Unique",
      );
      if (
        !a.EffectOwner ||
        [
          "You",
          "Targeted",
          "TriggeredPlayer",
          "Player",
          "Opponent",
          "Player.Opponent",
        ].includes(a.EffectOwner)
      )
        allow("EffectOwner");
      if (
        a.RememberObjects &&
        a.RememberObjects.split(" & ").every(
          (x) => definitions.has(x.trim()) || x.trim() === "RememberedCard",
        )
      )
        allow("RememberObjects");
      if (["Exile", "Graveyard", "Battlefield"].includes(a.ForgetOnMoved))
        allow("ForgetOnMoved");
      if (["Exile", "Battlefield", "Graveyard"].includes(a.ExileOnMoved))
        allow("ExileOnMoved");
      r.statics = [];
      for (const id of [a.StaticAbilities, a.Triggers, a.ReplacementEffects]
        .filter(Boolean)
        .flatMap((x) => x.split(","))) {
        const child = ref(id.trim(), level);
        if (child) r.statics.push(child);
      }
      if (!r.statics.length) {
        missing.add("fx Effect");
        r.blocked = true;
      }
    }
    if (op === "RepeatEach" && a.RepeatCards) {
      allow("RepeatCards");
      r.filters.RepeatCards = filter(a.RepeatCards);
    }
    if (
      op === "RepeatEach" &&
      ["Player", "Player.Opponent", "Opponent", "You"].includes(a.RepeatPlayers)
    )
      allow("RepeatPlayers");
    if (
      op === "RepeatEach" &&
      ((!a.RepeatCards && !handled.has("RepeatPlayers")) || !a.RepeatSubAbility)
    )
      missing.add("repeat scope");
    if (op === "DigUntil") {
      allow(
        "FoundDestination",
        "RevealedDestination",
        "Valid",
        "RevealedLibraryPosition",
        "FoundLibraryPosition",
      );
      for (const k of ["FoundLibraryPosition", "RevealedLibraryPosition"])
        if (a[k]) r.nums[k] = amount(a[k]);
      for (const k of ["FoundDestination", "RevealedDestination"])
        if (
          a[k] &&
          !["Hand", "Battlefield", "Graveyard", "Exile", "Library"].includes(
            a[k],
          )
        ) {
          missing.add("destination " + a[k]);
          r.blocked = true;
        }
    }
    if (op === "DelayedTrigger" || op === "ImmediateTrigger") {
      if (
        (op === "DelayedTrigger" &&
          a.Mode !== "Phase" &&
          !(
            a.Mode === "ChangesZone" &&
            a.ValidCard === "Card.Self" &&
            a.Origin === "Battlefield"
          )) ||
        !a.Execute
      ) {
        missing.add("delayed " + a.Mode);
        r.blocked = true;
      }
      if (a.TriggerController && definitions.has(a.TriggerController))
        allow("TriggerController");
      if (
        a.RememberObjects &&
        a.RememberObjects.split(" & ").every(
          (x) => definitions.has(x.trim()) || x.trim() === "RememberedCard",
        )
      )
        allow("RememberObjects");
    }
    if (
      op === "CopySpellAbility" &&
      !a.ValidTgts &&
      a.Defined !== "TriggeredSpellAbility" &&
      a.Defined !== "Targeted"
    )
      missing.add("copy nonspell");
    if (op === "BeginPhase") {
      if (a.Phase === "Untap" && a.Skip === "True" && !a.ValidPlayer)
        allow("Skip");
      else {
        r.blocked = true;
        missing.add("replace phase " + a.Phase);
      }
    }
    if (op === "UntapAll") allow("RememberUntapped");
    if (op === "TapAll") allow("RememberTapped");
    if (
      a.UnlessSwitched === "True" &&
      a.UnlessPayer === "You" &&
      a.UnlessResolveSubs === "WhenNotPaid"
    ) {
      const exile = a.UnlessCost?.match(/^ExileFromGrave<(\d+)\/Card>$/);
      if (exile) {
        r.unlessExile = +exile[1];
        allow("UnlessSwitched", "UnlessResolveSubs");
      }
    }
    if (
      a.UnlessCost &&
      kind === "fx" &&
      !r.unlessMana &&
      !r.unlessExile &&
      (!a.UnlessPayer || definitions.has(a.UnlessPayer)) &&
      (!a.UnlessResolveSubs ||
        ["WhenPaid", "WhenNotPaid"].includes(a.UnlessResolveSubs))
    ) {
      if (a.UnlessCost === "X" && vars.X) {
        r.unlessMana = rule("fx", { DB: "Counter", Cost: "0" });
        r.nums.UnlessCost = amount("X");
        allow("UnlessSwitched", "UnlessResolveSubs");
      } else {
        const up = price(a.UnlessCost);
        if (!up.invalid && !up.x) {
          r.unlessPrice = up;
          allow("UnlessSwitched", "UnlessResolveSubs");
        }
      }
    } else if (
      a.UnlessCost &&
      r.unlessMana &&
      (!a.UnlessResolveSubs ||
        ["WhenPaid", "WhenNotPaid"].includes(a.UnlessResolveSubs))
    ) {
      allow("UnlessSwitched", "UnlessResolveSubs");
    }
    // An unsupported target restriction must not shut combat off globally.
    if (
      op === "CantAttackUnless" &&
      ["You", "You,Planeswalker.YouCtrl"].includes(a.Target) &&
      /^(?:X|(?:[WUBRGC]|\d+)(?: (?:[WUBRGC]|\d+))*)$/.test(a.Cost)
    ) {
      allow("Target");
      if (a.Cost === "X") r.nums.AttackCost = amount("X");
    } else if ((a.Target && kind === "static") || op === "CantAttackUnless")
      r.blocked = true;
    if (op === "CantAttack" && a.DefenderNotNearestToYouInChosenDirection)
      r.blocked = true;
    if ((a.Transformed && !handled.has("Transformed")) || a.AttachedToPlayer)
      r.blocked = true;
    for (const key of Object.keys(a)) {
      if (handled.has(key)) continue;
      if (
        !(key === "AffectedZone" && a.AffectedZone === "Battlefield") &&
        !knownFields.has(key) &&
        !numKeys.includes(key) &&
        !listKeys.includes(key)
      )
        missing.add("param " + key);
    }
    for (const key of [
      "ConditionCompare",
      "ConditionSVarCompare",
      "SVarCompare",
      "PresentCompare",
      "RepeatSVarCompare",
      "ActivatorThisTurnCast",
      "BranchConditionSVarCompare",
      "ValidAttackersAmount",
    ]) {
      if (a[key]) {
        const m = a[key].match(/^(GT|GE|LT|LE|EQ|NE)(-?\d+)$/);
        const mx = a[key].match(/^(GT|GE|LT|LE|EQ|NE)([A-Z])$/);
        if (m) r.comparisons[key] = [m[1], +m[2]];
        else if (mx && (mx[2] === "X" || vars[mx[2]])) {
          r.comparisons[key] = [mx[1], NaN];
          r.nums["cmp_" + key] = amount(mx[2]);
        } else {
          missing.add("compare " + a[key]);
          r.blocked = true;
        }
      }
    }
    if (kind === "on" && op === "DamageAll" && a.CombatDamage !== "True")
      missing.add("noncombat damage batches");
    if (a.Defined?.startsWith("Valid "))
      r.filters.Defined = filter(a.Defined.slice(6));
    else if (
      a.Defined &&
      a.Defined !== "TriggeredSourcesController & You" &&
      !definitions.has(a.Defined)
    ) {
      missing.add("defined " + a.Defined);
      r.blocked = true;
    }
    if (
      a.FaceDown ||
      a.FaceDownSetType ||
      (a.UnlessCost &&
        !r.unlessMana &&
        !r.unlessExile &&
        !r.unlessPrice &&
        op !== "Tap" &&
        op !== "Sacrifice")
    )
      r.blocked = true;
    if (
      a.ConditionDefined &&
      ![
        "Remembered",
        "Targeted",
        "Self",
        "Imprinted",
        "ChosenCard",
        "ChosenCards",
      ].includes(a.ConditionDefined)
    ) {
      missing.add("condition " + a.ConditionDefined);
      r.blocked = true;
    }
    if (a.ActivationLimit && a.ActivationLimit !== "1")
      missing.add("limit " + a.ActivationLimit);
    if (a.ResolvedLimit && a.ResolvedLimit !== "1")
      missing.add("limit " + a.ResolvedLimit);
    if (
      op === "Discard" &&
      a.Mode &&
      !["Hand", "TgtChoose", "TgtChooseDiscard", "Random"].includes(a.Mode)
    )
      missing.add("discard " + a.Mode);

    if (a.ValidResult) r.results = a.ValidResult.split(",").map(Number);
    if (
      a.ValidPlayer &&
      ![
        "You",
        "Opponent",
        "Player",
        "Player.Opponent",
        "Player.Other",
        "Player.ActivePlayer",
        "Player.NonActive",
        "Opponent.Active",
        "Player.IsRemembered",
        "Player.Chosen",
        "Player.NotChosen",
        "Player.EnchantedBy",
        "EnchantedPlayer",
      ].includes(a.ValidPlayer)
    ) {
      missing.add("player " + a.ValidPlayer);
      r.blocked = true;
    }
    if (
      a.TriggerZones &&
      !a.TriggerZones.split(",").every((z) =>
        [
          "Battlefield",
          "Graveyard",
          "Hand",
          "Exile",
          "Command",
          "Stack",
        ].includes(z.trim()),
      )
    ) {
      missing.add("zone " + a.TriggerZones);
      r.blocked = true;
    }
    if (
      a.EffectZone &&
      a.EffectZone !== "Battlefield" &&
      !(op === "Continuous" && a.EffectZone === "Graveyard") &&
      !(
        op === "Continuous" &&
        a.MayPlay === "True" &&
        a.EffectZone === "Exile"
      ) &&
      op !== "ReduceCost" &&
      op !== "RaiseCost" &&
      op !== "CastWithFlash" &&
      op !== "CantBeCast" &&
      !(op === "AlternativeCost" && a.EffectZone === "All")
    )
      missing.add("zone " + a.EffectZone);
    if (
      a.AB &&
      a.Cost &&
      op === "Mana" &&
      ((!r.price.tap && !r.price.sac && !r.price.isLoyalty) ||
        r.price.tapOthers ||
        r.price.exile ||
        r.price.discardSelf ||
        r.price.counter ||
        r.price.mana.pips.length ||
        r.price.mana.generic > 1 ||
        r.price.x ||
        r.price.discard ||
        r.price.sacrifice)
    ) {
      if (r.price.invalid || a.RestrictValid || r.price.x) {
        missing.add("mana cost");
        r.blocked = true;
      } else r.manualMana = true;
    }
    if (
      a.UnlessCost &&
      ["Tap", "Sacrifice"].includes(op) &&
      a.UnlessPayer === "You" &&
      /^Reveal<1\/[^>]+>$/.test(a.UnlessCost)
    ) {
      r.filters.RevealPayment = filter(
        a.UnlessCost.slice(9, -1).split("/")[0].replaceAll(";", ","),
      );
    } else if (a.UnlessCost && op === "Sacrifice") {
      if (
        a.UnlessPayer !== "You" ||
        !/^(?:[WUBRGC]|\d+)(?: (?:[WUBRGC]|\d+))*$/.test(a.UnlessCost)
      ) {
        missing.add("unless " + a.UnlessCost);
        r.blocked = true;
      } else r.price = price(a.UnlessCost);
    } else if (
      a.UnlessCost &&
      !r.unlessMana &&
      !r.unlessExile &&
      !r.unlessPrice
    ) {
      if (op === "Tap" && /^PayLife<\d+>$/.test(a.UnlessCost))
        r.price = price(a.UnlessCost);
      else missing.add("unless " + a.UnlessCost);
    }

    if (a.ExtraPhase && a.ExtraPhase !== "Combat") {
      missing.add("phase " + a.ExtraPhase);
      r.blocked = true;
    }
    if (a.TokenOwner && !definitions.has(a.TokenOwner)) {
      r.blocked = true;
      missing.add("owner " + a.TokenOwner);
    }
    if (a.CounterType) {
      a.CounterType = normalizeCounter(a.CounterType);
      if (
        !supportedCounters.has(a.CounterType) &&
        !(op === "RemoveCounter" && ["Any", "All"].includes(a.CounterType))
      )
        missing.add("counter " + a.CounterType);
    }
    for (const k of filterKeys)
      if (
        a[k] &&
        !(
          op === "ManaReflected" &&
          k === "Valid" &&
          a[k] === "Defined.Imprinted"
        ) &&
        !(
          (op === "AddCounter" || op === "ReplaceCounter") &&
          k === "ValidSource" &&
          ["You", "Opponent", "Player"].includes(a[k])
        )
      )
        r.filters[k] = filter(a[k]);
    for (const k of numKeys) {
      if (
        (op === "Pump" || op === "PumpAll") &&
        (k === "NumAtt" || k === "NumDef") &&
        a[k] === "Double"
      )
        continue;
      if (a[k]) r.nums[k] = amount(a[k]);
    }
    if (a.Mode === "Continuous" && a.AdjustLandPlays)
      r.nums.AdjustLandPlays =
        a.AdjustLandPlays === "Unlimited"
          ? Infinity
          : amount(a.AdjustLandPlays);

    for (const k of listKeys)
      if (a[k]) r.lists[k] = a[k].split(/\s*(?:,| & )\s*/);
    for (const id of r.lists.TokenScript ?? []) tokens.add(id);
    for (const key of [
      "KW",
      "KWChoice",
      "AddKeyword",
      "RemoveKeyword",
      "AddKeywords",
      "PumpKeywords",
      "AddKWs",
    ])
      for (const kw of r.lists[key] ?? []) {
        if (key === "AddKeyword" && kw === "Melee" && op === "Continuous")
          (r.grants ??= []).push(melee());
        if (kw.startsWith("Miracle:") && r.miracle !== undefined)
          block("kw Miracle");
        else if (kw.startsWith("Affinity:")) block("kw Affinity");
        else if (kw.startsWith("Ward:")) {
          const wcost = price(kw.split(":")[1]);
          if (wcost.invalid || wcost.x || wcost.sac || wcost.tap)
            missing.add("kw " + kw);
          else block("kw Ward");
        } else if (kw.startsWith("Toxic:")) {
          if (/^\d+$/.test(kw.slice(6))) block("kw Toxic");
          else missing.add("kw " + kw);
        } else if (kw.startsWith("Casualty:")) {
          if (/^\d+$/.test(kw.slice(9))) block("kw Casualty");
          else missing.add("kw " + kw);
        } else block("kw " + kw);
      }
    if (
      op === "PutCounter" &&
      a.Choices &&
      !a.ChoiceAmount &&
      !a.Chooser &&
      !a.Defined &&
      !a.ValidTgts &&
      !a.DividedAsYouChoose
    )
      r.filters.Choices = filter(a.Choices);
    const checkFilter = (group: Filter, skipAbility = false) => {
      for (const clause of group)
        for (const t of clause) {
          const dyn = t.key.match(
            /^(cmc|power|toughness|life)(GT|GE|LT|LE|EQ|NE)([A-Z]|\d+)$/,
          );
          if (dyn && (dyn[3] === "X" || vars[dyn[3]] || /^\d+$/.test(dyn[3]))) {
            t.op = dyn[2];
            t.key = dyn[1];
            t.tk = 19;
            t.threshold = amount(dyn[3]);
          } else if (
            !skipAbility &&
            UNSUPPORTED_FILTER_KEYS.has(t.key)
          ) {
            missing.add("filter " + t.key);
          } else if (
            !t.op &&
            !/^[A-Z][a-zA-Z-]*$/.test(t.key) &&
            !SPECIAL_FILTER_KEYS.has(t.key) &&
            !(t.key.startsWith("named") && t.key.length > 5) &&
            ![
              "token",
              "withMostLife",
              "isMonarch",
              "attacking",
              "withFlying",
              "withoutFlying",
              "blocking",
              "tapped",
              "untapped",
              "counters_GE1_P1P1",
            ].includes(t.key)
          )
            missing.add("filter " + t.key);
        }
    };
    const checkAmountFilters = (a: Amount | undefined) => {
      if (!a || typeof a === "number") return;
      if (a.filter) checkFilter(a.filter);
      checkAmountFilters(a.base);
      checkAmountFilters(a.by);
    };
    for (const [k, group] of Object.entries(r.filters))
      checkFilter(
        group,
        k === "ValidSA" || k === "ValidSpell" || k === "RestrictValid",
      );
    for (const val of Object.values(r.nums)) checkAmountFilters(val);
    if (
      a.ValidResult &&
      !r.results?.every(Number.isFinite) &&
      a.ValidResult !== "Highest"
    )
      missing.add("result " + a.ValidResult);
    if (
      a.Mode === "Continuous" &&
      a.SetMaxHandSize &&
      a.SetMaxHandSize !== "Unlimited"
    )
      missing.add("hand size " + a.SetMaxHandSize);
    if (a.Event === "RollDice" && a.ValidPlayer !== "You")
      missing.add("replace other roll");
    if (op === "RollDice" && a.Event && r.level > 1)
      missing.add("class replacement");
    if (a.Event === "Moved" && !a.ReplaceWith)
      missing.add("replacement without effect");
    if (a.Produced) {
      const parts = words(a.Produced),
        combo = parts[0] === "Combo";
      const masks = parts
        .slice(combo ? 1 : 0)
        .map(
          (p) =>
            bits[p] ??
            (p === "Any"
              ? 31
              : p === "ColorIdentity"
                ? 64
                : ["Chosen", "ChosenColor"].includes(p)
                  ? 128
                  : 0),
        );
      if (masks.includes(0)) missing.add("mana " + a.Produced);
      r.produce = combo ? [masks.reduce((n, b) => n | b, 0)] : masks;
    }

    if (
      a.TargetType &&
      a.TargetType !== "Spell" &&
      !(
        ["Counter", "ChangeTargets", "CopySpellAbility"].includes(op) &&
        r.lists.TargetType.every((k) =>
          /^(?:Spell|Activated|Triggered|SpellAbility)(?:\.(?:YouCtrl|OppCtrl|singleTarget))?$/.test(
            k,
          ),
        )
      )
    ) {
      missing.add("target " + a.TargetType);
      r.blocked = true;
    }
    if (
      a.Phase &&
      ![
        "Untap",
        "Upkeep",
        "Draw",
        "Main1",
        "BeginCombat",
        "EndCombat",
        "Main2",
        "End of Turn",
      ].includes(a.Phase)
    )
      missing.add("phase " + a.Phase);

    if (
      a.Mode === "Continuous" &&
      a.AffectedZone &&
      a.AffectedZone !== "Battlefield" &&
      !a.MayPlay &&
      !handled.has("MayLookAt") &&
      !handled.has("AffectedZone")
    )
      r.blocked = true;
    if (a.Cost && a.AB && r.price.invalid) r.blocked = true;
    if (
      a.Mode &&
      kind === "fx" &&
      !["Discard", "DelayedTrigger", "SetState"].includes(op)
    )
      missing.add("mode " + a.Mode);
    if (a.Duration && op === "GainControl") {
      missing.add("temporary control");
      r.blocked = true;
    }
    if (a.Attacking === "False" || a.TokenAttacking === "False")
      missing.add("conditional attacking");
    if (
      a.AB === "ManaReflected" &&
      !["Produce", "Is"].includes(a.ReflectProperty)
    ) {
      missing.add("reflect " + a.ReflectProperty);
      r.blocked = true;
    }
    if (op === "ManaReflected" && !a.AB && a.ReflectProperty !== "Produced") {
      missing.add("mana outside activation");
      r.blocked = true;
    }
    if (op === "ReplaceEffect") {
      if (
        (a.VarName === "Number" &&
          a.VarValue === "ReplaceCount$Number/Plus.1") ||
        (a.VarName === "Ignore" && a.VarValue === "ReplaceCount$Ignore/Plus.1")
      ) {
        // Die-roll replacement
      } else if (
        ["DamageAmount", "LifeGained", "NumCards"].includes(a.VarName) &&
        a.VarValue
      ) {
        r.nums.VarValue = amount(a.VarValue);
      } else {
        missing.add("replace variable " + a.VarName);
        r.blocked = true;
      }
    }
    if (a.Mode === "Continuous" && a.GainControl === "False") r.blocked = true;
    if (
      a.ValidActivatingPlayer &&
      ![
        "You",
        "Opponent",
        "Player",
        "Player.Opponent",
        "Player.Other",
        "Player.ActivePlayer",
        "Player.NonActive",
        "Player.EnchantedBy",
        "EnchantedPlayer",
      ].includes(a.ValidActivatingPlayer)
    ) {
      missing.add("activator " + a.ValidActivatingPlayer);
      r.blocked = true;
    }
    if (op === "GainControl" && a.LoseControl && !handled.has("LoseControl")) {
      missing.add("temporary control");
      r.blocked = true;
    }
    if (
      a.Origin &&
      ["ChangeZone", "ChangeZoneAll"].includes(op) &&
      !a.Origin.split(",").every((z) =>
        [
          "Library",
          "Hand",
          "Battlefield",
          "Graveyard",
          "Command",
          "Exile",
          "Stack",
          "Any",
          "All",
        ].includes(z.trim()),
      )
    ) {
      missing.add("origin " + a.Origin);
      r.blocked = true;
    }
    if (
      a.Destination &&
      ["ChangeZone", "ChangeZoneAll"].includes(op) &&
      !["Library", "Hand", "Battlefield", "Graveyard", "Exile"].includes(
        a.Destination,
      )
    ) {
      missing.add("destination " + a.Destination);
      r.blocked = true;
    }
    if (op === "ChangeZone" && a.Origin === "Exile" && a.ChangeType) {
      missing.add("exile search");
      r.blocked = true;
    }
    if (a.AB && a.AB !== "Mana" && a.AB !== "ManaReflected" && !a.Cost) {
      missing.add("missing activation cost");
      r.blocked = true;
    }
    if (a.Type === "Number" && !Number.isFinite(+a.Expression))
      missing.add("nonliteral store");
    if (a.Sides && a.ChosenSVar) missing.add("chosen die");
    if (op === "RollDice" && kind === "fx" && !a.Sides)
      missing.add("unspecified die");
    if (
      a.ValidPlayers &&
      ![
        "Opponent",
        "Player",
        "Player.Opponent",
        "Player.Other",
        "You",
        "Player.EnchantedBy",
        "EnchantedPlayer",
      ].includes(a.ValidPlayers)
    )
      missing.add("players " + a.ValidPlayers);

    if (a.Attacked) r.filters.Attacked = filter(a.Attacked);
    if (op === "Attacks") allow("AttackDifferentPlayers");
    if (
      a.TargetType === "Spell" &&
      !["Counter", "CopySpellAbility", "ChangeTargets"].includes(op)
    )
      missing.add("spell target");
    if (
      a.DamageSource &&
      a.DamageSource !== "TriggeredCard" &&
      a.DamageSource !== "Self" &&
      a.DamageSource !== "ParentTarget"
    )
      missing.add("source " + a.DamageSource);
    if (
      a.ChangeType &&
      a.ChangeType.includes("IsRemembered") &&
      !a.Origin?.split(",").every((z) =>
        [
          "Library",
          "Graveyard",
          "Exile",
          "Hand",
          "Battlefield",
          "Any",
          "All",
        ].includes(z.trim()),
      )
    )
      missing.add("remembered search");
    if (op === "Venture" || op === "TakeInitiative")
      tokens.add(op === "Venture" ? "r_1_1_goblin" : "c_a_treasure_sac");

    if (a.ActivationLimit && a.AB && a.ActivationLimit !== "1")
      missing.add("activation limit");

    if (
      a.TgtZone &&
      a.TgtZone !== "Graveyard" &&
      a.TgtZone !== "Battlefield" &&
      !handled.has("TgtZone")
    )
      r.blocked = true;
    if (op === "Mana" && a.RestrictValid) {
      // Cost filters can describe either the spell or the source of an activation.
      const restrictions = filter(a.RestrictValid);
      for (const group of restrictions) {
        const role = group[0].key;
        if (role !== "Activated" && role !== "Spell") continue;
        const rest = group.slice(1);
        if (rest.length) checkFilter([rest]);
        (r.filters[role] ??= []).push(rest);
      }
    }
    if (op === "Mana" && a.RestrictValid)
      r.filters.RestrictValid = filter(a.RestrictValid);
    if (
      a.TokenAttacking &&
      !["TriggeredDefender", "TriggeredAttackedTarget", "True"].includes(
        a.TokenAttacking,
      )
    )
      missing.add("attacking destination");
    if (a.RememberLKI && op !== "ChangeZone") missing.add("remember LKI");
    if (a.Attacking && !["TriggeredDefender", "True"].includes(a.Attacking))
      missing.add("attacking destination");

    if (
      a.Mode === "Continuous" &&
      a.AffectedZone &&
      a.AffectedZone !== "Battlefield" &&
      !a.MayPlay &&
      !handled.has("MayLookAt") &&
      !handled.has("AffectedZone")
    )
      missing.add("zone " + a.AffectedZone);
    if (a.Mode === "Continuous" && a.AddType === "AllBasicLandType")
      r.lists.AddType = ["Island", "Forest", "Mountain", "Plains", "Swamp"];
    if (
      a.DefinedPlayer &&
      a.DefinedPlayer !== "TargetedController" &&
      !handled.has("DefinedPlayer")
    )
      missing.add("defined player " + a.DefinedPlayer);
    if (a.Type === "Number" && !Number.isFinite(+a.Expression))
      r.blocked = true;

    if (
      (a.Populate && op !== "CopyPermanent") ||
      (a.NumCopies && op !== "CopyPermanent") ||
      (a.Choices &&
        !r.filters.Choices &&
        ![
          "Charm",
          "GenericChoice",
          "Clone",
          "ChooseCard",
          "ChoosePlayer",
          "Vote",
          "GainControl",
        ].includes(op)) ||
      (a.RepeatSubAbility && op !== "RepeatEach")
    )
      missing.add("choice " + op);
    if (
      a.StoreSVar ||
      (op === "StoreSVar" &&
        !["Number", "Calculate", "CountSVar"].includes(a.Type))
    )
      missing.add("store " + a.Type);
    if (op === "ReplaceToken" && a.Type === "Amount" && a.Amount) {
      if (["Thrice", "HalfDown"].includes(a.Amount))
        missing.delete("variable " + a.Amount);
      else {
        missing.add("token multiplier " + a.Amount);
        r.blocked = true;
      }
    }
    r.next = ref(a.SubAbility, level);
    r.run = ref(a.Execute ?? a.ReplaceWith ?? a.RepeatSubAbility, level);
    if (kind === "replace" && op === "Moved") {
      const okDest =
        a.Destination === "Battlefield"
          ? r.run &&
            !r.run.blocked &&
            [
              "Tap",
              "Untap",
              "PutCounter",
              "Animate",
              "Clone",
              "ChooseType",
              "ChooseColor",
            ].includes(r.run.op)
          : r.run &&
            !r.run.blocked &&
            r.run.op === "ChangeZone" &&
            r.run.args.Defined === "ReplacedCard" &&
            ["Exile", "Library", "Hand", "Graveyard"].includes(
              r.run.args.Destination,
            );
      const okExtras =
        !a.ValidStackSa &&
        !a.ValidCause &&
        !a.Fizzle &&
        !a.Cycling &&
        !a.Discard &&
        !a.FoundSearchingLibrary &&
        (!a.ActiveZones ||
          ["Battlefield", "Command", "All"].includes(a.ActiveZones));
      if (!okDest || !okExtras) {
        missing.add("replace other move");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "AddCounter" && a.ReplaceWith) {
      if (!r.run || r.run.blocked || r.run.op !== "ReplaceCounter") {
        missing.add("replace AddCounter variant");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "GainLife" && a.ReplaceWith) {
      if (!r.run || r.run.blocked) {
        missing.add("replace GainLife variant");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "Draw" && a.ReplaceWith) {
      if (!r.run || r.run.blocked) {
        missing.add("replace Draw variant");
        r.blocked = true;
      }
    }
    if (kind === "replace" && op === "DamageDone" && a.ReplaceWith) {
      const okRun =
        r.run &&
        !r.run.blocked &&
        ((r.run.op === "ReplaceEffect" &&
          r.run.args.VarName === "DamageAmount") ||
          (a.Prevent === "True" &&
            ["GainLife", "PutCounter", "Draw"].includes(r.run.op)));
      if (!okRun) {
        missing.add("replace DamageDone variant");
        r.blocked = true;
      }
    }
    if (op === "Repeat") {
      // A loop is only executable when the controlling variable can be
      // updated by our interpreter. Never substitute zero for a missing guard.
      let writes = false;
      for (let step = r.run; step; step = step.next) {
        if (step.blocked) break;
        if (
          step.op === "StoreSVar" &&
          step.args.SVar === a.RepeatCheckSVar &&
          ["Number", "Calculate", "CountSVar"].includes(step.args.Type)
        )
          writes = true;
      }
      if (!writes || a.RepeatPresent || a.RepeatDefined || a.MaxRepeat) {
        missing.add("repeat condition");
        r.blocked = true;
      }
    }
    for (const id of (["Charm", "GenericChoice", "Vote"].includes(op)
      ? a.Choices?.split(",")
      : []) ?? []) {
      const child = ref(id.trim(), level);
      if (child) r.choices.push(child);
    }
    for (const range of a.ResultSubAbilities?.split(",") ?? []) {
      const [key, id] = range.trim().split(":"),
        [lo, hi] = key.split("-").map(Number),
        run = ref(id, level);
      if (run)
        r.rolls.push({
          lo: key === "Else" ? -Infinity : lo,
          hi: key === "Else" ? Infinity : (hi ?? lo),
          run,
        });
    }
    r.rolls.sort((x, y) => y.lo - x.lo);
    if (op === "Mana" && r.next) {
      if (["DealDamage", "GainLife"].includes(r.next.op)) {
        // Handled inline by automatic mana planner
      } else if (
        !r.next.blocked &&
        [
          "LoseLife",
          "PutCounter",
          "Draw",
          "Pump",
          "Mill",
          "Scry",
          "Surveil",
          "Effect",
          "DelayedTrigger",
          "ImmediateTrigger",
          "Mana",
          "Sacrifice",
        ].includes(r.next.op)
      ) {
        r.manualMana = true;
      } else missing.add("mana subability");
    }
    if (r.kind === "static" && !r.blocked) {
      if (r.op === "Continuous") {
        let mask = 0;
        if (a.GainControl) mask |= 1;
        if (
          r.lists.AddType ||
          r.lists.RemoveType ||
          a.AddAllCreatureTypes ||
          a.RemoveCardTypes ||
          a.RemoveCreatureTypes ||
          a.RemoveLandTypes ||
          a.Colors ||
          a.AddColor ||
          a.SetColor ||
          a.OverwriteColors
        )
          mask |= 2;
        if (
          r.lists.AddKeyword ||
          r.lists.RemoveKeyword ||
          a.AddHiddenKeyword ||
          a.RemoveAllAbilities ||
          r.grants ||
          r.attackHint ||
          a.Goad
        )
          mask |= 4;
        if (a.SetPower || a.SetToughness) mask |= 8;
        if (a.AddPower || a.AddToughness) mask |= 16;
        r.layerMask = mask;
      }
      const sf =
        r.op === "Continuous"
          ? r.filters.Affected
          : (r.filters.ValidAttacker ?? r.filters.ValidCard);
      if (
        !sf ||
        (sf.length === 1 &&
          sf[0].some(
            (t) => (t.key === "Self" || t.key === "StrictlySelf") && !t.not,
          ))
      )
        r.selfOnly = true;
      else if (sf.length === 1 && sf[0].some((t) => t.tk === 11 && !t.not))
        r.attachedOnly = true;
      else if (sf.every((g) => g.some((t) => t.tk === 2 && !t.not)))
        r.youCtrlOnly = true;
    }
    r.hasCondition = Boolean(
      a.PlayerTurn ||
        a.ConditionPlayerTurn ||
        a.OpponentTurn ||
        r.lists.Phases ||
        r.lists.ConditionPhases ||
        r.lists.ActivationPhases ||
        a.ActivationFirstCombat ||
        a.ConditionFirstCombat ||
        a.FirstCombat ||
        a.Revolt ||
        a.Hellbent ||
        a.Threshold ||
        a.Metalcraft ||
        a.Delirium ||
        a.FatefulHour ||
        a.Monarch ||
        a.Blessing ||
        a.Bloodthirst ||
        a.EnduringStory ||
        a.Condition ||
        a.Activation ||
        a.CheckDefinedPlayer ||
        r.nums.CheckSVar !== undefined ||
        r.nums.ConditionCheckSVar !== undefined ||
        r.filters.IsPresent ||
        r.filters.ConditionPresent,
    );
    return r;
  }
  const wards: Rule[] = [],
    protection: Filter[] = [];
  let dredge: number | undefined,
    overloadPrice: Price | undefined,
    overload: Script["overload"];
  let hideaway: number | undefined;
  let morph: Rule | undefined,
    unearth: Rule | undefined,
    kicker: Price | undefined,
    evoke: Price | undefined,
    offspring: Price | undefined,
    buyback: Price | undefined,
    dash: Price | undefined,
    moreThanMeets: Price | undefined,
    spectacle: Price | undefined,
    surge: Price | undefined,
    warp: Price | undefined,
    openingHand: Rule | undefined,
    webSlinging: Price | undefined,
    miracle: Price | undefined,
    madness: Price | undefined,
    mayhem: Price | undefined,
    echo: Price | undefined,
    cumulativeUpkeep: Price | undefined,
    altAdditional: [Price, Price] | undefined,
    toxic: number | undefined,
    partner: string | undefined;
  const rules: Rule[] = [],
    keywords: string[] = [];
  for (const [key, v] of roots) {
    if (key === "K") {
      const [kw, arg, value, extra] = v.split(":");
      if (
        kw === "HIDDEN CARDNAME can't block." ||
        kw === "HIDDEN CARDNAME can't attack."
      ) {
        rules.push(
          rule("static", {
            Mode:
              kw === "HIDDEN CARDNAME can't block."
                ? "CantBlock"
                : "CantAttack",
            ValidCard: "Card.Self",
          }),
        );
        continue;
      }
      if (kw === "Hexproof" && arg) {
        missing.add("restricted hexproof");
        continue;
      }
      if (kw === "Partner with" && arg) {
        partner = arg;
        block("kw Partner");
        continue;
      }
      block("kw " + kw);
      keywords.push(kw);
      if (kw === "Overload") overloadPrice = price(arg);
      else if (kw === "Dredge") {
        if (/^\d+$/.test(arg)) dredge = +arg;
        else missing.add("dredge count");
      } else if (kw === "Living Weapon") {
        const trigger = rule("on", {
          Mode: "ChangesZone",
          Destination: "Battlefield",
          ValidCard: "Card.Self",
        });
        trigger.run = rule("fx", {
          DB: "Token",
          TokenScript: "b_0_0_phyrexian_germ",
          TokenOwner: "You",
          RememberTokens: "True",
        });
        trigger.run.next = rule("fx", { DB: "Attach", Defined: "Remembered" });
        rules.push(trigger);
      } else if (kw === "Hideaway") {
        if (/^\d+$/.test(arg)) hideaway = +arg;
        else missing.add("hideaway count");
      } else if (kw === "Ward") {
        const ward = rule("fx", { DB: "Counter", Cost: arg });
        if (
          !arg ||
          ward.price.invalid ||
          ward.price.x ||
          ward.price.sac ||
          ward.price.tap
        )
          missing.add("ward cost");
        else wards.push(ward);
      } else if (kw === "Toxic") {
        if (/^\d+$/.test(arg)) toxic = (toxic ?? 0) + +arg;
        else missing.add("toxic amount");
      } else if (kw === "Firebending") {
        if (arg) {
          const trig = rule("on", { Mode: "Attacks", ValidCard: "Card.Self" });
          trig.run = rule("fx", {
            DB: "Mana",
            Produced: "R",
            Amount: arg,
          });
          rules.push(trig);
        } else missing.add("firebending amount");
      } else if (kw === "Offspring") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("offspring cost");
        else offspring = k;
      } else if (kw === "Buyback") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("buyback cost");
        else buyback = k;
      } else if (kw === "Dash") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("dash cost");
        else dash = k;
      } else if (kw === "More Than Meets the Eye") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("more than meets cost");
        else moreThanMeets = k;
      } else if (kw === "Saddle") {
        if (/^\d+$/.test(arg)) {
          const ab = rule("fx", {
            AB: "AlterAttribute",
            Cost: "0",
            Defined: "Self",
            Attributes: "Saddled",
            SorcerySpeed: "True",
          });
          ab.price.crew = +arg;
          ab.price.isSaddle = true;
          rules.push(ab);
        } else missing.add("saddle amount");
      } else if (kw === "Casualty") {
        if (/^\d+$/.test(arg))
          keywords[keywords.length - 1] = "Casualty:" + arg;
        else missing.add("casualty amount");
      } else if (kw === "Modular") {
        if (/^\d+$/.test(arg)) {
          rules.push(
            rule("enter", {
              DB: "PutCounter",
              Defined: "Self",
              CounterType: "P1P1",
              CounterNum: arg,
            }),
          );
          const tr = rule("on", {
            Mode: "ChangesZone",
            Origin: "Battlefield",
            Destination: "Graveyard",
            ValidCard: "Card.Self",
          });
          tr.run = rule("fx", {
            DB: "PutCounter",
            ValidTgts: "Artifact.Creature+YouCtrl",
            CounterType: "P1P1",
            CounterNum: "TriggeredCardLKICopy$CardCounters.P1P1",
          });
          rules.push(tr);
        } else missing.add("modular amount");
      } else if (kw === "Fabricate") {
        if (/^\d+$/.test(arg)) {
          tokens.add("c_1_1_a_servo");
          const tr = rule("on", {
            Mode: "ChangesZone",
            Destination: "Battlefield",
            ValidCard: "Card.Self",
          });
          const opt1 = rule("fx", {
            DB: "PutCounter",
            Defined: "Self",
            CounterType: "P1P1",
            CounterNum: arg,
          });
          const opt2 = rule("fx", {
            DB: "Token",
            TokenScript: "c_1_1_a_servo",
            TokenAmount: arg,
            TokenOwner: "You",
          });
          const gc = rule("fx", { DB: "GenericChoice" });
          gc.choices.push(opt1, opt2);
          tr.run = gc;
          rules.push(tr);
        } else missing.add("fabricate amount");
      } else if (kw === "Soulshift") {
        if (/^\d+$/.test(arg)) {
          const tr = rule("on", {
            Mode: "ChangesZone",
            Origin: "Battlefield",
            Destination: "Graveyard",
            ValidCard: "Card.Self",
          });
          tr.run = rule("fx", {
            DB: "ChangeZone",
            Origin: "Graveyard",
            Destination: "Hand",
            ValidTgts: "Spirit.YouOwn+cmcLE" + arg,
          });
          rules.push(tr);
        } else missing.add("soulshift amount");
      } else if (kw === "Bushido") {
        if (/^\d+$/.test(arg)) {
          for (const mode of ["Blocks", "AttackerBlocked"]) {
            const tr = rule("on", { Mode: mode, ValidCard: "Card.Self" });
            tr.run = rule("fx", {
              DB: "Pump",
              Defined: "Self",
              NumAtt: "+" + arg,
              NumDef: "+" + arg,
            });
            rules.push(tr);
          }
        } else missing.add("bushido amount");
      } else if (kw === "Backup") {
        // CardFactoryUtil builds a targeted entry trigger and grants the
        // referenced ability only when the recipient is another creature.
        if (!/^\d+$/.test(arg) || !vars[value]) {
          missing.add("backup format");
          continue;
        }
        const tr = rule("on", {
          Mode: "ChangesZone",
          Destination: "Battlefield",
          ValidCard: "Card.Self",
          TriggerDescription: "Backup " + arg,
        });
        tr.run = rule("fx", {
          DB: "PutCounter",
          CounterNum: arg,
          CounterType: "P1P1",
          ValidTgts: "Creature",
        });
        tr.run.next = rule("fx", {
          ...fields(vars[value]),
          ConditionDefined: "Targeted",
          ConditionPresent: "Card.Other",
          Defined: "Targeted",
        });
        rules.push(tr);
      } else if (kw === "Evolve") {
        const tr = rule("on", {
          Mode: "ChangesZone",
          Destination: "Battlefield",
          ValidCard: "Creature.Other+YouCtrl",
        });
        tr.args.EvolveCheck = "True";
        tr.run = rule("fx", {
          DB: "PutCounter",
          Defined: "Self",
          CounterType: "P1P1",
          CounterNum: "1",
        });
        rules.push(tr);
      } else if (kw === "MayEffectFromOpeningHand") {
        if (arg === "FromHand") {
          const child = ref(arg, 1);
          if (child && !child.blocked) openingHand = child;
          else missing.add("opening hand variant");
        } else missing.add("opening hand variant");
      } else if (kw === "Spectacle") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("spectacle cost");
        else spectacle = k;
      } else if (kw === "Surge") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("surge cost");
        else surge = k;
      } else if (kw === "Station") {
        const st = rule("fx", {
          AB: "PutCounter",
          Cost: "tapXType<1/Creature.Other+YouCtrl>",
          Defined: "Self",
          CounterType: "CHARGE",
          CounterNum: "1",
          SorcerySpeed: "True",
        });
        st.args.StationPower = "True";
        rules.push(st);
      } else if (kw === "Extort") {
        const trig = rule("on", {
          Mode: "SpellCast",
          ValidCard: "Card",
          ValidActivatingPlayer: "You",
        });
        trig.run = rule("fx", {
          AB: "LoseLife",
          Cost: "W/B",
          Defined: "Player.Opponent",
          LifeAmount: "1",
        });
        trig.run.args.ExtortDrain = "True";
        rules.push(trig);
      } else if (kw === "Riot") {
        rules.push(rule("enter", { DB: "Riot", Defined: "Self" }));
      } else if (kw === "Warp") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("warp cost");
        else warp = k;
      } else if (kw === "Web-slinging") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("web-slinging cost");
        else
          webSlinging = {
            ...k,
            returnPerm: { count: 1, filter: filter("Creature.tapped+YouCtrl") },
          };
      } else if (kw === "Miracle") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("miracle cost");
        else miracle = k;
      } else if (kw === "Madness") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("madness cost");
        else madness = k;
      } else if (kw === "Mayhem") {
        const k = price(arg ?? data.ManaCost);
        if (k.invalid || value) missing.add("mayhem cost");
        else mayhem = k;
      } else if (kw === "Echo") {
        const k = price(arg ?? data.ManaCost);
        if (k.invalid || value) missing.add("echo cost");
        else echo = k;
      } else if (kw === "Cumulative upkeep") {
        const k = price(arg);
        if (
          !arg ||
          k.invalid ||
          k.x ||
          k.sac ||
          k.tap ||
          k.discard ||
          k.sacrifice ||
          k.exile ||
          k.tapOthers ||
          k.returnPerm ||
          k.returnSelf
        )
          missing.add("cumulative upkeep cost");
        else cumulativeUpkeep = k;
      } else if (kw === "AlternateAdditionalCost") {
        const a1 = price(arg),
          a2 = price(value);
        if (!arg || !value || a1.invalid || a2.invalid || extra)
          missing.add("alternate additional cost");
        else altAdditional = [a1, a2];
      } else if (kw === "Kicker" || kw === "Multikicker") {
        const k = price(arg);
        if (
          !arg ||
          k.invalid ||
          k.discard ||
          k.sac ||
          k.tap ||
          k.exile ||
          k.counter ||
          k.tapOthers ||
          k.sacrifice ||
          k.life ||
          k.x ||
          value ||
          kicker
        )
          missing.add("kicker cost");
        else kicker = k;
      } else if (kw === "Evoke") {
        const k = price(arg);
        if (!arg || k.invalid || value) missing.add("evoke cost");
        else evoke = k;
      } else if (kw === "Morph" || kw === "Megamorph" || kw === "Disguise") {
        morph = rule("fx", { DB: "Animate", Cost: arg });
        if (!arg || value) missing.add("morph variant");
      } else if (kw === "Unearth") {
        unearth = rule("fx", {
          DB: "ChangeZone",
          Cost: arg,
          Origin: "Graveyard",
          Destination: "Battlefield",
          Defined: "Self",
        });
        if (value) missing.add("unearth variant");
      } else if (kw === "Encore") {
        if (!arg || value || price(arg).invalid) missing.add("kw " + v);
        else
          rules.push(
            rule("fx", {
              AB: "CopyPermanent",
              Cost: arg + " ExileFromGrave<1/CARDNAME>",
              ActivationZone: "Graveyard",
              SorcerySpeed: "True",
              Defined: "Self",
              PumpKeywords: "Haste",
              ForEach: "Opponent",
              AtEOT: "Sacrifice",
            }),
          );
      } else if (kw === "Graft") {
        if (!/^\d+$/.test(arg ?? "") || value) missing.add("kw " + v);
        else {
          rules.push(
            rule("enter", {
              DB: "PutCounter",
              Defined: "Self",
              CounterType: "P1P1",
              CounterNum: arg,
            }),
          );
          const t = rule("on", {
            Mode: "ChangesZone",
            ValidCard: "Creature.Other",
            Origin: "Any",
            Destination: "Battlefield",
            TriggerZones: "Battlefield",
            OptionalDecider: "You",
            IsPresent: "Card.Self+counters_GE1_P1P1",
            TriggerDescription:
              "Whenever another creature enters, you may move a +1/+1 counter from this permanent onto it.",
          });
          t.run = rule("fx", {
            DB: "MoveCounter",
            Source: "Self",
            Defined: "TriggeredCardLKICopy",
            CounterType: "P1P1",
            CounterNum: "1",
            ...(vars.AIGraftPreference
              ? { AILogic: vars.AIGraftPreference }
              : {}),
          });
          rules.push(t);
        }
      } else if (kw === "Protection") {
        protection.push(filter(arg ?? "Card"));
        if (!arg || !/^([A-Z][a-zA-Z-]*)(\.[A-Z][a-zA-Z-]*)?$/.test(arg))
          missing.add("protection variant");
      } else if (kw === "Melee") {
        rules.push(melee());
      } else if (kw === "Exalted") {
        const t = rule("on", {
          Mode: "Attacks",
          ValidCard: "Creature.YouCtrl",
          Alone: "True",
        });
        t.run = rule("fx", {
          DB: "Pump",
          Defined: "TriggeredAttackerLKICopy",
          NumAtt: "1",
          NumDef: "1",
        });
        rules.push(t);
      } else if (kw === "Cycling" || kw === "TypeCycling") {
        cycle = rule(
          "fx",
          kw === "Cycling"
            ? { AB: "Draw", Cost: arg }
            : {
                AB: "ChangeZone",
                Cost: value,
                Origin: "Library",
                Destination: "Hand",
                ChangeType: arg === "Basic" ? "Land.Basic" : arg,
              },
        );
        if (extra || (kw === "Cycling" && value))
          missing.add("cycling variant");
      } else if (kw === "Flashback") {
        flashback = price(arg ?? data.ManaCost);
        if (value) missing.add("flashback variant");
      } else if (kw === "Entwine") {
        const p = price(arg);
        if (
          p.sacrifice ||
          p.discard ||
          p.tap ||
          p.tapOthers ||
          p.life ||
          p.x ||
          p.counter
        )
          missing.add("entwine nonmana");
        else entwine = p;
      } else if (kw === "Landwalk") landwalk.push(filter(arg ?? "Land"));
      else if (kw === "Affinity") affinity.push(filter(arg ?? "Artifact"));
      else if (kw === "Chapter") {
        chapters = (value ?? "").split(",").map((id) => ref(id, 1));
        if (chapters.length !== +arg) missing.add("chapter count");
      } else if (kw === "Crew") {
        const crew = rule("fx", {
          AB: "Animate",
          Cost: "0",
          Defined: "Self",
          Types: "Artifact,Creature",
          ...fields(value ?? ""),
        });
        crew.price.crew = +arg;
        if (!Number.isFinite(+arg)) missing.add("crew power");
        rules.push(crew);
      } else if (kw === "Prowess") {
        const trigger = rule("on", {
          Mode: "SpellCast",
          ValidCard: "Card.nonCreature",
          ValidActivatingPlayer: "You",
        });
        trigger.run = rule("fx", {
          DB: "Pump",
          Defined: "Self",
          NumAtt: "1",
          NumDef: "1",
        });
        rules.push(trigger);
      } else if (kw === "Class") {
        rules.push(rule("fx", { AB: "Level", Cost: value }, +arg));
        for (const id of Object.values(fields(extra ?? ""))) {
          const child = ref(id, +arg);
          if (child) rules.push(child);
        }
      } else if (kw === "Equip")
        rules.push(
          rule("fx", {
            AB: "Attach",
            Cost: arg,
            ValidTgts: "Creature.YouCtrl",
          }),
        );
      else if (kw === "Enchant") {
        rules.push(
          rule("fx", {
            SP: "Attach",
            ValidTgts: arg,
            ...(arg.includes("inZoneGraveyard")
              ? { TgtZone: "Graveyard" }
              : {}),
          }),
        );
      } else if (kw === "ETBReplacement") {
        const parts = v.split(":");
        const child = ref(value, 1);
        if (parts.length > 4) {
          const activeZones = parts[4] ?? "";
          const validCard = parts[5] ?? "";
          const unsupportedFilter = /\bkicked \d|\bescaped\b/.test(validCard);
          if (
            child &&
            !unsupportedFilter &&
            (!activeZones || activeZones === "Battlefield")
          ) {
            const rep = rule("replace", {
              Event: "Moved",
              Destination: "Battlefield",
              ...(activeZones ? { ActiveZones: activeZones } : {}),
              ValidCard: validCard || "Card.Self",
              ReplaceWith: value,
            });
            rules.push(rep);
          } else {
            missing.add("external entry replacement");
          }
          continue;
        }
        if (child) rules.push({ ...child, kind: "enter" });
      } else if (kw === "Vanishing") {
        // CardFactoryUtil creates an entry replacement only for numbered
        // vanishing. Both forms remove a counter and watch for the last one.
        if (arg)
          rules.push(
            rule("enter", {
              DB: "PutCounter",
              Defined: "Self",
              CounterType: "TIME",
              CounterNum: arg,
            }),
          );
        const upkeep = rule("on", {
          Mode: "Phase",
          Phase: "Upkeep",
          ValidPlayer: "You",
          IsPresent: "Card.Self+counters_GE1_TIME",
        });
        upkeep.run = rule("fx", {
          DB: "RemoveCounter",
          Defined: "Self",
          CounterType: "TIME",
          CounterNum: "1",
        });
        const last = rule("on", {
          Mode: "LastTimeCounterRemoved",
          ValidCard: "Card.Self",
        });
        last.run = rule("fx", { DB: "Sacrifice", Defined: "Self" });
        rules.push(upkeep, last);
      } else if (kw === "etbCounter") {
        if (
          extra &&
          extra !== "no Condition" &&
          !extra.startsWith("CheckSVar$")
        )
          missing.add("entry condition " + extra);
        rules.push(
          rule("enter", {
            DB: "PutCounter",
            CounterType: arg,
            CounterNum: value,
            ...(extra?.startsWith("CheckSVar$") ? fields(extra) : {}),
            Defined: "Self",
          }),
        );
      } else if (kw === "Mobilize") {
        rules.push(rule("on", { Mode: "Attacks", ValidCard: "Card.Self" }));
        rules[rules.length - 1].run = rule("fx", {
          DB: "Token",
          TokenScript: "r_1_1_warrior",
          TokenAmount: arg,
          TokenTapped: "True",
          TokenAttacking: "True",
          AtEOT: "Sacrifice",
        });
      }
    } else
      rules.push(
        rule(
          (
            { A: "fx", T: "on", R: "replace", S: "static" } as Record<
              string,
              string
            >
          )[key],
          fields(v),
        ),
      );
  }
  const manaRules = rules.filter(
    (r) => r.args.AB && (r.op === "Mana" || r.op === "ManaReflected"),
  );
  if (
    manaRules.some((r) => r.next?.op === "GainLife") &&
    (manaRules.length > 1 ||
      data.Types?.split(" ").some((t) =>
        ["Plains", "Island", "Swamp", "Mountain", "Forest"].includes(t),
      ))
  )
    missing.add("mana subability choice");
  // CardFactoryUtil: Overload retains the effect but substitutes the full
  // matching set for its target restrictions. The resulting spell has no targets.
  if (overloadPrice) {
    const first = rules.find((r) => r.args.SP);
    if (
      first?.filters.ValidTgts &&
      !first.args.TgtZone &&
      !first.args.TargetType &&
      [
        "Destroy",
        "ChangeZone",
        "Pump",
        "Tap",
        "Untap",
        "PutCounter",
        "DealDamage",
        "GainControl",
      ].includes(first.op) &&
      !first.args.ValidTgts.match(/Player|Opponent|Any/) &&
      !first.next?.filters.ValidTgts &&
      !overloadPrice.invalid
    ) {
      const args = { ...first.args },
        filters = { ...first.filters };
      filters.Defined = filters.ValidTgts;
      args.Defined = "Valid " + args.ValidTgts;
      delete args.ValidTgts;
      delete filters.ValidTgts;
      overload = { price: overloadPrice, rule: { ...first, args, filters } };
    } else missing.add("overload scope");
  }
  if (
    data.Text &&
    !/^(?:CARDNAME|NICKNAME|.+?) can be your commander\.?$/i.test(
      data.Text.trim(),
    )
  )
    missing.add("field Text");
  if (!data.ManaCost && data.Types && !data.Types.includes("Land"))
    missing.add("missing mana cost");
  const [p, t] = (data.PT ?? "0/0").split("/").map(Number);
  const cost = price(data.ManaCost),
    types = words(data.Types ?? "");
  const colors = data.Colors
    ? data.Colors.split(",").reduce(
        (n, c) =>
          n |
          ((
            {
              white: 1,
              blue: 2,
              black: 4,
              red: 8,
              green: 16,
              all: 31,
            } as Record<string, number>
          )[c.trim().toLowerCase()] ?? 0),
        0,
      )
    : cost.mana.pips.reduce((n, p) => n | p.mask, 0) & 31;
  if (transform) transform.mv = costSize(cost.mana);
  if (!data.Name || !data.Types) missing.add("script missing");
  const zoneTriggerSet = new Set<string>();
  for (const r of rules)
    if (r.kind === "on" && r.lists.TriggerZones)
      for (const z of r.lists.TriggerZones)
        if (z !== "Battlefield" && z !== "Stack") zoneTriggerSet.add(z);
  return {
    removedFromAI: /^AI:RemoveDeck:All[ \t]*$/im.test(text),
    name: data.Name ?? "?",
    zoneTriggers: zoneTriggerSet.size ? [...zoneTriggerSet] : undefined,
    wards,
    protection,
    morph,
    hideaway,
    kicker,
    evoke,
    offspring,
    buyback,
    dash,
    moreThanMeets,
    spectacle,
    surge,
    warp,
    openingHand,
    webSlinging,
    miracle,
    madness,
    mayhem,
    echo,
    cumulativeUpkeep,
    altAdditional,
    toxic,
    partner,
    unearth,
    faceDown: morph
      ? {
          ...compile(
            "Name:Morph\nTypes:Creature\nManaCost:3\nPT:2/2" +
              (keywords.includes("Disguise") ? "\nK:Ward:2" : ""),
          ),
          mv: 0,
        }
      : undefined,
    transform,
    dredge,
    overload,
    landFace,
    otherFace,
    mode,
    cycle,
    flashback,
    chapters,
    landwalk,
    affinity,
    entwine,
    types,
    keywords,
    power: p || 0,
    toughness: t || 0,
    colors: keywords.includes("Devoid") ? 0 : colors,
    cost,
    mv: costSize(cost.mana),
    loyalty: Number(data.Loyalty) || 0,
    main1: vars.PlayMain1,
    buffedBy: vars.BuffedBy ? filter(vars.BuffedBy) : undefined,
    curseAura: vars.AttachAILogic === "Curse" || undefined,
    combatEffect:
      vars.HasAttackEffect === "TRUE" ||
      vars.HasAttackEffect === "Blocked" ||
      vars.HasCombatEffect === "TRUE",
    forceAttack: vars.MustAttack === "True",
    priority: Number(vars.AIPriorityModifier) || 0,
    basicMana: types.reduce((n, t) => n | (basics[t] ?? 0), 0),
    baseTypeMask: types.reduce((n, t) => n | (CORE_TYPE_BIT[t] ?? 0), 0),
    needsLand: !!vars.NeedsToPlay,
    needsToPlay: (() => {
      const raw = vars.NeedsToPlay?.trim();
      if (!raw) return undefined;
      return raw.toLowerCase() === "willattack" ? "WillAttack" : filter(raw);
    })(),
    needsToPlayVar: (() => {
      const m = vars.NeedsToPlayVar?.trim().match(
        /^(\S+)\s+(GE|GT|LE|LT|EQ|NE)(.+)$/,
      );
      if (!m) return undefined;
      const before = new Set(missing);
      const left = amount(m[1]);
      const right = amount(m[3]);
      if (missing.size > before.size) {
        for (const k of [...missing]) if (!before.has(k)) missing.delete(k);
        return undefined;
      }
      return { left, op: m[2], right };
    })(),
    needsToPlayKicked: (() => {
      const raw = vars.NeedsToPlayKicked?.trim();
      if (!raw) return undefined;
      return raw.toLowerCase() === "willattack" ? "WillAttack" : filter(raw);
    })(),
    needsToPlayKickedVar: (() => {
      const m = vars.NeedsToPlayKickedVar?.trim().match(
        /^(\S+)\s+(GE|GT|LE|LT|EQ|NE)(.+)$/,
      );
      if (!m) return undefined;
      const before = new Set(missing);
      const left = amount(m[1]);
      const right = amount(m[3]);
      if (missing.size > before.size) {
        for (const k of [...missing]) if (!before.has(k)) missing.delete(k);
        return undefined;
      }
      return { left, op: m[2], right };
    })(),
    rules,
    layerStatics: (() => {
      const list = rules.filter(
        (r) =>
          r.kind === "static" &&
          !r.blocked &&
          r.args.EffectZone !== "Graveyard" &&
          (r.op === "Continuous"
            ? !!(r.layerMask || r.args.AffectedZone === "Graveyard")
            : [
                "CombatDamageToughness",
                "CanAttackDefender",
                "CantBlock",
                "CantAttack",
                "CantAttack,CantBlock",
                "CantBlockBy",
              ].includes(r.op)),
      );
      return list.length ? list : undefined;
    })(),
    hasGraveyardStatic:
      rules.some(
        (r) =>
          r.kind === "static" &&
          r.op === "Continuous" &&
          r.args.EffectZone === "Graveyard" &&
          !r.blocked,
      ) || undefined,
    hasTriggers: rules.some((r) => r.kind === "on") || undefined,
    hasCostMod:
      rules.some(
        (r) =>
          r.kind === "static" &&
          (r.op === "ReduceCost" || r.op === "RaiseCost") &&
          !r.blocked,
      ) || undefined,
    hasStackStatic:
      rules.some(
        (r) =>
          r.kind === "static" &&
          r.op === "Continuous" &&
          r.args.AffectedZone === "Stack" &&
          !!r.lists.AddKeyword &&
          !r.blocked,
      ) || undefined,
    hasCantBeActivated:
      rules.some((r) => r.op === "CantBeActivated" && !r.blocked) || undefined,
    hasMayPlay:
      rules.some((r) => r.args.MayPlay === "True" && !r.blocked) || undefined,
    hasMana:
      rules.some(
        (r) => (r.op === "Mana" || r.op === "ManaReflected") && !!r.args.AB,
      ) || undefined,
    hasTapsForMana:
      rules.some(
        (r) =>
          r.kind === "on" &&
          r.op === "TapsForMana" &&
          r.args.Static === "True" &&
          !r.blocked,
      ) || undefined,
    hasSacMana:
      rules.some((r) => r.op === "Mana" && r.price.sac && !r.price.tap) ||
      undefined,
    hasUntapReplace:
      rules.some(
        (r) => r.kind === "replace" && r.op === "Untap" && !r.blocked,
      ) || undefined,
    missing: [...missing],
    blocks: [...blocks],
    tokens: [...tokens],
  };
}
