import { useEffect, useMemo, useRef, useState } from "react";
import type { CardCatalog } from "./catalog.ts";
import { groupDraftCards, type GroupMode } from "./deck-groups.ts";
import type { DeckDraft, DeckDraftCard, DeckSection } from "./import.ts";
import { scryfallImageUrl } from "./scryfall.ts";

const MANA_LETTERS = new Set(["W", "U", "B", "R", "G", "C"]);

/** Compact mana cost: colored pips for W/U/B/R/G/C, numbered discs for generic and X. */
export function ManaCost({ symbols }: { symbols: readonly string[] | undefined }) {
  if (!symbols || symbols.length === 0) return null;
  return (
    <span className="dk-cost" aria-label={`Mana cost ${symbols.map((symbol) => `{${symbol}}`).join("")}`}>
      {symbols.map((symbol, index) => {
        const plain = symbol.toUpperCase();
        const kind = MANA_LETTERS.has(plain) ? `dk-sym-${plain}` : /^\d+$|^X$/.test(plain) ? "dk-sym-N" : "dk-sym-H";
        return (
          <i key={index} className={`dk-sym ${kind}`} aria-hidden="true">
            {MANA_LETTERS.has(plain) ? "" : plain.length > 2 ? plain.replace(/\//g, "") : plain}
          </i>
        );
      })}
    </span>
  );
}

export interface DeckCardListProps {
  readonly draft: DeckDraft;
  readonly catalog: CardCatalog;
  readonly groupMode: GroupMode;
  readonly guest: boolean;
  readonly printingTarget: string | null;
  readonly onQuantity: (card: DeckDraftCard, next: number) => void;
  readonly onToggleCommander: (card: DeckDraftCard) => void;
  readonly onMove: (card: DeckDraftCard, toSection: DeckSection) => void;
  readonly onPrinting: (card: DeckDraftCard) => void;
}

const MOVE_TARGETS: ReadonlyArray<readonly [DeckSection, string]> = [
  ["mainboard", "Main deck"],
  ["sideboard", "Sideboard"],
  ["maybeboard", "Maybeboard"],
];

function rowKey(card: DeckDraftCard): string {
  return `${card.gameplayId}::${card.commander ? "cmd" : card.section}`;
}

interface HoverPreview {
  readonly name: string;
  readonly top: number;
  readonly left: number;
}

/** Archidekt-style deck list: compact rows in type columns; tap a row for its actions. */
export function DeckCardList({ draft, catalog, groupMode, guest, printingTarget, onQuantity, onToggleCommander, onMove, onPrinting }: DeckCardListProps) {
  const groups = useMemo(() => groupDraftCards(draft, catalog, groupMode), [draft, catalog, groupMode]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [hover, setHover] = useState<HoverPreview | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canHover = useMemo(() => typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches, []);

  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  function showPreview(name: string, target: HTMLElement) {
    if (!canHover) return;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      const rect = target.getBoundingClientRect();
      const width = 230;
      const height = 320;
      const left = rect.right + 12 + width < window.innerWidth ? rect.right + 12 : Math.max(8, rect.left - width - 12);
      const top = Math.min(Math.max(8, rect.top - 40), window.innerHeight - height - 8);
      setHover({ name, top, left });
    }, 180);
  }

  function hidePreview() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHover(null);
  }

  if (draft.cards.length === 0) return null;

  return (
    <div className="dk-groups" onMouseLeave={hidePreview}>
      {groups.map((group) => (
        <section key={group.key} className="dk-group" aria-label={`${group.label}, ${group.count} cards`}>
          <h4 className="dk-group-head">
            {group.label} <span>{group.count}</span>
          </h4>
          <ul className="dk-rows">
            {group.cards.map((card) => {
              const key = rowKey(card);
              const open = openKey === key;
              const record = catalog.getByGameplayId(card.gameplayId);
              const distinctPrintings = new Set(card.copies.map((copy) => copy.printingId)).size;
              const section: DeckSection = card.commander ? "commander" : card.section;
              return (
                <li key={key} className={open ? "dk-row is-open" : "dk-row"}>
                  <button
                    type="button"
                    className="dk-row-main"
                    aria-expanded={open}
                    aria-label={`${card.copies.length} ${card.name}${open ? "" : ", show actions"}`}
                    onClick={() => {
                      hidePreview();
                      setOpenKey(open ? null : key);
                    }}
                    onMouseEnter={(event) => showPreview(card.name, event.currentTarget)}
                    onMouseLeave={hidePreview}
                  >
                    <span className="dk-qty">{card.copies.length}</span>
                    <span className="dk-name">{card.name}</span>
                    {!record && <span className="dk-flag" title="Card data missing — it will be looked up again">?</span>}
                    <ManaCost symbols={record?.mana?.manaSymbols} />
                  </button>
                  {open && (
                    <div className="dk-actions">
                      <img className="dk-actions-img" src={scryfallImageUrl(card.name, "small")} alt="" loading="lazy" width={73} height={102} />
                      <div className="dk-actions-body">
                        <small className="dk-type">{record?.typeLine ?? "Unknown card"}</small>
                        <div className="dk-actions-row">
                          <span className="dk-stepper" role="group" aria-label={`Quantity of ${card.name}`}>
                            <button type="button" aria-label={`Decrease quantity of ${card.name}`} onClick={() => onQuantity(card, card.copies.length - 1)}>−</button>
                            <output>{card.copies.length}</output>
                            <button type="button" aria-label={`Increase quantity of ${card.name}`} onClick={() => onQuantity(card, card.copies.length + 1)}>+</button>
                          </span>
                          <button type="button" className="dk-btn" aria-pressed={card.commander} onClick={() => onToggleCommander(card)}>
                            {card.commander ? "★ Commander" : "☆ Commander"}
                          </button>
                          {!card.commander && (
                            <label className="dk-move">
                              <span className="visually-hidden">Move {card.name} to</span>
                              <select value={section} onChange={(event) => onMove(card, event.target.value as DeckSection)}>
                                {MOVE_TARGETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                              </select>
                            </label>
                          )}
                          <button
                            type="button"
                            className="dk-btn"
                            aria-label={`Card printing for ${card.name}`}
                            aria-expanded={printingTarget === card.gameplayId}
                            onClick={() => onPrinting(card)}
                          >
                            {guest ? "Default art" : `Printing${distinctPrintings > 1 ? ` (${distinctPrintings})` : ""}`}
                          </button>
                          <button type="button" className="dk-btn dk-btn-danger" aria-label={`Remove ${card.name}`} onClick={() => onQuantity(card, 0)}>
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {hover && (
        <img
          className="dk-hover-card"
          src={scryfallImageUrl(hover.name)}
          alt=""
          style={{ top: hover.top, left: hover.left }}
          width={230}
          height={320}
        />
      )}
    </div>
  );
}
