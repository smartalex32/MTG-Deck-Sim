// The table itself: people, rules, saving, leaving. Organizer tools only show for the organizer.
import { Copy, CopyPlus, Download, Keyboard, LogOut } from "lucide-react";
import { closeRoom, remember } from "../../../app/room.ts";
import { navigate } from "../../../app/router.ts";
import { updateSettings, useSettings } from "../../../app/settings.ts";
import { PRESETS } from "../../../game/presets.ts";
import type { Seat } from "../../../game/types.ts";
import { Button, Dialog, MenuButton, Segmented, Switch, toast, type MenuEntry } from "../../../ui/index.tsx";
import { saveFile } from "../../shared/files.ts";
import { absentEntries } from "../menus.tsx";
import { roundOf } from "../model.ts";
import { useTableApi } from "../useTable.ts";

async function copy(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { toast(text); }
}
const report = (result: { ok: boolean; error?: string }) => { if (!result.ok) toast(result.error ?? "That did not work", { tone: "bad" }); };

export function leaveTable() {
  remember(null);
  closeRoom();
  navigate({ name: "play" });
}

export function TableSheet({ onClose }: { onClose: () => void }) {
  const table = useTableApi();
  const { view, me, host, room, set, snapshot, act } = table;
  const round = roundOf(view);
  const settings = useSettings();
  const lobby = snapshot.lobby;
  const online = (lobby?.seats.some((seat) => seat.kind === "human" && !seat.you) ?? false) || (lobby?.spectators.length ?? 0) > 0 || !host;
  const invite = online ? room.inviteLink() : null;
  const recovery = room.recoveryLink();
  const confirm = (title: string, body: string, label: string, run: () => void, alt?: { label: string; run: () => void }) => set({ dialog: { kind: "confirm", title, body, label, run, alt } });
  const save = () => saveFile(`decklab-turn-${view.turn}.json`, host!.exportSave());
  const leave = () => {
    if (host && snapshot.unsaved) return confirm("Leave without a saved game?", "This browser refused to store the game, so leaving ends it for good. Export it first to play on later from Play.", "Leave", leaveTable, { label: "Export game", run: save });
    confirm("Leave the table?", host ? "The game is saved. You can resume it from Play." : "Your seat waits for you. Use the same link to come back.", "Leave", leaveTable);
  };
  const manage = (seat: Seat): MenuEntry[] => {
    const player = view.players[seat];
    if (!host || seat === snapshot.seat) return [];
    const { name } = player;
    return [
      ...absentEntries(table, seat),
      player.kind === "human" && player.connected && { label: "Make organizer", onSelect: () => confirm(`Make ${name} the organizer?`, `The whole game moves to ${name}'s browser. That includes every hand and library, so a curious player could look at hidden cards there.`, "Transfer game", () => void host.transferHost(seat).then(report)) },
      player.kind === "human" && { label: "Remove from table", danger: true, onSelect: () => confirm(`Remove ${name}?`, "A bot takes over their seat and plays on with their deck.", "Remove player", () => report(host.kick(seat))) },
      !player.eliminated && { label: "Take out of the game", danger: true, onSelect: () => void act({ type: "eliminate", seat, reason: "by the organizer" }) },
      player.cleanupPending && { label: "Remove their cards", onSelect: () => void act({ type: "removeMyCards", seat }) },
    ];
  };
  return (
    <Dialog title={`${PRESETS[view.preset].label}, ${round ? `round ${round}` : `turn ${view.turn}`}`} onClose={onClose} width={560}>
      <div className="tb-table">
        <ul className="tb-people">
          {view.players.map((player) => {
            const entries = manage(player.seat).filter(Boolean);
            const facts = [player.kind === "bot" ? "Bot" : player.seat === view.organizer ? "Organizer" : null, player.eliminated ? "Out" : !player.connected ? "Offline" : null, player.houseRule && "House-rule deck"].filter(Boolean).join(", ");
            return (
              <li key={player.seat}>
                <span className="tb-people-name"><strong className="truncate">{player.name}</strong><span className="muted small truncate">{player.deckName}{facts && ` (${facts})`}</span></span>
                <span className="num">{player.life}</span>
                {entries.length > 0 && <MenuButton items={entries} variant="ghost" label={`Manage ${player.name}`}>Manage</MenuButton>}
              </li>
            );
          })}
          {lobby?.spectators.map((spectator) => <li key={spectator.id}><span className="tb-people-name"><strong className="truncate">{spectator.name}</strong><span className="muted small">Watching</span></span>{host && <Button variant="ghost" onClick={() => report(host.kickSpectator(spectator.id))}>Remove</Button>}</li>)}
        </ul>
        {(invite || recovery) && (
          <div className="row wrap">
            {invite && <Button onClick={() => void copy(invite, "Invitation copied")}><Copy />Copy invitation</Button>}
            {recovery && <Button onClick={() => void copy(recovery, "Your private seat link is copied. Keep it to yourself")}><Copy />Copy my seat link</Button>}
          </div>
        )}
        <section>
          <h3>Rules</h3>
          <div className="tb-rule"><span>Changes to other players</span>
            {host ? <Segmented label="Changes to other players" value={view.rules.consent} onChange={(consent) => report(host.setRules({ consent }))} options={[{ value: "ask", label: "Ask first" }, { value: "trust", label: "Apply at once" }]} /> : <strong>{view.rules.consent === "ask" ? "Ask first" : "Apply at once"}</strong>}
          </div>
          <Switch checked={view.rules.autoSteps} disabled={!host} onChange={(autoSteps) => host && report(host.setRules({ autoSteps }))}>Untap, draw and pay mana automatically</Switch>
          {host && <Switch checked={lobby?.fastBots ?? false} onChange={(fast) => host.setFastBots(fast)}>Fast bots</Switch>}
        </section>
        <section>
          <h3>On this device</h3>
          <Switch checked={settings.autoResolve} onChange={(autoResolve) => updateSettings({ autoResolve })}>Resolve my spells when nobody can respond</Switch>
          <Switch checked={settings.sound} onChange={(sound) => updateSettings({ sound })}>Sound</Switch>
        </section>
        <div className="tb-leave">
          {me !== null && view.status === "playing" && <Button className="tb-sheettoken" onClick={() => set({ dialog: { kind: "tokens" } })}><CopyPlus />Create a token</Button>}
          <Button className="tb-keyhelp" onClick={() => set({ dialog: { kind: "shortcuts" } })}><Keyboard />Shortcuts</Button>
          {host && <Button onClick={() => confirm("Export this game?", "The file holds every hand and library. Only share it with someone who should run the game.", "Export", save)}><Download />Export game</Button>}
          {me !== null && view.status !== "finished" && <Button variant="danger" onClick={() => confirm("Concede?", "You leave the game and can keep watching.", "Concede", () => void table.giveUp())}>Concede</Button>}
          <Button onClick={leave}><LogOut />Leave</Button>
        </div>
      </div>
    </Dialog>
  );
}
