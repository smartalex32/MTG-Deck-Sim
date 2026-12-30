// Offline only. Pipe stdout outside the checkout. See docs/research/script-usage.md.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { play } from "../src/sim/play.ts";
import { localCatalog, localDecks } from "./script-input.mjs";

const total = (xs) => xs.reduce((a, b) => a + b, 0);
const inc = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);
const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const cache = new WeakMap();
function abilities(def, kind) {
  if (!def) return [];
  if (!cache.has(def)) {
    const rules = def.rules.flatMap((r) => [r, ...(r.grants ?? [])]);
    cache.set(def, {
      triggered: rules.filter((r) => r.kind === "on"),
      activated: rules.filter(
        (r) => r.args.AB && !["Mana", "ManaReflected"].includes(r.op),
      ),
    });
  }
  return cache.get(def)[kind];
}
function label(kind, def, r) {
  const i = abilities(def, kind).indexOf(r);
  return i < 0
    ? kind + " ?"
    : kind + " " + (i + 1) + " " + r.op + (r.run ? " " + r.run.op : "");
}
// GameLogFormatter identifies the host, not the ability. Use the resolution
// text when unique, falling back only to an unambiguous target signature.
function identify({ def, kind, targeted }, text) {
  const rules = abilities(def, kind);
  // Keyword reminders can contain the entire prefix of another trigger.
  // Prowess and "whenever you cast a noncreature spell" are common together.
  if (/^Resolve Stack: Prowess\b/.test(text))
    return rules.find(
      (r) =>
        r.op === "SpellCast" &&
        r.run?.op === "Pump" &&
        !r.args.TriggerDescription,
    );
  if (/^Resolve Stack: Evolve\b/.test(text))
    return rules.find((r) => r.args.EvolveCheck);
  if (rules.length === 1) return rules[0];
  // DigEffect generates a player-specific stack description.
  if (
    kind === "activated" &&
    /\b(?:looks? at|reveals?) the top .+? cards? of (?:their|your|his or her) library/i.test(
      text,
    )
  ) {
    const digs = rules.filter((r) => r.op === "Dig");
    if (digs.length === 1) return digs[0];
  }
  const desc = normalize(text);
  const matching = rules.filter((r) => {
    const s = r.args.TriggerDescription ?? r.args.SpellDescription;
    if (!s) return false;
    const needle = normalize(
      s
        .replaceAll("CARDNAME", def.name)
        .replaceAll("NICKNAME", def.name.split(",")[0]),
    );
    return (
      needle &&
      (desc.includes(needle) ||
        (needle.length >= 28 && desc.includes(needle.slice(0, 28))))
    );
  });
  if (matching.length === 1) return matching[0];
  const candidates = (matching.length ? matching : rules).filter((r) => {
    for (let part = r.run ?? r; part; part = part.next) {
      if (!part.args.ValidTgts) continue;
      if (targeted) return true;
      if (part.args.TargetMin !== "0") return false;
    }
    return !targeted;
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}
export function gameCounts(commanders) {
  const cards = new Map();
  function count(name, event, n = 1) {
    if (!name) return;
    if (!cards.has(name)) cards.set(name, new Map());
    if (event) inc(cards.get(name), event, n);
  }
  for (const name of commanders) count(name);
  return { cards, count };
}
export function parseUsage(log, defs, commanders = []) {
  const { cards, count } = gameCounts(commanders);
  const stack = [];
  function finish(item, text = "") {
    if (!item || item.kind === "cast") return;
    const { name, def, kind } = item;
    if (kind === "triggered" && /^Resolve Stack: Ward\b/.test(text))
      count(name, "triggered Ward");
    else count(name, label(kind, def, identify(item, text)));
  }
  for (const line of log.split(/\r?\n/)) {
    let m;
    if (
      (m = line.match(
        /^Add To Stack: Ai\(\d+\)-.+? (cast|triggered|activated) (.*?)( targeting \[.*)?$/,
      ))
    ) {
      const [, kind, name, target] = m;
      count(name, kind);
      if (kind !== "cast" && target) {
        count(name, kind + " targeted");
        if (target.includes(name + " ("))
          count(name, kind + " targets namesake");
      }
      stack.push({ kind, name, def: defs.get(name), targeted: !!target });
    } else if (
      line.startsWith("Resolve Stack: ") &&
      !/^Resolve Stack: Ai\(\d+\)-.*? (scried|surveiled|chose|has chosen)\b/.test(
        line,
      )
    ) {
      finish(stack.pop(), line);
    } else if (
      (m = line.match(
        /^(?:Combat: )?Ai\(\d+\)-.+? assigned (.+) to (attack|block) .+\.$/,
      ))
    ) {
      for (const [, name] of m[1].matchAll(
        /(?:^|, | and )(.+?) \(H?\d+\)(?=$|, | and )/g,
      ))
        count(name, m[2]);
    } else if ((m = line.match(/^Damage: (.+?) \(H?\d+\) deals (\d+) /))) {
      count(m[1], "damage", +m[2]);
    } else if (
      (m = line.match(
        /^Zone Change: (.+) \(H?\d+\) was put into (Graveyard|Exile) from Battlefield/,
      ))
    ) {
      count(m[1], "to " + m[2]);
    } else if ((m = line.match(/^Land: .+? played (.+) \(H?\d+\)/)))
      count(m[1], "land");
  }
  for (const item of stack) finish(item);
  return cards;
}

// Decorate one game, never the prototype. Do not request a trace, recompute
// layers, query the policy or consume randomness. Restore provenance on nesting.
export function observeUsage(commanders) {
  const { cards, count } = gameCounts(commanders);
  return {
    cards,
    setup(g) {
      let source;
      const { effect, emit, announce, cycle, unearth } = g;
      g.effect = function (ctx, r) {
        const prior = source;
        source = ctx.host.def.name;
        try {
          return effect.call(this, ctx, r);
        } finally {
          source = prior;
        }
      };
      g.emit = function (mode, e, observers) {
        const name = e.card?.def.name;
        if (mode === "DamageDone") count(name, "damage", e.amount);
        if (mode === "LandPlayed") count(name, "land");
        if (
          mode === "ChangesZone" &&
          e.origin === "Battlefield" &&
          ["Graveyard", "Exile"].includes(e.destination)
        )
          count(name, "to " + e.destination);
        if (source && mode === "TokenCreated") count(source, "tokens made");
        if (source && mode === "CounterAddedOnce")
          count(source, "counters placed", e.amount);
        if (source && mode === "ChangesZone") count(source, "cards moved");
        return emit.call(this, mode, e, observers);
      };
      g.announce = function (item) {
        const { host, spell, trigger, rule } = item;
        const kind = spell
          ? "cast"
          : !trigger && rule?.args.AB
            ? "activated"
            : "triggered";
        count(host.def.name, kind);
        if (!spell) {
          count(
            host.def.name,
            item.ward
              ? "triggered Ward"
              : label(kind, host.def, trigger ?? rule),
          );
          const targets = [...(item.announced?.values() ?? [])].flat();
          if (targets.length) count(host.def.name, kind + " targeted");
          if (targets.some((t) => t.def?.name === host.def.name))
            count(host.def.name, kind + " targets namesake");
        }
        return announce.call(this, item);
      };
      for (const [key, fn] of Object.entries({ cycle, unearth }))
        g[key] = function (c) {
          const ok = fn.call(this, c);
          if (ok) {
            count(c.def.name, "activated");
            count(c.def.name, "activated ?");
          }
          return ok;
        };
    },
    begin() {},
    end() {},
    declared(list) {
      for (const c of list) count(c.def.name, "attack");
    },
    blocked(g) {
      for (const c of g.field) if (c.blocking) count(c.def.name, "block");
    },
  };
}

// Keep a game as the sampling unit. Counts within one game can be very
// correlated. Use cluster-robust standard errors for repeated simulated lineups.
const hidden = new Set(["tokens made", "counters placed", "cards moved"]);
export function aggregate(pool, lineup, counts, names) {
  for (const [name, events] of counts) {
    const card = pool.get(name);
    if (!card || !names.has(name)) continue;
    if ([...events.keys()].some((k) => !hidden.has(k)) || card.commander)
      card.seen.push([lineup, events]);
    card.games.push([lineup, events]);
    for (const key of events.keys()) card.keys.add(key);
  }
}
export function sample(xs, key, exposure) {
  const groups = new Map();
  let n = 0,
    events = 0,
    used = 0;
  for (const [lineup, map] of xs) {
    const count = map.get(key) ?? 0;
    if (!groups.has(lineup)) groups.set(lineup, [0, 0]);
    const g = groups.get(lineup);
    g[0]++;
    g[1] += count;
    n++;
    events += count;
    if (count) used++;
  }
  if (exposure) {
    n = 0;
    for (const [id, size] of exposure) {
      if (!size) continue;
      n += size;
      groups.set(id, [size, groups.get(id)?.[1] ?? 0]);
    }
  }
  if (!n) return { n, events, rate: null, ci: null };
  const rate = events / n;
  const k = groups.size;
  const variance = total(
    [...groups.values()].map(([m, y]) => (y - m * rate) ** 2),
  );
  const half = k > 1 ? (1.96 * Math.sqrt((variance * k) / (k - 1))) / n : 0;
  // Envelope the cluster estimate with the Poisson score interval, so
  // sparse and all-zero samples do not imply perfect precision.
  const offset = 1.96 ** 2 / 2,
    radius = 1.96 * Math.sqrt(events + offset / 2);
  const ci = [
    Math.max(0, Math.min(rate - half, (events + offset - radius) / n)),
    Math.max(rate + half, (events + offset + radius) / n),
  ];
  // Wilson interval for incidence remains informative even at zero.
  const z = 1.96,
    z2 = z * z,
    p = used / n,
    d = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / d,
    width = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / d;
  return {
    n,
    events,
    used,
    rate,
    ci,
    incidence95: [Math.max(0, mid - width), Math.min(1, mid + width)],
  };
}
function makePool(defs, commanders) {
  return new Map(
    [...defs.keys()].map((name) => [
      name,
      {
        commander: commanders.has(name),
        keys: new Set(),
        seen: [],
        games: [],
        eligible: 0,
        exposure: new Map(),
      },
    ]),
  );
}
// An unresolved Java announcement could belong to this ability. Even
// when the simulator exceeds that upper bound twofold, absence is unknown.
export function usageGroup(x, y, unknown = 0) {
  if (!x && !y) return null;
  if (!y) return "never fires";
  if (!x && !unknown) return "Java never uses";
  return x >= 2 * y || y >= 2 * (x + unknown) ? "frequency" : null;
}
function rows(java, sim, defs) {
  const output = [];
  for (const [name, j] of java) {
    const s = sim.get(name);
    if (!j.eligible) continue;
    const keys = new Set([
      ...j.keys,
      ...s.keys,
      "cast",
      "attack",
      "block",
      "damage",
      "to Exile",
      "to Graveyard",
      "activated",
      "triggered",
      ...hidden,
    ]);
    const def = defs.get(name);
    for (const kind of ["triggered", "activated"])
      for (const r of abilities(def, kind)) keys.add(label(kind, def, r));
    for (const key of keys) {
      const a = hidden.has(key) ? null : sample(j.seen, key),
        b = sample(hidden.has(key) ? s.games : s.seen, key);
      const row = {
        name,
        key,
        commander: j.commander,
        full: !def.missing.length,
        java: a,
        sim: b,
        available: [j.eligible, s.eligible],
      };
      const eligibleJava = a ? sample(j.seen, key, j.exposure) : null;
      const eligibleSim = sample(
        hidden.has(key) ? s.games : s.seen,
        key,
        s.exposure,
      );
      row.perGame95 = [eligibleJava?.ci ?? null, eligibleSim.ci];
      const x = eligibleJava?.rate ?? 0,
        y = eligibleSim.rate;
      row.perGame = [a ? x : null, y];
      if (a && y !== null && (x || y)) {
        // Rank aggregate announcements once. Split into individual abilities
        // when ambiguous Java announcements cannot erase the discrepancy.
        const kind = key.split(" ")[0];
        const stack = ["triggered", "activated"].includes(kind);
        const split = stack && abilities(def, kind).length > 1;
        const unknown = split
          ? sample(j.seen, kind + " ?").events / j.eligible
          : 0;
        const category = usageGroup(x, y, unknown);
        const rankable =
          !stack || (split ? /^\w+ \d+ /.test(key) : key === kind);
        if (
          category &&
          rankable &&
          key !== "land" &&
          !def.types.includes("Basic")
        ) {
          row.group = category;
          row.direction = x > y ? "rare" : "often";
          const impact =
            ((j.commander ? 3 : 1) * (stack ? 2 : 1)) /
            (key === "damage" ? 5 : 1);
          const support = Math.max(
            a.used ?? 0,
            ((b.used ?? 0) * j.eligible) / s.eligible,
          );
          // Reduce the leverage of one explosive game or copy loop.
          row.score =
            Math.abs(x - y) *
            impact *
            Math.sqrt(j.eligible) *
            Math.min(1, support / 5);
        }
      }
      output.push(row);
    }
  }
  return output.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}
// Agreement is the fraction of event mass shared by both engines. Count
// the stack totals once, regardless of ambiguous individual resolutions.
export function summary(rows) {
  const groups = { "never fires": 0, frequency: 0, "Java never uses": 0 };
  let gap = 0,
    mass = 0;
  for (const {
    key,
    available,
    perGame: [x, y],
    group,
  } of rows) {
    if (group) groups[group]++;
    if (
      x == null ||
      y == null ||
      ![
        "cast",
        "activated",
        "triggered",
        "attack",
        "block",
        "damage",
        "to Graveyard",
        "to Exile",
      ].includes(key)
    )
      continue;
    const weight = available[0] / (key === "damage" ? 5 : 1);
    gap += Math.abs(x - y) * weight;
    mass += (x + y) * weight;
  }
  return { groups, agreement: mass ? 1 - gap / mass : null };
}
async function run() {
  if (process.argv[2] === "summary") {
    for (const path of process.argv.slice(3)) {
      const rows = readFileSync(path, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      console.log(path, summary(rows));
    }
    return;
  }
  const root = process.env.FORGE_TOOLS ?? ".tools",
    seeds = Number(process.argv[2] ?? 10);
  if (!Number.isSafeInteger(seeds) || seeds < 10)
    throw Error("Expected at least 10 seeds");
  const catalog = localCatalog(root);
  const sets = ["pod-dev", "pod-holdout2"].map((set, i) => {
    const folder = join(root, set);
    const decks = localDecks(catalog, folder);
    const pods = JSON.parse(
      readFileSync(join(folder, "pods.json"), "utf8"),
    ).slice(0, i ? 240 : 200);
    return { folder, decks, pods };
  });
  for (const id of ["r_1_1_goblin", "c_a_treasure_sac"]) catalog.get(id, true);
  const decks = sets.flatMap((s) => s.decks);
  const defs = new Map(
    decks.flatMap((d) => [...d.main, ...d.commanders].map((c) => [c.name, c])),
  );
  const commanders = new Set(
    decks.flatMap((d) => d.commanders.map((c) => c.name)),
  );
  const java = makePool(defs, commanders),
    sim = makePool(defs, commanders);
  let lineups = 0,
    completed = 0;
  for (const { folder, decks, pods } of sets)
    for (const row of pods) {
      const id = row[4],
        path = join(folder, "logs", id + ".log.gz");
      if (!existsSync(path)) continue;
      const log = gunzipSync(readFileSync(path)).toString();
      if (!log.includes("Game Outcome:")) continue;
      const group = row.slice(0, 4).map((i) => decks[i]);
      const names = new Set(
        group.flatMap((d) => [...d.main, ...d.commanders].map((c) => c.name)),
      );
      const command = group.flatMap((d) => d.commanders.map((c) => c.name));
      lineups++;
      aggregate(java, id, parseUsage(log, defs, command), names);
      let finished = 0;
      for (let i = 0; i < seeds; i++) {
        const obs = observeUsage(command);
        const { record } = play(
          group,
          catalog.tokens,
          1 + 31 * id + 7919 * i,
          undefined,
          false,
          "forge",
          obs,
        );
        if (record.status !== "completed") continue;
        aggregate(sim, id, obs.cards, names);
        finished++;
        completed++;
      }
      for (const name of names) {
        const j = java.get(name),
          s = sim.get(name);
        j.eligible++;
        s.eligible += finished;
        j.exposure.set(id, 1);
        s.exposure.set(id, finished);
      }
    }
  const all = rows(java, sim, defs);
  for (const row of all) console.log(JSON.stringify(row));
  console.error({ lineups, completed, ...summary(all) });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run();
