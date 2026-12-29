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
export type Filter = {
  key: string;
  not: boolean;
  op?: string;
  value?: number;
  counter?: string;
}[][];
export type Amount =
  | number
  | {
      kind: string;
      arg: string;
      filter?: Filter;
      zone?: string;
      op?: string;
      by?: Amount;
      otherwise?: number;
    };
export interface Price {
  mana: Cost;
  x: number;
  tap: boolean;
  sac: boolean;
  loyalty: number;
  discard: boolean;
  sacrifice?: { count: number; filter: Filter };
  life: number;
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
  run?: Rule;
  staticEffect?: Rule;
  results?: number[];
  choices: Rule[];
  rolls: { lo: number; hi: number; run: Rule }[];
  blocked: boolean;
  comparisons: Record<string, [string, number]>;
}
export interface Script {
  name: string;
  landFace?: Script;
  types: string[];
  keywords: string[];
  power: number;
  toughness: number;
  colors: number;
  cost: Price;
  mv: number;
  loyalty: number;
  main1: boolean;
  basicMana: number;
  needsLand: boolean;
  rules: Rule[];
  missing: string[];
  blocks: string[];
  tokens: string[];
}
const supported = new Set<string>();
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
for (const [family, names] of Object.entries({
  fx: "Explore Effect Mana ManaReflected Draw GainLife LoseLife Token Pump PumpAll Tap TapAll Untap UntapAll PutCounter PutCounterAll Destroy DestroyAll ChangeZone ChangeZoneAll Sacrifice SacrificeAll DealDamage DamageAll Mill Discard Dig Scry Surveil Cleanup Attach Level RollDice CopyPermanent TakeInitiative Venture AddPhase GainControl ChooseType Proliferate BecomeMonarch Counter Charm Repeat StoreSVar ReplaceEffect",
  on: "Blocks Taps LandPlayed ChangesZoneAll ChangesZone Attacks AttackersDeclared SpellCast DamageDone Phase LifeGained Drawn RolledDie RolledDieOnce ClassLevelGained RoomEntered DungeonCompleted",
  static:
    "CantBlockBy Continuous ReduceCost CombatDamageToughness CanAttackDefender",
  replace: "Moved RollDice",
  enter: "PutCounter",
  kw: "Prowess Devoid Flying Vigilance Lifelink Trample Haste Menace Reach Deathtouch Indestructible Defender Hexproof Shroud Flash Equip Enchant Class ETBReplacement etbCounter Myriad Mobilize Partner",
  count:
    "Valid ValidHand ValidGraveyard ThisTurnCast CardNumColors YourCountersExperience TotalCommanderCastFromCommandZone CardManaCost UrzaLands xPaid CardPower CardToughness YourLifeTotal CardCounters DamageAmount LifeAmount LifeYouGainedThisTurn Amount AttackersDeclared YourStartingLife",
}))
  for (const name of words(names)) supported.add(family + " " + name);
for (const kw of [
  "Double Strike",
  "First Strike",
  "Choose a Background",
  "Protection from white",
  "Protection from black",
  "Protection from red",
  "Protection from green",
  "Protection from blue",
])
  supported.add("kw " + kw);
const knownFields = new Set(
  words(`
AB DB SP Cost Mode Event Planeswalker Populate NumCopies ValidActivatingPlayer ResolvedLimit ActivationLimit Attacked Attacking DefinedPlayer IsCurse TargetType ValidPlayers RememberMilled ShareLandType DamageSource ConditionDefined Execute ReplaceWith SubAbility TriggerZones ActiveZones EffectZone TriggerDescription Description SpellDescription StackDescription AILogic TgtPrompt ChangeTypeDesc Secondary Optional OptionalDecider Mandatory Hidden Reveal Shuffle ShuffleNonMandatory NoLooking SelectPrompt CombatDamage ValidPlayer ValidActivatingPlayer Origin Destination ValidCard ValidCards ValidAttacker ValidBlocker SacValid ValidSource ValidTarget ValidTgts Affected ChangeType ChangeValid IsPresent ConditionPresent Valid Type Activator Defined Produced ReflectProperty ColorOrType ReplacementResult ETB Tapped TokenTapped TokenAttacking TokenOwner TokenScript AtEOT AddKeyword RemoveKeyword AddType RemoveType KW Phase ValidResult Natural ClassLevel CounterType CharacteristicDefining SetMaxHandSize FirstAttack Alone ExtraPhase AfterPhase FollowedBy ResultSVar ResultSubAbilities IgnoreLower Choices ConditionCompare ConditionSVarCompare SVarCompare PresentCompare SorcerySpeed RememberChanged RememberLKI ClearRemembered DestinationZone DestinationZone2 RestRandomOrder NonLegendary RepeatCheckSVar RepeatSVarCompare RepeatSubAbility RepeatOptional SVar Expression VarName VarValue UnlessCost UnlessPayer`),
);
const definitions = new Set(
  words(
    "Self You Player Player.Opponent Opponent Targeted ParentTarget TargetedController TargetedOwner TriggeredPlayer TriggeredTarget TriggeredCardController TriggeredSourceController TriggeredCardLKICopy TriggeredAttackerLKICopy TriggeredCard TriggeredNewCardLKICopy Remembered ReplacedCard TopOfLibrary",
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
      .split(/[.+]/)
      .map((key) => {
        const not = key.startsWith("!") || /^non[A-Z]/.test(key);
        if (not) key = key.replace(/^!|^non/, "");
        const counters = key.match(/^counters_(GE|LE|EQ|GT|LT)(\d+)_(.+)$/);
        if (counters)
          return {
            key: "counters",
            not,
            op: counters[1],
            value: +counters[2],
            counter: counters[3],
          };
        const m = key.match(/^(cmc|power|toughness)(GE|LE|EQ|GT|LT)(\d+)$/);
        return m ? { key: m[1], not, op: m[2], value: +m[3] } : { key, not };
      }),
  );
}
const filterKeys = words(
  "ValidCard ValidCards ValidAttacker ValidBlocker SacValid ValidSource ValidTarget ValidTgts Affected ChangeType ChangeValid IsPresent ConditionPresent Valid ValidSA",
);
const numKeys = words(
  "Amount NumCards NumDmg LifeAmount NumAtt NumDef AddPower AddToughness SetPower SetToughness ChangeNum TokenAmount TokenPower TokenToughness CounterNum DigNum ScryNum SurveilNum NumCycles Modifier Sides NumToMill CheckSVar ConditionCheckSVar CharmNum NumTurns IgnoreLower NumCopies ClassLevel ActivationLimit ResolvedLimit Expression",
);
const listKeys = words(
  "Origin Destination AddKeyword RemoveKeyword AddType RemoveType KW Phase ValidResult TokenScript TriggerZones",
);
const meta = words(
  "Name ManaCost Types PT Colors Oracle DeckHints DeckHas DeckNeeds AI Picture Text Loyalty HandSizeModifier LifeModifier SetInfo",
);
export function compile(text: string): Script {
  const alternate = text.match(/^ALTERNATE\s*\r?\n([\s\S]*)/m);
  const landFace =
    alternate &&
    /^AlternateMode:Modal\s*$/m.test(text) &&
    /^Types:.*\bLand\b/m.test(alternate[1])
      ? compile(alternate[1].split(/^ALTERNATE/m)[0])
      : undefined;
  const missing = new Set<string>(),
    blocks = new Set<string>(),
    tokens = new Set<string>();
  const vars: Record<string, string> = Object.create(null),
    data: Record<string, string> = Object.create(null);
  const roots: [string, string][] = [];
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (line.startsWith("ALTERNATE")) {
      if (!landFace) missing.add("face alternate");
      else {
        for (const m of landFace.missing) missing.add(m);
        for (const id of landFace.tokens) tokens.add(id);
      }
      break;
    }
    if (!line.trim() || line.startsWith("#")) continue;
    const i = line.indexOf(":"),
      key = line.slice(0, i),
      v = line.slice(i + 1).trim();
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
      discard = false,
      sacrifice: Price["sacrifice"];
    let tap = false,
      sac = false,
      life = 0,
      x = 0,
      invalid = false,
      mana = "";
    for (const w of words(
      s === "no cost"
        ? ""
        : s.replace(/(Sac|Discard)<(\d+)\/([^/>]+)\/[^>]+>/g, "$1<$2/$3>"),
    )) {
      if (w === "T") tap = true;
      else if (w === "X") x++;
      else if (/^Sac<1\/CARDNAME(?:\/[^>]*)?>$/.test(w)) sac = true;
      else if (/^(Add|Sub)Counter<\d+\/LOYALTY>$/.test(w))
        loyalty = (w.startsWith("Add") ? 1 : -1) * Number(w.match(/\d+/)![0]);
      else if (/^Sac<\d+\/[^>]+>$/.test(w)) {
        const [count, type] = w.slice(4, -1).split("/");
        sacrifice = {
          count: +count,
          filter: filter(type.replaceAll(";", ",")),
        };
      } else if (w === "Discard<1/Card>") discard = true;
      else if (/^[2WUBRG][WUBRGP]$/.test(w))
        mana += "{" + w[0] + "/" + w[1] + "}";
      else if (/^PayLife<\d+>$/.test(w)) life += Number(w.slice(8, -1));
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
      x,
      invalid,
      noCost: s === "no cost",
      loyalty,
      discard,
      sacrifice,
    };
  }
  function amount(v: string, depth = 0): Amount {
    if (depth > 8) {
      missing.add("recursive amount " + v);
      return 0;
    }
    if (/^[+-]?\d+$/.test(v)) return Number(v);
    if (v === "All") return Number.MAX_SAFE_INTEGER;
    if (v.startsWith("+")) v = v.slice(1);
    const raw = vars[v] ?? v;
    const [base, math, ...extra] = raw.split("/");
    if (!raw.includes("$") && !text.includes("ResultSVar$ " + v) && v !== "X")
      missing.add("variable " + v);
    const [prefix, body, aggregate] = base.split("$");
    const [kind, arg = ""] = (body ?? prefix).split(/\.(.*)/);
    const [op, by] =
      math === "Twice" ? ["Times", "2"] : (math?.split(".") ?? []);
    if (kind === "UrzaLands") {
      block("count UrzaLands");
      const [yes, no] = arg.split(".").map(Number);
      return { kind, arg: "", by: yes, otherwise: no };
    }
    if (
      extra.length ||
      (aggregate &&
        !["CardPower", "GreatestCardPower", "GreatestCardManaCost"].includes(
          aggregate,
        )) ||
      (math &&
        (!["Plus", "Minus", "Times", "DivideDown", "DivideUp"].includes(op) ||
          (!Number.isFinite(+by) && !vars[by])))
    )
      missing.add("math " + raw);
    if (body?.startsWith("ThisTurnCast_")) {
      block("count ThisTurnCast");
      return {
        kind: "ThisTurnCast",
        arg: aggregate,
        filter: filter(body.slice(13)),
      };
    }
    const valid = kind.match(/^Valid(Graveyard|Hand)? (.+)$/);
    if (valid) {
      block("count Valid" + (valid[1] ?? ""));
      return {
        kind: "Valid",
        arg: aggregate,
        zone: prefix === "Remembered" ? "Remembered" : valid[1],
        filter: filter(body.slice(body.indexOf(" ") + 1)),
        op,
        by: by ? amount(by, depth + 1) : undefined,
      };
    }
    if (prefix === "Number") return Number.isFinite(+kind) ? +kind : 0;
    if (!body && v === "X" && !vars[v] && !text.includes("ResultSVar$ X"))
      return { kind: "xPaid", arg: "" };
    if (
      body &&
      prefix !== "Count" &&
      ![
        "Targeted",
        "TriggeredCard",
        "TriggeredCardLKICopy",
        "TriggeredAttackerLKICopy",
        "TriggeredDamageAmount",
        "TriggeredLifeAmount",
        "Remembered",
        "PlayerCountOpponents",
        "TriggerCount",
      ].includes(prefix)
    )
      missing.add("expression " + prefix);
    if (body) block("count " + kind);
    return {
      kind: body ? kind : "variable",
      arg: body ? (prefix === "Count" ? arg : prefix) : v,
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
    for (const key of Object.keys(a)) {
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
    ]) {
      if (a[key]) {
        const m = a[key].match(/^(GT|GE|LT|LE|EQ|NE)(-?\d+)$/);
        if (m) r.comparisons[key] = [m[1], +m[2]];
        else {
          missing.add("compare " + a[key]);
          r.blocked = true;
        }
      }
    }
    if (a.Defined?.startsWith("Valid "))
      r.filters.Defined = filter(a.Defined.slice(6));
    else if (a.Defined && !definitions.has(a.Defined)) {
      missing.add("defined " + a.Defined);
      r.blocked = true;
    }
    if (
      op === "CantBlockBy" &&
      a.ValidAttacker !== "Creature.Self" &&
      a.ValidAttacker !== "Card.Self"
    ) {
      missing.add("static global CantBlockBy");
      r.blocked = true;
    }
    if (a.FaceDown || a.FaceDownSetType || (a.UnlessCost && op !== "Tap"))
      r.blocked = true;
    if (
      a.ConditionDefined &&
      !["Remembered", "Targeted", "Self"].includes(a.ConditionDefined)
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
      !["Hand", "TgtChoose", "TgtChooseDiscard"].includes(a.Mode)
    )
      missing.add("discard " + a.Mode);
    if (op === "Discard" && a.Mode === "Hand" && a.RememberDiscarded)
      missing.add("remember discarded");
    if (a.ValidResult) r.results = a.ValidResult.split(",").map(Number);
    if (
      a.ValidPlayer &&
      !["You", "Opponent", "Player"].includes(a.ValidPlayer)
    ) {
      missing.add("player " + a.ValidPlayer);
      r.blocked = true;
    }
    if (
      a.TriggerZones &&
      a.TriggerZones !== "Battlefield" &&
      !(op === "SpellCast" && a.TriggerZones === "Stack")
    )
      missing.add("zone " + a.TriggerZones);
    if (a.EffectZone && a.EffectZone !== "Battlefield" && op !== "ReduceCost")
      missing.add("zone " + a.EffectZone);
    if (
      a.Destination &&
      kind === "replace" &&
      (a.Destination !== "Battlefield" || a.ValidCard !== "Card.Self")
    ) {
      missing.add("replace other move");
      r.blocked = true;
    }
    if (
      a.Cost &&
      op === "Mana" &&
      (!r.price.tap ||
        r.price.mana.pips.length ||
        r.price.mana.generic > 1 ||
        r.price.x ||
        r.price.discard ||
        r.price.sacrifice)
    ) {
      missing.add("mana cost");
      r.blocked = true;
    }
    if (a.UnlessCost) {
      if (op === "Tap" && /^PayLife<\d+>$/.test(a.UnlessCost))
        r.price = price(a.UnlessCost);
      else missing.add("unless " + a.UnlessCost);
    }
    if (
      a.Activation ||
      a.Condition ||
      (a.ActivationZone && a.ActivationZone !== "Battlefield")
    )
      r.blocked = true;
    if (a.ExtraPhase && a.ExtraPhase !== "Combat") {
      missing.add("phase " + a.ExtraPhase);
      r.blocked = true;
    }
    if (
      a.TriggerZones &&
      a.TriggerZones !== "Battlefield" &&
      !(op === "SpellCast" && a.TriggerZones === "Stack")
    )
      r.blocked = true;
    if (a.TokenOwner && !["You", "TargetedController"].includes(a.TokenOwner))
      missing.add("owner " + a.TokenOwner);
    if (
      a.CounterType &&
      !["P1P1", "M1M1", "Experience"].includes(a.CounterType)
    )
      missing.add("counter " + a.CounterType);
    for (const k of filterKeys) if (a[k]) r.filters[k] = filter(a[k]);
    for (const k of numKeys) if (a[k]) r.nums[k] = amount(a[k]);
    if (a.Mode === "Continuous" && a.AdjustLandPlays)
      r.nums.AdjustLandPlays = amount(a.AdjustLandPlays);

    for (const k of listKeys)
      if (a[k]) r.lists[k] = a[k].split(/\s*(?:,| & )\s*/);
    for (const id of r.lists.TokenScript ?? []) tokens.add(id);
    for (const key of ["KW", "AddKeyword", "RemoveKeyword"])
      for (const kw of r.lists[key] ?? []) block("kw " + kw);
    for (const group of Object.values(r.filters))
      for (const clause of group)
        for (const t of clause)
          if (
            !t.op &&
            !/^[A-Z][a-zA-Z-]*$/.test(t.key) &&
            ![
              "token",
              "attacking",
              "withFlying",
              "withDefender",
              "attackedThisTurn",
              "wasCastFromExile",
              "inZoneGraveyard",
              "blocking",
              "tapped",
              "untapped",
              "inZoneBattlefield",
              "counters_GE1_P1P1",
            ].includes(t.key)
          )
            missing.add("filter " + t.key);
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
          (p) => bits[p] ?? (p === "Any" ? 31 : p === "ColorIdentity" ? 64 : 0),
        );
      if (masks.includes(0)) missing.add("mana " + a.Produced);
      r.produce = combo ? [masks.reduce((n, b) => n | b, 0)] : masks;
    }
    if (a.StaticEffect) r.staticEffect = ref(a.StaticEffect, level);
    if (op === "Effect") {
      if (a.StaticAbilities) r.staticEffect = ref(a.StaticAbilities, level);
      if (
        r.staticEffect?.args.MayPlay !== "True" ||
        r.staticEffect.args.AffectedZone !== "Exile" ||
        r.staticEffect.args.Affected !== "Card.IsRemembered"
      ) {
        missing.add("fx Effect");
        r.blocked = true;
      }
    }
    if (a.TargetType && a.TargetType !== "Spell") {
      missing.add("target " + a.TargetType);
      r.blocked = true;
    }
    if (
      a.Phase &&
      ![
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
      !a.MayPlay
    )
      r.blocked = true;
    if (a.Cost && a.AB && r.price.invalid) r.blocked = true;
    if (a.Mode && kind === "fx" && op !== "Discard")
      missing.add("mode " + a.Mode);
    if (a.Duration && op === "GainControl") {
      missing.add("temporary control");
      r.blocked = true;
    }
    if (a.Attacking === "False" || a.TokenAttacking === "False")
      missing.add("conditional attacking");
    if (a.AB === "ManaReflected" && a.ReflectProperty !== "Produce") {
      missing.add("reflect " + a.ReflectProperty);
      r.blocked = true;
    }
    if ((op === "Mana" || op === "ManaReflected") && !a.AB) {
      missing.add("mana outside activation");
      r.blocked = true;
    }
    if (
      op === "ReplaceEffect" &&
      !(
        (a.VarName === "Number" &&
          a.VarValue === "ReplaceCount$Number/Plus.1") ||
        (a.VarName === "Ignore" && a.VarValue === "ReplaceCount$Ignore/Plus.1")
      )
    ) {
      missing.add("replace variable " + a.VarName);
      r.blocked = true;
    }
    if (a.Mode === "Continuous" && a.GainControl === "False") r.blocked = true;
    if (
      a.ValidActivatingPlayer &&
      !["You", "Opponent", "Player"].includes(a.ValidActivatingPlayer)
    ) {
      missing.add("activator " + a.ValidActivatingPlayer);
      r.blocked = true;
    }
    if (op === "GainControl" && a.LoseControl) {
      missing.add("temporary control");
      r.blocked = true;
    }
    if (
      a.Origin &&
      ["ChangeZone", "ChangeZoneAll"].includes(op) &&
      ![
        "Library",
        "Hand",
        "Battlefield",
        "Graveyard",
        "Command",
        "Exile",
        "Any",
      ].includes(a.Origin)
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
      a.ValidPlayers !== "Opponent" &&
      a.ValidPlayers !== "Player"
    )
      missing.add("players " + a.ValidPlayers);
    if (a.AffectedZone === "Graveyard" && a.MayPlay)
      missing.add("play from graveyard");
    if (a.Attacked && a.Attacked !== "Opponent")
      missing.add("attacked " + a.Attacked);
    if (a.TargetType === "Spell" && op !== "Counter")
      missing.add("spell target");
    if (
      a.DamageSource &&
      a.DamageSource !== "TriggeredCard" &&
      a.DamageSource !== "Self"
    )
      missing.add("source " + a.DamageSource);
    if (
      a.ChangeType &&
      a.ChangeType.includes("IsRemembered") &&
      a.Origin !== "Library"
    )
      missing.add("remembered search");
    if (op === "Venture" || op === "TakeInitiative")
      tokens.add(op === "Venture" ? "r_1_1_goblin" : "c_a_treasure_sac");
    if (a.TokenScript && a.TokenScript.includes(","))
      missing.add("multiple tokens");

    if (a.ActivationLimit && a.AB && a.ActivationLimit !== "1")
      missing.add("activation limit");
    if (a.AB && a.Cost && r.price.sacrifice) missing.add("choice Sacrifice");
    if (a.TgtZone && a.TgtZone !== "Graveyard" && a.TgtZone !== "Battlefield")
      r.blocked = true;
    if (op === "Mana" && a.RestrictValid)
      r.filters.RestrictValid = filter(a.RestrictValid);
    if (a.TokenAttacking && a.TokenAttacking !== "True")
      missing.add("attacking destination");
    if (a.RememberLKI) missing.add("remember LKI");
    if (a.Attacking && a.Attacking !== "TriggeredDefender")
      missing.add("attacking destination");
    if (a.Mode === "ChangesZoneAll") missing.add("batch ChangesZoneAll");

    if (
      a.Mode === "Continuous" &&
      a.AffectedZone &&
      a.AffectedZone !== "Battlefield" &&
      !a.MayPlay
    )
      missing.add("zone " + a.AffectedZone);
    if (a.Mode === "Continuous" && a.AddType === "AllBasicLandType")
      r.lists.AddType = ["Island", "Forest", "Mountain", "Plains", "Swamp"];
    if (a.DefinedPlayer && a.DefinedPlayer !== "TargetedController")
      missing.add("defined player " + a.DefinedPlayer);
    if (a.Type === "Number" && !Number.isFinite(+a.Expression))
      r.blocked = true;
    if (a.TargetMin === "0" && a.TargetMax === "1")
      missing.add("choice optional target");
    if (a.Populate || a.NumCopies || a.Choices || a.RepeatSubAbility)
      missing.add("choice " + op);
    if (a.StoreSVar || (op === "StoreSVar" && a.Type !== "Number"))
      missing.add("store " + a.Type);
    if (a.Produced && a.Produced === "Any" && a.Amount && a.Amount !== "1")
      missing.add("mana shared color");
    r.next = ref(a.SubAbility, level);
    r.run = ref(a.Execute ?? a.ReplaceWith ?? a.RepeatSubAbility, level);
    for (const id of a.Choices?.split(",") ?? []) {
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
    if (op === "Mana" && r.next && r.next.op !== "DealDamage")
      missing.add("mana subability");
    return r;
  }
  const rules: Rule[] = [],
    keywords: string[] = [];
  for (const [key, v] of roots) {
    if (key === "K") {
      const [kw, arg, value, extra] = v.split(":");
      block("kw " + kw);
      keywords.push(kw);
      if (kw === "Prowess") {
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
      else if (kw === "Enchant")
        rules.push(rule("fx", { SP: "Attach", ValidTgts: arg }));
      else if (kw === "ETBReplacement") {
        const child = ref(value, 1);
        if (child) rules.push({ ...child, kind: "enter" });
      } else if (kw === "etbCounter")
        rules.push(
          rule("enter", {
            DB: "PutCounter",
            CounterType: arg,
            CounterNum: value,
            Defined: "Self",
          }),
        );
      else if (kw === "Mobilize") {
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
  if (data.Text) missing.add("field Text");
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
  if (!data.Name || !data.Types) missing.add("script missing");
  return {
    name: data.Name ?? "?",
    landFace,
    types,
    keywords,
    power: p || 0,
    toughness: t || 0,
    colors: keywords.includes("Devoid") ? 0 : colors,
    cost,
    mv: costSize(cost.mana),
    loyalty: Number(data.Loyalty) || 0,
    main1: vars.PlayMain1 === "TRUE",
    basicMana: types.reduce((n, t) => n | (basics[t] ?? 0), 0),
    needsLand: !!vars.NeedsToPlay,
    rules,
    missing: [...missing],
    blocks: [...blocks],
    tokens: [...tokens],
  };
}
