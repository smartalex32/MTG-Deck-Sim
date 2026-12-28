import { ChevronDown, Crown, Import, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { navigate } from "../../app/router.ts";
import { useSettings } from "../../app/settings.ts";
import { cardStore } from "../../cards/store.ts";
import type { CardData } from "../../cards/types.ts";
import { estimateBracket } from "../../deck/bracket.ts";
import { checkDeck, FORMATS, type DeckIssue } from "../../deck/formats.ts";
import { library } from "../../deck/library.ts";
import { addCategory, dropUnresolved, duplicateDeck, resolveUnresolved } from "../../deck/model.ts";
import { deckStats } from "../../deck/stats.ts";
import type { Board, Deck } from "../../deck/types.ts";
import { Button, IconButton, Menu, Segmented, toast, useMedia, type MenuAnchor } from "../../ui/index.tsx";
import { ImportDialog } from "../shared/import/ImportDialog.tsx";
import { UnresolvedList } from "../shared/import/UnresolvedList.tsx";
import { BuilderHeader, type DialogName } from "./BuilderHeader.tsx";
import { BulkBar } from "./BulkBar.tsx";
import { CardSheet } from "./CardSheet.tsx";
import { CategoryDialog, NewCategoryDialog } from "./CategoryEditor.tsx";
import { BuilderContext } from "./context.ts";
import { DetailsDialog, TextEditDialog } from "./DeckDialogs.tsx";
import { useCardDrag } from "./drag.ts";
import { addCommander, addCopies, autoCategory, categoriseByRole, placeEntries, removeEntries, sameName } from "./edits.ts";
import { BOARD_NAMES, entryMenu } from "./entry-actions.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { groupBoard, type Group } from "./grouping.ts";
import { CompareDialog, HistoryDialog } from "./HistoryDialog.tsx";
import { InsightsPanel, type Focus } from "./InsightsPanel.tsx";
import { SampleHand } from "./SampleHand.tsx";
import { SearchPanel } from "./SearchPanel.tsx";
import { SuggestionsPanel } from "./SuggestionsPanel.tsx";
import { PhoneBar, Toolbar, ViewDialog } from "./Toolbar.tsx";
import { useCardActions } from "./useCardActions.ts";
import type { useDeckEditor } from "./useDeckEditor.ts";
import { useViewPrefs, type Panel } from "./view-prefs.ts";
import { GridView, ListView, StacksView, TextView } from "./views.tsx";

export function Builder({ deck, editor }: { deck: Deck; editor: ReturnType<typeof useDeckEditor> }) {
  useSyncExternalStore(cardStore.subscribe, cardStore.version);
  const cardVersion = cardStore.version();
  const { edit, undo, redo } = editor;
  const { currency } = useSettings();
  const [prefs, setPrefs] = useViewPrefs(deck.id);
  const wide = useMedia("(min-width: 1100px)");
  const [narrowPanel, setNarrowPanel] = useState<Panel | null>(null);
  const [initialPanel] = useState<Panel>(() => (deck.entries.length < 40 ? "search" : "insights"));
  const panel = wide ? (prefs.panel === undefined ? initialPanel : prefs.panel) : narrowPanel;
  const setPanel = (next: Panel | null) => (wide ? setPrefs({ panel: next }) : setNarrowPanel(next));
  const [sheet, setSheet] = useState<{ entry?: string; card?: CardData } | null>(null);
  const [menu, setMenu] = useState<{ id: string; anchor: MenuAnchor } | null>(null);
  const [categorising, setCategorising] = useState<readonly string[] | null>(null);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const { actions, selected, clear } = useCardActions(root, { deck, edit, openSheet: setSheet, openMenu: (id, anchor) => setMenu({ id, anchor }), categorise: setCategorising });
  useEffect(() => { void cardStore.ensureDeck(deck); }, []);

  const stats = useMemo(() => deckStats(deck, cardStore.lookup), [deck, cardVersion]);
  const issues = useMemo(() => checkDeck(deck, cardStore.lookup), [deck, cardVersion]);
  const bracket = useMemo(() => (deck.format === "commander" ? estimateBracket(deck, cardStore.lookup) : null), [deck, cardVersion]);
  const flagged = useMemo(() => new Set(issues.filter((issue) => /^(banned|not-legal|copies|restricted|color-identity|bad-commander|bad-pair)$/.test(issue.code)).flatMap((issue) => issue.entryIds)), [issues]);
  const only = focus && !focus.highlight ? focus.ids : null;
  const boards = useMemo(() => {
    const options = { group: prefs.group, sort: prefs.sort, down: prefs.down, currency, only };
    const of = (board: Board) => groupBoard(deck, board, cardStore.lookup, options);
    return { main: [...of("commander"), ...of("main")], side: of("side"), maybe: of("maybe") };
  }, [deck, cardVersion, prefs.group, prefs.sort, prefs.down, currency, only]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // An empty search box has nothing of its own to undo.
      const field = (event.target as Element).closest<HTMLInputElement>("input, textarea, select");
      if (field?.value || (event.target as Element).closest("dialog")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      if (event.key === "Escape") { clear(); setFocus(null); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [undo, redo, clear]);

  useCardDrag(root, {
    describe: (key) => {
      if (key.startsWith("card:")) return { image: cardStore.get(key.slice(5))?.faces[0].image ?? "", count: 1 };
      const entry = deck.entries.find((item) => item.id === key);
      return entry ? { image: cardStore.lookup(entry)?.faces[0].image ?? "", count: selected.has(key) ? selected.size : 1 } : null;
    },
    onDrop: (key, target) => {
      const [board, name = ""] = target.split("|") as [Board | "remove", string?];
      const category = prefs.group === "category" && name && name !== "Loading" ? name : null;
      if (key.startsWith("card:")) {
        const card = cardStore.get(key.slice(5));
        if (!card || board === "remove") return;
        const own = category !== null && (deck.categories.some((item) => sameName(item.name, category)) || !sameName(autoCategory(card), category));
        return edit((current) => (board === "commander" ? addCommander(current, card, cardStore.lookup) : addCopies(current, card, { board, ...(own && { categories: [category] }) })));
      }
      const ids = selected.has(key) ? [...selected] : [key];
      if (board === "remove") { clear(); return edit((current) => removeEntries(current, ids), `Removed ${ids.length === 1 ? deck.entries.find((entry) => entry.id === key)?.name : `${ids.length} cards`}`); }
      edit((current) => placeEntries(current, ids, board, category, cardStore.lookup));
    },
  });

  const showIssue = (issue: DeckIssue) => {
    if (issue.code === "unresolved") return root.current!.querySelector("#db-unresolved")?.scrollIntoView({ block: "center" });
    setFocus({ key: `issue:${issue.code}`, label: issue.message, ids: new Set(issue.entryIds), highlight: true });
    requestAnimationFrame(() => root.current?.querySelector(`[data-entry="${issue.entryIds[0]}"]`)?.scrollIntoView({ block: "center" }));
  };
  const categorise = () => {
    const { count } = categoriseByRole(deck, cardStore.lookup);
    if (!count) return toast("Every card has a category, or no clear role.");
    edit((current) => categoriseByRole(current, cardStore.lookup).deck, `Categorised ${count} card${count === 1 ? "" : "s"}`);
    setPrefs({ group: "category" });
  };
  const duplicate = () => { const copy = library.save(duplicateDeck(deck)); navigate({ name: "deck", id: copy.id }); toast(`This is the copy, ${copy.name}`); };
  const removeDeck = () => { library.remove(deck.id); navigate({ name: "decks" }); toast(`Deleted ${deck.name}`, { action: { label: "Undo", run: () => library.restore(deck.id) } }); };
  const close = useCallback(() => setDialog(null), []);

  const rules = FORMATS[deck.format];
  const view = (groups: readonly Group[]) => {
    const props = { groups, size: prefs.size, selected, highlight: focus?.highlight ? focus.ids : null, issues: flagged };
    if (prefs.view === "grid") return <GridView {...props} />;
    if (prefs.view === "text") return <TextView {...props} />;
    if (prefs.view === "list") return <ListView {...props} sort={prefs.sort} down={prefs.down} onSort={(sort) => setPrefs(sort === prefs.sort ? { down: !prefs.down } : { sort, down: false })} />;
    return <StacksView {...props} />;
  };
  const count = (groups: readonly Group[]) => groups.reduce((sum, group) => sum + group.count, 0);
  const sideCount = count(boards.side);
  const maybeCount = count(boards.maybe);
  const picked = deck.entries.filter((entry) => selected.has(entry.id));
  const menuEntry = menu && deck.entries.find((entry) => entry.id === menu.id);
  const sheetEntry = sheet?.entry ? deck.entries.find((entry) => entry.id === sheet.entry) : undefined;
  const context = useMemo(() => ({ deck, actions }), [deck, actions]);
  const needsCommander = rules.commander && !deck.entries.some((entry) => entry.board === "commander");

  return (
    <BuilderContext value={context}>
      <div ref={root} className="db" data-panel={panel ?? undefined}>
        <BuilderHeader deck={deck} edit={edit} issues={issues} stats={stats} bracket={bracket} onIssue={showIssue} onDialog={setDialog} onCategorise={categorise} onDuplicate={duplicate} onDelete={removeDeck} />
        <Toolbar prefs={prefs} onChange={setPrefs} panel={panel} onPanel={setPanel} editor={editor} />
        <div className="db-board scroll" data-scroller>
          {focus && <p className="db-focus" role="status"><span>{focus.label}</span><Button onClick={() => setFocus(null)}><X />Show all cards</Button></p>}
          {deck.unresolved.length > 0 && <section id="db-unresolved" className="db-unresolved"><h2>{deck.unresolved.length} line{deck.unresolved.length === 1 ? "" : "s"} to fix</h2>
            <UnresolvedList lines={deck.unresolved} onResolve={(id, card) => edit((current) => resolveUnresolved(current, id, card))} onDrop={(id) => edit((current) => dropUnresolved(current, id), "Line removed")} /></section>}
          {needsCommander && deck.entries.length > 0 && !only && (
            <button type="button" className="db-lead" data-drop="commander|" onClick={() => setPanel("search")}><Crown /><span><strong>Choose a commander</strong><span className="muted">Your card search then shows only what fits its colours.</span></span></button>
          )}
          {deck.entries.length ? view(boards.main) : (
            <div className="empty" data-drop="main|"><h2>{needsCommander ? "Choose a commander" : "No cards yet"}</h2><p>Pick one from the search, type a name above, or bring a list you already have.</p><div className="row wrap">{panel !== "search" && <Button onClick={() => setPanel("search")}><Search />Find cards</Button>}<Button onClick={() => setDialog("import")}><Import />Import a list</Button></div></div>
          )}
          {(rules.sideboard > 0 || sideCount > 0) && (deck.entries.length > 0) && (
            <section className="db-extra"><h2>Sideboard <span className="muted num">{sideCount}{rules.sideboard > 0 && `/${rules.sideboard}`}</span></h2>
              {sideCount ? view(boards.side) : <p className="db-hint small" data-drop="side|">Drag cards here</p>}</section>
          )}
          {maybeCount > 0 && (
            <section className="db-extra"><h2><button type="button" aria-expanded={prefs.maybeOpen} onClick={() => setPrefs({ maybeOpen: !prefs.maybeOpen })}><ChevronDown />Maybeboard <span className="muted num">{maybeCount}</span></button></h2>
              {prefs.maybeOpen && view(boards.maybe)}</section>
          )}
        </div>
        {panel && (
          <aside className="db-panel" aria-label="Card tools">
            <div className="db-panel-head">
              {panel === "insights" ? <h2>Insights</h2> : <Segmented label="Find cards" value={panel} onChange={setPanel} options={[{ value: "search", label: "Search" }, { value: "suggestions", label: "Suggestions" }]} />}
              <span className="spacer" /><IconButton label="Close panel" onClick={() => setPanel(null)}><X /></IconButton>
            </div>
            {panel === "search" && <SearchPanel />}
            {panel === "suggestions" && <SuggestionsPanel onFindCommander={() => setPanel("search")} />}
            {panel === "insights" && <InsightsPanel stats={stats} bracket={bracket} focus={focus} onFocus={(next) => { setFocus(next); if (next && !wide) setNarrowPanel(null); }} />}
          </aside>
        )}
        <PhoneBar onPanel={setNarrowPanel} onDialog={setDialog} />
        {picked.length > 0 && <BulkBar entries={picked} onClear={clear} />}
        <div className="db-dock">{([...(rules.commander ? ["commander"] : []), "main", "side", "maybe"] as Board[]).map((board) => <span key={board} data-dock data-drop={`${board}|`}>{BOARD_NAMES[board]}</span>)}<span data-dock data-drop="remove|">Remove</span></div>
      </div>
      {menu && menuEntry && <Menu anchor={menu.anchor} items={entryMenu(deck, menuEntry, actions)} onClose={() => setMenu(null)} />}
      {sheet && (sheet.card || sheetEntry) && <CardSheet entry={sheetEntry} card={sheet.card} onClose={() => setSheet(null)} />}
      {categorising && <CategoryDialog ids={categorising} onClose={() => setCategorising(null)} />}
      {dialog === "category" && <NewCategoryDialog onClose={close} onAdd={(name, target) => { edit((current) => addCategory(current, name, { target })); setPrefs({ group: "category" }); }} />}
      {dialog === "export" && <ExportDialog deck={deck} onClose={close} />}
      {dialog === "history" && <HistoryDialog deck={deck} onRestore={(id) => void editor.restore(id)} onClose={close} />}
      {dialog === "compare" && <CompareDialog deck={deck} onClose={close} />}
      {dialog === "details" && <DetailsDialog deck={deck} edit={edit} onClose={close} />}
      {dialog === "text" && <TextEditDialog deck={deck} edit={edit} onClose={close} />}
      {dialog === "hand" && <SampleHand deck={deck} onClose={close} />}
      {dialog === "view" && <ViewDialog prefs={prefs} onChange={setPrefs} onClose={close} />}
      {dialog === "import" && <ImportDialog into={deck} onImport={(next) => edit(() => next, "Cards imported")} onClose={close} />}
    </BuilderContext>
  );
}
