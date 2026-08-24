import { useMemo, useState } from "react";

type Matchup = { name: string; archetype: string; color: string; games: number; winRate: number; trend: "up" | "down"; note: string };

const matchups: readonly Matchup[] = [
  { name: "Dimir Midrange", archetype: "Control", color: "#75b1ee", games: 125, winRate: 46, trend: "down", note: "Pressure fades after early removal." },
  { name: "Mono-Red Aggro", archetype: "Aggro", color: "#f07c59", games: 125, winRate: 58, trend: "up", note: "Early lifegain stabilizes the board." },
  { name: "Azorius Control", archetype: "Control", color: "#9ca8ef", games: 125, winRate: 51, trend: "up", note: "Strong post-turn-five conversion." },
];

const navItems = ["Dashboard", "Decks", "Simulations", "Insights"] as const;

function App() {
  const [activeNav, setActiveNav] = useState<(typeof navItems)[number]>("Dashboard");
  const [selectedMatchup, setSelectedMatchup] = useState("All matchups");
  const [running, setRunning] = useState(false);
  const shownMatchups = useMemo(() => selectedMatchup === "All matchups" ? matchups : matchups.filter((matchup) => matchup.name === selectedMatchup), [selectedMatchup]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top" aria-label="DeckLab home"><span className="brand-mark">✦</span><span>DECK<span>LAB</span></span></a>
        <nav aria-label="Primary navigation">
          {navItems.map((item) => <button key={item} className={activeNav === item ? "nav-item active" : "nav-item"} onClick={() => setActiveNav(item)}><span>{item === "Dashboard" ? "▦" : item === "Decks" ? "♧" : item === "Simulations" ? "◉" : "✧"}</span>{item}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="engine-chip"><span className="status-dot" /> Forge batch engine</div>
          <button className="profile"><span className="avatar">AS</span><span><b>Alex Smart</b><small>Deck scientist</small></span><span className="more">•••</span></button>
        </div>
      </aside>

      <main id="top">
        <header className="topbar"><div><p className="eyebrow">PRIMARY DECK WORKSPACE</p><h1>Good evening, Alex.</h1></div><div className="top-actions"><button className="icon-button" aria-label="Notifications">◌</button><button className="new-deck">+ New deck</button></div></header>

        <section className="hero-card">
          <div className="hero-content"><p className="eyebrow">ACTIVE DECK</p><h2>Mono-Green Landfall</h2><p className="hero-copy">A fast, board-focused Standard list testing its resilience across your current matchup suite.</p><div className="tag-row"><span className="tag green">Mono green</span><span className="tag">Standard · BO1</span><span className="tag">60 cards</span></div><div className="hero-buttons"><button className="primary-button" onClick={() => setRunning(true)}>{running ? "Batch queued" : "Run simulation"}<span>→</span></button><button className="quiet-button">View decklist</button></div></div>
          <div className="hero-art" aria-hidden="true"><div className="moon" /><div className="mountain mountain-a" /><div className="mountain mountain-b" /><div className="vine vine-a" /><div className="vine vine-b" /><div className="card-sigil">◇</div></div>
        </section>

        <section className="metrics-grid" aria-label="Deck performance summary">
          <Metric label="Overall win rate" value="51.8%" delta="+2.4%" positive detail="500 games simulated" />
          <Metric label="Average game length" value="7.6" suffix=" turns" detail="0.8 turns faster" />
          <Metric label="Land drops by turn 4" value="84%" delta="+5.1%" positive detail="Above target curve" />
          <Metric label="Cards cast / game" value="8.3" detail="Primary-deck actions" />
        </section>

        <section className="section-heading"><div><p className="eyebrow">MATCHUP PERFORMANCE</p><h2>Where the deck holds up</h2></div><select value={selectedMatchup} onChange={(event) => setSelectedMatchup(event.target.value)} aria-label="Filter matchup"><option>All matchups</option>{matchups.map((matchup) => <option key={matchup.name}>{matchup.name}</option>)}</select></section>
        <section className="matchup-grid">{shownMatchups.map((matchup) => <article className="matchup-card" key={matchup.name}><div className="matchup-header"><span className="deck-orb" style={{ background: matchup.color }}>{matchup.name.charAt(0)}</span><div><h3>{matchup.name}</h3><p>{matchup.archetype} · {matchup.games} games</p></div><span className={matchup.trend === "up" ? "trend up" : "trend down"}>{matchup.trend === "up" ? "↗" : "↘"}</span></div><div className="winline"><strong>{matchup.winRate}%</strong><span>win rate</span></div><div className="meter"><i style={{ width: `${matchup.winRate}%`, background: matchup.color }} /></div><p className="matchup-note">{matchup.note}</p><button className="text-button">Inspect games <span>→</span></button></article>)}</section>

        <section className="lower-grid"><article className="insight-card"><div className="card-title"><div><p className="eyebrow">EVIDENCE-BASED INSIGHT</p><h2>Pressure drops after turn 5</h2></div><span className="spark">✦</span></div><p>When your hand is at two cards or fewer on turn 5, win rate falls from <b>57%</b> to <b className="negative">31%</b>.</p><div className="bar-chart" aria-label="Win rate comparison"><div><span>Healthy hand</span><i style={{ height: "57%" }} /><b>57%</b></div><div><span>Low resources</span><i className="bar-negative" style={{ height: "31%" }} /><b>31%</b></div></div><button className="text-button">Explore the evidence <span>→</span></button></article>
          <article className="activity-card"><div className="card-title"><div><p className="eyebrow">SIMULATION ACTIVITY</p><h2>{running ? "Batch queued" : "Latest run"}</h2></div><span className={running ? "live-badge active-live" : "live-badge"}>{running ? "QUEUED" : "COMPLETE"}</span></div><div className="activity-row"><span className="activity-icon">◉</span><div><b>{running ? "Mono-Green Landfall batch" : "Standard matchup suite"}</b><small>{running ? "25 games ready for Forge" : "500 games · completed today"}</small></div><strong>{running ? "0%" : "51.8%"}</strong></div><div className="activity-row"><span className="activity-icon purple">⌁</span><div><b>Telemetry coverage</b><small>Land, spell, combat, life events</small></div><strong>96%</strong></div><button className="outline-button" onClick={() => setRunning(false)}>{running ? "Clear queue" : "View all simulations"}</button></article></section>
      </main>
    </div>
  );
}

function Metric({ label, value, suffix, delta, positive, detail }: { label: string; value: string; suffix?: string; delta?: string; positive?: boolean; detail: string }) {
  return <article className="metric-card"><p>{label}</p><div><strong>{value}</strong>{suffix && <span>{suffix}</span>}{delta && <em className={positive ? "positive" : ""}>{delta}</em>}</div><small>{detail}</small></article>;
}

export default App;
