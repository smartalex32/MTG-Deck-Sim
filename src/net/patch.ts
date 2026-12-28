// Small structural diff for JSON values, so a table update costs a few hundred bytes instead of
// the whole view. Applying a patch keeps the identity of everything that did not change.

import type { GameView } from "../game/types.ts";

export type Patch =
  | { readonly set: unknown }
  | { readonly keys: Readonly<Record<string, Patch>>; readonly gone?: readonly string[] }
  /** New array = old.slice(from, from + keep) followed by add. */
  | { readonly from: number; readonly keep: number; readonly add: readonly unknown[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Null when both are equal. Undefined fields count as absent, as in JSON. */
export function diff(before: unknown, after: unknown): Patch | null {
  if (before === after) return null;
  if (!isObject(before) || !isObject(after) || Array.isArray(before) !== Array.isArray(after)) return { set: after };
  if (Array.isArray(before) && Array.isArray(after)) {
    const sameStart = before.length > 0 && after.length > 0 && !diff(before[0], after[0]);
    if (before.length !== after.length || !sameStart) return splice(before, after);
  }
  const keys: Record<string, Patch> = {};
  for (const [key, value] of Object.entries(after)) {
    if (value === undefined) continue;
    const change = Object.hasOwn(before, key) ? diff(before[key], value) : { set: value };
    if (change) keys[key] = change;
  }
  const gone = Object.keys(before).filter((key) => before[key] !== undefined && after[key] === undefined);
  if (gone.length) return { keys, gone };
  return Object.keys(keys).length ? { keys } : null;
}

/** Covers what tables do to lists: add at the end, drop from the front (a capped log), remove. */
function splice(before: readonly unknown[], after: readonly unknown[]): Patch | null {
  const from = after.length ? Math.max(0, before.findIndex((item) => !diff(item, after[0]))) : 0;
  let keep = 0;
  while (from + keep < before.length && keep < after.length && !diff(before[from + keep], after[keep])) keep++;
  if (keep === before.length && keep === after.length) return null;
  return { from, keep, add: after.slice(keep) };
}

export function applyPatch(value: unknown, patch: Patch): unknown {
  if ("set" in patch) return patch.set;
  if ("add" in patch) return [...(value as unknown[]).slice(patch.from, patch.from + patch.keep), ...patch.add];
  const next = (Array.isArray(value) ? [...value] : { ...(value as object) }) as Record<string, unknown>;
  for (const [key, change] of Object.entries(patch.keys)) next[key] = applyPatch(next[key], change);
  for (const key of patch.gone ?? []) delete next[key];
  return next;
}

/* ---------- views ---------- */

type Defs = GameView["defs"];
export interface ViewUpdate {
  readonly patch: Patch;
  readonly defs: Defs;
}

/** Sending side: remembers what one recipient has, and sends card data only once. */
export class ViewWriter {
  private last: Omit<GameView, "defs"> | null = null;
  private readonly sentDefs = new Set<string>();

  next({ defs, ...view }: GameView): ViewUpdate | null {
    const fresh = Object.fromEntries(Object.entries(defs).filter(([id]) => !this.sentDefs.has(id)));
    const patch = diff(this.last, view);
    if (!patch) return null;
    for (const id of Object.keys(fresh)) this.sentDefs.add(id);
    this.last = view;
    return { patch, defs: fresh };
  }

  /** Whether the recipient currently knows this card exists. */
  shows(cardId: string): boolean {
    return this.last !== null && Object.hasOwn(this.last.cards, cardId);
  }
}

/** Receiving side: rebuilds the full view. */
export class ViewReader {
  private view: Omit<GameView, "defs"> | null = null;
  private defs: Defs = {};

  apply({ patch, defs }: ViewUpdate): GameView {
    this.view = applyPatch(this.view, patch) as Omit<GameView, "defs">;
    if (Object.keys(defs).length) this.defs = { ...this.defs, ...defs };
    return { ...this.view, defs: this.defs };
  }
}
