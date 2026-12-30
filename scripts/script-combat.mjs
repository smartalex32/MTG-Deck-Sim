// Offline Forge sim stdout reader. No Java, network, or writes to the data directory.
// Each row describes one turn. Counts from explicit combat messages survive even
// when the log cannot identify enough objects for a board or eligibility estimate.
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { play } from "../src/sim/play.ts";
import { canAttack } from "../src/sim/combat.ts";

const ids = (s) =>
  [...s.matchAll(/(?:^|, | and )(.+?) \((H?\d+)\)(?=$|, | and |[.])/g)].map(
    ([, name, id]) => ({ name, id }),
  );
const seat = (s) => Number(s.match(/Ai\((\d+)\)/)?.[1]) - 1;
const blank = (turn, p, t) => ({
  turn,
  p,
  t,
  attacks: [],
  blocks: [],
  deaths: [],
  damage: 0,
});
const numbers = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

// Card IDs are absent on a normal creature resolution. Bind them lazily at
// the first combat, mana ability or departure. Never split a name on commas.
export function parseCombat(text, lookup) {
  const rows = [],
    casts = [],
    stack = [],
    boards = Array.from({ length: 4 }, () => []),
    turns = [0, 0, 0, 0],
    absent = new Set(),
    uncertain = new Set();
  let row,
    combat = false,
    damageStep = false,
    serial = 0;
  const obj = (name, id, p) => {
    const all = boards.flat();
    let card = all.find((c) => c.id === id);
    if (card) return card;
    const candidates = all.filter(
      (c) =>
        !c.id &&
        (p == null || c.p === p) &&
        (c.name === name ||
          (c.token &&
            name.endsWith(" Token") &&
            c.name.includes(name.slice(0, -6)))),
    );
    if (!candidates.length) return;
    if (
      candidates.length > 1 &&
      candidates.some(
        (c) => c.p !== candidates[0].p || c.entered !== candidates[0].entered,
      )
    )
      for (const c of candidates) uncertain.add(c.p);
    card = candidates[0];
    card.id = id;
    return card;
  };
  const add = (p, name, power, token = false, ability = "") => {
    const def = token ? undefined : lookup(name);
    boards[p].push({
      p,
      name,
      power,
      token,
      ref: ++serial,
      entered: row.turn,
      defender:
        !!def?.keywords.includes("Defender") || /\bdefender\b/i.test(ability),
      haste: !!def?.keywords.includes("Haste") || /\bhaste\b/i.test(ability),
    });
  };
  for (const line of text.split(/\r?\n/)) {
    let m;
    if ((m = line.match(/^Turn: Turn (\d+) \(Ai\((\d+)\)/))) {
      const p = +m[2] - 1;
      row = blank(+m[1], p, ++turns[p]);
      rows.push(row);
      absent.delete(p);
      combat = damageStep = false;
      continue;
    }
    if (!row) continue;
    const p = row.p;
    if (line.startsWith("Phase:")) {
      damageStep = / (?:First Strike |Combat )Damage Step$/.test(line);
      if (line.endsWith("Declare Attackers Step")) {
        if (row.board) {
          row.extra = true;
          continue;
        }
        combat = true;
        row.opps = 3 - absent.size;
        row.board = boards.map((cards, i) =>
          absent.has(i) || uncertain.has(i)
            ? null
            : cards.map((c) => ({
                name: c.name,
                ref: c.ref,
                power: c.power,
                eligible:
                  !c.defender &&
                  (c.entered < row.turn || c.haste) &&
                  c.tapped !== row.turn,
              })),
        );
      } else if (line.endsWith("End of Combat Step")) combat = false;
    } else if ((m = line.match(/^Life: .*Ai\((\d+)\).* > (-?\d+)$/))) {
      if (+m[2] <= 0) absent.add(+m[1] - 1);
      else absent.delete(+m[1] - 1);
    } else if (
      (m = line.match(
        /^Add To Stack: Ai\((\d+)\)-.*? (cast|triggered|activated) (.+)$/,
      ))
    ) {
      const who = +m[1] - 1;
      stack.push(who);
      if (m[2] === "cast")
        casts.push({ name: m[3].split(" targeting [")[0], p: who });
    } else if (line.startsWith("Resolve Stack: ")) {
      const controller = stack.pop();
      if (
        (m = line.match(/^Resolve Stack: (.+?) - Creature (-?\d+) \/ -?\d+/))
      ) {
        const i = casts.map((c) => c.name).lastIndexOf(m[1]);
        if (i >= 0) add(casts.splice(i, 1)[0].p, m[1], +m[2]);
        else uncertain.add(controller ?? p);
      } else if (/\bcreate\b.*creature tokens?\b/i.test(line)) {
        const tok = line.match(
          /\bcreate (a|an|one|two|three|four|five|six|seven|eight|nine|ten) (\d+)\/\d+ (.+?) creature tokens?\b(.*)/i,
        );
        if (
          controller === undefined ||
          /each player|each opponent|target player creates/i.test(line)
        ) {
          for (let i = 0; i < 4; i++) uncertain.add(i);
        } else if (tok && !/for each|equal to|that many|twice/i.test(line)) {
          for (let n = numbers[tok[1].toLowerCase()]; n > 0; n--)
            add(controller, tok[3], +tok[2], true, tok[4]);
        } else uncertain.add(controller);
      } else if (
        /\bgain control of (?:target|all|each)|exchange control|switch control/i.test(
          line,
        )
      ) {
        for (let i = 0; i < 4; i++) uncertain.add(i);
      } else if (
        /(?:return|put).*creature.*(?:onto|to) the battlefield|becomes? (?:a|an) .*creature|create .* copy of/i.test(
          line,
        )
      ) {
        uncertain.add(controller ?? p);
      }
    } else if ((m = line.match(/^Mana: (.+) \((\d+)\) - .*\{T\}/))) {
      const c = obj(m[1], m[2], p);
      if (c) c.tapped = row.turn;
    } else if (
      (m = line.match(
        /^Zone Change: (.+) \((H?\d+)\) was put into (\w+) from Battlefield/,
      ))
    ) {
      const c = obj(m[1], m[2]);
      if (c) boards[c.p].splice(boards[c.p].indexOf(c), 1);
      if (
        combat &&
        m[3] === "Graveyard" &&
        [...row.attacks, ...row.blocks].some((a) => a.id === m[2])
      )
        row.deaths.push(m[2]);
      // GameLogFormatter writes a single Combat prefix per multiline event.
    } else if (
      (m = line.match(
        /^(?:Combat: )?Ai\(\d+\)-.+? didn't block .+ \((H?\d+)\)\.$/,
      ))
    ) {
      (row.unblocked ??= []).push(m[1]);
    } else if (
      (m = line.match(
        /^(?:Combat: )?Ai\((\d+)\)-.+? assigned (.+) to (attack|block) (.+)\.$/,
      ))
    ) {
      const who = +m[1] - 1;
      const cards = ids(m[2]);
      if (cards.length !== (m[2].match(/\(H?\d+\)/g) ?? []).length)
        row.badCombat = true;
      for (const { name, id } of cards) {
        const c = obj(name, id, who);
        if (!c || c.p !== who) {
          uncertain.add(who);
          if (row.board) row.board[who] = null;
        }
        if (m[3] === "attack") {
          const to = seat(m[4]);
          row.attacks.push({
            name,
            id,
            ref: c?.ref,
            fresh: c && c.entered === row.turn,
            haste: c?.haste,
            base: c?.power,
            to: Number.isFinite(to) ? to : m[4],
          });
          if (!row.board?.[who]?.find((x) => x.ref === c?.ref)?.eligible)
            row.unknownEligibility = true;
        } else
          row.blocks.push({
            name,
            id,
            p: who,
            against: m[4].match(/\((H?\d+)\)$/)?.[1],
          });
      }
    } else if (
      damageStep &&
      (m = line.match(
        /^Damage: .* deals (\d+) combat damage(?: \(.+?\))? to Ai\(/,
      ))
    ) {
      row.damage += +m[1];
    }
  }
  return rows.filter((r) => r.board && !r.extra && !r.badCombat);
}

function observe(rows) {
  let row, transitions, start;
  return {
    begin(g) {
      const p = g.active;
      row = blank(g.turn, p.id, p.stats.t);
      row.opps = g.opponents(p).length;
      row.board = g.players.map((pl) =>
        pl.lost
          ? null
          : g.field
              .filter((c) => c.ctrl === pl && c.creature)
              .map((c) => ({
                name: c.def.name,
                ref: c.id,
                power: c.def.power,
                eligible: canAttack(c),
              })),
      );
      transitions = g.players.map((pl) => pl.transitions.length);
      start = p.stats.dmg.length;
    },
    declared(cards) {
      row.attacks = cards.map((c) => ({
        id: c.id,
        name: c.def.name,
        ref: c.id,
        fresh: c.enteredThisTurn,
        haste: c.def.keywords.includes("Haste"),
        base: c.def.power,
        to: c.walker?.def.name ?? c.attacking.id,
      }));
    },
    blocked(g) {
      row.blocks = g.field
        .filter((c) => c.blocking)
        .map((c) => ({
          name: c.def.name,
          id: c.id,
          p: c.ctrl.id,
          against: c.blocking.id,
        }));
    },
    end(g) {
      for (const player of g.players)
        for (const e of player.transitions.slice(transitions[player.id]))
          if (
            e.origin === "Battlefield" &&
            e.destination === "Graveyard" &&
            [...row.attacks, ...row.blocks].some((a) => a.id === e.card.id)
          )
            row.deaths.push(e.card.id);
      for (const [, amount] of g.active.stats.dmg.slice(start))
        row.damage += amount;
      if (rows.at(-1)?.turn === g.turn) rows.at(-1).extra = true;
      else rows.push(row);
    },
  };
}

export function compare(folder, decks, catalog, games) {
  if (!Number.isSafeInteger(games) || games < 0)
    throw Error("Expected nonnegative game count");
  for (const id of ["r_1_1_goblin", "c_a_treasure_sac"]) catalog.get(id, true);
  const pairs = JSON.parse(readFileSync(join(folder, "pods.json"), "utf8"));
  const byName = new Map(
    decks.flatMap((d) => [...d.commanders, ...d.main].map((c) => [c.name, c])),
  );
  for (const pair of pairs) {
    const seed = pair[4];
    if (!Number.isSafeInteger(seed))
      throw Error("Expected four deck indices and a numeric seed");
    const path = join(folder, "logs", seed + ".log.gz");
    if (!existsSync(path)) continue;
    let log;
    try {
      log = gunzipSync(readFileSync(path)).toString();
    } catch (err) {
      // A writer may still be finishing the newest gzip member.
      if (err.code === "Z_BUF_ERROR") continue;
      throw err;
    }
    if (!log.includes("Game Outcome: Turn ")) continue;
    const java = parseCombat(log, (name) => byName.get(name));
    console.log(JSON.stringify({ seed, source: "java", rows: java }));
    for (let i = 0; i < games; i++) {
      const rows = [],
        gameSeed = 1 + seed * 31 + i * 7919;
      const { record } = play(
        pair.slice(0, 4).map((k) => decks[k]),
        catalog.tokens,
        gameSeed,
        undefined,
        false,
        "forge",
        observe(rows),
      );
      if (record.status === "completed")
        console.log(
          JSON.stringify({
            seed,
            gameSeed,
            source: "sim",
            rows: rows.filter((r) => !r.extra),
          }),
        );
    }
  }
}

// Denominators differ deliberately. Eligibility needs a known active army,
// relative board size also needs all opposing armies. Direct observations do
// not depend on either inference. Pool numerators, never average ratios.
export function summarize(rows, groups = new Map()) {
  for (const r of rows) {
    const army = r.board[r.p],
      known = r.board.filter(Boolean);
    const eligible = army?.filter((c) => c.eligible);
    const opp = known.filter((a) => a !== army);
    const delta =
      army && opp.length === r.opps && opp.length
        ? army.length - Math.max(...opp.map((a) => a.length))
        : null;
    for (const key of [
      "all",
      "turn " + r.t,
      "opponents " + r.opps,
      r.t <= 4 ? "early" : r.t <= 8 ? "middle" : "late",
      ...(delta === null
        ? []
        : [delta < 0 ? "behind" : delta > 0 ? "ahead" : "equal"]),
    ]) {
      if (!groups.has(key))
        groups.set(key, {
          n: 0,
          active: 0,
          attackers: 0,
          blocked: 0,
          damage: 0,
          deaths: 0,
          known: 0,
          creatures: 0,
          power: 0,
          eligible: 0,
          sent: 0,
        });
      const g = groups.get(key);
      g.n++;
      g.active += Number(r.attacks.length > 0);
      g.attackers += r.attacks.length;
      g.blocked += r.attacks.filter((a) =>
        r.blocks.some((b) => b.against === a.id),
      ).length;
      g.damage += r.damage;
      g.deaths += r.deaths.length;
      if (!army) continue;
      g.known++;
      g.creatures += army.length;
      g.power += army.reduce((n, c) => n + c.power, 0);
      if (r.unknownEligibility) continue;
      g.eligible += eligible.length;
      g.sent += r.attacks.length;
    }
  }
  return Object.fromEntries(groups);
}

// Read diagnostics as a stream, so 20+ games per pod need no in-memory archive.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const counts = { java: new Map(), sim: new Map() };
  const games = { java: 0, sim: 0 };
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    const { source, rows } = JSON.parse(line);
    games[source]++;
    summarize(rows, counts[source]);
  }
  for (const source of ["java", "sim"])
    console.log(
      JSON.stringify({
        source,
        games: games[source],
        groups: Object.fromEntries(counts[source]),
      }),
    );
}
