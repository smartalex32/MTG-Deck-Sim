import { Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { autocomplete, fetchByNames } from "../../cards/scryfall.ts";
import { nameKey } from "../../cards/names.ts";
import { cardStore } from "../../cards/store.ts";
import { copyLimit } from "../../deck/formats.ts";
import { Button, Mana, toast } from "../../ui/index.tsx";
import { rankNames, useCardNames } from "../shared/import/useCardNames.ts";
import { useBuilder } from "./context.ts";
import { addCopies, addToGroup, copiesOf, misfit, placeEntries } from "./edits.ts";

/** "4 lightning bolt" or "4x lightning bolt". */
export function readQuickAdd(text: string): { qty: number; name: string } {
  const match = /^\s*(\d{1,3})\s*x?\s+(.*)$/i.exec(text);
  return match ? { qty: Math.max(1, Number(match[1])), name: match[2].trim() } : { qty: 1, name: text.trim() };
}

/** `into` sends every card to one category until it is cleared. */
export function QuickAdd({ into, onClear }: { into: { readonly category: string } | null; onClear: () => void }) {
  const { deck, actions } = useBuilder();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { qty, name } = readQuickAdd(text);
  const { names: found, error, current } = useCardNames(open ? name : "");
  const reason = (item: string) => { const card = cardStore.getByName(item); return card ? misfit(deck, card, cardStore.lookup) : null; };
  // Cards the deck can't play go last, unless the name is typed in full.
  const place = (item: string) => (nameKey(item) === nameKey(name) ? 0 : reason(item) ? 2 : 1);
  const names = [...found].sort((a, b) => place(a) - place(b));
  const active = Math.max(0, names.indexOf(marked ?? ""));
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
  useEffect(() => { if (into) input.current?.focus(); }, [into]);

  // Card details for the list. A short pause keeps this to one request per search.
  const missing = found.filter((item) => !cardStore.getByName(item)).join("\n");
  useEffect(() => {
    if (!missing) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetchByNames(missing.split("\n").map((item) => ({ name: item })), abort.signal).then(({ cards }) => cardStore.put(cards, { persist: false }), () => { /* aborted */ });
    }, 120);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [missing]);

  /** Clears at once so the next card can be typed while this one is looked up. */
  const add = async (picked: string | undefined, board: "main" | "maybe") => {
    if (!name) return;
    setText("");
    setMarked(null);
    try {
      const wanted = picked ?? rankNames(await autocomplete(name), name)[0];
      const card = wanted && (cardStore.getByName(wanted) ?? (await cardStore.resolveNames([{ name: wanted }])).matches[0]?.card);
      if (!card) return toast(`No card named "${name}"`, { tone: "bad" });
      const total = copiesOf(deck, card.oracleId) + qty;
      const limit = copyLimit(card, deck.format);
      const own = deck.entries.find((entry) => entry.oracleId === card.oracleId && entry.board === "main");
      if (into && board === "main" && own && total > limit) {
        actions.edit((current) => placeEntries(current, [own.id], "main", into.category, cardStore.lookup));
        return toast(`${card.name} is in ${into.category}`, { key: "added" });
      }
      const added = `Added ${qty > 1 ? `${qty} ` : ""}${card.name}${board === "maybe" ? " to the maybeboard" : into ? ` to ${into.category}` : ""}`;
      const why = misfit(deck, card, cardStore.lookup);
      const warning = board === "maybe" ? "" : why ? `${why} in this deck.` : total > limit ? `That makes ${total}, and this format allows ${limit}.` : "";
      actions.edit((current) => (into && board === "main" ? addToGroup(current, card, board, into.category, cardStore.lookup, qty) : addCopies(current, card, { qty, board })), warning && `${added}. ${warning}`);
      if (!warning) toast(added, { key: "added" });
    } catch (problem) {
      toast((problem as Error).message, { tone: "bad" });
    }
  };

  return (
    <div className="db-quick" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      {into && <Button className="db-into" aria-label={`Adding to ${into.category}. Stop`} title="Add to the deck instead" onClick={onClear}><span className="truncate">{into.category}</span><X /></Button>}
      <div className="input-icon"><Plus />
        <input ref={input} className="input" role="combobox" aria-label="Add a card by name" placeholder={into ? "Add cards here" : "Add a card, like 4 Forest"} aria-expanded={showing} aria-controls={listId} aria-activedescendant={showing ? `${listId}-${active}` : undefined}
          autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" value={text}
          onFocus={() => setOpen(true)} onChange={(event) => { setText(event.target.value); setMarked(null); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); void add(showing && (current || marked) ? names[active] : undefined, event.shiftKey ? "maybe" : "main"); }
            else if (event.key === "Escape") { if (text) setText(""); else if (into) onClear(); else event.currentTarget.blur(); }
            else if (showing && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); setMarked(names[(active + (event.key === "ArrowDown" ? 1 : -1) + names.length) % names.length]); }
          }} />
        {!text && <kbd>/</kbd>}
      </div>
      {showing && (
        <div className="db-quick-list">
          <ul id={listId} role="listbox" aria-label="Matching cards">{names.map((item, index) => {
            const card = cardStore.getByName(item);
            const own = card ? copiesOf(deck, card.oracleId) : 0;
            return (
              <li key={item} id={`${listId}-${index}`} role="option" aria-selected={index === active} onPointerMove={(event) => { if (event.movementX || event.movementY) setMarked(item); }} onPointerDown={(event) => { event.preventDefault(); void add(item, event.shiftKey ? "maybe" : "main"); }}>
                <span className="db-quick-art" style={card?.faces[0].art ? { backgroundImage: `url("${card.faces[0].art}")` } : undefined} />
                <span className="db-quick-name"><span className="truncate">{item}</span><span className="small muted truncate">{card?.faces[0].typeLine}</span></span>
                {reason(item) && <span className="small db-warn">{reason(item)}</span>}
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
