import { ArrowLeftRight } from "lucide-react";
import { useState } from "react";
import { navigate } from "../../app/router.ts";
import { updateSettings, useSettings } from "../../app/settings.ts";
import { PRESETS } from "../../game/presets.ts";
import type { PresetId } from "../../game/types.ts";
import { parseInvite } from "../../net/index.ts";
import { Button, Segmented } from "../../ui/index.tsx";
import { coverFace, findDeck, kindOf, RANDOM, useDecks } from "../shared/decks.ts";
import { DeckPicker } from "../shared/DeckPicker.tsx";
import { ModePicker } from "./ModePicker.tsx";
import { SeatMap, type SeatFace } from "./SeatMap.tsx";
import { useStarting } from "./Starting.tsx";
import { botName, createTable, dealRandom, oddDeck, planOf, startingSetup, startLocal, withDeck, withMode, writeSetup, type Against, type Setup } from "./setup.ts";

const GO: Record<Against, string> = { bots: "Start game", friends: "Create table", self: "Start game" };

export function SetupPane({ deckId }: { deckId?: string }) {
  useDecks();
  const settings = useSettings();
  const [setup, setSetup] = useState<Setup>(() => startingSetup(deckId));
  const [picking, setPicking] = useState<number | null>(null); // seat; 0 is you
  const starting = useStarting();
  const { against } = setup;
  const plan = planOf(findDeck(setup.deck) ? setup : startingSetup()); // the deck may be deleted in another tab
  const count = plan.others.length + 1;
  const change = (patch: Partial<Setup>) => setSetup({ ...setup, ...patch });

  const go = () => {
    writeSetup({ ...setup, deck: plan.mine.id });
    if (against === "friends") return starting.run([plan.mine.id], (signal) => createTable(plan, signal));
    const dealt = dealRandom(plan);
    starting.run([plan.mine.id, ...dealt.others], (signal) => startLocal(dealt, signal, against === "self"));
  };

  const you: SeatFace = { key: 0, art: coverFace(plan.mine)?.art, name: plan.mine.name, detail: "Your deck", state: <span className="pl-change"><ArrowLeftRight />Change</span>, label: `Your deck: ${plan.mine.name}. Change`, onPress: () => setPicking(0) };
  const others = plan.others.map((id, index): SeatFace => {
    if (against === "friends") return { key: index + 1, name: "Open seat", detail: "Friend or bot", open: true, label: "Open seat" };
    const deck = findDeck(id);
    const name = deck?.name ?? "Random deck";
    const odd = deck && oddDeck(plan.preset, deck);
    const who = `${against === "self" ? "You play this side too" : `Bot ${botName(index)}`}${odd ? `, ${odd}` : ""}`;
    return { key: index + 1, art: coverFace(deck)?.art, name, detail: who, state: <span className="pl-change"><ArrowLeftRight /></span>, label: `${who}: ${name}. Change deck`, onPress: () => setPicking(index + 1) };
  });
  const preset = PRESETS[plan.preset];
  const pick = ([id]: string[]) => {
    if (picking === 0) setSetup(withDeck(setup, id));
    else change({ others: plan.others.map((_, index) => (index === picking! - 1 ? id : (setup.others[index] ?? null))) });
  };

  const asked = findDeck(deckId);
  return (
    <>
      {asked?.problem && <div role="status" className="pl-notice warn"><span>{asked.name} can't be played yet. {asked.problem}.</span><span className="spacer" /><Button onClick={() => navigate({ name: "deck", id: asked.id })}>Open deck</Button></div>}
      <header className="page-head pl-head">
        <h1>Play</h1>
        <JoinField />
      </header>
      <div className="pl-setup">
        <div className="pl-side">
          <Segmented<Against> label="Play against" value={against} onChange={(value) => change({ against: value })}
            options={[{ value: "bots", label: "Bots" }, { value: "friends", label: "Friends" }, { value: "self", label: "Both sides" }]} />
          {against === "self"
            ? <p className="muted small">You play both decks by hand, switching seats as you go.</p>
            : <ModePicker preset={plan.preset} seats={setup.seats} onChange={(next: PresetId, seats) => setSetup(withMode(setup, next, seats))} />}
        </div>
        <div className="pl-stage">
          <SeatMap preset={plan.preset} me={0} seats={[you, ...others]}>
            <strong>{against === "self" ? "Both sides" : preset.label}</strong>
            <span>{preset.life} life{preset.teamSize ? " per team" : ""}</span>
          </SeatMap>
          <div className="pl-bar">
            {against === "friends" && <input className="input pl-name" aria-label="Your name" autoComplete="nickname" maxLength={24} placeholder="Your name" value={settings.playerName} onChange={(event) => updateSettings({ playerName: event.target.value })} />}
            <Button variant="primary" size="lg" disabled={starting.busy} onClick={go}>{GO[against]}</Button>
          </div>
          {against === "friends" && <p className="pl-under">The table runs in your browser, so keep this tab open. Players connect directly and can see each other's network address.</p>}
        </div>
      </div>
      {starting.node}
      {picking !== null && (
        <DeckPicker title={picking === 0 ? "Choose your deck" : "Choose their deck"} kind={kindOf(plan.mine)} random={picking > 0} chosen={[picking === 0 ? plan.mine.id : plan.others[picking - 1]].filter((id) => id !== RANDOM)}
          onPick={pick} onClose={() => setPicking(null)} />
      )}
    </>
  );
}

function JoinField() {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <form className="pl-join-field" onSubmit={(event) => {
      event.preventDefault();
      const invite = parseInvite(text);
      if (invite) navigate({ name: "join", ...invite });
      else setBad(true);
    }}>
      <input className="input" aria-label="Table code or link" aria-invalid={bad} aria-describedby={bad ? "pl-join-error" : undefined} placeholder="Table code or link" autoCapitalize="characters" autoComplete="off" spellCheck={false}
        value={text} onChange={(event) => { setText(event.target.value); setBad(false); }} />
      <Button type="submit" disabled={!text.trim()}>Join</Button>
      {bad && <p id="pl-join-error" role="alert" className="pl-error small">Codes have 6 letters and numbers.</p>}
    </form>
  );
}
