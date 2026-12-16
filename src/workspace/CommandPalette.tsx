import { useEffect, useRef, type KeyboardEvent } from "react";
import {
  PALETTE_EMPTY_SUGGESTIONS,
  filterPaletteCommands,
  groupPaletteCommands,
  type PaletteCommand,
  type PaletteGroup,
  type PaletteState,
} from "./palette.ts";

interface CommandPaletteProps {
  state: PaletteState;
  commands: readonly PaletteCommand[];
  onQueryChange: (query: string) => void;
  onMove: (delta: -1 | 1) => void;
  onHoverIndex: (index: number) => void;
  onExecute: (explicitIndex?: number) => void;
  onApplySuggestion: (suggestion: string) => void;
  onClose: (restoreFocus: boolean) => void;
}

function GroupIcon({ group }: { group: PaletteGroup }) {
  switch (group) {
    case "Table":
      return (
        <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M7 17v3m10-3v3M9 8h6m-6 5h6" />
        </svg>
      );
    case "Deck":
      return (
        <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="8" y="3" width="12" height="16" rx="2" />
          <path d="M4 7v12a2 2 0 0 0 2 2h10m-4-12h4m-4 4h4" />
        </svg>
      );
    case "Analysis":
      return (
        <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 4v16h16M8 14l4-4 3 2 5-6" />
          <path d="M16 6h4v4" />
        </svg>
      );
    case "View":
      return (
        <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case "Navigate":
    default:
      return (
        <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 5 7 7-7 7" />
        </svg>
      );
  }
}

export function CommandPalette({
  state,
  commands,
  onQueryChange,
  onMove,
  onHoverIndex,
  onExecute,
  onApplySuggestion,
  onClose,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const filtered = filterPaletteCommands(commands, state.query);
  const groups = groupPaletteCommands(filtered);
  const activeCommand = state.activeIndex >= 0 && state.activeIndex < filtered.length ? filtered[state.activeIndex] : null;

  useEffect(() => {
    if (!state.open) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [state.open]);

  useEffect(() => {
    if (!state.open || state.activeIndex < 0) return;
    const el = optionRefs.current.get(state.activeIndex);
    el?.scrollIntoView({ block: "nearest" });
  }, [state.open, state.activeIndex]);

  if (!state.open) return null;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      onMove(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      onMove(-1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onExecute();
    }
  }

  return (
    <div
      className="palette-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose(true);
      }}
    >
      <div
        className="palette-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={handleKeyDown}
      >
        <div className="palette-input-row">
          <svg className="icon palette-search-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            className="palette-input"
            type="search"
            value={state.query}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
            placeholder="Jump to a view, table preset, Deck tool, or preference…"
            aria-label="Filter commands"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeCommand ? `palette-option-${activeCommand.id}` : undefined}
          />
          <button
            className="button icon-button palette-close-btn"
            type="button"
            aria-label="Close command palette"
            onClick={() => onClose(true)}
          >
            <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {state.blockedMessage && (
          <div className="palette-locked-banner" role="status">
            <span aria-hidden="true">🔒</span>
            <span>{state.blockedMessage}</span>
          </div>
        )}

        <div className="palette-list" id="palette-listbox" role="listbox" aria-label="Workspace commands">
          {groups.length > 0 ? (
            groups.map(({ group, items }) => (
              <div className="palette-group" key={group} role="group" aria-label={group}>
                <div className="palette-group-heading" aria-hidden="true">{group}</div>
                {items.map(({ command, flatIndex }) => {
                  const isActive = flatIndex === state.activeIndex;
                  return (
                    <button
                      key={command.id}
                      id={`palette-option-${command.id}`}
                      ref={(node) => {
                        if (node) optionRefs.current.set(flatIndex, node);
                        else optionRefs.current.delete(flatIndex);
                      }}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      aria-disabled={command.locked || undefined}
                      className={`palette-item${isActive ? " is-active" : ""}${command.locked ? " is-locked" : ""}`}
                      onMouseEnter={() => onHoverIndex(flatIndex)}
                      onClick={() => onExecute(flatIndex)}
                    >
                      <GroupIcon group={command.group} />
                      <span className="palette-item-body">
                        <span className="palette-item-label">{command.label}</span>
                        {command.locked && command.lockedReason && (
                          <span className="palette-item-lock-reason">{command.lockedReason}</span>
                        )}
                      </span>
                      {command.locked && (
                        <span className="palette-lock-badge">
                          <span aria-hidden="true">🔒</span> Guest locked
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          ) : (
            <div className="palette-empty" role="status">
              <p>No command matches “{state.query.trim()}”.</p>
              <div className="palette-suggestions" aria-label="Suggested searches">
                <span className="palette-suggestions-label">Try:</span>
                {PALETTE_EMPTY_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="palette-suggestion-chip"
                    onClick={() => {
                      onApplySuggestion(suggestion);
                      inputRef.current?.focus();
                    }}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> run</span>
          <span><kbd>esc</kbd> close</span>
          <span className="palette-footer-note">Every action here also lives in the UI</span>
        </div>
      </div>
    </div>
  );
}
