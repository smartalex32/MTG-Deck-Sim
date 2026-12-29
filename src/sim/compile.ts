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
      by?: number;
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
  "ValidCard ValidCards ValidSource ValidTarget ValidTgts Affected ChangeType ChangeValid IsPresent ConditionPresent Valid ValidSA",
);
const numKeys = words(
  "Amount NumCards NumDmg LifeAmount NumAtt NumDef AddPower AddToughness SetPower SetToughness ChangeNum TokenAmount TokenPower TokenToughness CounterNum DigNum ScryNum SurveilNum NumCycles Modifier Sides NumToMill CheckSVar ConditionCheckSVar CharmNum NumTurns",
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
    for (const w of words(s === "no cost" ? "" : s)) {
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
  function amount(v: string): Amount {
    if (/^[+-]?\d+$/.test(v)) return Number(v);
    if (v === "All") return Infinity;
    const raw = vars[v] ?? v;
    const [base, math, ...extra] = raw.split("/");
    const [prefix, body, aggregate] = base.split("$");
    const [kind, arg = ""] = (body ?? prefix).split(/\.(.*)/);
    const [op, by] = math?.split(".") ?? [];
    if (
      extra.length ||
      aggregate ||
      (math &&
        (!["Plus", "Minus", "Times", "DivideDown", "DivideUp"].includes(op) ||
          !Number.isFinite(+by)))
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
        by: +by,
      };
    }
    if (prefix === "Number") return +kind;
    if (body) block("count " + kind);
    return {
      kind: body ? kind : "variable",
      arg: body ? (prefix === "Count" ? arg : prefix) : v,
      op,
      by: +by,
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
      blocked: false,
    };
    for (const k of filterKeys) if (a[k]) r.filters[k] = filter(a[k]);
    for (const k of numKeys) if (a[k]) r.nums[k] = amount(a[k]);
    for (const k of listKeys)
      if (a[k]) r.lists[k] = a[k].split(/\s*(?:,| & )\s*/);
    for (const id of r.lists.TokenScript ?? []) tokens.add(id);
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
