import { LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";
import { cardStore } from "../../cards/store.ts";
import { FORMATS } from "../../deck/formats.ts";
import { STARTER_DECKS, type StarterDeck } from "../../deck/starters.ts";
import { Mana } from "../../ui/index.tsx";
import { findDeck } from "../shared/decks.ts";
import { addStarter, starterFace, useStarterArt } from "./starters.ts";

/** The starter decks. Choosing one adds a copy and opens it. */
export function StarterGrid() {
  const [busy, setBusy] = useState<string | null>(null);
  useStarterArt();
  const start = async (starter: StarterDeck) => { setBusy(starter.id); await addStarter(starter); setBusy(null); };
  return (
    <ul className="dk-grid">{STARTER_DECKS.map((starter) => {
      const card = cardStore.getByName(starterFace(starter));
      return (
        <li key={starter.id} className="dk-cover"><button type="button" disabled={busy !== null} aria-busy={busy === starter.id} onClick={() => void start(starter)}>
          <span className="dk-art">{card?.faces[0].art && <img crossOrigin="anonymous" src={card.faces[0].art} alt="" loading="lazy" />}{busy === starter.id ? <span className="dk-busy"><LoaderCircle className="spin" />Finding cards</span> : <span className="dk-add"><Plus />Add</span>}</span>
          <span className="dk-name"><strong className="truncate">{starter.name}</strong>{card && <Mana cost={card.colorIdentity.map((color) => `{${color}}`).join("")} />}</span>
          <span className="dk-meta small muted num">{FORMATS[starter.format].name}, {findDeck(starter.id)?.cards} cards</span>
          <span className="dk-about small muted">{starter.description}</span></button></li>
      );
    })}</ul>
  );
}
