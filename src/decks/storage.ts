import type { DeckDraft } from "./import.ts";

const storageKey = "decklab.commander.drafts.v1";

const validSections = new Set(["commander", "mainboard", "sideboard", "maybeboard"]);
const validUnresolvedStatuses = new Set(["ambiguous", "unknown", "invalid"]);

export interface DeckDraftStorage {
  loadDrafts(): readonly DeckDraft[];
  saveDrafts(drafts: readonly DeckDraft[]): boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidCandidate(candidate: unknown): boolean {
  return (
    isRecord(candidate) &&
    typeof candidate.gameplayId === "string" &&
    typeof candidate.name === "string" &&
    Array.isArray(candidate.printings)
  );
}

function isValidUnresolvedEntry(entry: unknown): boolean {
  return (
    isRecord(entry) &&
    typeof entry.entryId === "string" &&
    typeof entry.lineNumber === "number" &&
    Number.isSafeInteger(entry.lineNumber) &&
    entry.lineNumber >= 1 &&
    typeof entry.rawLine === "string" &&
    typeof entry.section === "string" &&
    validSections.has(entry.section) &&
    (entry.quantity === null ||
      (typeof entry.quantity === "number" && Number.isSafeInteger(entry.quantity) && entry.quantity >= 1)) &&
    typeof entry.cardQuery === "string" &&
    typeof entry.commander === "boolean" &&
    typeof entry.status === "string" &&
    validUnresolvedStatuses.has(entry.status) &&
    typeof entry.removed === "boolean" &&
    Array.isArray(entry.printingIds) &&
    entry.printingIds.every((id) => typeof id === "string") &&
    Array.isArray(entry.candidates) &&
    entry.candidates.every(isValidCandidate)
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
      validSections.has(card.section) &&
      Array.isArray(card.copies) &&
      card.copies.every(
        (copy) =>
          isRecord(copy) &&
          typeof copy.copyId === "string" &&
          typeof copy.printingId === "string",
      ),
  );
}

/** window.localStorage can itself throw (e.g. blocked site data), so look it up defensively. */
function defaultLocalStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Persists signed-in Commander Deck drafts locally on the device. */
export function createBrowserDraftStorage(
  storage: Pick<Storage, "getItem" | "setItem"> | null | undefined = defaultLocalStorage(),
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

    saveDrafts(drafts: readonly DeckDraft[]): boolean {
      if (!storage) return true;
      try {
        const accountDrafts = drafts.filter((draft) => draft.role === "account");
        storage.setItem(storageKey, JSON.stringify(accountDrafts));
        return true;
      } catch {
        return false;
      }
    },
  };
}
