import {
  normalizeCardName,
  type CardCatalog,
  type CardLookupResult,
  type CardPrintingRecord,
  type CardManaRecord,
  type CardRecord,
  type PrintingHint,
  type RoleTag,
} from "./catalog.ts";

type MetaEntry = { mana: CardManaRecord; roles: readonly RoleTag[] };
const m = (manaValue: number, manaSymbols: string[], producedColors: CardManaRecord["producedColors"] = []): CardManaRecord => ({
  manaValue,
  manaSymbols,
  producedColors,
});

/** Curated gameplay-level metadata keyed by gameplayId. Cards absent here land in the Unknown bucket. */
const fixtureMetadata: Readonly<Record<string, MetaEntry>> = {
  "oracle-aesi": { mana: m(5, ["3", "G", "U"]), roles: ["Card draw", "Ramp"] },
  "oracle-arcane-signet": { mana: m(2, ["2"], ["W", "U", "B", "R", "G"]), roles: ["Ramp"] },
  "oracle-bala-ged-recovery": { mana: m(3, ["2", "G"], ["G"]), roles: [] },
  "oracle-black-lotus": { mana: m(0, [], ["W", "U", "B", "R", "G"]), roles: ["Ramp"] },
  "oracle-command-tower": { mana: m(0, [], ["W", "U", "B", "R", "G"]), roles: [] },
  "oracle-counterspell": { mana: m(2, ["U", "U"]), roles: ["Interaction"] },
  "oracle-cultivate": { mana: m(3, ["2", "G"]), roles: ["Ramp"] },
  "oracle-elvish-mystic": { mana: m(1, ["G"], ["G"]), roles: ["Ramp"] },
  "oracle-evolving-wilds": { mana: m(0, [], []), roles: ["Ramp"] },
  "oracle-forest": { mana: m(0, [], ["G"]), roles: [] },
  "oracle-giada": { mana: m(2, ["1", "W"]), roles: [] },
  "oracle-hullbreacher": { mana: m(3, ["2", "U"]), roles: ["Interaction"] },
  "oracle-island": { mana: m(0, [], ["U"]), roles: [] },
  "oracle-krenko": { mana: m(4, ["2", "R", "R"]), roles: ["Win con"] },
  "oracle-lightning-bolt": { mana: m(1, ["R"]), roles: ["Interaction"] },
  "oracle-llanowar-elves": { mana: m(1, ["G"], ["G"]), roles: ["Ramp"] },
  "oracle-llanowar-tribe": { mana: m(3, ["G", "G", "G"], ["G"]), roles: ["Ramp"] },
  "oracle-llanowar-wastes": { mana: m(0, [], ["B", "G"]), roles: [] },
  "oracle-mountain": { mana: m(0, [], ["R"]), roles: [] },
  "oracle-muldrotha": { mana: m(6, ["3", "U", "B", "G"]), roles: ["Card draw"] },
  "oracle-okaun": { mana: m(4, ["2", "R", "R"]), roles: ["Win con"] },
  "oracle-plains": { mana: m(0, [], ["W"]), roles: [] },
  "oracle-rampant-growth": { mana: m(2, ["1", "G"]), roles: ["Ramp"] },
  "oracle-relentless-rats": { mana: m(2, ["1", "B"]), roles: ["Win con"] },
  "oracle-sol-ring": { mana: m(1, ["1"], []), roles: ["Ramp"] },
  "oracle-swamp": { mana: m(0, [], ["B"]), roles: [] },
  "oracle-swords-to-plowshares": { mana: m(1, ["W"]), roles: ["Interaction"] },
  "oracle-thrasios": { mana: m(2, ["G", "U"]), roles: ["Ramp", "Card draw"] },
  "oracle-tymna": { mana: m(3, ["1", "W", "B"]), roles: ["Card draw"] },
  "oracle-wastes": { mana: m(0, [], []), roles: [] },
  "oracle-wilhelt": { mana: m(4, ["2", "U", "B"]), roles: ["Win con"] },
  "oracle-yuriko": { mana: m(3, ["1", "U", "B"]), roles: ["Win con"] },
};

function withMetadata(card: CardRecord): CardRecord {
  const meta = fixtureMetadata[card.gameplayId];
  return meta && !card.mana ? { ...card, mana: meta.mana, roles: meta.roles } : card;
}

export const fixtureCards: readonly CardRecord[] = [
  {
    gameplayId: "oracle-aesi",
    rootOracleId: "oracle-aesi",
    name: "Aesi, Tyrant of Gyre Strait",
    layout: "normal",
    typeLine: "Legendary Creature — Serpent",
    colorIdentity: ["G", "U"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "673c21f8-02b6-4ac4-b2fc-df065b4ac662",
    printings: [
      {
        printingId: "673c21f8-02b6-4ac4-b2fc-df065b4ac662",
        setCode: "dsc",
        collectorNumber: "210",
        label: "DSC #210",
        artist: "Viktor Titov",
        artKey: "aesi",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-arcane-signet",
    rootOracleId: "oracle-arcane-signet",
    name: "Arcane Signet",
    layout: "normal",
    typeLine: "Artifact",
    colorIdentity: [],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "c6b6117c-faab-4bbb-b851-07bd8061ef03",
    printings: [
      {
        printingId: "c6b6117c-faab-4bbb-b851-07bd8061ef03",
        setCode: "frc",
        collectorNumber: "20",
        label: "FRC #20",
        artist: "Josu Solano",
        artKey: "arcane-signet",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-bala-ged-recovery",
    rootOracleId: "oracle-bala-ged-recovery",
    name: "Bala Ged Recovery // Bala Ged Sanctuary",
    aliases: ["Bala Ged Recovery"],
    layout: "modal_dfc",
    typeLine: "Sorcery // Land",
    colorIdentity: ["G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "znr-180",
    printings: [
      {
        printingId: "znr-180",
        setCode: "znr",
        collectorNumber: "180",
        label: "ZNR #180",
        artist: "Jonas De Ro",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-black-lotus",
    rootOracleId: "oracle-black-lotus",
    name: "Black Lotus",
    layout: "normal",
    typeLine: "Artifact",
    colorIdentity: [],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "banned",
    defaultPrintingId: "lea-232",
    printings: [
      {
        printingId: "lea-232",
        setCode: "lea",
        collectorNumber: "232",
        label: "LEA #232",
        artist: "Christopher Rush",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-command-tower",
    rootOracleId: "oracle-command-tower",
    name: "Command Tower",
    layout: "normal",
    typeLine: "Land",
    colorIdentity: [],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "cmm-402",
    printings: [
      {
        printingId: "cmm-402",
        setCode: "cmm",
        collectorNumber: "402",
        label: "CMM #402",
        artist: "Evan Shipard",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-counterspell",
    rootOracleId: "oracle-counterspell",
    name: "Counterspell",
    layout: "normal",
    typeLine: "Instant",
    colorIdentity: ["U"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "4f616706-ec97-4923-bb1e-11a69fbaa1f8",
    printings: [
      {
        printingId: "4f616706-ec97-4923-bb1e-11a69fbaa1f8",
        setCode: "dsc",
        collectorNumber: "114",
        label: "DSC #114",
        artist: "Zack Stella",
        artKey: "counterspell",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-cultivate",
    rootOracleId: "oracle-cultivate",
    name: "Cultivate",
    layout: "normal",
    typeLine: "Sorcery",
    colorIdentity: ["G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "e60deb92-f7dd-4f4e-9036-e47dd586f985",
    printings: [
      {
        printingId: "e60deb92-f7dd-4f4e-9036-e47dd586f985",
        setCode: "msc",
        collectorNumber: "172",
        label: "MSC #172",
        artist: "Darius Zablockis",
        artKey: "cultivate",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-elvish-mystic",
    rootOracleId: "oracle-elvish-mystic",
    name: "Elvish Mystic",
    layout: "normal",
    typeLine: "Creature — Elf Druid",
    colorIdentity: ["G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "08b9a296-3b76-4f8f-9d71-7c9af92bb3b4",
    printings: [
      {
        printingId: "08b9a296-3b76-4f8f-9d71-7c9af92bb3b4",
        setCode: "hoc",
        collectorNumber: "205",
        label: "HOC #205",
        artist: "Iga Oliwiak",
        artKey: "elvish-mystic",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-evolving-wilds",
    rootOracleId: "oracle-evolving-wilds",
    name: "Evolving Wilds",
    layout: "normal",
    typeLine: "Land",
    colorIdentity: [],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "c0318a48-30e4-4ef7-be3d-5e561c5ce428",
    printings: [
      {
        printingId: "c0318a48-30e4-4ef7-be3d-5e561c5ce428",
        setCode: "msc",
        collectorNumber: "240",
        label: "MSC #240",
        artist: "Rytis Sabaliauskas",
        artKey: "evolving-wilds",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-forest",
    rootOracleId: "oracle-forest",
    name: "Forest",
    layout: "normal",
    typeLine: "Basic Land — Forest",
    colorIdentity: ["G"],
    isBasicLand: true,
    allowAnyQuantity: true,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "3279314f-d639-4489-b2ab-3621bb3ca64b",
    printings: [
      {
        printingId: "3279314f-d639-4489-b2ab-3621bb3ca64b",
        setCode: "m21",
        collectorNumber: "272",
        label: "M21 #272 (Woodland)",
        artist: "Volkan Baga",
        artKey: "forest",
        imageAvailability: "available",
      },
      {
        printingId: "aea5c36b-c107-4daf-bedb-507b4cd64724",
        setCode: "neo",
        collectorNumber: "291",
        label: "NEO #291 (Sunlit)",
        artist: "Piotr Dura",
        artKey: "forest-sunlit",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-giada",
    rootOracleId: "oracle-giada",
    name: "Giada, Font of Hope",
    layout: "normal",
    typeLine: "Legendary Creature — Angel",
    colorIdentity: ["W"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "8ae6fc26-cfad-4da8-98d9-49c27c24d293",
    printings: [
      {
        printingId: "8ae6fc26-cfad-4da8-98d9-49c27c24d293",
        setCode: "fdn",
        collectorNumber: "141",
        label: "FDN #141",
        artist: "Kai Carpenter",
        artKey: "giada",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-hullbreacher",
    rootOracleId: "oracle-hullbreacher",
    name: "Hullbreacher",
    layout: "normal",
    typeLine: "Creature — Merfolk Pirate",
    colorIdentity: ["U"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "banned",
    defaultPrintingId: "cmr-74",
    printings: [
      {
        printingId: "cmr-74",
        setCode: "cmr",
        collectorNumber: "74",
        label: "CMR #74",
        artist: "Svetlin Velinov",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-island",
    rootOracleId: "oracle-island",
    name: "Island",
    layout: "normal",
    typeLine: "Basic Land — Island",
    colorIdentity: ["U"],
    isBasicLand: true,
    allowAnyQuantity: true,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "1335d293-3dd2-4f13-bd2c-22181f4528ee",
    printings: [
      {
        printingId: "1335d293-3dd2-4f13-bd2c-22181f4528ee",
        setCode: "mdd",
        collectorNumber: "294",
        label: "MDD #294",
        artist: "Eren Arik",
        artKey: "island",
        imageAvailability: "available",
      },
      {
        printingId: "island-neo-285",
        setCode: "neo",
        collectorNumber: "285",
        label: "NEO #285",
        artist: "Piotr Dura",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-krenko",
    rootOracleId: "oracle-krenko",
    name: "Krenko, Mob Boss",
    layout: "normal",
    typeLine: "Legendary Creature — Goblin Warrior",
    colorIdentity: ["R"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "824b2d73-2151-4e5e-9f05-8f63e2bdcaa9",
    printings: [
      {
        printingId: "824b2d73-2151-4e5e-9f05-8f63e2bdcaa9",
        setCode: "fdn",
        collectorNumber: "204",
        label: "FDN #204",
        artist: "Lie Setiawan",
        artKey: "krenko",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-lightning-bolt",
    rootOracleId: "oracle-lightning-bolt",
    name: "Lightning Bolt",
    layout: "normal",
    typeLine: "Instant",
    colorIdentity: ["R"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "clb-187",
    printings: [
      {
        printingId: "clb-187",
        setCode: "clb",
        collectorNumber: "187",
        label: "CLB #187",
        artist: "Christopher Moeller",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-llanowar-elves",
    rootOracleId: "oracle-llanowar-elves",
    name: "Llanowar Elves",
    layout: "normal",
    typeLine: "Creature — Elf Druid",
    colorIdentity: ["G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "6a0b230b-d391-4998-a3f7-7b158a0ec2cd",
    printings: [
      {
        printingId: "6a0b230b-d391-4998-a3f7-7b158a0ec2cd",
        setCode: "fdn",
        collectorNumber: "227",
        label: "FDN #227",
        artist: "Kev Walker",
        artKey: "llanowar-elves",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-llanowar-tribe",
    rootOracleId: "oracle-llanowar-tribe",
    name: "Llanowar Tribe",
    layout: "normal",
    typeLine: "Creature — Elf Druid",
    colorIdentity: ["G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "mh1-170",
    printings: [
      {
        printingId: "mh1-170",
        setCode: "mh1",
        collectorNumber: "170",
        label: "MH1 #170",
        artist: "Antonio Jose Manzanedo",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-llanowar-wastes",
    rootOracleId: "oracle-llanowar-wastes",
    name: "Llanowar Wastes",
    layout: "normal",
    typeLine: "Land",
    colorIdentity: ["B", "G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "bro-264",
    printings: [
      {
        printingId: "bro-264",
        setCode: "bro",
        collectorNumber: "264",
        label: "BRO #264",
        artist: "Rob Alexander",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-mountain",
    rootOracleId: "oracle-mountain",
    name: "Mountain",
    layout: "normal",
    typeLine: "Basic Land — Mountain",
    colorIdentity: ["R"],
    isBasicLand: true,
    allowAnyQuantity: true,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "fdn-278",
    printings: [
      {
        printingId: "fdn-278",
        setCode: "fdn",
        collectorNumber: "278",
        label: "FDN #278",
        artist: "John Avon",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-muldrotha",
    rootOracleId: "oracle-muldrotha",
    name: "Muldrotha, the Gravetide",
    layout: "normal",
    typeLine: "Legendary Creature — Elemental Avatar",
    colorIdentity: ["U", "B", "G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "705b4d97-2f50-47f7-9053-d748f4337553",
    printings: [
      {
        printingId: "705b4d97-2f50-47f7-9053-d748f4337553",
        setCode: "ecc",
        collectorNumber: "128",
        label: "ECC #128",
        artist: "Jason Rainville",
        artKey: "muldrotha",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-okaun",
    rootOracleId: "oracle-okaun",
    name: "Okaun, Eye of Chaos",
    layout: "normal",
    typeLine: "Legendary Creature — Cyclops Berserker",
    colorIdentity: ["R"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "bbd-6",
    printings: [
      {
        printingId: "bbd-6",
        setCode: "bbd",
        collectorNumber: "6",
        label: "BBD #6",
        artist: "Alexis Ziritt",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-plains",
    rootOracleId: "oracle-plains",
    name: "Plains",
    layout: "normal",
    typeLine: "Basic Land — Plains",
    colorIdentity: ["W"],
    isBasicLand: true,
    allowAnyQuantity: true,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "fdn-272",
    printings: [
      {
        printingId: "fdn-272",
        setCode: "fdn",
        collectorNumber: "272",
        label: "FDN #272",
        artist: "Alayna Danner",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-rampant-growth",
    rootOracleId: "oracle-rampant-growth",
    name: "Rampant Growth",
    layout: "normal",
    typeLine: "Sorcery",
    colorIdentity: ["G"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "b7c47024-5e08-4b17-b41a-7647f8b814b9",
    printings: [
      {
        printingId: "b7c47024-5e08-4b17-b41a-7647f8b814b9",
        setCode: "tdc",
        collectorNumber: "265",
        label: "TDC #265",
        artist: "Steven Belledin",
        artKey: "rampant-growth",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-relentless-rats",
    rootOracleId: "oracle-relentless-rats",
    name: "Relentless Rats",
    layout: "normal",
    typeLine: "Creature — Rat",
    colorIdentity: ["B"],
    isBasicLand: false,
    allowAnyQuantity: true,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "a25-105",
    printings: [
      {
        printingId: "a25-105",
        setCode: "a25",
        collectorNumber: "105",
        label: "A25 #105",
        artist: "Thomas M. Baxa",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-sol-ring",
    rootOracleId: "oracle-sol-ring",
    name: "Sol Ring",
    layout: "normal",
    typeLine: "Artifact",
    colorIdentity: [],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "8ee443cc-e17a-493b-9c93-1f9e141a30e4",
    printings: [
      {
        printingId: "8ee443cc-e17a-493b-9c93-1f9e141a30e4",
        setCode: "frc",
        collectorNumber: "21",
        label: "FRC #21",
        artist: "Titus Lunter",
        artKey: "sol-ring",
        imageAvailability: "available",
      },
      {
        printingId: "sol-ring-cmm-410",
        setCode: "cmm",
        collectorNumber: "410",
        label: "CMM #410",
        artist: "Mark Tedin",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-swamp",
    rootOracleId: "oracle-swamp",
    name: "Swamp",
    layout: "normal",
    typeLine: "Basic Land — Swamp",
    colorIdentity: ["B"],
    isBasicLand: true,
    allowAnyQuantity: true,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "fdn-276",
    printings: [
      {
        printingId: "fdn-276",
        setCode: "fdn",
        collectorNumber: "276",
        label: "FDN #276",
        artist: "Adam Paquette",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-swords-to-plowshares",
    rootOracleId: "oracle-swords-to-plowshares",
    name: "Swords to Plowshares",
    layout: "normal",
    typeLine: "Instant",
    colorIdentity: ["W"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "cmm-67",
    printings: [
      {
        printingId: "cmm-67",
        setCode: "cmm",
        collectorNumber: "67",
        label: "CMM #67",
        artist: "Terese Nielsen",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-thrasios",
    rootOracleId: "oracle-thrasios",
    name: "Thrasios, Triton Hero",
    layout: "normal",
    typeLine: "Legendary Creature — Merfolk Wizard",
    colorIdentity: ["G", "U"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "21e27b91-c7f1-4709-aa0d-8b5d81b22a0a",
    printings: [
      {
        printingId: "21e27b91-c7f1-4709-aa0d-8b5d81b22a0a",
        setCode: "c16",
        collectorNumber: "46",
        label: "C16 #46",
        artist: "Josu Hernaiz",
        artKey: "thrasios",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-tymna",
    rootOracleId: "oracle-tymna",
    name: "Tymna the Weaver",
    layout: "normal",
    typeLine: "Legendary Creature — Human Cleric",
    colorIdentity: ["W", "B"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "bc7cbe9b-324e-42b8-94e2-36e91cb32163",
    printings: [
      {
        printingId: "bc7cbe9b-324e-42b8-94e2-36e91cb32163",
        setCode: "c16",
        collectorNumber: "48",
        label: "C16 #48",
        artist: "Winona Nelson",
        artKey: "tymna",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-wastes",
    rootOracleId: "oracle-wastes",
    name: "Wastes",
    layout: "normal",
    typeLine: "Basic Land",
    colorIdentity: [],
    isBasicLand: true,
    allowAnyQuantity: true,
    canBeCommander: false,
    commanderLegality: "legal",
    defaultPrintingId: "ogw-183",
    printings: [
      {
        printingId: "ogw-183",
        setCode: "ogw",
        collectorNumber: "183",
        label: "OGW #183",
        artist: "Raymond Swanland",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
  {
    gameplayId: "oracle-wilhelt",
    rootOracleId: "oracle-wilhelt",
    name: "Wilhelt, the Rotcleaver",
    layout: "normal",
    typeLine: "Legendary Creature — Zombie Warrior",
    colorIdentity: ["U", "B"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "2501a911-d072-436d-ae3b-a5164e3b30aa",
    printings: [
      {
        printingId: "2501a911-d072-436d-ae3b-a5164e3b30aa",
        setCode: "mic",
        collectorNumber: "2",
        label: "MIC #2",
        artist: "Chris Rallis",
        artKey: "wilhelt",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "oracle-yuriko",
    rootOracleId: "oracle-yuriko",
    name: "Yuriko, the Tiger's Shadow",
    layout: "normal",
    typeLine: "Legendary Creature — Human Ninja",
    colorIdentity: ["U", "B"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "fe9be3e0-076c-4703-9750-2a6b0a178bc9",
    printings: [
      {
        printingId: "fe9be3e0-076c-4703-9750-2a6b0a178bc9",
        setCode: "cmm",
        collectorNumber: "364",
        label: "CMM #364",
        artist: "Yongjae Choi",
        artKey: "yuriko",
        imageAvailability: "available",
      },
    ],
  },
  {
    gameplayId: "faces:oracle-face-zndrsplt-a+oracle-face-zndrsplt-b",
    rootOracleId: null,
    faceOracleIds: ["oracle-face-zndrsplt-a", "oracle-face-zndrsplt-b"],
    name: "Zndrsplt, Eye of Wisdom // Zndrsplt, Eye of Wisdom",
    aliases: ["Zndrsplt, Eye of Wisdom"],
    layout: "reversible_card",
    typeLine: "Legendary Creature — Homunculus",
    colorIdentity: ["U"],
    isBasicLand: false,
    allowAnyQuantity: false,
    canBeCommander: true,
    commanderLegality: "legal",
    defaultPrintingId: "sld-379",
    printings: [
      {
        printingId: "sld-379",
        setCode: "sld",
        collectorNumber: "379",
        label: "SLD #379",
        artist: "Alexis Ziritt",
        artKey: null,
        imageAvailability: "missing",
      },
    ],
  },
];

/** Creates an offline deterministic CardCatalog backed by local fixture cards. */
export function createFixtureCatalog(inputCards: readonly CardRecord[] = fixtureCards): CardCatalog {
  const cards = inputCards.map(withMetadata);
  const byId = new Map(cards.map((card) => [card.gameplayId, card]));
  const searchableNames = (card: CardRecord): string[] =>
    [card.name, ...(card.aliases ?? [])].map(normalizeCardName);

  function getCardOrThrow(gameplayId: string): CardRecord {
    const card = byId.get(gameplayId);
    if (!card) throw new Error(`Unknown card gameplayId "${gameplayId}".`);
    return card;
  }

  function getDefaultPrinting(gameplayId: string): CardPrintingRecord {
    const card = getCardOrThrow(gameplayId);
    return card.printings.find((printing) => printing.printingId === card.defaultPrintingId) ?? card.printings[0];
  }

  return {
    lookupByName(query: string): CardLookupResult {
      const normalized = normalizeCardName(query);
      if (!normalized) return { status: "unknown" };

      const exact = cards.filter((card) => searchableNames(card).includes(normalized));
      if (exact.length === 1) return { status: "exact", card: exact[0] };
      if (exact.length > 1) return { status: "ambiguous", candidates: exact };

      const partial = cards.filter((card) =>
        searchableNames(card).some((name) => name.includes(normalized)),
      );
      if (partial.length > 0) return { status: "ambiguous", candidates: partial };

      return { status: "unknown" };
    },

    search(query: string, limit = 12): readonly CardRecord[] {
      const normalized = normalizeCardName(query);
      if (!normalized) return cards.slice(0, limit);
      const startsWith: CardRecord[] = [];
      const contains: CardRecord[] = [];
      for (const card of cards) {
        const names = searchableNames(card);
        if (names.some((name) => name.startsWith(normalized))) startsWith.push(card);
        else if (
          names.some((name) => name.includes(normalized)) ||
          card.typeLine.toLowerCase().includes(normalized)
        ) {
          contains.push(card);
        }
      }
      return [...startsWith, ...contains].slice(0, limit);
    },

    getByGameplayId(gameplayId: string): CardRecord | undefined {
      return byId.get(gameplayId);
    },

    getDefaultPrinting,

    resolvePrinting(gameplayId: string, hint?: PrintingHint): CardPrintingRecord {
      const card = getCardOrThrow(gameplayId);
      if (hint?.printingId) {
        const byPrintingId = card.printings.find((printing) => printing.printingId === hint.printingId);
        if (byPrintingId) return byPrintingId;
      }
      if (hint?.setCode) {
        const setLower = hint.setCode.trim().toLowerCase();
        const inSet = card.printings.filter((printing) => printing.setCode.toLowerCase() === setLower);
        if (hint.collectorNumber) {
          const collectorLower = hint.collectorNumber.trim().toLowerCase();
          const exact = inSet.find((printing) => printing.collectorNumber.toLowerCase() === collectorLower);
          if (exact) return exact;
        } else if (inSet.length === 1) {
          return inSet[0];
        }
      }
      return getDefaultPrinting(gameplayId);
    },
  };
}

export const fixtureCatalog = createFixtureCatalog();

/** Alias used by workspace views. */
export const fixtureCardCatalog = fixtureCatalog;
