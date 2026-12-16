import { DeckFixtureList } from "./SampleFixtures.tsx";
import type { DeckFixture } from "./sample-fixtures.ts";

/** Dedicated Decks workspace view boundary. */
export function DecksView({ onInspectFixture }: { onInspectFixture: (deck: DeckFixture) => void }) {
  return (
    <section className="workspace-panel decks-view" aria-labelledby="deck-view-title">
      <div className="section-title">
        <div>
          <h2 id="deck-view-title">Sample decklists</h2>
          <p>Standard fixtures included with the Forge CLI.</p>
        </div>
        <span className="context-tag">In development</span>
      </div>
      <DeckFixtureList onInspect={onInspectFixture} />
    </section>
  );
}
