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

test("roles of staples whose wording is unusual", () => {
  const staples: Record<string, [string, string]> = {
    "Deflecting Swat": ["If you control a commander, you may cast this spell without paying its mana cost.\nYou may choose new targets for target spell or ability.", "Protection"],
    "Propaganda": ["Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.", "Protection"],
    "Ghostly Prison": ["Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.", "Protection"],
    "Silence": ["Your opponents can't cast spells this turn.", "Protection"],
    "Bolt Bend": ["This spell costs {3} less to cast if you control a creature with power 4 or greater.\nChange the target of target spell or ability with a single target.", "Protection"],
    "Land Tax": ["At the beginning of your upkeep, if an opponent controls more lands than you, you may search your library for up to three basic land cards, reveal them, put them into your hand, then shuffle.", "Ramp"],
    "Urza's Incubator": ["As this artifact enters, choose a creature type.\nCreature spells of the chosen type cost {2} less to cast.", "Ramp"],
    "Parallel Lives": ["If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.", "Token maker"],
    "Massacre Wurm": ["When this creature enters, creatures your opponents control get -2/-2 until end of turn.\nWhenever a creature an opponent controls dies, that player loses 2 life.", "Board wipe"],
    "Necropotence": ["Skip your draw step.\nWhenever you discard a card, exile that card from your graveyard.\nPay 1 life: Exile the top card of your library face down. Put that card into your hand at the beginning of your next end step.", "Card draw"],
    "Whispersilk Cloak": ["Equipped creature can't be blocked and has shroud. (It can't be the target of spells or abilities.)\nEquip {2}", "Protection"],
    "Rise of the Dark Realms": ["Put all creature cards from all graveyards onto the battlefield under your control.", "Recursion"],
  };
  for (const [name, [oracleText, role]] of Object.entries(staples)) {
    const base = card("Murder");
    assert.equal(rolesOf({ ...base, name, faces: [{ ...base.faces[0]!, name, oracleText }] })[0], role, name);
  }
});
