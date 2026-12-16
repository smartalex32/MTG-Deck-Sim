import { useMemo, useReducer, useState } from "react";
import { fixtureCardCatalog } from "../decks/fixture-catalog.ts";
import { acceptDeckImport, reviewPastedDecklist, type DeckDraft } from "../decks/import.ts";
import { createBrowserRevisionStorage, ensureBaselines, latestRevision } from "../decks/revisions.ts";
import { createBrowserDraftStorage } from "../decks/storage.ts";
import {
  GUEST_STEPS, LOBBY_TAGLINE, PLACEHOLDER_NOTICE, buildLobbyDiagram, canStartGame, createLobby, currentInvitation,
  describeSeatRelations, effectiveRules, isEditedPreset, openSeats, previewQrCells, previewRecoveryCode,
  recoveryDisplay, reduceLobby, seatRelations, seatStatus, seatStatusLabel, startBlockers, type GuestStep,
  type LobbyState, type RuleField, type SeatRelation,
} from "./lobby.ts";
import { QUICK_LAUNCH_PRESETS, SAMPLE_SAVED_GAMES, formatPresetSubtitle, stepFfaSeats } from "./quick-launch.ts";
import { getPreset, getTeamIndex, type VariantPresetId } from "./variant-rules.ts";

const STEP_LABELS: Record<GuestStep, string> = { join: "Join", seat: "Seat", deck: "Deck", ready: "Ready" };
const REL_LABEL: Record<SeatRelation, string> = { self: "Selected", neighbor: "Neighbor", opponent: "Opponent", teammate: "Teammate", opposing: "Opposing team", none: "" };
const RULE_FIELDS: readonly { field: RuleField; label: string }[] = [
  { field: "life", label: "Life" }, { field: "poison", label: "Poison" }, { field: "commanderDamage", label: "Commander damage" },
];

function sampleDrafts(): readonly DeckDraft[] {
  const make = (id: string, name: string, text: string) =>
    acceptDeckImport(reviewPastedDecklist(text, fixtureCardCatalog), fixtureCardCatalog, { id, name, now: "2026-01-01T00:00:00.000Z" });
  return [
    make("sample-ready", "Sample · Thrasios (resolved)", "Commander\n1 Thrasios, Triton Hero\nMainboard\n1 Sol Ring\n3 Forest (M21) 272"),
    make("sample-blocked", "Sample · unresolved entry", "Commander\n1 Thrasios, Triton Hero\nMainboard\n1 Sol Ring\n1 Totally Not A Card"),
  ];
}

function PlaceholderBadge() { return <span className="lobby-placeholder">{PLACEHOLDER_NOTICE}</span>; }

function Qr({ seed }: { seed: string }) {
  const cells = previewQrCells(seed);
  return (
    <svg className="lobby-qr" viewBox="0 0 11 11" role="img" aria-label="Preview QR placeholder, not scannable">
      {cells.flatMap((row, r) => row.map((on, c) => (on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" /> : null)))}
    </svg>
  );
}

function SeatingSvg({ state, onSelect }: { state: LobbyState; onSelect: (i: number) => void }) {
  const { seats, links } = buildLobbyDiagram(state);
  const rel = seatRelations(state.presetId, state.seats.length, state.selectedSeat);
  return (
    <svg className="lobby-seating" viewBox="-6 -2 52 44" role="group" aria-label="Seating diagram. Select a seat to see relationships.">
      <ellipse cx="20" cy="20" rx="9" ry="9" className="lobby-table" />
      {links.map((l) => <line key={`${l.from}-${l.to}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} className={`lobby-link lobby-link-${l.relation}`} />)}
      {seats.map((s) => {
        const seat = state.seats[s.index];
        return (
          <g key={s.index} role="button" tabIndex={0} aria-pressed={s.index === state.selectedSeat}
            aria-label={`Seat ${s.index + 1}, ${seat.name}${REL_LABEL[rel[s.index]] ? `, ${REL_LABEL[rel[s.index]]}` : ""}`}
            className={`lobby-seat lobby-rel-${rel[s.index]} lobby-team-${s.teamIndex}${seat.kind === "open" ? " is-open" : ""}`}
            onClick={() => onSelect(s.index)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(s.index); } }}>
            <circle cx={s.x} cy={s.y} r="4.4" />
            <text x={s.x} y={s.y + 1} textAnchor="middle">{s.index + 1}</text>
            <text x={s.x} y={s.y + 8.2} textAnchor="middle" className="lobby-seat-name">{seat.name.split(" ")[0]}</text>
          </g>
        );
      })}
      <g className="lobby-spectator"><rect x="35" y="33" width="10" height="6" rx="1.5" /><text x="40" y="37" textAnchor="middle">Spectator</text></g>
    </svg>
  );
}

export function GamesView() {
  const [state, dispatch] = useReducer(reduceLobby, "ffa" as VariantPresetId, createLobby);
  const drafts = useMemo<readonly DeckDraft[]>(() => {
    let saved: readonly DeckDraft[] = [];
    try { saved = createBrowserDraftStorage().loadDrafts().filter((d) => d.role === "account"); } catch { saved = []; }
    return [...saved, ...sampleDrafts()];
  }, []);
  const [draftId, setDraftId] = useState(drafts[0].id);
  const draft = drafts.find((d) => d.id === draftId) ?? drafts[0];
  const storedRevision = useMemo(() => {
    try {
      const history = ensureBaselines(createBrowserRevisionStorage().load(), drafts)[draft.id];
      return history ? latestRevision(history).revision : 1;
    } catch { return 1; }
  }, [drafts, draft.id]);

  const preset = getPreset(state.presetId);
  const rules = effectiveRules(state);
  const you = state.seats.find((s) => s.kind === "you")!;
  const [mobile, setMobile] = useState(false);
  const [revisionBump, setRevisionBump] = useState(0);

  const captureYou = () => dispatch({ type: "readyYou", draft, catalog: fixtureCardCatalog, revision: Math.max(you.draftRevision, storedRevision + revisionBump) });

  return (
    <section className="games-lobby" aria-labelledby="games-title">
      <header className="workspace-panel lobby-head">
        <div className="section-title">
          <h2 id="games-title">Games</h2>
          <span className="status-pill"><span aria-hidden="true">◌</span>Planned multiplayer</span>
          <span className="status-pill"><span aria-hidden="true">◐</span>In development</span>
        </div>
        <p className="lobby-tagline">{LOBBY_TAGLINE}</p>
        <p className="setting-note">Interactive preview on local sample state. Nothing is sent over a network, and everything resets when you reload.</p>
        <div className="lobby-view-toggle segmented" role="group" aria-label="Preview layout">
          <button type="button" aria-pressed={!mobile} onClick={() => setMobile(false)}>Desktop lobby</button>
          <button type="button" aria-pressed={mobile} onClick={() => setMobile(true)}>Mobile guest</button>
        </div>
      </header>

      {!mobile && (
        <div className="lobby-grid">
          <div className="workspace-panel lobby-presets">
            <h3>Variant preset</h3>
            <div className="lobby-preset-list" role="group" aria-label="Variant presets">
              {QUICK_LAUNCH_PRESETS.map((p) => (
                <button key={p.id} type="button" className="lobby-preset" aria-pressed={p.id === state.presetId} onClick={() => dispatch({ type: "setPreset", presetId: p.id })}>
                  <strong>{p.label}</strong><span>{formatPresetSubtitle(p)}</span>
                </button>
              ))}
            </div>
            {!preset.fixedSeats && (
              <div className="lobby-stepper">
                <span>Seats</span>
                <button type="button" aria-label="Fewer seats" onClick={() => dispatch({ type: "setFfaSeats", seats: stepFfaSeats(state.ffaSeats, -1) })}>−</button>
                <output>{state.seats.length}</output>
                <button type="button" aria-label="More seats" onClick={() => dispatch({ type: "setFfaSeats", seats: stepFfaSeats(state.ffaSeats, 1) })}>+</button>
              </div>
            )}
            <div className="lobby-rules">
              {RULE_FIELDS.map(({ field, label }) => (
                <label key={field}>{label}{preset.per === "team" && field !== "commanderDamage" ? " (per team)" : ""}
                  <input type="number" min={0} max={999} value={rules[field]} onChange={(e) => dispatch({ type: "setRule", field, value: Number(e.target.value) })} />
                </label>
              ))}
            </div>
            {isEditedPreset(state) && (
              <div className="lobby-lumen" role="status">
                <strong>Edited preset</strong> Values differ from {preset.label}. This is a table rule change, not a House-rule deck.
                <button type="button" onClick={() => dispatch({ type: "resetPreset" })}>Reset to preset</button>
              </div>
            )}
          </div>

          <div className="workspace-panel lobby-table-panel">
            <h3>Seating</h3>
            <SeatingSvg state={state} onSelect={(seat) => dispatch({ type: "selectSeat", seat })} />
            <p className="lobby-relations" aria-live="polite">{describeSeatRelations(state)}</p>
            <ul className="lobby-legend">
              {state.presetId === "pin" ? <><li className="rel-neighbor">Neighbors (adjacent)</li><li className="rel-opponent">Opponents (fixed, non-adjacent)</li></>
                : preset.teamCount > 0 ? <><li className="rel-teammate">Teammates</li><li className="rel-opposing">Opposing team ({preset.teamCount} teams of {preset.teamSize})</li></>
                : <li className="rel-opponent">Everyone else is an opponent</li>}
              <li>Spectator slot: {state.spectatorName}</li>
            </ul>
          </div>

          <div className="workspace-panel lobby-seats">
            <h3>Seats &amp; readiness</h3>
            <ul className="lobby-seat-list">
              {state.seats.map((seat) => {
                const status = seatStatus(seat);
                const isOrg = seat.index === state.organizerSeat;
                return (
                  <li key={seat.index} className={`lobby-seat-row status-${seat.kind === "open" ? "open" : status}`}>
                    <div className="lobby-seat-main">
                      <strong>{seat.index + 1}. {seat.name}</strong>
                      {isOrg && <span className="lobby-tag">Organizer</span>}
                      {preset.teamCount > 0 && <span className="lobby-tag">Team {getTeamIndex(preset.id, seat.index) + 1}</span>}
                      <span className="lobby-status">{seatStatusLabel(seat)}</span>
                    </div>
                    {seat.blockers.length > 0 && (
                      <ul className="lobby-blockers" role="alert"><li><strong>Can't be ready:</strong></li>{seat.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                    )}
                    <div className="lobby-seat-actions">
                      {seat.kind === "you" && (<>
                        <label className="lobby-deck-pick">Deck draft
                          <select value={draftId} onChange={(e) => { setDraftId(e.target.value); setRevisionBump(0); dispatch({ type: "unready", seat: seat.index }); }}>
                            {drafts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                          </select>
                        </label>
                        {status === "not_ready" && <button type="button" className="button primary" onClick={captureYou}>Capture Game deck copy &amp; ready</button>}
                        {status !== "not_ready" && <button type="button" className="button" onClick={() => dispatch({ type: "unready", seat: seat.index })}>{status === "stale" ? "Unready & re-capture" : "Unready"}</button>}
                        <button type="button" className="button" onClick={() => { setRevisionBump((n) => n + 1); dispatch({ type: "advanceRevision", seat: seat.index }); }}>Simulate draft edit (+1 rev)</button>
                      </>)}
                      {seat.kind === "guest" && (<>
                        {status === "not_ready" && <button type="button" className="button" onClick={() => dispatch({ type: "readyGuest", seat: seat.index })}>Mark ready (preview)</button>}
                        {status !== "not_ready" && <button type="button" className="button" onClick={() => dispatch({ type: "unready", seat: seat.index })}>{status === "stale" ? "Unready & re-capture" : "Unready"}</button>}
                        <button type="button" className="button" onClick={() => dispatch({ type: "advanceRevision", seat: seat.index })}>Simulate draft edit</button>
                      </>)}
                      {seat.kind === "open" && <button type="button" className="button" onClick={() => dispatch({ type: "seatGuest", seat: seat.index })}>Seat preview guest</button>}
                      {seat.kind !== "open" && !isOrg && (<>
                        <button type="button" className="button" onClick={() => dispatch({ type: "handoffOrganizer", seat: seat.index })}>Hand off Organizer</button>
                        <button type="button" className="button" onClick={() => dispatch({ type: "removeParticipant", seat: seat.index })}>Remove</button>
                      </>)}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="lobby-start">
              <button type="button" className="button primary" disabled={!canStartGame(state)} aria-describedby="lobby-start-note">Start game</button>
              <p id="lobby-start-note" className="setting-note">{canStartGame(state) ? "Every seat is ready. Starting is not wired up in this preview." : `Waiting on: ${startBlockers(state).join(" · ")}`}</p>
            </div>
          </div>

          <div className="workspace-panel lobby-invite">
            <h3>Game invitation</h3>
            <p className="setting-note">The Organizer manages admission and logged public corrections only, with no access to hidden cards. An invitation never claims an occupied seat.</p>
            <div className="lobby-code-row"><code>{currentInvitation(state)}</code><PlaceholderBadge /></div>
            <div className="lobby-actions">
              <button type="button" className="button" onClick={() => dispatch({ type: "copyInvitation" })}>Copy</button>
              <button type="button" className="button" onClick={() => dispatch({ type: "regenerateInvitation" })}>Regenerate</button>
              <button type="button" className="button" aria-pressed={state.joiningLocked} onClick={() => dispatch({ type: "toggleJoinLock" })}>{state.joiningLocked ? "Unlock joining" : "Lock joining"}</button>
            </div>
            <p className="setting-note">Joining is {state.joiningLocked ? "locked" : "open"} · {openSeats(state).length} open seat{openSeats(state).length === 1 ? "" : "s"}</p>
            {state.notice && <p className="lobby-lumen" role="status">{state.notice}</p>}
          </div>

          <div className="workspace-panel lobby-recovery">
            <h3>Seat recovery link</h3>
            <p className="lobby-warn">Private to one seat. This is <strong>not</strong> a Game invitation. Never share it in the lobby.</p>
            <div className="lobby-code-row"><code aria-label={state.recoveryRevealed ? "Recovery code" : "Recovery code hidden"}>{recoveryDisplay(state)}</code><PlaceholderBadge /></div>
            {state.recoveryRevealed && <Qr seed={previewRecoveryCode(state.recoveryVersion)} />}
            <div className="lobby-actions">
              <button type="button" className="button" onClick={() => dispatch({ type: state.recoveryRevealed ? "hideRecovery" : "revealRecovery" })}>{state.recoveryRevealed ? "Hide" : "Reveal"}</button>
              <button type="button" className="button" onClick={() => dispatch({ type: "regenerateRecovery" })}>Regenerate</button>
              <button type="button" className="button" onClick={() => dispatch({ type: "upgradeGuest" })}>Upgrade guest → account</button>
            </div>
            <p className="setting-note">The QR and URL shown here are decorative preview placeholders. They can't be scanned or opened.</p>
          </div>
        </div>
      )}

      {mobile && <MobileGuest state={state} dispatch={dispatch} />}

      <div className="workspace-panel lobby-saved">
        <div className="section-title"><h3>Saved games</h3><span className="status-pill"><span aria-hidden="true">◌</span>Planned multiplayer</span></div>
        <div className="saved-games-grid">
          {SAMPLE_SAVED_GAMES.map((g) => (
            <article key={g.id} className="saved-game-card" data-state={g.stateKind}>
              <h4>{g.name}</h4>
              <p className="saved-game-meta">{g.meta}</p>
              <div className="saved-game-status-row"><span className={`seat-state-badge state-${g.stateKind}`}><span aria-hidden="true">{g.stateIcon}</span>{g.stateLabel}</span></div>
              <p className="saved-game-meta">{g.stateDetail}</p>
              {g.stateKind === "disconnected" && <p className="saved-game-meta">Recoverable. A disconnected player is never shown as eliminated.</p>}
              {g.stateKind === "individual_elimination" && (
                <div className="lobby-giant"><span className="lobby-tag">Giants · team continues</span><span className="lobby-tag">Jun → Spectator (read-only)</span></div>
              )}
              <button type="button" className="button saved-game-cta" disabled>Preview only</button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function MobileGuest({ state, dispatch }: { state: LobbyState; dispatch: (a: Parameters<typeof reduceLobby>[1]) => void }) {
  const g = state.guest;
  const [held, setHeld] = useState(false);
  const stepIndex = GUEST_STEPS.indexOf(g.step);
  const open = openSeats(state);
  const joined = g.step === "ready" && g.seatIndex !== null && state.seats[g.seatIndex].kind === "guest";
  return (
    <div className="lobby-mobile-wrap">
      <div className="lobby-phone" aria-label="Mobile guest join preview">
        {held ? (
          <div className="lobby-held">
            <h3>Your seat is held</h3>
            <p>Rae disconnected from Pinnacle test. Your seat, hand and counters are kept for you.</p>
            <div className="lobby-code-row"><code>{recoveryDisplay(state)}</code></div>
            <PlaceholderBadge />
            <p className="lobby-warn">This is your private Seat recovery link, not a Game invitation.</p>
            <button type="button" className="button primary" disabled>Rejoin seat</button>
            <button type="button" className="button" onClick={() => setHeld(false)}>Back to join</button>
          </div>
        ) : (<>
          <ol className="lobby-steps" aria-label="Guest join steps">
            {GUEST_STEPS.map((s, i) => <li key={s} aria-current={s === g.step ? "step" : undefined} className={i < stepIndex ? "done" : ""}>{STEP_LABELS[s]}</li>)}
          </ol>
          {g.step === "join" && (
            <div className="lobby-step">
              <label>Paste your invitation
                <textarea rows={3} value={g.pasted} placeholder={`Paste anything containing ${currentInvitation(state)}`} onChange={(e) => dispatch({ type: "guestPaste", text: e.target.value })} />
              </label>
              <p className="setting-note">Extra hints such as links, queries and surrounding words are stripped automatically.</p>
              {g.error && <p className="lobby-blockers" role="alert">{g.error}</p>}
              <button type="button" className="button" onClick={() => dispatch({ type: "guestPaste", text: currentInvitation(state) })}>Use preview invitation</button>
            </div>
          )}
          {g.step === "seat" && (
            <div className="lobby-step">
              <p>Code accepted: <code>{g.repairedCode}</code></p>
              <p className="setting-note">Open seats only.</p>
              {open.map((s) => <button key={s.index} type="button" className="button" onClick={() => dispatch({ type: "guestPickSeat", seat: s.index })}>Take seat {s.index + 1}</button>)}
            </div>
          )}
          {g.step === "deck" && (
            <div className="lobby-step">
              <p>Seat {(g.seatIndex ?? 0) + 1} selected. Guests paste a decklist; it is captured as a Game deck copy.</p>
              <button type="button" className="button primary" onClick={() => dispatch({ type: "guestCaptureDeck" })}>Capture sample Game deck copy</button>
            </div>
          )}
          {g.step === "ready" && (
            <div className="lobby-step">
              {joined ? <p role="status"><strong>Ready</strong> in seat {(g.seatIndex ?? 0) + 1} (preview).</p> : <p>Deck captured. Mark yourself ready.</p>}
              {!joined && <button type="button" className="button primary" onClick={() => dispatch({ type: "guestReady" })}>I'm ready</button>}
            </div>
          )}
          <div className="lobby-actions">
            {stepIndex > 0 && <button type="button" className="button" onClick={() => dispatch({ type: "guestBack" })}>Back</button>}
            <button type="button" className="button" onClick={() => dispatch({ type: "guestReset" })}>Restart</button>
            <button type="button" className="button" onClick={() => setHeld(true)}>Show "Your seat is held"</button>
          </div>
        </>)}
      </div>
    </div>
  );
}
