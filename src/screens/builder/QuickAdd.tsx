import { Plus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { autocomplete, fetchByNames } from "../../cards/scryfall.ts";
import { cardStore } from "../../cards/store.ts";
import { Mana, toast } from "../../ui/index.tsx";
import { rankNames, useCardNames } from "../shared/import/useCardNames.ts";
import { useBuilder } from "./context.ts";
import { addCopies, copiesOf } from "./edits.ts";

/** "4 lightning bolt" or "4x lightning bolt". */
export function readQuickAdd(text: string): { qty: number; name: string } {
  const match = /^\s*(\d{1,3})\s*x?\s+(.*)$/i.exec(text);
  return match ? { qty: Math.max(1, Number(match[1])), name: match[2].trim() } : { qty: 1, name: text.trim() };
}

export function QuickAdd() {
  const { deck, actions } = useBuilder();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { qty, name } = readQuickAdd(text);
  const { names, error, current } = useCardNames(open ? name : "");
  const showing = open && name.length > 1 && names.length > 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || (event.target as Element).closest("input, textarea, select, dialog")) return;
      event.preventDefault();
      input.current?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // Card details for the list. A short pause keeps this to one request per search.
  const missing = names.filter((item) => !cardStore.getByName(item)).join("\n");
  useEffect(() => {
    if (!missing) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetchByNames(missing.split("\n").map((item) => ({ name: item })), abort.signal).then(({ cards }) => cardStore.put(cards, { persist: false }), () => { /* aborted */ });
    }, 280);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [missing]);

  /** Clears at once so the next card can be typed while this one is looked up. */
  const add = async (picked: string | undefined, board: "main" | "maybe") => {
    if (!name) return;
    setText("");
    setActive(0);
    try {
      const wanted = picked ?? rankNames(await autocomplete(name), name)[0];
      const card = wanted && (cardStore.getByName(wanted) ?? (await cardStore.resolveNames([{ name: wanted }])).matches[0]?.card);
      if (!card) return toast(`No card named "${name}"`, { tone: "bad" });
      actions.edit((current) => addCopies(current, card, { qty, board }));
      toast(`Added ${qty > 1 ? `${qty} ` : ""}${card.name}${board === "maybe" ? " to the maybeboard" : ""}`, { key: "added" });
    } catch (problem) {
      toast((problem as Error).message, { tone: "bad" });
    }
  };

  return (
    <div className="db-quick" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="input-icon"><Plus />
        <input ref={input} className="input" role="combobox" aria-label="Add a card by name" placeholder="Add a card, like 4 Forest" aria-expanded={showing} aria-controls={listId} aria-activedescendant={showing ? `${listId}-${active}` : undefined}
          autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" value={text}
          onFocus={() => setOpen(true)} onChange={(event) => { setText(event.target.value); setActive(0); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); void add(showing && (current || active) ? names[active] : undefined, event.shiftKey ? "maybe" : "main"); }
            else if (event.key === "Escape") { if (text) setText(""); else event.currentTarget.blur(); }
            else if (showing && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); setActive((active + (event.key === "ArrowDown" ? 1 : -1) + names.length) % names.length); }
          }} />
        {!text && <kbd>/</kbd>}
      </div>
      {showing && (
        <div className="db-quick-list">
          <ul id={listId} role="listbox" aria-label="Matching cards">{names.map((item, index) => {
            const card = cardStore.getByName(item);
            const own = card ? copiesOf(deck, card.oracleId) : 0;
            return (
              <li key={item} id={`${listId}-${index}`} role="option" aria-selected={index === active} onPointerMove={(event) => { if (event.movementX || event.movementY) setActive(index); }} onPointerDown={(event) => { event.preventDefault(); void add(item, event.shiftKey ? "maybe" : "main"); }}>
                <span className="db-quick-art" style={card?.faces[0].art ? { backgroundImage: `url("${card.faces[0].art}")` } : undefined} />
                <span className="db-quick-name"><span className="truncate">{item}</span><span className="small muted truncate">{card?.faces[0].typeLine}</span></span>
                {own > 0 && <span className="small muted">{own} in deck</span>}
                {card && <Mana cost={card.faces[0].manaCost} />}
              </li>
            );
          })}</ul>
          <p className="small muted db-quick-keys"><kbd>Enter</kbd> adds, <kbd>Shift</kbd> <kbd>Enter</kbd> adds to the maybeboard</p>
        </div>
      )}
      {open && error && name.length > 1 && <div className="db-quick-list"><p className="small db-warn">{error}</p></div>}
    </div>
  );
}
