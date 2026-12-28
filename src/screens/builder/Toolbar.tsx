import { ArrowDown, ArrowUp, ChartColumn, FlaskConical, FolderPlus, Hand, LayoutGrid, Layers2, List, Redo2, Search, SlidersHorizontal, Text, Undo2 } from "lucide-react";
import { navigate } from "../../app/router.ts";
import { Button, Dialog, IconButton, Segmented } from "../../ui/index.tsx";
import { GROUPS, SORTS, type GroupBy, type SortBy } from "./grouping.ts";
import { QuickAdd } from "./QuickAdd.tsx";
import type { Panel, ViewMode, ViewPrefs } from "./view-prefs.ts";
import type { DialogName } from "./BuilderHeader.tsx";
import type { useDeckEditor } from "./useDeckEditor.ts";

interface Props { prefs: ViewPrefs; onChange: (patch: Partial<ViewPrefs>) => void }

const VIEWS = [
  { value: "stacks", label: <Layers2 />, title: "Stacks" }, { value: "grid", label: <LayoutGrid />, title: "Grid" },
  { value: "list", label: <List />, title: "List" }, { value: "text", label: <Text />, title: "Text" },
] as const satisfies readonly { value: ViewMode; label: unknown; title: string }[];

function ViewControls({ prefs, onChange }: Props) {
  return (
    <>
      <Segmented label="View" value={prefs.view} options={VIEWS} onChange={(view) => onChange({ view })} />
      <label className="db-select"><span>Group</span><select className="db-plain" value={prefs.group} onChange={(event) => onChange({ group: event.target.value as GroupBy })}>{Object.entries(GROUPS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <span className="db-select"><label><span>Sort</span><select className="db-plain" value={prefs.sort} onChange={(event) => onChange({ sort: event.target.value as SortBy })}>{Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <IconButton label={prefs.down ? "Highest first" : "Lowest first"} onClick={() => onChange({ down: !prefs.down })}>{prefs.down ? <ArrowDown /> : <ArrowUp />}</IconButton></span>
      {(prefs.view === "stacks" || prefs.view === "grid") && <label className="db-select db-size-row"><span>Card size</span><input type="range" className="db-size" aria-label="Card size" title="Card size" min={120} max={300} step={10} value={prefs.size} onChange={(event) => onChange({ size: Number(event.target.value) })} /></label>}
    </>
  );
}

export function Toolbar({ prefs, onChange, panel, onPanel, editor: { undo, redo, canUndo, canRedo }, onNewCategory, into, onClearInto }: Props & {
  panel: Panel | null; onPanel: (panel: Panel | null) => void; editor: ReturnType<typeof useDeckEditor>; onNewCategory: () => void; into: { category: string } | null; onClearInto: () => void;
}) {
  return (
    <div className="db-toolbar">
      <QuickAdd into={into} onClear={onClearInto} />
      <div className="db-steps">
        <IconButton label="Undo" disabled={!canUndo} onClick={undo}><Undo2 /></IconButton>
        <IconButton label="Redo" disabled={!canRedo} onClick={redo}><Redo2 /></IconButton>
      </div>
      <div className="db-view-controls"><ViewControls prefs={prefs} onChange={onChange} /></div>
      <Button variant="ghost" className="db-new-category" title="New category" onClick={onNewCategory}><FolderPlus /><span>Category</span></Button>
      <div className="db-panel-buttons">
        <Button pressed={panel === "search" || panel === "suggestions"} onClick={() => onPanel(panel === "search" || panel === "suggestions" ? null : "search")}><Search />Find cards</Button>
        <Button pressed={panel === "insights"} onClick={() => onPanel(panel === "insights" ? null : "insights")}><ChartColumn />Insights</Button>
      </div>
    </div>
  );
}

export function PhoneBar({ deck, onPanel, onDialog }: { deck: string; onPanel: (panel: Panel) => void; onDialog: (name: DialogName) => void }) {
  return (
    <div className="db-phone-bar" role="toolbar" aria-label="Deck tools">
      <button type="button" onClick={() => onPanel("search")}><Search />Find cards</button>
      <button type="button" onClick={() => onPanel("insights")}><ChartColumn />Insights</button>
      <button type="button" onClick={() => onDialog("hand")}><Hand />Hand</button>
      <button type="button" onClick={() => navigate({ name: "test", deck })}><FlaskConical />Test</button>
      <button type="button" onClick={() => onDialog("view")}><SlidersHorizontal />View</button>
    </div>
  );
}

export function ViewDialog({ prefs, onChange, onClose }: Props & { onClose: () => void }) {
  return <Dialog title="View" width={420} className="db-view-dialog" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}><ViewControls prefs={prefs} onChange={onChange} /></Dialog>;
}
