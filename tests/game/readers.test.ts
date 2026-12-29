import assert from "node:assert/strict";
import { test } from "node:test";
import { activation, castPlay, chooseAction, chooseLand, playBotStep, resolvedStep } from "../../src/game/bot.ts";
import { choicesFor, specialText } from "../../src/game/choices.ts";
import { abilityEffect, kicker, parseEffects } from "../../src/game/effects.ts";
import { applyInPlace } from "../../src/game/engine.ts";
import { castCost, isPlayable, manaSources, readDiscount } from "../../src/game/mana.ts";
import { landRules, permitted } from "../../src/game/table.ts";
import { effectivePT, entersTappedNow, tappedUnless, triggers } from "../../src/game/text.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, must, put, table } from "./helpers.ts";

test("check lands, fast lands, slow lands and multiplayer lands count before entry", () => {
  const state = table("duel");
  const tapped = (unless: string) => entersTappedNow(card({ name: "Land", type: "Land", text: `This land enters tapped unless you ${unless}.` }).faces[0], state, 0);
  assert.ok(tapped("control a Forest or an Island"));
  assert.ok(tapped("have two or more opponents"));
  assert.ok(!tapped("control two or fewer other lands"));
  put(state, 0, C.forest);
  put(state, 0, C.island);
  assert.ok(!tapped("control a Forest or an Island"));
  assert.ok(!tapped("control two or more basic lands"));
  put(state, 0, C.gate);
  assert.ok(tapped("control two or fewer other lands"));
  assert.equal(tappedUnless(state, 0, "~ enters tapped unless you reveal a forest card from your hand."), null);
});

test("extra land drops and lands from the graveyard work for plays and hints only while their source stays", () => {
  const state = table("duel");
  const source = put(state, 0, card({ name: "Icetill Explorer", type: "Creature", text: "You may play an additional land on each of your turns.\nYou may play lands from your graveyard." }));
  const forest = put(state, 0, C.forest, "graveyard");
  const bear = put(state, 0, C.bear, "graveyard");
  state.players[0].landsPlayed = 1;
  assert.deepEqual(permitted(state, 0), [forest.id]);
  assert.ok(isPlayable(state, 0, forest.id));
  assert.ok(!isPlayable(state, 0, bear.id));
  assert.ok(chooseLand(viewFor(state, 0), 0, 0));
  must(state, 0, { type: "phase", card: source.id, out: true });
  assert.equal(landRules(state, 0).drops, 1);
  assert.deepEqual(permitted(state, 0), []);
});

test("generic reductions count the spell, current board, counters and first spell even when countered", () => {
  const state = table("duel");
  const act = put(state, 0, card({ name: "Blasphemous Act", cost: "{8}{R}", type: "Sorcery", text: "This spell costs {1} less to cast for each creature on the battlefield.\nBlasphemous Act deals 13 damage to each creature." }), "hand");
  const animar = put(state, 0, card({ name: "Animar, Soul of Elements", type: "Legendary Creature — Elemental", text: "Creature spells you cast cost {1} less to cast for each +1/+1 counter on Animar.", pt: "1/1" }), "battlefield", { counters: { "+1/+1": 1 } });
  put(state, 1, C.bear);
  assert.equal(castCost(state, act)?.generic, 6);
  put(state, 0, card({ name: "Shadow in the Warp", type: "Enchantment", text: "The first creature spell you cast each turn costs {2} less to cast." }));
  const wurm = put(state, 0, C.wurm, "hand");
  assert.equal(castCost(state, wurm)?.generic, 1);
  must(state, 0, { type: "cast", card: put(state, 0, C.bear, "hand").id, free: true });
  must(state, 0, { type: "counterItem", item: state.stack[0].id });
  assert.equal(castCost(state, wurm)?.generic, 3);
  animar.counters = { "+1/+1": 6 };
  assert.equal(castCost(state, wurm)?.pips.length, 2);
  assert.equal(castCost(state, wurm)?.generic, 0);
  assert.equal(readDiscount("~ costs {1} less to cast for each card type among cards in your graveyard."), null);
  assert.equal(readDiscount("creature spells you cast cost {1} less to cast during combat."), null);
});

test("affinity and power reductions respect control and phased out cards", () => {
  const state = table("duel");
  const hand = (text: string) => put(state, 0, card({ name: "Test " + text.length, type: "Creature", cost: "{10}{G}", text }), "hand");
  const affinity = hand("Affinity for artifacts");
  const big = hand("This spell costs {X} less to cast, where X is the total power of creatures you control.");
  put(state, 0, C.solRing);
  put(state, 0, C.bear);
  put(state, 0, C.wurm, "battlefield", { phasedOut: true });
  put(state, 1, C.wurm);
  assert.equal(castCost(state, affinity)?.generic, 9);
  assert.equal(castCost(state, big)?.generic, 8);
});

test("casting triggers before resolution, including prowess, but a restricted event stays manual", () => {
  const state = table("duel");
  const animar = put(state, 0, card({ name: "Animar, Soul of Elements", type: "Creature", text: "Whenever you cast a creature spell, put a +1/+1 counter on Animar.", pt: "1/1" }));
  const monk = put(state, 0, card({ name: "Monastery Swiftspear", type: "Creature — Human Monk", text: "Haste\nProwess", pt: "1/2" }));
  put(state, 0, card({ name: "Watcher", type: "Enchantment", text: "Whenever you cast your second spell each turn, draw a card." }));
  const hand = state.players[0].hand.length;
  must(state, 0, { type: "cast", card: put(state, 0, C.bear, "hand").id, free: true });
  assert.equal(animar.counters["+1/+1"], 1);
  assert.equal(monk.pumpP, 0);
  must(state, 0, { type: "cast", card: put(state, 0, C.bolt, "hand").id, free: true });
  assert.equal(monk.pumpP, 1);
  assert.equal(state.players[0].hand.length, hand);
  assert.equal(state.waiting, undefined);
});

test("landfall, token arrivals, deaths, leaving play and leaving a graveyard are different events", () => {
  const state = table("duel", { rules: { consent: "trust" } });
  const watch = (name: string, text: string) => put(state, 0, card({ name, type: "Enchantment", text }));
  watch("Retreat", "Landfall — Whenever a land you control enters, you gain 1 life.");
  watch("Impact Tremors", "Whenever a creature you control enters, this enchantment deals 1 damage to each opponent.");
  watch("Zulaport Cutthroat", "Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.");
  watch("Teval", "Whenever one or more cards leave your graveyard, create a 2/2 black Zombie Druid creature token.");
  const leaves = watch("Oblivion", "When this enchantment leaves the battlefield, draw a card.");
  must(state, 0, { type: "playLand", card: put(state, 0, C.forest, "hand").id });
  assert.equal(state.players[0].life, 21);
  const bear = put(state, 0, C.bear);
  const hand = state.players[0].hand.length;
  must(state, 0, { type: "move", cards: [leaves.id], to: "exile" });
  assert.equal(state.players[0].hand.length, hand + 1);
  assert.equal(state.players[1].life, 20);
  must(state, 0, { type: "move", cards: [bear.id], to: "graveyard" });
  assert.equal(state.players[1].life, 19);
  const other = put(state, 0, C.wurm, "graveyard");
  must(state, 0, { type: "move", cards: [bear.id, other.id], to: "hand" });
  assert.equal(state.players[1].life, 18);
  assert.equal(Object.values(state.cards).filter((c) => c.isToken).length, 1);
  assert.equal(state.waiting, undefined);
});

test("a removed permanent's controller gets the compensation, even if they borrowed it", () => {
  const state = table("duel");
  const bear = put(state, 0, C.bear);
  must(state, 0, { type: "giveControl", card: bear.id, to: 1 });
  const within = put(state, 0, card({ name: "Beast Within", type: "Instant", text: "Destroy target permanent. Its controller creates a 3/3 green Beast creature token." }), "hand");
  must(state, 0, { type: "cast", card: within.id, targets: [{ kind: "card", id: bear.id }], free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(bear.zone, "graveyard");
  const beast = state.cards[state.players[1].battlefield[0]];
  assert.equal(beast.owner, 1);
  assert.equal(state.defs[beast.defId].faces[0].power, "3");
  assert.equal(parseEffects("its owner creates a treasure token.").modes[0].effects.length, 0);
});

test("a counterspell pays the spell's controller only while the target is legal", () => {
  for (const spell of [C.bolt, C.bear]) {
    const state = table("duel");
    must(state, 1, { type: "cast", card: put(state, 1, spell, "hand").id, free: true });
    const offer = put(state, 0, card({ name: "An Offer You Can't Refuse", type: "Instant", text: "Counter target noncreature spell. Its controller creates two Treasure tokens." }), "hand");
    must(state, 0, { type: "cast", card: offer.id, free: true, targets: [{ kind: "stack", id: state.stack[0].id }] });
    must(state, 0, { type: "resolve", item: state.stack[1].id });
    assert.equal(state.stack.length, spell === C.bolt ? 0 : 1);
    assert.equal(state.players[1].battlefield.length, spell === C.bolt ? 2 : 0);
  }
});

test("a fixed pump grants its keyword to the same target and both wear off", () => {
  const state = table("duel");
  const bear = put(state, 1, C.bear);
  const spell = put(state, 0, card({ name: "Selesnya Charm", type: "Instant", text: "Target creature gets +2/+2 and gains trample until end of turn." }), "hand");
  must(state, 0, { type: "cast", card: spell.id, free: true, targets: [{ kind: "card", id: bear.id }] });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.deepEqual([bear.pumpP, bear.pumpT, bear.gains], [2, 2, ["trample"]]);
  must(state, 0, { type: "endTurn" });
  assert.deepEqual([bear.pumpP, bear.pumpT, bear.gains], [0, 0, undefined]);
});

test("tokens, damage and pumps use the count as they resolve, unknown quantities stay unknown", () => {
  const state = table("duel");
  const play = (name: string, text: string, type = "Sorcery") => {
    must(state, 0, { type: "cast", card: put(state, 0, card({ name, type, text }), "hand").id, free: true });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    return state.resolved?.applied;
  };
  put(state, 0, C.forest);
  put(state, 0, C.swamp);
  assert.ok(play("Avenger of Zendikar", "When this creature enters, create a 0/1 green Plant creature token for each land you control.", "Creature — Elemental"));
  const plants = Object.values(state.cards).filter((c) => c.isToken);
  assert.equal(plants.length, 2);
  assert.ok(play("Craterhoof Behemoth", "When this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.", "Creature — Beast"));
  assert.deepEqual([plants[0].pumpP, plants[1].gains], [4, ["trample"]]);
  assert.ok(play("Mutilate", "All creatures get -1/-1 until end of turn for each Swamp you control."));
  assert.equal(plants[0].pumpT, 3);
  assert.ok(play("Chain Reaction", "Chain Reaction deals X damage to each creature, where X is the number of creatures on the battlefield."));
  assert.equal(plants[0].damage, 4);
  assert.ok(!play("Unknown", "Create X Treasure tokens, where X is the number of creatures that died this turn."));
  assert.equal(Object.values(state.cards).filter((c) => c.isToken).length, 2);
});

test("mill before asking which land returns tapped, with no choice from the wrong zone", () => {
  const state = table("duel");
  const text = "Whenever Teval attacks, mill three cards. Then you may return a land card from your graveyard to the battlefield tapped.";
  const source = put(state, 0, card({ name: "Teval, the Balanced Scale", type: "Creature — Dragon", text }));
  const land = put(state, 0, C.forest, "graveyard");
  const bear = put(state, 0, C.bear, "graveyard");
  const before = state.players[0].library.length;
  must(state, 0, { type: "activate", card: source.id, text, free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  const choice = state.waiting![0];
  assert.equal(state.players[0].library.length, before - 3);
  assert.equal(choice.how, "regrow");
  assert.ok(!choicesFor(state, choice).includes(bear.id));
  must(state, 0, { type: "answerTrigger", id: choice.id, targets: [{ kind: "card", id: land.id }] });
  assert.deepEqual([land.zone, land.tapped], ["battlefield", true]);
  assert.equal(specialText("mill three cards. then you may return a land card from among them to the battlefield tapped."), null);
});

test("graveyard search uses the requested filter and destination, not a conditional instruction", () => {
  const [search] = parseEffects("search your library for up to three creature cards, put them into your graveyard, then shuffle.").modes[0].effects;
  assert.ok(search.kind === "search");
  assert.deepEqual([search.n, search.to, search.what.anyOf], [3, "graveyard", [["creature"]]]);
  assert.ok(!parseEffects("search your library for a card, put that card into your graveyard unless you pay {1}, then shuffle.").modes[0].effects.some((e) => e.kind === "search"));
});

test("Stock Up lets only the bot see five, takes two and puts the rest on the bottom", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  const spell = put(state, 0, card({ name: "Stock Up", type: "Sorcery", text: "Look at the top five cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order." }), "hand");
  const { library, hand } = state.players[0];
  const seen = library.slice(0, 5);
  const sixth = library[5];
  const before = hand.length;
  must(state, 0, { type: "cast", card: spell.id, free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
  assert.deepEqual(viewFor(state, 0).players[0].library, seen);
  assert.equal(viewFor(state, 1).players[0].library, null);
  must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
  assert.equal(hand.length, before + 1);
  assert.equal(library[0], sixth);
  assert.ok(!parseEffects("look at the top five cards of your library. put two of them into your hand and the rest into exile.").modes[0].effects.length);
});

test("a bot carries out both parts of a targeted pump without an empty grant", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  const bear = put(state, 0, C.bear);
  const spell = put(state, 0, card({ name: "Blossoming Defense", type: "Instant", text: "Target creature you control gets +2/+2 and gains hexproof until end of turn." }), "hand");
  must(state, 0, { type: "cast", card: spell.id, free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  for (const type of ["pump", "grant"]) {
    const step = resolvedStep(viewFor(state, 0), 0)!;
    assert.equal(step.type, type);
    must(state, 0, step);
  }
  assert.deepEqual([bear.pumpP, bear.gains], [2, ["hexproof"]]);
});

test("kicker changes the cost and legal targets, and the bot only chooses it when payable", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  const target = put(state, 1, C.wurm);
  const spell = put(state, 0, card({ name: "Tear Asunder", cost: "{1}{G}", type: "Instant", text: "Kicker {1}{B} (You may pay an additional {1}{B} as you cast this spell.)\nExile target artifact or enchantment. If this spell was kicked, exile target nonland permanent instead." }), "hand");
  const plan = (capacity: number) => {
    const view = viewFor(state, 0);
    return castPlay(view, 0, view.cards[spell.id], manaSources(view, 0), capacity)?.action;
  };
  put(state, 0, C.forest);
  put(state, 0, C.swamp);
  assert.equal(plan(2), undefined);
  put(state, 0, C.solRing);
  const action = plan(4);
  assert.ok(action?.type === "cast" && action.kicked);
  assert.deepEqual(action.targets, [{ kind: "card", id: target.id }]);
  must(state, 0, action);
  assert.equal(state.stack[0].kicked, true);
  assert.ok(state.players[0].battlefield.every((id) => state.cards[id].tapped));
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
  assert.equal(target.zone, "exile");
});

test("a spell with a single fixed kicker uses only the chosen damage, leaving variable and multiple costs manual", () => {
  for (const kicked of [true, false]) {
    const state = table("duel");
    const text = "Burst Lightning deals 2 damage to any target. If this spell was kicked, it deals 4 damage instead.";
    const burst = (cost: string) => card({ name: "Burst Lightning", type: "Instant", cost: "{R}", text: cost + "\n" + text });
    const spell = put(state, 0, burst("Kicker {4}"), "hand");
    for (let i = 0; i < 5; i++) put(state, 0, C.mountain);
    must(state, 0, { type: "cast", card: spell.id, kicked, targets: [{ kind: "seat", seat: 1 }] });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    assert.equal(state.players[1].life, kicked ? 16 : 18);
    for (const cost of ["Kicker {X}", "Multikicker {2}", "Kicker {1} and/or {2}"]) assert.equal(kicker(burst(cost).faces[0]), null);
  }
});

test("the cast trigger searches before the spell resolves, and kicking adds a separate trigger", () => {
  const state = table("duel");
  const spell = put(state, 0, card({ name: "Sowing Mycospawn", type: "Creature — Eldrazi Drone", cost: "{3}{G}", text: "Devoid\nKicker {1}{C}\nWhen you cast this spell, search your library for a land card, put it onto the battlefield, then shuffle.\nWhen you cast this spell, if it was kicked, exile target land." }), "hand");
  const land = put(state, 1, C.island);
  put(state, 0, C.solRing);
  for (let i = 0; i < 4; i++) put(state, 0, C.forest);
  must(state, 0, { type: "cast", card: spell.id, kicked: true });
  const [search, exile] = state.waiting!;
  assert.equal(search.how, "seek");
  must(state, 0, { type: "search", open: true });
  assert.equal(viewFor(state, 1).players[0].library, null);
  const [picked] = choicesFor(state, search);
  must(state, 0, { type: "answerTrigger", id: search.id, targets: [{ kind: "card", id: picked }] });
  assert.equal(state.cards[picked].zone, "battlefield");
  assert.equal(state.searching, null);
  must(state, 0, { type: "answerTrigger", id: exile.id, targets: [{ kind: "card", id: land.id }] });
  assert.equal(land.zone, "exile");
  assert.equal(spell.zone, "stack");
});

test("cycling pays and discards before the draw, while typecycling never draws", () => {
  const state = table("duel");
  const land = put(state, 0, card({ name: "Tranquil Thicket", type: "Land", text: "This land enters tapped.\n{T}: Add {G}.\nCycling {G} ({G}, Discard this card: Draw a card.)" }), "hand");
  for (let i = 0; i < 5; i++) put(state, 0, C.forest);
  const view = viewFor(state, 0);
  const action = activation(view, 0, manaSources(view, 0));
  assert.ok(action?.type === "activate" && action.card === land.id);
  const before = state.players[0].hand.length;
  must(state, 0, action);
  assert.equal(land.zone, "graveyard");
  assert.equal(state.players[0].hand.length, before - 1);
  assert.equal(state.players[0].battlefield.filter((id) => state.cards[id].tapped).length, 1);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(state.players[0].hand.length, before);
  assert.notEqual(abilityEffect("Basic landcycling {1}"), "draw a card.");
  assert.notEqual(abilityEffect("Cycling—Pay 2 life."), "draw a card.");
});

test("the chosen type applies to its banner's anthem and cast trigger, and resets on leaving", () => {
  const state = table("duel");
  const goblin = put(state, 0, C.goblin);
  const bear = put(state, 0, C.bear);
  const banner = put(state, 0, card({ name: "Vanquisher's Banner", type: "Artifact", text: "As this artifact enters, choose a creature type.\nCreatures you control of the chosen type get +1/+1.\nWhenever you cast a creature spell of the chosen type, draw a card." }), "hand");
  must(state, 0, { type: "cast", card: banner.id, free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(state.waiting![0].how, "creatureType");
  assert.equal(effectivePT(state, goblin)?.power, 2);
  must(state, 0, { type: "answerTrigger", id: state.waiting![0].id, creatureType: "Goblin" });
  assert.equal(effectivePT(state, goblin)?.power, 3);
  assert.equal(effectivePT(state, bear)?.power, 2);
  const before = state.players[0].hand.length;
  for (const creature of [C.bear, C.goblin]) must(state, 0, { type: "cast", card: put(state, 0, creature, "hand").id, free: true });
  assert.equal(state.players[0].hand.length, before + 1);
  must(state, 0, { type: "move", cards: [banner.id], to: "hand" });
  assert.equal(banner.chosenType, undefined);
  assert.equal(effectivePT(state, goblin)?.power, 2);
});

test("the bot picks a visible type and a global discount also applies to opponents", () => {
  const state = table("duel");
  for (let i = 0; i < 8; i++) put(state, 0, C.bear);
  const source = put(state, 0, card({ name: "Urza's Incubator", type: "Artifact", text: "As this artifact enters, choose a creature type.\nCreature spells of the chosen type cost {2} less to cast." }), "hand");
  must(state, 0, { type: "cast", card: source.id, free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  must(state, 0, chooseAction(viewFor(state, 0), 0, () => 0)!);
  assert.equal(source.chosenType, "bear");
  assert.equal(castCost(state, put(state, 1, C.bear, "hand"))?.generic, 0);
  assert.equal(castCost(state, put(state, 0, C.goblin, "hand"))?.generic, 1);
  assert.equal(readDiscount("spells of the chosen type you cast cost {w}{u}{b}{r}{g} less to cast."), null);
});

test("a bounce land returns itself alone, otherwise its controller chooses a land", () => {
  for (const alone of [true, false]) {
    const state = table("duel");
    const text = "This land enters tapped.\nWhen this land enters, return a land you control to its owner's hand.\n{T}: Add {G}{U}.";
    const land = put(state, 0, card({ name: "Simic Growth Chamber", type: "Land", text }), "hand");
    const forest = put(state, alone ? 1 : 0, C.forest);
    must(state, 0, { type: "playLand", card: land.id });
    if (alone) {
      assert.equal(land.zone, "hand");
      assert.equal(state.waiting, undefined);
    } else {
      const item = state.waiting![0];
      assert.deepEqual(choicesFor(state, item), [forest.id, land.id]);
      must(state, 0, { type: "answerTrigger", id: item.id, targets: [{ kind: "card", id: forest.id }] });
      assert.equal(forest.zone, "hand");
      assert.equal(land.tapped, true);
    }
    const other = put(state, 0, card({ name: "Other", type: "Land", text: text.replace("return a land", "you may return a land") }), "hand");
    must(state, 0, { type: "move", cards: [other.id], to: "battlefield" });
    assert.equal(state.waiting, undefined);
  }
});

test("a permanent with a fixed kicker creates tokens only when kicked", () => {
  for (const kicked of [true, false]) {
    const state = table("duel");
    const spell = put(state, 0, card({ name: "Josu Vess, Lich Knight", type: "Legendary Creature — Zombie Knight", cost: "{2}{B}{B}", pt: "4/5", text: "Kicker {5}{B}\nMenace\nWhen Josu Vess enters, if he was kicked, create eight 2/2 black Zombie Knight creature tokens with menace." }), "hand");
    must(state, 0, { type: "mana", color: "B", delta: 10 });
    must(state, 0, { type: "cast", card: spell.id, kicked });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    assert.equal(state.players[0].battlefield.length, kicked ? 9 : 1);
  }
});

test("the bot puts the creature it can reanimate into the graveyard and shuffles", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  const spell = put(state, 0, card({ name: "Entomb", type: "Instant", text: "Search your library for a card, put that card into your graveyard, then shuffle." }), "hand");
  const big = put(state, 0, C.wurm, "library");
  must(state, 0, { type: "cast", card: spell.id, free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  for (const type of ["search", "move", "shuffle"]) {
    const action = resolvedStep(viewFor(state, 0), 0)!;
    assert.equal(action.type, type);
    must(state, 0, action);
  }
  assert.equal(big.zone, "graveyard");
  assert.equal(state.searching, null);
  assert.equal(viewFor(state, 1).players[0].library, null);
});

test("creatures that leave together see each other die", () => {
  const state = table();
  const artist = put(state, 0, card({ name: "Blood Artist", type: "Creature — Vampire", pt: "0/1", text: "Whenever this creature or another creature dies, each opponent loses 1 life and you gain 1 life." }));
  const others = [put(state, 0, C.bear), put(state, 0, C.bear)];
  must(state, 0, { type: "move", cards: [artist, ...others].map(({ id }) => id), to: "graveyard" });
  assert.equal(state.players[1].life, 17);
});

test("a trigger about that card remembers the card", () => {
  const state = table();
  put(state, 0, card({ name: "Keeper", type: "Enchantment", text: "Whenever a creature you control dies, you may put that card on the bottom of its owner's library." }));
  const bear = put(state, 0, C.bear);
  must(state, 0, { type: "move", cards: [bear.id], to: "graveyard" });
  assert.equal(state.waiting?.[0].subject, bear.id);
});

test("a dead token still asks for its target", () => {
  const state = table();
  const token = put(state, 0, card({ name: "Mite", type: "Creature — Mite", pt: "1/1", text: "When this creature dies, destroy target creature." }));
  token.isToken = true;
  const bear = put(state, 1, C.bear);
  must(state, 0, { type: "move", cards: [token.id], to: "graveyard" });
  must(state, 0, { type: "answerTrigger", id: state.waiting![0].id, targets: [{ kind: "card", id: bear.id }] });
  assert.equal(bear.zone, "graveyard");
});

test("a card put into play still reminds its player about its own arrival", () => {
  const state = table();
  const warden = put(state, 0, card({ name: "Warden", type: "Creature — Elf", pt: "1/1", text: "Whenever this creature or another creature you control enters, you gain 1 life." }), "graveyard");
  must(state, 0, { type: "move", cards: [warden.id], to: "battlefield" });
  assert.equal(triggers(state, "enters", warden.id)[0].tracked, undefined);
  const bear = put(state, 0, C.bear, "graveyard");
  must(state, 0, { type: "move", cards: [bear.id], to: "battlefield" });
  assert.equal(state.players[0].life, 21);
});

test("a bot makes as many tokens as fit when a count passes the limit", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  for (let i = 0; i < 120; i++) put(state, 0, C.goblin);
  put(state, 0, C.mountain);
  const spell = put(state, 0, card({ name: "Swarm", cost: "{R}", type: "Sorcery", text: "Create X 1/1 red Goblin creature tokens, where X is the number of Goblins you control." }), "hand");
  must(state, 0, { type: "cast", card: spell.id });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(playBotStep(state, applyInPlace, () => 0.5)?.refused, 0);
  assert.equal(state.players[0].battlefield.length, 221);
});

test("a quoted token ability ends the sentence before the X check, and only older creatures die", () => {
  for (const x of [3, 5]) for (const kind of ["bot", "human"] as const) {
    const state = table("duel", { kinds: [kind, "human"] });
    const older = put(state, 0, C.elf, "battlefield", { isToken: true });
    const foe = put(state, 1, C.wurm);
    const text = 'You gain X life. Create X 1/1 colorless Mite artifact creature tokens with toxic 1 and "This token can\'t block." If X is 5 or more, destroy all other creatures.';
    const spell = put(state, 0, card({ name: "Wave", type: "Sorcery", text }), "hand");
    must(state, 0, { type: "cast", card: spell.id, free: true, x });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    assert.ok(state.resolved?.applied);
    assert.equal(resolvedStep(viewFor(state, 0), 0), null);
    assert.equal(state.players[0].life, 20 + x);
    assert.equal(foe.zone, x < 5 ? "battlefield" : "graveyard");
    assert.equal(!!state.cards[older.id], x < 5);
    assert.equal(state.players[0].battlefield.filter((id) => id !== older.id).length, x);
  }
});

test("an unknown condition cannot escape through a quoted ability, a comma or a bot step", () => {
  const state = table("duel", { kinds: ["bot", "human"] });
  const foe = put(state, 1, C.wurm);
  const text = 'Create a 1/1 white Spirit creature token with "When this token dies, draw a card." If you won a flip, draw two cards, then destroy all creatures.';
  const spell = put(state, 0, card({ name: "Flip", type: "Sorcery", text }), "hand");
  must(state, 0, { type: "cast", card: spell.id, free: true });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  const before = state.players[0].hand.length;
  for (let i = 0; i < 4; i++) {
    const action = resolvedStep(viewFor(state, 0), 0);
    if (!action) break;
    must(state, 0, action);
  }
  assert.equal(state.players[0].hand.length, before);
  assert.equal(foe.zone, "battlefield");
});
