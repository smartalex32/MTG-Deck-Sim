// Bugs found while checking the engine against real cards and awkward tables.
import assert from "node:assert/strict";
import test from "node:test";
import { canBlock, previewCombat } from "../../src/game/combat.ts";
import { parseEffects, suggestedActions } from "../../src/game/effects.ts";
import { applyInPlace, createGame } from "../../src/game/engine.ts";
import { manaAbilities, manaChoices, manaSources } from "../../src/game/mana.ts";
import { createSession } from "../../src/game/session.ts";
import { toCardDef } from "../../src/game/state.ts";
import { effectivePT, hasKeyword } from "../../src/game/text.ts";
import type { Seat, TargetRef } from "../../src/game/types.ts";
import { C, card, DUEL_DECKS, lands, must, put, refused, table } from "./helpers.ts";

const at = (id: string): TargetRef => ({ kind: "card", id });
const seatTarget = (seat: Seat) => ({ kind: "seat", seat }) as const;

test("a turn cut short by an elimination still wears off damage and pumps", () => {
  const state = table("ffa");
  const bear = put(state, 1, C.wurm);
  must(state, 0, { type: "damageCard", card: bear.id, amount: 3 });
  must(state, 0, { type: "pump", card: bear.id, power: 2, toughness: 2 });
  must(state, 0, { type: "concede" });
  assert.deepEqual([state.active, bear.damage, bear.pumpP, bear.pumpT], [1, 0, 0, 0]);
});

test("conceding before the first turn ends a duel", () => {
  const state = createGame({ id: "t", preset: "duel", seed: 1, organizer: 0, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human", deck: DUEL_DECKS[i] })) });
  must(state, 1, { type: "concede" });
  must(state, 1, { type: "removeMyCards" });
  assert.deepEqual([state.status, state.outcome?.seats], ["finished", [0]]);
});

test("an accepted request never reaches a card that changed hands", () => {
  const state = table("ffa", { rules: { consent: "ask" } });
  const bear = put(state, 1, C.bear);
  must(state, 0, { type: "move", cards: [bear.id], to: "exile" });
  must(state, 1, { type: "giveControl", card: bear.id, to: 2 });
  must(state, 1, { type: "answer", request: state.requests[0].id, accept: true });
  assert.deepEqual([bear.zone, bear.controller, state.requests.length], ["battlefield", 2, 0]);
});

test("Curses and graveyard Auras stay on the battlefield, an Aura without its host does not", () => {
  const state = table("duel");
  const cast = (text: string, target: TargetRef, before = () => {}) => {
    const aura = put(state, 0, card({ name: `Aura (${text})`, type: "Enchantment — Aura", cost: "{B}", text }), "hand");
    must(state, 0, { type: "cast", card: aura.id, free: true, targets: [target] });
    before();
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    return aura.zone;
  };
  assert.equal(cast("Enchant player", seatTarget(1)), "battlefield");
  assert.equal(cast("Enchant creature card in a graveyard", at(put(state, 1, C.angel, "graveyard").id)), "battlefield");
  const bear = put(state, 1, C.bear);
  assert.equal(cast("Enchant creature", at(bear.id), () => must(state, 1, { type: "move", cards: [bear.id], to: "graveyard" })), "graveyard");
});

test("costs: channel, typecycling, exile from the graveyard and X", () => {
  const state = table("duel");
  lands(state, 0, C.swamp, 9);
  const untapped = () => manaSources(state, 0).length;
  const channel = put(state, 0, C.bear, "hand");
  must(state, 0, { type: "activate", card: channel.id, text: "Channel — {1}{B}, Discard this card: Draw a card." });
  assert.deepEqual([channel.zone, untapped()], ["graveyard", 7]);
  must(state, 0, { type: "activate", card: channel.id, text: "{B}, Exile this card from your graveyard: Draw a card." });
  assert.deepEqual([channel.zone, untapped()], ["exile", 6]);
  const cycler = put(state, 0, C.bear, "hand");
  must(state, 0, { type: "activate", card: cycler.id, text: "Basic landcycling {1}" });
  assert.deepEqual([cycler.zone, untapped()], ["graveyard", 5]);
  must(state, 0, { type: "activate", card: put(state, 0, C.angel).id, text: "{X}{B}: Draw X cards.", x: 3 });
  assert.deepEqual([untapped(), state.stack.at(-1)?.x], [1, 3]);
});

test("mana: a Signet by hand needs {1}, life cannot be overpaid, Thriving lands work, altars are not tapped", () => {
  const state = table("duel");
  const signet = put(state, 0, C.signet);
  assert.match(refused(state, 0, { type: "tapForMana", card: signet.id, color: "U" }), /Not enough mana/);
  assert.equal(signet.tapped, false);
  const [land] = lands(state, 0, C.mountain, 1);
  must(state, 0, { type: "tapForMana", card: signet.id, color: "U" });
  assert.deepEqual([land.tapped, state.players[0].mana.U, state.players[0].mana.B, state.players[0].mana.R], [true, 1, 1, 0]);

  state.players[0].life = 1;
  const probe = put(state, 0, card({ name: "Probe", type: "Sorcery", cost: "{G/P}", text: "Draw a card." }), "hand");
  assert.match(refused(state, 0, { type: "cast", card: probe.id }), /Not enough mana/);
  state.players[0].life = 2;
  must(state, 0, { type: "cast", card: probe.id });
  assert.equal(state.players[0].life, 0);

  const thriving = put(state, 0, card({ name: "Thriving Moor", type: "Land", text: "{T}: Add {B} or one mana of the chosen color." }));
  assert.ok(manaSources(state, 0).some((source) => source.card === thriving.id));
  const altar = card({ name: "Altar", type: "Artifact", text: "Sacrifice a creature: Add {C}{C}." });
  assert.equal(manaAbilities(altar.faces[0]).length, 0);
  const nyx = put(state, 0, card({ name: "Odd Rock", type: "Artifact", text: "{T}: Add an amount of {G} equal to your devotion to green." }));
  assert.ok(manaChoices(state, nyx).includes("G"));
  assert.ok(!manaSources(state, 0).some((source) => source.card === nyx.id), "an unknown amount is never tapped automatically");
});

test("a blocked attacker stays blocked when a teammate declares later", () => {
  const state = table("2hg");
  const attacker = put(state, 0, C.wurm);
  const chump = put(state, 2, C.bear);
  put(state, 3, C.bear);
  must(state, 0, { type: "declareAttackers", attacks: [{ card: attacker.id, target: seatTarget(2) }] });
  must(state, 2, { type: "declareBlockers", blocks: [{ blocker: chump.id, attacker: attacker.id }] });
  must(state, 2, { type: "move", cards: [chump.id], to: "graveyard" });
  must(state, 3, { type: "declareBlockers", blocks: [] });
  assert.equal(attacker.blocked, true);
});

test("undo keeps who acts for whom", () => {
  const session = createSession(table("ffa"));
  assert.ok(session.dispatch(0, { type: "draw", count: 1 }).ok);
  assert.ok(session.dispatch(1, { type: "delegate", to: 2 }).ok);
  assert.ok(session.undo(0).ok);
  assert.equal(session.state.players[1].delegate, 2);
});

test("the log does not name a hidden card that is targeted", () => {
  const state = table("duel");
  must(state, 0, { type: "cast", card: put(state, 0, C.divination, "hand").id, free: true, targets: [at(put(state, 0, C.angel, "hand").id)] });
  assert.ok(!JSON.stringify(state.log).includes("Serra Angel"));
});

test("attachments give protection and evasion, or take abilities away", () => {
  const state = table("duel");
  const wear = (text: string, host: string) => put(state, 0, card({ name: `Gear (${text})`, type: "Artifact — Equipment", text }), "battlefield", { attachedTo: host });
  const bear = put(state, 0, C.bear);
  const rats = put(state, 1, C.rats);
  wear("Equipped creature gets +2/+2 and has protection from black and from green.", bear.id);
  assert.equal(canBlock(state, rats, bear), false);
  assert.deepEqual(previewCombat(state, { attacks: [{ card: rats.id, target: seatTarget(0) }], blocks: [{ blocker: bear.id, attacker: rats.id }] }).deaths, [rats.id]);
  const goblin = put(state, 0, C.goblin);
  wear("Equipped creature can't be blocked and has shroud.", goblin.id);
  assert.equal(canBlock(state, rats, goblin), false);
  const angel = put(state, 0, C.angel);
  wear("Enchanted creature loses all abilities and is a green Elk creature with base power and toughness 3/3.", angel.id);
  assert.deepEqual([hasKeyword(state, angel, "flying"), effectivePT(state, angel)], [false, { power: 3, toughness: 3 }]);
});

test("class levels and leveler abilities wait for their level", () => {
  const state = table("duel");
  const token = put(state, 0, C.bear);
  put(state, 0, card({ name: "Some Class", type: "Enchantment — Class", text: "Creatures you control have haste.\n{W}: Level 2\nCreatures you control get +2/+2." }));
  const leveler = put(state, 0, card({ name: "Student", type: "Creature — Human", pt: "1/1", text: "Level up {W}\nLEVEL 2-6\n3/3\nFirst strike" }));
  assert.deepEqual([effectivePT(state, token), hasKeyword(state, token, "haste"), hasKeyword(state, leveler, "first strike")], [{ power: 2, toughness: 2 }, true, false]);
});

test("effects under a condition are offered to people but not taken as given", () => {
  const read = (text: string, x = 0) => parseEffects(text, x).modes[0];
  assert.deepEqual(read("create x 1/1 white soldier creature tokens. if x is 5 or more, destroy all other creatures.", 3).effects.map((e) => e.kind), ["token"]);
  assert.deepEqual(read("you may sacrifice a land. if you do, draw two cards.").effects, []);
  assert.deepEqual(read("you may discard a card. if you do, draw two cards.").effects.map((e) => e.kind), ["discard", "draw"]);
  assert.deepEqual(read("exile target creature. its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.").effects.map((e) => e.kind), ["exile"]);
  assert.deepEqual(read("each opponent discards a card. draw two cards.").effects.map((e) => ("who" in e ? e.who : "")), ["opponents", "you"]);
  assert.deepEqual(read("return target spell to its owner's hand.").effects, []);
  assert.deepEqual(read("exile target player's graveyard.").effects, [{ kind: "exileGrave", who: "target" }]);
  const zenith = toCardDef(card({ name: "Zenith", type: "Sorcery", text: "Search your library for a green creature card with mana value X or less, put it onto the battlefield, then shuffle." }));
  assert.equal(suggestedActions(zenith, "resolve", { seat: 0 })[0].label, "Search library");
  const garruk = toCardDef(card({ name: "Uprising", type: "Enchantment", text: "When this enchantment enters, if you control a creature with power 4 or greater, draw a card." }));
  assert.deepEqual(suggestedActions(garruk, "enters", { seat: 0 }).map((chip) => chip.label), ["Draw 1"]);
});

test("a refused action from any handler is an error message, never a half step", () => {
  const state = table("duel");
  const walker = put(state, 0, C.walker, "battlefield", { counters: { Loyalty: 1 } });
  const before = JSON.stringify(state);
  assert.equal(applyInPlace(state, 0, { type: "activate", card: walker.id, text: "−X: Draw X cards.", x: 2 }).ok, false);
  assert.equal(JSON.stringify(state), before);
});
