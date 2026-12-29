import { canBeCommander } from "../deck/commander.ts";
import { ROLE_TAGS } from "../screens/builder/search-query.ts";
import type { Printing, Row } from "./codec.ts";
import { nameKey } from "./names.ts";
import type { SearchOptions, SearchResult } from "./scryfall.ts";
import type { CardData } from "./types.ts";

type Test = (row: Row, print: Printing) => boolean;
const rarities = ["common", "uncommon", "rare", "mythic", "special", "bonus"];
const colors: Record<string, string> = { white: "w", blue: "u", black: "b", red: "r", green: "g", colorless: "c" };
const orders = ["name", "cmc", "usd", "eur", "released", "color", "rarity", "edhrec"];
const compare = (a: number, op: string, b: number) => {
  switch (op) {
    case ">": return a > b;
    case ">=": return a >= b;
    case "<": return a < b;
    case "<=": return a <= b;
    default: return a === b;
  }
};

function colorTest(identity: boolean, op: string, value: string): Test | undefined {
  if ((value === "m" || value === "multicolor") && (op === ":" || op === "=")) return colorTest(identity, ">", "1");
  const letters = Object.hasOwn(colors, value) ? colors[value] : value;
  if (!/^(?:[wubrg]+|c|[0-5])$/.test(letters)) return;
  const wanted = new Set(letters === "c" ? "" : letters.toUpperCase());
  if (op === ":") op = letters === "c" || /^\d$/.test(letters) ? "=" : identity ? "<=" : ">=";
  const matches = (actual: readonly string[]) => {
    if (/^\d$/.test(letters)) return compare(actual.length, op, Number(letters));
    if (!compare(actual.length, op, wanted.size)) return false;
    return op.startsWith(">") ? [...wanted].every((c) => actual.includes(c)) : actual.every((c) => wanted.has(c));
  };
  return ({ card }) => identity ? matches(card.colorIdentity) :
    /^(transform|modal_dfc|double_faced_token)$/.test(card.layout) ? card.faces.some((face) => matches(face.colors ?? [])) : matches(card.colors);
}

function numberOf(value?: string) {
  if (!value) return NaN;
  return value === "∞" ? Infinity : Number(value.replace(/\*²|[?*]/g, "0").replace(/\+0$/, ""));
}

function term(key: string, op: string, value: string, catalog: Catalog): Test | undefined {
  if (key === "c" || key === "id") return colorTest(key === "id", op, value);
  if (["mv", "cmc", "pow", "tou", "loy", "usd", "eur"].includes(key)) {
    if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(value) || !Number.isFinite(Number(value))) return;
    const test = (n: number | null) => n !== null && compare(n, op, Number(value));
    if (key === "usd" || key === "eur") return (_, print) => test(print[key === "usd" ? 1 : 2]);
    if (key === "mv" || key === "cmc") return ({ card }) => test(card.cmc);
    const field = key === "pow" ? "power" : key === "tou" ? "toughness" : "loyalty";
    return ({ card }) => card.faces.some((face) => test(numberOf(face[field])));
  }
  if (op !== ":" && op !== "=") return;
  switch (key) {
    case "": return ({ card, aka }) => nameKey(card.name).includes(value) || Boolean(aka?.some((name) => name.includes(value)));
    case "!": return ({ card, aka }) => nameKey(card.name) === value || Boolean(aka?.includes(value)) || card.faces.some((face) => nameKey(face.name) === value);
    case "game": if (value === "paper") return (_, print) => print[3]; break;
    case "is": if (value === "commander") return ({ card }) => card.legalities.commander !== "banned"
      && !(card.layout === "meld" && !card.faces[0].manaCost) && canBeCommander(card); break;
    case "otag": if (Object.values<string>(ROLE_TAGS).includes(value)) return (row) => row.tags.includes(value); break;
    case "t": {
      if (!/^[\p{L}\d '-]+$/u.test(value)) return;
      return ({ card }) => card.faces.some((face) => nameKey(face.typeLine).includes(value));
    }
    case "o": {
      if (/[~\\]/.test(value)) return;
      return ({ card }) => card.faces.some((face) => face.oracleText.replace(/\([^()]*\)/g, "").toLowerCase().includes(value));
    }
    case "kw": if (catalog.keywords.has(value)) return ({ card }) => card.keywords.some((kw) => kw.toLowerCase() === value); break;
    case "r": {
      const rarity = rarities.find((r) => r === value || r[0] === value);
      if (rarity) return (_, print) => print[0] === rarity;
      break;
    }
    case "f": case "legal": case "banned":
      if (catalog.formats.has(value)) return ({ card }) => {
        const status = card.legalities[value];
        return key === "banned" ? status === "banned" : status === "legal" || status === "restricted";
      };
  }
}

export interface Catalog { keywords: Set<string>; formats: Set<string> }

// Consume every character. An unknown clause anywhere (including under OR or NOT)
// sends the entire expression to Scryfall.
export function parseQuery(query: string, catalog: Catalog) {
  // Negating banned: includes art cards in the API's counts and pagination.
  // Those objects are deliberately absent from the bundle.
  if (query.length > 2048 || /-\s*\(*\s*banned[:=]/i.test(query)) return;
  const tokens: (string | Test)[] = [];
  const lexer = /\s+|[()-]|(?:([a-z]+)(:|<=?|>=?|=)|(!))?(?:"([^"]+)"|([\p{L}\p{N}_'’.,+{}-]+))/iuy;
  let extras = false;
  let printing = false;
  for (let i = 0; i < query.length;) {
    lexer.lastIndex = i;
    const match = lexer.exec(query);
    if (!match) return;
    const [raw, field, operator, exact, quoted, word] = match;
    i = lexer.lastIndex;
    if (!raw.trim()) continue;
    if (["(", ")", "-"].includes(raw) || /^(or|and)$/i.test(raw)) {
      if (raw === ")" && i < query.length && !/[\s)]/.test(query[i])) return;
      tokens.push(raw.toLowerCase());
      continue;
    }
    if (i < query.length && !/[\s)]/.test(query[i])) return;
    if (word && !field && /^(not|xor)$/i.test(word)) return;
    const key = field?.toLowerCase() ?? exact ?? "";
    const value = key === "o" ? (quoted ?? word).toLowerCase() : nameKey(quoted ?? word);
    if (!value || (!quoted && !field && /[{}]/.test(value))) return;
    if (key === "banned" || (key === "t" && ["token", "emblem"].includes(value))) extras = true;
    if (["r", "usd", "eur", "game"].includes(key)) printing = true;
    const test = term(key, operator ?? ":", value, catalog);
    if (!test) return;
    tokens.push(test);
  }
  let pos = 0;
  function atom(): Test | undefined {
    const token = tokens[pos++];
    if (typeof token === "function") return token;
    if (token === "-") {
      if (tokens[pos] === "-") return;
      const child = atom();
      if (child) return (row, print) => !child(row, print);
    }
    if (token === "(") {
      const group = expression();
      if (tokens[pos++] === ")") return group;
    }
  }
  function expression(): Test | undefined {
    const groups: Test[][] = [];
    do {
      const group: Test[] = [];
      if (groups.length) pos++;
      do {
        if (group.length && tokens[pos] === "and") pos++;
        const test = atom();
        if (!test) return;
        group.push(test);
      } while (pos < tokens.length && tokens[pos] !== ")" && tokens[pos] !== "or");
      groups.push(group);
    } while (tokens[pos] === "or");
    return (row, print) => groups.some((group) => group.every((test) => test(row, print)));
  }
  const test = expression();
  if (test && pos === tokens.length) return { test, extras, printing };
}

const sortName = (card: CardData) => nameKey(card.name).replace(/[^a-z0-9]/g, "");
const textOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
// WUBRG, allied and enemy pairs, shards, wedges, four and five colors, colorless.
const colorGroups = ["W", "U", "B", "R", "G", "UW", "BU", "BR", "GR", "GW", "BW", "RU", "BG", "RW", "GU",
  "BUW", "BRU", "BGR", "GRW", "GUW", "BGW", "RUW", "BGU", "BRW", "GRU", "BRUW", "BGRU", "BGRW", "GRUW", "BGUW", "BGRUW", ""];
const colorOrder = (card: CardData) => colorGroups.indexOf([...card.colors].sort().join(""));
const pageSize = 175;

export function search(rows: Row[], catalog: Catalog, query: string, options: SearchOptions = {}): SearchResult | undefined {
  const { order = "name", dir = "auto", unique = "cards", page = 1 } = options;
  if (!orders.includes(order) || (unique !== "cards" && !(unique === "art" && /^t:token !"/i.test(query)))) return;
  const parsed = parseQuery(query, catalog);
  if (!parsed) return;
  const descending = dir === "desc" || (dir === "auto" && ["released", "rarity", "usd", "eur"].includes(order));
  const direction = descending ? -1 : 1;
  const matches: { card: CardData; name: string; rank: number | null }[] = [];
  for (const row of rows) {
    if (row.hidden && !parsed.extras) continue;
    const { card, prints } = row;
    const price = order === "usd" || order === "eur";
    const found = (p: Printing) => parsed.test(row, p);
    if (!(parsed.printing ? prints.some(found) : found(prints[0]))) continue;
    let rank: number | null = 0;
    if (price) {
      const costs = prints.filter(found).map((p) => p[order === "usd" ? 1 : 2]).filter((x) => x !== null);
      rank = costs.length ? Math.min(...costs) : null;
    } else if (order === "edhrec") rank = card.edhrecRank;
    else if (order === "color") rank = colorOrder(card);
    else if (order === "cmc") rank = card.cmc;
    else if (order === "rarity") {
      const selected = prints.find((p) => p[0] === card.rarity && found(p)) ?? prints.find(found);
      rank = rarities.indexOf(selected?.[0] ?? card.rarity);
    }
    matches.push({ card, name: sortName(card), rank });
  }
  matches.sort((a, b) => {
    const x = a.card, y = b.card;
    if (order === "released") {
      const bySet = textOrder(x.releasedAt, y.releasedAt) || textOrder(x.set, y.set) || parseInt(x.collectorNumber) - parseInt(y.collectorNumber);
      if (bySet) return bySet * direction;
    }
    if (a.rank !== b.rank) return a.rank === null ? 1 : b.rank === null ? -1 : direction * (a.rank - b.rank);
    return textOrder(a.name, b.name) * (order === "name" ? direction : 1) || textOrder(x.name, y.name) || textOrder(x.id, y.id);
  });
  const end = page * pageSize;
  return { cards: matches.slice(end - pageSize, end).map(({ card }) => card), total: matches.length, hasMore: end < matches.length, warnings: [] };
}
