import { CircleAlert, Copy, Ellipsis, FlaskConical, FolderPlus, Hand, History, ListTree, Scale, Share, SquarePen, Swords, TextCursorInput, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { navigate } from "../../app/router.ts";
import { useSettings } from "../../app/settings.ts";
import { cardStore } from "../../cards/store.ts";
import type { BracketEstimate } from "../../deck/bracket.ts";
import { FORMATS, type DeckIssue } from "../../deck/formats.ts";
import { library } from "../../deck/library.ts";
import type { DeckStats } from "../../deck/stats.ts";
import type { Deck, FormatId } from "../../deck/types.ts";
import { Button, MenuButton, useMedia } from "../../ui/index.tsx";
import { money } from "./edits.ts";
import { BracketReasons } from "./InsightsPanel.tsx";
import { Issues } from "./Issues.tsx";
import { PopoverButton } from "./Popover.tsx";
import type { Edit } from "./useDeckEditor.ts";

export type DialogName = "export" | "history" | "compare" | "details" | "text" | "import" | "hand" | "category" | "view";

export const coverArt = (deck: Deck) => {
  const entry = deck.entries.find((item) => item.id === deck.coverEntryId) ?? deck.entries.find((item) => item.board === "commander") ?? deck.entries[0];
  return entry && cardStore.lookup(entry)?.faces[0].art;
};

export function BuilderHeader({ deck, edit, issues, stats, bracket, onIssue, onDialog, onCategorize, onDuplicate, onDelete }: {
  deck: Deck; edit: Edit; issues: readonly DeckIssue[]; stats: DeckStats; bracket: BracketEstimate | null;
  onIssue: (issue: DeckIssue) => void; onDialog: (name: DialogName) => void; onCategorize: () => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const { currency } = useSettings();
  const [name, setName] = useState(deck.name);
  useEffect(() => setName(deck.name), [deck.name]);
  const art = coverArt(deck);
  const rules = FORMATS[deck.format];
  const roomy = useMedia("(min-width: 1321px)");
  const phone = useMedia("(max-width: 720px)");
  return (
    <header className="db-head">
      <button type="button" className="db-cover" aria-label="Deck details" onClick={() => onDialog("details")} style={art ? { backgroundImage: `url("${art}")` } : undefined} />
      <div className="db-title">
        <h1><input aria-label="Deck name" value={name} maxLength={120} spellCheck={false} onChange={(event) => setName(event.target.value)} onFocus={(event) => { if (name === "New deck") event.target.select(); }}
          onBlur={() => { if (name.trim()) edit((current) => (current.name === name.trim() ? current : { ...current, name: name.trim() })); else setName(deck.name); }}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setName(deck.name); }} /></h1>
        <div className="db-meta">
          <select className="db-plain" aria-label="Format" value={deck.format} onChange={(event) => edit((current) => ({ ...current, format: event.target.value as FormatId }))}>{Object.entries(FORMATS).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}</select>
          <span className="db-stat num" data-off={stats.cards < rules.min || (rules.max !== null && stats.cards > rules.max) || undefined}><span className="sr-only">Cards in deck </span><strong>{stats.cards}</strong>/{rules.min}</span>
          <Issues deck={deck} issues={issues.filter((issue) => issue.code !== "loading")} edit={edit} onShow={onIssue} />
          <span className="db-stat num">{money(stats.price[currency], currency, phone)}</span>
          {bracket && stats.cards > 0 && <PopoverButton label={<>Bracket {bracket.bracket}</>}><div className="db-pop-body"><strong>Bracket {bracket.bracket}, {bracket.name}</strong><BracketReasons bracket={bracket} /></div></PopoverButton>}
          <SaveState />
        </div>
      </div>
      <div className="db-actions">
        <Button variant="ghost" className="db-wide" onClick={() => onDialog("hand")}><Hand />Sample hand</Button>
        <Button variant="ghost" className="db-wide" onClick={() => onDialog("export")}><Share />Export</Button>
        <MenuButton variant="ghost" className="icon" label="More" items={[
          { label: "Deck details", icon: <SquarePen />, onSelect: () => onDialog("details") },
          { label: "Edit as text", icon: <TextCursorInput />, onSelect: () => onDialog("text") },
          { label: "Import cards", icon: <Upload />, onSelect: () => onDialog("import") },
          !roomy && { label: "Export", icon: <Share />, onSelect: () => onDialog("export") },
          !roomy && { label: "Sample hand", icon: <Hand />, onSelect: () => onDialog("hand") },
          "separator",
          { label: "Categorize by role", icon: <ListTree />, onSelect: onCategorize },
          phone && { label: "New category", icon: <FolderPlus />, onSelect: () => onDialog("category") },
          "separator",
          { label: "History", icon: <History />, onSelect: () => onDialog("history") },
          { label: "Compare", icon: <Scale />, onSelect: () => onDialog("compare") },
          { label: "Duplicate", icon: <Copy />, onSelect: onDuplicate },
          "separator",
          { label: "Delete deck", icon: <Trash2 />, danger: true, onSelect: onDelete },
        ]}><Ellipsis /></MenuButton>
        <Button className="db-test" onClick={() => navigate({ name: "test", deck: deck.id })}><FlaskConical />Test</Button>
        <Button variant={stats.cards ? "primary" : undefined} onClick={() => navigate({ name: "play", deck: deck.id })}><Swords />Play</Button>
      </div>
    </header>
  );
}

function SaveState() {
  const state = library.saveState();
  if (state === "error") return <button type="button" className="db-stat db-warn" onClick={() => void library.flush()}><CircleAlert />Not saved, try again</button>;
  return <span className="db-saved" role="status">{state === "saving" ? "Saving" : "Saved"}</span>;
}
