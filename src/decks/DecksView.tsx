import { useEffect, useMemo, useRef, useState } from "react";
import { resolveLocalCardArt } from "./art-map.ts";
import { fixtureCatalog } from "./fixture-catalog.ts";
import {
  acceptDeckImport,
  changePreviewRole,
  createGameDeckCopy,
  evaluateDeckReadiness,
  evaluatePreviewWarnings,
  exportDeckDraftText,
  repairDraftUnresolvedEntry,
  repairImportEntry,
  reviewPastedDecklist,
  setDraftBulkPrinting,
  setDraftCardCommander,
  setDraftCardQuantity,
  setDraftCopyPrinting,
  setPreviewEntryCommander,
  type ConstructionWarning,
  type DeckDraft,
  type DeckDraftCard,
  type DeckSection,
  type GameDeckCopy,
  type ImportPreview,
  type ImportRepairResolution,
  type ImportReviewEntry,
  type ImportRole,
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

function DraftCardRow({
  card,
  role,
  onChangeQuantity,
  onToggleCommander,
  onChangeCopyPrinting,
  onChangeBulkPrinting,
}: {
  card: DeckDraftCard;
  role: ImportRole;
  onChangeQuantity: (gameplayId: string, section: DeckSection, commander: boolean, nextQty: number) => void;
  onToggleCommander: (gameplayId: string, section: DeckSection, currentCommander: boolean) => void;
  onChangeCopyPrinting: (gameplayId: string, copyId: string, printingId: string) => void;
  onChangeBulkPrinting: (gameplayId: string, printingId: string) => void;
}) {
  const catalogCard = fixtureCatalog.getByGameplayId(card.gameplayId);
  const printings = catalogCard?.printings ?? [];
  const defaultPrinting = catalogCard ? fixtureCatalog.getDefaultPrinting(card.gameplayId) : undefined;
  const firstPrintingId = role === "guest" ? defaultPrinting?.printingId : card.copies[0]?.printingId;
  const displayPrinting =
    printings.find((item) => item.printingId === firstPrintingId) ?? defaultPrinting;
  const artUrl =
    displayPrinting?.imageAvailability === "available"
      ? resolveLocalCardArt(displayPrinting.artKey)
      : null;

  const printingCounts = new Map<string, number>();
  for (const copy of card.copies) {
    const effectiveId = role === "guest" ? (defaultPrinting?.printingId ?? copy.printingId) : copy.printingId;
    printingCounts.set(effectiveId, (printingCounts.get(effectiveId) ?? 0) + 1);
  }
  const hasMixedPrintings = printingCounts.size > 1;
  const printingSummary = [...printingCounts.entries()]
    .map(([printingId, count]) => {
      const label = printings.find((item) => item.printingId === printingId)?.label ?? printingId;
      return `${count}× ${label}`;
    })
    .join(", ");

  return (
    <li className="draft-card-item">
      <div className="draft-card-summary">
        {artUrl ? (
          <img className="draft-card-thumb" src={artUrl} alt="" width="48" height="67" />
        ) : (
          <div className="art-placeholder" role="img" aria-label={`${card.name} artwork unavailable`}>
            <span>{card.name}</span>
            <small>No art</small>
          </div>
        )}
        <div className="draft-card-meta">
          <strong>
            {card.copies.length}× {card.name}
          </strong>
          <small>
            {card.commander ? "Commander" : card.section}
            {displayPrinting?.artist ? ` · Art: ${displayPrinting.artist}` : ""}
          </small>
          <small className="printing-summary">
            {role === "guest" ? `Default art (Guest): ${displayPrinting?.label ?? "Default"}` : `Printings: ${printingSummary}`}
          </small>
        </div>
        <div className="draft-card-actions">
          <button
            type="button"
            className="button small-button"
            aria-label={`Decrease quantity of ${card.name}`}
            onClick={() => onChangeQuantity(card.gameplayId, card.section, card.commander, card.copies.length - 1)}
          >
            −
          </button>
          <button
            type="button"
            className="button small-button"
            aria-label={`Increase quantity of ${card.name}`}
            onClick={() => onChangeQuantity(card.gameplayId, card.section, card.commander, card.copies.length + 1)}
          >
            +
          </button>
          <button
            type="button"
            className="button small-button"
            aria-pressed={card.commander}
            onClick={() => onToggleCommander(card.gameplayId, card.section, card.commander)}
          >
            {card.commander ? "Commander ✓" : "Set commander"}
          </button>
        </div>
      </div>

      {role === "account" && printings.length > 1 && (
        <div className="printing-controls">
          <div className="bulk-printing-row">
            <label htmlFor={`bulk-print-${card.gameplayId}-${card.section}`}>Apply printing to all copies</label>
            <select
              id={`bulk-print-${card.gameplayId}-${card.section}`}
              value={hasMixedPrintings ? "" : firstPrintingId ?? ""}
              onChange={(event) => {
                if (event.target.value) onChangeBulkPrinting(card.gameplayId, event.target.value);
              }}
            >
              {hasMixedPrintings && <option value="">Mixed printings ({printingCounts.size})</option>}
              {printings.map((printing) => (
                <option key={printing.printingId} value={printing.printingId}>
                  {printing.label}
                  {printing.imageAvailability === "missing" ? " (image unavailable)" : ""}
                </option>
              ))}
            </select>
          </div>

          {card.copies.length > 1 && (
            <details className="per-copy-details" open={hasMixedPrintings || card.copies.length <= 3}>
              <summary>Per-copy Card printing choices ({card.copies.length})</summary>
              <ul className="copy-printing-list">
                {card.copies.map((copy, index) => (
                  <li key={copy.copyId} className="copy-printing-row">
                    <label htmlFor={`copy-print-${copy.copyId}`}>Copy {index + 1}</label>
                    <select
                      id={`copy-print-${copy.copyId}`}
                      value={copy.printingId}
                      onChange={(event) => onChangeCopyPrinting(card.gameplayId, copy.copyId, event.target.value)}
                    >
                      {printings.map((printing) => (
                        <option key={printing.printingId} value={printing.printingId}>
                          {printing.label}
                          {printing.imageAvailability === "missing" ? " (image unavailable)" : ""}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </li>
  );
}

/** Dedicated Decks workspace view boundary for Commander Deck drafts and sample fixtures. */
export function DecksView({ onInspectFixture }: { onInspectFixture: (deck: DeckFixture) => void }) {
  const storage = useMemo(() => createBrowserDraftStorage(), []);
  const initialDrafts = useMemo(() => storage.loadDrafts(), [storage]);
  const [drafts, setDrafts] = useState<readonly DeckDraft[]>(initialDrafts);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(() => initialDrafts[0]?.id ?? null);
  const hasUserMutatedDrafts = useRef(false);
  const [saveError, setSaveError] = useState(false);
  const [guestDraft, setGuestDraft] = useState<DeckDraft | null>(null);
  const [capturedCopies, setCapturedCopies] = useState<
    Record<string, { readonly copy: GameDeckCopy; readonly sourceDraft: DeckDraft }>
  >({});
  const [importRole, setImportRole] = useState<ImportRole>("account");
  const [deckName, setDeckName] = useState("My Commander Draft");
  const [rawPaste, setRawPaste] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [exportedText, setExportedText] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    if (!hasUserMutatedDrafts.current) return;
    const saved = storage.saveDrafts(drafts);
    setSaveError(!saved);
    if (!saved) {
      setStatusMessage("Local autosave failed — browser storage may be full or restricted.");
    }
  }, [drafts, storage]);

  const activeAccountDraft = drafts.find((draft) => draft.id === selectedDraftId) ?? null;
  const activeDraft = importRole === "guest" ? guestDraft : activeAccountDraft;
  const activeReadiness = activeDraft ? evaluateDeckReadiness(activeDraft, fixtureCatalog) : null;
  const activeCaptured = activeDraft ? capturedCopies[activeDraft.id] ?? null : null;
  const activeCapturedCopy = activeCaptured?.copy ?? null;
  const previewWarnings = preview ? evaluatePreviewWarnings(preview, fixtureCatalog) : [];

  function handleRoleChange(nextRole: ImportRole) {
    setImportRole(nextRole);
    setExportedText(null);
    setPreview((current) => (current ? changePreviewRole(current, nextRole, fixtureCatalog) : null));
    setStatusMessage(
      nextRole === "guest"
        ? "Guest mode active: pasted printing hints are ignored and default card art is enforced."
        : "Signed-in draft mode active: per-copy Card printings and local autosave enabled.",
    );
  }

  function handleReview() {
    if (!rawPaste.trim()) {
      setStatusMessage("Paste a Commander decklist before reviewing.");
      return;
    }
    const nextPreview = reviewPastedDecklist(rawPaste, fixtureCatalog, { role: importRole });
    setPreview(nextPreview);
    const resolved = nextPreview.entries.filter((entry) => entry.status === "resolved" && !entry.removed).length;
    const unresolved = nextPreview.entries.filter((entry) => entry.status !== "resolved" && !entry.removed).length;
    setStatusMessage(`Reviewed ${nextPreview.entries.length} lines: ${resolved} resolved, ${unresolved} unresolved.`);
  }

  function handleLoadSample() {
    setDeckName("Thrasios & Tymna Sample");
    setRawPaste(sampleCommanderPaste);
    const nextPreview = reviewPastedDecklist(sampleCommanderPaste, fixtureCatalog, { role: importRole });
    setPreview(nextPreview);
    setStatusMessage("Loaded sample Commander list into the import preview.");
  }

  function handleRepairPreview(entryId: string, resolution: ImportRepairResolution) {
    setPreview((current) => (current ? repairImportEntry(current, entryId, resolution, fixtureCatalog) : null));
    setStatusMessage(resolution.action === "remove" ? "Removed entry from import preview." : "Updated import preview entry.");
  }

  function handleRepairDraft(draftId: string, entryId: string, resolution: ImportRepairResolution) {
    if (importRole === "guest") {
      setGuestDraft((current) =>
        current && current.id === draftId ? repairDraftUnresolvedEntry(current, entryId, resolution, fixtureCatalog) : current,
      );
    } else {
      hasUserMutatedDrafts.current = true;
      setDrafts((current) =>
        current.map((draft) =>
          draft.id === draftId ? repairDraftUnresolvedEntry(draft, entryId, resolution, fixtureCatalog) : draft,
        ),
      );
    }
    setStatusMessage(resolution.action === "remove" ? "Removed unresolved entry." : "Repaired entry.");
  }

  function handleAcceptDraft() {
    if (!preview) return;
    const accepted = acceptDeckImport(preview, fixtureCatalog, {
      name: deckName,
      role: importRole,
    });
    setPreview(null);
    setExportedText(null);
    if (importRole === "guest") {
      setGuestDraft(accepted);
      setStatusMessage(
        accepted.unresolvedEntries.length > 0
          ? `Guest list loaded with ${accepted.unresolvedEntries.length} unresolved entry(s). Repair before readiness.`
          : `Guest list "${accepted.name}" loaded with deterministic default art.`,
      );
      return;
    }
    hasUserMutatedDrafts.current = true;
    setDrafts((current) => [accepted, ...current]);
    setSelectedDraftId(accepted.id);
    setStatusMessage(
      accepted.unresolvedEntries.length > 0
        ? `Saved unfinished Deck draft "${accepted.name}" with ${accepted.unresolvedEntries.length} unresolved entry(s).`
        : `Saved "${accepted.name}" as a local Deck draft.`,
    );
  }

  function handleRenameDraft(id: string, nextName: string) {
    if (importRole === "guest") {
      setGuestDraft((current) =>
        current && current.id === id ? { ...current, name: nextName, updatedAt: new Date().toISOString() } : current,
      );
      return;
    }
    hasUserMutatedDrafts.current = true;
    setDrafts((current) =>
      current.map((draft) =>
        draft.id === id
          ? { ...draft, name: nextName, updatedAt: new Date().toISOString() }
          : draft,
      ),
    );
  }

  function handleDeleteDraft(id: string) {
    const remaining = drafts.filter((draft) => draft.id !== id);
    hasUserMutatedDrafts.current = true;
    setDrafts(remaining);
    if (selectedDraftId === id) {
      setSelectedDraftId(remaining[0]?.id ?? null);
    }
    setCapturedCopies((current) => {
      const { [id]: _removed, ...rest } = current;
      return rest;
    });
    setExportedText(null);
    setStatusMessage("Removed Deck draft from this device.");
  }

  function commitUpdatedDraft(nextDraft: DeckDraft) {
    if (nextDraft.role === "guest") {
      setGuestDraft(nextDraft);
      return;
    }
    hasUserMutatedDrafts.current = true;
    setDrafts((current) => current.map((draft) => (draft.id === nextDraft.id ? nextDraft : draft)));
  }

  function handleChangeQuantity(gameplayId: string, section: DeckSection, commander: boolean, nextQty: number) {
    if (!activeDraft) return;
    try {
      const nextDraft = setDraftCardQuantity(
        activeDraft,
        gameplayId,
        section,
        commander,
        nextQty,
        fixtureCatalog,
      );
      commitUpdatedDraft(nextDraft);
      setStatusMessage(nextQty === 0 ? "Removed card from Deck draft." : `Updated card quantity to ${nextQty}.`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not update card quantity.");
    }
  }

  function handleToggleDraftCommander(gameplayId: string, section: DeckSection, currentCommander: boolean) {
    if (!activeDraft) return;
    const nextDraft = setDraftCardCommander(
      activeDraft,
      gameplayId,
      section,
      currentCommander,
      !currentCommander,
    );
    commitUpdatedDraft(nextDraft);
    setStatusMessage(!currentCommander ? "Marked card as commander." : "Moved card out of commander slot.");
  }

  function handleCaptureGameDeckCopy() {
    if (!activeDraft || !activeReadiness?.ready) return;
    try {
      const copy = createGameDeckCopy(activeDraft, fixtureCatalog);
      setCapturedCopies((current) => ({ ...current, [activeDraft.id]: { copy, sourceDraft: activeDraft } }));
      setStatusMessage(`Captured immutable Game deck copy for "${activeDraft.name}".`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not capture Game deck copy.");
    }
  }

  function handleUnreadyGameDeckCopy(draftId: string) {
    setCapturedCopies((current) => {
      const { [draftId]: _removed, ...rest } = current;
      return rest;
    });
    setStatusMessage("Unreadied Game deck copy. You can edit the draft and capture a new copy.");
  }

  function handleChangeCopyPrinting(gameplayId: string, copyId: string, printingId: string) {
    if (!activeDraft || activeDraft.role === "guest") return;
    try {
      const nextDraft = setDraftCopyPrinting(activeDraft, gameplayId, copyId, printingId, fixtureCatalog);
      commitUpdatedDraft(nextDraft);
      setStatusMessage("Updated Card printing for selected copy.");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not update Card printing.");
    }
  }

  function handleChangeBulkPrinting(gameplayId: string, printingId: string) {
    if (!activeDraft || activeDraft.role === "guest") return;
    try {
      const nextDraft = setDraftBulkPrinting(activeDraft, gameplayId, printingId, fixtureCatalog);
      commitUpdatedDraft(nextDraft);
      setStatusMessage("Applied Card printing to all copies of that card.");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not update Card printings.");
    }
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
            <p>Paste a decklist from Moxfield, Archidekt, Arena, or MTGO, review every line, and prepare for play.</p>
          </div>
          <span className="context-tag">In development</span>
        </div>

        <div className="role-switcher" role="group" aria-label="Import player role">
          <button
            type="button"
            className={importRole === "account" ? "button primary" : "button"}
            aria-pressed={importRole === "account"}
            onClick={() => handleRoleChange("account")}
          >
            Signed-in Deck draft
          </button>
          <button
            type="button"
            className={importRole === "guest" ? "button primary" : "button"}
            aria-pressed={importRole === "guest"}
            onClick={() => handleRoleChange("guest")}
          >
            Guest paste (default art)
          </button>
        </div>
        <p className="role-note">
          {importRole === "guest"
            ? "Guest lists always bind deterministic default card art, ignore pasted printing hints, and stay in this session without saving to a persistent Deck library."
            : "Signed-in drafts autosave locally and preserve per-copy Card printing choices."}
        </p>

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
                {importRole === "guest" ? "Use Guest decklist" : "Accept into Deck draft"}
              </button>
            </div>

            <HouseRuleWarningsBanner warnings={previewWarnings} />

            {preview.entries.length === 0 ? (
              <p className="import-empty">No card lines found in pasted text.</p>
            ) : (
              <ul className="preview-line-list">
                {preview.entries.map((entry) => {
                  const previewCard = entry.gameplayId ? fixtureCatalog.getByGameplayId(entry.gameplayId) : undefined;
                  const firstPrinting = previewCard?.printings.find((p) => p.printingId === entry.printingIds[0]);
                  return (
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
                              {firstPrinting ? ` · Printing: ${firstPrinting.label}` : ""}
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

                      {entry.status !== "resolved" && (
                        <EntryRepairControls entry={entry} allowRestore={true} onRepair={handleRepairPreview} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {importRole === "account" && drafts.length > 0 && (
          <section className="saved-drafts-section" aria-labelledby="saved-drafts-title">
            <div className="section-title">
              <h3 id="saved-drafts-title">Saved Deck drafts ({drafts.length})</h3>
              <span className={saveError ? "context-tag status-badge-invalid" : "context-tag"}>
                {saveError ? "Autosave failed" : "Autosaved locally"}
              </span>
            </div>
            <ul className="draft-selector-list">
              {drafts.map((draft) => {
                const total = draft.cards.reduce((sum, card) => sum + card.copies.length, 0);
                const selected = draft.id === activeAccountDraft?.id;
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
                  {activeDraft.role === "guest" ? "Guest decklist name" : "Active Deck draft name"}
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

            <div className={activeReadiness.ready ? "readiness-banner is-ready" : "readiness-banner is-blocked"}>
              <div className="readiness-header">
                <strong>
                  {activeReadiness.ready
                    ? "All card identities resolved — ready for Game deck copy"
                    : `Readiness blocked (${activeReadiness.blockers.length} issue${activeReadiness.blockers.length === 1 ? "" : "s"})`}
                </strong>
                <button
                  type="button"
                  className="button primary"
                  disabled={!activeReadiness.ready}
                  onClick={handleCaptureGameDeckCopy}
                >
                  {activeCapturedCopy ? "Re-capture Game deck copy" : "Ready · Capture Game deck copy"}
                </button>
              </div>
              {activeReadiness.blockers.length > 0 && (
                <ul>
                  {activeReadiness.blockers.map((blocker, index) => (
                    <li
                      key={
                        blocker.code === "unresolved_entry"
                          ? blocker.entryId
                          : blocker.code === "missing_catalog_card"
                            ? `missing-${blocker.gameplayId}`
                            : `empty-${index}`
                      }
                    >
                      {blocker.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {activeCapturedCopy && (
              <section className="captured-copy-panel" aria-labelledby="captured-copy-title">
                <div className="section-title">
                  <div>
                    <div className="house-rule-header">
                      <span className="context-tag copy-locked-tag">Game deck copy · Locked</span>
                      {activeCapturedCopy.isHouseRuleDeck && (
                        <span className="context-tag house-rule-tag">House-rule deck</span>
                      )}
                      {activeCapturedCopy.role === "guest" && (
                        <span className="context-tag">Default art (Guest)</span>
                      )}
                    </div>
                    <h4 id="captured-copy-title">{activeCapturedCopy.sourceDraftName}</h4>
                    <small>
                      {activeCapturedCopy.totalCards} cards ·{" "}
                      {activeCapturedCopy.commanders.map((cmd) => cmd.name).join(" / ") || "No commander"} · Captured{" "}
                      {new Date(activeCapturedCopy.capturedAt).toLocaleTimeString()}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="button"
                    onClick={() => handleUnreadyGameDeckCopy(activeDraft.id)}
                  >
                    Unready
                  </button>
                </div>
                {activeCaptured && activeCaptured.sourceDraft !== activeDraft && (
                  <p className="copy-stale-note" role="status">
                    Draft edited after readiness — your captured Game deck copy is unchanged. Unready or re-capture to update it.
                  </p>
                )}
              </section>
            )}

            <HouseRuleWarningsBanner warnings={activeReadiness.warnings} />

            {activeDraft.unresolvedEntries.length > 0 && (
              <section className="draft-unresolved-section" aria-labelledby="draft-unresolved-title">
                <h4 id="draft-unresolved-title">
                  Unresolved entries ({activeDraft.unresolvedEntries.length})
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
              </section>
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
                <DraftCardRow
                  key={`${card.gameplayId}-${card.commander ? "cmd" : card.section}`}
                  card={card}
                  role={activeDraft.role}
                  onChangeQuantity={handleChangeQuantity}
                  onToggleCommander={handleToggleDraftCommander}
                  onChangeCopyPrinting={handleChangeCopyPrinting}
                  onChangeBulkPrinting={handleChangeBulkPrinting}
                />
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
