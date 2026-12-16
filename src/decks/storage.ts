import type { DeckDraft } from "./import.ts";

const storageKey = "decklab.commander.drafts.v1";

export interface DeckDraftStorage {
  loadDrafts(): readonly DeckDraft[];
  saveDrafts(drafts: readonly DeckDraft[]): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidUnresolvedEntry(entry: unknown): boolean {
  return (
    isRecord(entry) &&
    typeof entry.entryId === "string" &&
    typeof entry.lineNumber === "number" &&
    typeof entry.rawLine === "string" &&
    typeof entry.section === "string" &&
    typeof entry.commander === "boolean" &&
    typeof entry.status === "string" &&
    typeof entry.removed === "boolean" &&
    Array.isArray(entry.printingIds) &&
    Array.isArray(entry.candidates)
  );
}

function isValidDraft(value: unknown): value is DeckDraft {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || !value.id.trim()) return false;
  if (typeof value.name !== "string" || !value.name.trim()) return false;
  if (value.role !== "account") return false;
  if (typeof value.updatedAt !== "string") return false;
  if (!Array.isArray(value.cards) || !Array.isArray(value.unresolvedEntries)) return false;
  if (!value.unresolvedEntries.every(isValidUnresolvedEntry)) return false;
  return value.cards.every(
    (card) =>
      isRecord(card) &&
      typeof card.gameplayId === "string" &&
      typeof card.name === "string" &&
      typeof card.commander === "boolean" &&
      typeof card.section === "string" &&
      Array.isArray(card.copies) &&
      card.copies.every(
        (copy) =>
          isRecord(copy) &&
          typeof copy.copyId === "string" &&
          typeof copy.printingId === "string",
      ),
  );
}

/** Persists signed-in Commander Deck drafts locally on the device. */
export function createBrowserDraftStorage(
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined =
    typeof window !== "undefined" ? window.localStorage : null,
): DeckDraftStorage {
  return {
    loadDrafts(): readonly DeckDraft[] {
      if (!storage) return [];
      try {
        const raw = storage.getItem(storageKey);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(isValidDraft);
      } catch {
        return [];
      }
    },

    saveDrafts(drafts: readonly DeckDraft[]): void {
      if (!storage) return;
      try {
        const accountDrafts = drafts.filter((draft) => draft.role === "account");
        storage.setItem(storageKey, JSON.stringify(accountDrafts));
      } catch {
        // Ignore storage quota / privacy-mode failures gracefully.
      }
    },
  };
}
