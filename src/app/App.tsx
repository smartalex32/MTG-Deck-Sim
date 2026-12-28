import { FlaskConical, Layers, Settings as SettingsIcon, Swords } from "lucide-react";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Toaster } from "../ui/index.tsx";
import { href, useRoute, type Route } from "./router.ts";
import { SettingsScreen } from "./SettingsScreen.tsx";
import { DecksScreen } from "../screens/decks/DecksScreen.tsx";

const DeckScreen = lazy(() => import("../screens/builder/DeckScreen.tsx"));
const PlayScreen = lazy(() => import("../screens/play/PlayScreen.tsx"));
const TableScreen = lazy(() => import("../screens/table/TableScreen.tsx"));
const TestScreen = lazy(() => import("../screens/test/TestScreen.tsx"));

const NAV: { label: string; route: Route; icon: ReactNode; match: Route["name"][] }[] = [
  { label: "Decks", route: { name: "decks" }, icon: <Layers />, match: ["decks", "deck"] },
  { label: "Play", route: { name: "play" }, icon: <Swords />, match: ["play", "join"] },
  { label: "Test", route: { name: "test" }, icon: <FlaskConical />, match: ["test"] },
];
const TITLES: Record<Route["name"], string> = { decks: "Decks", deck: "Deck", play: "Play", join: "Join a game", table: "Table", test: "Test", settings: "Settings" };

function screen(route: Route) {
  switch (route.name) {
    case "deck": return <DeckScreen key={route.id} id={route.id} />;
    case "play": return <PlayScreen deckId={route.deck} />;
    case "join": return <PlayScreen key={route.code} joinCode={route.code} recoverySecret={route.secret} />;
    case "table": return <TableScreen />;
    case "test": return <TestScreen deckId={route.deck} />;
    case "settings": return <SettingsScreen />;
    default: return <DecksScreen />;
  }
}

export function App() {
  const route = useRoute();
  useEffect(() => { document.title = `${TITLES[route.name]} · DeckLab`; if (route.name !== "table") scrollTo(0, 0); }, [route.name]);
  const content = <Suspense fallback={<div className="empty muted" aria-busy="true">Loading</div>}>{screen(route)}</Suspense>;
  if (route.name === "table") return <>{content}<Toaster /></>;
  return (
    <>
      <header className="nav">
        <a className="brand" href={href({ name: "decks" })}>DeckLab</a>
        <nav aria-label="Main">{NAV.map((item) => <a key={item.label} href={href(item.route)} aria-current={item.match.includes(route.name) ? "page" : undefined}>{item.icon}{item.label}</a>)}</nav>
        <a className="btn ghost icon" href={href({ name: "settings" })} aria-label="Settings" title="Settings" aria-current={route.name === "settings" ? "page" : undefined}><SettingsIcon /></a>
      </header>
      <main>{content}</main>
      <Toaster />
    </>
  );
}
