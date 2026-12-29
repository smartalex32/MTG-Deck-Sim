import { useState } from "react";
import { useSettings } from "../../app/settings.ts";
import { isLand, primaryType } from "../../cards/classify.ts";
import { cardStore } from "../../cards/store.ts";
import type { CardData } from "../../cards/types.ts";
import type { BracketEstimate } from "../../deck/bracket.ts";
import { isPlayed, isPriced } from "../../deck/model.ts";
import { entryRoles, type DeckStats } from "../../deck/stats.ts";
import type { DeckEntry } from "../../deck/types.ts";
import { Segmented } from "../../ui/index.tsx";
import { Bars, ColorBars, ColorOdds, Curve, OddsLine } from "./charts.tsx";
import { useBuilder } from "./context.ts";
import { entryPrice, money } from "./edits.ts";

/** Cards to show or point out on the board, and why. */
export interface Focus { readonly key: string; readonly label: string; readonly ids: ReadonlySet<string>; /** dim the others instead of hiding them */ readonly highlight?: boolean }

const tokenImage = (id: string) => `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`;

export function InsightsPanel({ stats, bracket, focus, onFocus }: { stats: DeckStats; bracket: BracketEstimate | null; focus: Focus | null; onFocus: (focus: Focus | null) => void }) {
  const { deck, actions } = useBuilder();
  const { currency } = useSettings();
  const [lands, setLands] = useState("3");
  if (!stats.cards) return <div className="empty"><p>Add cards to see the mana curve, colors and odds.</p></div>;

  const played = deck.entries.filter((entry) => isPlayed(deck, entry));
  const pick = (key: string, label: string, test: (card: CardData, entry: DeckEntry) => boolean) => {
    if (focus?.key === key) return onFocus(null);
    onFocus({ key, label, ids: new Set(played.filter((entry) => { const card = cardStore.lookup(entry); return card && test(card, entry); }).map((entry) => entry.id)) });
  };
  const priced = deck.entries.filter((entry) => isPriced(deck, entry)).map((entry) => {
    const card = cardStore.lookup(entry);
    return { entry, type: card ? primaryType(card) : "Other", value: (entryPrice(entry, card, currency) ?? 0) * entry.qty };
  });
  const byType = new Map<string, number>();
  for (const { type, value } of priced) byType.set(type, (byType.get(type) ?? 0) + value);
  const split = [...byType].map(([name, value]) => ({ name, value })).filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  const dearest = [...priced].sort((a, b) => b.value - a.value).slice(0, 5).filter((item) => item.value > 0);
  const unpriced = currency === "usd" ? stats.price.unpricedUsd : stats.price.unpricedEur;
  const active = (prefix: string) => (focus?.key.startsWith(prefix) ? focus.key.slice(prefix.length) : null);
  const curveKey = active("mv:");
  const landGap = stats.lands - stats.suggestedLands;

  return (
    <div className="db-insights scroll">
      <section>
        <div className="db-insight-head"><h3>Mana curve</h3><span className="small muted num">Average {stats.averageManaValue.toFixed(2)}</span></div>
        <Curve curve={stats.curve} active={curveKey === null ? null : Number(curveKey)} onPick={(value) => pick(`mv:${value}`, `Mana value ${value}${value === 7 ? " or more" : ""}`, (card) => !isLand(card) && Math.min(7, Math.floor(card.cmc)) === value)} />
      </section>
      <section>
        <div className="db-insight-head"><h3>Lands</h3><span className="small muted num">{Math.round(stats.goodOpeningHand * 100)}% of opening hands have 2 to 4</span></div>
        <p className="db-figure"><strong className="num">{stats.lands}</strong><span className="muted">{!stats.suggestedLands ? "" : Math.abs(landGap) <= 1 ? "Right for this curve" : `About ${stats.suggestedLands} suits this curve`}</span></p>
      </section>
      {stats.colors.length > 0 && <section><h3>Colors</h3><ColorBars colors={stats.colors} /></section>}
      <section><h3>Types</h3><Bars active={active("type:")} onPick={(name) => pick(`type:${name}`, name, (card) => primaryType(card) === name)} bars={stats.types.map(({ type, count }) => ({ name: type, value: count }))} /></section>
      {stats.roles.length > 0 && <section><h3>Roles</h3><Bars active={active("role:")} onPick={(name) => pick(`role:${name}`, name, (card, entry) => entryRoles(entry, card).some((role) => role === name))} bars={stats.roles.map(({ role, count, target }) => ({ name: role, value: count, target }))} /></section>}
      <section>
        <div className="db-insight-head"><h3>Odds of lands by turn</h3><Segmented label="Number of lands" value={lands} onChange={setLands} options={["2", "3", "4", "5", "6"].map((value) => ({ value, label: value, title: `${value} lands` }))} /></div>
        <OddsLine label={`Chance of at least ${lands} lands`} rows={stats.landOdds[Number(lands) - 1].byTurn} />
      </section>
      {stats.colors.some((color) => color.landSources) && <section><h3>Odds of a land for each color by turn</h3><ColorOdds colors={stats.colors} /></section>}
      <section>
        <div className="db-insight-head"><h3>Price</h3><span className="small muted num">{money(stats.price[currency], currency)}{unpriced > 0 && `, ${unpriced} without a price`}</span></div>
        <Bars bars={split.map((item) => ({ ...item, label: money(item.value, currency, true) }))} />
        {dearest.length > 0 && <><p className="small muted db-dear-title">Most expensive</p><ul className="db-dear">{dearest.map(({ entry, value }) => <li key={entry.id}><button type="button" onClick={() => actions.openEntry(entry.id)}><span className="truncate">{entry.name}</span><span className="num">{money(value, currency)}</span></button></li>)}</ul></>}
      </section>
      {bracket && (
        <section>
          <div className="db-insight-head"><h3>Bracket</h3><span className="small muted">Estimate</span></div>
          <p className="db-figure"><strong className="num">{bracket.bracket}</strong><span className="muted">{bracket.name}</span></p>
          <BracketReasons bracket={bracket} />
        </section>
      )}
      {stats.tokens.length > 0 && <section><h3>Tokens and extras</h3><ul className="db-tokens">{stats.tokens.map((token) => (
        <li key={token.id} title={`From ${token.from.join(", ")}`}><span className="mtg"><img crossOrigin="anonymous" src={tokenImage(token.id)} alt={`${token.name}, ${token.typeLine}`} loading="lazy" /></span><span className="small truncate">{token.name}</span></li>))}</ul></section>}
    </div>
  );
}

export function BracketReasons({ bracket }: { bracket: BracketEstimate }) {
  const details = [["Game Changers", bracket.gameChangers], ["Extra turns", bracket.extraTurns], ["Tutors", bracket.tutors]] as const;
  return (
    <div className="db-reasons small">
      <ul>{bracket.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
      {details.map(([name, cards]) => cards.length > 0 && <p key={name}><strong>{name}</strong> <span className="muted">{cards.join(", ")}</span></p>)}
      <p className="muted">{bracket.note}</p>
    </div>
  );
}
