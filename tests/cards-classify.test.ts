import assert from "node:assert/strict";
import test from "node:test";
import { isLand, primaryType, rolesOf } from "../src/cards/classify.ts";
import { colorsOf, parseManaCost, pips } from "../src/cards/mana.ts";
import { card } from "./cards-helpers.ts";

const EXPECTED: Record<string, string> = {
  "Sol Ring": "Ramp", "Arcane Signet": "Ramp", Cultivate: "Ramp", "Rampant Growth": "Ramp", "Llanowar Elves": "Ramp", "Smothering Tithe": "Ramp", Exploration: "Ramp", "Dark Ritual": "Ramp",
  "Solemn Simulacrum": "Ramp, Card draw", "Thrasios, Triton Hero": "Ramp, Card draw", "Rhystic Study": "Card draw", "Phyrexian Arena": "Card draw", Divination: "Card draw", Skullclamp: "Card draw", "Light Up the Stage": "Card draw", Impulse: "Card draw",
  "Swords to Plowshares": "Removal", "Path to Exile": "Removal", "Beast Within": "Removal", "Lightning Bolt": "Removal, Burn", "Chaos Warp": "Removal", Pacifism: "Removal", "Prey Upon": "Removal", "Diabolic Edict": "Removal", Boomerang: "Removal", Murder: "Removal",
  "Wrath of God": "Board wipe", "Blasphemous Act": "Board wipe", "Cyclonic Rift": "Board wipe, Removal", "Toxic Deluge": "Board wipe", Farewell: "Board wipe, Graveyard hate", Evacuation: "Board wipe",
  Counterspell: "Counterspell", "Demonic Tutor": "Tutor", "Worldly Tutor": "Tutor", "Eternal Witness": "Recursion", Reanimate: "Recursion", "Bala Ged Recovery": "Recursion", "Sun Titan": "Recursion",
  "Heroic Intervention": "Protection", "Teferi's Protection": "Protection", "Swiftfoot Boots": "Protection", "Krenko, Mob Boss": "Token maker", "Avenger of Zendikar": "Token maker",
  "Rest in Peace": "Graveyard hate", "Bojuka Bog": "Graveyard hate", "Gray Merchant of Asphodel": "Burn, Lifegain", "Soul Warden": "Lifegain", "Vampire Nighthawk": "Lifegain",
  "Ashnod's Altar": "Ramp, Sacrifice", "Viscera Seer": "Sacrifice", "Blood Artist": "Sacrifice, Burn, Lifegain", "Village Rites": "Card draw, Sacrifice", "Fire // Ice": "Removal, Card draw, Burn",
  "Grizzly Bears": "", Forest: "", "Command Tower": "", "Evolving Wilds": "", "Craterhoof Behemoth": "",
};

test("roles of real cards", () => {
  for (const [name, roles] of Object.entries(EXPECTED)) assert.equal(rolesOf(card(name)).join(", "), roles, name);
});

test("primary type goes by the front face", () => {
  assert.equal(primaryType(card("Dryad Arbor")), "Land");
  assert.equal(primaryType(card("Baleful Strix")), "Creature");
  assert.equal(primaryType(card("Bala Ged Recovery")), "Sorcery");
  assert.equal(isLand(card("Bala Ged Recovery")), false);
  assert.equal(isLand(card("Command Tower")), true);
});

test("mana costs", () => {
  assert.deepEqual(parseManaCost("{2}{G/W}{X}").map((symbol) => [symbol.text, symbol.kind, symbol.colors.join(""), symbol.value]), [["2", "generic", "", 2], ["G/W", "colored", "WG", 1], ["X", "variable", "", 0]]);
  assert.deepEqual(parseManaCost("{2/W}{G/P}{C}{S}").map((symbol) => [symbol.kind, symbol.value, symbol.phyrexian]), [["colored", 2, false], ["colored", 1, true], ["colorless", 1, false], ["snow", 1, false]]);
  assert.deepEqual(colorsOf("{1}{R} // {1}{U}"), ["U", "R"]);
  assert.deepEqual(pips("{G/W}{G}{C}"), { W: 1, U: 0, B: 0, R: 0, G: 2, C: 1 });
});
