import { useEffect, useState } from "react";
import { href } from "../../app/router.ts";
import { library } from "../../deck/library.ts";
import { Builder } from "./Builder.tsx";
import { useDeckEditor } from "./useDeckEditor.ts";
import "./builder.css";

export default function DeckScreen({ id }: { id: string }) {
  const editor = useDeckEditor(id);
  const [ready, setReady] = useState(false);
  useEffect(() => { void library.ready.then(() => setReady(true)); }, []);
  // `ready` runs this once more after the app has set its own title for the route.
  useEffect(() => { if (editor.deck) document.title = `${editor.deck.name} · DeckLab`; }, [editor.deck?.name, ready]);
  if (editor.deck) return <Builder deck={editor.deck} editor={editor} />;
  if (!ready) return <div className="empty muted" aria-busy="true">Loading</div>;
  return <div className="empty"><h2>This deck isn't on this device</h2><p>It may have been deleted, or belongs to another browser. Deleted decks stay in Settings for 30 days.</p><a className="btn primary" href={href({ name: "decks" })}>All decks</a></div>;
}
