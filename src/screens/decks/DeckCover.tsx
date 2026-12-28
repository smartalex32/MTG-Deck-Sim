import { Copy, Ellipsis, FlaskConical, FolderOpen, Share, Swords, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { href, navigate } from "../../app/router.ts";
import { cardStore } from "../../cards/store.ts";
import { COLORS, type Color } from "../../cards/types.ts";
import { FORMATS } from "../../deck/formats.ts";
import { library } from "../../deck/library.ts";
import { deckSize, duplicateDeck } from "../../deck/model.ts";
import type { Deck } from "../../deck/types.ts";
import { Mana, MenuButton, toast } from "../../ui/index.tsx";

export function coverEntry(deck: Deck) {
  return deck.entries.find((entry) => entry.id === deck.coverEntryId) ?? deck.entries.find((entry) => entry.board === "commander") ?? deck.entries[0];
}

/** The commander's colour identity, or the colours of the cards. */
export function deckColors(deck: Deck): Color[] {
  const leaders = deck.entries.filter((entry) => entry.board === "commander");
  const found = new Set((leaders.length ? leaders : deck.entries.filter((entry) => entry.board === "main")).flatMap((entry) => cardStore.lookup(entry)?.colorIdentity ?? []));
  return COLORS.filter((color) => found.has(color));
}

const UNITS = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3600], ["minute", 60]] as const;
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function ago(date: string): string {
  const seconds = (Date.now() - Date.parse(date)) / 1000;
  const unit = UNITS.find(([, size]) => seconds >= size);
  return unit ? relative.format(-Math.floor(seconds / unit[1]), unit[0]) : "just now";
}

export function removeDeck(deck: Deck) {
  library.remove(deck.id);
  toast(`Deleted ${deck.name}`, { action: { label: "Undo", run: () => library.restore(deck.id) } });
}

export function DeckCover({ deck, onExport, onMove }: { deck: Deck; onExport: () => void; onMove: () => void }) {
  const [failed, setFailed] = useState("");
  const entry = coverEntry(deck);
  const art = entry && cardStore.lookup(entry)?.faces[0].art;
  const colors = deckColors(deck);
  const size = deckSize(deck);
  return (
    <li className="dk-cover">
      <a href={href({ name: "deck", id: deck.id })}>
        <span className="dk-art">{art && art !== failed ? <img src={art} alt="" loading="lazy" decoding="async" onError={() => setFailed(art)} /> : <span className="dk-blank">{entry?.name ?? "No cards yet"}</span>}</span>
        <span className="dk-name"><strong className="truncate" title={deck.name}>{deck.name}</strong>{colors.length > 0 && <Mana cost={colors.map((color) => `{${color}}`).join("")} />}</span>
        <span className="dk-meta small muted num"><span>{FORMATS[deck.format].name}, {size} card{size === 1 ? "" : "s"}</span><span>{ago(deck.updatedAt)}</span>{deck.unresolved.length > 0 && <span className="dk-fix"><TriangleAlert />{deck.unresolved.length} to fix</span>}</span>
      </a>
      <MenuButton className="icon dk-more" label={`Actions for ${deck.name}`} items={[
        { label: "Play", icon: <Swords />, onSelect: () => navigate({ name: "play", deck: deck.id }) },
        { label: "Test", icon: <FlaskConical />, onSelect: () => navigate({ name: "test", deck: deck.id }) },
        "separator",
        { label: "Export", icon: <Share />, onSelect: onExport },
        { label: "Duplicate", icon: <Copy />, onSelect: () => { const copy = library.save(duplicateDeck(deck)); toast(`Added ${copy.name}`, { action: { label: "Undo", run: () => library.remove(copy.id) } }); } },
        { label: "Move to folder", icon: <FolderOpen />, onSelect: onMove },
        "separator",
        { label: "Delete", icon: <Trash2 />, danger: true, onSelect: () => removeDeck(deck) },
      ]}><Ellipsis /></MenuButton>
    </li>
  );
}
