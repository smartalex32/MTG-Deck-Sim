import { createContext, use } from "react";
import type { CardData } from "../../cards/types.ts";
import type { Deck, DeckEntry } from "../../deck/types.ts";
import type { MenuAnchor } from "../../ui/index.tsx";
import type { Edit } from "./useDeckEditor.ts";

/** What any card on the page can do. Stable for the life of the screen, so card tiles can be memoised. */
export interface Actions {
  edit: Edit;
  openEntry: (id: string) => void;
  /** A card that may not be in the deck yet. */
  openCard: (card: CardData) => void;
  menu: (id: string, anchor: MenuAnchor) => void;
  select: (id: string, range: boolean) => void;
  selectMany: (ids: readonly string[]) => void;
  /** Click on a card: selects while a selection is going on, otherwise opens it. */
  press: (id: string, event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => void;
  key: (id: string, event: React.KeyboardEvent<HTMLElement>) => void;
  categorize: (ids: readonly string[]) => void;
}
export interface Builder {
  deck: Deck; actions: Actions;
  /** Keys of the groups that are folded away. */
  collapsed: ReadonlySet<string>;
  onCollapse: (key: string) => void;
  /** Points the quick add field at a category. */
  onAddTo: (category: string) => void;
}

export const BuilderContext = createContext<Builder | null>(null);
export const useBuilder = () => use(BuilderContext)!;

/** Something to show while the card's data is loading. */
export const faceOf = (entry: DeckEntry, card: CardData | undefined) =>
  card?.faces[0] ?? { name: entry.name, manaCost: "", typeLine: "", oracleText: "", image: "", imageSmall: "", art: "" };
