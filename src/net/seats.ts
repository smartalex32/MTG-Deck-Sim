// Remembers which seat this browser holds at each table, so a refresh returns to it.

export interface SeatStore {
  /** sure: this very tab held the seat. Otherwise another tab may be using it right now. */
  get(code: string): { readonly secret: string; readonly sure: boolean } | null;
  /** Null forgets the seat. */
  set(code: string, secret: string | null): void;
}

const KEY = "decklab-seats";
const KEEP = 30;

type Entries = readonly (readonly [code: string, secret: string])[];

function read(storage: Storage): Entries {
  try {
    const entries: unknown = JSON.parse(storage.getItem(KEY) ?? "[]");
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

/** Storage may be blocked entirely; then only this page visit remembers the seat. */
const areas = (): Storage[] => {
  try {
    return [sessionStorage, localStorage];
  } catch {
    return [];
  }
};

export const browserSeats: SeatStore = {
  get(code) {
    for (const [index, storage] of areas().entries()) {
      const entry = read(storage).find(([known]) => known === code);
      if (entry) return { secret: entry[1], sure: index === 0 };
    }
    return null;
  },
  set(code, secret) {
    for (const storage of areas()) {
      const others = read(storage).filter(([known]) => known !== code);
      try {
        storage.setItem(KEY, JSON.stringify(secret ? [[code, secret], ...others].slice(0, KEEP) : others));
      } catch {
        // Full or blocked: the recovery link still works.
      }
    }
  },
};

export function memorySeats(): SeatStore {
  const seats = new Map<string, string>();
  return {
    get(code) {
      const secret = seats.get(code);
      return secret ? { secret, sure: true } : null;
    },
    set(code, secret) {
      if (secret) seats.set(code, secret);
      else seats.delete(code);
    },
  };
}
