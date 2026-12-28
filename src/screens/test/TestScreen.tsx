import { ArrowLeftRight } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { href } from "../../app/router.ts";
import { cardStore } from "../../cards/store.ts";
import { checkDeck, FORMATS } from "../../deck/formats.ts";
import { library } from "../../deck/library.ts";
import { Button, Segmented } from "../../ui/index.tsx";
import { findDeck, useDecks, type DeckInfo } from "../shared/decks.ts";
import { Colors, DeckArt, DeckPicker } from "../shared/DeckPicker.tsx";
import { Consistency } from "./Consistency.tsx";
import { Forge } from "./Forge.tsx";
import { Matchups } from "./Matchups.tsx";
import "./test.css";

type Tool = "matchups" | "solo" | "forge";
const KEY = "decklab.test-deck";
const lastDeck = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

export default function TestScreen({ deckId }: { deckId?: string }) {
  const decks = useDecks();
  const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => { void library.ready.then(() => setReady(true)); }, []);
  useEffect(() => { setPicked(null); }, [deckId]);
  if (!ready) return <div className="page" aria-busy="true" />;

  const usable = (id: string | null | undefined) => { const deck = findDeck(id); return deck && !deck.problem ? deck : undefined; };
  const asked = findDeck(picked ?? deckId);
  const deck = usable(picked) ?? usable(deckId) ?? usable(lastDeck()) ?? decks.find((item) => !item.problem)!;
  return (
    <div className="page ts-page">
      {asked?.problem && <p className="ts-stale ts-asked">{asked.name} can't be tested yet. {asked.problem}. <a href={href({ name: "deck", id: asked.id })}>Open deck</a></p>}
      <header className="ts-head">
        <button type="button" className="ts-cover" aria-label={`Testing ${deck.name}. Change deck`} onClick={() => setPicking(true)}><DeckArt deck={deck} /></button>
        <div className="ts-title">
          <h1 className="truncate">{deck.name}</h1>
          <p className="muted truncate"><Colors deck={deck} />{deck.commanders.join(" and ") || `${FORMATS[deck.format].name}, ${deck.cards} cards`}</p>
        </div>
        <Button aria-label="Change deck" onClick={() => setPicking(true)}><ArrowLeftRight /><span className="ts-long">Change deck</span></Button>
      </header>
      <HouseRules key={`${deck.id} ${deck.updatedAt}`} id={deck.id} />
      <Tools key={deck.id} deck={deck} />
      {picking && <DeckPicker title="Choose a deck to test" chosen={[deck.id]} onPick={([id]) => { setPicked(id); try { localStorage.setItem(KEY, id); } catch { /* asks again next time */ } }} onClose={() => setPicking(false)} />}
    </div>
  );
}

/** The deck can be tested as it is, but a result from an illegal deck should not come as a surprise. */
function HouseRules({ id }: { id: string }) {
  const deck = library.get(id);
  const version = useSyncExternalStore(cardStore.subscribe, cardStore.version);
  useEffect(() => { if (deck) void cardStore.ensureDeck(deck); }, [deck]);
  const issues = useMemo(() => (deck ? checkDeck(deck, cardStore.lookup) : []), [deck, version]);
  if (!deck || !issues.length || issues.some((issue) => issue.code === "loading")) return null;
  const rest = issues.length - 2;
  return <p className="ts-stale small ts-asked"><strong>Not legal in {FORMATS[deck.format].name}.</strong> {issues.slice(0, 2).map((issue) => issue.message).join(" ")}{rest > 0 && ` And ${rest} more.`} It is tested as it is. <a href={href({ name: "deck", id })}>Fix the deck</a></p>;
}

/** A tool keeps running and keeps its result while another one is shown. */
function Tools({ deck }: { deck: DeckInfo }) {
  const [tool, setTool] = useState<Tool>("matchups");
  const [opened, setOpened] = useState<ReadonlySet<Tool>>(new Set(["matchups"]));
  const show = (next: Tool) => { setTool(next); setOpened(new Set([...opened, next])); };
  return (
    <>
      <div className="ts-tabs"><Segmented<Tool> label="Test" value={tool} onChange={show} options={[{ value: "matchups", label: "Matchups" }, { value: "solo", label: "Consistency" }, { value: "forge", label: "Forge" }]} /></div>
      <div hidden={tool !== "matchups"}><Matchups deck={deck} /></div>
      {opened.has("solo") && <div hidden={tool !== "solo"}><Consistency deck={deck} /></div>}
      {opened.has("forge") && <div hidden={tool !== "forge"}><Forge deck={deck} /></div>}
    </>
  );
}
