import landfall from "../../fixtures/mono-green-landfall.dck?raw";
import dimir from "../../fixtures/dimir-midrange.dck?raw";
import forestArt from "../prototypes/tabletop-art/forest.jpg";
import islandArt from "../prototypes/tabletop-art/island.jpg";
import { readFixtureDeck } from "../dashboard/sample.ts";

export const deckFixtures = [
  { name: "Mono-Green Landfall", art: forestArt, type: "Landfall", cards: readFixtureDeck(landfall) },
  { name: "Dimir Midrange", art: islandArt, type: "Midrange", cards: readFixtureDeck(dimir) },
];

export type DeckFixture = (typeof deckFixtures)[number];
