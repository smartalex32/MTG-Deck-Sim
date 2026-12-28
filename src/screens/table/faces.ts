// The face to draw for a card. Tokens made from rules text arrive without pictures, so those are looked up once.
import { useSyncExternalStore } from "react";
import { isPrintingId, searchCards } from "../../cards/scryfall.ts";
import { cardStore } from "../../cards/store.ts";
import type { CardFace } from "../../cards/types.ts";
import { defOf, faceOf, type Table, type TableCard } from "../../game/table.ts";
import { isType } from "../../game/text.ts";
import type { CardDef, GameView, Seat } from "../../game/types.ts";

const pictures = new Map<string, CardFace | null>(); // by def id; null = looking or none
const drawn = new Map<string, CardFace>();
const listeners = new Set<() => void>();
let version = 0;

async function findPicture(def: CardDef): Promise<CardFace | undefined> {
  const id = def.id.replace(/^token:/, "").replace(/:\d+$/, "");
  if (isPrintingId(id)) {
    await cardStore.ensure([id]);
    return cardStore.get(id)?.faces[0];
  }
  const { name, power, toughness } = def.faces[0];
  const { cards } = await searchCards(`t:token !"${name.replaceAll('"', "")}"`, { unique: "art" });
  return (cards.find((card) => card.faces[0].power === power && card.faces[0].toughness === toughness) ?? cards[0])?.faces[0];
}

function look(def: CardDef) {
  pictures.set(def.id, null);
  findPicture(def).then((face) => {
    if (!face) return;
    pictures.set(def.id, face);
    version++;
    listeners.forEach((listener) => listener());
  }, () => { /* offline: the card keeps its text face */ });
}

/** Split and adventure cards show every part in one picture. */
export const onePicture = (def: CardDef) => def.faces.length > 1 && def.faces.every((face, i) => i === 0 || !face.image);

export function pictured(def: CardDef, index: number): CardFace {
  const face = def.faces[index] ?? def.faces[0];
  if (face.image) return face;
  const key = `${def.id}|${index}`;
  const done = drawn.get(key);
  if (done) return done;
  // The halves of a split or adventure card share the picture of the first one.
  const picture = def.faces[0].image ? def.faces[0] : pictures.get(def.id);
  if (picture === undefined && def.layout === "token") look(def);
  if (!picture) return face;
  const full = { ...face, image: picture.image, imageSmall: picture.imageSmall, art: picture.art };
  drawn.set(key, full);
  return full;
}

/** The public face, or undefined when it has to be drawn face down. */
export function shownFace(table: Table, card: TableCard): CardFace | undefined {
  const def = defOf(table, card);
  return card.faceDown || !def ? undefined : pictured(def, card.face);
}

/** Same, but its controller can also read a face-down card. */
export function readableFace(table: Table, card: TableCard): CardFace | undefined {
  const def = defOf(table, card);
  return def ? pictured(def, card.face) : card.faceDown ? undefined : faceOf(table, card);
}

/** Re-renders when a token picture arrives. */
export const useTokenPictures = () =>
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => version);

const covers = new Map<string, { art: string; final: boolean }>();

/** Artwork that stands for a player: their commander, or else the first creature seen. Until then any card will do. Remembered while it is out of sight. */
export function coverArt(view: GameView, seat: Seat): string {
  const key = `${view.id}|${view.viewer}|${seat}`;
  const known = covers.get(key);
  if (known?.final) return known.art;
  const seen = Object.values(view.cards).filter((card) => card.owner === seat && card.defId);
  const star = seen.find((card) => card.isCommander) ?? seen.find((card) => !card.isToken && isType(view, card, "creature"));
  if (!star && known) return known.art;
  const card = star ?? seen[0];
  const art = card ? defOf(view, card)?.faces[0].art ?? "" : "";
  if (art) covers.set(key, { art, final: star !== undefined });
  return art;
}
