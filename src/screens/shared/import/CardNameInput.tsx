import { Search } from "lucide-react";
import { useId, useState } from "react";
import { useCardNames } from "./useCardNames.ts";

/** Opens the list in the top layer beside its field, so a scrolling dialog can't cut it off and it leaves the dialog's buttons free. */
function place(list: HTMLUListElement) {
  const follow = () => {
    const field = list.parentElement!.getBoundingClientRect();
    const below = field.bottom + 4;
    const floor = list.closest("dialog")?.querySelector(".dialog-foot")?.getBoundingClientRect().top ?? innerHeight;
    const above = field.top - 4 - list.offsetHeight;
    list.style.width = `${Math.max(field.width, 220)}px`;
    list.style.left = `${Math.max(8, Math.min(field.left, innerWidth - list.offsetWidth - 8))}px`;
    list.style.top = `${below + list.offsetHeight > floor - 4 && above > 8 ? above : Math.min(below, innerHeight - 8 - list.offsetHeight)}px`;
  };
  if (!list.matches(":popover-open")) list.showPopover();
  follow();
  addEventListener("scroll", follow, true);
  return () => removeEventListener("scroll", follow, true);
}

/** Finds one card by name. */
export function CardNameInput({ label, initial = "", onPick }: { label: string; initial?: string; onPick: (name: string) => void }) {
  const [query, setQuery] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { names, error } = useCardNames(open ? query : "");
  const listId = useId();
  const pick = (name: string) => { setOpen(false); setQuery(name); onPick(name); };
  const showing = open && names.length > 0;
  return (
    <div className="im-pick" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="input-icon"><Search />
        <input className="input" role="combobox" aria-label={label} placeholder="Search for a card" aria-expanded={showing} aria-controls={listId} aria-activedescendant={showing ? `${listId}-${active}` : undefined}
          autoComplete="off" spellCheck={false} value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true); }}
          onKeyDown={(event) => {
            if (!showing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActive((active + (event.key === "ArrowDown" ? 1 : -1) + names.length) % names.length); }
            else if (event.key === "Enter") { event.preventDefault(); pick(names[active] ?? names[0]); }
            else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); }
          }} />
      </div>
      {showing && <ul ref={(list) => (list ? place(list) : undefined)} popover="manual" id={listId} role="listbox" aria-label="Matching cards" className="im-options">
        {names.map((name, index) => <li key={name} id={`${listId}-${index}`} role="option" aria-selected={index === active} onPointerDown={(event) => { event.preventDefault(); pick(name); }} onPointerMove={(event) => { if (event.movementX || event.movementY) setActive(index); }}>{name}</li>)}
      </ul>}
      {open && error && <p className="small im-bad">{error}</p>}
    </div>
  );
}
