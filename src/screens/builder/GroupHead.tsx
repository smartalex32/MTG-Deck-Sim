import { Ellipsis } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cardStore } from "../../cards/store.ts";
import { removeCategory, renameCategory, updateCategory } from "../../deck/model.ts";
import type { CategoryDef, Deck } from "../../deck/types.ts";
import { plural } from "../../format.ts";
import { MenuButton } from "../../ui/index.tsx";
import { useBuilder } from "./context.ts";
import { isType, moveCategory, ownTypes } from "./edits.ts";
import { groupKey, type Group } from "./grouping.ts";

export function GroupHead({ group }: { group: Group }) {
  const { deck, actions, collapsed, onCollapse, onAddTo } = useBuilder();
  const [editing, setEditing] = useState<"name" | "target" | null>(null);
  const { category, name, tagged, count } = group;
  const target = category?.target;
  /** Type groups can do all a category can: they become one with the first change. */
  const mine = category ?? (group.byCategory && group.board === "main" && isType(name) ? { name, inDeck: true, inPrice: true } satisfies CategoryDef : undefined);
  const change = (edit: (deck: Deck) => Deck, message?: string) => actions.edit((deck) => { const own = ownTypes(deck, name, cardStore.lookup); const next = edit(own); return next === own ? deck : next; }, message);
  const done = (value: string) => {
    setEditing(null);
    if (editing === "name" && value.trim() && value.trim() !== name) change((deck) => renameCategory(deck, name, value));
    const goal = Math.trunc(Number(value)) > 0 ? Math.trunc(Number(value)) : undefined;
    if (editing === "target" && goal !== target) change((deck) => updateCategory(deck, name, { target: goal }));
  };
  if (editing) return (
    <div className="db-group-head">
      <input className="input" autoFocus aria-label={editing === "name" ? `New name for ${name}` : `Target for ${name}`} type={editing === "name" ? "text" : "number"} min={0} max={250} maxLength={60}
        placeholder={editing === "target" ? "How many cards" : undefined} defaultValue={editing === "name" ? name : target}
        onFocus={(event) => event.target.select()} onBlur={(event) => done(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.stopPropagation(); setEditing(null); } }} />
    </div>
  );
  // A target is a goal for the deck, so the other boards only show their count.
  const goal = group.board === "main" ? target : undefined;
  const shown = goal ? tagged! : count;
  return (
    <div className="db-group-head">
      <h3 className="truncate" title={name}>{name}</h3>
      <span className="db-group-count num" data-met={goal && shown >= goal ? "" : undefined} title={goal ? `${shown} of ${goal} cards${tagged !== count ? `, ${tagged! - count} shown in other groups` : ""}` : undefined}>{goal ? `${shown}/${goal}` : count}</span>
      {category && !category.inDeck && <span className="small db-out">Not in deck</span>}
      {(mine || group.items.length > 0) && <MenuButton variant="ghost" className="icon db-group-menu" label={`Options for ${name}`} items={[
        mine && { label: "Add cards here", onSelect: () => onAddTo(name) },
        group.items.length > 0 && { label: "Select all", onSelect: () => actions.selectMany(group.items.map(({ entry }) => entry.id)) },
        group.items.length > 0 && { label: collapsed.has(groupKey(group)) ? "Expand" : "Collapse", onSelect: () => onCollapse(groupKey(group)) },
        mine && "separator",
        mine && { label: target ? "Change target" : "Set a target", onSelect: () => setEditing("target") },
        mine && { label: "Rename", onSelect: () => setEditing("name") },
        mine && { label: "Move earlier", disabled: category && deck.categories[0] === category, onSelect: () => change((deck) => moveCategory(deck, name, -1)) },
        mine && { label: "Move later", disabled: category && deck.categories.at(-1) === category, onSelect: () => change((deck) => moveCategory(deck, name, 1)) },
        mine && "separator",
        mine && { label: mine.inDeck ? "Leave out of deck" : "Count in deck", onSelect: () => change((deck) => updateCategory(deck, name, { inDeck: !mine.inDeck })) },
        mine && { label: mine.inPrice ? "Leave out of price" : "Count in price", onSelect: () => change((deck) => updateCategory(deck, name, { inPrice: !mine.inPrice })) },
        // A type can't be deleted: its cards would fall back into the same group.
        category && !isType(name) && "separator",
        category && !isType(name) && { label: "Delete category", danger: true, onSelect: () => actions.edit((deck) => removeCategory(deck, name), `Deleted ${name}. Its cards stay in the deck.`) },
      ]}><Ellipsis /></MenuButton>}
    </div>
  );
}

/** The cards of a group, or what stands in for them. */
export function GroupBody({ group, children }: { group: Group; children: ReactNode }) {
  const { collapsed, onCollapse } = useBuilder();
  if (!group.items.length) return <p className="db-hint small">Drag cards here</p>;
  if (!collapsed.has(groupKey(group))) return children;
  return <button type="button" className="db-hint small" aria-expanded={false} onClick={() => onCollapse(groupKey(group))}>Show {plural(group.count, "card")}</button>;
}
