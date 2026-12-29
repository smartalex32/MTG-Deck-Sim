// Authority, privacy and saved games: what must hold even when someone is careless or hostile.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";
import { viewFor } from "../../src/game/view.ts";
import type { Action, GameState, Seat } from "../../src/game/types.ts";
import type { RoomClient } from "../../src/net/handle.ts";
import { sha256 } from "../../src/net/hash.ts";
import { createHost, resumeGame } from "../../src/net/host.ts";
import { parseInvite } from "../../src/net/protocol.ts";
import { importGame, listSavedGames } from "../../src/net/saves.ts";
import type { SavedGame } from "../../src/net/saves.ts";
import { card, must, put } from "../game/helpers.ts";
import { deck, expectOk, sitDown, sleep, table, until } from "./helpers.ts";

let t: ReturnType<typeof table>;
beforeEach(() => { t = table(); });
afterEach(() => t.close());

const secretOf = (client: RoomClient) => parseInvite(client.recoveryLink()!)!.secret!;
const refused = async (result: Promise<{ ok: boolean; error?: string }>, pattern: RegExp) => assert.match((await result).error ?? "accepted", pattern);
const handoffs = () => t.sent.filter(({ message }) => message.t === "handoff");

/** Olga hosts; Bob and Cid play. Everyone kept their hand. */
async function playing(options: Parameters<typeof t.host>[0] = {}) {
  const host = t.host({ seatCount: 3, ...options });
  await expectOk(host.setDeck(deck("Olga")));
  await expectOk(host.setReady(true));
  const bob = await t.join(host.lobby!.code, "Bob");
  const cid = await t.join(host.lobby!.code, "Cid");
  await sitDown(bob, 1, "Bob");
  await sitDown(cid, 2, "Cid");
  await expectOk(host.host!.start());
  await until(() => bob.view && cid.view, "started");
  for (const client of [host, bob, cid]) await expectOk(client.act({ type: "keep", bottom: [] }));
  return { host, bob, cid };
}

const card0 = (client: RoomClient) => Object.values(client.view!.defs).find(({ name }) => name.includes("Commander"))!;

/** Who starts is random. */
async function turnOf(seat: Seat, clients: RoomClient[]) {
  while (clients[0].view!.active !== seat) {
    await expectOk(clients[clients[0].view!.active].act({ type: "endTurn" }));
    await until(() => clients.every((client) => client.view!.revision === clients[0].view!.revision), "caught up");
  }
}

test("a helper plays the organizer's cards but never runs the table", async () => {
  const { host, bob, cid } = await playing();
  await expectOk(host.act({ type: "delegate", to: 1 }));
  const forbidden: Action[] = [
    { type: "setRules", rules: { consent: "trust" } },
    { type: "eliminate", seat: 2, reason: "bye" },
    { type: "eliminate", seat: 0, reason: "bye" },
    { type: "concede" },
    { type: "declareOutcome", kind: "win", seats: [1] },
    { type: "reopen" },
    { type: "delegate", to: 2 },
    { type: "removeMyCards", seat: 2 },
    { type: "passOrganizer", to: 1 },
    { type: "chat", text: "I am Olga" },
  ];
  for (const action of forbidden) await refused(bob.act(action, 0), /Only that player/);
  assert.equal(host.view!.rules.consent, "ask");
  assert.ok(host.view!.players.every((player) => !player.eliminated));
  await expectOk(bob.act({ type: "draw", count: 1 }, 0));
  await expectOk(bob.act({ type: "life", seat: 0, delta: -1 }, 0));
  await expectOk(bob.act({ type: "life", seat: 2, delta: -1 }, 0));
  assert.equal(host.view!.requests.length, 1, "asking still works");

  // With a player away, the engine lets the organizer do more. That does not extend to the helper.
  await turnOf(2, [host, bob, cid]);
  cid.leave();
  await until(() => !host.view!.players[2].connected, "Cid is away");
  await refused(bob.act({ type: "life", seat: 2, delta: -30 }, 0), /organizer/);
  await refused(bob.act({ type: "nextPhase" }, 0), /turn/);
  await refused(bob.act({ type: "answer", request: host.view!.requests[0].id, accept: true }, 0), /answers this/);
  assert.equal(host.view!.players[2].life, 40);
  await expectOk(host.act({ type: "nextPhase" }));
});

test("help is not passed on, and never skips what others still have to decide", async () => {
  const { host, bob, cid } = await playing();
  // Cid trusts Olga, Olga trusts Bob. That does not make Bob Cid's helper.
  await expectOk(cid.act({ type: "delegate", to: 0 }));
  await expectOk(host.act({ type: "delegate", to: 1 }));
  await refused(bob.act({ type: "life", seat: 2, delta: -30 }, 0), /Only/);
  const [card] = cid.view!.players[2].command;
  await refused(bob.act({ type: "move", cards: [card], to: "exile" }, 0), /Only/);
  assert.equal(host.view!.players[2].life, 40);
  await expectOk(host.act({ type: "life", seat: 2, delta: -1 }));
  await expectOk(cid.act({ type: "delegate", to: null }));

  // Bob attacks both. Olga's blocks are in; skipping Cid's is up to the organizer.
  await turnOf(1, [host, bob, cid]);
  await expectOk(bob.act({ type: "createToken", def: { ...card0(bob), id: "tok" }, count: 2 }));
  const tokens = bob.view!.players[1].battlefield;
  for (const client of [host, cid]) await expectOk(client.act({ type: "createToken", def: { ...card0(client), id: "tok" }, count: 1 }));
  await expectOk(bob.act({ type: "endTurn" })); // New creatures can't attack yet.
  await turnOf(1, [host, bob, cid]);
  await expectOk(bob.act({ type: "setPhase", phase: "combat" }));
  await expectOk(bob.act({ type: "declareAttackers", attacks: tokens.map((id, i) => ({ card: id, target: { kind: "seat", seat: i ? 2 : 0 } })) }));
  await until(() => host.view!.combatStep === "blockers", "blocks");
  await expectOk(bob.act({ type: "declareBlockers", blocks: [] }, 0));
  cid.leave();
  await until(() => !host.view!.players[2].connected, "Cid is away");
  await refused(bob.act({ type: "declareBlockers", blocks: [] }, 0), /Only/);
  assert.deepEqual(host.view!.blocksDone, [0]);
  await expectOk(host.act({ type: "declareBlockers", blocks: [] }));
});

test("hosting moves only after the other player agrees", async () => {
  const { host, bob, cid } = await playing();
  const moving = host.host!.transferHost(1);
  await until(() => bob.lobby!.offer === 1, "Bob is asked");
  assert.equal(handoffs().length, 0);
  await expectOk(cid.act({ type: "life", seat: 2, delta: -1 }));
  await refused(cid.answerOffer(true), /no longer open/);
  await refused(host.answerOffer(true), /no longer open/);
  await refused(host.host!.transferHost(2), /already asked/);
  await expectOk(bob.answerOffer(false));
  await refused(moving, /Bob declined/);
  await until(() => bob.lobby!.offer === null, "the question is gone");

  const withdrawn = host.host!.transferHost(1);
  await expectOk(host.answerOffer(false));
  await refused(withdrawn, /kept the table/);
  await refused(bob.answerOffer(true), /no longer open/);

  const lost = host.host!.transferHost(2);
  cid.leave();
  await refused(lost, /lost their connection/);
  const interrupted = host.host!.transferHost(1);
  await expectOk(host.host!.rematch());
  await refused(interrupted, /lobby/);
  assert.equal(handoffs().length, 0);
  assert.equal(host.role, "host");
});

test("seat secrets are never stored or handed over", async () => {
  const { host, bob, cid } = await playing();
  const secrets = [bob, cid].map(secretOf);
  await host.host!.save();
  const [{ id }] = await listSavedGames(t.store);
  const moving = host.host!.transferHost(1);
  await until(() => bob.lobby!.offer === 1, "asked");
  await expectOk(bob.answerOffer(true));
  await expectOk(moving);
  await until(() => host.status === "online" && host.role === "player" && cid.status === "online", "everyone moved");
  secrets.push(secretOf(host));
  const texts = [JSON.stringify(handoffs()), JSON.stringify(await t.store.load(id)), bob.host!.exportSave()];
  for (const text of texts) for (const secret of secrets) assert.ok(!text.includes(secret));
  assert.equal(host.seat, 0);
  assert.equal(cid.seat, 2);
});

test("sha256 matches the standard", () => {
  for (const text of ["", "abc", "Æther", ...Array.from({ length: 130 }, (_, i) => "x".repeat(i))]) {
    assert.equal(sha256(text), createHash("sha256").update(text).digest("hex"));
  }
});

test("saves from before secrets were hashed still open for their players", async () => {
  const { host, bob } = await playing();
  const secret = secretOf(bob);
  const file = JSON.parse(host.host!.exportSave());
  host.host!.end();
  const old = { ...file, schema: 1, room: { ...file.room, local: ["o".repeat(22)], seats: file.room.seats.map(({ key: _, ...seat }: object & { key: string }, i: number) => ({ ...seat, secret: ["o".repeat(22), secret, "c".repeat(22)][i] })) } };
  const id = await importGame(JSON.stringify(old), t.store);
  const again = t.track(await resumeGame(id, { transport: t.transport(), store: t.store }));
  assert.equal(again.seat, 0);
  assert.equal((await t.join(again.lobby!.code, "Bob", { recoverySecret: secret })).seat, 1);
});

test("a saved game retains the chosen type, a pending choice, delayed mana and a kicked spell", async () => {
  const { host } = await playing();
  const file = JSON.parse(host.host!.exportSave()) as SavedGame;
  const state = JSON.parse(file.session!) as GameState;
  state.players[0].nextMainMana = 7;
  const banner = card({ name: "Patchwork Banner", type: "Artifact", text: "As this artifact enters, choose a creature type.\nCreatures you control of the chosen type get +1/+1." });
  const first = put(state, 0, banner, "hand");
  must(state, 0, { type: "move", cards: [first.id], to: "battlefield" });
  must(state, 0, { type: "answerTrigger", id: state.waiting![0].id, creatureType: "Elf" });
  must(state, 0, { type: "move", cards: [put(state, 0, banner, "hand").id], to: "battlefield" });
  const burst = put(state, 0, card({ name: "Burst Lightning", type: "Instant", cost: "{R}", text: "Kicker {4}\nBurst Lightning deals 2 damage to any target. If this spell was kicked, it deals 4 damage instead." }), "hand");
  must(state, 0, { type: "mana", color: "R", delta: 5 });
  must(state, 0, { type: "cast", card: burst.id, kicked: true, targets: [{ kind: "seat", seat: 1 }] });
  const id = await importGame(JSON.stringify({ ...file, session: JSON.stringify(state) }), t.store);
  const restored = JSON.parse((await t.store.load(id))!.session!) as GameState;
  assert.equal(restored.cards[first.id].chosenType, "elf");
  assert.equal(restored.waiting?.[0].how, "creatureType");
  assert.equal(restored.stack[0].kicked, true);
  assert.equal(restored.players[0].nextMainMana, 7);
  assert.equal(restored.players[1].nextMainMana, undefined);
});

test("importing an older save keeps the newer one", async () => {
  const { host } = await playing();
  const old = host.host!.exportSave();
  await expectOk(host.act({ type: "life", seat: 0, delta: -12 }));
  const id = await host.host!.save();
  const copy = await importGame(old, t.store);
  assert.notEqual(copy, id);
  const life = async (game: string) => JSON.parse((await t.store.load(game))!.session!).players[0].life;
  assert.deepEqual([await life(id), await life(copy)], [28, 40]);
  const games = await listSavedGames(t.store);
  assert.equal(games.length, 2);
  // Under the same code the two could not be open at once, and Play could not tell them apart.
  assert.notEqual(games[0].code, games[1].code);
  assert.ok((await t.store.load(copy))!.room.codes.includes(host.lobby!.code), "players still find their seat");
});

test("damaged saves are refused, and never break the list", async () => {
  const { host } = await playing();
  const good = JSON.parse(host.host!.exportSave()) as SavedGame;
  const damage: ((game: any) => void)[] = [
    (game) => { game.room.seats = []; },
    (game) => { game.room.seats.pop(); },
    (game) => { game.room.seats[0].kind = "ghost"; },
    (game) => { game.room.seats[0].deck.main = null; },
    (game) => { game.room.codes = ["nope"]; },
    (game) => { game.room.codes = []; },
    (game) => { game.room.preset = "toString"; },
    (game) => { game.room.rules.life = "many"; },
    (game) => { game.room.local = ["x"]; },
    (game) => { game.room.chat = [null]; },
    (game) => { game.savedAt = "invalid"; },
    (game) => { game.session = "{}"; },
    (game) => {
      const state = JSON.parse(game.session);
      state.players[0].nextMainMana = -1;
      game.session = JSON.stringify(state);
    },
    (game) => { game.room = null; },
    (game) => { game.room.id = game.room.id.slice(0, 4); },
    (game) => { game.room.seats[1] = { kind: "open", name: "", key: null, deck: null, ready: false, standIn: null }; },
    ...[["active", 99], ["organizer", 99], ["phase", "x"], ["requests", null], ["stack", [null]], ["log", [null]], ["blocksDone", null], ["rules", {}], ["status", "x"], ["round", "x"], ["first", 99]].map(
      ([field, value]) => (game: any) => { game.session = JSON.stringify({ ...JSON.parse(game.session), [field as string]: value }); },
    ),
  ];
  for (const [i, spoil] of damage.entries()) {
    const bad = structuredClone(good);
    spoil(bad);
    await assert.rejects(importGame(JSON.stringify(bad), t.store), /damaged/, `case ${i}`);
  }
  await assert.rejects(importGame(JSON.stringify({ ...good, schema: 3 }), t.store), /newer version/);

  const lying = structuredClone(good) as any;
  lying.summary = { savedAt: "invalid", players: [], turn: "x" };
  const id = await importGame(JSON.stringify(lying), t.store);
  await t.store.save({ ...good, room: { ...good.room, id: "broken" }, summary: { ...good.summary, id: "broken", savedAt: "invalid" } });
  const games = await listSavedGames(t.store);
  assert.ok(games.some((game) => game.id === id));
  for (const game of games) new Intl.DateTimeFormat().format(new Date(game.savedAt));
});

test("temporary exile permissions survive export and reject malformed expiry flags", async () => {
  const { host } = await playing();
  await expectOk(host.act({ type: "exileTop", count: 1, untilNextTurn: true }));
  const file = JSON.parse(host.host!.exportSave()) as SavedGame;
  const state = JSON.parse(file.session!) as GameState;
  const id = await importGame(JSON.stringify(file), t.store);
  const restored = JSON.parse((await t.store.load(id))!.session!) as GameState;
  assert.equal(restored.permits?.[0].untilNextTurn, true);
  assert.equal(restored.permits?.[0].card, restored.players[0].exile[0]);
  const permits = [{ ...state.permits![0], untilNextTurn: "later" }];
  const bad = { ...file, session: JSON.stringify({ ...state, permits }) };
  await assert.rejects(importGame(JSON.stringify(bad), t.store), /damaged/);
});

test("saves from before rounds and automatic effects were kept still open", async () => {
  const { host } = await playing();
  const old = JSON.parse(host.host!.exportSave()) as SavedGame;
  const { round, first: _, ...state } = JSON.parse(old.session!);
  assert.equal(round, state.turn ? 1 : undefined);
  const id = await importGame(JSON.stringify({ ...old, session: JSON.stringify(state) }), t.store);
  assert.equal(JSON.parse((await t.store.load(id))!.session!).first, undefined);
});

test("a save the browser refuses is reported, and reported fixed later", async () => {
  let full = true;
  const { host } = await playing({ store: { ...t.store, save: async (game) => { if (full) throw new Error("quota"); await t.store.save(game); } } });
  await assert.rejects(host.host!.save(), /Export it/);
  assert.equal(host.unsaved, true);
  assert.ok(host.host!.exportSave().includes("Olga Secret"));
  full = false;
  await host.host!.save();
  assert.equal(host.unsaved, false);
});

test("a resumed game includes what the other tab wrote last", { skip: !navigator.locks }, async () => {
  const slow = { ...t.store, save: async (game: SavedGame) => { const copy = structuredClone(game); await sleep(100); await t.store.save(copy); } };
  const { host } = await playing({ store: slow });
  const id = await host.host!.save();
  await expectOk(host.act({ type: "life", seat: 0, delta: -5 }));
  host.leave();
  const again = t.track(await resumeGame(id, { transport: null, store: t.store }));
  assert.equal(again.view!.players[0].life, 35);
  again.leave();
  await assert.rejects(resumeGame("missing", { transport: null, store: t.store }), /no longer saved/);
  await assert.rejects(resumeGame("missing", { transport: null, store: t.store }), /no longer saved/, "the lock was let go");
});

test("this tab remembers the table it runs after hosting moved", async () => {
  const kept = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) } });
  const { closeRoom, openRoom, remember, reopenRoom } = await import("../../src/app/room.ts");
  const record = () => JSON.parse(kept.get("decklab.room.v1") ?? "null");
  const { host, bob, cid } = await playing();
  const old = host.lobby!.code;
  openRoom(bob);
  remember({ kind: "join", code: old, name: "Bob" });
  const move = async (from: RoomClient, to: RoomClient, seat: Seat) => {
    const moving = from.host!.transferHost(seat);
    await until(() => to.lobby!.offer === seat, "asked");
    await expectOk(to.answerOffer(true));
    await expectOk(moving);
    await until(() => to.role === "host" && from.role === "player" && from.status === "online", "moved");
  };
  await move(host, bob, 1);
  await until(() => record()?.kind === "host", "remembered as host");
  assert.ok(await t.store.load(record().id), "already saved");
  assert.equal(record().online, true);

  await until(() => cid.status === "online", "Cid followed");
  await move(bob, cid, 2);
  await until(() => record()?.kind === "join", "a player again");
  assert.equal(record().code, cid.lobby!.code);
  closeRoom();

  // Two screens asking for the remembered game at once get the same table.
  const solo = createHost({ name: "Solo", preset: "duel", transport: null });
  await expectOk(solo.setDeck(deck("Solo")));
  await expectOk(solo.setReady(true));
  await expectOk(solo.host!.addBot(1, deck("Bot"), "Bot"));
  await expectOk(solo.host!.start());
  const id = await solo.host!.save();
  solo.leave();
  remember({ kind: "host", id, online: false });
  const [one, two] = await Promise.all([reopenRoom(), reopenRoom()]);
  assert.ok(one && one === two);
  closeRoom();
});

test("a silent opponent never blocks the table for good", async () => {
  const { host, bob, cid } = await playing();
  await turnOf(1, [host, bob, cid]);
  const { hand } = bob.view!.players[1];
  const spell = hand.find((id) => bob.view!.defs[bob.view!.cards[id].defId!].name.includes("Secret"))!;
  await expectOk(bob.act({ type: "cast", card: spell, free: true }));
  const [{ id }] = bob.view!.stack;
  await until(() => cid.view!.stack.length === 1, "Cid sees the spell");
  await expectOk(cid.act({ type: "respond", item: id, response: "hold" }));
  await refused(bob.act({ type: "resolve", item: id }), /asked to wait/);
  await expectOk(host.act({ type: "concede" })); // Now nobody in the game may resolve it anyway.
  await expectOk(host.host!.kick(2));
  await expectOk(bob.act({ type: "resolve", item: id }));
});

test("undo does not bring back the wait of a player who was replaced", async () => {
  const { host, bob, cid } = await playing();
  await turnOf(1, [host, bob, cid]);
  const spell = bob.view!.players[1].hand.find((id) => bob.view!.defs[bob.view!.cards[id].defId!].name.includes("Secret"))!;
  await expectOk(bob.act({ type: "cast", card: spell, free: true }));
  const [{ id }] = bob.view!.stack;
  await until(() => cid.view!.stack.length === 1, "Cid sees the spell");
  await expectOk(cid.act({ type: "respond", item: id, response: "hold" }));
  await expectOk(host.act({ type: "concede" }));
  await expectOk(bob.act({ type: "life", seat: 1, delta: -1 }));
  await expectOk(host.host!.kick(2));
  await sleep(30);
  await expectOk(bob.undo());
  assert.equal(bob.view!.players[1].life, 40);
  await until(() => bob.view!.stack[0].holds.length === 0, "the wait is lifted again");
  await expectOk(bob.act({ type: "resolve", item: id }));
});

test("moving the table first stores its very last changes here", async () => {
  const { host, bob } = await playing();
  const id = await host.host!.save();
  const moving = host.host!.transferHost(1);
  await until(() => bob.lobby!.offer === 1, "asked");
  await expectOk(bob.act({ type: "life", seat: 1, delta: -7 }));
  let kept: SavedGame | null = null;
  const remove = t.store.delete;
  t.store.delete = async (game) => { kept ??= structuredClone(await t.store.load(game)); await remove(game); };
  await expectOk(bob.answerOffer(true));
  await expectOk(moving);
  await until(() => kept, "the old copy goes once the new host works");
  assert.equal(kept!.room.id, id);
  assert.equal(JSON.parse(kept!.session!).players[1].life, 33);
});

test("the organizer can move past someone who never keeps a hand or cleans up", async () => {
  const host = t.host({ seatCount: 3 });
  await expectOk(host.setDeck(deck("Olga")));
  await expectOk(host.setReady(true));
  const [bob, cid] = [await t.join(host.lobby!.code, "Bob"), await t.join(host.lobby!.code, "Cid")];
  await sitDown(bob, 1, "Bob");
  await sitDown(cid, 2, "Cid");
  await expectOk(host.host!.start());
  await expectOk(host.act({ type: "keep", bottom: [] }));
  await expectOk(cid.act({ type: "keep", bottom: [] }));
  await expectOk(host.host!.kick(1));
  await until(() => host.view!.status === "playing", "a bot keeps for Bob");
  await expectOk(cid.act({ type: "concede" }));
  await expectOk(host.host!.kick(2));
  await until(() => !host.view!.players[2].cleanupPending, "Cid's cards are cleared");
});

test("a saved game keeps a private choice private, with an extra turn and temporary exile pending", async () => {
  const { host } = await playing();
  const file = JSON.parse(host.host!.exportSave()) as SavedGame;
  const state = JSON.parse(file.session!) as GameState;
  state.rules.consent = "trust";
  const source = put(state, 0, card({ name: "Prison", type: "Artifact" }));
  const body = put(state, 1, card({ name: "Exiled", type: "Creature", pt: "1/1" }));
  must(state, 0, { type: "move", cards: [body.id], to: "exile", until: source.id });
  const hidden = put(state, 1, card({ name: "Surprise", type: "Instant" }), "hand");
  for (const [name, text] of [["Time", "Take an extra turn after this one."], ["Look", "Target player reveals their hand. You choose a nonland card from it. That player discards that card."]]) {
    const spell = put(state, 0, card({ name, type: "Sorcery", text }), "hand");
    must(state, 0, { type: "cast", card: spell.id, free: true, targets: name === "Look" ? [{ kind: "seat", seat: 1 }] : [] });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
  }
  const id = await importGame(JSON.stringify({ ...file, session: JSON.stringify(state) }), t.store);
  const restored = JSON.parse((await t.store.load(id))!.session!) as GameState;
  assert.deepEqual(restored.extraTurns, [0]);
  assert.deepEqual(restored.cards[source.id].returns, [body.id]);
  assert.ok(viewFor(restored, 0).cards[hidden.id]);
  assert.ok(!JSON.stringify(viewFor(restored, 2)).includes(hidden.id));
});
