// Per-device preferences.
import { useSyncExternalStore } from "react";

export interface Settings {
  playerName: string;
  currency: "usd" | "eur";
  /** Resolve your own spells at once when nobody can respond. */
  autoResolve: boolean;
  fastBots: boolean;
  sound: boolean;
}
const DEFAULTS: Settings = { playerName: "", currency: "usd", autoResolve: true, fastBots: false, sound: true };
const KEY = "decklab.settings.v1";

let settings: Settings = DEFAULTS;
try { settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { /* blocked or corrupt storage: use defaults */ }
const listeners = new Set<() => void>();

export const getSettings = () => settings;
export function updateSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* still applies this session */ }
  listeners.forEach((listener) => listener());
}
export const useSettings = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, getSettings);
