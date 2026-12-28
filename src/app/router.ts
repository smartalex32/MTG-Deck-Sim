// Hash routes keep deep links working on a static host.
import { useSyncExternalStore } from "react";

export type Route =
  | { name: "decks" }
  | { name: "deck"; id: string }
  | { name: "play"; deck?: string }
  | { name: "join"; code: string; secret?: string }
  | { name: "table" }
  | { name: "test"; deck?: string }
  | { name: "settings" };

export function parseRoute(hash: string): Route {
  const [path, ...rest] = hash.replace(/^#\/?/, "").split("/").map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  switch (path) {
    case "deck": return rest[0] ? { name: "deck", id: rest[0] } : { name: "decks" };
    case "play": return { name: "play", deck: rest[0] || undefined };
    case "join": return rest[0] ? { name: "join", code: rest[0].toUpperCase(), secret: rest[1] || undefined } : { name: "play" };
    case "table": return { name: "table" };
    case "test": case "lab": return { name: "test", deck: rest[0] || undefined };
    case "settings": return { name: "settings" };
    default: return { name: "decks" };
  }
}

export function href(route: Route): string {
  const parts: (string | undefined)[] = route.name === "deck" ? ["deck", route.id]
    : route.name === "join" ? ["join", route.code, route.secret]
    : route.name === "play" || route.name === "test" ? [route.name, route.deck]
    : [route.name];
  return `#/${parts.filter((part) => part !== undefined).map((part) => encodeURIComponent(part!)).join("/")}`;
}

export function navigate(route: Route, options: { replace?: boolean } = {}) {
  if (options.replace) { history.replaceState(null, "", href(route)); dispatchEvent(new HashChangeEvent("hashchange")); }
  else location.hash = href(route);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore((listener) => { addEventListener("hashchange", listener); return () => removeEventListener("hashchange", listener); }, () => location.hash);
  return parseRoute(hash);
}
