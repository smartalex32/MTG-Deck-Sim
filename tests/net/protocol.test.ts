import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPatch, diff } from "../../src/net/patch.ts";
import { joinLink, newCode, newSecret, parseInvite, parseRequest, RateLimit } from "../../src/net/protocol.ts";
import { MAX_FROM_GUEST, MemoryNetwork, MemoryTransport } from "../../src/net/transport.ts";
import { card, deck, sleep } from "./helpers.ts";

test("codes and links", () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(new Set(Array.from({ length: 200 }, newSecret)).size, 200);
  const secret = newSecret();
  assert.deepEqual(parseInvite("Join me: https://x.test/#/join/ABCD23."), { code: "ABCD23" });
  assert.deepEqual(parseInvite("abc-d23"), { code: "ABCD23" });
  assert.deepEqual(parseInvite(`https://x.test/app/?a=1${joinLink("ABCD23")}`), { code: "ABCD23" });
  assert.deepEqual(parseInvite(joinLink("ABCD23", secret)), { code: "ABCD23", secret });
  for (const bad of ["", "ABC", "ABCD10", "#/join/ABCD23/short", "ABCD234"]) assert.equal(parseInvite(bad), null, bad);
});

test("requests are validated strictly", () => {
  const ok = (value: unknown, size = 100) => parseRequest(value, size) !== null;
  assert.ok(ok({ t: "act", id: 1, action: { type: "life", seat: 1, delta: -3 } }));
  assert.ok(ok({ t: "act", id: 1, action: { type: "cast", card: "c1", targets: [{ kind: "seat", seat: 2 }] }, as: 2 }));
  assert.ok(ok({ t: "deck", id: 1, deck: deck("Elves") }, 400_000));
  for (const bad of [
    null,
    7,
    "claim",
    [],
    { t: "claim", seat: 1 },
    { t: "claim", id: 0, seat: 1 },
    { t: "claim", id: 1, seat: 6 },
    { t: "claim", id: 1, seat: "1" },
    { t: "claim", id: 1, seat: 1, you: true },
    { t: "constructor", id: 1 },
    { t: "chat", id: 1, text: "x".repeat(501) },
    { t: "act", id: 1, action: { seat: 1 } },
    { t: "deck", id: 1, deck: { ...deck("Elves"), main: [{ card: { ...card("Elf"), id: "__proto__" }, qty: 1 }] } },
    { t: "hello", id: 1, v: 1, name: "A", secret: "guess" },
    { t: "deck", id: 1, deck: { ...deck("Elves"), main: [{ card: card("Elf"), qty: 501 }] } },
    { t: "deck", id: 1, deck: { ...deck("Elves"), main: [{ card: { ...card("Elf"), faces: [] }, qty: 1 }] } },
  ]) {
    assert.ok(!ok(bad), JSON.stringify(bad)?.slice(0, 120));
  }
  assert.ok(!ok({ t: "act", id: 1, action: { type: "shuffle" } }, 70_000), "only decks may be large");
});

test("rate limit allows bursts, not floods", () => {
  const limit = new RateLimit();
  const allowed = Array.from({ length: 200 }, () => limit.allow("act", 100)).filter(Boolean).length;
  assert.ok(allowed >= 70 && allowed <= 90, String(allowed));
  assert.ok(new RateLimit().allow("deck", MAX_FROM_GUEST));
});

test("patches rebuild every kind of change and keep unchanged parts", () => {
  const before = { a: { x: 1, y: [1, 2, 3] }, same: { deep: [1] }, log: [{ n: 1 }, { n: 2 }, { n: 3 }], gone: 1, opt: undefined as unknown };
  const after = { a: { x: 2, y: [2, 3] }, same: { deep: [1] }, log: [{ n: 2 }, { n: 3 }, { n: 4 }], added: null, opt: 5 };
  const patch = diff(before, after)!;
  const result = applyPatch(before, JSON.parse(JSON.stringify(patch))) as typeof before;
  assert.deepEqual(result, after);
  assert.equal(result.same, before.same);
  assert.equal(result.log[0], before.log[1]);
  assert.equal(diff(after, structuredClone(after)), null);

  // Random lists, as hands and logs change in all sorts of ways.
  const random = () => Array.from({ length: Math.floor(Math.random() * 6) }, () => Math.floor(Math.random() * 4));
  for (let i = 0; i < 3_000; i++) {
    const [a, b] = [{ list: random() }, { list: random() }];
    const change = diff(a, b);
    assert.deepEqual(change ? applyPatch(a, JSON.parse(JSON.stringify(change))) : a, b);
  }
});

test("channels carry large and non-ASCII messages, drop oversized senders and notice silence", async () => {
  const network = new MemoryNetwork({ beatMs: 20, deadMs: 80 });
  const hosting = new MemoryTransport(network);
  const joining = new MemoryTransport(network);
  const received: unknown[] = [];
  let closed = 0;
  const endpoint = hosting.host("room");
  endpoint.listen({
    status: () => {},
    channel: (channel) => channel.listen({ message: (message) => received.push(message), close: () => closed++ }),
  });
  const big = { text: "Æther 🌲 \u2028".repeat(20_000) };
  const first = await joining.join("room");
  first.send(big);
  await sleep(50);
  assert.deepEqual(received, [big]);

  const second = await joining.join("room");
  second.send("x".repeat(MAX_FROM_GUEST + 10));
  await sleep(50);
  assert.equal(closed, 1);
  assert.equal(received.length, 1);

  await sleep(150);
  assert.equal(closed, 1, "heartbeats keep a quiet channel open");
  joining.offline = true;
  await sleep(200);
  assert.equal(closed, 2);
  first.close();
  joining.offline = false;
  const third = await joining.join("room");
  await sleep(30);
  for (const end = Date.now() + 200; Date.now() < end; ); // Both pages sleep.
  await sleep(60);
  third.send("still here");
  await sleep(20);
  assert.equal(received.at(-1), "still here", "waking up does not end a working connection");
  third.close();
  endpoint.close();
  await assert.rejects(joining.join("room"));
});
