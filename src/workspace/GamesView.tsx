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
    <svg className="lobby-seating" viewBox="-14 -8 68 56" role="group" aria-label="Seating diagram. Select a seat to see relationships.">
      <circle cx="20" cy="20" r="9" className="lobby-table" />
      {links.map((l) => <line key={`${l.from}-${l.to}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} className={`lobby-link lobby-link-${l.relation}`} />)}
      {seats.map((s) => {
        const seat = state.seats[s.index];
        // Name sits outside the ring, on the line from the table centre through the seat.
        const dx = s.x - 20, dy = s.y - 20, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const lx = s.x + ux * 7.4, ly = s.y + uy * 7.4;
        const anchor = ux > 0.35 ? "start" : ux < -0.35 ? "end" : "middle";
        return (
          <g key={s.index} role="button" tabIndex={0} aria-pressed={s.index === state.selectedSeat}
            aria-label={`Seat ${s.index + 1}, ${seat.name}${REL_LABEL[rel[s.index]] ? `, ${REL_LABEL[rel[s.index]]}` : ""}`}
            className={`lobby-seat lobby-rel-${rel[s.index]} lobby-team-${s.teamIndex}${seat.kind === "open" ? " is-open" : ""}`}
            onClick={() => onSelect(s.index)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(s.index); } }}>
            <circle cx={s.x} cy={s.y} r="4.4" />
            <text x={s.x} y={s.y} dy="0.35em" textAnchor="middle">{s.index + 1}</text>
            <text x={lx} y={ly} dy="0.35em" textAnchor={anchor} className="lobby-seat-name">{seat.name.split(" ")[0]}</text>
          </g>
        );
      })}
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
  const [tab, setTab] = useState<"lobby" | "guest" | "saved">("lobby");
  const [revisionBump, setRevisionBump] = useState(0);

  const captureYou = () => dispatch({ type: "readyYou", draft, catalog: fixtureCardCatalog, revision: Math.max(you.draftRevision, storedRevision + revisionBump) });

  return (
    <section className="games-lobby" aria-labelledby="games-title">
      <div className="view-toolbar">
        <h2 id="games-title" className="sr-only">Private lobby</h2>
        <p className="lobby-tagline">{LOBBY_TAGLINE}</p>
        <span className="status-pill status-pill-compact" title="Not built yet. Interactive preview on local sample state; nothing is sent over a network and everything resets on reload."><span aria-hidden="true">◌</span>Planned multiplayer</span>
        <div className="lobby-view-toggle segmented" role="group" aria-label="Preview">
          <button type="button" aria-pressed={tab === "lobby"} onClick={() => setTab("lobby")}>Lobby</button>
          <button type="button" aria-pressed={tab === "guest"} onClick={() => setTab("guest")}>Mobile guest</button>
          <button type="button" aria-pressed={tab === "saved"} onClick={() => setTab("saved")}>Saved games</button>
        </div>
      </div>

      {tab === "lobby" && (
        <div className="lobby-grid">
          <div className="workspace-panel lobby-presets">
            <h3>Table setup</h3>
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
            <ul className="lobby-seat-list panel-scroll">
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
                        {status === "not_ready" && <button type="button" className="button primary small-button" onClick={captureYou}>Capture copy &amp; ready</button>}
                        {status !== "not_ready" && <button type="button" className="button small-button" onClick={() => dispatch({ type: "unready", seat: seat.index })}>{status === "stale" ? "Unready & re-capture" : "Unready"}</button>}
                        <button type="button" className="button small-button" onClick={() => { setRevisionBump((n) => n + 1); dispatch({ type: "advanceRevision", seat: seat.index }); }}>Simulate edit</button>
                      </>)}
                      {seat.kind === "guest" && (<>
                        {status === "not_ready" && <button type="button" className="button small-button" onClick={() => dispatch({ type: "readyGuest", seat: seat.index })}>Mark ready</button>}
                        {status !== "not_ready" && <button type="button" className="button small-button" onClick={() => dispatch({ type: "unready", seat: seat.index })}>{status === "stale" ? "Unready & re-capture" : "Unready"}</button>}
                        <button type="button" className="button small-button" onClick={() => dispatch({ type: "advanceRevision", seat: seat.index })}>Simulate edit</button>
                      </>)}
                      {seat.kind === "open" && <button type="button" className="button small-button" onClick={() => dispatch({ type: "seatGuest", seat: seat.index })}>Seat preview guest</button>}
                      {seat.kind !== "open" && !isOrg && (<>
                        <button type="button" className="button small-button" onClick={() => dispatch({ type: "handoffOrganizer", seat: seat.index })}>Make Organizer</button>
                        <button type="button" className="button small-button" onClick={() => dispatch({ type: "removeParticipant", seat: seat.index })}>Remove</button>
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
            <p className="setting-note">Never claims an occupied seat. The Organizer manages admission but can't see hidden cards.</p>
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
            <p className="lobby-warn">Private to one seat — <strong>not</strong> a Game invitation. Never share it.</p>
            <div className="lobby-code-row"><code aria-label={state.recoveryRevealed ? "Recovery code" : "Recovery code hidden"}>{recoveryDisplay(state)}</code><PlaceholderBadge /></div>
            {state.recoveryRevealed && <Qr seed={previewRecoveryCode(state.recoveryVersion)} />}
            <div className="lobby-actions">
              <button type="button" className="button" onClick={() => dispatch({ type: state.recoveryRevealed ? "hideRecovery" : "revealRecovery" })}>{state.recoveryRevealed ? "Hide" : "Reveal"}</button>
              <button type="button" className="button" onClick={() => dispatch({ type: "regenerateRecovery" })}>Regenerate</button>
              <button type="button" className="button" onClick={() => dispatch({ type: "upgradeGuest" })}>Upgrade to account</button>
            </div>
          </div>
        </div>
      )}

      {tab === "guest" && <MobileGuest state={state} dispatch={dispatch} />}

      {tab === "saved" && (
        <div className="workspace-panel lobby-saved">
          <ul className="saved-game-list">
            {SAMPLE_SAVED_GAMES.map((g) => (
              <li key={g.id} className="saved-game-row lobby-saved-row" data-state={g.stateKind}>
                <span className="saved-game-body">
                  <span className="saved-game-title">
                    <strong>{g.name}</strong>
                    <span className={`seat-state-badge state-${g.stateKind}`}><span aria-hidden="true">{g.stateIcon}</span>{g.stateLabel}</span>
                  </span>
                  <small>{g.meta}</small>
                  <small>{g.stateDetail}{g.stateKind === "disconnected" ? ". Recoverable — a disconnected player is never shown as eliminated." : ""}{g.stateKind === "individual_elimination" ? ". Jun moves to Spectator (read-only)." : ""}</small>
                </span>
                <button type="button" className="button small-button" disabled>Preview only</button>
              </li>
            ))}
          </ul>
        </div>
      )}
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
