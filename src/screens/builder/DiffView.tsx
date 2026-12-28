import type { ReactNode } from "react";
import { diff } from "../../deck/diff.ts";
import type { Board, Deck } from "../../deck/types.ts";
import { plural } from "../../format.ts";
import { BOARD_NAMES } from "./entry-actions.tsx";

const where = (board: Board) => (board === "main" ? "" : BOARD_NAMES[board]);
const total = (items: readonly { qty: number }[]) => items.reduce((sum, item) => sum + item.qty, 0);

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return <section><h3><span>{title}</span> <span className="muted num">{count}</span></h3>{children}</section>;
}
function Rows({ items, sign = "" }: { items: ReturnType<typeof diff>["added"]; sign?: string }) {
  return <ul>{items.map((item) => <li key={`${item.board}${item.name}`} data-sign={sign}><span className="num">{sign}{item.qty}</span><span>{item.name} <span className="muted">{where(item.board)}</span></span></li>)}</ul>;
}

/** What it took to get from an earlier list to this one. */
export function DiffView({ from, to }: { from: Pick<Deck, "entries">; to: Pick<Deck, "entries"> }) {
  const { added, removed, changed } = diff(from, to);
  if (!added.length && !removed.length && !changed.length) return <p className="muted">The card lists are the same.</p>;
  const counted = changed.filter((item) => item.what !== "categories" && item.what !== "printing");
  const quiet = (what: string, title: string) => {
    const names = changed.filter((item) => item.what === what).map((item) => item.name);
    return names.length > 0 && <Section title={title} count={names.length}><p>{names.join(", ")}</p></Section>;
  };
  return (
    <div className="db-diff">
      {added.length > 0 && <Section title="Added" count={total(added)}><Rows items={added} sign="+" /></Section>}
      {removed.length > 0 && <Section title="Removed" count={total(removed)}><Rows items={removed} sign="−" /></Section>}
      {counted.length > 0 && <Section title="Changed" count={counted.length}><ul className="db-diff-changed">{counted.map((item) => <li key={`${item.board}${item.name}`}><span>{item.name}</span><span className="muted">{item.what.replace(/^moved from (\w+)$/, (_, board: Board) => `${BOARD_NAMES[board]} to ${BOARD_NAMES[item.board].toLowerCase()}`)}</span></li>)}</ul></Section>}
      {quiet("categories", "New categories")}
      {quiet("printing", "New printing or finish")}
    </div>
  );
}

/** Two different decks side by side. */
export function CompareView({ deck, other }: { deck: Deck; other: Deck }) {
  const { added, removed, changed } = diff(other, deck);
  const counts = changed.flatMap((item) => { const found = /^(\d+) to (\d+)$/.exec(item.what); return found ? [{ ...item, there: found[1], here: found[2] }] : []; });
  const shared = total(deck.entries) - total(added) - counts.reduce((sum, item) => sum + Math.max(0, Number(item.here) - Number(item.there)), 0);
  return (
    <>
      <p className="muted">{shared ? `${plural(shared, "card")} in both.` : "No cards in both."}</p>
      <div className="db-diff db-diff-sides">
        <Section title={`Only in ${deck.name}`} count={total(added)}><Rows items={added} /></Section>
        <Section title={`Only in ${other.name}`} count={total(removed)}><Rows items={removed} /></Section>
        {counts.length > 0 && <Section title="Different numbers" count={counts.length}><ul className="db-diff-changed">{counts.map((item) => <li key={`${item.board}${item.name}`}><span>{item.name}</span><span className="muted">{item.here} and {item.there}</span></li>)}</ul></Section>}
      </div>
    </>
  );
}
