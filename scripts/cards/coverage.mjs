// Conservative reader audit. A reminder, a keyword in Scryfall, a payment
// without its effect, or a condition we can't evaluate isn't a complete read.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { SCHEMA, unpack } from "../../src/cards/codec.ts";
import { onArrival, specialText } from "../../src/game/choices.ts";
import { abilityEffect, cyclingCost, landcycling, outlastCost, kicker, EXTRA_COST, parseEffects } from "../../src/game/effects.ts";
import { activationCost, attaches, createGame, enchantWhat, overHandLimit } from "../../src/game/engine.ts";
import { manaAbilities, readDiscount } from "../../src/game/mana.ts";
import { landRules } from "../../src/game/table.ts";
import { newCard } from "../../src/game/state.ts";
import { countPhrase, entersWith, faceInfo, parseFilter, watches, settle, tappedUnless, trackedTrigger } from "../../src/game/text.ts";

const root = new URL("../../public/card-data/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"));
if (manifest.schema !== SCHEMA) throw new Error("Run npm run cards:update to refresh the catalog");
const [first, ...rows] = gunzipSync(readFileSync(new URL(manifest.file, root))).toString().trimEnd().split("\n");
const tables = JSON.parse(first);
const cards = rows.map((row) => unpack(JSON.parse(row).card, tables)).filter((card) => card.legalities.commander === "legal")
  .sort((a, b) => (a.edhrecRank ?? Infinity) - (b.edhrecRank ?? Infinity) || a.name.localeCompare(b.name));

// Exercise table-dependent readers on a small, public board. Unknown counts
// stay in the text. Only count keywords with actual rules in game/.
const deck = { name: "", warnings: [], main: [], commanders: [] };
const table = createGame({ id: "audit", preset: "duel", seed: 1, organizer: 0, players: ["A", "B"].map((name) => ({ name, kind: "bot", deck })) });
const source = newCard(table, "probe", 0, "battlefield");
table.players[0].battlefield.push(source.id);
table.players[0].hand = Array(8).fill("sample");
const keywords = new Set("flying|first strike|double strike|deathtouch|lifelink|haste|hexproof|indestructible|menace|reach|trample|vigilance|defender|flash|shroud|fear|intimidate|shadow|skulk|horsemanship|infect|wither|changeling|islandwalk|swampwalk|mountainwalk|forestwalk|plainswalk|toxic|split second|protection".split("|"));
const hasCost = (part, face) => Object.values(activationCost(part, face.name, 1)).some((v) => v !== null && v !== "" && v !== false);
const known = { read: true, missed: [] };
const miss = (text, read = false) => ({ read, missed: [text] });
const combine = (parts) => ({ read: parts.some((part) => part.read), missed: parts.flatMap((part) => part.missed) });

function effect(text, triggered = false) {
  if (specialText(text)) return known;
  const now = settle(table, text, { seat: 0, cardId: source.id, player: 1, x: 1, amount: 1, triggered });
  if (!now) return miss(text);
  const { modes } = parseEffects(now, 1);
  return combine(modes.map(({ effects, unknown, conditional }) => {
    if (!effects.length) return miss(text);
    if (unknown.length || conditional.length) return { read: true, missed: [...unknown, ...(conditional.length ? [text] : [])] };
    if (text.includes('"') || /\b(?:if you do|unless|activate only|spend this mana only|this ability triggers)\b/.test(text)) return miss(text, true);
    return known;
  }));
}

function lineRead(face, printed, line, spell) {
  // Isolate the line so one supported ability cannot give credit to its neighbours.
  const single = { ...face, oracleText: printed };
  table.defs.probe = { faces: [single], keywords: [], colors: face.colors };
  const info = faceInfo(single);
  if (landcycling(line) || outlastCost(line) || line === "ravenous") return known;
  if (/^(?:modular|graft) \d+$/.test(line)) return miss(line, true);
  if (info.entryBonus.length && !line.includes(". ")) return known;
  if (cyclingCost(line) || (kicker(face) && (line.startsWith("kicker ") || line.includes("kicked")))) return known;
  if (onArrival(table, source)) return known;
  if (readDiscount(line) || EXTRA_COST.test(line)) return known;
  if (info.triggers.length) {
    const parts = info.triggers.map((trigger) => {
      const { moment, event, effect: body } = trigger;
      if (trackedTrigger(trigger)) { const result = effect(body, true); return result.read ? result : miss(line); }
      if ([0, 1].some((seat) => watches(table, source, trigger, { kind: moment, seat, times: 1, amount: 1 }) === "unsure")) return miss(line);
      // Some moments only put a reminder on the screen. Do not score those.
      if (["cast", "landfall", "dies", "leaves", "leavesGrave"].includes(moment) || (moment === "enters" && event !== "~ enters" && event !== "~ enters the battlefield")) return miss(line);
      if (/\b(?:first|only|except|unless|during|if|one or more)\b/.test(event) || body.includes("this ability triggers")) return miss(line);
      const result = effect(body, true);
      return result.read ? result : miss(line);
    });
    return combine(parts);
  }
  if (spell) return effect(line);
  if (attaches(printed) && activationCost(printed, face.name, 1).mana && !line.includes(". ")) return known;
  if (enchantWhat(single) && parseFilter(enchantWhat(single))) return known;
  if (!overHandLimit(table, 0) && !line.includes(". ")) return known;
  const mana = manaAbilities({ ...single, typeLine: "Artifact" }).filter((option) => !option.manual);
  if (line.includes(": ") && mana.some((option) => (!line.includes(". ") || option.minLands || (option.life && line.endsWith("damage to you."))) && (!option.per || countPhrase(table, 0, option.per, source.id) !== null)) && !line.includes("in your commander's")) return known;
  if (line.includes(": ") && !line.includes('"') && !line.includes(": add ")) {
    if (!hasCost(printed, face)) return miss(line);
    const result = effect(abilityEffect(printed, { faces: [face] }));
    const parts = printed.split(": ")[0].split(", ");
    if (parts.length > 1 && parts.some((part) => !hasCost(part + ":", face))) return miss(line, result.read);
    return result.read ? result : miss(line);
  }
  const lands = landRules(table, 0);
  if (lands.drops > 1 || lands.graveyard || tappedUnless(table, 0, line) !== null) return known;
  if (info.entersTapped && !line.includes(" with ") && !line.includes(" and ")) return known;
  if (line.startsWith("~ enters") && Object.keys(entersWith(single, 1)).some((n) => !["Lore", "Defense", "Loyalty"].includes(n))) return known;
  if (info.cantAttack || info.cantBlock || info.unblockable) return line.includes(". ") ? miss(line, true) : known;
  if (info.grows && countPhrase(table, 0, info.grows.per) !== null) return known;
  const boost = info.attached ?? info.statics[0];
  if (boost && !line.includes('"') && !line.includes(". ") && (boost.power || boost.toughness || boost.keywords.some((k) => keywords.has(k)) || boost.cantAttack || boost.cantBlock || boost.blank || boost.base || boost.ignoresDefender || boost.toughnessDamage || boost.unblockable)) {
    if (!boost.per || countPhrase(table, 0, boost.per) !== null) return known;
  }
  const parts = line.replace(/\.$/, "").split(/[,;] /);
  const matches = parts.map((part) => [...info.keywords].some((word) => keywords.has(word) && (part === word || (word === "toxic" && info.toxic) || (word === "protection" && info.protection.length))));
  return matches.every(Boolean) ? known : miss(line, matches.some(Boolean));
}

function audit(face) {
  const { types, lines, printed } = faceInfo(face);
  const parts = [];
  for (let i = 0; i < lines.length; i++) {
    const start = i;
    if (lines[i].endsWith("—")) while (lines[i + 1]?.startsWith("•")) i++;
    parts.push(lineRead(face, printed.slice(start, i + 1).join("\n"), lines.slice(start, i + 1).join("\n"), types.has("instant") || types.has("sorcery")));
  }
  return combine(parts);
}

// Use the catalog's own subtype vocabulary and names to group unread sentences.
const types = new Set(cards.flatMap((card) => card.faces.flatMap((face) => face.typeLine.split(" — ")[1]?.toLowerCase().split(" ") ?? [])));

for (const type of ["creature", "artifact", "battle", "land", "enchantment", "instant", "sorcery", "planeswalker"]) types.add(type);
for (const word of ["time", "power", "war", "blood", "will", "mine", "spell", "aura"]) types.delete(word);
function template(text) {
  return text.replace(/\bnamed [^.;]+/g, "named ~").replace(/\{[^}]+\}/g, "{#}")
    .replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|x|\d+)\b/g, "#")
    .replace(/\b(?:white|blue|black|red|green|colorless)\b/g, "<color>")
    .replace(/\b[a-z'-]+\b/g, (word) => types.has(word) || types.has(word.replace(/s$/, "")) ? "<type>" : word)
    .replace(/\s+/g, " ").replace(/\.$/, "");
}

console.log(manifest.date, "Commander-legal cards by EDHREC rank, all faces, including lands and vanilla cards");
const results = cards.map((card) => combine(card.faces.map(audit)));
for (const n of [1000, 5000, results.length]) {
  const counts = { full: 0, partial: 0, unread: 0 };
  const templates = new Map();
  for (const { read, missed } of results.slice(0, n)) {
    counts[!missed.length ? "full" : read ? "partial" : "unread"]++;
    for (const part of new Set(missed.flatMap((line) => line.split(/\.\s+|\n/)).map(template))) if (part) templates.set(part, (templates.get(part) ?? 0) + 1);
  }
  console.log("\n", n, counts);
  for (const [part, total] of [...templates].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(String(total).padStart(5), part);
}
