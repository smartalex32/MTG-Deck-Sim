import type { FormatId } from "./types.ts";

export interface StarterDeck {
  readonly id: string;
  readonly name: string;
  readonly format: FormatId;
  readonly description: string;
  /** Plain card list: feed it to importDecklist and buildDeck. */
  readonly list: string;
}

/** Ready-made decks that also play well by simply casting creatures and attacking. */
export const STARTER_DECKS: readonly StarterDeck[] = [
  {
    id: "starter-stompy",
    name: "Wild Stampede",
    format: "commander",
    description: "Mono-green. Make mana, play huge creatures, trample over everyone.",
    list: `Commander
1 Goreclaw, Terror of Qal Sisma

Deck
1 Llanowar Elves
1 Elvish Mystic
1 Fyndhorn Elves
1 Arbor Elf
1 Joraga Treespeaker
1 Paradise Druid
1 Sakura-Tribe Elder
1 Wood Elves
1 Ilysian Caryatid
1 Incubation Druid
1 Kalonian Tusker
1 Steel Leaf Champion
1 Leatherback Baloth
1 Surrak and Goreclaw
1 Old-Growth Troll
1 Eternal Witness
1 Reclamation Sage
1 Beast Whisperer
1 Garruk's Packleader
1 Questing Beast
1 Polukranos, World Eater
1 Vorapede
1 Thragtusk
1 Kogla, the Titan Ape
1 Baloth Woodcrasher
1 Verdurous Gearhulk
1 Carnage Tyrant
1 Rampaging Baloths
1 Ghalta, Primal Hunger
1 Gigantosaurus
1 Pelakka Wurm
1 Ohran Frostfang
1 Predator Ooze
1 Woodfall Primus
1 Craterhoof Behemoth
1 Elder Gargaroth
1 Vigor
1 Colossal Dreadmaw
1 Nullhide Ferox
1 Cultivate
1 Kodama's Reach
1 Rampant Growth
1 Harmonize
1 Soul of the Harvest
1 Ravenous Baloth
1 Beast Within
1 Cavalier of Thorns
1 Prey Upon
1 Deadbridge Goliath
1 Stingerfling Spider
1 Overrun
1 Overwhelming Stampede
1 Thrun, the Last Troll
1 Obstinate Baloth
1 Surrak, the Hunt Caller
1 Silklash Spider
1 Rancor
1 Unnatural Growth
1 Sol Ring
1 Arcane Signet
1 Lightning Greaves
1 Swiftfoot Boots
1 Mosswort Bridge
1 Reliquary Tower
35 Forest`,
  },
  {
    id: "starter-goblins",
    name: "Goblin Riot",
    format: "commander",
    description: "Mono-red. Flood the table with goblins and attack before anyone is ready.",
    list: `Commander
1 Krenko, Mob Boss

Deck
1 Goblin Guide
1 Foundry Street Denizen
1 Skirk Prospector
1 Mogg Fanatic
1 Goblin Lackey
1 Mogg Raider
1 Legion Loyalist
1 Goblin Instigator
1 Mogg War Marshal
1 Goblin Piledriver
1 Battle Cry Goblin
1 Goblin Wardriver
1 Ember Hauler
1 Goblin Cratermaker
1 Conspicuous Snoop
1 Krenko, Tin Street Kingpin
1 Goblin Matron
1 Goblin Warchief
1 Goblin Chieftain
1 Goblin King
1 Goblin Rabblemaster
1 Legion Warboss
1 Hobgoblin Bandit Lord
1 Goblin Chainwhirler
1 Goblin Trashmaster
1 Volley Veteran
1 Goblin Ringleader
1 Goblin Heelcutter
1 Pashalik Mons
1 Rundvelt Hordemaster
1 Siege-Gang Commander
1 Beetleback Chief
1 Goblin Goliath
1 Muxus, Goblin Grandee
1 Purphoros, God of the Forge
1 Lightning Bolt
1 Lightning Strike
1 Chaos Warp
1 Abrade
1 Vandalblast
1 Fling
1 Dragon Fodder
1 Krenko's Command
1 Hordeling Outburst
1 Goblin Rally
1 Empty the Warrens
1 Goblin War Strike
1 Trumpet Blast
1 Light Up the Stage
1 Reckless Impulse
1 Goblin Bombardment
1 Impact Tremors
1 Shared Animosity
1 Goblin Oriflamme
1 Hellrider
1 Sol Ring
1 Ruby Medallion
1 Mind Stone
1 Skullclamp
1 Coat of Arms
1 Vanquisher's Banner
1 Herald's Horn
1 Goblin Burrows
1 Castle Embereth
1 Den of the Bugbear
1 Rogue's Passage
33 Mountain`,
  },
  {
    id: "starter-flyers",
    name: "Sky Patrol",
    format: "commander",
    description: "White-blue. Evasive flyers that get stronger together, with a few answers.",
    list: `Commander
1 Kangee, Sky Warden

Deck
1 Healer's Hawk
1 Siren Stormtamer
1 Faerie Seer
1 Warden of Evos Isle
1 Skycat Sovereign
1 Empyrean Eagle
1 Watcher of the Spheres
1 Seraph of Dawn
1 Serra Angel
1 Sunblast Angel
1 Baneslayer Angel
1 Lyra Dawnbringer
1 Angel of Vitality
1 Resplendent Angel
1 Thunderclap Wyvern
1 Sephara, Sky's Blade
1 Favorable Winds
1 Gravitational Shift
1 Jubilant Skybonder
1 Windreader Sphinx
1 Sphinx of Enlightenment
1 Mulldrifter
1 Cloudblazer
1 Emeria Angel
1 Aven Mindcensor
1 Kira, Great Glass-Spinner
1 Spectral Sailor
1 Vendilion Clique
1 Brazen Borrower
1 Air Elemental
1 Angel of Invention
1 Steel-Plume Marshal
1 Inspired Sphinx
1 Tide Skimmer
1 Vanguard Seraph
1 Stratus Dancer
1 Pride of the Clouds
1 Swords to Plowshares
1 Path to Exile
1 Counterspell
1 Negate
1 Absorb
1 Azorius Charm
1 Winged Words
1 Divination
1 Fact or Fiction
1 Oblivion Ring
1 Pacifism
1 Cast Out
1 Wrath of God
1 Rally of Wings
1 Always Watching
1 Coastal Piracy
1 Sol Ring
1 Arcane Signet
1 Azorius Signet
1 Talisman of Progress
1 Mind Stone
1 Commander's Sphere
1 Sky Diamond
1 Marble Diamond
1 Command Tower
1 Tranquil Cove
1 Glacial Fortress
1 Port Town
1 Azorius Chancery
1 Moorland Haunt
1 Prairie Stream
1 Evolving Wilds
14 Plains
16 Island`,
  },
  {
    id: "starter-counters",
    name: "Grave Growth",
    format: "commander",
    description: "Black-green. Creatures that grow, trade well and come back from the graveyard.",
    list: `Commander
1 Meren of Clan Nel Toth

Deck
1 Llanowar Elves
1 Elvish Mystic
1 Deathrite Shaman
1 Typhoid Rats
1 Sakura-Tribe Elder
1 Gifted Aetherborn
1 Wall of Blossoms
1 Blood Artist
1 Zulaport Cutthroat
1 Scavenging Ooze
1 Pitiless Plunderer
1 Reclamation Sage
1 Eternal Witness
1 Wood Elves
1 Yavimaya Elder
1 Fleshbag Marauder
1 Merciless Executioner
1 Plaguecrafter
1 Vampire Nighthawk
1 Midnight Reaper
1 Grim Haruspex
1 Burnished Hart
1 Solemn Simulacrum
1 Nekrataal
1 Ravenous Chupacabra
1 Skinrender
1 Golgari Findbroker
1 Jarad, Golgari Lich Lord
1 Savra, Queen of the Golgari
1 Shriekmaw
1 Gray Merchant of Asphodel
1 Mazirek, Kraul Death Priest
1 Deadbridge Goliath
1 Lotleth Troll
1 Kokusho, the Evening Star
1 Acidic Slime
1 Thragtusk
1 Grave Titan
1 Rune-Scarred Demon
1 Massacre Wurm
1 Avenger of Zendikar
1 Woodfall Primus
1 Assassin's Trophy
1 Putrefy
1 Beast Within
1 Murder
1 Hero's Downfall
1 Night's Whisper
1 Read the Bones
1 Cultivate
1 Kodama's Reach
1 Damnation
1 Go for the Throat
1 Doom Whisperer
1 Phyrexian Arena
1 Sol Ring
1 Arcane Signet
1 Golgari Signet
1 Lightning Greaves
1 Skullclamp
1 Command Tower
1 Jungle Hollow
1 Woodland Cemetery
1 Golgari Rot Farm
1 Llanowar Wastes
1 Evolving Wilds
1 Terramorphic Expanse
1 Bojuka Bog
1 Butcher of Malakir
15 Forest
15 Swamp`,
  },
  {
    id: "starter-tokens",
    name: "Banner Charge",
    format: "commander",
    description: "Red-white. Fill the board with soldiers and tokens, then make them all bigger at once.",
    list: `Commander
1 Neyali, Suns' Vanguard

Deck
1 Adanto Vanguard
1 Thraben Inspector
1 Precinct Captain
1 Seasoned Hallowblade
1 Leonin Vanguard
1 Goblin Instigator
1 Young Pyromancer
1 Blade Splicer
1 Benalish Marshal
1 Brimaz, King of Oreskos
1 Mentor of the Meek
1 Attended Knight
1 Goblin Rabblemaster
1 Legion Warboss
1 Imperial Recruiter
1 Hero of Bladehold
1 Leonin Warleader
1 Hanweir Garrison
1 Emeria Angel
1 Pia and Kiran Nalaar
1 Hellrider
1 Regal Caracal
1 Cloudgoat Ranger
1 Siege-Gang Commander
1 Angel of Invention
1 Captain of the Watch
1 Geist-Honored Monk
1 Darien, King of Kjeldor
1 Aurelia, the Warleader
1 Sun Titan
1 Elspeth, Sun's Champion
1 Raise the Alarm
1 Dragon Fodder
1 Krenko's Command
1 Hordeling Outburst
1 Spectral Procession
1 Battle Screech
1 Increasing Devotion
1 Captain's Call
1 Heroic Reinforcements
1 Secure the Wastes
1 Glorious Anthem
1 Intangible Virtue
1 Dictate of Heliod
1 Cathars' Crusade
1 Always Watching
1 Shared Animosity
1 Impact Tremors
1 Swords to Plowshares
1 Path to Exile
1 Lightning Helix
1 Boros Charm
1 Oblivion Ring
1 Banishing Light
1 Wear // Tear
1 Skullclamp
1 Hanged Executioner
1 Sol Ring
1 Arcane Signet
1 Boros Signet
1 Talisman of Conviction
1 Mind Stone
1 Command Tower
1 Clifftop Retreat
1 Wind-Scarred Crag
1 Battlefield Forge
1 Boros Garrison
1 Furycalm Snarl
1 Windbrisk Heights
1 Castle Ardenvale
1 Evolving Wilds
16 Plains
12 Mountain`,
  },
  {
    id: "starter-zombies",
    name: "Midnight Horde",
    format: "commander",
    description: "Blue-black. Zombies that strengthen each other, with removal to clear the way.",
    list: `Commander
1 Wilhelt, the Rotcleaver

Deck
1 Gravecrawler
1 Noxious Ghoul
1 Cryptbreaker
1 Champion of the Perished
1 Dread Wanderer
1 Undead Augur
1 Lord of the Accursed
1 Death Baron
1 Diregraf Captain
1 Undead Warchief
1 Cemetery Reaper
1 Lord of the Undead
1 Zombie Master
1 Relentless Dead
1 Graveyard Marshal
1 Metallic Mimic
1 Adaptive Automaton
1 Headless Rider
1 Plague Belcher
1 Mikaeus, the Unhallowed
1 Risen Executioner
1 Tomb Tyrant
1 Geralf's Messenger
1 Hordewing Skaab
1 Overseer of the Damned
1 Ghoulcaller Gisa
1 Gisa and Geralf
1 Skinrender
1 Accursed Marauder
1 Fleshbag Marauder
1 Noosegraf Mob
1 Grave Titan
1 Gray Merchant of Asphodel
1 Josu Vess, Lich Knight
1 Sidisi, Undead Vizier
1 The Scarab God
1 Massacre Wurm
1 Death-Priest of Myrkul
1 Liliana's Mastery
1 Graf Harvest
1 Gleaming Overseer
1 Geralf's Mindcrusher
1 Damnation
1 Vanquisher's Banner
1 Murder
1 Go for the Throat
1 Hero's Downfall
1 Infernal Grasp
1 Feed the Swarm
1 Counterspell
1 Diregraf Colossus
1 Night's Whisper
1 Read the Bones
1 Sign in Blood
1 Moan of the Unhallowed
1 Ravenous Chupacabra
1 Liliana, Dreadhorde General
1 Sol Ring
1 Arcane Signet
1 Dimir Signet
1 Talisman of Dominance
1 Mind Stone
1 Command Tower
1 Drowned Catacomb
1 Dismal Backwater
1 Sunken Hollow
1 Choked Estuary
1 Dimir Aqueduct
1 Unholy Grotto
1 Evolving Wilds
1 Path of Ancestry
19 Swamp
9 Island`,
  },
  {
    id: "starter-red-aggro",
    name: "Red Rush",
    format: "pioneer",
    description: "Mono-red. Cheap creatures and burn that end games fast.",
    list: `Deck
4 Monastery Swiftspear
4 Ash Zealot
4 Viashino Pyromancer
4 Ahn-Crop Crasher
4 Goblin Chainwhirler
4 Bonecrusher Giant
2 Stormbreath Dragon
4 Play with Fire
4 Lightning Strike
4 Stoke the Flames
22 Mountain

Sideboard
4 Abrade
3 Roiling Vortex
4 Rending Volley
4 Anger of the Gods`,
  },
  {
    id: "starter-green-stompy",
    name: "Green Giants",
    format: "pioneer",
    description: "Mono-green. Mana elves into oversized creatures.",
    list: `Deck
4 Llanowar Elves
4 Elvish Mystic
4 Pelt Collector
4 Kalonian Tusker
4 Steel Leaf Champion
4 Old-Growth Troll
4 Kazandu Mammoth
3 Questing Beast
3 Elder Gargaroth
2 Ghalta, Primal Hunger
4 Blossoming Defense
20 Forest

Sideboard
4 Scavenging Ooze
4 Reclamation Sage
3 Snakeskin Veil
4 Lovestruck Beast`,
  },
];
