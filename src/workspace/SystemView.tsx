import {
  DENSITY_MODES, DEPTH_DESCRIPTIONS, DEPTH_LEVELS, DEPTH_NAMES, ROLE_LABELS, ROLE_PREVIEWS, STATUS_PILL_CATALOG,
  type DensityMode, type DepthLevel, type RolePreview,
} from "./model.ts";

interface SystemViewProps {
  depth: DepthLevel;
  density: DensityMode;
  role: RolePreview;
  onDepth: (depth: DepthLevel) => void;
  onDensity: (density: DensityMode) => void;
  onRole: (role: RolePreview) => void;
}

function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="setting-row">
      <span className="setting-label" id={`setting-${label.replace(/\s+/g, "-").toLowerCase()}`}>{label}</span>
      <div className="segmented" role="group" aria-labelledby={`setting-${label.replace(/\s+/g, "-").toLowerCase()}`}>
        {options.map((option) => <button key={String(option.value)} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>)}
      </div>
    </div>
  );
}

export function SystemView({ depth, density, role, onDepth, onDensity, onRole }: SystemViewProps) {
  return (
    <div className="system-view">
      <div className="system-col">
      <section className="workspace-panel" aria-labelledby="prefs-title">
        <div className="section-title"><h2 id="prefs-title">Preferences</h2><span className="status-pill status-pill-compact" title="Changes are saved in this browser only."><span aria-hidden="true">▣</span>Local autosave</span></div>
        <Segmented label="Depth" value={depth} onChange={onDepth} options={DEPTH_LEVELS.map((level) => ({ value: level, label: DEPTH_NAMES[level] }))} />
        <Segmented label="Density" value={density} onChange={onDensity} options={DENSITY_MODES.map((mode) => ({ value: mode, label: mode === "comfort" ? "Comfort" : "Compact" }))} />
        <Segmented label="Role preview" value={role} onChange={onRole} options={ROLE_PREVIEWS.map((option) => ({ value: option, label: ROLE_LABELS[option] }))} />
        <p className="setting-note">Role preview only changes what this prototype shows. There is no sign-in.</p>
      </section>
      <section className="workspace-panel d2" aria-labelledby="depth-title">
        <div className="section-title"><h2 id="depth-title">What Depth shows</h2></div>
        <dl className="depth-explainer">
          {DEPTH_LEVELS.map((level) => <div key={level} aria-current={level === depth ? "true" : undefined}><dt>{DEPTH_NAMES[level]}</dt><dd>{DEPTH_DESCRIPTIONS[level]}</dd></div>)}
        </dl>
        <p className="setting-note">Anything that blocks you is always shown, even at Calm.</p>
      </section>
      </div>
      <div className="system-col">
      <section className="workspace-panel" aria-labelledby="legend-title">
        <div className="section-title"><h2 id="legend-title">Status legend</h2></div>
        <ul className="legend-list">
          {STATUS_PILL_CATALOG.map((pill) => <li key={pill.label}><span className="status-pill"><span aria-hidden="true">{pill.icon}</span>{pill.label}</span><span>{pill.meaning}</span></li>)}
        </ul>
      </section>
      <section className="workspace-panel" aria-labelledby="credits-title">
        <div className="section-title"><h2 id="credits-title">Credits</h2></div>
        <p className="setting-note">Card art is stored locally. <a href="tabletop/tabletop-art/README.md">Card art credits</a></p>
      </section>
      </div>
    </div>
  );
}
