import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { removeCategory, renameCategory, updateCategory } from "../../deck/model.ts";
import { MenuButton } from "../../ui/index.tsx";
import { useBuilder } from "./context.ts";
import { moveCategory } from "./edits.ts";
import type { Group } from "./grouping.ts";

export function GroupHead({ group }: { group: Group }) {
  const { deck, actions } = useBuilder();
  const [editing, setEditing] = useState<"name" | "target" | null>(null);
  const { category, name, tagged, count } = group;
  const target = category?.target;
  const done = (value: string) => {
    setEditing(null);
    if (!category) return;
    if (editing === "name" && value.trim() && value.trim() !== name) actions.edit((deck) => renameCategory(deck, name, value));
    if (editing === "target") actions.edit((deck) => updateCategory(deck, name, { target: Math.trunc(Number(value)) > 0 ? Math.trunc(Number(value)) : undefined }));
  };
  if (editing) return (
    <div className="db-group-head">
      <input className="input" autoFocus aria-label={editing === "name" ? `New name for ${name}` : `Target for ${name}`} type={editing === "name" ? "text" : "number"} min={0} max={250} maxLength={60}
        placeholder={editing === "target" ? "How many cards" : undefined} defaultValue={editing === "name" ? name : target}
        onFocus={(event) => event.target.select()} onBlur={(event) => done(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.stopPropagation(); setEditing(null); } }} />
    </div>
  );
  const shown = target ? tagged! : count;
  return (
    <div className="db-group-head">
      <h3 className="truncate" title={name}>{name}</h3>
      <span className="db-group-count num" data-met={target && shown >= target ? "" : undefined} title={target ? `${shown} of ${target} cards${tagged !== count ? `, ${tagged! - count} shown in other groups` : ""}` : undefined}>{target ? `${shown}/${target}` : count}</span>
      {category && !category.inDeck && <span className="small db-out">Not in deck</span>}
      {(category || group.items.length > 0) && <MenuButton variant="ghost" className="icon db-group-menu" label={`Options for ${name}`} items={[
        group.items.length > 0 && { label: "Select all", onSelect: () => actions.selectMany(group.items.map(({ entry }) => entry.id)) },
        category && { label: "Rename", onSelect: () => setEditing("name") },
        category && { label: target ? "Change target" : "Set a target", onSelect: () => setEditing("target") },
        category && { label: "Move earlier", disabled: deck.categories[0] === category, onSelect: () => actions.edit((deck) => moveCategory(deck, name, -1)) },
        category && { label: "Move later", disabled: deck.categories.at(-1) === category, onSelect: () => actions.edit((deck) => moveCategory(deck, name, 1)) },
        category && "separator",
        category && { label: category.inDeck ? "Leave out of deck" : "Count in deck", onSelect: () => actions.edit((deck) => updateCategory(deck, name, { inDeck: !category.inDeck })) },
        category && { label: category.inPrice ? "Leave out of price" : "Count in price", onSelect: () => actions.edit((deck) => updateCategory(deck, name, { inPrice: !category.inPrice })) },
        category && "separator",
        category && { label: "Delete category", danger: true, onSelect: () => actions.edit((deck) => removeCategory(deck, name), `Deleted ${name}. Its cards stay in the deck.`) },
      ]}><Ellipsis /></MenuButton>}
    </div>
  );
}
