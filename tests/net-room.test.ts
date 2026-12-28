import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import type { RoomClient } from "../src/net/handle.ts";
import { resumeGame } from "../src/net/host.ts";
import { newSecret, parseInvite, PROTOCOL, roomId } from "../src/net/protocol.ts";
import type { HostMessage } from "../src/net/protocol.ts";
import { exportGame, importGame, listSavedGames } from "../src/net/saves.ts";
import { memorySeats } from "../src/net/seats.ts";
import { card, deck, expectOk, sitDown, sleep, table, until } from "./net-helpers.ts";

let t: ReturnType<typeof table>;
beforeEach(() => { t = table(); });
afterEach(() => t.close());

const code = (client: RoomClient) => client.lobby!.code;
const secretOf = (client: RoomClient) => parseInvite(client.recoveryLink()!)!.secret!;
const refused = async (result: Promise<{ ok: boolean; error?: string }>, pattern: RegExp) => assert.match((await result).error ?? "accepted", pattern);

/** A started game: the host in seat 0, the named players after it. */
async function playing(names: string[], preset: "duel" | "ffa" = "ffa") {
  const host = t.host({ preset, seatCount: names.length + 1 });
  await until(() => host.status === "online", "host online");
  await expectOk(host.setDeck(deck("Olga")));
  await expectOk(host.setReady(true));
  const guests: RoomClient[] = [];
  for (const [i, name] of names.entries()) {
    const guest = await t.join(code(host), name);
    await sitDown(guest, i + 1, name);
    guests.push(guest);
  }
  await expectOk(host.host!.start());
  await until(() => guests.every((guest) => guest.view), "everyone sees the game");
  return { host, guests, all: [host, ...guests] };
}

async function keepAll(clients: RoomClient[]) {
  for (const client of clients) await expectOk(client.act({ type: "keep", bottom: [] }));
  await until(() => clients.every((client) => client.view!.status === "playing"), "game under way");
}

/** Offers the table to someone in seat 1, who accepts. */
function transfer(host: RoomClient, to: RoomClient) {
  const moving = host.host!.transferHost(1);
  void until(() => to.lobby!.offer === 1, "asked").then(() => to.answerOffer(true));
  return moving;
}
/** The game was sent and the new host is still getting ready. Checked often, because that is quick here. */
async function handedOver() {
  while (!t.sent.some(({ message }) => message.t === "handoff")) await new Promise(setImmediate);
}

/** Card names in everything one connection was sent, apart from a handoff meant for it. */
const namesSentTo = (to: number) =>
  new Set(JSON.stringify(t.sent.filter((sent) => sent.to === to && sent.message.t !== "handoff")).match(/\w+ Secret \d+/g) ?? []);

test("two players: join, claim, deck, ready, start, act, chat, undo", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  assert.equal(sam.role, "player");
  assert.equal(sam.seat, 1);
  assert.equal(sam.lobby!.seats[1].you, true);
  assert.equal(sam.lobby!.seats[0].you, undefined);
  assert.equal(host.lobby!.seats[0].you, true);
  assert.equal(sam.view!.players[1].hand.length, 7);
  assert.equal(sam.view!.players[0].hand.length, 0);
  assert.equal(sam.view!.players[0].handCount, 7);

  await keepAll([host, sam]);
  const before = sam.getSnapshot();
  assert.equal(sam.getSnapshot(), before, "stable between changes");
  const untouched = sam.view!.players[0];
  await expectOk(sam.act({ type: "life", seat: 1, delta: -4 }));
  assert.equal(sam.view!.players[1].life, 16, "the result is visible as soon as the request resolves");
  assert.equal(sam.view!.players[0], untouched, "unchanged parts keep their identity");
  await until(() => host.view!.players[1].life === 16, "host sees it");
  await expectOk(sam.undo());
  assert.equal(sam.view!.players[1].life, 20);

  await expectOk(sam.chat("  hello  "));
  await until(() => host.view!.log.some((entry) => entry.kind === "chat" && entry.text.includes("hello")), "chat in the log");
  await refused(sam.chat("x".repeat(501)), /did not accept/);
  await refused(sam.act({ type: "passOrganizer", to: 1 }), /Transfer hosting/);
  await refused(sam.act({ type: "life", seat: 0, delta: -1 }, 0), /not let you act/);
});

test("six players and two spectators see only what they may", async () => {
  const names = ["Ann", "Ben", "Cat", "Dan", "Eve"];
  const { host, guests, all } = await playing(names);
  const watcher = await t.join(code(host), "Wim");
  const viewer = await t.join(code(host), "Vera", { asSpectator: true });
  await until(() => watcher.view && viewer.view, "spectators see the table");
  assert.equal(watcher.role, "spectator");
  assert.deepEqual(host.lobby!.spectators.map(({ name }) => name), ["Wim", "Vera"]);
  await refused(watcher.claimSeat(1), /already started/);
  await refused(watcher.act({ type: "draw", count: 1 }), /watching/);
  await refused(watcher.undo(), /nothing to undo/);

  await keepAll(all);
  for (let turn = 0; turn < 12; turn++) {
    const active = all.find((client) => client.seat === host.view!.active)!;
    await expectOk(active.act({ type: "draw", count: 1 }));
    await expectOk(active.act({ type: "endTurn" }));
    await until(() => all.every((client) => client.view!.revision === host.view!.revision), "everyone caught up");
  }
  for (const [i, name] of names.entries()) {
    const seen = namesSentTo(i);
    assert.ok(seen.size > 0);
    for (const secret of seen) assert.ok(secret.startsWith(`${name} `), `${name} was sent ${secret}`);
  }
  assert.deepEqual([...namesSentTo(5), ...namesSentTo(6)], []);

  // Something played face up is sent to everybody, once.
  const ann = guests[0];
  const id = ann.view!.players[1].hand.find((each) => ann.view!.defs[ann.view!.cards[each].defId!].name.includes("Secret"))!;
  const { name } = ann.view!.defs[ann.view!.cards[id].defId!];
  await expectOk(ann.act({ type: "move", cards: [id], to: "battlefield" }));
  await until(() => watcher.view!.players[1].battlefield.length === 1, "the card is on the table");
  await expectOk(ann.act({ type: "tap", cards: watcher.view!.players[1].battlefield, tapped: true }));
  await until(() => Object.values(watcher.view!.cards).some((card) => card.tapped), "tapped");
  assert.deepEqual([...namesSentTo(5)], [name]);
  const defs = t.sent.filter(({ to, message }) => to === 5 && message.t === "view" && JSON.stringify(message.defs).includes(name));
  assert.equal(defs.length, 1, "card data travels once");
});

test("decks are only summarised to others", async () => {
  const host = t.host({ seatCount: 2 });
  await sitDown(host, 1, "Olga");
  const sam = await t.join(code(host), "Sam");
  const seat = sam.lobby!.seats[1];
  assert.equal(seat.deckName, "Olga deck");
  assert.deepEqual(seat.commanders, ["Olga Commander"]);
  assert.deepEqual(seat.colors, ["G"]);
  assert.equal(seat.cardCount, 100);
  assert.ok(!JSON.stringify(t.sent).includes("Secret"));
});

test("start lists what is missing, and changing a deck means getting ready again", async () => {
  const host = t.host({ preset: "duel" });
  const sam = await t.join(code(host), "Sam");
  assert.deepEqual(host.lobby!.blockers, ["Olga has not picked a deck.", "Seat 2 is empty."]);
  await refused(sam.setDeck(deck("Sam")), /Take a seat/);
  await expectOk(sam.claimSeat(1));
  await refused(sam.setReady(true), /Pick a deck/);
  await expectOk(sam.setDeck(deck("Sam")));
  await expectOk(sam.setReady(true));
  await expectOk(sam.setDeck(deck("Samuel")));
  assert.equal(sam.lobby!.seats[1].ready, false);
  const result = host.host!.start();
  assert.ok(!result.ok && result.error.includes("Sam is not ready."));
});

test("a seat cannot be stolen with the invitation, a wrong secret or a claim", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  const thief = await t.join(code(host), "Thief", { recoverySecret: newSecret() });
  assert.equal(thief.status, "closed");
  assert.match(thief.error!, /no longer works/);
  const other = await t.join(code(host), "Sam");
  assert.equal(other.seat, null);
  await refused(other.claimSeat(1), /already started/);
  assert.equal(sam.status, "online");
  assert.ok(!JSON.stringify(t.sent.filter(({ to }) => to !== 0)).includes(secretOf(sam)), "secrets go to their owner only");
});

test("in the lobby an occupied seat stays occupied", async () => {
  const host = t.host({ seatCount: 3 });
  const sam = await t.join(code(host), "Sam");
  const eve = await t.join(code(host), "Eve");
  await sitDown(sam, 1, "Sam");
  await refused(eve.claimSeat(1), /taken/);
  await refused(eve.claimSeat(0), /taken/);
  await expectOk(sam.claimSeat(2));
  assert.equal(sam.seat, 2);
  assert.equal(sam.lobby!.seats[2].deckName, "Sam deck", "moving keeps the deck");
  await expectOk(eve.claimSeat(1));
  await expectOk(host.host!.moveSeat(1, 2));
  await until(() => sam.seat === 1 && eve.seat === 2, "both moved");
  await expectOk(sam.leaveSeat());
  assert.equal(sam.role, "spectator");
  assert.equal(host.lobby!.seats[1].kind, "open");
});

test("the recovery link moves a seat to another device", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  const phone = t.track(await t.join(sam.recoveryLink()!, "whatever"));
  assert.equal(phone.seat, 1);
  assert.equal(phone.lobby!.seats[1].name, "Sam");
  await until(() => phone.view?.players[1].hand.length === 7, "own hand on the new device");
  await until(() => sam.status === "closed", "old device closed");
  assert.match(sam.error!, /somewhere else/);
  assert.equal(host.recoveryLink(), null);
});

test("raw hostile messages are ignored or end the connection", async () => {
  const host = t.host({ preset: "duel" });
  const raw = async () => {
    const got: HostMessage[] = [];
    let closed = false;
    const channel = await t.transport().join(roomId(code(host)));
    channel.listen({ message: (message) => got.push(message as HostMessage), close: () => { closed = true; } });
    return { channel, got, isClosed: () => closed };
  };
  const hello = { t: "hello", id: 1, v: PROTOCOL, name: "Mal" };

  const eager = await raw();
  eager.channel.send({ t: "claim", id: 1, seat: 1 });
  await until(() => eager.got.some(({ t: type }) => type === "bye"), "must greet first");

  const old = await raw();
  old.channel.send({ ...hello, v: PROTOCOL + 1, extra: "field" });
  await until(() => old.got.some((message) => message.t === "bye" && /Reload/.test(message.reason)), "old version told to reload");

  const mal = await raw();
  mal.channel.send(hello);
  mal.channel.send({ t: "claim", id: 2, seat: 1 });
  mal.channel.send({ t: "leaveSeat", id: 3 });
  await until(() => mal.got.some((message) => message.t === "reply" && message.id === 3), "normal messages work");
  mal.channel.send({ t: "claim", id: 2, seat: 1 }); // replay
  mal.channel.send({ t: "start", id: 4 });
  mal.channel.send({ t: "hello", id: 5, v: PROTOCOL, name: "Again" });
  mal.channel.send({ t: "tookOver", id: 6, code: "ABCDEF" });
  await sleep(100);
  assert.equal(host.lobby!.seats[1].kind, "open");
  assert.equal(host.status, "online");
  assert.ok(!mal.isClosed());

  for (let id = 10; id < 300; id++) mal.channel.send({ t: "chat", id, text: "spam" });
  await until(() => mal.got.some(({ t: type }) => type === "bye"), "flooding ends the connection");
  assert.ok(host.lobby!.chat.length < 30);
});

test("kick, lock and a new invitation", async () => {
  const host = t.host({ seatCount: 3 });
  const first = code(host);
  const seats = memorySeats();
  const sam = await t.join(first, "Sam", { seats });
  await sitDown(sam, 1, "Sam");
  const link = sam.recoveryLink()!;
  await expectOk(host.host!.kick(1));
  await until(() => sam.status === "closed", "kicked");
  assert.match(sam.error!, /removed you/);
  assert.equal(seats.get(first), null);
  assert.equal(host.lobby!.seats[1].kind, "open");
  assert.equal((await t.join(link, "Sam")).status, "closed");

  const ann = await t.join(first, "Ann");
  await expectOk(ann.claimSeat(1));
  host.host!.setLocked(true);
  assert.match((await t.join(first, "Late")).error!, /locked/);
  host.host!.setLocked(false);

  await expectOk(host.host!.newInvitation());
  const second = code(host);
  assert.notEqual(second, first);
  await until(() => ann.lobby!.code === second, "people inside learn the new code");
  assert.match((await t.join(first, "Late")).error!, /replaced/);
  assert.equal((await t.join(second, "Ben")).status, "online");
  const again = await t.join(`#/join/${first}/${secretOf(ann)}`, "Ann");
  assert.equal(again.seat, 1, "an old recovery link still works");

  const watcher = host.lobby!.spectators.find(({ name }) => name === "Ben")!;
  await expectOk(host.host!.kickSpectator(watcher.id));
  await until(() => host.lobby!.spectators.length === 0, "spectator removed");
  assert.ok(!host.host!.kick(0).ok);
});

test("a dropped player keeps the seat, a bot can fill in, and they get it back", async () => {
  const { host, guests: [sam, eve] } = await playing(["Sam", "Eve"]);
  await keepAll([host, sam, eve]);
  assert.ok(!host.host!.replaceWithBot(1).ok, "not while connected");

  const transport = t.transport();
  const seats = memorySeats();
  const link = sam.recoveryLink()!;
  const roaming = await t.join(link, "Sam", { transport, seats });
  transport.offline = true;
  await until(() => !host.lobby!.seats[1].connected, "loss noticed");
  await until(() => roaming.status === "reconnecting", "client notices too");
  await until(() => host.view!.players[1].connected === false, "shown in the game");
  assert.equal((await roaming.act({ type: "draw", count: 1 })).ok, false);

  await expectOk(host.host!.letActFor(1, 2));
  await expectOk(eve.act({ type: "life", seat: 1, delta: -2 }, 1));
  await expectOk(host.host!.replaceWithBot(1));
  assert.equal(host.lobby!.seats[1].standIn, "bot");
  assert.equal(host.view!.players[1].kind, "bot");
  assert.equal(host.view!.players[1].delegate, null);

  transport.offline = false;
  await until(() => roaming.status === "online", "back", 8_000);
  assert.equal(roaming.seat, 1);
  await until(() => roaming.view, "view restored");
  assert.equal(roaming.view!.players[1].life, 38);
  assert.equal(roaming.lobby!.seats[1].standIn, null);
  await expectOk(roaming.act({ type: "life", seat: 1, delta: 2 }));
});

test("a refresh returns to the same seat", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  const seats = memorySeats();
  const secret = secretOf(sam);
  seats.set(code(host), secret);
  const back = await t.join(code(host), "Sam", { seats });
  assert.equal(back.seat, 1);

  // Another tab of the same browser must not take the seat away.
  const tab = await t.join(code(host), "Sam", { seats: { get: () => ({ secret, sure: false }), set: () => assert.fail("must not touch the stored seat") } });
  assert.equal(tab.seat, null);
  assert.equal(back.status, "online");
});

test("the host refreshes: the table reopens under the same code and everyone returns", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  await keepAll([host, sam]);
  await expectOk(sam.act({ type: "life", seat: 1, delta: -7 }));
  const table1 = code(host);
  const hand = [...host.view!.players[0].hand];
  const id = await host.host!.save();
  host.leave();
  await until(() => sam.status === "reconnecting", "player waits");

  const [entry] = await listSavedGames(t.store);
  assert.equal(entry.id, id);
  assert.deepEqual(entry.players.map(({ name }) => name), ["Olga", "Sam"]);
  const again = t.track(await resumeGame(id, { transport: t.transport(), store: t.store }));
  assert.equal(code(again), table1);
  assert.equal(again.seat, 0);
  assert.deepEqual(again.view!.players[0].hand, hand);
  await until(() => sam.status === "online" && sam.view, "player is back", 8_000);
  assert.equal(sam.view!.players[1].life, 13);
  await expectOk(sam.act({ type: "life", seat: 1, delta: 1 }));
  await until(() => again.view!.players[1].life === 14, "and can act");
});

test("save files can be exported and imported", async () => {
  const { host } = await playing(["Sam"], "duel");
  const id = await host.host!.save();
  const file = await exportGame(id, t.store);
  host.host!.end();
  await until(async () => (await listSavedGames(t.store)).length === 0, "ending deletes the save");
  await sleep(20);
  await assert.rejects(exportGame(id, t.store));
  await assert.rejects(importGame("{}", t.store), /not a DeckLab game file/);
  await assert.rejects(importGame("nonsense", t.store), /not a DeckLab game file/);
  const whole = JSON.parse(file);
  for (const broken of [{ ...whole, savedAt: "" }, { ...whole, session: "{}" }, { ...whole, room: { id } }]) {
    await assert.rejects(importGame(JSON.stringify(broken), t.store), /damaged/);
  }
  assert.equal(await importGame(file, t.store), id);
  const again = t.track(await resumeGame(id, { transport: null, store: t.store }));
  assert.equal(again.view!.players[0].hand.length, 7);
});

test("hosting moves to another player and everyone follows", async () => {
  const { host, guests: [sam, eve] } = await playing(["Sam", "Eve"]);
  await keepAll([host, sam, eve]);
  const old = code(host);
  const eveLink = eve.recoveryLink()!;
  const olgaHand = [...host.view!.players[0].hand];
  await expectOk(transfer(host, sam));
  await until(() => sam.role === "host" && sam.status === "online", "Sam hosts");
  await until(() => host.status === "online" && host.role === "player" && host.view, "Olga is a player now");
  await until(() => eve.status === "online" && eve.view, "Eve followed");
  assert.notEqual(code(sam), old);
  assert.equal(code(host), code(sam));
  assert.equal(host.host, undefined);
  assert.equal(host.seat, 0);
  assert.deepEqual(host.view!.players[0].hand, olgaHand);
  assert.equal(sam.lobby!.organizerSeat, 1);
  await until(() => host.view!.organizer === 1, "the game knows the new organizer");
  await expectOk(host.act({ type: "life", seat: 0, delta: -1 }));
  await until(() => eve.view!.players[0].life === 39, "play goes on");

  // Eve's link names the old table; it still finds her seat.
  const phone = await t.join(eveLink, "Eve");
  assert.equal(phone.seat, 2);
  assert.match((await t.join(old, "Late")).error!, /replaced/);
  assert.deepEqual([...namesSentTo(1)].filter((name) => !name.startsWith("Eve ")), []);
});

test("a move is one smooth change for whoever watches the client", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  const id = await host.host!.save();
  const statuses = new Set<string>();
  host.subscribe(() => statuses.add(host.status));
  let missingOps = 0;
  sam.subscribe(() => { if (sam.role === "host" && !sam.host) missingOps++; });
  const moving = transfer(host, sam);
  await handedOver();
  assert.match((host.host!.newInvitation() as { error: string }).error, /moving/);
  await expectOk(moving);
  await until(() => host.role === "player" && host.status === "online" && sam.role === "host", "moved");
  assert.ok(!statuses.has("closed"));
  assert.equal(missingOps, 0);
  assert.notEqual(await sam.host!.save(), id, "the old host deletes its copy, not the new one");
  assert.deepEqual((await listSavedGames(t.store)).map((game) => game.id), [await sam.host!.save()]);
});

test("someone who was away during a rematch returns to a lobby without the old game", async () => {
  const { host, guests: [first] } = await playing(["Sam"], "duel");
  const transport = t.transport();
  const sam = await t.join(code(host), "Sam", { transport, recoverySecret: secretOf(first) });
  await until(() => sam.view, "in the game");
  transport.offline = true;
  await until(() => sam.status === "reconnecting", "away");
  await expectOk(host.host!.rematch());
  transport.offline = false;
  await until(() => sam.status === "online", "back", 8_000);
  assert.equal(sam.lobby!.status, "lobby");
  assert.equal(sam.view, null);
});

test("a bot filling in answers requests, so nobody waits forever", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  await keepAll([host, sam]);
  await expectOk(host.act({ type: "life", seat: 1, delta: -3 }));
  assert.equal(host.view!.requests.length, 1);
  sam.leave();
  await until(() => !host.lobby!.seats[1].connected, "Sam left");
  await expectOk(host.host!.replaceWithBot(1));
  await until(() => host.view!.requests.length === 0, "answered");
  assert.equal(host.view!.players[1].life, 17);
});

test("a deck that is too big is refused with a reason and without losing the connection", async () => {
  const host = t.host({ preset: "duel" });
  const sam = await t.join(code(host), "Sam");
  await expectOk(sam.claimSeat(1));
  const wordy = card("Wordy");
  const huge = { ...deck("Sam"), main: Array.from({ length: 500 }, () => ({ card: { ...wordy, faces: [{ ...wordy.faces[0], oracleText: "x".repeat(4_000) }] }, qty: 1 })) };
  await refused(sam.setDeck(huge), /too big/);
  assert.equal(sam.status, "online");
  await expectOk(sam.setDeck({ ...deck("Sam"), warnings: Array.from({ length: 300 }, (_, i) => `Card ${i} is not legal.`) }));
});

test("being turned away as a spectator does not forget the seat of another tab", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  const seats = memorySeats();
  seats.set(code(host), secretOf(sam));
  host.host!.setLocked(true);
  assert.equal((await t.join(code(host), "Sam", { seats, asSpectator: true })).status, "closed");
  assert.equal(seats.get(code(host))?.secret, secretOf(sam));
});

test("spectators cannot crowd out a seated player", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  const link = sam.recoveryLink()!;
  sam.leave();
  const crowd = await Promise.all(Array.from({ length: 25 }, (_, i) => t.join(code(host), `Fan ${i}`)));
  assert.equal(crowd.filter(({ status }) => status === "online").length, 20);
  assert.equal((await t.join(link, "Sam")).seat, 1);
});

test("a game is open in one tab at a time", { skip: !navigator.locks }, async () => {
  const { host } = await playing(["Sam"], "duel");
  const id = await host.host!.save();
  await assert.rejects(resumeGame(id, { transport: null, store: t.store }), /already open/);
  host.leave();
  t.track(await resumeGame(id, { transport: null, store: t.store }));
});

test("a failed move keeps the table where it is", async () => {
  const { host, guests: [sam] } = await playing(["Sam"], "duel");
  const moving = transfer(host, sam);
  await handedOver();
  assert.match((await host.act({ type: "keep", bottom: [] }) as { error: string }).error, /moving/);
  sam.leave();
  await refused(moving, /could not take over/);
  assert.equal(host.role, "host");
  await expectOk(host.act({ type: "keep", bottom: [] }));
});

test("bots fill seats and play by themselves", async () => {
  const host = t.host({ transport: null, seatCount: 3, pace: { action: () => 1, response: 5 } });
  assert.equal(host.status, "online");
  await expectOk(host.setDeck(deck("Olga")));
  await expectOk(host.setReady(true));
  await expectOk(host.host!.addBot(1, deck("Robo"), "Robo"));
  await expectOk(host.host!.addBot(2, deck("Rosie"), "Rosie"));
  await expectOk(host.host!.start());
  await expectOk(host.act({ type: "keep", bottom: [] }));
  await until(() => host.view!.status === "playing", "bots keep their hands");
  const passTurn = async () => {
    await until(() => host.view!.active === 0, "bots finish their turns", 20_000);
    await expectOk(host.act({ type: "endTurn" }));
  };
  for (let round = 0; round < 3; round++) await passTurn();
  await until(() => host.view!.players[1].battlefield.length > 0 && host.view!.players[2].battlefield.length > 0, "bots play cards");
  await refused(Promise.resolve(host.host!.newInvitation()), /not online/);
});

test("people get time to respond to a bot's spell, or can wave it through", async () => {
  const host = t.host({ transport: null, preset: "duel", pace: { action: () => 1, response: 300 } });
  await expectOk(host.setDeck(deck("Olga")));
  await expectOk(host.setReady(true));
  await expectOk(host.host!.addBot(1, deck("Robo"), "Robo"));
  await expectOk(host.host!.start());
  await expectOk(host.act({ type: "keep", bottom: [] }));
  const botSpell = async () => {
    await until(() => {
      const { view } = host;
      if (view!.status === "playing" && view!.active === 0 && view!.stack.length === 0) void host.act({ type: "endTurn" });
      return view!.stack[0]?.controller === 1;
    }, "the bot casts something", 20_000);
    return { item: host.view!.stack[0].id, at: Date.now() };
  };
  const gone = (item: string) => until(() => !host.view!.stack.some(({ id }) => id === item), "it resolves");
  const first = await botSpell();
  await gone(first.item);
  assert.ok(Date.now() - first.at > 200);
  const second = await botSpell();
  await expectOk(host.act({ type: "respond", item: second.item, response: "ok" }));
  await gone(second.item);
  assert.ok(Date.now() - second.at < 290);
});

test("one browser can play two seats by hand", async () => {
  const host = t.host({ transport: null, preset: "duel" });
  await expectOk(host.setDeck(deck("Olga")));
  await expectOk(host.setReady(true));
  await expectOk(host.host!.addLocalSeat(1, "Other me"));
  assert.equal(host.seat, 1);
  assert.deepEqual(host.controls, [0, 1]);
  await expectOk(host.setDeck(deck("Other")));
  await expectOk(host.setReady(true));
  await expectOk(host.host!.start());
  assert.equal(host.view!.viewer, 1);
  await expectOk(host.act({ type: "keep", bottom: [] }));
  await expectOk(host.host!.setActingSeat(0));
  assert.equal(host.view!.players[0].hand.length, 7);
  assert.equal(host.view!.players[1].hand.length, 0);
  await expectOk(host.act({ type: "keep", bottom: [] }));
  assert.equal(host.view!.status, "playing");
});

test("presets keep people seated, and a rematch returns to the lobby with decks", async () => {
  const host = t.host({ seatCount: 4 });
  const ops = host.host!;
  const [ann, ben] = [await t.join(code(host), "Ann"), await t.join(code(host), "Ben")];
  await sitDown(ann, 3, "Ann");
  await expectOk(ops.setPreset("duel"));
  await until(() => ann.seat === 1, "Ann moved up");
  assert.equal(ann.lobby!.rules.life, 20);
  assert.ok(!ops.setSeatCount(3).ok);
  await expectOk(ops.setPreset("ffa"));
  await expectOk(ops.setSeatCount(3));
  await expectOk(ben.claimSeat(2));
  const tooMany = ops.setPreset("duel");
  assert.ok(!tooMany.ok && /Remove 1 player first/.test(tooMany.error));
  await expectOk(ops.setPreset("2hg"));
  assert.deepEqual(host.lobby!.seats.map(({ team }) => team), [0, 0, 1, 1]);
  await expectOk(ops.setPreset("ffa"));
  await expectOk(ops.setSeatCount(3));

  await expectOk(host.setDeck(deck("Olga")));
  await expectOk(host.setReady(true));
  await expectOk(ben.setDeck(deck("Ben")));
  await expectOk(ben.setReady(true));
  await expectOk(ops.start());
  await until(() => ann.view, "started");
  await expectOk(ops.kick(2));
  assert.equal(host.lobby!.seats[2].standIn, "bot", "a bot takes over a removed player's seat");
  await expectOk(ops.rematch());
  await until(() => ann.lobby!.status === "lobby" && !ann.view, "back in the lobby");
  assert.deepEqual(host.lobby!.seats.map(({ kind, deckName, ready }) => [kind, deckName, ready]), [
    ["human", "Olga deck", false],
    ["human", "Ann deck", false],
    ["open", null, false],
  ]);
});

test("pings reach people who can see the card, and leaving frees a lobby seat", async () => {
  const { host, guests: [sam, eve] } = await playing(["Sam", "Eve"]);
  const seen: string[] = [];
  for (const [name, client] of [["host", host], ["sam", sam], ["eve", eve]] as const) {
    client.onPing(({ target }) => seen.push(`${name}:${target.kind}`));
    client.onEmote(({ emote }) => seen.push(`${name}:${emote}`));
  }
  sam.ping({ kind: "card", id: sam.view!.players[1].hand[0] });
  await sleep(40);
  assert.deepEqual(seen, ["sam:card"]);
  sam.ping({ kind: "seat", id: "0" });
  eve.emote("gg");
  await sleep(40);
  assert.deepEqual(seen.sort(), ["eve:gg", "eve:seat", "host:gg", "host:seat", "sam:card", "sam:gg", "sam:seat"]);

  await expectOk(host.host!.rematch());
  await until(() => sam.lobby!.status === "lobby", "lobby");
  sam.leave();
  await until(() => host.lobby!.seats[1].kind === "open", "seat is free");
  host.host!.end();
  await until(() => eve.status === "closed", "closed for everyone");
  assert.match(eve.error!, /closed this table/);
});
