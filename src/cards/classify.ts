import type { CardData } from "./types.ts";

export const PRIMARY_TYPES = ["Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Artifact", "Enchantment", "Land", "Other"] as const;
export type PrimaryType = (typeof PRIMARY_TYPES)[number];

/** Judged by the front face: a spell with a land on its back is a spell. */
export function isLand(card: CardData): boolean {
  return /\bLand\b/.test(card.faces[0]!.typeLine);
}

export function isBasicLand(card: CardData): boolean {
  return /\bBasic\b.*\bLand\b/.test(card.faces[0]!.typeLine);
}

export function primaryType(card: CardData): PrimaryType {
  if (isLand(card)) return "Land";
  return PRIMARY_TYPES.find((type) => new RegExp(`\\b${type}\\b`).test(card.faces[0]!.typeLine)) ?? "Other";
}

/** Most telling role first: the first match is the card's primary role. */
export const ROLES = [
  "Board wipe", "Counterspell", "Removal", "Tutor", "Ramp", "Card draw", "Recursion",
  "Graveyard hate", "Token maker", "Protection", "Sacrifice", "Burn", "Lifegain",
] as const;
export type Role = (typeof ROLES)[number];

const PERMANENT = "(?:creatures?|permanents?|artifacts?|enchantments?|planeswalkers?|lands?|vehicles?|tokens?)";
const LAND = "(?:lands?|plains|island|swamp|mountain|forest)";
const COUNT = "(?:an?|one|two|three|four|five|six|seven|ten|x|\\d+|that many|cards|additional|another)";

const PATTERNS: Readonly<Record<Role, readonly RegExp[]>> = {
  "Board wipe": [
    new RegExp(`(?:destroy|exile) (?:all|each) (?:[\\w-]+,? ){0,6}?${PERMANENT}(?! cards?)`),
    /(?:all|each) (?:other |non\w+ |nontoken )*creatures? gets? -|creatures your opponents control get -\S+\/-/,
    /damage (?:equal to its power )?to each (?:other )?(?:[\w-]+ ){0,2}creature/,
    /return (?:all|each) (?:[\w-]+,? ){0,4}(?:permanents?|creatures?)[^.]* to (?:their|its) owner/,
    /sacrifices? (?:all|the rest)\b/,
    /each player [^.]*sacrifices (?:\w+ )?(?:creatures|permanents)/,
  ],
  Counterspell: [/counter (?:up to one )?target (?:[\w,-]+ ){0,8}?(?:spell|ability)/],
  Removal: [
    new RegExp(`(?:destroy|exile)s? (?:up to \\w+ )?(?:another |other )?target (?:[\\w-]+,? ){0,7}?${PERMANENT}(?! cards?)(?![^.]*\\b(?:you control|you own|card from))`),
    /damage (?:divided [^.]*)?to (?:any (?:other )?target|(?:up to \w+ )?(?:another )?target (?:[\w-]+ ){0,3}?(?:creature|planeswalker|permanent))/,
    /damage divided [^.]*among [^.]*targets/,
    /target creature[^.]* gets? -(?:\d+|x)\/-(?:[1-9]|x)/,
    /\bfights? (?:up to one )?(?:another )?target/,
    new RegExp(`return (?:up to \\w+ )?(?:another )?target (?:[\\w-]+,? ){0,5}?${PERMANENT}(?! cards?)(?![^.]*you control)[^.]* to (?:its|their) owner`),
    /(?:target|each) (?:player|opponent) sacrifices (?:an?|two|x) (?:[\w-]+ )*(?:creature|permanent|planeswalker)/,
    /enchanted (?:creature|permanent)[^.]*(?:can't attack|loses all|doesn't untap)/,
    /gain control of target (?:[\w-]+ ){0,3}(?:creature|permanent|artifact)/,
    /owner of target [^.]* (?:shuffles|puts) it/,
    /put target (?:[\w-]+ ){0,3}(?:creature|permanent)(?! card)[^.]* (?:on|into) (?:the (?:top|bottom)|its owner's library)/,
  ],
  Tutor: [
    // Land searches are ramp or fixing, unless the search also finds something else.
    new RegExp(`search your library(?: and/or graveyard)? for (?:(?!${LAND}\\b)[^.])*?\\bcards?\\b(?! with[^.]*${LAND})`),
  ],
  Ramp: [
    new RegExp(`search your library for [^.]*\\b${LAND}\\b[^.]*onto the battlefield`),
    /put (?:an?|up to \w+) (?:[\w-]+ )?land cards? from [^.]*onto the battlefield/,
    new RegExp(`search your library for [^.]*\\b${LAND}\\b cards?[^.]*into your hand`),
    /if it's a land card,[^.]*onto the battlefield/,
    /play (?:an|two|three|up to \w+) additional lands?/,
    /create [^.]*treasure token/,
    /spells you cast (?:[\w' -]+ )?cost \{\d\} less|spells of the chosen type cost \{\d\} less/,
    /whenever [^.]*tap[^.]* for mana,[^.]* adds?/,
  ],
  "Card draw": [
    new RegExp(`(?<!would )(?<!whenever you )(?<!time you )(?<!cards you )\\bdraw ${COUNT}\\b`),
    /(?:target player|each player)[^.]* draws/,
    /exile the top [^.]*of your library[^]*?you may (?:play|cast)/,
    /(?:look at|reveal) the top [^]*?(?:put|puts) [^.]*into your hand/,
    /(?:cast|play) [^.]*from the top of your library/,
    /exile the top card of your library face down\. put that card into your hand/,
  ],
  Recursion: [
    /return (?!this card)[^.]*cards? (?:with [^.]*)?(?:from|in) (?:your|a|target player's) graveyard/,
    /put (?:target|all|a|any|up to)[^.]*cards? from (?:a|your|all|each player's) graveyards? onto/,
    /creature cards? in (?:your|a) graveyard[^]*(?:return|put) [^.]*(?:onto|to) the battlefield/,
    /(?:cast|play) (?!this)[^.]* from your graveyard/,
    /cards? in your graveyard (?:gains?|has|have) (?:flashback|escape|unearth)/,
    /return [^.]*from your graveyard to your hand[^]*from your graveyard to the battlefield/,
  ],
  "Graveyard hate": [
    /exile (?:target player's|target opponent's|each opponent's|all|each player's|that player's|any number of target players') graveyards?/,
    /exile (?:up to \w+ |any number of )?(?:target|all|each|another target)[^.]*cards? from (?!your)[^.]*graveyards?/,
    /exiles? (?:a|all) cards? from (?:their|a|all) graveyards?/,
    /would be put into (?:a|an opponent's|their) graveyard[^.]*(?:exile (?:it|that card) instead|instead exile it)/,
    /(?:can't cast spells|cards|creature cards) (?:from|in) graveyards[^.]*(?:libraries|can't)/,
  ],
  "Token maker": [
    /\bcreate [^.]*creature tokens?/,
    /\bcreate [^.]*tokens? that(?:'s| are|'re) (?:a )?cop(?:y|ies)/,
    /create[^.]* tokens[^.]*twice that many/,
    /\bpopulate\b|\bamass\b|\bfabricate\b|\bincubate\b/,
  ],
  Protection: [
    /(?:creatures?|permanents?|you|commanders?|it|they|target [^.]*|artifacts?|other [^.]*) (?:you control |each )?(?:gains?|have|has)\b[^.]*\b(?:hexproof|indestructible|protection from|shroud|ward)\b/,
    /(?:permanents?|creatures?) you control phase out|target [^.]*you control[^.]* phases? out/,
    /prevent all (?:combat )?damage/,
    /(?:equipped|enchanted) creature [^.]*\bhas [^.]*\b(?:hexproof|indestructible|protection from|shroud|ward)\b/,
    /can't attack you\b[^.]*unless|no more than \w+ creatures? can attack/,
    /change the target of target [^.]*(?:spell|ability)|new targets for target [^.]*(?:spell|ability)/,
    /your opponents can't cast (?:[\w-]+ )?spells|spells you control can't be countered/,
    /exile (?:up to one )?target (?:[\w-]+ )?(?:creature|permanent) you (?:control|own)[^]*return (?:it|that card|them)/,
  ],
  Sacrifice: [
    /(?<!unless you )\bsacrifice (?:an?|another|one or more|two|three|x|any number of) (?:[\w-]+,? )*?(?:creatures?|artifacts?|permanents?|tokens?)\b/,
    /whenever you sacrifice/,
    /whenever (?:this creature or )?another creature (?:you control )?dies/,
  ],
  Burn: [
    /damage divided [^.]*among [^.]*targets/,
    /damage[^.]* to (?:any (?:other )?target|(?:target|each|that) (?:player|opponent)|its controller|each of (?:your|their) opponents)/,
    /(?:each|target) (?:opponent|player) loses (?:that much|\w+) life/,
  ],
  Lifegain: [/(?<!controller )\byou gain (?:\w+ )+?life|gain life equal|creatures? [^.]*(?:has|have|gains?) [^.]*lifelink/],
};

const cache = new WeakMap<CardData, readonly Role[]>();

/** What the card does for a deck, guessed from its text. Empty when nothing stands out. */
export function rolesOf(card: CardData): readonly Role[] {
  const known = cache.get(card);
  if (known) return known;
  const text = card.faces
    .map((face) => face.oracleText.toLowerCase().replaceAll(face.name.toLowerCase(), "this card"))
    .join("\n")
    .replace(/\([^)]*\)/g, "");
  const land = isLand(card);
  const makesMana = card.producedMana.length > 0 && /\badds?\b/.test(card.faces[0]!.oracleText.toLowerCase());
  const roles = ROLES.filter((role) => {
    if (role === "Ramp" && land) return false;
    if (role === "Ramp" && makesMana) return true;
    if (role === "Board wipe" && card.keywords.includes("Overload") && PATTERNS.Removal.some((pattern) => pattern.test(text))) return true;
    if (role === "Lifegain" && card.keywords.includes("Lifelink")) return true;
    return PATTERNS[role].some((pattern) => pattern.test(text));
  });
  cache.set(card, roles);
  return roles;
}
