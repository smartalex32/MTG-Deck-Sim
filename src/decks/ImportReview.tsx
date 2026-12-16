import { useEffect, useMemo, useState } from "react";
import { resolveLocalCardArt } from "./art-map.ts";
import type { CardCatalog, CardRecord, ManaColor } from "./catalog.ts";
import {
  buildImportLineAccounting,
  evaluatePreviewWarnings,
  filterAccountedLines,
  type AccountedDisplayStatus,
  type AccountedFilter,
  type ConstructionWarning,
  type HighlightToken,
  type ImportAccountedLine,
  type ImportPreview,
  type ImportRepairResolution,
  type ImportReviewEntry,
  type ImportRole,
} from "./import.ts";

export interface ImportReviewProps {
  readonly role: ImportRole;
  readonly deckName: string;
  readonly rawPaste: string;
  readonly preview: ImportPreview | null;
  readonly catalog: CardCatalog;
  readonly onDeckNameChange: (name: string) => void;
  readonly onRawPasteChange: (text: string) => void;
  readonly onRoleChange: (role: ImportRole) => void;
  readonly onUpgradeGuestToAccount: () => void;
  readonly onReview: (rawOverride?: string) => void;
  readonly onLoadSample: (kind: "clean" | "repair") => void;
  readonly onRepair: (entryId: string, resolution: ImportRepairResolution) => void;
  readonly onToggleCommander: (entryId: string, commander: boolean) => void;
  readonly onSaveDraft: () => void;
  readonly onCaptureGameDeckCopy: () => void;
  readonly onClose: () => void;
}

const FORMAT_LABELS = ["Moxfield", "Archidekt", "Arena", "MTGO"] as const;

const FILTER_META: ReadonlyArray<{
  readonly key: AccountedFilter;
  readonly label: string;
  readonly shortLabel: string;
  readonly toneClass: string;
}> = [
  { key: "all", label: "All lines", shortLabel: "All", toneClass: "tone-all" },
  { key: "resolved", label: "Resolved", shortLabel: "Resolved", toneClass: "tone-resolved" },
  { key: "ambiguous", label: "Ambiguous", shortLabel: "Ambiguous", toneClass: "tone-ambiguous" },
  { key: "unknown", label: "Unknown", shortLabel: "Unknown", toneClass: "tone-unknown" },
  { key: "invalid", label: "Invalid", shortLabel: "Invalid", toneClass: "tone-invalid" },
  { key: "structure", label: "Headers · notes · removed", shortLabel: "Headers · removed", toneClass: "tone-structure" },
];

function statusLabel(status: AccountedDisplayStatus): string {
  switch (status) {
    case "resolved":
      return "✓ Resolved";
    case "ambiguous":
      return "? Ambiguous";
    case "unknown":
      return "✕ Unknown";
    case "invalid":
      return "! Invalid";
    case "removed":
      return "Removed";
    case "header":
      return "· Header";
    case "comment":
      return "· Note";
    case "blank":
      return "· Blank";
  }
}

function tokenClass(token: HighlightToken, guestMode: boolean): string {
  const base =
    token.kind === "comment"
      ? "tok-comment"
      : token.kind === "header"
        ? "tok-header"
        : token.kind === "quantity"
          ? "tok-qty"
          : token.kind === "invalid_quantity"
            ? "tok-qty-invalid"
            : token.kind === "set_hint"
              ? "tok-set"
              : token.kind === "foil_hint"
                ? "tok-foil"
                : token.kind === "commander_tag"
                  ? "tok-cmdr"
                  : token.kind === "category_tag"
                    ? "tok-tag"
                    : token.kind === "card_name"
                      ? "tok-name"
                      : "tok-plain";
  return guestMode && token.isPrintingHint ? `${base} tok-stripped` : base;
}

function HighlightedTokens({
  tokens,
  guestMode,
  fallback,
}: {
  readonly tokens: readonly HighlightToken[];
  readonly guestMode: boolean;
  readonly fallback?: string;
}) {
  if (tokens.length === 0) {
    return <span className="tok-plain">{fallback ?? "\u00A0"}</span>;
  }
  return (
    <>
      {tokens.map((token, index) => (
        <span key={index} className={tokenClass(token, guestMode)}>
          {token.text}
        </span>
      ))}
    </>
  );
}

function ImportArtThumb({
  artKey,
  label,
  width = 34,
  height = 26,
}: {
  readonly artKey: string | null;
  readonly label: string;
  readonly width?: number;
  readonly height?: number;
}) {
  const url = resolveLocalCardArt(artKey);
  if (url) {
    return <img className="import-art-thumb" src={url} alt="" width={width} height={height} />;
  }
  return (
    <span
      className="import-art-thumb is-placeholder"
      role="img"
      aria-label={`${label} artwork unavailable`}
      style={{ width, height }}
    >
      <small>No art</small>
    </span>
  );
}

function ImportColorPips({ colors }: { readonly colors: readonly ManaColor[] }) {
  if (colors.length === 0) {
    return (
      <span className="color-pips" aria-label="Colorless">
        <i className="pip pip-C" />
      </span>
    );
  }
  return (
    <span className="color-pips" aria-label={`Color identity ${colors.join("")}`}>
      {colors.map((color) => (
        <i key={color} className={`pip pip-${color}`} title={color} />
      ))}
    </span>
  );
}

function UnknownInlineRepair({
  entry,
  catalog,
  onRepair,
}: {
  readonly entry: ImportReviewEntry;
  readonly catalog: CardCatalog;
  readonly onRepair: (entryId: string, resolution: ImportRepairResolution) => void;
}) {
  const [query, setQuery] = useState(entry.cardQuery);
  const matches = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const direct = catalog.search(trimmed, 3);
    if (direct.length > 0) return direct;
    // Fallback to first word prefix for typos like "Llanowar Elfs" -> "Llanowar".
    const firstWord = trimmed.split(/\s+/)[0];
    return firstWord && firstWord.length >= 3 && firstWord !== trimmed ? catalog.search(firstWord, 3) : [];
  }, [catalog, query]);

  return (
    <div className="import-inline-repair">
      <input
        type="search"
        className="import-inline-input"
        aria-label={`Search fixture catalog for line ${entry.lineNumber}`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search catalog…"
      />
      <div className="import-chip-list">
        {matches.length > 0 ? (
          matches.map((card) => (
            <button
              key={card.gameplayId}
              type="button"
              className="import-candidate-chip"
              onClick={() =>
                onRepair(entry.entryId, {
                  action: "resolve",
                  gameplayId: card.gameplayId,
                  quantity: entry.quantity ?? 1,
                  commander: entry.commander,
                })
              }
            >
              {card.name}
            </button>
          ))
        ) : (
          <span className="import-muted-hint">No catalog match — edit search or remove</span>
        )}
      </div>
    </div>
  );
}

function InvalidInlineRepair({
  entry,
  catalog,
  onRepair,
}: {
  readonly entry: ImportReviewEntry;
  readonly catalog: CardCatalog;
  readonly onRepair: (entryId: string, resolution: ImportRepairResolution) => void;
}) {
  const [qtyText, setQtyText] = useState(String(entry.quantity ?? 1));
  const [cardSearch, setCardSearch] = useState(entry.cardQuery);
  const parsed = Number(qtyText);
  const validQty = Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 999 ? parsed : null;
  const needsCardPick = !entry.cardQuery.trim();
  const matches = useMemo(
    () => (needsCardPick && cardSearch.trim() ? catalog.search(cardSearch, 3) : []),
    [catalog, cardSearch, needsCardPick],
  );

  return (
    <div className="import-inline-repair is-invalid-repair">
      {entry.reason && <span className="import-invalid-reason">{entry.reason}</span>}
      <div className="import-qty-group">
        <label className="sr-only" htmlFor={`inline-qty-${entry.entryId}`}>
          Quantity 1 to 999 for line {entry.lineNumber}
        </label>
        <input
          id={`inline-qty-${entry.entryId}`}
          type="number"
          min={1}
          max={999}
          step={1}
          className={validQty === null ? "import-qty-input is-bad" : "import-qty-input"}
          value={qtyText}
          onChange={(event) => setQtyText(event.target.value)}
        />
        {!needsCardPick && (
          <button
            type="button"
            className="button small-button import-apply-btn"
            disabled={validQty === null}
            onClick={() =>
              validQty !== null &&
              onRepair(entry.entryId, {
                action: "update",
                quantity: validQty,
                commander: entry.commander,
              })
            }
          >
            Apply
          </button>
        )}
      </div>
      {needsCardPick && (
        <div className="import-inline-repair">
          <input
            type="search"
            className="import-inline-input"
            aria-label={`Search card for line ${entry.lineNumber}`}
            value={cardSearch}
            onChange={(event) => setCardSearch(event.target.value)}
            placeholder="Pick card name…"
          />
          <div className="import-chip-list">
            {matches.map((card) => (
              <button
                key={card.gameplayId}
                type="button"
                className="import-candidate-chip"
                disabled={validQty === null}
                onClick={() =>
                  validQty !== null &&
                  onRepair(entry.entryId, {
                    action: "resolve",
                    gameplayId: card.gameplayId,
                    quantity: validQty,
                    commander: entry.commander,
                  })
                }
              >
                {card.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MobileRepairSheet({
  line,
  role,
  catalog,
  onRepair,
  onClose,
}: {
  readonly line: ImportAccountedLine;
  readonly role: ImportRole;
  readonly catalog: CardCatalog;
  readonly onRepair: (entryId: string, resolution: ImportRepairResolution) => void;
  readonly onClose: () => void;
}) {
  const entry = line.entry;
  const guestMode = role === "guest";
  const [searchQuery, setSearchQuery] = useState(entry?.cardQuery ?? "");
  const [qty, setQty] = useState<number>(entry?.quantity ?? 1);
  const [qtyInput, setQtyInput] = useState<string>(String(entry?.quantity ?? 1));
  const [commander, setCommander] = useState<boolean>(entry?.commander ?? false);
  const [selectedGameplayId, setSelectedGameplayId] = useState<string | null>(() => {
    if (!entry) return null;
    if (entry.gameplayId) return entry.gameplayId;
    if (entry.status === "ambiguous" && entry.candidates.length > 0) return entry.candidates[0].gameplayId;
    if (entry.cardQuery.trim()) {
      const lookup = catalog.lookupByName(entry.cardQuery);
      if (lookup.status === "exact") return lookup.card.gameplayId;
    }
    return null;
  });

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const results: readonly CardRecord[] = useMemo(() => {
    if (!entry) return [];
    const trimmed = searchQuery.trim();
    const seen = new Set<string>();
    const combined: CardRecord[] = [];
    const add = (cards: readonly CardRecord[]) => {
      for (const card of cards) {
        if (!seen.has(card.gameplayId)) {
          seen.add(card.gameplayId);
          combined.push(card);
        }
      }
    };
    if (entry.candidates.length > 0 && (!trimmed || trimmed.toLowerCase() === entry.cardQuery.toLowerCase())) {
      add(entry.candidates);
    }
    if (trimmed) {
      const direct = catalog.search(trimmed, 6);
      add(direct);
      if (direct.length === 0) {
        const firstWord = trimmed.split(/\s+/)[0];
        if (firstWord && firstWord.length >= 3 && firstWord !== trimmed) {
          add(catalog.search(firstWord, 6));
        }
      }
    } else if (combined.length === 0) {
      add(catalog.search("", 6));
    }
    return combined.slice(0, 6);
  }, [catalog, entry, searchQuery]);

  if (!entry) return null;

  const parsedQty = Number(qtyInput);
  const validQty = Number.isSafeInteger(parsedQty) && parsedQty >= 1 && parsedQty <= 999 ? parsedQty : null;

  function stepQty(delta: number) {
    const base = validQty ?? qty;
    const next = Math.min(999, Math.max(1, base + delta));
    setQty(next);
    setQtyInput(String(next));
  }

  const canApply =
    validQty !== null &&
    (selectedGameplayId !== null || (entry.status === "invalid" && entry.cardQuery.trim().length > 0) || entry.status === "resolved");

  function handleApply() {
    if (!entry || validQty === null) return;
    if (selectedGameplayId) {
      onRepair(entry.entryId, {
        action: "resolve",
        gameplayId: selectedGameplayId,
        quantity: validQty,
        commander,
      });
    } else {
      onRepair(entry.entryId, {
        action: "update",
        quantity: validQty,
        commander,
      });
    }
    onClose();
  }

  return (
    <div className="import-sheet-backdrop" onClick={onClose}>
      <div
        className="import-repair-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="repair-sheet-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-grab" aria-hidden="true" />
        <div className="import-sheet-head">
          <div className="import-sheet-title-wrap">
            <span className="import-eyebrow">Repair line {entry.lineNumber}</span>
            <h4 id="repair-sheet-title" className={guestMode ? "import-sheet-raw is-guest-stripped" : "import-sheet-raw"}>
              <HighlightedTokens tokens={line.tokens} guestMode={guestMode} fallback={entry.rawLine} />
            </h4>
          </div>
          <div className="import-sheet-head-actions">
            <span className={`import-status-badge st-${line.displayStatus}`}>{statusLabel(line.displayStatus)}</span>
            <button type="button" className="button import-touch-btn" onClick={onClose} aria-label="Close repair sheet">
              Close
            </button>
          </div>
        </div>

        <div className="import-sheet-field">
          <label htmlFor="repair-sheet-search" className="sr-only">
            Search fixture catalog
          </label>
          <input
            id="repair-sheet-search"
            type="search"
            className="import-sheet-search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search fixture catalog…"
          />
        </div>

        <div className="import-sheet-results" role="listbox" aria-label="Catalog matches">
          {results.length === 0 ? (
            <p className="import-muted-hint">No matching cards in the fixture catalog. Try another spelling or remove this line.</p>
          ) : (
            results.map((card) => {
              const selected = selectedGameplayId === card.gameplayId;
              const printing = guestMode
                ? catalog.getDefaultPrinting(card.gameplayId)
                : catalog.resolvePrinting(card.gameplayId, entry.printingHint);
              return (
                <button
                  key={card.gameplayId}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={selected ? "import-sheet-result is-selected" : "import-sheet-result"}
                  onClick={() => setSelectedGameplayId(card.gameplayId)}
                >
                  <ImportArtThumb artKey={printing.artKey} label={card.name} width={44} height={34} />
                  <span className="import-sheet-result-meta">
                    <strong>{card.name}</strong>
                    <small>
                      {card.typeLine} <ImportColorPips colors={card.colorIdentity} />
                    </small>
                  </span>
                  {selected && <span className="import-sheet-check" aria-hidden="true">✓</span>}
                </button>
              );
            })
          )}
        </div>

        <div className="import-sheet-control-row">
          <label htmlFor="repair-sheet-qty">Quantity (1–999)</label>
          <div className="import-sheet-stepper">
            <button
              type="button"
              className="button import-touch-btn"
              aria-label="Decrease quantity"
              disabled={(validQty ?? 1) <= 1}
              onClick={() => stepQty(-1)}
            >
              −
            </button>
            <input
              id="repair-sheet-qty"
              type="number"
              min={1}
              max={999}
              step={1}
              className={validQty === null ? "import-sheet-qty-input is-bad" : "import-sheet-qty-input"}
              value={qtyInput}
              onChange={(event) => {
                setQtyInput(event.target.value);
                const next = Number(event.target.value);
                if (Number.isSafeInteger(next) && next >= 1 && next <= 999) setQty(next);
              }}
            />
            <button
              type="button"
              className="button import-touch-btn"
              aria-label="Increase quantity"
              disabled={(validQty ?? 1) >= 999}
              onClick={() => stepQty(1)}
            >
              +
            </button>
          </div>
        </div>
        {validQty === null && <p className="import-invalid-reason">Enter a whole number from 1 to 999.</p>}

        <div className="import-sheet-control-row">
          <span>Deck role</span>
          <div className="import-sheet-role-seg" role="group" aria-label="Commander or Main deck">
            <button
              type="button"
              className={commander ? "button primary import-touch-btn" : "button import-touch-btn"}
              aria-pressed={commander}
              onClick={() => setCommander(true)}
            >
              Commander
            </button>
            <button
              type="button"
              className={!commander ? "button primary import-touch-btn" : "button import-touch-btn"}
              aria-pressed={!commander}
              onClick={() => setCommander(false)}
            >
              Main deck
            </button>
          </div>
        </div>

        {guestMode && (
          <p className="import-guest-lock-note">
            Guest preview · printing hints are stripped and deterministic default art is locked.
          </p>
        )}

        <div className="import-sheet-actions">
          <button
            type="button"
            className="button import-danger-btn import-touch-btn"
            onClick={() => {
              onRepair(entry.entryId, { action: "remove" });
              onClose();
            }}
          >
            Remove line
          </button>
          <button
            type="button"
            className="button primary import-touch-btn"
            disabled={!canApply}
            onClick={handleApply}
          >
            Apply repair
          </button>
        </div>
      </div>
    </div>
  );
}

function warningBadgeForCard(
  gameplayId: string | null,
  warnings: readonly ConstructionWarning[],
): string | null {
  if (!gameplayId) return null;
  const match = warnings.find((warning) => warning.gameplayId === gameplayId);
  if (!match) return null;
  if (match.code === "color_identity") return "identity";
  if (match.code === "singleton_duplicate") return "duplicate";
  if (match.code === "format_legality") return "banned";
  return null;
}

/**
 * Redesigned pasted Commander decklist import, parser-owned syntax highlighting,
 * 100% N/N line accounting, Rose Blocking vs Lumen House-rule banners, inline repair,
 * Account vs Guest hint stripping, and mobile stacked cards + one-tap repair sheet.
 */
export function ImportReview({
  role,
  deckName,
  rawPaste,
  preview,
  catalog,
  onDeckNameChange,
  onRawPasteChange,
  onRoleChange,
  onUpgradeGuestToAccount,
  onReview,
  onLoadSample,
  onRepair,
  onToggleCommander,
  onSaveDraft,
  onCaptureGameDeckCopy,
  onClose,
}: ImportReviewProps) {
  const [activeFilter, setActiveFilter] = useState<AccountedFilter>("all");
  const [editingRaw, setEditingRaw] = useState<boolean>(() => rawPaste.trim().length === 0);
  const [sheetLineNumber, setSheetLineNumber] = useState<number | null>(null);
  const guestMode = role === "guest";

  const accounting = useMemo(() => buildImportLineAccounting(rawPaste, preview), [rawPaste, preview]);
  const filteredLines = useMemo(
    () => filterAccountedLines(accounting, activeFilter),
    [accounting, activeFilter],
  );
  const warnings = useMemo(
    () => (preview ? evaluatePreviewWarnings(preview, catalog) : []),
    [preview, catalog],
  );

  const sheetLine =
    sheetLineNumber !== null
      ? accounting.lines.find((item) => item.lineNumber === sheetLineNumber) ?? null
      : null;

  const { counts } = accounting;
  const hasPaste = accounting.totalLines > 0;
  const canSaveDraft = Boolean(preview && preview.entries.length > 0);
  const canCapture = Boolean(preview && counts.blocking === 0 && counts.totalCards > 0);

  const blockingBreakdown = [
    counts.ambiguous > 0 ? `${counts.ambiguous} ambiguous` : null,
    counts.unknown > 0 ? `${counts.unknown} unknown` : null,
    counts.invalid > 0 ? `${counts.invalid} invalid` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  function segmentPct(count: number): string {
    if (accounting.totalLines === 0) return "0%";
    return `${(count / accounting.totalLines) * 100}%`;
  }

  return (
    <section className="import-workspace" aria-labelledby="import-workspace-title">
      <div className="import-split">
        {/* Left pane: Paste-first editor + parser-owned syntax highlighting */}
        <section className="import-pane import-paste-pane" aria-labelledby="import-workspace-title">
          <div className="import-pane-head">
            <div>
              <span className="import-eyebrow">Step 1 · Paste-first import</span>
              <h3 id="import-workspace-title">Paste a decklist</h3>
            </div>
            <div className="import-role-seg" role="group" aria-label="Import preview role">
              <button
                type="button"
                className={!guestMode ? "is-active" : ""}
                aria-pressed={!guestMode}
                onClick={() => onRoleChange("account")}
              >
                Account
              </button>
              <button
                type="button"
                className={guestMode ? "is-active" : ""}
                aria-pressed={guestMode}
                onClick={() => onRoleChange("guest")}
              >
                Guest
              </button>
            </div>
          </div>

          <div className="import-name-row">
            <label htmlFor="draft-name">Deck name</label>
            <input
              id="draft-name"
              type="text"
              value={deckName}
              onChange={(event) => onDeckNameChange(event.target.value)}
              placeholder="Name this Deck draft"
            />
          </div>

          <div className="import-format-row" aria-label="Supported plain-text decklist formats">
            {FORMAT_LABELS.map((fmt) => (
              <span key={fmt} className="import-format-chip">
                {fmt}
              </span>
            ))}
            <span className="import-plain-note">plain text · no URL fetch</span>
          </div>

          <div className="import-paste-toolbar">
            <button
              type="button"
              className="button small-button"
              onClick={() => {
                onLoadSample("clean");
                setEditingRaw(false);
                setActiveFilter("all");
              }}
            >
              Load sample Commander list
            </button>
            <button
              type="button"
              className="button small-button"
              onClick={() => {
                onLoadSample("repair");
                setEditingRaw(false);
                setActiveFilter("all");
              }}
            >
              Load repair walkthrough
            </button>
            {hasPaste && (
              <button
                type="button"
                className="button small-button"
                onClick={() => setEditingRaw((current) => !current)}
              >
                {editingRaw ? "Hide raw input" : "Edit paste"}
              </button>
            )}
          </div>

          {(editingRaw || !hasPaste) && (
            <div className="import-raw-editor">
              <label htmlFor="decklist-paste" className="sr-only">
                Paste plain-text decklist
              </label>
              <textarea
                id="decklist-paste"
                rows={7}
                value={rawPaste}
                onChange={(event) => {
                  const next = event.target.value;
                  onRawPasteChange(next);
                  if (next.trim()) {
                    onReview(next);
                  }
                }}
                placeholder={"// Commander\n1 Aesi, Tyrant of Gyre Strait (DSC) 210 *F*\n\nMainboard\n1x Sol Ring (FRC) 21 [Ramp]\n10 Forest (M21) 272"}
              />
              <div className="import-editor-actions">
                <button
                  type="button"
                  className="button primary small-button"
                  onClick={() => {
                    onReview();
                    if (rawPaste.trim()) setEditingRaw(false);
                  }}
                >
                  Review decklist
                </button>
                {hasPaste && (
                  <button
                    type="button"
                    className="button small-button"
                    onClick={() => {
                      onRawPasteChange("");
                      setEditingRaw(true);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}

          {hasPaste && (
            <div
              className={guestMode ? "import-paste-code is-guest-stripped" : "import-paste-code"}
              role="region"
              aria-label="Syntax-highlighted pasted decklist"
            >
              {accounting.lines.map((line) => (
                <div
                  key={line.lineNumber}
                  className={`import-code-line is-status-${line.displayStatus}`}
                >
                  <span className="import-gutter" aria-hidden="true">
                    {line.lineNumber}
                  </span>
                  <code className="import-code-text">
                    <HighlightedTokens tokens={line.tokens} guestMode={guestMode} />
                  </code>
                </div>
              ))}
            </div>
          )}

          <p className="import-syntax-legend">
            Reads <span className="tok-header">section headers</span>,{" "}
            <span className="tok-comment">// comments</span>,{" "}
            <span className="tok-set">(SET) #</span>,{" "}
            <span className="tok-set">[SET]</span>,{" "}
            <span className="tok-foil">*F*</span> foil, and{" "}
            <span className="tok-qty">1x</span> quantities.
          </p>

          {!guestMode ? (
            <div className="import-role-box is-account" role="note">
              <strong className="import-role-accent-account">Account</strong> ·{" "}
              {counts.hintLines} printing hint{counts.hintLines === 1 ? "" : "s"} become per-copy Card
              printing choices. Saves to your Deck library as a Deck draft with Local autosave.
            </div>
          ) : (
            <div className="import-role-box is-guest" role="note">
              <div>
                <strong className="import-role-accent-guest">Guest preview</strong> ·{" "}
                {counts.hintLines} set/printing hint{counts.hintLines === 1 ? "" : "s"} stripped (struck
                through) · deterministic default art locked. The draft lives only in this tab.
              </div>
              <button
                type="button"
                className="button primary small-button"
                onClick={onUpgradeGuestToAccount}
              >
                Create account — keep this deck &amp; restore hints
              </button>
            </div>
          )}
        </section>

        {/* Right pane: Line accounting, segmented bar, filters, Rose/Lumen banners, review rows */}
        <section className="import-pane import-review-pane" aria-labelledby="review-preview-title">
          <div className="import-review-summary">
            <div className="import-summary-top">
              <div className="import-accounting-headline">
                <h3 id="review-preview-title">
                  <span className="tnum">
                    {accounting.accountedLines}/{accounting.totalLines} lines accounted
                  </span>
                </h3>
                <span className="import-zero-drops tnum">
                  {accounting.silentDrops} silent drops
                </span>
              </div>
              <div className="import-summary-right">
                <span className="import-muted-hint">Every pasted line is listed below</span>
                <button type="button" className="button small-button" onClick={onClose}>
                  Close
                </button>
              </div>
            </div>

            <div
              className="import-status-bar"
              role="img"
              aria-label={`Line status breakdown: ${counts.resolved} resolved, ${counts.ambiguous} ambiguous, ${counts.unknown} unknown, ${counts.invalid} invalid, ${counts.structure} headers, notes, or removed`}
            >
              <i className="seg-resolved" style={{ width: segmentPct(counts.resolved) }} />
              <i className="seg-ambiguous" style={{ width: segmentPct(counts.ambiguous) }} />
              <i className="seg-unknown" style={{ width: segmentPct(counts.unknown) }} />
              <i className="seg-invalid" style={{ width: segmentPct(counts.invalid) }} />
              <i className="seg-structure" style={{ width: segmentPct(counts.structure) }} />
            </div>

            <div className="import-filter-grid" role="group" aria-label="Filter pasted lines">
              {FILTER_META.map((item) => {
                const value = counts[item.key];
                const active = activeFilter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={
                      active
                        ? `import-filter-stat ${item.toneClass} is-active`
                        : `import-filter-stat ${item.toneClass}`
                    }
                    aria-pressed={active}
                    onClick={() => setActiveFilter(item.key)}
                  >
                    <b className="tnum">{value}</b>
                    <span>
                      {item.key === "invalid" && <em className="import-invalid-glyph" aria-hidden="true">!</em>}
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="import-banners">
            <div
              className={
                counts.blocking > 0
                  ? "import-banner is-blocking"
                  : "import-banner is-blocking is-clear"
              }
              role="status"
            >
              <span className={counts.blocking > 0 ? "import-pill-blocking" : "import-pill-clear"}>
                {counts.blocking > 0 ? "Blocking" : "Ready"}
              </span>
              <div className="import-banner-copy">
                <strong>
                  {counts.blocking > 0
                    ? `${counts.blocking} blocking unresolved entr${counts.blocking === 1 ? "y" : "ies"}`
                    : hasPaste && counts.totalCards > 0
                      ? "No blocking entries — ready to capture"
                      : "Paste a plain-text decklist to review"}
                </strong>
                <p>
                  {counts.blocking > 0
                    ? `${blockingBreakdown}. Must be repaired or explicitly removed before capturing a Game deck copy. Save Deck draft still works.`
                    : hasPaste && counts.totalCards > 0
                      ? `${counts.totalCards} card${counts.totalCards === 1 ? "" : "s"} resolved across ${counts.commanders} commander${counts.commanders === 1 ? "" : "s"}. Capture Game deck copy is unlocked.`
                      : "Moxfield, Archidekt, Arena, and MTGO plain-text lists are parsed locally with zero silent drops."}
                </p>
              </div>
            </div>

            <div
              className="import-banner is-house-rule"
              role="note"
              aria-label="House-rule deck construction notices"
            >
              <span className="import-pill-house-rule">House-rule deck · non-blocking</span>
              <div className="import-banner-copy">
                <strong>
                  {warnings.length > 0
                    ? `${warnings.length} house-rule notice${warnings.length === 1 ? "" : "s"}`
                    : "Standard Commander construction checks"}
                </strong>
                {warnings.length > 0 ? (
                  <ul className="import-house-rule-list">
                    {warnings.map((warning, index) => (
                      <li key={`${warning.code}-${warning.gameplayId ?? index}`}>{warning.message}</li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {counts.totalCards > 0
                      ? "No Commander construction departures detected."
                      : "Commander count, 100-card size, singleton, color identity, and legality notes appear here and never block saving or play."}
                  </p>
                )}
              </div>
            </div>
          </div>

          {!hasPaste ? (
            <div className="import-empty-state">
              <p>Paste a Commander decklist on the left or load a sample list to inspect every line.</p>
            </div>
          ) : filteredLines.length === 0 ? (
            <div className="import-empty-state">
              <p>No lines match the selected filter.</p>
            </div>
          ) : (
            <>
              {/* Desktop structured review table */}
              <div className="import-line-list" role="list" aria-label="Accounted decklist lines">
                {filteredLines.map((line) => {
                  const entry = line.entry;
                  const card = entry?.gameplayId ? catalog.getByGameplayId(entry.gameplayId) : undefined;
                  const printing = card
                    ? guestMode
                      ? catalog.getDefaultPrinting(card.gameplayId)
                      : card.printings.find((item) => item.printingId === entry?.printingIds[0]) ??
                        catalog.getDefaultPrinting(card.gameplayId)
                    : undefined;
                  const cardWarning = entry ? warningBadgeForCard(entry.gameplayId, warnings) : null;

                  return (
                    <div
                      key={line.lineNumber}
                      role="listitem"
                      className={`import-row is-status-${line.displayStatus}`}
                    >
                      <span className="import-row-num tnum">{line.lineNumber}</span>
                      <code
                        className={guestMode ? "import-row-raw is-guest-stripped" : "import-row-raw"}
                        title={line.rawLine}
                      >
                        <HighlightedTokens tokens={line.tokens} guestMode={guestMode} />
                      </code>
                      <span className={`import-status-badge st-${line.displayStatus}`}>
                        {statusLabel(line.displayStatus)}
                      </span>
                      <div className="import-row-mid">
                        {line.kind === "structure" && (
                          <span className="import-muted-hint">{line.note}</span>
                        )}
                        {entry && entry.removed && (
                          <span className="import-muted-hint">
                            Explicitly removed — still accounted for, restorable
                          </span>
                        )}
                        {entry && !entry.removed && entry.status === "resolved" && (
                          <div className="import-resolved-summary">
                            <ImportArtThumb
                              artKey={printing?.artKey ?? null}
                              label={entry.resolvedName ?? entry.cardQuery}
                              width={32}
                              height={24}
                            />
                            <strong className="import-resolved-name">{entry.resolvedName}</strong>
                            {entry.quantity !== null && entry.quantity > 1 && (
                              <span className="import-qty-tag tnum">×{entry.quantity}</span>
                            )}
                            {guestMode ? (
                              <span className="import-printing-badge is-locked">🔒 Default art</span>
                            ) : entry.printingHint && printing ? (
                              <span className="import-printing-badge">
                                {printing.setCode.toUpperCase()} #{printing.collectorNumber}
                              </span>
                            ) : (
                              <span className="import-muted-hint">default printing</span>
                            )}
                            {cardWarning && (
                              <span className="import-card-warn-pill">{cardWarning}</span>
                            )}
                          </div>
                        )}
                        {entry && !entry.removed && entry.status === "ambiguous" && (
                          <div className="import-chip-list" aria-label={`Candidate matches for line ${line.lineNumber}`}>
                            {entry.candidates.map((candidate) => (
                              <button
                                key={candidate.gameplayId}
                                type="button"
                                className="import-candidate-chip"
                                onClick={() =>
                                  onRepair(entry.entryId, {
                                    action: "resolve",
                                    gameplayId: candidate.gameplayId,
                                    quantity: entry.quantity ?? 1,
                                    commander: entry.commander,
                                  })
                                }
                              >
                                {candidate.name}
                              </button>
                            ))}
                          </div>
                        )}
                        {entry && !entry.removed && entry.status === "unknown" && (
                          <UnknownInlineRepair
                            key={`${entry.entryId}-${entry.cardQuery}`}
                            entry={entry}
                            catalog={catalog}
                            onRepair={onRepair}
                          />
                        )}
                        {entry && !entry.removed && entry.status === "invalid" && (
                          <InvalidInlineRepair
                            key={`${entry.entryId}-${entry.quantity ?? "bad"}`}
                            entry={entry}
                            catalog={catalog}
                            onRepair={onRepair}
                          />
                        )}
                      </div>
                      <div className="import-row-actions">
                        {entry && entry.removed && (
                          <button
                            type="button"
                            className="button small-button"
                            onClick={() => onRepair(entry.entryId, { action: "restore" })}
                          >
                            Restore
                          </button>
                        )}
                        {entry && !entry.removed && entry.status === "resolved" && (
                          <button
                            type="button"
                            className={entry.commander ? "import-icon-btn is-commander" : "import-icon-btn"}
                            aria-pressed={entry.commander}
                            aria-label={
                              entry.commander
                                ? `Remove ${entry.resolvedName} from commander`
                                : `Set ${entry.resolvedName} as commander`
                            }
                            title={entry.commander ? "Commander (click to move to main deck)" : "Toggle Commander"}
                            onClick={() => onToggleCommander(entry.entryId, !entry.commander)}
                          >
                            ♔
                          </button>
                        )}
                        {entry && !entry.removed && (
                          <button
                            type="button"
                            className="import-icon-btn"
                            aria-label={`Remove line ${line.lineNumber}`}
                            title="Remove line (restorable)"
                            onClick={() => onRepair(entry.entryId, { action: "remove" })}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Mobile stacked review cards + one-tap repair sheet trigger */}
              <div className="import-mobile-cards" role="list" aria-label="Stacked decklist review cards">
                {filteredLines.map((line) => {
                  const entry = line.entry;
                  const card = entry?.gameplayId ? catalog.getByGameplayId(entry.gameplayId) : undefined;
                  const printing = card
                    ? guestMode
                      ? catalog.getDefaultPrinting(card.gameplayId)
                      : card.printings.find((item) => item.printingId === entry?.printingIds[0]) ??
                        catalog.getDefaultPrinting(card.gameplayId)
                    : undefined;
                  const cardWarning = entry ? warningBadgeForCard(entry.gameplayId, warnings) : null;

                  return (
                    <article
                      key={line.lineNumber}
                      role="listitem"
                      className={`import-mobile-card is-status-${line.displayStatus}`}
                    >
                      <div className="import-mobile-card-head">
                        <span className={`import-status-badge st-${line.displayStatus}`}>
                          {statusLabel(line.displayStatus)}
                        </span>
                        <span className="import-row-num tnum">line {line.lineNumber}</span>
                      </div>

                      <code className={guestMode ? "import-mobile-raw is-guest-stripped" : "import-mobile-raw"}>
                        <HighlightedTokens tokens={line.tokens} guestMode={guestMode} />
                      </code>

                      {line.kind === "structure" && <p className="import-muted-hint">{line.note}</p>}

                      {entry && entry.removed && (
                        <div className="import-mobile-actions">
                          <span className="import-muted-hint">Removed — still accounted</span>
                          <button
                            type="button"
                            className="button import-touch-btn"
                            onClick={() => onRepair(entry.entryId, { action: "restore" })}
                          >
                            Restore line
                          </button>
                        </div>
                      )}

                      {entry && !entry.removed && entry.status === "resolved" && (
                        <>
                          <div className="import-resolved-summary">
                            <ImportArtThumb
                              artKey={printing?.artKey ?? null}
                              label={entry.resolvedName ?? entry.cardQuery}
                              width={40}
                              height={30}
                            />
                            <strong className="import-resolved-name">
                              {entry.quantity !== null ? `${entry.quantity}× ` : ""}
                              {entry.resolvedName}
                            </strong>
                            {guestMode ? (
                              <span className="import-printing-badge is-locked">🔒 Default art</span>
                            ) : entry.printingHint && printing ? (
                              <span className="import-printing-badge">
                                {printing.setCode.toUpperCase()} #{printing.collectorNumber}
                              </span>
                            ) : null}
                            {cardWarning && (
                              <span className="import-card-warn-pill">{cardWarning}</span>
                            )}
                          </div>
                          <div className="import-mobile-actions">
                            <button
                              type="button"
                              className={
                                entry.commander
                                  ? "button primary import-touch-btn"
                                  : "button import-touch-btn"
                              }
                              aria-pressed={entry.commander}
                              onClick={() => onToggleCommander(entry.entryId, !entry.commander)}
                            >
                              {entry.commander ? "Commander ✓" : "Main deck"}
                            </button>
                            <button
                              type="button"
                              className="button import-touch-btn"
                              onClick={() => setSheetLineNumber(line.lineNumber)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="button import-touch-btn"
                              onClick={() => onRepair(entry.entryId, { action: "remove" })}
                            >
                              Remove
                            </button>
                          </div>
                        </>
                      )}

                      {entry && !entry.removed && entry.status === "ambiguous" && (
                        <>
                          <div className="import-mobile-chips">
                            {entry.candidates.map((candidate) => (
                              <button
                                key={candidate.gameplayId}
                                type="button"
                                className="import-candidate-chip import-touch-btn"
                                onClick={() =>
                                  onRepair(entry.entryId, {
                                    action: "resolve",
                                    gameplayId: candidate.gameplayId,
                                    quantity: entry.quantity ?? 1,
                                    commander: entry.commander,
                                  })
                                }
                              >
                                {candidate.name}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            className="button import-touch-btn import-mobile-full"
                            onClick={() => setSheetLineNumber(line.lineNumber)}
                          >
                            Open repair sheet
                          </button>
                        </>
                      )}

                      {entry && !entry.removed && (entry.status === "unknown" || entry.status === "invalid") && (
                        <>
                          {entry.reason && <p className="import-invalid-reason">{entry.reason}</p>}
                          <button
                            type="button"
                            className="button primary import-touch-btn import-mobile-full"
                            onClick={() => setSheetLineNumber(line.lineNumber)}
                          >
                            {entry.status === "invalid" ? "Repair quantity" : "Repair in catalog"}
                          </button>
                        </>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}

          <footer className="import-footer">
            <span className="import-footer-status">
              {counts.blocking > 0
                ? `Resolve or explicitly remove ${counts.blocking} blocking entr${counts.blocking === 1 ? "y" : "ies"} to capture a Game deck copy.`
                : canCapture
                  ? "All lines accounted. House-rule notices never block capture."
                  : "Paste a decklist to save a Deck draft or capture a Game deck copy."}
            </span>
            <div className="import-footer-actions">
              <button
                type="button"
                className="button import-touch-btn"
                disabled={!canSaveDraft}
                onClick={onSaveDraft}
              >
                {guestMode ? "Save Guest draft" : "Save Deck draft"}
              </button>
              <button
                type="button"
                className="button primary import-touch-btn"
                disabled={!canCapture}
                onClick={onCaptureGameDeckCopy}
              >
                Capture Game deck copy
              </button>
            </div>
          </footer>
        </section>
      </div>

      {sheetLine && sheetLine.entry && (
        <MobileRepairSheet
          key={`${sheetLine.entry.entryId}-${sheetLine.entry.status}-${sheetLine.entry.quantity ?? "na"}`}
          line={sheetLine}
          role={role}
          catalog={catalog}
          onRepair={onRepair}
          onClose={() => setSheetLineNumber(null)}
        />
      )}
    </section>
  );
}
