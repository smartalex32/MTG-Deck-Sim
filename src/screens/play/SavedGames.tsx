import { Download, Ellipsis, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getRoom, openRoom, remember } from "../../app/room.ts";
import { navigate } from "../../app/router.ts";
import { PRESETS } from "../../game/presets.ts";
import { defaultTransport, deleteGame, exportGame, importGame, listSavedGames, resumeGame, type SavedGameSummary } from "../../net/index.ts";
import { Button, MenuButton, toast } from "../../ui/index.tsx";
import { saveFile } from "../shared/files.ts";
import { followGame } from "./setup.ts";

const FEW = 5;
const message = (error: unknown) => (error instanceof Error ? error.message : "That did not work. Try again.");
const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function SavedGames() {
  const [games, setGames] = useState<readonly SavedGameSummary[] | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => listSavedGames().then(setGames, () => setGames([]));
  useEffect(() => { void refresh(); }, []);

  const resume = async (game: SavedGameSummary) => {
    setBusy(game.id);
    try {
      // Someone sits in another browser, so the table has to be reachable again.
      const { room: { local } } = JSON.parse(await exportGame(game.id)) as { room: { local: string[] } };
      const online = game.status === "lobby" || game.players.filter((player) => !player.bot).length > local.length;
      const room = await resumeGame(game.id, { transport: online ? defaultTransport() : null });
      openRoom(room);
      followGame(room);
      remember({ kind: "host", id: game.id, online });
      if (game.status !== "lobby") navigate({ name: "table" });
    } catch (error) {
      toast(message(error), { tone: "bad" });
      setBusy(null);
    }
  };
  const remove = async (game: SavedGameSummary) => {
    try {
      const text = await exportGame(game.id);
      await deleteGame(game.id);
      toast("Game deleted", { action: { label: "Undo", run: () => void importGame(text).then(refresh) } });
    } catch (error) {
      toast(message(error), { tone: "bad" });
    }
    void refresh();
  };
  const load = async (picked: File) => {
    try {
      await importGame(await picked.text());
      toast("Game imported");
      void refresh();
    } catch (error) {
      toast(message(error), { tone: "bad" });
    }
  };

  const current = getRoom()?.host ? getRoom()!.lobby?.code : undefined;
  const shown = games?.filter((game) => game.code !== current) ?? [];
  if (!games) return null;
  return (
    <section className="pl-saved" aria-labelledby="pl-saved-title">
      <div className="row"><h2 id="pl-saved-title">Saved games</h2><span className="spacer" />
        <Button variant="ghost" onClick={() => file.current!.click()}><Upload />Import game</Button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) void load(picked); }} />
      </div>
      {shown.length === 0 ? <p className="muted">Games you start here are saved as you play.</p> : (
        <ul>{(all ? shown : shown.slice(0, FEW)).map((game) => (
          <li key={game.id}>
            <div className="pl-saved-text">
              <strong>{PRESETS[game.preset].label}{game.status === "lobby" ? ", not started" : game.status === "finished" ? ", finished" : game.turn ? `, turn ${game.turn}` : ", opening hands"}</strong>
              <span className="muted small truncate">{game.players.map((player) => (player.deckName ? `${player.name} (${player.deckName})` : player.name)).filter(Boolean).join(", ")}</span>
            </div>
            <time className="muted small num" dateTime={game.savedAt}>{when.format(new Date(game.savedAt))}</time>
            <Button disabled={busy !== null} onClick={() => void resume(game)}>{game.status === "finished" ? "Open" : "Resume"}</Button>
            <MenuButton variant="ghost" className="icon" label={`More for ${PRESETS[game.preset].label} game`} items={[
              { label: "Export game", icon: <Download />, onSelect: () => void exportGame(game.id).then((text) => { saveFile(`decklab-game-${game.savedAt.slice(0, 10)}.json`, text); toast("Exported. The file shows every hand, so keep it private."); }, (error) => toast(message(error), { tone: "bad" })) },
              { label: "Delete game", icon: <Trash2 />, danger: true, onSelect: () => void remove(game) },
            ]}><Ellipsis /></MenuButton>
          </li>
        ))}</ul>
      )}
      {!all && shown.length > FEW && <Button variant="ghost" onClick={() => setAll(true)}>Show all {shown.length}</Button>}
    </section>
  );
}
