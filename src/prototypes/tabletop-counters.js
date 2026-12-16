// Current Oracle counter names for the manual tabletop prototype.
// The catalog is intentionally data-only so UI controls can reuse it without
// making counter choices part of the game model.
(() => {
  const names = [
    '+0/+1', '+0/+2', '+1/+0', '+1/+1', '+1/+2', '+2/+2',
    '-0/-1', '-0/-2', '-1/-0', '-1/-1', '-2/-1', '-2/-2',
    'Acorn', 'Acquired taste', 'Aegis', 'Age', 'Aim', 'Arrow', 'Arrowhead', 'Art',
    'Awakening', 'Bait', 'Bargle', 'Blaze', 'Blessing', 'Blight', 'Blood', 'Bloodline',
    'Bloodstain', 'Book', 'Bore', 'Bounty', 'Brain', 'Bribery', 'Brick', 'Burden',
    'Cage', 'Carrion', 'Cell', 'Charge', 'Chip', 'Chorus', 'Coin', 'Collection',
    'Component', 'Conqueror', 'Contested', 'Contract', 'Corpse', 'Credit', 'Croak',
    'Crystal', 'Cube', 'Currency', 'Curse', 'Day', 'Death', 'Deathtouch', 'Decayed',
    'Defense', 'Delay', 'Depletion', 'Descent', 'Despair', 'Devotion', 'Discovery',
    'Divinity', 'Doom', 'Double strike', 'Dread', 'Dream', 'Duty', 'Echo', 'Egg',
    'Elixir', 'Energy', 'Enlightened', 'Eon', 'Eruption', 'Everything', 'Exalted',
    'Experience', 'Exposure', 'Eyeball', 'Eyestalk', 'Fade', 'Fate', 'Feather',
    'Feeding', 'Fellowship', 'Fetch', 'Filibuster', 'Film', 'Finality', 'Fire',
    'First strike', 'Flame', 'Flood', 'Flying', 'Foreshadow', 'Fungus', 'Funk', 'Fury',
    'Fuse', 'Gem', 'Ghostform', 'Glass', 'Globe', 'Glyph', 'Gold', 'Growth', 'Hack',
    'Harmony', 'Haste', 'Hatching', 'Hatchling', 'Healing', 'Hexproof', 'Hit', 'Hole',
    'Hone', 'Hoofprint', 'Hope', 'Hour', 'Hourglass', 'Hunger', 'Husk', 'Ice',
    'Impostor', 'Incarnation', 'Incubation', 'Indestructible', 'Infection', 'Influence',
    'Ingenuity', 'Ingredient', 'Intel', 'Intervention', 'Invasion', 'Invitation',
    'Isolation', 'Javelin', 'Judgment', 'Ki', 'Kick', 'Knickknack', 'Knowledge',
    'Landmark', 'Level', 'Lifelink', 'Loot', 'Lore', 'Loyalty', 'Luck', 'Magnet', 'Mana',
    'Manabond', 'Manifestation', 'Mannequin', 'Matrix', 'Memory', 'Menace', 'Midway',
    'Milk', 'Mine', 'Mining', 'Mire', 'Music', 'Muster', 'Necrodermis', 'Nest', 'Net',
    'Night', 'Odor', 'Oil', 'Omen', 'Page', 'Pain', 'Palliation', 'Paralyzation', 'Pause',
    'Petal', 'Petrification', 'Phylactery', 'Phyresis', 'Pin', 'Plague', 'Plan', 'Plot',
    'Point', 'Poison', 'Polyp', 'Possession', 'Pressure', 'Prey', 'Primeval', 'Promotion',
    'Pupa', 'Quest', 'Rad', 'Rally', 'Reach', 'Rebuilding', 'Refine', 'Rejection',
    'Release', 'Reprieve', 'Resonance', 'Rev', 'Revival', 'Ribbon', 'Ritual', 'Rope',
    'Rust', 'Saurian', 'Scream', 'Scroll', 'Shadow', 'Shell', 'Shield', 'Shoe', 'Shred',
    'Shy', 'Silver', 'Sin', 'Skewer', 'Sleep', 'Sleight', 'Slime', 'Slumber', 'Soot',
    'Soul', 'Spite', 'Spooky', 'Spore', 'Stall', 'Stash', 'Storage', 'Story', 'Strife',
    'Stroopwafel', 'Study', 'Stun', 'Supply', 'Suspect', 'Takeover', 'Task', 'Ticket',
    'Tide', 'Time', 'Token', 'Tower', 'Traffic', 'Training', 'Trample', 'Trap', 'Treasure',
    'Unity', 'Unlock', 'Valor', 'Velocity', 'Verse', 'Vigilance', 'Vitality', 'Void',
    'Vortex', 'Vow', 'Voyage', 'Wage', 'Winch', 'Wind', 'Wish', 'Wreck',
  ];

  globalThis.TabletopCounterCatalog = Object.freeze(
    [...new Set(names)].sort((left, right) => left.localeCompare(right, 'en', {
      numeric: true,
      sensitivity: 'base',
    })),
  );
})();
