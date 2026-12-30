// Compile the raw pool, not a sample of decks. Treat the vocabulary scan as
// a lead for source inspection. Dynamic dispatch and generated rules can
// produce both false positives and false negatives.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { scriptFiles } from "./forge-scripts.mjs";
import { compare } from "../src/sim/model.ts";
import { compile } from "../src/sim/compile.ts";
const source = (name) =>
  readFileSync(new URL("../src/sim/" + name + ".ts", import.meta.url), "utf8");
const game = source("game"),
  model = source("model");
const runtime = [
  game,
  model,
  ...["mana", "ai", "play", "combat"].map(source),
].join("\n");
const captures = (s, re) => new Set([...s.matchAll(re)].map((m) => m[1]));
const cases = (s) => captures(s, /case "([^"]+)":/g);
const events = captures(runtime, /\.emit\(\s*"([^"]+)"/g);
events.add("ChangesZoneAll");
events.add("SpellCastOrCopy");
const phases = captures(runtime, /\bphase\("([^"]+)"\)/g);
phases.add("EndCombat");
const defined = cases(
  game.slice(
    game.indexOf("  recipients(ctx:"),
    game.indexOf("  private joinAttack("),
  ),
);
const amounts = cases(
  model.slice(
    model.indexOf("export function amount("),
    model.indexOf("function presentCards("),
  ),
);
const properties = cases(
  model.slice(
    model.indexOf("export function matches("),
    model.indexOf("export function amount("),
  ),
);
const fields = captures(runtime, /\.([A-Z][A-Za-z0-9_]*)\b/g);
// These are transformed into other fields or script graph edges during
// compilation, enforced by compile.ts, or pure UI/visibility flags in Forge.
const compiled = new Set(
  "ETB ReplacementResult StaticAbilities staticAbilities StaticEffect AddAbility AddTrigger AddStaticAbility ReplacementEffects Triggers Abilities TrueSubAbility FalseSubAbility ResultSubAbilities RepeatSubAbility AddSVar AddSVars AddTriggers AddAbilities AddStaticAbilities AddReplacementEffects TriggersWhenSpent VoteSubAbility VoteTiedAbility VoteMessage Separator ChosenPile UnchosenPile UntapUpTo ExtraPhase AfterPhase FollowedBy MayLookAt WithMayLook ExileFaceDown NoLooking NoPeek ShuffleNonMandatory ChooseCounter RevealOptional Reorder".split(
    " ",
  ),
);
const metadata =
  /Description$|Desc$|Prompt$|Title$|^AI|^(DB|SP|AB|Execute|Event|ReplaceWith|SubAbility|TriggerDescription|Cost|PrecostDesc|Secondary|Hidden|Mandatory|PowerUp|Ultimate|ShowChoice|NoReveal|Image|SacMessage|StackDescription)$/;
const players = new Set([
  "Player",
  "You",
  "Opponent",
  "Other",
  "DefendingPlayer",
  "ChosenPlayer",
  "EnchantedBy",
  "withMostLife",
  "isMonarch",
  "ActivePlayer",
  "LostLifeThisTurn",
  "IsPoisoned",
  "IsCorrupted",
  "life",
]);
function* walk(roots, seen = new Set()) {
  for (const r of roots) {
    if (!r || seen.has(r)) continue;
    seen.add(r);
    yield r;
    yield* walk(
      [
        r.run,
        r.next,
        r.yes,
        r.no,
        r.staticEffect,
        r.whenSpent,
        ...r.choices,
        ...(r.grants ?? []),
        ...(r.statics ?? []),
        ...r.rolls.map((x) => x.run),
      ],
      seen,
    );
  }
}
export function findings(def, types) {
  const issues = new Set();
  function filter(f) {
    for (const group of f ?? [])
      for (const t of group) {
        if (
          t.tk === 18 &&
          !types.has(t.key) &&
          !players.has(t.key) &&
          !t.not &&
          !t.cm
        )
          issues.add("filter " + t.key);
        if (
          t.tk === 20 &&
          !properties.has(t.key) &&
          !players.has(t.key) &&
          !(t.key.startsWith("named") && t.key.length > 5)
        )
          issues.add("filter " + t.key);
        if (group.some((x) => x.key === t.key && x.not !== t.not))
          issues.add("contradiction " + t.key);
      }
  }
  function amount(a) {
    if (!a || typeof a === "number") return;
    if (!amounts.has(a.kind)) issues.add("count " + a.kind);
    filter(a.filter);
    amount(a.base);
    amount(a.by);
  }
  for (const r of walk(def.rules)) {
    if (r.kind === "on" && !events.has(r.op)) issues.add("event " + r.op);
    const a = r.args;
    if (a.Defined && !r.filters.Defined && !defined.has(a.Defined))
      issues.add("defined " + a.Defined);
    if (r.blocked) continue;
    if (r.kind === "on") {
      if (
        r.op === "Phase" &&
        r.lists.Phase &&
        !r.lists.Phase.some((p) => phases.has(p))
      )
        issues.add("phase " + a.Phase);
      if (!r.run) issues.add("missing effect " + r.op);
    }
    if (a.PlayerTurn === "True" && a.OpponentTurn === "True")
      issues.add("contradiction turn");
    for (const k of ["CheckSVar", "ConditionCheckSVar"]) {
      const n = r.nums[k],
        cmp = r.comparisons[k.replace("Check", "") + "Compare"];
      if (
        typeof n === "number" &&
        (!cmp || Number.isFinite(cmp[1])) &&
        !compare(n, cmp)
      )
        issues.add("condition " + k);
    }
    for (const [key, f] of Object.entries(r.filters))
      if (key !== "ValidSA" && key !== "ValidSpell" && key !== "RestrictValid")
        filter(f);
    // The recipient switch returns targets for an unrecognised name.
    // A player-only operation cannot consume a card-only definition.
    if (
      ["GainLife", "LoseLife", "Draw", "Mill", "Discard"].includes(r.op) &&
      [
        "Self",
        "Equipped",
        "Attached",
        "ChosenCard",
        "TriggeredCard",
        "TriggeredAttackerLKICopy",
      ].includes(a.Defined)
    )
      issues.add("defined player " + a.Defined);
    for (const x of Object.values(r.nums)) amount(x);
    if (
      r.kind === "on" &&
      (r.filters.ValidCard || r.filters.ValidSource) &&
      [
        "Phase",
        "LifeGained",
        "LifeLost",
        "Scry",
        "DungeonCompleted",
        "RoomEntered",
        "RolledDie",
        "RolledDieOnce",
        "TokenCreatedOnce",
        "AttackersDeclared",
        "AttackersDeclaredOneTarget",
      ].includes(r.op)
    )
      issues.add("condition missing event card " + r.op);
    if (r.kind === "on" && ["DamageAll", "MilledAll"].includes(r.op)) {
      for (let step = r.run; step; step = step.next) {
        if (
          [
            "TriggeredPlayer",
            "TriggeredAttackingPlayer",
            "TriggeredActivator",
          ].includes(step.args.Defined)
        )
          issues.add("defined player missing on " + r.op);
      }
    }
    for (const key of Object.keys(a)) {
      if (key === "Controller" && r.op === "Play" && a[key] === "You") continue;
      if (key === "Skip" && r.op === "BeginPhase" && a[key] === "True")
        continue;
      if (key === "AnyNumber" && r.op === "ChangeZone" && a.WithTotalCMC)
        continue;
      if (
        key === "RemoveKeywords" &&
        r.op === "Animate" &&
        a[key]?.startsWith("Enchant:Creature.inZoneGraveyard")
      )
        continue;
      if (
        !compiled.has(key) &&
        !metadata.test(key) &&
        !fields.has(key) &&
        !runtime.includes('"' + key + '"') &&
        !Object.hasOwn(r.lists, key) &&
        !Object.hasOwn(r.filters, key) &&
        !Object.hasOwn(r.nums, key)
      )
        issues.add("review parameter " + key);
    }
  }
  return [...issues];
}
function run() {
  const root = process.env.FORGE_TOOLS ?? ".tools";
  const files = [...scriptFiles(join(root, "forge-scripts"))];
  const types = new Set(["Emblem", "Effect", "Nautilid"]);
  for (const line of readFileSync(
    join(root, "forge-2.0.14/res/lists/TypeLists.txt"),
    "utf8",
  ).split(/\r?\n/))
    types.add(line.split(":")[0].trim());
  for (const file of files)
    for (const [, line] of readFileSync(file, "utf8").matchAll(
      /^(?:Types|.*?AddType\$)\s*:?([^|\r\n]+)/gm,
    ))
      for (const type of line.trim().split(/[\s,&]+/)) types.add(type);
  const groups = new Map();
  let full = 0,
    flagged = 0,
    fullFlagged = 0;
  for (const file of files) {
    const raw = readFileSync(file, "utf8"),
      def = compile(raw);
    const issues = findings(def, types);
    const supported = !def.missing.length;
    if (supported) full++;
    if (issues.length) {
      flagged++;
      if (supported) fullFlagged++;
    }
    const add = (issue) => {
      if (!groups.has(issue)) groups.set(issue, { issue, cards: [], full: [] });
      const row = groups.get(issue);
      row.cards.push(def.name);
      if (supported) row.full.push(def.name);
    };
    for (const issue of issues) add(issue);
    for (const [key, re] of Object.entries({
      "zone origin": /ThisTurnEnteredFrom_/,
      "registered life":
        /PlayerCount(?:DefinedRegistered|RegisteredOpponents)\$HighestLifeLostThisTurn/,
      "combat damage batch": /Mode\$ DamageAll\b/,
      backup: /^K:Backup:/m,
      evolve: /^K:Evolve\b/m,
      "after evolve": /Mode\$ Evolved\b/,
      "animated grants":
        /(?:DB|AB|SP)\$ Animate(?:All)?\b[^\r\n]* (?:Triggers|Abilities|[sS]taticAbilities)\$/,
      "loyalty order": /^A:.*Planeswalker\$ True/m,
      "loyalty untap": /^A:AB\$ Untap .*Planeswalker\$ True/m,
      "chosen modes": /SetChosenMode\$ True/,
      "loyalty pump": /^A:AB\$ Pump .*Planeswalker\$ True/m,
      "player aura": /^K:Enchant:Player/m,
      graft: /^K:Graft:/m,
      monstrosity: /Monstrosity\$/,
      encore: /^K:Encore:/m,
      "tap other permanents": /^A:AB\$ .*Cost\$ [^|]*tapXType</im,
      "choose clone": /AILogic\$ Clone\b/,
      "attack animation": /DB\$ Animate\b[^\r\n]*Defined\$ TriggeredAttacker/,
      "target restrictions": /Mode\$ CantTarget\b/,
      "triggered damage recipients":
        /TriggeredPlayersTargets\$Amount|Defined\$ TriggeredTargets\b/,
    }))
      if (re.test(raw)) add("scope " + key);
  }
  console.error({ files: files.length, full, flagged, fullFlagged });
  for (const row of [...groups.values()].sort(
    (a, b) => b.full.length - a.full.length || b.cards.length - a.cards.length,
  ))
    console.log(JSON.stringify(row));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run();
