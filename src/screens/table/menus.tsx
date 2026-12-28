// Right-click menus. Everything here also has a visible control in the card or player sheet.
import {
  Bot, BookOpen, Copy, Crown, Eye, EyeOff, FlipHorizontal2, Ghost, Hand, HandHelping, Library, Link2, MapPin, PenLine, Plus, RotateCw, ScanEye, Search, Shuffle, Skull, Sparkles, Swords, UserX, Zap,
} from "lucide-react";
import { manaChoices } from "../../game/mana.ts";
import { livingOpponents } from "../../game/presets.ts";
import { defOf, publicName, permitFor } from "../../game/table.ts";
import { isType } from "../../game/text.ts";
import type { Action, CardId, Seat, Zone } from "../../game/types.ts";
import { plural } from "../../format.ts";
import { Mana, RulesText, toast, type MenuEntry } from "../../ui/index.tsx";
import { abilitiesOf, MANA_NAMES, type TableApi } from "./useTable.ts";

type Destination = { label: string; to: Exclude<Zone, "stack">; position?: "top" | "bottom"; icon: React.ReactNode };
const DESTINATIONS: readonly Destination[] = [
  { label: "Battlefield", to: "battlefield", icon: <Sparkles /> },
  { label: "Graveyard", to: "graveyard", icon: <Skull /> },
  { label: "Exile", to: "exile", icon: <Ghost /> },
  { label: "Hand", to: "hand", icon: <Hand /> },
  { label: "Top of library", to: "library", position: "top", icon: <Library /> },
  { label: "Bottom of library", to: "library", position: "bottom", icon: <Library /> },
];

export function moveEntries(table: TableApi, ids: readonly CardId[]): MenuEntry[] {
  const zones = new Set(ids.map((id) => table.view.cards[id]?.zone));
  const commander = ids.length === 1 && table.view.cards[ids[0]]?.isCommander && !zones.has("command");
  const move = (action: Omit<Extract<Action, { type: "move" }>, "type" | "cards">) => () => void table.act({ type: "move", cards: [...ids], ...action });
  return [
    ...DESTINATIONS.filter((place) => place.to === "library" || !zones.has(place.to)).map((place) => ({ label: place.label, icon: place.icon, onSelect: move({ to: place.to, position: place.position }) })),
    commander && { label: "Command zone", icon: <Crown />, onSelect: move({ to: "command" }) },
  ];
}

export function attachTo(table: TableApi, id: CardId) {
  table.target({
    title: `Attach ${publicName(table.view, table.view.cards[id])} to`, source: id, skip: null, verb: "Attach",
    plan: { max: 1, graveyard: false, fits: (target) => target.kind === "card" && target.id !== id && table.view.cards[target.id]?.zone === "battlefield" },
    finish: ([target]) => { if (target?.kind === "card") void table.act({ type: "attach", card: id, to: target.id }); },
  });
}

export function cardMenu(table: TableApi, id: CardId, brief = false): MenuEntry[] {
  const { view, me, act } = table;
  const card = view.cards[id];
  const def = defOf(view, card);
  const mine = card.controller === me;
  const details: MenuEntry = { label: "Open card", icon: <ScanEye />, onSelect: () => table.inspect(id) };
  if (me === null) return [details];
  const abilities: MenuEntry[] = mine ? abilitiesOf(view, id).map((text) => ({ label: <RulesText text={text} />, icon: <Zap />, onSelect: () => table.activate(id, text) })) : [];
  const item = view.stack.find((each) => each.cardId === id && each.kind === "spell");
  if (item) {
    return [
      { label: "Counter it", icon: <UserX />, onSelect: () => void act({ type: "counterItem", item: item.id }) },
      { label: "Copy it", icon: <Copy />, onSelect: () => void act({ type: "copyCard", card: id, count: 1 }) },
      details,
    ];
  }
  if (card.zone === "hand" || card.zone === "command") {
    return [
      { label: "Play", icon: <Sparkles />, onSelect: () => table.play(id) },
      { label: "Cast without paying", icon: <Sparkles />, onSelect: () => table.play(id, { free: true }) },
      card.zone === "hand" && { label: "Cast face down", icon: <EyeOff />, onSelect: () => table.play(id, { faceDown: true }) },
      ...abilities,
      "separator",
      card.zone === "hand" && { label: "Reveal to everyone", icon: <Eye />, onSelect: () => void act({ type: "reveal", cards: [id], to: "all" }) },
      ...moveEntries(table, [id]),
      "separator", details,
    ];
  }
  const play: MenuEntry | false = permitFor(view, me, card) !== undefined && { label: "Play", icon: <Sparkles />, onSelect: () => table.play(id) };
  if (card.zone !== "battlefield") return [play, ...abilities, abilities.length > 0 && "separator", ...moveEntries(table, [id]), "separator", details];

  const mana: MenuEntry[] = mine && !card.tapped ? manaChoices(view, card).map((color) => ({ label: `Tap for ${MANA_NAMES[color].toLowerCase()}`, icon: <Mana cost={`{${color}}`} />, onSelect: () => void act({ type: "tapForMana", card: id, color }) })) : [];
  const tap: MenuEntry = { label: card.tapped ? "Untap" : "Tap", icon: <RotateCw />, onSelect: () => void act({ type: "tap", cards: [id], tapped: !card.tapped }) };
  if (brief) return [...abilities, ...mana, tap, "separator", details];
  const attachable = isType(view, card, "equipment") || isType(view, card, "aura");
  return [
    ...abilities, ...mana, tap,
    { label: "Add +1/+1 counter", icon: <Plus />, onSelect: () => void act({ type: "counters", card: id, name: "+1/+1", delta: 1 }) },
    attachable && { label: card.attachedTo ? "Attach to another" : "Attach", icon: <Link2 />, onSelect: () => attachTo(table, id) },
    (def?.faces.length ?? 1) > 1 && { label: "Turn over", icon: <FlipHorizontal2 />, onSelect: () => void act({ type: "flip", card: id }) },
    { label: "Copy", icon: <Copy />, onSelect: () => void act({ type: "copyCard", card: id, count: 1 }) },
    { label: "Ping", icon: <MapPin />, onSelect: () => table.room.ping({ kind: "card", id }) },
    "separator", mine && { label: "Sacrifice", icon: <Skull />, onSelect: () => void act({ type: "move", cards: [id], to: "graveyard", sacrifice: true }) }, ...moveEntries(table, [id]), "separator",
    { ...details, label: "Counters and more" },
  ];
}

export function groupMenu(table: TableApi): MenuEntry[] {
  const ids = [...table.ui.selected];
  const tap = (tapped: boolean) => () => void table.act({ type: "tap", cards: ids, tapped });
  return [
    { heading: `${ids.length} cards` },
    { label: "Tap", icon: <RotateCw />, onSelect: tap(true) },
    { label: "Untap", icon: <RotateCw />, onSelect: tap(false) },
    { label: "Add +1/+1 counter to each", icon: <Plus />, onSelect: () => { for (const card of ids) void table.act({ type: "counters", card, name: "+1/+1", delta: 1 }); } },
    "separator", ...moveEntries(table, ids),
  ];
}

const report = (result: { ok: boolean; error?: string }) => { if (!result.ok) toast(result.error ?? "That did not work", { tone: "bad" }); };

/** Ways on when a player lost their connection. Only the organizer has them. */
export function absentEntries(table: TableApi, seat: Seat): MenuEntry[] {
  const { host, view, me } = table;
  const player = view.players[seat];
  if (!host || me === null || player.connected || player.eliminated) return [];
  return [
    { label: "Let a bot play for them", icon: <Bot />, onSelect: () => report(host.replaceWithBot(seat)) },
    player.delegate === me
      ? { label: "Stop acting for them", icon: <HandHelping />, onSelect: () => report(host.letActFor(seat, null)) }
      : { label: "Act for them yourself", icon: <HandHelping />, onSelect: () => report(host.letActFor(seat, me)) },
  ];
}

export function seatMenu(table: TableApi, seat: Seat): MenuEntry[] {
  const { view, me, host, snapshot, home } = table;
  const local = snapshot.controls.includes(seat) && seat !== snapshot.seat;
  const attackable = table.role === "attack" && me !== null && livingOpponents(view, me).includes(seat);
  return [
    { heading: view.players[seat].name },
    seat !== home && { label: "Watch this board", icon: <Eye />, onSelect: () => table.set({ pinned: seat, overview: false }) },
    attackable && { label: "Attack them", icon: <Swords />, onSelect: () => table.set({ aim: { kind: "seat", seat } }) },
    { label: "Life, poison and counters", icon: <PenLine />, onSelect: () => table.set({ dialog: { kind: "player", seat } }) },
    { label: "Graveyard", icon: <Skull />, end: view.players[seat].graveyard.length, onSelect: () => table.set({ dialog: { kind: "zone", seat, zone: "graveyard" } }) },
    { label: "Exile", icon: <Ghost />, end: view.players[seat].exile.length, onSelect: () => table.set({ dialog: { kind: "zone", seat, zone: "exile" } }) },
    { label: "Ping", icon: <MapPin />, onSelect: () => table.room.ping({ kind: "seat", id: String(seat) }) },
    local && host && { label: "Play as this player", icon: <HandHelping />, onSelect: () => report(host.setActingSeat(seat)) },
    ...absentEntries(table, seat),
  ];
}

export function libraryMenu(table: TableApi): MenuEntry[] {
  const { act, set, view, me } = table;
  const size = view.players[me!].libraryCount;
  const ask = (title: string, start: number, label: (n: number) => string, run: (n: number) => void) => () => set({ dialog: { kind: "number", title, min: 1, max: Math.min(99, Math.max(1, size)), start, label, run } });
  return [
    { heading: `Library, ${plural(size, "card")}` },
    { label: "Draw a card", icon: <Plus />, end: <kbd>C</kbd>, onSelect: () => void act({ type: "draw", count: 1 }) },
    { label: "Draw several", icon: <Plus />, onSelect: ask("Draw cards", 2, (n) => `Draw ${n}`, (count) => void act({ type: "draw", count })) },
    { label: "Search", icon: <Search />, onSelect: () => void act({ type: "search", open: true }) },
    { label: "Look at the top", icon: <BookOpen />, onSelect: ask("Look at the top of your library", 1, (n) => `Look at ${n}`, (count) => void act({ type: "lookTop", count })) },
    { label: "Mill", icon: <Skull />, onSelect: ask("Mill cards", 1, (n) => `Mill ${n}`, (count) => void act({ type: "mill", count })) },
    { label: "Shuffle", icon: <Shuffle />, onSelect: () => void act({ type: "shuffle" }) },
  ];
}
