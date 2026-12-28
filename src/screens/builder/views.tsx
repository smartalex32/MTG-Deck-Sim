import { ArrowDown, ArrowUp, Ellipsis, Minus, Plus, TriangleAlert } from "lucide-react";
import { memo, useRef, type CSSProperties } from "react";
import { useSettings } from "../../app/settings.ts";
import { setQty } from "../../deck/model.ts";
import type { DeckEntry } from "../../deck/types.ts";
import { Mana, useCardPreview, useMedia, useSize } from "../../ui/index.tsx";
import { CardTile, describeEntry } from "./CardTile.tsx";
import { useBuilder, type Actions } from "./context.ts";
import { autoCategory, entryPrice, money } from "./edits.ts";
import { GroupHead } from "./GroupHead.tsx";
import { layoutColumns, type Group, type Item, type SortBy } from "./grouping.ts";

export interface ViewProps {
  groups: readonly Group[];
  size: number;
  selected: ReadonlySet<string>;
  highlight: ReadonlySet<string> | null;
  issues: ReadonlySet<string>;
}
const GAP = 16;
const dropKey = (group: Group) => `${group.board}|${group.name}`;

function Tiles({ items, selected, highlight, issues, className }: { items: readonly Item[]; className: string } & Pick<ViewProps, "selected" | "highlight" | "issues">) {
  const { actions } = useBuilder();
  return (
    <ul className={className}>
      {items.map(({ entry, card }) => <CardTile key={entry.id} entry={entry} card={card} selected={selected.has(entry.id)} dim={highlight !== null && !highlight.has(entry.id)} issue={issues.has(entry.id)} actions={actions} />)}
    </ul>
  );
}

export function StacksView({ groups, size, ...rest }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useSize(ref);
  const coarse = useMedia("(pointer: coarse)");
  const columns = Math.max(width < 420 ? 2 : 1, Math.floor((width + GAP) / (size + GAP)));
  const cardWidth = (width - GAP * (columns - 1)) / columns;
  const cardHeight = cardWidth * (680 / 488);
  const strip = Math.max(cardWidth * 0.165, coarse ? 36 : 0);
  const heightOf = (group: Group) => 60 + (group.items.length ? (group.items.length - 1) * strip + cardHeight : 64);
  return (
    <div ref={ref} className="db-stacks" style={{ "--strip": `${strip}px`, "--card-h": `${cardHeight}px` } as CSSProperties}>
      {width > 0 && layoutColumns(groups, columns, heightOf).map((column, index) => (
        <div key={index} className="db-column">
          {column.map((group) => (
            <section key={dropKey(group)} className="db-group" data-drop={dropKey(group)} aria-label={`${group.name}, ${group.count} cards`}>
              <GroupHead group={group} />
              {group.items.length ? <Tiles className="db-stack" items={group.items} {...rest} /> : <p className="db-hint small">Drag cards here</p>}
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

export function GridView({ groups, size, ...rest }: ViewProps) {
  return (
    <div className="db-grids" style={{ "--card-w": `${size}px` } as CSSProperties}>
      {groups.map((group) => (
        <section key={dropKey(group)} className="db-group" data-drop={dropKey(group)} aria-label={`${group.name}, ${group.count} cards`}>
          <GroupHead group={group} />
          {group.items.length ? <Tiles className="db-grid" items={group.items} {...rest} /> : <p className="db-hint small">Drag cards here</p>}
        </section>
      ))}
    </div>
  );
}

const COLUMNS: readonly { key: SortBy; label: string }[] = [
  { key: "qty", label: "Qty" }, { key: "name", label: "Name" }, { key: "mana", label: "Mana" }, { key: "type", label: "Type" }, { key: "set", label: "Set" }, { key: "category", label: "Category" }, { key: "price", label: "Price" },
];

export function ListView({ groups, selected, highlight, issues, sort, down, onSort }: ViewProps & { sort: SortBy; down: boolean; onSort: (key: SortBy) => void }) {
  const { actions } = useBuilder();
  const { currency } = useSettings();
  const preview = useCardPreview();
  return (
    <div className="db-list" role="table" aria-label="Cards">
      <div className="db-row db-row-head" role="row">
        {COLUMNS.map(({ key, label }) => (
          <span key={key} role="columnheader" className={`db-c-${key}`} aria-sort={sort === key ? (down ? "descending" : "ascending") : "none"}>
            <button type="button" onClick={() => onSort(key)}>{label}{sort === key && (down ? <ArrowDown /> : <ArrowUp />)}</button>
          </span>
        ))}
        <span role="columnheader" className="db-c-more"><span className="sr-only">Actions</span></span>
      </div>
      {groups.map((group) => (
        <div key={dropKey(group)} role="rowgroup" className="db-group" data-drop={dropKey(group)} aria-label={group.name}>
          <GroupHead group={group} />
          {group.items.map((item) => (
            <Row key={item.entry.id} item={item} price={money(entryPrice(item.entry, item.card, currency), currency)} selected={selected.has(item.entry.id)}
              dim={highlight !== null && !highlight.has(item.entry.id)} issue={issues.has(item.entry.id)} actions={actions} bind={preview.bind} />
          ))}
          {!group.items.length && <p className="db-hint small">Drag cards here</p>}
        </div>
      ))}
      {preview.node}
    </div>
  );
}

const Row = memo(function Row({ item: { entry, card }, price, selected, dim, issue, actions, bind }: {
  item: Item; price: string; selected: boolean; dim: boolean; issue: boolean; actions: Actions; bind: ReturnType<typeof useCardPreview>["bind"];
}) {
  const change = (by: number) => actions.edit((deck) => setQty(deck, entry.id, entry.qty + by), entry.qty + by < 1 ? `Removed ${entry.name}` : undefined);
  return (
    <div role="row" className="db-row" data-dim={dim || undefined} data-selected={selected || undefined}
      onContextMenu={(event) => { event.preventDefault(); actions.menu(entry.id, { x: event.clientX, y: event.clientY }); }}>
      <span role="cell" className="db-c-qty"><Stepper qty={entry.qty} name={entry.name} onChange={change} /></span>
      <span role="cell" className="db-c-name">
        <button type="button" className="db-name" data-entry={entry.id} data-drag={entry.id} aria-label={describeEntry(entry)} {...bind(card?.faces[0])}
          onClick={(event) => actions.press(entry.id, event)} onKeyDown={(event) => actions.key(entry.id, event)}><span className="truncate">{entry.name}</span></button>
        {entry.foil && <span className="small muted">Foil</span>}
        {issue && <TriangleAlert className="db-warn" role="img" aria-label="Needs attention" />}
      </span>
      <span role="cell" className="db-c-mana">{card && <Mana cost={card.faces[0].manaCost} />}</span>
      <span role="cell" className="db-c-type truncate">{card?.faces[0].typeLine}</span>
      <span role="cell" className="db-c-set truncate" title={card?.setName}>{card && `${card.set.toUpperCase()} ${card.collectorNumber}`}</span>
      <span role="cell" className="db-c-category truncate">{entry.categories.join(", ") || (card && autoCategory(card))}</span>
      <span role="cell" className="db-c-price num">{price}</span>
      <span role="cell" className="db-c-more"><button type="button" className="btn ghost icon" aria-label={`Actions for ${entry.name}`} onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); actions.menu(entry.id, { x: rect.left, y: rect.bottom, rect }); }}><Ellipsis /></button></span>
    </div>
  );
});

export function Stepper({ qty, name, onChange }: { qty: number; name: string; onChange: (by: number) => void }) {
  return (
    <span className="db-stepper">
      <button type="button" aria-label={`One less ${name}`} disabled={qty < 1} onClick={() => onChange(-1)}><Minus /></button>
      <span className="num" aria-label={`${qty} copies`}>{qty}</span>
      <button type="button" aria-label={`One more ${name}`} onClick={() => onChange(1)}><Plus /></button>
    </span>
  );
}

export function TextView({ groups, selected, highlight }: ViewProps) {
  const { actions } = useBuilder();
  const preview = useCardPreview();
  const line = (entry: DeckEntry, item: Item) => (
    <li key={entry.id} data-dim={(highlight !== null && !highlight.has(entry.id)) || undefined} data-selected={selected.has(entry.id) || undefined}
      onContextMenu={(event) => { event.preventDefault(); actions.menu(entry.id, { x: event.clientX, y: event.clientY }); }}>
      <button type="button" data-entry={entry.id} data-drag={entry.id} aria-label={describeEntry(entry)} {...preview.bind(item.card?.faces[0])} onClick={(event) => actions.press(entry.id, event)} onKeyDown={(event) => actions.key(entry.id, event)}>
        <span className="num muted">{entry.qty}</span><span className="truncate">{entry.name}</span></button>
    </li>
  );
  return (
    <div className="db-text">
      {groups.map((group) => (
        <section key={dropKey(group)} className="db-group" data-drop={dropKey(group)} aria-label={`${group.name}, ${group.count} cards`}>
          <GroupHead group={group} />
          {group.items.length ? <ul>{group.items.map((item) => line(item.entry, item))}</ul> : <p className="db-hint small">Drag cards here</p>}
        </section>
      ))}
      {preview.node}
    </div>
  );
}
