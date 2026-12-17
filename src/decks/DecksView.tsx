import { useEffect, useMemo, useRef, useState } from "react";
import { resolveLocalCardArt } from "./art-map.ts";
import { cardCatalog, draftLookupNames, liveCatalog, previewLookupNames, useCatalogVersion, useScryfallSearchFallback } from "./live-catalog.ts";
import {
  acceptDeckImport,
  changePreviewRole,
  createGameDeckCopy,
  evaluateDeckReadiness,
  exportDeckDraftText,
  repairDraftUnresolvedEntry,
  repairImportEntry,
  reviewPastedDecklist,
  setDraftBulkPrinting,
  setDraftCardCommander,
  setDraftCardQuantity,
  setDraftCopyPrinting,
  setPreviewEntryCommander,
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
import { deckFixtures, type DeckFixture } from "./sample-fixtures.ts";
import {
  addCardToDraft,
  buildLibraryEntry,
  combinedColorIdentity,
  createBlankDraft,
  deckCardTotal,
  duplicateDraft,
  effectiveArtKey,
  filterLibrary,
  libraryFilterCounts,
  printingAssignment,
  printingCounts,
  setDraftPrintingCounts,
  type LibraryFilter,
} from "./library.ts";
import {
  applySnapshot,
  createBrowserRevisionStorage,
  ensureBaselines,
  gameDeckCopyStaleness,
  latestRevision,
  pinnedRevisionsFor,
  pruneRevisions,
  recordRevision,
  restoreRevision,
  type DeckRevisionStore,
} from "./revisions.ts";
import type { ManaColor } from "./catalog.ts";
import { DeckCardList, ManaCost } from "./DeckCardList.tsx";
import { DeckInsights } from "./DeckInsights.tsx";
import { moveDraftCard, type GroupMode } from "./deck-groups.ts";
import { ImportReview } from "./ImportReview.tsx";

const sampleCommanderPaste = `// Thrasios & Tymna — Value Pile
Commander
1 Thrasios, Triton Hero (C16) 46
1 Tymna the Weaver (C16) 48

Mainboard
1 Sol Ring (FRC) 21
1 Arcane Signet (FRC) 20 *F*
1x Counterspell [DSC]
1 Command Tower
1 Cultivate
1 Rampant Growth
1 Swords to Plowshares
10 Forest (M21) 272
8 Forest (NEO) 291
8 Island (MDD) 294
4 Plains`;

const sampleRepairPaste = `// Thrasios & Tymna — Repair Walkthrough
Commander
1 Thrasios, Triton Hero (C16) 46
1 Tymna the Weaver (C16) 48

Deck
1 Sol Ring (FRC) 21
1 Arcane Signet (FRC) 20 *F*
1x Counterspell [DSC]
10 Forest (M21) 272
8 Forest (NEO) 291
1 Llanowar
1 Llanowar Elfs
0 Evolving Wilds
1 Lightning Bolt
1200 Island`;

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
  const catalogVersion = useScryfallSearchFallback(searchQuery);
  const searchMatches = useMemo(() => cardCatalog.search(searchQuery, 6), [searchQuery, catalogVersion]);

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

  const resolveTo = (gameplayId: string) =>
    validQty !== null && onRepair(entry.entryId, { action: "resolve", gameplayId, quantity: validQty, commander: entry.commander });
  const matches = [
    ...(entry.status === "ambiguous" ? entry.candidates : []),
    ...searchMatches.filter((match) => entry.status !== "ambiguous" || !entry.candidates.some((candidate) => candidate.gameplayId === match.gameplayId)),
  ];

  return (
    <div className="dk-repair">
      <div className="dk-repair-inputs">
        <label className="visually-hidden" htmlFor={`repair-qty-${entry.entryId}`}>Quantity</label>
        <input
          id={`repair-qty-${entry.entryId}`}
          className="dk-repair-qty"
          type="number"
          inputMode="numeric"
          min={1}
          max={999}
          value={quantityValue}
          onChange={(event) => setQuantityValue(event.target.value)}
        />
        <label className="visually-hidden" htmlFor={`repair-search-${entry.entryId}`}>Search for the card</label>
        <input
          id={`repair-search-${entry.entryId}`}
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search card name…"
        />
      </div>
      {validQty === null && <p className="dk-issue-reason">Enter a quantity from 1 to 999.</p>}
      {matches.length > 0 ? (
        <ul className="dk-repair-matches" aria-label={`Card matches for line ${entry.lineNumber}`}>
          {matches.slice(0, 6).map((candidate) => (
            <li key={candidate.gameplayId}>
              <button type="button" disabled={validQty === null} aria-label={`Use ${candidate.name}`} onClick={() => resolveTo(candidate.gameplayId)}>
                <span className="dk-name">{candidate.name}</span>
                <ManaCost symbols={candidate.mana?.manaSymbols} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dk-issue-reason">No matches yet. Edit the name to search.</p>
      )}
      <div className="dk-inline-actions">
        <button type="button" className="dk-btn" aria-pressed={entry.commander} onClick={() => onRepair(entry.entryId, { action: "update", commander: !entry.commander })}>
          {entry.commander ? "★ Commander" : "☆ Commander"}
        </button>
        <button type="button" className="dk-btn dk-btn-danger" onClick={() => onRepair(entry.entryId, { action: "remove" })}>
          Remove line
        </button>
      </div>
    </div>
  );
}

function ArtThumb({ artKey, label, size = 40 }: { artKey: string | null; label: string; size?: number }) {
  const url = resolveLocalCardArt(artKey);
  return url ? (
    <img className="deck-art" src={url} alt="" width={size} height={Math.round(size * 1.12)} />
  ) : (
    <span className="deck-art art-placeholder" role="img" aria-label={`${label} artwork unavailable`} style={{ width: size, height: Math.round(size * 1.12) }}>
      <small>No art</small>
    </span>
  );
}

function ColorPips({ colors }: { colors: readonly ManaColor[] }) {
  if (colors.length === 0) return <span className="color-pips" aria-label="Colorless"><i className="pip pip-C" /></span>;
  return (
    <span className="color-pips" aria-label={`Color identity ${colors.join("")}`}>
      {colors.map((color) => (
        <i key={color} className={`pip pip-${color}`} title={color} />
      ))}
    </span>
  );
}

/** Card printing popover (desktop) / bottom sheet (mobile): per-copy steppers must sum to quantity. */
function PrintingPicker({
  card,
  role,
  onApply,
  onBulk,
  onClose,
}: {
  card: DeckDraftCard;
  role: ImportRole;
  onApply: (gameplayId: string, counts: Record<string, number>) => void;
  onBulk: (gameplayId: string, printingId: string) => void;
  onClose: () => void;
}) {
  const record = cardCatalog.getByGameplayId(card.gameplayId);
  const printings = record?.printings ?? [];
  const [counts, setCounts] = useState<Record<string, number>>(() => printingCounts(card));
  const assignment = printingAssignment(card, counts);
  const guest = role === "guest";
  const defaultId = record?.defaultPrintingId;

  function step(printingId: string, delta: number) {
    setCounts((current) => ({ ...current, [printingId]: Math.max(0, (current[printingId] ?? 0) + delta) }));
  }

  return (
    <div className="printing-popover" role="dialog" aria-label={`Card printing for ${card.name}`}>
      <div className="printing-popover-head">
        <strong>Card printing · {card.name}</strong>
        <button type="button" className="button small-button" onClick={onClose} aria-label="Close Card printing picker">
          Close
        </button>
      </div>
      {guest && <p className="entry-reason">Guest preview locks deterministic default art. Create an account to choose printings.</p>}
      <ul className="printing-option-list">
        {printings.map((printing) => {
          const count = guest ? (printing.printingId === defaultId ? card.copies.length : 0) : (counts[printing.printingId] ?? 0);
          return (
            <li key={printing.printingId} className="printing-option">
              {printing.imageAvailability === "available" ? (
                <ArtThumb artKey={printing.artKey} label={printing.label} size={36} />
              ) : (
                <span className="deck-art art-placeholder neutral-frame" role="img" aria-label="Image unavailable" style={{ width: 36, height: 40 }}>
                  <small>No image</small>
                </span>
              )}
              <div className="printing-option-meta">
                <span>{printing.label}</span>
                <small>{printing.artist ?? "Artist unknown"}{printing.imageAvailability === "missing" ? " · image unavailable" : ""}</small>
              </div>
              <div className="stepper" aria-label={`Copies using ${printing.label}`}>
                <button type="button" className="button small-button" disabled={guest || count === 0} aria-label={`Fewer ${printing.label}`} onClick={() => step(printing.printingId, -1)}>−</button>
                <output>{count}</output>
                <button type="button" className="button small-button" disabled={guest || assignment.assigned >= assignment.quantity} aria-label={`More ${printing.label}`} onClick={() => step(printing.printingId, 1)}>+</button>
              </div>
              <button type="button" className="button small-button" disabled={guest} onClick={() => onBulk(card.gameplayId, printing.printingId)}>
                All
              </button>
            </li>
          );
        })}
      </ul>
      <div className="printing-popover-foot">
        <span className={assignment.valid ? "context-tag" : "context-tag status-badge-invalid"} role="status">
          Assigned {assignment.assigned}/{assignment.quantity}
        </span>
        <button type="button" className="button primary" disabled={guest || !assignment.valid} onClick={() => onApply(card.gameplayId, counts)}>
          Apply
        </button>
      </div>
    </div>
  );
}

const GROUP_MODE_KEY = "decklab.deck-group-mode.v1";
const ISSUE_PREVIEW = 5;
const groupModes: ReadonlyArray<readonly [GroupMode, string]> = [
  ["type", "Type"],
  ["mana", "Mana value"],
  ["role", "Role"],
];
const libraryFilters: ReadonlyArray<readonly [LibraryFilter, string]> = [
  ["all", "All"],
  ["drafts", "Drafts"],
  ["ready", "Ready"],
  ["house-rule", "House-rule deck"],
];

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

interface CapturedEntry {
  readonly copy: GameDeckCopy;
  readonly sourceDraft: DeckDraft;
  /** Deck revision captured from; null for Guest drafts, which keep no revisions. */
  readonly revision: number | null;
}

/** Decks workspace: Deck library & builder with local Deck revisions and Card printing picker. */
export function DecksView({ onInspectFixture, importRequested = false }: { onInspectFixture: (deck: DeckFixture) => void; importRequested?: boolean }) {
  const storage = useMemo(() => createBrowserDraftStorage(), []);
  const revisionStorage = useMemo(() => createBrowserRevisionStorage(), []);
  const initialDrafts = useMemo(() => storage.loadDrafts(), [storage]);
  const [drafts, setDrafts] = useState<readonly DeckDraft[]>(initialDrafts);
  const [revisions, setRevisions] = useState<DeckRevisionStore>(() => ensureBaselines(revisionStorage.load(), initialDrafts));
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(() => initialDrafts[0]?.id ?? null);
  const hasUserMutatedDrafts = useRef(false);
  const [saveError, setSaveError] = useState(false);
  const [guestDraft, setGuestDraft] = useState<DeckDraft | null>(null);
  const [capturedCopies, setCapturedCopies] = useState<Record<string, CapturedEntry>>({});
  const [importRole, setImportRole] = useState<ImportRole>("account");
  const [deckName, setDeckName] = useState("My Commander Draft");
  const [rawPaste, setRawPaste] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [exportedText, setExportedText] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("all");
  const [groupMode, setGroupMode] = useState<GroupMode>(() => {
    try {
      const saved = window.localStorage.getItem(GROUP_MODE_KEY);
      return saved === "mana" || saved === "role" ? saved : "type";
    } catch {
      return "type";
    }
  });
  function changeGroupMode(mode: GroupMode) {
    setGroupMode(mode);
    try {
      window.localStorage.setItem(GROUP_MODE_KEY, mode);
    } catch {
      // Remembering the grouping is a convenience only.
    }
  }
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [showImport, setShowImportState] = useState(importRequested);
  // #import opens the import mode; leaving it returns the URL to #decks.
  useEffect(() => { if (importRequested) setShowImportState(true); }, [importRequested]);
  function setShowImport(open: boolean) {
    setShowImportState(open);
    if (!open && window.location.hash === "#import") window.location.hash = "decks";
  }
  const [mobilePane, setMobilePane] = useState<"list" | "builder">("list");
  const [printingTarget, setPrintingTarget] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const catalogVersion = useCatalogVersion();
  const searchCatalogVersion = useScryfallSearchFallback(searchQuery);
  const [lookingUp, setLookingUp] = useState(false);
  const reviewRequest = useRef(0);

  // Drafts saved with unknown cards (or whose cached cards were cleared): look them up
  // on Scryfall, then resolve every unresolved line the catalog can now match exactly.
  useEffect(() => {
    const pool = guestDraft ? [...drafts, guestDraft] : drafts;
    const names = draftLookupNames(pool, liveCatalog);
    if (names.length === 0) return;
    let cancelled = false;
    setLookingUp(true);
    liveCatalog
      .lookupMissing(names)
      .then(({ added, notFound }) => {
        if (cancelled) return;
        if (added > 0) {
          setStatusMessage(
            `Found ${added} card${added === 1 ? "" : "s"} on Scryfall${notFound.length > 0 ? `; ${notFound.length} still unknown` : ""}.`,
          );
        }
      })
      .catch(() => {
        if (!cancelled) setStatusMessage("Scryfall lookup failed — check your connection. Unknown cards stay unresolved.");
      })
      .finally(() => {
        if (!cancelled) setLookingUp(false);
      });
    return () => {
      cancelled = true;
    };
  }, [drafts, guestDraft]);

  // Once the catalog grows, auto-resolve unresolved draft lines that now match exactly.
  useEffect(() => {
    const resolveDraft = (draft: DeckDraft): DeckDraft => {
      let next = draft;
      for (const entry of draft.unresolvedEntries) {
        if (entry.removed || (entry.status !== "unknown" && entry.status !== "ambiguous")) continue;
        const lookup = cardCatalog.lookupByName(entry.cardQuery);
        if (lookup.status !== "exact") continue;
        next = repairDraftUnresolvedEntry(next, entry.entryId, { action: "resolve", gameplayId: lookup.card.gameplayId }, cardCatalog);
      }
      return next;
    };
    if (drafts.some((draft) => resolveDraft(draft) !== draft)) {
      mutateAccount((current) => current.map(resolveDraft));
    }
    setGuestDraft((current) => (current ? resolveDraft(current) : current));
    // Runs only when the catalog gains cards; drafts are read fresh inside the updater.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogVersion]);

  const links = useMemo(
    () => Object.entries(capturedCopies).flatMap(([draftId, entry]) => (entry.revision === null ? [] : [{ draftId, revision: entry.revision }])),
    [capturedCopies],
  );

  useEffect(() => {
    if (!hasUserMutatedDrafts.current) return;
    const saved = storage.saveDrafts(drafts);
    setSaveError(!saved);
    if (!saved) setStatusMessage("Local autosave failed — browser storage may be full or restricted.");
    setRevisions((current) => {
      let next = current;
      for (const draft of drafts) {
        const pinned = pinnedRevisionsFor(links, draft.id);
        const history = recordRevision(next[draft.id], draft, { pinned });
        if (history && history !== next[draft.id]) next = { ...next, [draft.id]: pruneRevisions(history, { pinned }) };
      }
      return next;
    });
    // links intentionally excluded: capture only pins, it never creates revisions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, storage]);

  useEffect(() => {
    revisionStorage.save(revisions);
  }, [revisions, revisionStorage]);

  const guestMode = importRole === "guest";
  const activeAccountDraft = drafts.find((draft) => draft.id === selectedDraftId) ?? null;
  const activeDraft = guestMode ? guestDraft : activeAccountDraft;
  const activeReadiness = activeDraft ? evaluateDeckReadiness(activeDraft, cardCatalog) : null;
  const activeCaptured = activeDraft ? capturedCopies[activeDraft.id] ?? null : null;
  const activeHistory = activeDraft && activeDraft.role === "account" ? revisions[activeDraft.id] : undefined;
  const activeRevision = activeHistory ? latestRevision(activeHistory).revision : null;
  const libraryEntries = useMemo(
    () => (guestMode ? (guestDraft ? [guestDraft] : []) : drafts).map((draft) => buildLibraryEntry(draft, cardCatalog)),
    // catalogVersion: entries re-evaluate when Scryfall cards arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drafts, guestDraft, guestMode, catalogVersion],
  );
  const visibleEntries = filterLibrary(libraryEntries, libraryFilter);
  const filterCounts = libraryFilterCounts(libraryEntries);
  const searchMatches = useMemo(
    () => (searchQuery.trim() ? cardCatalog.search(searchQuery, 6) : []),
    [searchQuery, searchCatalogVersion],
  );
  const printingCard = activeDraft?.cards.find((card) => card.gameplayId === printingTarget) ?? null;

  function mutateAccount(updater: (current: readonly DeckDraft[]) => readonly DeckDraft[]) {
    hasUserMutatedDrafts.current = true;
    setDrafts(updater);
  }

  function handleRoleChange(nextRole: ImportRole) {
    setImportRole(nextRole);
    setExportedText(null);
    setPrintingTarget(null);
    setPreview((current) =>
      current ? changePreviewRole(current, nextRole, cardCatalog, { restoreHints: rawPaste.trim().length > 0 }) : null,
    );
    setStatusMessage(
      nextRole === "guest"
        ? "Guest preview: this deck stays in the tab, printing hints are ignored, and default art is locked."
        : "Signed-in mode: per-copy Card printings, local autosave, and Deck revisions enabled.",
    );
  }

  function handleUpgradeGuestToAccount() {
    const hasOriginalPaste = rawPaste.trim().length > 0;
    const upgraded = preview
      ? changePreviewRole(preview, "account", cardCatalog, { restoreHints: hasOriginalPaste })
      : null;
    const restoredCount = upgraded
      ? upgraded.entries.filter((entry) => !entry.removed && entry.printingHint !== undefined).length
      : 0;
    setImportRole("account");
    setExportedText(null);
    setPrintingTarget(null);
    setPreview(upgraded);
    setStatusMessage(
      hasOriginalPaste && restoredCount > 0
        ? `Account preview enabled — repairs kept and ${restoredCount} printing hint${restoredCount === 1 ? "" : "s"} restored.`
        : "Account preview enabled — repairs kept and Deck library saving unlocked.",
    );
  }

  function handleReview(rawOverride?: string) {
    const source = rawOverride ?? rawPaste;
    if (!source.trim()) {
      setPreview(null);
      setStatusMessage("Paste a Commander decklist before reviewing.");
      return;
    }
    const request = ++reviewRequest.current;
    const role = importRole;
    const summarize = (next: ImportPreview, suffix = "") => {
      const resolved = next.entries.filter((entry) => entry.status === "resolved" && !entry.removed).length;
      const unresolved = next.entries.filter((entry) => entry.status !== "resolved" && !entry.removed).length;
      setStatusMessage(`Reviewed ${next.entries.length} card lines: ${resolved} resolved, ${unresolved} unresolved.${suffix}`);
    };
    const nextPreview = reviewPastedDecklist(source, cardCatalog, { role });
    setPreview(nextPreview);
    const missing = previewLookupNames(nextPreview, liveCatalog);
    if (missing.length === 0) {
      summarize(nextPreview);
      return;
    }
    setLookingUp(true);
    setStatusMessage(`Looking up ${missing.length} card${missing.length === 1 ? "" : "s"} on Scryfall…`);
    liveCatalog
      .lookupMissing(missing)
      .then(({ added }) => {
        if (request !== reviewRequest.current) return;
        // Re-review so new cards resolve; repairs made during the lookup are kept when the preview is unchanged.
        const refreshed = added > 0 ? reviewPastedDecklist(source, cardCatalog, { role }) : nextPreview;
        setPreview((current) => (current === nextPreview ? refreshed : current));
        summarize(refreshed, added > 0 ? ` ${added} found on Scryfall.` : "");
      })
      .catch(() => {
        if (request !== reviewRequest.current) return;
        summarize(nextPreview, " Scryfall lookup failed — check your connection.");
      })
      .finally(() => {
        if (request === reviewRequest.current) setLookingUp(false);
      });
  }

  function handleLoadSample(kind: "clean" | "repair" = "clean") {
    const text = kind === "repair" ? sampleRepairPaste : sampleCommanderPaste;
    setDeckName(kind === "repair" ? "Thrasios & Tymna (Repair Demo)" : "Thrasios & Tymna Sample");
    setRawPaste(text);
    setPreview(reviewPastedDecklist(text, cardCatalog, { role: importRole }));
    setStatusMessage(
      kind === "repair"
        ? "Loaded repair walkthrough sample with Ambiguous, Unknown, Invalid, and House-rule lines."
        : "Loaded sample Commander list into the import preview.",
    );
  }

  function handleCaptureFromImport() {
    if (!preview) return;
    const accepted = acceptDeckImport(preview, cardCatalog, { name: deckName, role: importRole });
    try {
      const copy = createGameDeckCopy(accepted, cardCatalog);
      setPreview(null);
      setExportedText(null);
      setShowImport(false);
      if (guestMode) {
        setGuestDraft(accepted);
        setCapturedCopies((current) => ({ ...current, [accepted.id]: { copy, sourceDraft: accepted, revision: 0 } }));
        setMobilePane("builder");
        setStatusMessage(`Captured Guest Game deck copy for "${accepted.name}" with deterministic default art.`);
        return;
      }
      mutateAccount((current) => [accepted, ...current]);
      setSelectedDraftId(accepted.id);
      setCapturedCopies((current) => ({ ...current, [accepted.id]: { copy, sourceDraft: accepted, revision: 1 } }));
      setMobilePane("builder");
      setStatusMessage(`Saved "${accepted.name}" and captured immutable Game deck copy from r1.`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Resolve blocking entries before capturing a Game deck copy.");
    }
  }

  function handleRepairPreview(entryId: string, resolution: ImportRepairResolution) {
    setPreview((current) => (current ? repairImportEntry(current, entryId, resolution, cardCatalog) : null));
    setStatusMessage(resolution.action === "remove" ? "Removed entry from import preview." : "Updated import preview entry.");
  }

  function handleRepairDraft(draftId: string, entryId: string, resolution: ImportRepairResolution) {
    if (guestMode) {
      setGuestDraft((current) =>
        current && current.id === draftId ? repairDraftUnresolvedEntry(current, entryId, resolution, cardCatalog) : current,
      );
    } else {
      mutateAccount((current) =>
        current.map((draft) => (draft.id === draftId ? repairDraftUnresolvedEntry(draft, entryId, resolution, cardCatalog) : draft)),
      );
    }
    setStatusMessage(resolution.action === "remove" ? "Removed unresolved entry." : "Repaired entry.");
  }

  function handleAcceptDraft() {
    if (!preview) return;
    const accepted = acceptDeckImport(preview, cardCatalog, { name: deckName, role: importRole });
    setPreview(null);
    setExportedText(null);
    setShowImport(false);
    if (guestMode) {
      setGuestDraft(accepted);
      setMobilePane("builder");
      setStatusMessage(`Guest list "${accepted.name}" loaded with deterministic default art.`);
      return;
    }
    mutateAccount((current) => [accepted, ...current]);
    setSelectedDraftId(accepted.id);
    setMobilePane("builder");
    setStatusMessage(
      accepted.unresolvedEntries.length > 0
        ? `Saved unfinished Deck draft "${accepted.name}" with ${accepted.unresolvedEntries.length} unresolved entry(s).`
        : `Saved "${accepted.name}" as a local Deck draft.`,
    );
  }

  function handleRenameDraft(id: string, nextName: string) {
    const now = new Date().toISOString();
    if (guestMode) {
      setGuestDraft((current) => (current && current.id === id ? { ...current, name: nextName, updatedAt: now } : current));
      return;
    }
    mutateAccount((current) => current.map((draft) => (draft.id === id ? { ...draft, name: nextName, updatedAt: now } : draft)));
  }

  function handleDeleteDraft(id: string) {
    const remaining = drafts.filter((draft) => draft.id !== id);
    mutateAccount(() => remaining);
    setRevisions((current) => {
      const { [id]: _removed, ...rest } = current;
      return rest;
    });
    if (selectedDraftId === id) setSelectedDraftId(remaining[0]?.id ?? null);
    setCapturedCopies((current) => {
      const { [id]: _removed, ...rest } = current;
      return rest;
    });
    setExportedText(null);
    setMobilePane("list");
    setStatusMessage("Removed Deck draft from this device.");
  }

  function commitUpdatedDraft(nextDraft: DeckDraft) {
    if (nextDraft.role === "guest") {
      setGuestDraft(nextDraft);
      return;
    }
    mutateAccount((current) => current.map((draft) => (draft.id === nextDraft.id ? nextDraft : draft)));
  }

  function run(action: (draft: DeckDraft) => DeckDraft, message: string) {
    if (!activeDraft) return;
    try {
      commitUpdatedDraft(action(activeDraft));
      setStatusMessage(message);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not update the Deck draft.");
    }
  }

  function handleChangeQuantity(gameplayId: string, section: DeckSection, commander: boolean, nextQty: number) {
    run(
      (draft) => setDraftCardQuantity(draft, gameplayId, section, commander, nextQty, cardCatalog),
      nextQty === 0 ? "Removed card from Deck draft." : `Updated card quantity to ${nextQty}.`,
    );
  }

  function handleToggleDraftCommander(gameplayId: string, section: DeckSection, currentCommander: boolean) {
    run(
      (draft) => setDraftCardCommander(draft, gameplayId, section, currentCommander, !currentCommander),
      !currentCommander ? "Marked card as commander." : "Moved card out of commander slot.",
    );
  }

  function handleAddCard(gameplayId: string) {
    const name = cardCatalog.getByGameplayId(gameplayId)?.name ?? "card";
    run((draft) => addCardToDraft(draft, gameplayId, cardCatalog), `Added ${name}.`);
    setSearchQuery("");
  }

  function handleApplyPrintingCounts(gameplayId: string, counts: Record<string, number>) {
    run((draft) => setDraftPrintingCounts(draft, gameplayId, counts, cardCatalog), "Updated Card printings for each copy.");
    setPrintingTarget(null);
  }

  function handleBulkPrinting(gameplayId: string, printingId: string) {
    run((draft) => setDraftBulkPrinting(draft, gameplayId, printingId, cardCatalog), "Applied Card printing to all copies of that card.");
    setPrintingTarget(null);
  }

  function handleDuplicate() {
    if (!activeAccountDraft || guestMode) return;
    const copy = duplicateDraft(activeAccountDraft, { id: newId("draft") });
    mutateAccount((current) => [copy, ...current]);
    setSelectedDraftId(copy.id);
    setStatusMessage(`Duplicated "${activeAccountDraft.name}" into an independent draft. The original is unchanged.`);
  }

  function handleBlank() {
    if (guestMode) return;
    const blank = createBlankDraft({ id: newId("draft") });
    mutateAccount((current) => [blank, ...current]);
    setSelectedDraftId(blank.id);
    setMobilePane("builder");
    setStatusMessage("Created a blank Deck draft.");
  }

  function handleRestoreRevision(revision: number) {
    if (!activeAccountDraft || !activeHistory) return;
    try {
      const restored = restoreRevision(activeHistory, revision);
      const now = new Date().toISOString();
      setRevisions((current) => ({ ...current, [restored.history.deckId]: restored.history }));
      mutateAccount((current) =>
        current.map((draft) => (draft.id === activeAccountDraft.id ? applySnapshot(draft, restored.snapshot, now) : draft)),
      );
      setStatusMessage(`Restored r${revision} as new revision r${restored.revision}. History is preserved.`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not restore revision.");
    }
  }

  function handleCaptureGameDeckCopy() {
    if (!activeDraft || !activeReadiness?.ready) return;
    try {
      const copy = createGameDeckCopy(activeDraft, cardCatalog);
      setCapturedCopies((current) => ({ ...current, [activeDraft.id]: { copy, sourceDraft: activeDraft, revision: activeRevision } }));
      setStatusMessage(activeRevision === null ? `Captured immutable Game deck copy for "${activeDraft.name}".` : `Captured immutable Game deck copy from r${activeRevision}.`);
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

  function handleExportDraft(draft: DeckDraft) {
    setExportedText(exportDeckDraftText(draft, cardCatalog));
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

  const total = activeDraft ? deckCardTotal(activeDraft) : 0;
  const staleness =
    activeDraft && activeCaptured && activeCaptured.revision !== null ? gameDeckCopyStaleness({ draftId: activeDraft.id, revision: activeCaptured.revision }, activeHistory) : null;

  return (
    <div className="decks-stack decks-atlas">
      <section className="deck-lab" aria-labelledby="commander-drafts-title">
        <div className="view-toolbar">
          <h2 id="commander-drafts-title" className="sr-only">Deck library &amp; builder</h2>
          <p className="lobby-tagline">Paste a list from Archidekt, Moxfield, or anywhere, then tune it here.</p>
          <div className="segmented role-switcher" role="group" aria-label="Import player role">
            <button type="button" aria-pressed={!guestMode} onClick={() => handleRoleChange("account")}>Signed-in</button>
            <button type="button" aria-pressed={guestMode} onClick={() => handleRoleChange("guest")}>Guest preview</button>
          </div>
        </div>

        {statusMessage && (
          <p className="import-notice" role="status" aria-live="polite" aria-busy={lookingUp}>
            {statusMessage}
          </p>
        )}

        {showImport && (
          <ImportReview
            role={importRole}
            deckName={deckName}
            rawPaste={rawPaste}
            preview={preview}
            catalog={cardCatalog}
            onDeckNameChange={setDeckName}
            onRawPasteChange={setRawPaste}
            onRoleChange={handleRoleChange}
            onUpgradeGuestToAccount={handleUpgradeGuestToAccount}
            onReview={handleReview}
            onLoadSample={handleLoadSample}
            onRepair={handleRepairPreview}
            onToggleCommander={(entryId, nextCommander) =>
              setPreview((current) => (current ? setPreviewEntryCommander(current, entryId, nextCommander) : null))
            }
            onSaveDraft={handleAcceptDraft}
            onCaptureGameDeckCopy={handleCaptureFromImport}
            onClose={() => setShowImport(false)}
          />
        )}

        {!showImport && (
        <div className="deck-lab-grid" data-mobile-pane={mobilePane}>
          <aside className="deck-library" aria-label="Deck library">
            <div className="deck-library-head">
              <strong>Library</strong>
              <div className="deck-library-actions">
                <button type="button" className="button small-button" onClick={() => setShowImport(true)}>Import</button>
                <button type="button" className="button small-button" disabled={guestMode} onClick={handleBlank}>Blank</button>
              </div>
            </div>
            {libraryEntries.length > 3 && <div className="chip-row" role="group" aria-label="Filter Deck library">
              {libraryFilters.map(([key, label]) => (
                <button key={key} type="button" className="chip" aria-pressed={libraryFilter === key} onClick={() => setLibraryFilter(key)}>
                  {label} <span>{filterCounts[key]}</span>
                </button>
              ))}
            </div>}

            <ul className="draft-selector-list">
              {visibleEntries.map((entry) => {
                const selected = entry.id === activeDraft?.id;
                const captured = capturedCopies[entry.id];
                return (
                  <li key={entry.id} className={selected ? "draft-item selected" : "draft-item"}>
                    <button
                      type="button"
                      className="draft-select-button"
                      aria-current={selected ? "true" : undefined}
                      onClick={() => {
                        setSelectedDraftId(entry.id);
                        setExportedText(null);
                        setPrintingTarget(null);
                        setMobilePane("builder");
                      }}
                    >
                      <span className="library-art">
                        {entry.commanderArtKeys.slice(0, 2).map((key, index) => (
                          <ArtThumb key={index} artKey={key} label={entry.commanderNames[index] ?? "Commander"} size={28} />
                        ))}
                        {entry.commanderArtKeys.length === 0 && <ArtThumb artKey={null} label="No commander" size={28} />}
                      </span>
                      <span className="library-meta">
                        <strong>{entry.name}</strong>
                        <small>
                          {entry.totalCards}/100
                          {entry.unresolvedCount > 0 ? ` · ${entry.unresolvedCount} to fix` : ""}
                          {entry.ready ? " · Ready" : ""}
                          {captured ? " · Game copy" : ""}
                        </small>
                      </span>
                    </button>
                  </li>
                );
              })}
              {libraryEntries.length === 0 && <li className="library-empty">No decks yet. Import a pasted list or start a blank deck.</li>}
              {libraryEntries.length > 0 && visibleEntries.length === 0 && <li className="library-empty">No decks match this filter.</li>}
            </ul>

            <details className="library-pinned">
              <summary>Forge sample decks <span>{deckFixtures.length}</span></summary>
              <ul className="deck-list deck-list-pinned">
                {deckFixtures.map((fixture) => (
                  <li key={fixture.name}>
                    <img src={fixture.art} alt="" width="28" height="32" />
                    <div>
                      <h4>{fixture.name}</h4>
                      <p>Standard · {fixture.type}</p>
                    </div>
                    <button type="button" className="button small-button" aria-label={`View decklist for ${fixture.name}`} onClick={() => onInspectFixture(fixture)}>
                      View
                    </button>
                  </li>
                ))}
              </ul>
            </details>

            {guestMode && (
              <div className="guest-upsell">
                <p>Guest preview decks live only in this tab and use default art.</p>
                <button type="button" className="button primary" onClick={() => setStatusMessage("Account sign-up is not available in this local build yet — your Guest deck stays in this tab.")}>
                  Create account — keep this deck
                </button>
              </div>
            )}
          </aside>

          <div className="deck-builder">
            {!activeDraft || !activeReadiness ? (
              <div className="builder-empty">
                <h3>No deck open</h3>
                <p>Pick a draft from the library, or start one here.</p>
                <div className="builder-empty-actions">
                  <button type="button" className="button primary" onClick={() => setShowImport(true)}>Import pasted list</button>
                  <button type="button" className="button" disabled={guestMode} onClick={handleBlank}>Start blank</button>
                </div>
              </div>
            ) : (
              <>
                <button type="button" className="button small-button mobile-back" onClick={() => setMobilePane("list")}>← Library</button>
                <header className="dk-head">
                  <span className="commander-badges">
                    {activeDraft.cards.filter((card) => card.commander).map((card) => (
                      <ArtThumb key={card.gameplayId} artKey={effectiveArtKey(activeDraft.role, card, cardCatalog)} label={card.name} size={40} />
                    ))}
                  </span>
                  <div className="dk-title">
                    <label htmlFor="active-draft-name" className="visually-hidden" id="active-draft-title">
                      {guestMode ? "Guest decklist name" : "Active Deck draft name"}
                    </label>
                    <input id="active-draft-name" type="text" value={activeDraft.name} onChange={(event) => handleRenameDraft(activeDraft.id, event.target.value)} />
                    <div className="dk-meta">
                      <ColorPips colors={combinedColorIdentity(activeDraft, cardCatalog)} />
                      <span className={total === 100 ? "dk-count is-full" : "dk-count"}>{total}/100</span>
                      {activeRevision !== null ? (
                        <>
                          <span className={saveError ? "dk-meta-bad" : undefined}>
                            {saveError ? "Autosave failed" : `Saved ${new Date(activeDraft.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
                          </span>
                          <span className="revision-pill">r{activeRevision}</span>
                        </>
                      ) : (
                        <span>Tab only · not saved</span>
                      )}
                      {activeCaptured && <span className="dk-locked">Game copy{activeCaptured.revision !== null && ` r${activeCaptured.revision}`}</span>}
                      {guestMode && <span>Default art</span>}
                    </div>
                  </div>
                  <div className="dk-head-actions">
                    <button type="button" className="button primary small-button" disabled={!activeReadiness.ready} onClick={handleCaptureGameDeckCopy}>
                      {activeCaptured ? "Re-capture" : "Capture for play"}
                    </button>
                    <details className="dk-menu" ref={menuRef}>
                      <summary className="button small-button" aria-label="More deck actions">⋯</summary>
                      <div className="dk-menu-list" onClick={() => menuRef.current?.removeAttribute("open")}>
                        <button type="button" onClick={() => handleExportDraft(activeDraft)}>Export text</button>
                        <button type="button" disabled={guestMode} onClick={handleDuplicate}>Duplicate</button>
                        <button type="button" disabled={guestMode} onClick={handleBlank}>New blank deck</button>
                        {activeCaptured && <button type="button" onClick={() => handleUnreadyGameDeckCopy(activeDraft.id)}>Unready Game copy</button>}
                        {!guestMode && (
                          <button
                            type="button"
                            className="dk-danger"
                            aria-label={`Delete draft ${activeDraft.name}`}
                            onClick={() => {
                              if (window.confirm(`Delete "${activeDraft.name}" from this device?`)) handleDeleteDraft(activeDraft.id);
                            }}
                          >
                            Delete deck
                          </button>
                        )}
                      </div>
                    </details>
                  </div>
                </header>

                <div className={activeReadiness.ready ? "dk-status is-ready" : "dk-status is-blocked"}>
                  <strong>
                    {activeReadiness.ready
                      ? "✓ Ready to play"
                      : activeDraft.unresolvedEntries.length > 0
                        ? `${activeDraft.unresolvedEntries.length} line${activeDraft.unresolvedEntries.length === 1 ? "" : "s"} need${activeDraft.unresolvedEntries.length === 1 ? "s" : ""} a card`
                        : activeReadiness.blockers.map((blocker) => blocker.message).join(" ")}
                  </strong>
                  {lookingUp && <span className="dk-status-note">Looking up cards…</span>}
                  {staleness?.state === "stale" && (
                    <span className="dk-status-note" role="status">
                      Game copy is from r{staleness.capturedRevision}; the deck is now r{staleness.currentRevision}.
                    </span>
                  )}
                  {activeReadiness.warnings.length > 0 && (
                    <details className="dk-warn">
                      <summary>House-rule deck · {activeReadiness.warnings.length}</summary>
                      <ul aria-label="House-rule deck construction warnings (non-blocking)">
                        {activeReadiness.warnings.map((warning, index) => (
                          <li key={`${warning.code}-${warning.gameplayId ?? index}`}>{warning.message}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>

                {activeDraft.unresolvedEntries.length > 0 && (
                  <section className="dk-issues" aria-labelledby="draft-unresolved-title">
                    <h4 id="draft-unresolved-title" className="dk-group-head">Needs a card <span>{activeDraft.unresolvedEntries.length}</span></h4>
                    <ul>
                      {(showAllIssues ? activeDraft.unresolvedEntries : activeDraft.unresolvedEntries.slice(0, ISSUE_PREVIEW)).map((entry) => (
                        <li key={entry.entryId} className={`dk-issue status-${entry.status}`}>
                          <details>
                            <summary>
                              <span className="dk-qty">{entry.quantity ?? "?"}</span>
                              <span className="dk-name">{entry.cardQuery || entry.rawLine}</span>
                              <span className={`dk-issue-tag status-badge-${entry.status}`}>{entry.status}</span>
                            </summary>
                            {entry.reason && <p className="dk-issue-reason">{entry.reason}</p>}
                            <EntryRepairControls entry={entry} allowRestore={false} onRepair={(entryId, resolution) => handleRepairDraft(activeDraft.id, entryId, resolution)} />
                          </details>
                        </li>
                      ))}
                    </ul>
                    {activeDraft.unresolvedEntries.length > ISSUE_PREVIEW && (
                      <button type="button" className="dk-btn dk-more" onClick={() => setShowAllIssues((current) => !current)}>
                        {showAllIssues ? "Show fewer" : `Show all ${activeDraft.unresolvedEntries.length}`}
                      </button>
                    )}
                  </section>
                )}

                {exportedText !== null && (
                  <div className="export-box">
                    <div className="section-title">
                      <label htmlFor="exported-deck-text">Plain-text export</label>
                      <span className="dk-inline-actions">
                        <button type="button" className="button small-button" onClick={handleCopyExport}>Copy</button>
                        <button type="button" className="button small-button" onClick={() => setExportedText(null)}>Close</button>
                      </span>
                    </div>
                    <textarea id="exported-deck-text" rows={6} readOnly value={exportedText} />
                  </div>
                )}

                <div className="dk-toolbar">
                  <div className="dk-add">
                    <label htmlFor="catalog-search" className="visually-hidden">Add a card</label>
                    <input
                      id="catalog-search"
                      type="search"
                      value={searchQuery}
                      autoComplete="off"
                      onChange={(event) => setSearchQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && searchMatches[0]) handleAddCard(searchMatches[0].gameplayId);
                        if (event.key === "Escape") setSearchQuery("");
                      }}
                      placeholder="Add a card…"
                    />
                    {searchMatches.length > 0 && (
                      <ul className="dk-add-results">
                        {searchMatches.map((card) => (
                          <li key={card.gameplayId}>
                            <button type="button" aria-label={`Add ${card.name}`} onClick={() => handleAddCard(card.gameplayId)}>
                              <span className="dk-name">{card.name}</span>
                              <ManaCost symbols={card.mana?.manaSymbols} />
                              <small>{card.typeLine}</small>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="segmented dk-group-mode" role="group" aria-label="Group cards by">
                    {groupModes.map(([mode, label]) => (
                      <button key={mode} type="button" aria-pressed={groupMode === mode} onClick={() => changeGroupMode(mode)}>{label}</button>
                    ))}
                  </div>
                </div>

                {activeDraft.cards.length === 0 && <p className="library-empty">This deck is empty. Add cards with the search above.</p>}
                <DeckCardList
                  draft={activeDraft}
                  catalog={cardCatalog}
                  groupMode={groupMode}
                  guest={guestMode}
                  printingTarget={printingTarget}
                  onQuantity={(card, next) => handleChangeQuantity(card.gameplayId, card.section, card.commander, Math.max(0, next))}
                  onToggleCommander={(card) => handleToggleDraftCommander(card.gameplayId, card.section, card.commander)}
                  onMove={(card, toSection) =>
                    run((draft) => moveDraftCard(draft, card.gameplayId, card.section, card.commander, toSection), `Moved ${card.name} to ${toSection === "mainboard" ? "the main deck" : toSection}.`)
                  }
                  onPrinting={(card) => setPrintingTarget(printingTarget === card.gameplayId ? null : card.gameplayId)}
                />

                {printingCard && (
                  <PrintingPicker
                    key={printingCard.gameplayId}
                    card={printingCard}
                    role={activeDraft.role}
                    onApply={handleApplyPrintingCounts}
                    onBulk={handleBulkPrinting}
                    onClose={() => setPrintingTarget(null)}
                  />
                )}
              </>
            )}
          </div>

          <DeckInsights
            draft={activeDraft}
            catalog={cardCatalog}
            history={activeHistory}
            currentRevision={activeRevision}
            gameCopyRevision={activeCaptured?.revision ?? null}
            guest={guestMode}
            onRestore={handleRestoreRevision}
          />
          <DeckInsights variant="sheet" draft={activeDraft} catalog={cardCatalog} currentRevision={activeRevision} gameCopyRevision={null} guest={guestMode} onRestore={handleRestoreRevision} />
        </div>
        )}
      </section>
    </div>
  );
}
