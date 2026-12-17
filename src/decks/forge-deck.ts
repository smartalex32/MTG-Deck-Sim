// Converts a Deck draft into Forge's .dck text so the Lab can run it in Forge.
// Browser-safe: no Node imports.

import type { CardCatalog, CardRecord } from "./catalog.ts";
import type { DeckDraft } from "./import.ts";

export interface ForgeDeckExport {
  readonly text: string;
  readonly commanderCount: number;
  readonly mainCount: number;
}

/**
 * Forge names split cards in full ("Fire // Ice") but every other multi-face card
 * (modal DFCs, transform cards, adventures) by its front face.
 */
export function forgeCardName(name: string, record: CardRecord | undefined): string {
  if (!name.includes(" // ")) return name;
  return record?.layout === "split" ? name : name.split(" // ")[0];
}

function cleanLine(value: string): string {
  return value.replace(/[\r\n[\]|]/g, " ").replace(/\s+/g, " ").trim();
}

/** Builds Forge .dck text: commanders in [Commander], mainboard in [Main]. Side/maybeboard are left out. */
export function draftToForgeDck(draft: DeckDraft, catalog: CardCatalog): ForgeDeckExport {
  const commander = new Map<string, number>();
  const main = new Map<string, number>();
  for (const card of draft.cards) {
    if (card.section === "sideboard" || card.section === "maybeboard") continue;
    const name = cleanLine(forgeCardName(card.name, catalog.getByGameplayId(card.gameplayId)));
    const target = card.commander || card.section === "commander" ? commander : main;
    target.set(name, (target.get(name) ?? 0) + card.copies.length);
  }
  const lines = (entries: Map<string, number>) =>
    [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([name, qty]) => `${qty} ${name}`);
  const sum = (entries: Map<string, number>) => [...entries.values()].reduce((total, qty) => total + qty, 0);
  const text = [
    "[metadata]",
    `Name=${cleanLine(draft.name) || "Untitled deck"}`,
    ...(commander.size > 0 ? ["[Commander]", ...lines(commander)] : []),
    "[Main]",
    ...lines(main),
    "",
  ].join("\n");
  return { text, commanderCount: sum(commander), mainCount: sum(main) };
}
