import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGunzip, createGzip } from "node:zlib";
import { pack, SCHEMA, unpack } from "../../src/cards/codec.ts";
import { nameKey } from "../../src/cards/names.ts";
import { toCardData } from "../../src/cards/scryfall.ts";
import { ROLE_TAGS } from "../../src/screens/builder/search-query.ts";

async function download(url) {
  const response = await fetch(url, { headers: { "User-Agent": "card-data-updater/1.0", Accept: "application/json, application/gzip, */*" } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

const { data } = await (await download("https://api.scryfall.com/bulk-data")).json();
const bulk = (type) => data.find((file) => file.type === type);

async function read(type, consume) {
  const { jsonl_download_uri, compressed_size } = bulk(type);
  const response = await download(jsonl_download_uri);
  const gunzip = createGunzip();
  let count = 0;
  await pipeline(Readable.fromWeb(response.body), gunzip, async (stream) => {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      consume(JSON.parse(line));
      count++;
    }
  });
  if (gunzip.bytesWritten !== compressed_size) throw new Error(`Incomplete ${type}`);
  if (type === "default_cards" && count < 100000) throw new Error("Too few default printings");
  console.log(type, count);
}

async function roles() {
  const tags = new Map();
  await read("oracle_tags", (tag) => tags.set(tag.id, tag));
  const byCard = new Map();
  const key = (name) => name.replace(/[- ]/g, "");
  for (const role of Object.values(ROLE_TAGS)) {
    const root = [...tags.values()].find((tag) => [tag.slug, ...tag.aliases].some((name) => key(name) === key(role)));
    if (!root) throw new Error(`Missing tag ${role}`);
    const visited = new Set();
    const cards = new Set();
    function visit(id) {
      if (visited.has(id)) return;
      visited.add(id);
      const tag = tags.get(id);
      for (const { oracle_id } of tag.taggings) cards.add(oracle_id);
      tag.child_ids.forEach(visit);
    }
    visit(root.id);
    if (cards.size < 100) throw new Error(`Too few cards tagged ${role}`);
    for (const id of cards) byCard.set(id, [...(byCard.get(id) ?? []), role]);
  }
  return byCard;
}

const tags = await roles();
const rows = new Map();
const paper = (raw) => raw.games.includes("paper");
const price = (value) => value ? Number(value) : null;
const printing = (raw) => [raw.rarity, price(raw.prices.usd ?? raw.prices.usd_foil ?? raw.prices.usd_etched), price(raw.prices.eur ?? raw.prices.eur_foil), paper(raw)];
await read("oracle_cards", (raw) => {
  if (raw.layout === "art_series") return;
  if (!raw.oracle_id || !raw.id || !raw.name || !raw.legalities || !raw.games) throw new Error("Incomplete Oracle card");
  const card = toCardData(raw);
  // Scryfall omits extras from ordinary searches. Legality alone misses dungeons,
  // Un-sets and previews whose formats have not yet been announced.
  const ordinary = Object.values(card.legalities).some((value) => value !== "not_legal")
    || raw.type_line?.startsWith("Dungeon") || raw.border_color === "silver" || raw.security_stamp === "acorn"
    || ["expansion", "commander", "core"].includes(raw.set_type) || raw.set === "ust" || raw.set === "slc";
  // Holiday and convention promos are extras, except regular holiday cards from 2026.
  const hidden = !ordinary || raw.content_warning === true || raw.layout === "token"
    || (raw.oversized && !raw.type_line?.startsWith("Dungeon")) || raw.set === "h17"
    || (raw.set === "hho" && (raw.released_at < "2026-01-01" || raw.collector_number.endsWith("p")));
  rows.set(card.oracleId, { card, tags: tags.get(card.oracleId) ?? [], prints: [], hidden, digital: !paper(raw), original: printing(raw) });
});
if (rows.size < 35000 || [...rows.values()].filter((row) => !row.hidden).length < 32000) throw new Error("Too few Oracle cards");

let replacements = 0;
await read("default_cards", (raw) => {
  // Reversible printings put the Oracle ID on each face.
  const row = rows.get(raw.oracle_id ?? raw.card_faces?.[0]?.oracle_id);
  if (!row || raw.layout === "art_series" || raw.set_type === "memorabilia" || raw.promo_types?.includes("thick")) return;
  if (raw.oversized && !raw.promo_types?.includes("playerrewards")) return;
  if (raw.type_line?.startsWith("Token") && raw.id !== row.card.id) (row.tokenIds ??= []).push(raw.id);
  row.prints.push(printing(raw));
  for (const { flavor_name } of [raw, ...(raw.card_faces ?? [])]) if (flavor_name) (row.aka ??= new Set()).add(nameKey(flavor_name));
  if (row.digital && paper(raw) && !raw.oversized && (!row.paper || raw.released_at < row.card.releasedAt)) {
    if (!row.paper) replacements++;
    row.card = toCardData(raw);
    row.paper = true;
  }
});
if ([...rows.values()].filter((row) => row.prints.length).length < 35000 || replacements < 500) throw new Error("Too few default printings");

const tables = [];
const indexes = new Map();
function* lines() {
  const ordered = [...rows.values()].sort((a, b) => a.card.set.localeCompare(b.card.set) || a.card.name.localeCompare(b.card.name));
  for (const { card } of ordered) {
    const key = JSON.stringify(card.legalities);
    if (!indexes.has(key)) indexes.set(key, tables.push(card.legalities) - 1);
  }
  yield JSON.stringify(tables) + "\n";
  for (const { card, tags, prints, hidden, original, tokenIds, aka } of ordered) {
    const packed = pack(card, indexes.get(JSON.stringify(card.legalities)));
    if (JSON.stringify(unpack(packed, tables)) !== JSON.stringify(card)) throw new Error(`Cannot encode ${card.name}`);
    yield JSON.stringify({ card: packed, tags, prints: prints.length ? prints : [original], hidden, tokenIds, aka: aka && [...aka].sort() }) + "\n";
  }
}

const root = fileURLToPath(new URL("../../public/card-data/", import.meta.url));
await mkdir(root, { recursive: true });
const tmp = await mkdtemp(join(root, ".update-"));
try {
  const path = join(tmp, "cards.part");
  await pipeline(Readable.from(lines()), createGzip({ level: 9 }), createWriteStream(path));
  const bytes = await readFile(path);
  if (bytes.length >= 20 * 1024 * 1024) throw new Error("Card data exceeds the hosting limit");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const date = new Date(bulk("oracle_cards").updated_at).toISOString();
  const file = `cards-${sha256}.part`;
  const manifest = { schema: SCHEMA, date, file, size: bytes.length, sha256 };
  const previous = await readFile(join(root, "manifest.json"), "utf8").then(JSON.parse).catch(() => null);
  await writeFile(join(tmp, "manifest.json"), JSON.stringify(manifest) + "\n");
  await rename(path, join(root, file));
  await rename(join(tmp, "manifest.json"), join(root, "manifest.json"));
  if (previous?.file !== file && /^cards-[a-f0-9]{64}\.part$/.test(previous?.file)) await rm(join(root, previous.file), { force: true }).catch(() => {});
  console.log(rows.size, "cards,", replacements, "paper replacements", manifest);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
