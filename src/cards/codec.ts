import type { CardData, CardFace, Rarity } from "./types.ts";

export const SCHEMA = 1;

// The other printings are searchable, but only the selected one is a playable CardData.
export type Printing = [rarity: Rarity, usd: number | null, eur: number | null, paper: boolean];
export interface Row {
  card: CardData;
  tags: string[];
  prints: Printing[];
  hidden: boolean;
  tokenIds?: string[];
  /** Names some printings carry instead ("Godzilla, King of the Monsters"), in comparable form. */
  aka?: string[];
}

type Pictures = Pick<CardFace, "image" | "imageSmall" | "art">;
type PackedFace = Omit<CardFace, keyof Pictures> & { pictures: Pictures | number };
type PackedCard = Omit<CardData, "faces" | "legalities"> & { faces: PackedFace[]; legalities: number };

function pictures(id: string, index: number, stamp: number): Pictures {
  const path = `${index ? "back" : "front"}/${id[0]}/${id[1]}/${id}.jpg?${stamp}`;
  const url = (size: string) => `https://cards.scryfall.io/${size}/${path}`;
  return { image: url("normal"), imageSmall: url("small"), art: url("art_crop") };
}

export function pack(card: CardData, legalities: number): PackedCard {
  const faces = card.faces.map(({ image, imageSmall, art, ...face }, index) => {
    const stamp = Number(image.split("?")[1]);
    const expected = pictures(card.id, index, stamp);
    const standard = Number.isSafeInteger(stamp) && expected.image === image && expected.imageSmall === imageSmall && expected.art === art;
    return { ...face, pictures: standard ? stamp : { image, imageSmall, art } };
  });
  return { ...card, faces, legalities };
}

export function unpack(card: PackedCard, tables: CardData["legalities"][]): CardData {
  const faces = card.faces.map(({ pictures: value, ...face }, index) => ({
    ...face, ...(typeof value === "number" ? pictures(card.id, index, value) : value),
  }));
  return { ...card, faces, legalities: tables[card.legalities] };
}
