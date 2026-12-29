// Reads how many targets a text asks for and which ones fit. Only a guide: players may pick anything.
import { FIGHT, abilityEffect, effectText, parseEffects } from "../../game/effects.ts";
import { livingOpponents, opponentsOf } from "../../game/presets.ts";
import { specialOf } from "../../game/choices.ts";
import { cardAt, isProtected } from "../../game/table.ts";
import { faceInfo, hasKeyword, matchesFilter, parseFilter, readNumber, type CardFilter, type Moment } from "../../game/text.ts";
import type { CardDef, GameView, Seat, TargetRef } from "../../game/types.ts";

export interface TargetPlan {
  readonly max: number;
  readonly fits: (target: TargetRef) => boolean;
  readonly graveyard: boolean;
}

function countTargets(text: string): number {
  let total = 0;
  for (const [, amount] of text.matchAll(/(?:\b(any number of|\w+) )?(?:other )?\btarget\b/g)) {
    const n = amount === "any number of" ? 99 : amount ? readNumber(amount) : NaN;
    total += n > 0 ? n : 1;
  }
  return Math.min(total, 99);
}

function planFor(view: GameView, seat: Seat, text: string, x = 0): TargetPlan | null {
  if (!/\btarget\b/.test(text)) return null;
  if (text === FIGHT) return { max: 2, graveyard: false, fits: (t) => t.kind === "card" && view.cards[t.id]?.zone === "battlefield" && matchesFilter(view, seat, view.cards[t.id], parseFilter("creature")!) };
  const { modes, choose } = parseEffects(text, x);
  const effects = modes.flatMap((mode) => [...mode.effects, ...mode.conditional]);
  const cards: CardFilter[] = [];
  let players: "any" | "opponent" | null = null;
  let spells = false;
  for (const effect of effects) {
    if (effect.kind === "counterSpell") spells = true;
    else if ("what" in effect && effect.what && !("all" in effect && effect.all) && !("on" in effect && effect.on !== "target") && effect.kind !== "search") cards.push(effect.what);
    if ("who" in effect && (effect.who === "target" || effect.who === "targetOpponent")) players = effect.who === "target" ? "any" : players ?? "opponent";
  }
  // Sentences the effect reader does not know still name what they want: "target creature an opponent controls deals..."
  let open = false;
  for (const [, phrase] of modes.flatMap((mode) => mode.unknown).join(". ").matchAll(/\btarget ((?:(?!target )[a-z' -])+)/g)) {
    if (/^(?:player|opponent)/.test(phrase)) { players = phrase.startsWith("player") ? "any" : players ?? "opponent"; continue; }
    if (/^(?:[a-z]+ )*?spell/.test(phrase)) { spells = true; continue; }
    const words = phrase.trim().split(" ").slice(0, 8);
    let filter: CardFilter | null = null;
    while (words.length && !(filter = parseFilter(words.join(" ")))) words.pop();
    if (filter) cards.push(filter); else open = true;
  }
  open ||= !cards.length && !players && !spells;
  const graveyard = /target [^.]*from (?:your|a|any|an opponent's) graveyard/.test(text);
  const max = modes.length > 1 ? Math.max(...text.split(/\n?• ?/).slice(1).map(countTargets)) * choose : countTargets(text);
  const foes = opponentsOf(view, seat);
  return {
    max: Math.max(1, max), graveyard,
    fits(target) {
      if (target.kind === "seat") return !view.players[target.seat].eliminated && !isProtected(view, target.seat) && (open || players === "any" || (players === "opponent" && foes.includes(target.seat)));
      if (target.kind === "stack") {
        const spell = view.stack.find((item) => item.id === target.id);
        const filters = effects.filter((e) => e.kind === "counterSpell");
        return open || (spells && (!filters.length || !!(spell?.kind === "spell" && spell.cardId && filters.some((e) => matchesFilter(view, seat, view.cards[spell.cardId!], e.what, undefined, true)))));
      }
      const card = cardAt(view, target.id);
      if (!card || card.zone !== (graveyard ? "graveyard" : "battlefield")) return false;
      if (graveyard) return (!text.includes("from your graveyard") || card.owner === seat) && (open || cards.some((filter) => matchesFilter(view, seat, card, filter, undefined, true)));
      if (foes.includes(card.controller) && (hasKeyword(view, card, "hexproof") || hasKeyword(view, card, "shroud"))) return false;
      return open || cards.some((filter) => matchesFilter(view, seat, card, filter));
    },
  };
}

/** Targets to choose while casting this face, or null when it has none. */
export function castTargets(view: GameView, seat: Seat, def: CardDef, face: number, kicked = false, x = 0): TargetPlan | null {
  const info = faceInfo(def.faces[face], def);
  const enchant = info.types.has("aura") ? info.text.match(/(?:^|\n)enchant ([^\n]+)/)?.[1] : undefined;
  const special = specialOf(view, { defId: def.id, face, text: "" })?.how;
  // Chosen as it resolves; and with two players both of them are meant.
  if (view.rules.autoSteps && (special === "revive" || (special === "eachSeeks" && view.players.filter((player) => !player.eliminated).length === 2))) return null;
  if (special === "retarget") return { max: 1, graveyard: false, fits: (target) => target.kind === "stack" && view.stack.some((item) => item.id === target.id && item.kind === "spell" && item.targets.length === 1) };
  if (!enchant) return planFor(view, seat, effectText(def, face, "resolve", kicked), x);
  const filter = parseFilter(enchant);
  return {
    max: 1, graveyard: enchant.includes("graveyard"),
    fits: (target) => (target.kind === "seat" ? /player|opponent/.test(enchant) && !isProtected(view, target.seat) : target.kind === "card" && (!filter || matchesFilter(view, seat, view.cards[target.id], filter))),
  };
}

export function abilityTargets(view: GameView, seat: Seat, text: string, def?: CardDef): TargetPlan | null {
  if (/^(?:equip|fortify|reconfigure)\b/i.test(text)) {
    const mine = parseFilter(/^fortify/i.test(text) ? "land you control" : "creature you control")!;
    return { max: 1, graveyard: false, fits: (target) => target.kind === "card" && matchesFilter(view, seat, view.cards[target.id], mine) };
  }
  return planFor(view, seat, abilityEffect(text, def));
}

/** One choice for a chip that still needs a card, a player, or either. */
export function chipTargets(view: GameView, seat: Seat, needs: "card" | "player" | "target", def: CardDef, face: number, moment: "resolve" | Moment, text?: string): TargetPlan {
  const plan = planFor(view, seat, text ? abilityEffect(text, def) : effectText(def, face, moment));
  const kinds = needs === "card" ? ["card", "stack"] : needs === "player" ? ["seat"] : ["card", "seat"];
  return {
    max: 1, graveyard: plan?.graveyard ?? false,
    fits: (target) => kinds.includes(target.kind) && (plan ? plan.fits(target) : target.kind !== "seat" || livingOpponents(view, seat).includes(target.seat)),
  };
}
