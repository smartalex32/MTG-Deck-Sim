import { useEffect, useMemo, useState } from "react";
import { fixtureCatalog } from "./fixture-catalog.ts";
import {
  acceptDeckImport,
  evaluateDeckReadiness,
  evaluatePreviewWarnings,
  exportDeckDraftText,
  repairDraftUnresolvedEntry,
  repairImportEntry,
  reviewPastedDecklist,
  setPreviewEntryCommander,
  type ConstructionWarning,
  type DeckDraft,
  type ImportPreview,
  type ImportRepairResolution,
  type ImportReviewEntry,
} from "./import.ts";
import { createBrowserDraftStorage } from "./storage.ts";
import { DeckFixtureList } from "./SampleFixtures.tsx";
import type { DeckFixture } from "./sample-fixtures.ts";

const sampleCommanderPaste = `Commander
1 Thrasios, Triton Hero (C16) 46
1 Tymna the Weaver (C16) 48

Mainboard
1 Sol Ring (FRC) 21
1 Arcane Signet
1 Command Tower
1 Cultivate
1 Rampant Growth
1 Swords to Plowshares
1 Counterspell
10 Forest (M21) 272
8 Forest (NEO) 291
8 Island (MDD) 294
4 Plains`;

function HouseRuleWarningsBanner({ warnings }: { warnings: readonly ConstructionWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="house-rule-banner" role="note" aria-label="House-rule deck construction warnings">
      <div className="house-rule-header">
        <span className="context-tag house-rule-tag">House-rule deck</span>
        <strong>Construction warnings (non-blocking)</strong>
      </div>
      <p>These Commander construction notes do not block saving this Deck draft or marking it ready for play.</p>
      <ul>
        {warnings.map((warning, index) => (
          <li key={`${warning.code}-${warning.gameplayId ?? index}`}>{warning.message}</li>
        ))}
      </ul>
    </div>
  );
}

function EntryRepairControls({
  entry,
  allowRestore,
  onRepair,
}: {
  entry: ImportReviewEntry;
  allowRestore: boolean;
  onRepair: (entryId: string, resolution: ImportRepairResolution) => void;
}) {
  const [searchQuery, setSearchQuery] = useState(entry.cardQuery);
  const [quantityValue, setQuantityValue] = useState(String(entry.quantity ?? 1));
  const parsedQty = Number(quantityValue);
  const validQty = Number.isSafeInteger(parsedQty) && parsedQty >= 1 && parsedQty <= 999 ? parsedQty : null;
  const searchMatches = useMemo(() => fixtureCatalog.search(searchQuery, 6), [searchQuery]);

  if (entry.removed && allowRestore) {
    return (
      <div className="repair-panel">
        <span className="context-tag">Removed from import</span>
        <button
          type="button"
          className="button small-button"
          onClick={() => onRepair(entry.entryId, { action: "restore" })}
        >
          Restore line
        </button>
      </div>
    );
  }

  return (
    <div className="repair-panel">
      {entry.candidates.length > 0 && entry.status === "ambiguous" && (
        <div className="repair-candidates">
          <span>Select match:</span>
          <div className="repair-chip-list">
            {entry.candidates.map((candidate) => (
              <button
                key={candidate.gameplayId}
                type="button"
                className="button small-button"
                disabled={validQty === null}
                onClick={() =>
                  validQty !== null &&
                  onRepair(entry.entryId, {
                    action: "resolve",
                    gameplayId: candidate.gameplayId,
                    quantity: validQty,
                    commander: entry.commander,
                  })
                }
              >
                {candidate.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="repair-controls-grid">
        <div className="import-field-row">
          <label htmlFor={`repair-qty-${entry.entryId}`}>Qty (1–999)</label>
          <input
            id={`repair-qty-${entry.entryId}`}
            type="number"
            min={1}
            max={999}
            value={quantityValue}
            onChange={(event) => setQuantityValue(event.target.value)}
          />
        </div>
        <div className="import-field-row">
          <label htmlFor={`repair-search-${entry.entryId}`}>Search card catalog</label>
          <input
            id={`repair-search-${entry.entryId}`}
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Type card name to match…"
          />
        </div>
      </div>

      {validQty === null && <p className="entry-reason">Enter a whole quantity from 1 to 999 to apply a fix.</p>}

      {searchMatches.length > 0 && (
        <div className="repair-chip-list" aria-label={`Catalog matches for line ${entry.lineNumber}`}>
          {searchMatches.map((candidate) => (
            <button
              key={candidate.gameplayId}
              type="button"
              className="button small-button"
              disabled={validQty === null}
              onClick={() =>
                validQty !== null &&
                onRepair(entry.entryId, {
                  action: "resolve",
                  gameplayId: candidate.gameplayId,
                  quantity: validQty,
                  commander: entry.commander,
                })
              }
            >
              Use {candidate.name}
            </button>
          ))}
        </div>
      )}

      <div className="repair-actions-row">
        <button
          type="button"
          className="button small-button"
          aria-pressed={entry.commander}
          onClick={() => onRepair(entry.entryId, { action: "update", commander: !entry.commander })}
        >
          {entry.commander ? "Commander ✓" : "Mark commander"}
        </button>
        <button
          type="button"
          className="button small-button"
          onClick={() => onRepair(entry.entryId, { action: "remove" })}
        >
          Remove line
        </button>
      </div>
    </div>
  );
}

/** Dedicated Decks workspace view boundary for Commander Deck drafts and sample fixtures. */
export function DecksView({ onInspectFixture }: { onInspectFixture: (deck: DeckFixture) => void }) {
  const storage = useMemo(() => createBrowserDraftStorage(), []);
  const [drafts, setDrafts] = useState<readonly DeckDraft[]>(() => storage.loadDrafts());
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(() => storage.loadDrafts()[0]?.id ?? null);
  const [deckName, setDeckName] = useState("My Commander Draft");
  const [rawPaste, setRawPaste] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [exportedText, setExportedText] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    storage.saveDrafts(drafts);
  }, [drafts, storage]);

  const activeDraft = drafts.find((draft) => draft.id === selectedDraftId) ?? null;
  const activeReadiness = activeDraft ? evaluateDeckReadiness(activeDraft, fixtureCatalog) : null;
  const previewWarnings = preview ? evaluatePreviewWarnings(preview, fixtureCatalog) : [];

  function handleReview() {
    if (!rawPaste.trim()) {
      setStatusMessage("Paste a Commander decklist before reviewing.");
      return;
    }
    const nextPreview = reviewPastedDecklist(rawPaste, fixtureCatalog, { role: "account" });
    setPreview(nextPreview);
    const resolved = nextPreview.entries.filter((entry) => entry.status === "resolved" && !entry.removed).length;
    const unresolved = nextPreview.entries.filter((entry) => entry.status !== "resolved" && !entry.removed).length;
    setStatusMessage(`Reviewed ${nextPreview.entries.length} lines: ${resolved} resolved, ${unresolved} unresolved.`);
  }

  function handleLoadSample() {
    setDeckName("Thrasios & Tymna Sample");
    setRawPaste(sampleCommanderPaste);
    const nextPreview = reviewPastedDecklist(sampleCommanderPaste, fixtureCatalog, { role: "account" });
    setPreview(nextPreview);
    setStatusMessage("Loaded sample Commander list into the import preview.");
  }

  function handleRepairPreview(entryId: string, resolution: ImportRepairResolution) {
    setPreview((current) => (current ? repairImportEntry(current, entryId, resolution, fixtureCatalog) : null));
    setStatusMessage(resolution.action === "remove" ? "Removed entry from import preview." : "Updated import preview entry.");
  }

  function handleRepairDraft(draftId: string, entryId: string, resolution: ImportRepairResolution) {
    setDrafts((current) =>
      current.map((draft) =>
        draft.id === draftId ? repairDraftUnresolvedEntry(draft, entryId, resolution, fixtureCatalog) : draft,
      ),
    );
    setStatusMessage(resolution.action === "remove" ? "Removed unresolved entry from Deck draft." : "Repaired Deck draft entry.");
  }

  function handleAcceptDraft() {
    if (!preview) return;
    const accepted = acceptDeckImport(preview, fixtureCatalog, {
      name: deckName,
      role: "account",
    });
    setDrafts((current) => [accepted, ...current]);
    setSelectedDraftId(accepted.id);
    setPreview(null);
    setExportedText(null);
    setStatusMessage(
      accepted.unresolvedEntries.length > 0
        ? `Saved unfinished Deck draft "${accepted.name}" with ${accepted.unresolvedEntries.length} unresolved entry(s).`
        : `Saved "${accepted.name}" as a local Deck draft.`,
    );
  }

  function handleRenameDraft(id: string, nextName: string) {
    setDrafts((current) =>
      current.map((draft) =>
        draft.id === id
          ? { ...draft, name: nextName, updatedAt: new Date().toISOString() }
          : draft,
      ),
    );
  }

  function handleDeleteDraft(id: string) {
    setDrafts((current) => {
      const remaining = current.filter((draft) => draft.id !== id);
      if (selectedDraftId === id) setSelectedDraftId(remaining[0]?.id ?? null);
      return remaining;
    });
    setExportedText(null);
    setStatusMessage("Removed Deck draft from this device.");
  }

  function handleExportDraft(draft: DeckDraft) {
    const text = exportDeckDraftText(draft, fixtureCatalog);
    setExportedText(text);
    setStatusMessage(`Exported plain-text decklist for "${draft.name}".`);
  }

  async function handleCopyExport() {
    if (!exportedText || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(exportedText);
      setStatusMessage("Copied exported decklist to clipboard.");
    } catch {
      setStatusMessage("Copy failed; select the exported text directly.");
    }
  }

  return (
    <div className="decks-stack">
      <section className="workspace-panel commander-import-panel" aria-labelledby="commander-drafts-title">
        <div className="section-title">
          <div>
            <h2 id="commander-drafts-title">Commander Deck drafts</h2>
            <p>Paste a decklist from Moxfield, Archidekt, Arena, or MTGO, review every line, and autosave locally.</p>
          </div>
          <span className="context-tag">In development</span>
        </div>

        <div className="import-form">
          <div className="import-field-row">
            <label htmlFor="draft-name">Deck name</label>
            <input
              id="draft-name"
              type="text"
              value={deckName}
              onChange={(event) => setDeckName(event.target.value)}
              placeholder="Name this Deck draft"
            />
          </div>
          <div className="import-field-row">
            <label htmlFor="decklist-paste">Paste plain-text decklist</label>
            <textarea
              id="decklist-paste"
              rows={7}
              value={rawPaste}
              onChange={(event) => setRawPaste(event.target.value)}
              placeholder={"Commander\n1 Aesi, Tyrant of Gyre Strait\n\nMainboard\n1 Sol Ring\n10 Forest (M21) 272"}
            />
          </div>
          <div className="import-actions">
            <button type="button" className="button primary" onClick={handleReview}>
              Review decklist
            </button>
            <button type="button" className="button" onClick={handleLoadSample}>
              Load sample Commander list
            </button>
          </div>
        </div>

        {statusMessage && (
          <p className="import-notice" role="status" aria-live="polite">
            {statusMessage}
          </p>
        )}

        {preview && (
          <section className="review-preview" aria-labelledby="review-preview-title">
            <div className="section-title">
              <div>
                <h3 id="review-preview-title">Import preview</h3>
                <p>
                  {preview.entries.length} pasted lines ·{" "}
                  {preview.entries.filter((entry) => entry.status === "resolved" && !entry.removed).length} resolved ·{" "}
                  {preview.entries.filter((entry) => entry.status !== "resolved" && !entry.removed).length} unresolved ·{" "}
                  {preview.entries.filter((entry) => entry.commander && !entry.removed).length} commander(s)
                </p>
              </div>
              <button type="button" className="button primary" onClick={handleAcceptDraft}>
                Accept into Deck draft
              </button>
            </div>

            <HouseRuleWarningsBanner warnings={previewWarnings} />

            {preview.entries.length === 0 ? (
              <p className="import-empty">No card lines found in pasted text.</p>
            ) : (
              <ul className="preview-line-list">
                {preview.entries.map((entry) => (
                  <li
                    key={entry.entryId}
                    className={`preview-line status-${entry.status} ${entry.removed ? "is-removed" : ""}`}
                  >
                    <div className="preview-line-row">
                      <div className="preview-line-main">
                        <span className="line-number">L{entry.lineNumber}</span>
                        <div className="preview-line-body">
                          <strong>
                            {entry.quantity !== null ? `${entry.quantity}× ` : ""}
                            {entry.resolvedName ?? (entry.cardQuery || entry.rawLine)}
                          </strong>
                          <small>
                            Raw: <code>{entry.rawLine}</code> · Section: {entry.section}
                          </small>
                          {entry.reason && !entry.removed && <p className="entry-reason">{entry.reason}</p>}
                        </div>
                      </div>
                      <div className="preview-line-controls">
                        <span className={`context-tag status-badge-${entry.removed ? "removed" : entry.status}`}>
                          {entry.removed ? "removed" : entry.status}
                        </span>
                        {entry.status === "resolved" && !entry.removed && (
                          <>
                            <button
                              type="button"
                              className="button small-button"
                              aria-pressed={entry.commander}
                              onClick={() =>
                                setPreview((current) =>
                                  current ? setPreviewEntryCommander(current, entry.entryId, !entry.commander) : null,
                                )
                              }
                            >
                              {entry.commander ? "Commander ✓" : "Set commander"}
                            </button>
                            <button
                              type="button"
                              className="button small-button"
                              onClick={() => handleRepairPreview(entry.entryId, { action: "remove" })}
                            >
                              Remove
                            </button>
                          </>
                        )}
                        {entry.status === "resolved" && entry.removed && (
                          <button
                            type="button"
                            className="button small-button"
                            onClick={() => handleRepairPreview(entry.entryId, { action: "restore" })}
                          >
                            Restore
                          </button>
                        )}
                      </div>
                    </div>

                    {(entry.status !== "resolved" || entry.removed) && entry.status !== "resolved" && (
                      <EntryRepairControls entry={entry} allowRestore={true} onRepair={handleRepairPreview} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {drafts.length > 0 && (
          <section className="saved-drafts-section" aria-labelledby="saved-drafts-title">
            <div className="section-title">
              <h3 id="saved-drafts-title">Saved Deck drafts ({drafts.length})</h3>
              <span className="context-tag">Autosaved locally</span>
            </div>
            <ul className="draft-selector-list">
              {drafts.map((draft) => {
                const total = draft.cards.reduce((sum, card) => sum + card.copies.length, 0);
                const selected = draft.id === activeDraft?.id;
                return (
                  <li key={draft.id} className={selected ? "draft-item selected" : "draft-item"}>
                    <button
                      type="button"
                      className="draft-select-button"
                      aria-current={selected ? "true" : undefined}
                      onClick={() => {
                        setSelectedDraftId(draft.id);
                        setExportedText(null);
                      }}
                    >
                      <strong>{draft.name}</strong>
                      <small>
                        {total} cards · {draft.unresolvedEntries.length} unresolved
                      </small>
                    </button>
                    <button
                      type="button"
                      className="button small-button"
                      aria-label={`Delete draft ${draft.name}`}
                      onClick={() => handleDeleteDraft(draft.id)}
                    >
                      Delete
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {activeDraft && activeReadiness && (
          <section className="active-draft-panel" aria-labelledby="active-draft-title">
            <div className="draft-header-bar">
              <div className="import-field-row">
                <label htmlFor="active-draft-name" id="active-draft-title">
                  Active Deck draft name
                </label>
                <input
                  id="active-draft-name"
                  type="text"
                  value={activeDraft.name}
                  onChange={(event) => handleRenameDraft(activeDraft.id, event.target.value)}
                />
              </div>
              <button type="button" className="button" onClick={() => handleExportDraft(activeDraft)}>
                Export text
              </button>
            </div>

            <div className={activeReadiness.ready ? "readiness-banner is-ready" : "readiness-banner is-blocked"} role="status">
              <strong>
                {activeReadiness.ready
                  ? "All card identities resolved — ready for Game deck copy"
                  : `Readiness blocked (${activeReadiness.blockers.length} issue${activeReadiness.blockers.length === 1 ? "" : "s"})`}
              </strong>
              {activeReadiness.blockers.length > 0 && (
                <ul>
                  {activeReadiness.blockers.map((blocker, index) => (
                    <li key={blocker.code === "unresolved_entry" ? blocker.entryId : `empty-${index}`}>
                      {blocker.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <HouseRuleWarningsBanner warnings={activeReadiness.warnings} />

            {activeDraft.unresolvedEntries.length > 0 && (
              <div className="draft-unresolved-section" aria-labelledby="draft-unresolved-title">
                <h4 id="draft-unresolved-title">
                  Unresolved entries in draft ({activeDraft.unresolvedEntries.length})
                </h4>
                <ul className="preview-line-list">
                  {activeDraft.unresolvedEntries.map((entry) => (
                    <li key={entry.entryId} className={`preview-line status-${entry.status}`}>
                      <div className="preview-line-row">
                        <div className="preview-line-main">
                          <span className="line-number">L{entry.lineNumber}</span>
                          <div className="preview-line-body">
                            <strong>
                              {entry.quantity !== null ? `${entry.quantity}× ` : ""}
                              {entry.cardQuery || entry.rawLine}
                            </strong>
                            <small>
                              Raw: <code>{entry.rawLine}</code> · Section: {entry.section}
                            </small>
                            {entry.reason && <p className="entry-reason">{entry.reason}</p>}
                          </div>
                        </div>
                        <span className={`context-tag status-badge-${entry.status}`}>{entry.status}</span>
                      </div>
                      <EntryRepairControls
                        entry={entry}
                        allowRestore={false}
                        onRepair={(entryId, resolution) => handleRepairDraft(activeDraft.id, entryId, resolution)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {exportedText !== null && (
              <div className="export-box">
                <div className="section-title">
                  <label htmlFor="exported-deck-text">Plain-text export</label>
                  <button type="button" className="button small-button" onClick={handleCopyExport}>
                    Copy text
                  </button>
                </div>
                <textarea id="exported-deck-text" rows={6} readOnly value={exportedText} />
              </div>
            )}

            <ul className="draft-card-list">
              {activeDraft.cards.map((card) => (
                <li key={`${card.gameplayId}-${card.commander ? "cmd" : card.section}`}>
                  <div>
                    <strong>
                      {card.copies.length}× {card.name}
                    </strong>
                    <small>{card.commander ? "Commander" : card.section}</small>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </section>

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
    </div>
  );
}
