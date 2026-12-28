import assert from "node:assert/strict";
import test from "node:test";
import { memoryKv, webStorageKv } from "../../src/cards/kv.ts";
import { createCardStore } from "../../src/cards/store.ts";
import type { CardData } from "../../src/cards/types.ts";
import { card, fixtures } from "./helpers.ts";

const other = (base: CardData, id: string): CardData => ({ ...base, id, set: "zzz", collectorNumber: "5" });
const none = async () => ({ cards: [], notFound: [], matches: [] });
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("cards survive a reload, and the default printing with them", async () => {
  const kv = memoryKv();
  const bolt = card("Lightning Bolt");
  const special = other(bolt, "0-special");
  const api = { fetchByIds: none, fetchByNames: async (refs: readonly { name: string }[]) => ({ cards: [bolt], notFound: [], matches: refs.map((ref) => ({ ref, card: bolt, how: "printing" as const })) }) };
  const store = createCardStore({ backend: Promise.resolve(kv), api });
  store.put([special]);
  assert.equal(store.getByName("lightning bolt"), special);
  await store.resolveNames([{ name: "Lightning Bolt" }]);
  assert.equal(store.getByOracle(bolt.oracleId), bolt);
  await tick();
  const again = createCardStore({ backend: Promise.resolve(kv), api: { fetchByIds: none, fetchByNames: none } });
  await again.ready;
  assert.equal(again.getByName("Lightning Bolt")!.id, bolt.id);
  assert.equal(again.get("0-special")!.set, "zzz");
  assert.equal((await again.resolveNames([{ name: "Lightning Bolt" }, { name: "Lightning Bolt", set: "ZZZ", collectorNumber: "5" }])).matches.length, 2, "answered from the cache");
});

test("ensure fetches missing ids once, together, and tells listeners", async () => {
  const calls: (readonly string[])[] = [];
  const store = createCardStore({
    backend: Promise.reject(new Error("blocked")),
    api: { fetchByNames: none, fetchByIds: async (ids) => (calls.push(ids), { cards: fixtures.filter((item) => ids.includes(item.id)), notFound: ids.filter((id) => id === "gone") }) },
  });
  let notified = 0;
  store.subscribe(() => (notified += 1));
  const [a, b] = [card("Sol Ring").id, card("Island").id];
  const [left] = await Promise.all([store.ensure([a, "gone"]), store.ensure([a, b])]);
  assert.deepEqual(left, ["gone"]);
  assert.deepEqual(calls.map((ids) => [...ids].sort()), [[a, b, "gone"].sort()]);
  assert.equal(notified, 1);
  assert.equal(store.version(), 1);
  await store.ensure([a, "gone"]);
  assert.equal(calls.length, 1, "known and unknown ids are not asked for again");
});

test("prices older than a week refresh in the background", async () => {
  let time = 0;
  const ring = card("Sol Ring");
  const store = createCardStore({ backend: Promise.resolve(null), now: () => time, api: { fetchByNames: none, fetchByIds: async () => ({ cards: [{ ...ring, prices: { ...ring.prices, usd: 99 } }], notFound: [] }) } });
  store.put([ring]);
  time = 8 * 24 * 3600 * 1000;
  assert.deepEqual(await store.ensure([ring.id]), []);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(store.get(ring.id)!.prices.usd, 99);
});

test("web storage backend is all or nothing", async () => {
  const data = new Map<string, string>();
  const storage = { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null, getItem: (key: string) => data.get(key) ?? null, removeItem: (key: string) => void data.delete(key), setItem: (key: string, value: string) => { if (value.includes("big")) throw new Error("full"); data.set(key, value); } };
  const kv = webStorageKv(storage, "db");
  await kv.write([{ store: "s", key: "a", value: 1 }]);
  await assert.rejects(kv.write([{ store: "s", key: "a", value: 2 }, { store: "s", key: "b", value: "big" }]));
  assert.deepEqual(await kv.all("s"), [1]);
});

test("a search result that ends up in a deck is kept on disk", async () => {
  const kv = memoryKv();
  const store = createCardStore({ backend: Promise.resolve(kv), api: { fetchByIds: none, fetchByNames: none } });
  const [ring, island] = [card("Sol Ring"), card("Island")];
  store.put([ring, island], { persist: false });
  await store.ensure([ring.id]);
  await tick();
  assert.deepEqual(((await kv.all("cards")) as { card: CardData }[]).map((cached) => cached.card.name), ["Sol Ring"]);
});

test("ids already on their way are not asked for twice", async () => {
  let calls = 0;
  const ring = card("Sol Ring");
  const store = createCardStore({ backend: Promise.resolve(null), api: { fetchByNames: none, fetchByIds: async () => (calls += 1, await new Promise((resolve) => setTimeout(resolve, 40)), { cards: [ring], notFound: [] }) } });
  const first = store.ensure([ring.id]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(await Promise.all([first, store.ensure([ring.id])]), [[], []]);
  assert.equal(calls, 1);
});

test("a token never answers for the card of the same name", () => {
  const store = createCardStore({ backend: Promise.resolve(null), api: { fetchByIds: none, fetchByNames: none } });
  const bolt = card("Lightning Bolt");
  store.put([bolt]);
  store.put([{ ...bolt, id: "token", oracleId: "token", layout: "token" }]);
  assert.equal(store.getByName("Lightning Bolt"), bolt);
  assert.equal(store.get("token")!.layout, "token");
});

test("a card is not found by the name of its back, which can be another card", async () => {
  const bolt = card("Lightning Bolt");
  const student = { ...bolt, id: "student", oracleId: "student", name: "Bolt Student // Lightning Bolt", layout: "prepare", faces: [{ ...bolt.faces[0]!, name: "Bolt Student" }, bolt.faces[0]!] };
  const asked: string[] = [];
  const store = createCardStore({ backend: Promise.resolve(null), api: { fetchByIds: none, fetchByNames: async (refs) => (asked.push(...refs.map((ref) => ref.name)), { cards: [bolt], notFound: [], matches: refs.map((ref) => ({ ref, card: bolt, how: "printing" as const })) }) } });
  store.put([student], { asDefault: true });
  assert.equal(store.getByName("Bolt Student"), student);
  assert.equal(store.getByName("Lightning Bolt"), undefined);
  assert.equal((await store.resolveNames([{ name: "Lightning Bolt" }])).matches[0]!.card, bolt);
  assert.deepEqual(asked, ["Lightning Bolt"]);
});
