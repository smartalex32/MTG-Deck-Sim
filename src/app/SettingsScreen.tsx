import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { exportLibrary } from "../deck/export.ts";
import { library } from "../deck/library.ts";
import { Button, Segmented, Switch, toast } from "../ui/index.tsx";
import { updateSettings, useSettings } from "./settings.ts";

export function SettingsScreen() {
  const settings = useSettings();
  return (
    <div className="page settings">
      <h1>Settings</h1>
      <section>
        <h2>Playing</h2>
        <label className="field"><span>Your name at the table</span><input className="input" maxLength={24} autoComplete="nickname" value={settings.playerName} onChange={(event) => updateSettings({ playerName: event.target.value })} /></label>
        <div className="settings-switches">
          <Switch checked={settings.autoResolve} onChange={(autoResolve) => updateSettings({ autoResolve })}>Resolve my spells at once when nobody can respond</Switch>
          <Switch checked={settings.fastBots} onChange={(fastBots) => updateSettings({ fastBots })}>Bots take fast turns</Switch>
          <Switch checked={settings.sound} onChange={(sound) => updateSettings({ sound })}>Sound</Switch>
        </div>
      </section>
      <section>
        <h2>Prices</h2>
        <div><Segmented label="Currency" value={settings.currency} onChange={(currency) => updateSettings({ currency })} options={[{ value: "usd", label: "US dollars" }, { value: "eur", label: "Euros" }]} /></div>
      </section>
      <Decks />
      <p className="small muted">Card data and images from <a href="https://scryfall.com" target="_blank" rel="noreferrer">Scryfall</a>. DeckLab is unofficial fan content, not approved by Wizards of the Coast.</p>
    </div>
  );
}

const plural = (count: number) => `${count} deck${count === 1 ? "" : "s"}`;

function Decks() {
  useSyncExternalStore(library.subscribe, library.version);
  const [kept, setKept] = useState<boolean | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const decks = library.list();
  const removed = library.removed();
  useEffect(() => { void Promise.resolve(navigator.storage?.persisted?.() ?? false).then(setKept, () => setKept(false)); }, []);

  const backup = () => {
    const url = URL.createObjectURL(new Blob([exportLibrary(decks)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `DeckLab decks ${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const restore = async (file: File) => {
    try {
      const { added, updated, kept: same } = await library.restoreBackup(await file.text());
      toast([added && `${plural(added)} added`, updated && `${updated} updated`, same && `${same} already up to date`].filter(Boolean).join(", ") || "The backup has no decks");
    } catch (error) {
      toast((error as Error).message, { tone: "bad" });
    }
  };
  const protect = async () => {
    const granted = await library.requestPersistence();
    setKept(granted);
    if (!granted) toast("The browser said no for now. Keep a backup file instead.");
  };
  const failing = library.saveState() === "error";
  return (
    <section>
      <h2>Your decks</h2>
      <p className={failing ? "settings-bad" : "muted"} role={failing ? "alert" : undefined}>
        {failing ? "Changes can't be saved right now. Download a backup so nothing is lost." : `${decks.length ? plural(decks.length) : "No decks"} saved in this browser.${kept === true ? " The browser won't clear them." : ""}`}
      </p>
      <div className="row wrap">
        <Button disabled={!decks.length} onClick={backup}>Download backup</Button>
        <Button onClick={() => picker.current?.click()}>Restore backup</Button>
        {kept === false && decks.length > 0 && <Button onClick={() => void protect()}>Ask the browser to keep them</Button>}
        <input ref={picker} type="file" hidden accept=".json,application/json" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void restore(file); }} />
      </div>
      {removed.length > 0 && <>
        <h3>Deleted in the last 30 days</h3>
        <ul className="settings-removed">{removed.map((deck) => <li key={deck.id}><span className="truncate">{deck.name}</span><Button onClick={() => library.restore(deck.id)}>Restore</Button></li>)}</ul>
      </>}
    </section>
  );
}
