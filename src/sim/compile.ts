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
    };
export interface Price {
  mana: Cost;
  x: number;
  tap: boolean;
  sac: boolean;
  life: number;
  invalid: boolean;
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
  choices: Rule[];
  rolls: { lo: number; hi: number; run: Rule }[];
  blocked: boolean;
  comparisons: Record<string, [string, number]>;
}
export interface Script {
  name: string;
  types: string[];
  keywords: string[];
  power: number;
  toughness: number;
  colors: number;
  cost: Price;
  mv: number;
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
  fx: "Mana ManaReflected Draw GainLife LoseLife Token Pump PumpAll Tap TapAll Untap UntapAll PutCounter PutCounterAll Destroy DestroyAll ChangeZone ChangeZoneAll Sacrifice SacrificeAll DealDamage DamageAll Mill Discard Dig Scry Surveil Cleanup Attach Level RollDice CopyPermanent TakeInitiative Venture AddPhase GainControl ChooseType Proliferate BecomeMonarch Counter Charm Repeat StoreSVar ReplaceEffect",
  on: "ChangesZone Attacks AttackersDeclared SpellCast DamageDone Phase LifeGained Drawn RolledDie RolledDieOnce ClassLevelGained RoomEntered DungeonCompleted",
  static: "Continuous ReduceCost",
  replace: "Moved RollDice",
  enter: "PutCounter",
  kw: "Flying Vigilance Lifelink Trample Haste Menace Reach Deathtouch Indestructible Defender Hexproof Shroud Flash Equip Enchant Class ETBReplacement etbCounter Myriad Mobilize Partner",
  count:
    "Valid ValidHand ValidGraveyard xPaid CardPower CardToughness YourLifeTotal CardCounters DamageAmount LifeAmount LifeYouGainedThisTurn Amount AttackersDeclared YourStartingLife",
}))
  for (const name of words(names)) supported.add(family + " " + name);
for (const kw of ["Double Strike", "First Strike", "Choose a Background"])
  supported.add("kw " + kw);
const knownFields = new Set(
  words(`
AB DB SP Cost Mode Event Execute ReplaceWith SubAbility TriggerZones ActiveZones EffectZone TriggerDescription Description SpellDescription StackDescription AILogic TgtPrompt ChangeTypeDesc Secondary Optional OptionalDecider Mandatory Hidden Reveal Shuffle ShuffleNonMandatory NoLooking SelectPrompt CombatDamage ValidPlayer ValidActivatingPlayer Origin Destination ValidCard ValidCards SacValid ValidSource ValidTarget ValidTgts Affected ChangeType ChangeValid IsPresent ConditionPresent Valid Type Activator Defined Produced ReflectProperty ColorOrType ReplacementResult ETB Tapped TokenTapped TokenAttacking TokenOwner TokenScript AtEOT AddKeyword RemoveKeyword AddType RemoveType KW Phase ValidResult Natural ClassLevel CounterType CharacteristicDefining SetMaxHandSize FirstAttack Alone ExtraPhase AfterPhase FollowedBy ResultSVar ResultSubAbilities IgnoreLower Choices ConditionCompare ConditionSVarCompare SVarCompare PresentCompare SorcerySpeed RememberChanged RememberLKI ClearRemembered DestinationZone DestinationZone2 RestRandomOrder NonLegendary RepeatCheckSVar RepeatSVarCompare RepeatSubAbility RepeatOptional SVar Expression VarName VarValue UnlessCost UnlessPayer`),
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
        const m = key.match(/^(cmc|power|toughness)(GE|LE|EQ|GT|LT)(\d+)$/);
        return m ? { key: m[1], not, op: m[2], value: +m[3] } : { key, not };
      }),
  );
}
const filterKeys = words(
  "ValidCard ValidCards SacValid ValidSource ValidTarget ValidTgts Affected ChangeType ChangeValid IsPresent ConditionPresent Valid ValidSA",
);
const numKeys = words(
  "Amount NumCards NumDmg LifeAmount NumAtt NumDef AddPower AddToughness SetPower SetToughness ChangeNum TokenAmount TokenPower TokenToughness CounterNum DigNum ScryNum SurveilNum NumCycles Modifier Sides NumToMill CheckSVar ConditionCheckSVar CharmNum NumTurns IgnoreLower",
);
const listKeys = words(
  "Origin Destination AddKeyword RemoveKeyword AddType RemoveType KW Phase ValidResult TokenScript TriggerZones",
);
const meta = words(
  "Name ManaCost Types PT Colors Oracle DeckHints DeckHas DeckNeeds AI Picture Text Loyalty HandSizeModifier LifeModifier SetInfo",
);
export function compile(text: string): Script {
  const missing = new Set<string>(),
    blocks = new Set<string>(),
    tokens = new Set<string>();
  const vars: Record<string, string> = Object.create(null),
    data: Record<string, string> = Object.create(null);
  const roots: [string, string][] = [];
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (line.startsWith("ALTERNATE")) {
      missing.add("face alternate");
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
    else if (meta.includes(key)) data[key] = v;
    else missing.add("field " + key);
  }
  function block(name: string) {
    blocks.add(name);
    if (!supported.has(name)) missing.add(name);
  }
  function price(s = ""): Price {
    let tap = false,
      sac = false,
      life = 0,
      x = 0,
      invalid = false,
      mana = "";
    for (const w of words(
      s === "no cost"
        ? ""
        : s.replace(/Sac<1\/CARDNAME\/[^>]+>/g, "Sac<1/CARDNAME>"),
    )) {
      if (w === "T") tap = true;
      else if (w === "X") x++;
      else if (/^Sac<1\/CARDNAME(?:\/[^>]*)?>$/.test(w)) sac = true;
      else if (/^PayLife<\d+>$/.test(w)) life += Number(w.slice(8, -1));
      else if (/^(\d+|[WUBRGC]|[2WUBRG]\/([WUBRG]|P)(\/P)?)$/.test(w))
        mana += "{" + w + "}";
      else {
        invalid = true;
        missing.add("cost " + w.split("<")[0]);
      }
    }
    return { mana: parseCost(mana), tap, sac, life, x, invalid };
  }
  function amount(v: string, depth=0): Amount {
 if(depth>8){missing.add("recursive amount "+v);return 0}
    if (/^[+-]?\d+$/.test(v)) return Number(v);
    if (v === "All") return Infinity;
    if (v.startsWith("+")) v = v.slice(1);
    const raw = vars[v] ?? v;
    const [base, math, ...extra] = raw.split("/");
    if (!raw.includes("$") && !text.includes("ResultSVar$ " + v) && v !== "X")
      missing.add("variable " + v);
    const [prefix, body, aggregate] = base.split("$");
    const [kind, arg = ""] = (body ?? prefix).split(/\.(.*)/);
    const [op, by] = math?.split(".") ?? [];
    if (
      extra.length ||
      aggregate ||
      (math &&
        (!["Plus", "Minus", "Times", "DivideDown", "DivideUp"].includes(op) ||
          !Number.isFinite(+by)&&!vars[by]))
    )
      missing.add("math " + raw);
    const valid = kind.match(/^Valid(Graveyard|Hand)? (.+)$/);
    if (valid) {
      block("count Valid" + (valid[1] ?? ""));
      return {
        kind: "Valid",
        arg: aggregate,
        zone: valid[1],
        filter: filter(valid[2]),
        op,
        by: by?amount(by,depth+1):undefined,
      };
    }
    if (prefix === "Number") return Number.isFinite(+kind)?+kind:0;
    if (!body && v === "X" && !vars[v] && !text.includes("ResultSVar$ X"))
      return { kind: "xPaid", arg: "" };
    if (
      body &&
      prefix !== "Count" &&
      ![
        "Targeted",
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
      by: by?amount(by,depth+1):undefined,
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
      a.Event ? "replace" : a.Mode ? (a.Execute ? "on" : "static") : "fx",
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
    if (a.Defined && !definitions.has(a.Defined)) {
      missing.add("defined " + a.Defined);
      r.blocked = true;
    }
    if (a.ValidPlayer && !["You", "Opponent", "Player"].includes(a.ValidPlayer))
      missing.add("player " + a.ValidPlayer);
    if (a.TriggerZones && a.TriggerZones !== "Battlefield")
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
        r.price.x)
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
    if (a.TriggerZones && a.TriggerZones !== "Battlefield") r.blocked = true;
    if (a.TokenOwner && a.TokenOwner !== "You")
      missing.add("owner " + a.TokenOwner);
    if (a.CounterType && !["P1P1", "M1M1"].includes(a.CounterType))
      missing.add("counter " + a.CounterType);
    for (const k of filterKeys) if (a[k]) r.filters[k] = filter(a[k]);
    for (const k of numKeys) if (a[k]) r.nums[k] = amount(a[k]);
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
              "blocking",
              "tapped",
              "untapped",
              "inZoneBattlefield",
              "counters_GE1_P1P1",
            ].includes(t.key)
          )
            missing.add("filter " + t.key);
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
      if (kw === "Class") {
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
  const [p, t] = (data.PT ?? "0/0").split("/").map(Number);
  const cost = price(data.ManaCost),
    types = words(data.Types ?? "");
  const colors = cost.mana.pips.reduce((n, p) => n | p.mask, 0) & 31;
  if (!data.Name || !data.Types) missing.add("script missing");
  return {
    name: data.Name ?? "?",
    types,
    keywords,
    power: p || 0,
    toughness: t || 0,
    colors,
    cost,
    mv: costSize(cost.mana),
    basicMana: types.reduce((n, t) => n | (basics[t] ?? 0), 0),
    needsLand: !!vars.NeedsToPlay,
    rules,
    missing: [...missing],
    blocks: [...blocks],
    tokens: [...tokens],
  };
}
