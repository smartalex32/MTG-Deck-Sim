import { useState } from "react";
import { resolveLocalCardArt } from "./art-map.ts";
import { ROLE_TAGS, type CardCatalog, type RoleTag } from "./catalog.ts";
import type { DeckDraft } from "./import.ts";
import {
  COLOR_NAMES,
  CURVE_BUCKETS,
  computeDeckInsights,
  drawGoldfishHand,
  type CurveInsight,
  type GoldfishHand,
  type PipsInsight,
  type RandomSource,
  type RolesInsight,
} from "./insights.ts";
import type { DeckRevisionHistory } from "./revisions.ts";

type InsightTab = "curve" | "goldfish" | "roles" | "revisions";
const TABS: readonly { id: InsightTab; label: string }[] = [
  { id: "curve", label: "Curve" },
  { id: "goldfish", label: "Goldfish" },
  { id: "roles", label: "Roles" },
  { id: "revisions", label: "Revisions" },
];

export interface DeckInsightsProps {
  readonly draft: DeckDraft | null;
  readonly catalog: CardCatalog;
  readonly history?: DeckRevisionHistory;
  readonly currentRevision: number | null;
  readonly gameCopyRevision: number | null;
  readonly guest: boolean;
  readonly onRestore: (revision: number) => void;
  /** Injected random source for Goldfish draws (defaults to Math.random). */
  readonly random?: RandomSource;
  /** "rail" = desktop Inspect rail with all tabs; "sheet" = mobile bottom sheet with the Curve tab only. */
  readonly variant?: "rail" | "sheet";
}

function CurveChart({ curve }: { curve: CurveInsight }) {
  const W = 320;
  const H = 150;
  const pad = { l: 22, r: 6, t: 14, b: 22 };
  const bw = (W - pad.l - pad.r) / CURVE_BUCKETS;
  const max = Math.max(1, ...curve.buckets);
  const plotH = H - pad.t - pad.b;
  const avgX = curve.average === null ? null : pad.l + (Math.min(curve.average, CURVE_BUCKETS - 1) + 0.5) * bw;
  return (
    <svg className="ins-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Non-land mana curve, ${curve.counted} cards${curve.average === null ? "" : `, average mana value ${curve.average.toFixed(2)}`}`}>
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} className="ins-axis" />
      {curve.buckets.map((count, i) => {
        const h = (count / max) * plotH;
        const x = pad.l + i * bw + 3;
        return (
          <g key={i}>
            <rect className="ins-bar" x={x} y={H - pad.b - h} width={bw - 6} height={h} rx="2"><title>{`${i === CURVE_BUCKETS - 1 ? "7+" : i}: ${count} cards`}</title></rect>
            {count > 0 && <text className="ins-val" x={x + (bw - 6) / 2} y={H - pad.b - h - 3} textAnchor="middle">{count}</text>}
            <text className="ins-tick" x={x + (bw - 6) / 2} y={H - 7} textAnchor="middle">{i === CURVE_BUCKETS - 1 ? "7+" : i}</text>
          </g>
        );
      })}
      {avgX !== null && (
        <g className="d3">
          <line className="ins-avg" x1={avgX} x2={avgX} y1={pad.t - 4} y2={H - pad.b} />
          <text className="ins-avg-label" x={avgX + 3} y={pad.t} >avg {curve.average!.toFixed(2)}</text>
        </g>
      )}
    </svg>
  );
}

function PipsChart({ pips }: { pips: PipsInsight }) {
  if (pips.colors.length === 0) return <p className="ins-muted">No colored mana symbols or sources yet.</p>;
  const max = Math.max(1, ...pips.colors.flatMap((c) => [c.pips, c.sources]));
  return (
    <div className="ins-pips" role="img" aria-label={`Colored pips versus mana sources: ${pips.colors.map((c) => `${COLOR_NAMES[c.color]} ${c.pips} pips, ${c.sources} sources`).join("; ")}`}>
      {pips.colors.map((c) => (
        <div key={c.color} className="ins-pip-row">
          <span className={`pip pip-${c.color}`} title={COLOR_NAMES[c.color]} />
          <svg viewBox="0 0 200 22" preserveAspectRatio="none" className="ins-pip-bars" aria-hidden="true">
            <rect className={`ins-fill ins-${c.color}`} x="0" y="2" width={(c.pips / max) * 200} height="8" rx="2" />
            <rect className={`ins-fill ins-${c.color} ins-source`} x="0" y="13" width={(c.sources / max) * 200} height="7" rx="2" />
          </svg>
          <span className="ins-pip-nums">{c.pips} pips · {c.sources} src</span>
        </div>
      ))}
    </div>
  );
}

function CurveTab({ curve, pips }: { curve: CurveInsight; pips: PipsInsight }) {
  return (
    <div className="ins-body">
      <h4>Mana curve <small>non-land · avg {curve.average === null ? "—" : curve.average.toFixed(2)}</small></h4>
      <CurveChart curve={curve} />
      {curve.unknown > 0 && (
        <p className="ins-unknown">{curve.unknown} non-land card{curve.unknown === 1 ? "" : "s"} missing mana data (Unknown): {curve.unknownNames.join(", ")}.</p>
      )}
      <h4>Pips vs sources <small>bars: pips (top), sources (bottom)</small></h4>
      <PipsChart pips={pips} />
      {pips.notes.map((note) => (
        <p key={note} className="ins-lumen" role="note">{note}</p>
      ))}
    </div>
  );
}

function RolesTab({ roles }: { roles: RolesInsight }) {
  const segments: { key: string; label: string; count: number }[] = [
    ...ROLE_TAGS.map((tag: RoleTag) => ({ key: tag, label: tag, count: roles.counts[tag] })),
    ...(roles.unknown > 0 ? [{ key: "Unknown", label: "Unknown", count: roles.unknown }] : []),
  ];
  const total = Math.max(1, roles.segmentTotal);
  return (
    <div className="ins-body">
      <h4>Role balance <small>non-land cards</small></h4>
      <div className="ins-stack" role="img" aria-label={`Role distribution: ${segments.map((s) => `${s.label} ${s.count}`).join(", ")}`}>
        {segments.filter((s) => s.count > 0).map((s) => (
          <span key={s.key} className={`ins-seg ins-role-${s.key.replace(/\s+/g, "-").toLowerCase()}`} style={{ width: `${(s.count / total) * 100}%` }} title={`${s.label}: ${s.count}`} />
        ))}
      </div>
      <ul className="ins-legend">
        {segments.map((s) => (
          <li key={s.key}><i className={`ins-swatch ins-role-${s.key.replace(/\s+/g, "-").toLowerCase()}`} />{s.label} <strong>{s.count}</strong></li>
        ))}
      </ul>
      {roles.unknown > 0 && <p className="ins-unknown">{roles.unknown} card{roles.unknown === 1 ? "" : "s"} have no curated role data (Unknown): {roles.unknownNames.join(", ")}.</p>}
      <p className="ins-muted d3">
        Instrument: a card with several roles counts once in each role, so segments sum to {roles.segmentTotal}; {roles.multiRole} multi-role card{roles.multiRole === 1 ? "" : "s"}, {roles.untagged} with no role.
      </p>
    </div>
  );
}

function GoldfishThumb({ gameplayId, name, catalog }: { gameplayId: string; name: string; catalog: CardCatalog }) {
  const record = catalog.getByGameplayId(gameplayId);
  const printing = record ? catalog.getDefaultPrinting(gameplayId) : null;
  const url = printing?.imageAvailability === "available" ? resolveLocalCardArt(printing.artKey) : null;
  return (
    <li className="ins-card" title={name}>
      {url ? <img src={url} alt="" /> : <span className="ins-card-ph" role="img" aria-label={`${name} artwork unavailable`}>No art</span>}
      <span>{name}</span>
    </li>
  );
}

function GoldfishTab({ draft, catalog, random }: { draft: DeckDraft; catalog: CardCatalog; random: RandomSource }) {
  const [drawn, setDrawn] = useState<{ draftId: string; hand: GoldfishHand } | null>(null);
  const hand = drawn?.draftId === draft.id ? drawn.hand : null;
  const draw = () => setDrawn({ draftId: draft.id, hand: drawGoldfishHand(draft, catalog, random) });
  return (
    <div className="ins-body">
      <h4>Goldfish sample hand</h4>
      <button type="button" className="button small-button" onClick={draw}>{hand ? "Draw again" : "Draw 7"}</button>
      {hand ? (
        <>
          <p className="ins-counts" aria-live="polite">{hand.lands} land{hand.lands === 1 ? "" : "s"} · {hand.nonLands} nonland</p>
          <ul className="ins-hand">
            {hand.cards.map((card, index) => <GoldfishThumb key={`${card.gameplayId}-${index}`} gameplayId={card.gameplayId} name={card.name} catalog={catalog} />)}
          </ul>
        </>
      ) : (
        <p className="ins-muted">Draws 7 cards without replacement from the {draft.cards.some((c) => c.commander) ? "library (commanders stay in the command zone)" : "library"}.</p>
      )}
      <p className="ins-muted">Local only — nothing is recorded or shared.</p>
    </div>
  );
}

function RevisionsTab({ props }: { props: DeckInsightsProps }) {
  const { history, guest, currentRevision, gameCopyRevision, onRestore } = props;
  if (guest) return <p className="ins-muted">Guest decks do not keep revisions.</p>;
  if (!history) return <p className="ins-muted">Select a deck to see its history.</p>;
  return (
    <ol className="revision-list">
      {[...history.revisions].reverse().map((item) => {
        const current = item.revision === currentRevision;
        const pinned = gameCopyRevision === item.revision;
        return (
          <li key={item.revision} className={current ? "revision-item current" : "revision-item"}>
            <div>
              <strong>r{item.revision}</strong> <small>{new Date(item.savedAt).toLocaleTimeString()}</small>
              {current && <span className="context-tag"> current</span>}
              {pinned && <span className="context-tag copy-locked-tag"> Game deck copy</span>}
              <p>{item.summary}</p>
            </div>
            {!current && (
              <button type="button" className="button small-button" aria-label={`Restore revision r${item.revision}`} onClick={() => onRestore(item.revision)}>
                Restore
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Deck insights rail (Inspect depth): Curve, Goldfish, Roles and Revisions over the Fixture catalog. */
export function DeckInsights(props: DeckInsightsProps) {
  const { draft, catalog, variant = "rail" } = props;
  const [tab, setTab] = useState<InsightTab>("curve");
  const insights = draft ? computeDeckInsights(draft, catalog) : null;
  const random = props.random ?? Math.random;

  if (variant === "sheet") {
    return (
      <details className="insights-sheet d2" aria-label="Deck insights: Curve">
        <summary>Curve{insights?.curve.average != null ? ` · avg ${insights.curve.average.toFixed(2)}` : ""}</summary>
        {insights ? <CurveTab curve={insights.curve} pips={insights.pips} /> : <p className="ins-muted">Select a deck to see its curve.</p>}
      </details>
    );
  }

  return (
    <aside className="deck-history deck-insights d2" aria-label="Deck insights">
      <div className="ins-head">
        <h3>Deck insights</h3>
        <small className="ins-muted">Fixture catalog</small>
      </div>
      {!draft ? <p className="ins-muted">Curve, goldfish hands, roles and revisions appear when a deck is open.</p> : <>
      <div className="ins-tabs" role="tablist" aria-label="Deck insights sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`ins-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="ins-panel" className={tab === t.id ? "ins-tab on" : "ins-tab"} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div id="ins-panel" role="tabpanel" aria-labelledby={`ins-tab-${tab}`}>
        {tab === "revisions" ? (
          <RevisionsTab props={props} />
        ) : !draft || !insights ? (
          <p className="ins-muted">Select a deck to see insights.</p>
        ) : tab === "curve" ? (
          <CurveTab curve={insights.curve} pips={insights.pips} />
        ) : tab === "roles" ? (
          <RolesTab roles={insights.roles} />
        ) : (
          <GoldfishTab draft={draft} catalog={catalog} random={random} />
        )}
      </div>
      </>}
    </aside>
  );
}
