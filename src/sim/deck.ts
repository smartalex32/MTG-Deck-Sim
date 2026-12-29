// Input boundary for Forge 2.0.14 card and token scripts (GPL-3.0).
import type { GameDeckCopy } from "../deck/types.ts";
import { bits, compile, type Script } from "./compile.ts";
export interface Deck {
  name: string;
  commander: boolean;
  identity: number;
  main: Script[];
  commanders: Script[];
}
export class Catalog {
  cards = new Map<string, Script>();
  tokens = new Map<string, Script>();
  load: (name: string, token: boolean) => string | undefined;
  creatureTypes?: Set<string>;
  constructor(load: Catalog["load"], typeList?: string) {
    if (typeList)
      this.creatureTypes = new Set(
        typeList
          .split("[CreatureTypes]")[1]
          ?.split("[")[0]
          .trim()
          .split(/\r?\n/)
          .map((row) => row.split(":")[0]),
      );
    this.load = load;
  }
  get(name: string, token = false): Script {
    const cache = token ? this.tokens : this.cards;
    let c = cache.get(name);
    if (c) return c;
    const raw = this.load(name, token);
    c = compile(raw ?? "");
    if (!raw) c.name = name;
    // Keep canonical names for in-game comparisons (e.g. Partner with),
    // but let callers join cast and coverage records to the supplied list.
    else if (!token && c.name !== name) c.printedName = name;
    if (this.creatureTypes?.size && c.keywords.includes("Changeling")) {
      c.creatureTypes = this.creatureTypes;
      c.missing = c.missing.filter((m) => m !== "kw Changeling");
    }
    cache.set(name, c);
    for (const id of c.tokens) {
      const sub = this.get(id, true);
      for (const m of sub.missing)
        if (!c.missing.includes(m))
          c.missing.push(m === "script missing" ? "token " + id : m);
    }
    return c;
  }
  deck(game: GameDeckCopy): Deck {
    const list = (entries: GameDeckCopy["main"]) =>
      entries.flatMap(({ card, qty }) =>
        Array<Script>(qty).fill(this.get(card.faces[0].name)),
      );
    const identity = game.commanders
      .flatMap((e) => e.card.colorIdentity)
      .reduce((n, c) => n | bits[c], 0);
    return {
      name: game.name,
      commander: game.format === "commander",
      identity,
      main: list(game.main),
      commanders: list(game.commanders),
    };
  }
}
export function coverage(decks: Deck[]) {
  const count = new Map<string, number>();
  const totals = { full: 0, partial: 0, none: 0 };
  const rows = decks.map((d) => {
    const cards = [...new Set([...d.commanders, ...d.main])].map((c) => {
      const status = !c.missing.length
        ? "full"
        : c.basicMana ||
            c.types.includes("Creature") ||
            c.blocks.some((b) => !c.missing.includes(b))
          ? "partial"
          : "none";
      totals[status]++;
      for (const m of c.missing) count.set(m, (count.get(m) ?? 0) + 1);
      return { name: c.printedName ?? c.name, status, missing: c.missing };
    });
    return { name: d.name, cards };
  });
  return {
    totals,
    ranked: [...count].sort((a, b) => b[1] - a[1]),
    decks: rows,
  };
}
