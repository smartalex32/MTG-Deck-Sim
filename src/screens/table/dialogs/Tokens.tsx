// Tokens: the ones your deck makes, any other by search, or a made-up one.
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { searchCards } from "../../../cards/scryfall.ts";
import { cardStore } from "../../../cards/store.ts";
import type { CardData, Color } from "../../../cards/types.ts";
import { COLORS } from "../../../cards/types.ts";
import { library } from "../../../deck/library.ts";
import { tokenDef } from "../../../game/effects.ts";
import { toCardDef } from "../../../game/engine.ts";
import type { CardDef } from "../../../game/types.ts";
import { Button, CardImage, Dialog, Mana, Segmented, Switch } from "../../../ui/index.tsx";
import { MANA_NAMES, useTableApi } from "../useTable.ts";
import { Stepper } from "./Choices.tsx";

const COMMON = ["Treasure", "Clue", "Food", "Blood", "Map"];

/** Token printings your cards name, from the saved deck when it is on this device. */
function useDeckTokens(): readonly CardData[] | null {
  const { view, me } = useTableApi();
  const [tokens, setTokens] = useState<readonly CardData[] | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      await library.ready;
      const deck = library.list().find((each) => each.name === view.players[me!].deckName);
      if (deck) await cardStore.ensureDeck(deck);
      const related = [
        ...(deck?.entries ?? []).flatMap((entry) => cardStore.lookup(entry)?.tokens ?? []),
        ...Object.values(view.cards).filter((card) => card.owner === me && card.defId).flatMap((card) => view.defs[card.defId!].tokens),
      ].filter((token) => token.typeLine.startsWith("Token"));
      const ids = [...new Map(related.map((token) => [`${token.name}|${token.typeLine}`, token.id])).values()];
      await cardStore.ensure(ids);
      if (live) setTokens(ids.flatMap((id) => cardStore.get(id) ?? []));
    })();
    return () => { live = false; };
    // Read once per opening: the deck does not change during a game.
  }, []);
  return tokens;
}

export function Tokens({ onClose }: { onClose: () => void }) {
  const { act } = useTableApi();
  const [tab, setTab] = useState<"deck" | "search" | "custom">("deck");
  const [count, setCount] = useState(1);
  const [tapped, setTapped] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ cards: readonly CardData[]; note: string }>({ cards: [], note: "" });
  const deck = useDeckTokens();
  const [common, setCommon] = useState<readonly CardData[]>([]);
  useEffect(() => {
    const stop = new AbortController();
    searchCards(`t:token (${COMMON.map((name) => `!"${name}"`).join(" or ")})`, { signal: stop.signal }).then(({ cards }) => setCommon(COMMON.flatMap((name) => cards.find((card) => card.name === name) ?? [])), () => { /* offline: the names stay */ });
    return () => stop.abort();
  }, []);

  useEffect(() => {
    if (tab !== "search" || query.trim().length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      setFound((now) => ({ ...now, note: "Searching" }));
      searchCards(`t:token ${query.trim()}`, { signal: stop.signal }).then(
        ({ cards }) => {
          // Double-faced tokens match on either side, so the exact name goes first.
          const exact = (card: CardData) => Number(card.name.toLowerCase() === query.trim().toLowerCase());
          setFound({ cards: [...cards].sort((a, b) => exact(b) - exact(a)), note: cards.length ? "" : "No token found" });
        },
        (error: Error) => { if (!stop.signal.aborted) setFound({ cards: [], note: error.message }); },
      );
    }, 350);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [tab, query]);

  const create = (def: CardDef) => { onClose(); void act({ type: "createToken", def, count, tapped }); };
  const grid = (cards: readonly CardData[]) => <div className="tb-cardgrid">{cards.slice(0, 60).map((card) => <button key={card.id} type="button" className="tb-pick" aria-label={`Create ${card.name}`} onClick={() => create(toCardDef(card))}><CardImage face={card.faces[0]} /></button>)}</div>;
  const quick = useMemo(() => COMMON.filter((name) => !deck?.some((card) => card.name === name)), [deck]);
  return (
    <Dialog title="Create a token" onClose={onClose} width={820} footer={<><div className="tb-tokencount"><Stepper label="How many" value={count} min={1} onChange={(delta) => setCount(Math.max(1, Math.min(100, count + delta)))} /></div><Switch checked={tapped} onChange={setTapped}>Tapped</Switch></>}>
      <Segmented label="Token source" value={tab} onChange={setTab} options={[{ value: "deck", label: "Your deck" }, { value: "search", label: "Any token" }, { value: "custom", label: "Custom" }]} />
      <div className="tb-tokens">
        {tab === "deck" && (deck === null ? <p className="empty muted" aria-busy>Loading</p> : (
          <>
            {deck.length > 0 && grid(deck)}
            <h3>{deck.length ? "Common" : "Your deck makes no tokens we know of. These are common"}</h3>
            {common.length > 0 ? grid(common.filter((card) => quick.includes(card.name))) : <div className="row wrap">{quick.map((name) => <Button key={name} onClick={() => { setTab("search"); setQuery(name); }}>{name}</Button>)}</div>}
          </>
        ))}
        {tab === "search" && (
          <>
            <div className="input-icon tb-filter"><Search /><input className="input" type="search" data-autofocus value={query} placeholder="Zombie, treasure, angel" aria-label="Search tokens" onChange={(event) => setQuery(event.target.value)} /></div>
            {query.trim().length > 1 && (found.cards.length ? grid(found.cards) : <p className="empty muted">{found.note}</p>)}
          </>
        )}
        {tab === "custom" && <Custom onCreate={create} />}
      </div>
    </Dialog>
  );
}

function Custom({ onCreate }: { onCreate: (def: CardDef) => void }) {
  const [form, setForm] = useState({ name: "", type: "Creature", power: "1", toughness: "1", text: "" });
  const [colors, setColors] = useState<readonly Color[]>([]);
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value }) });
  const creature = /creature|vehicle/i.test(form.type);
  return (
    <form className="tb-custom" onSubmit={(event) => {
      event.preventDefault();
      const name = form.name.trim();
      if (!name) return;
      const type = /—/.test(form.type) || !creature ? form.type : `${form.type} — ${name}`;
      onCreate(tokenDef({ name, typeLine: `Token ${type}`, colors, text: form.text, ...(creature && { power: form.power || "0", toughness: form.toughness || "0" }) }));
    }}>
      <label className="field"><span>Name</span><input className="input" data-autofocus required maxLength={60} placeholder="Dragon" {...field("name")} /></label>
      <label className="field"><span>Type</span><input className="input" maxLength={60} {...field("type")} /></label>
      {creature && <div className="row"><label className="field"><span>Power</span><input className="input num" maxLength={3} {...field("power")} /></label><label className="field"><span>Toughness</span><input className="input num" maxLength={3} {...field("toughness")} /></label></div>}
      <div className="tb-manaset" role="group" aria-label="Colors">{COLORS.map((color) => <button key={color} type="button" aria-pressed={colors.includes(color)} aria-label={MANA_NAMES[color]} onClick={() => setColors(colors.includes(color) ? colors.filter((other) => other !== color) : [...colors, color])}><Mana cost={`{${color}}`} /></button>)}</div>
      <label className="field"><span>Rules text</span><input className="input" maxLength={200} placeholder="Flying, haste" {...field("text")} /></label>
      <Button type="submit" variant="primary" disabled={!form.name.trim()}>Create token</Button>
    </form>
  );
}
