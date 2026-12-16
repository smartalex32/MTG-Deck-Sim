// Verdigris Atlas manual Commander tabletop (Seam D + Seam E).
// Classic browser script — no ESM syntax. Local single-tab demo that resets on reload.
const VR = globalThis.DeckLabVariantRules;
const PREFERENCES_KEY = 'decklab.workspace.preferences.v1';
// Pluralize card counts ("1 card", "2 cards").
const cardRules = new Intl.PluralRules('en-US');
const cardsLabel = (n) => `${n} ${cardRules.select(n) === 'one' ? 'card' : 'cards'}`;

const visualRoot = document.createElement('div');
visualRoot.id = 'visual-tabletop';
document.body.prepend(visualRoot);

const compactQuery = window.matchMedia('(max-width:900px)');
const coarseQuery = window.matchMedia('(pointer:coarse)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion:reduce)');
const compactMode = () => compactQuery.matches;

// Relative link back to workspace Home: /tabletop/ sits one level below workspace; dev file sits two levels below.
const dashboardHref =
  location.protocol === 'file:'
    ? ''
    : /\.prototype\.html$/i.test(location.pathname)
      ? '../../#home'
      : '../#home';

function loadStoredDepth() {
  try {
    const raw = window.localStorage?.getItem(PREFERENCES_KEY);
    if (!raw) return 2;
    const parsed = JSON.parse(raw);
    return VR ? VR.normalizeDepthLevel(parsed?.depth, 2) : [1, 2, 3].includes(parsed?.depth) ? parsed.depth : 2;
  } catch {
    return 2;
  }
}

function saveStoredDepth(nextDepth) {
  const valid = VR ? VR.normalizeDepthLevel(nextDepth, 2) : [1, 2, 3].includes(nextDepth) ? nextDepth : 2;
  try {
    const existingRaw = window.localStorage?.getItem(PREFERENCES_KEY);
    const existing = existingRaw ? JSON.parse(existingRaw) : {};
    const merged = {
      depth: valid,
      density: existing && typeof existing.density === 'string' ? existing.density : 'comfort',
      role: existing && typeof existing.role === 'string' ? existing.role : 'account',
    };
    window.localStorage?.setItem(PREFERENCES_KEY, JSON.stringify(merged));
  } catch {
    // Storage may be blocked in private windows; depth remains active in memory for this session.
  }
}

let activeMode = 'board';
let depth = loadStoredDepth();
let focusSeat = 'A';
let cardOpen = false;
let previousViewer = viewer;
let libraryQuery = '';
let fanZone = 'graveyard';
let fanSeat = null;
let zonePage = null;
let zoneActionCard = null;
let counterCard = null;
let counterAnchor = { x: 20, y: 100 };
let carouselWheelDelta = 0, carouselWheelAt = 0, carouselWheelStepAt = 0;
const handBrowse = { key: '', index: 0, delta: 0, at: 0, stepAt: 0 };
let tutorDestination = 'hand';
const tutorSelection = new Set();
const counterDraft = { counterName: '+1/+1', counterCount: 1 };
const quickCounterTypes = ['+1/+1', '-1/-1', 'Loyalty'];
const actionDraft = {
  drawCount: 1,
  millCount: 1,
  tokenType: T.tokenTypes.find(t => t.name === 'Treasure')?.label || 'Treasure',
  tokenCount: 1,
  tokenName: '',
  tokenKind: 'creature',
};
const expandedPiles = new Set();
let counterHoverSlot = null, counterHoverFrame = null;
let logView = 'me';
let delegateTarget = null;
let paletteOpen = false;
let paletteQuery = '';
let paletteIndex = 0;
let mobileSheet = null; // null | 'stack' | 'card' | 'counters'
let lastActivator = null, lastModalKind = null, modalReturn = null;
let handScrollLeft = 0, chipScrollLeft = 0, lastCardClick = null;

const seatColors = ['#5fd0b1', '#84bbff', '#f1c46d', '#f08479', '#b6a0ff', '#6cc07a'];
const phaseShort = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End'];
const DELEGATION_LABELS = {
  untap_draw: 'Untap & draw steps',
  pass_priority: 'Pass priority',
  declare_attackers: 'Declare attackers',
  declare_blockers: 'Declare blockers',
  tap_permanents: 'Tap / untap permanents',
  manage_counters: 'Manage counters',
  resolve_stack: 'Resolve stack (manual)',
};

const cssValue = v => String(v).replace(/["\\]/g, '\\$&');

function describeEl(el) {
  if (!el || el === document.body || el === document.documentElement) return null;
  if (el.matches('summary')) return '.demo-settings summary';
  const identity = ['seat-chip', 'sc', 'tmode-btn', 'home-button', 'seat-home', 'kbtn'].find(name => el.classList.contains(name));
  let out = el.tagName.toLowerCase() + (identity ? '.' + identity : ''), identified = false;
  for (const a of el.attributes) {
    if (a.name === 'id' || a.name === 'name' || (a.name.startsWith('data-') && a.name !== 'data-can-drag')) {
      out += `[${a.name}="${cssValue(a.value)}"]`;
      identified = true;
    }
  }
  if (!identified && el.getAttribute('aria-label')) out += `[aria-label="${cssValue(el.getAttribute('aria-label'))}"]`;
  return out;
}

function focusDescribed(selector, root) {
  if (!selector) return false;
  let matches;
  try { matches = root.querySelectorAll(selector); } catch { return false; }
  const el = [...matches].find(candidate => candidate.getClientRects().length && !candidate.disabled && !candidate.closest('[inert]'));
  if (!el) return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

document.addEventListener('click', e => {
  const el = e.target.closest?.('button,a,summary,input,select,[role=button]');
  if (el && visualRoot.contains(el)) lastActivator = describeEl(el);
}, true);

const artKeys = {
  'Aesi, Tyrant of Gyre Strait': 'aesi',
  'Giada, Font of Hope': 'giada',
  'Krenko, Mob Boss': 'krenko',
  'Muldrotha, the Gravetide': 'muldrotha',
  'Yuriko, the Tiger’s Shadow': 'yuriko',
  "Yuriko, the Tiger's Shadow": 'yuriko',
  'Wilhelt, the Rotcleaver': 'wilhelt',
  'Forest': 'forest',
  'Island': 'island',
  'Sol Ring': 'sol-ring',
  'Llanowar Elves': 'llanowar-elves',
  'Arcane Signet': 'arcane-signet',
  'Counterspell': 'counterspell',
  'Cultivate': 'cultivate',
  'Evolving Wilds': 'evolving-wilds',
  'Elvish Mystic': 'elvish-mystic',
  'Rampant Growth': 'rampant-growth',
  'Thrasios, Triton Hero': 'thrasios',
  'Tymna the Weaver': 'tymna',
};

function artPath(v) {
  if (!v || !v.visible) return '';
  const key = v.name === 'Forest' && v.print === 'Sunlit' ? 'forest-sunlit' : artKeys[v.name];
  return key ? 'tabletop-art/' + key + '.jpg' : '';
}

function commanderArtFor(p) {
  const cmd = state.commanderCatalog.find(c => c.owner === p.id);
  const key = cmd ? artKeys[cmd.name] : null;
  return key ? 'tabletop-art/' + key + '.jpg' : '';
}

function presetVariantId() {
  return T.presets[state.preset]?.variantId || (VR ? VR.normalizePresetId(state.preset) : 'ffa');
}

function presetMeta() {
  const vid = presetVariantId();
  const base = VR ? VR.getPreset(vid) : null;
  if (vid === 'ffa') {
    const count = state.players.length;
    return {
      id: 'ffa',
      label: 'Commander FFA',
      summary: `Commander · ${count} seats FFA`,
      life: base ? base.life : 40,
      poison: base ? base.poison : 10,
      commanderDamage: base ? base.commanderDamage : 21,
      per: 'player',
      teamCount: 0,
    };
  }
  return base || {
    id: vid,
    label: T.presets[state.preset]?.name || 'Commander',
    summary: T.presets[state.preset]?.name || 'Commander',
    life: T.presets[state.preset]?.life || 40,
    poison: T.presets[state.preset]?.poison || 10,
    commanderDamage: 21,
    per: T.presets[state.preset]?.teamSize ? 'team' : 'player',
    teamCount: T.presets[state.preset]?.teamSize ? 2 : 0,
  };
}

function seatLife(p) {
  return p.team ? state.teams[p.team].life : p.life;
}

function seatPoison(p) {
  return p.team ? state.teams[p.team].poison : p.poison;
}

function seatColor(id) {
  const idx = state.players.findIndex(p => p.id === id);
  return seatColors[(idx >= 0 ? idx : 0) % seatColors.length];
}

function visualFixture() {
  state.players.forEach((p, idx) => {
    for (let i = 8; i <= 10; i++) {
      const card = state.cards.find(c => c.id === p.id + '-' + i);
      if (card) card.zone = 'hand';
    }
    for (const i of [12, 14, 16, 17]) {
      const card = state.cards.find(c => c.id === p.id + '-' + i);
      if (card) card.zone = 'battlefield';
    }
    const signet = state.cards.find(c => c.id === p.id + '-14');
    if (signet) {
      signet.name = 'Arcane Signet';
      signet.kind = 'artifact';
      delete signet.basePower;
      delete signet.baseToughness;
      delete signet.power;
      delete signet.toughness;
    }
    const gyCard = state.cards.find(c => c.id === p.id + '-11');
    if (gyCard) {
      gyCard.name = 'Cultivate';
      gyCard.kind = 'spell';
      gyCard.zone = 'graveyard';
      gyCard.zoneArrival = 1 + idx;
    }
    const exCard = state.cards.find(c => c.id === p.id + '-15');
    if (exCard) {
      exCard.name = 'Counterspell';
      exCard.kind = 'spell';
      exCard.zone = 'exile';
      exCard.zoneArrival = 10 + idx;
    }
  });
  // Showcase Ikoria keyword counters & P/T delta on Alex's battlefield creature, plus a tapped land and scoped reveal.
  const alexElves = state.cards.find(c => c.id === 'A-3');
  if (alexElves) {
    alexElves.counters['+1/+1'] = 2;
    alexElves.counters['Vigilance'] = 1;
    alexElves.counters['Trample'] = 1;
  }
  const alexForest = state.cards.find(c => c.id === 'A-1');
  if (alexForest) alexForest.tapped = true;
  const blairHandCard = state.cards.find(c => c.owner === 'B' && c.zone === 'hand');
  if (blairHandCard) blairHandCard.revealed = ['A'];
  // Populate two sample Stack annotations for immediate manual resolution exploration.
  if (!state.stack.length && state.players.length >= 2) {
    state.stack.push(
      { id: state.next++, actor: 'A', kind: 'Spell', cardName: 'Cultivate', target: 'search: 2 basic lands', text: 'Cultivate — search for 2 basic lands' },
      { id: state.next++, actor: 'B', kind: 'Spell', cardName: 'Counterspell', target: '→ targets Cultivate', text: 'Counterspell targeting Cultivate' }
    );
  }
  notice = 'Your board is home. Scout seats with A / D, Space home, T tap, ⌘K actions. Local single-tab demo — resets on reload.';
}

visualFixture();

function keywordCounterBadges(v) {
  const art = globalThis.TabletopCounterArt;
  if (!art || !v.counters) return '';
  const items = Object.entries(v.counters).filter(([name, amount]) => amount > 0 && Object.prototype.hasOwnProperty.call(art, name));
  if (!items.length) return '';
  return `<span class="kw-badges" aria-label="${esc(items.map(([n, a]) => `${n} ×${a}`).join(', '))}">${items
    .map(([name, amount]) => `<span class="kw-badge" title="${esc(name)}${amount > 1 ? ` ×${amount}` : ''}"><img src="${esc(art[name])}" alt="${esc(name)}" draggable="false"></span>`)
    .join('')}</span>`;
}

function ptBadge(v) {
  if (!v.visible || !VR) return '';
  const pt = VR.computeCardPowerToughness(v);
  if (!pt) return '';
  const cls = pt.trend === 'up' ? 'pt-up' : pt.trend === 'down' ? 'pt-down' : '';
  return `<span class="pt-badge ${cls}" title="Base ${pt.basePower}/${pt.baseToughness} → ${pt.power}/${pt.toughness}">${pt.power}/${pt.toughness}</span>`;
}

function counterMarkers(v) {
  const art = globalThis.TabletopCounterArt;
  return Object.entries(v.counters)
    .filter(([, amount]) => amount)
    .map(([name, amount]) => {
      const pt = /^([+-]?\d+)\/([+-]?\d+)$/.exec(name);
      const value = pt ? `${Number(pt[1]) * amount}/${Number(pt[2]) * amount}` : String(amount);
      const path = art && Object.prototype.hasOwnProperty.call(art, name) ? art[name] : '';
      const label = name + ' counters ×' + amount + (pt ? ' · ' + value : '');
      return `<span class="counter-marker ${pt ? 'power-counter' : path ? 'counter-with-art' : 'counter-with-name'}" style="--counter-font:${Math.min(0.09, 0.5 / value.length)}" role="img" aria-label="${esc(label)}" title="${esc(label)}">${path ? `<img src="${esc(path)}" alt="" draggable="false">` : ''}${!pt ? `<span class="counter-name">${esc(name)}</span>` : ''}<strong class="counter-value">${esc(value)}</strong></span>`;
    });
}

function clearCounterHover() {
  counterHoverSlot?.classList.remove('counter-hovered');
  counterHoverSlot = null;
  if (counterHoverFrame !== null) cancelAnimationFrame(counterHoverFrame);
  counterHoverFrame = null;
  const flyout = $('counter-flyout');
  if (flyout) {
    flyout.hidden = true;
    flyout.replaceChildren();
  }
}

function showCounterHover(v, button) {
  clearCounterHover();
  const markers = counterMarkers(v);
  if (!markers.length) return;
  const flyout = $('counter-flyout');
  if (!flyout) return;
  counterHoverSlot = button.closest('.card-slot');
  if (!counterHoverSlot) return;
  counterHoverSlot.classList.add('counter-hovered');
  const rect = button.getBoundingClientRect();
  const width = Math.min(140, Math.max(80, rect.width * 0.65));
  const sides = rect.left < width + 14 ? ['right'] : window.innerWidth - rect.right < width + 14 ? ['left'] : ['left', 'right'];
  flyout.innerHTML = sides
    .map((side, i) => `<div class="counter-flyout-side ${side}">${markers.filter((_, index) => index % sides.length === i).join('')}</div>`)
    .join('');
  flyout.hidden = false;
  const started = performance.now();
  function position() {
    if (!counterHoverSlot?.isConnected) return;
    const r = button.getBoundingClientRect();
    for (const column of flyout.children) {
      column.style.width = width + 'px';
      column.style.left = (column.classList.contains('left') ? r.left - width - 8 : r.right + 8) + 'px';
      column.style.top = Math.max(8, Math.min(window.innerHeight - column.offsetHeight - 8, r.top + r.height * 0.4 - column.offsetHeight / 2)) + 'px';
    }
    if (performance.now() - started < 250) counterHoverFrame = requestAnimationFrame(position);
    else counterHoverFrame = null;
  }
  position();
}

function isCardRevealedToViewer(c) {
  if (!c.revealed || !c.revealed.length) return false;
  if (c.revealed.includes('all')) return true;
  return T.active(state, viewer) && c.revealed.includes(viewer);
}

function visualCard(c, extra = '') {
  const v = T.viewCard(state, viewer, c);
  const path = artPath(v);
  const markers = counterMarkers(v);
  const kwHtml = v.visible ? keywordCounterBadges(v) : '';
  const ptHtml = ptBadge(v);
  const revealedMarker = c.zone === 'hand' && c.owner !== viewer && isCardRevealedToViewer(c);
  const ownerBadge =
    c.owner !== c.controller
      ? `<span class="owner-badge is-foreign">Owner ${c.owner} → ${c.controller}</span>`
      : T.player(state, c.controller)?.team
        ? `<span class="owner-badge">${c.controller} · ${esc(T.player(state, c.controller).name)}</span>`
        : '';
  const canDrag = T.allowed(state, viewer, c) && (c.zone !== 'hand' || c.owner === viewer);
  return `<span class="card-slot ${c.tapped ? 'tapped-slot' : ''}"><button class="vcard ${v.visible ? 'face' : 'cardback'} ${c.tapped ? 'is-tapped' : ''} ${selected === c.id ? 'is-selected' : ''} ${c.phased ? 'is-phased' : ''} ${c.commander ? 'is-commander' : ''} ${extra}" data-v="card" data-id="${c.id}" data-can-drag="${canDrag}" draggable="false" aria-label="${esc(v.visible ? v.name : 'Face-down card')} · ${esc(c.zone)} · ${c.controller}${c.tapped ? ' · tapped' : ''}" style="--tilt:0deg">
    ${path ? `<img src="${path}" alt="${esc(v.name)}" draggable="false">` : v.visible ? `<span class="fallback-art">✧</span><strong>${esc(v.name)}</strong>` : '<span class="back-glyph">✦</span><span class="back-word">DECKLAB</span>'}
    ${v.visible ? `<span class="card-caption">${esc(v.name)}</span>` : ''}
    ${kwHtml}
    ${ptHtml || (v.token && v.power !== undefined && v.power !== null ? `<span class="token-stats">${esc(v.power)}/${esc(v.toughness)}</span>` : '')}
    ${v.damage ? `<span class="v-damage">${v.damage} dmg</span>` : ''}
    ${revealedMarker ? `<span class="revealed-badge">Revealed</span>` : ''}
    ${c.tapped ? '<span class="tap-badge" title="Tapped">↷</span>' : ''}
    ${c.attack ? `<span class="atk-badge" title="Attacking ${esc(c.attack)}">⚔ ATK</span>` : ''}
    ${ownerBadge}
  </button>${markers.length ? `<span class="card-counters" style="--counter-columns:${Math.min(3, markers.length)}">${markers.join('')}</span>` : ''}${canDrag ? `<button class="card-counter-trigger" data-v="counter-picker" data-id="${c.id}" aria-label="Counters for ${esc(v.name)}" title="Add or remove counters">⊕</button>` : ''}</span>`;
}

function relation(p) {
  const me = T.player(state, viewer);
  if (p.id === viewer) return 'Your seat';
  if (me?.team && me.team === p.team) return 'Teammate';
  if (state.preset === 'pinnacle' && me) {
    return state.originalOpponents[me.id]?.includes(p.id) ? 'Opponent' : 'Neighbor';
  }
  return me ? 'Opponent' : 'Player';
}

function boardMembers(p, combined = false) {
  return combined && p.team ? state.players.filter(x => x.team === p.team) : [p];
}

function pileView(group) {
  const expanded = expandedPiles.has(group.key);
  const cards = expanded ? [group.cards[0]] : group.cards;
  if (group.cards.length === 1) return visualCard(cards[0]);
  const tappedLabel = cards[0].tapped ? ' · tapped' : '';
  return `<div class="land-stack ${expanded ? 'expanded' : ''} ${cards[0].tapped ? 'tapped-stack' : ''}" style="--stack-depth:${Math.min(cards.length - 1, 4)}" aria-label="${group.cards.length} ${esc(cards[0].name)} cards${tappedLabel}"><div class="land-layers">${cards.map((c, i) => `<div class="land-layer" style="--layer:${Math.min(i, 4)}">${visualCard(c)}</div>`).join('')}</div><button class="land-stack-toggle" data-v="land-stack" data-group="${esc(group.key)}" aria-label="${expanded ? 'Collapse' : 'Expand'} ${group.cards.length} ${esc(cards[0].name)} cards">×${group.cards.length}${cards[0].tapped ? ' ↷' : ''} ${expanded ? '−' : '↔'}</button></div>`;
}

function laneGrid(cards, lane, p, combined) {
  const piles = T.boardLayout(state, viewer, cards, lane);
  const cells = new Map(piles.map(g => [g.slot, g]));
  for (const group of piles) {
    if (expandedPiles.has(group.key)) {
      for (const c of group.cards.slice(1)) {
        let slot = 0;
        while (cells.has(slot)) slot++;
        cells.set(slot, { key: c.id, cards: [c], slot });
      }
    }
  }
  const count = Math.max(2, ...[...cells.keys()].map(i => i + 2));
  const attrs = `data-drop="battlefield" data-lane="${lane}" data-owner="${p.id}" ${combined ? `data-team="${p.team}"` : ''}`;
  let landTelemetry = '';
  if (lane === 'lands') {
    const lands = cards.filter(c => T.battleLane(c) === 'lands');
    const untappedLands = lands.filter(c => !c.tapped).length;
    const tappedLands = lands.length - untappedLands;
    const rocks = cards.filter(c => c.kind === 'artifact' && !c.tapped).length;
    landTelemetry = `<div class="land-bar-meta"><span>Land Bar · ${untappedLands} untapped${tappedLands ? ` · ${tappedLands} tapped` : ''}</span><span class="d3 mono">rocks: ${rocks} · rev ${state.gameRevision}</span></div>`;
  }
  return `<div class="${lane === 'main' ? 'battle-grid-zone' : 'land-bar'}" ${attrs} role="group" aria-label="${esc(combined ? p.team : p.name)} ${lane === 'main' ? 'battlefield grid' : 'Land Bar'}">${landTelemetry}<div class="card-grid ${lane === 'lands' ? 'land-grid' : ''}">${Array.from({ length: count }, (_, slot) => {
    const group = cells.get(slot);
    return `<div class="grid-cell ${group ? 'occupied' : 'vacant'}" ${attrs} data-slot="${slot}" ${group ? `data-stack="${group.cards[0].id}"` : ''}>${group ? pileView(group) : '<span class="grid-plus" aria-hidden="true">+</span>'}</div>`;
  }).join('')}</div></div>`;
}

function zonePile(p, zone, label) {
  const cards = T.zoneCards(state, p.id, zone);
  const top = cards.at(-1);
  const v = top && T.viewCard(state, viewer, top);
  const image = v && artPath(v);
  const isOwnLibrary = zone === 'library' && p.id === viewer && T.active(state, viewer);
  const interactive = zone !== 'library' || isOwnLibrary;
  const tag = interactive ? 'button' : 'div';
  const actionAttr = zone === 'library'
    ? (isOwnLibrary ? 'data-v="open-tutor"' : `role="img" title="${p.id !== viewer && T.handAccess(state, viewer, p.id) ? 'Teammate library is private' : 'Library count is public; cards are hidden'}"`)
    : `data-v="open-fan" data-seat="${p.id}" data-zone="${zone}"`;
  return `<${tag} class="zone-pile ${zone}" ${actionAttr} data-drop="${zone}" data-owner="${p.id}" aria-label="${esc(p.name)} ${label}, ${cardsLabel(cards.length)}">
    <span class="pile-face ${zone === 'library' ? 'pattern' : ''}" aria-hidden="true">${image ? `<img class="pile-image" src="${image}" alt="${esc(v.name)}" draggable="false">` : zone === 'library' ? '✦' : zone === 'graveyard' ? '◇' : '⊘'}</span><span class="pile-count tnum">${cards.length}</span><span>${label}</span></${tag}>`;
}

function contextualActionBar(p) {
  const own = p.id === viewer;
  const c = state.cards.find(x => x.id === selected);
  const can = c && T.allowed(state, viewer, c);
  if (!own && (!c || !can)) {
    const teammate = T.handAccess(state, viewer, p.id);
    return `<div class="abar"><span class="abar-scout">👁 Scouting ${esc(p.name)} — public information only${teammate ? ' · visible teammate hand' : ''}</span></div>`;
  }
  if (!c) {
    return `<div class="abar"><span class="abar-hint">Select a card · <kbd>T</kbd> tap · drag to snap or stack</span></div>`;
  }
  const v = T.viewCard(state, viewer, c);
  const hasStats = VR && VR.computeCardPowerToughness(v);
  return `<div class="abar"><b class="abar-name">${esc(v.name)}</b>${c.zone === 'hand' ? `<button type="button" class="btn-primary" data-v="quick-move" data-zone="battlefield" ${!can ? 'disabled' : ''}>Play</button>` : `<button type="button" data-do="card-tap" ${!can ? 'disabled' : ''}>${c.tapped ? 'Untap' : 'Tap'} <kbd>T</kbd></button>`}${hasStats && c.zone === 'battlefield' ? `<button type="button" data-v="quick-counter" data-name="+1/+1" data-amount="1" ${!can ? 'disabled' : ''}>+1/+1</button><button type="button" data-v="quick-counter" data-name="-1/-1" data-amount="1" ${!can ? 'disabled' : ''}>−1/−1</button>` : ''}<button type="button" data-v="counter-picker" data-id="${c.id}" ${!can ? 'disabled' : ''}>Counters</button><button type="button" data-v="reveal-all" data-id="${c.id}" ${!can ? 'disabled' : ''}>Reveal</button><button type="button" data-v="inspect-selected">Inspect ↗</button></div>`;
}

function battlefield(p, compact = false, combined = false) {
  const members = boardMembers(p, combined);
  const ids = members.map(x => x.id);
  const permanents = state.cards.filter(c => c.zone === 'battlefield' && ids.includes(c.controller));
  const cmd = state.cards.filter(c => ids.includes(c.owner) && c.zone === 'command');
  const own = p.id === viewer;
  const teammate = !own && T.handAccess(state, viewer, p.id);
  const title = combined
    ? `${esc(p.team)} team · ${members.map(x => esc(x.name)).join(' / ')}`
    : own
      ? 'Your battlefield'
      : `Scouting ${esc(p.name)} — public information only${teammate ? ' · visible teammate hand (library private)' : ''}`;
  return `<section class="battle-surface ${compact ? 'compact' : ''} ${combined ? 'team-surface' : ''} ${!own && !combined ? 'is-scouting-surface' : ''}" style="--seat-hue:${state.players.indexOf(p) * 51 + 145}" aria-label="${esc(combined ? p.team : p.name)} battlefield">
    <div class="surface-etch" aria-hidden="true">✧</div>
    <div class="surface-top"><div class="surface-title"><strong>${title}</strong><span class="surface-meta">${permanents.length} permanents${combined ? ' · attacked as a group' : ''}</span></div>${!combined ? contextualActionBar(p) : ''}</div>
    <div class="battle-lanes">${laneGrid(permanents, 'main', p, combined)}${laneGrid(permanents, 'lands', p, combined)}</div>
    <div class="right-zones"><div class="command-spine" data-drop="command" data-owner="${p.id}"><div class="zone-label">Command <span>${cmd.length}</span></div>${cmd.map(c => `<div>${visualCard(c)}<span class="tax-label">${c.owner} · tax +${(state.casts[c.id] || 0) * 2}</span></div>`).join('') || '<span class="empty-lane">Commander in play</span>'}</div>
    <div class="zone-spine">${members.length > 1 ? `<label>Personal zones<select data-v="personal-zone-seat">${members.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}${zonePile(p, 'library', 'Library')}${zonePile(p, 'graveyard', 'Graveyard')}${zonePile(p, 'exile', 'Exile')}</div></div>
  </section>`;
}

function handView(p) {
  const cards = T.handCards(state, p.id);
  const own = p.id === viewer && T.active(state, viewer);
  const teammate = !own && T.handAccess(state, viewer, p.id);
  const revealedToMe = cards.filter(c => isCardRevealedToViewer(c)).length;
  const known = cards.filter(c => T.canSee(state, viewer, c)).length;
  const hiddenCount = cards.length - known;
  let subtitle = '';
  if (own) {
    subtitle = `${cardsLabel(cards.length)}<span class="hint-fine"> · Drag to reorder or play</span><span class="hint-touch"> · Tap a card for actions</span>`;
  } else if (teammate) {
    subtitle = `<span class="cv-text">visible teammate hand</span> · ${cardsLabel(cards.length)} · library stays private`;
  } else {
    subtitle = `${cardsLabel(cards.length)} · ${revealedToMe ? `${revealedToMe} revealed · ` : ''}${hiddenCount} hidden`;
  }
  return `<section class="hand-dock home-hand" data-drop="hand" data-owner="${p.id}" aria-label="${esc(p.name)} hand"><div class="hand-label"><strong>${own ? 'Your hand' : esc(p.name) + '’s hand'}</strong><span>${subtitle}</span><span class="hand-browse-hint" hidden>Scroll to browse</span><span class="hand-nav" hidden><button type="button" data-v="hand-prev" aria-label="Scroll hand left">‹</button><button type="button" data-v="hand-next" aria-label="Scroll hand right">›</button></span></div><div class="hand-fan">${cards.map((c, i) => `<div class="hand-slot" data-hand-card="${c.id}" style="--fan:${Math.max(cards.length > 10 ? -8 : -12, Math.min(cards.length > 10 ? 8 : 12, (i - (cards.length - 1) / 2) * 3))}deg;--lift:${Math.min(cards.length > 10 ? 6 : 20, Math.abs(i - (cards.length - 1) / 2) * 3)}px">${visualCard(c)}</div>`).join('') || '<span class="empty-lane">No cards in hand</span>'}</div></section>`;
}

const customToken = value => /^custom(?:…|\.\.\.)?$/i.test(value.trim());
function selectedToken(value) {
  const query = value.trim().toLowerCase();
  const exact = T.tokenTypes.find(t => (t.label || t.name).toLowerCase() === query);
  if (exact) return exact;
  const named = T.tokenTypes.filter(t => t.name.toLowerCase() === query);
  return named.length === 1 ? named[0] : null;
}

function catalogLists() {
  return `<datalist id="token-types">${T.tokenTypes.map(t => `<option value="${esc(t.label || t.name)}"></option>`).join('')}<option value="Custom…"></option></datalist><datalist id="counter-types">${T.counterTypes.map(name => `<option value="${esc(name)}"></option>`).join('')}</datalist>`;
}

function actionDock() {
  const active = T.active(state, viewer);
  return `<section class="action-dock" aria-label="Your actions"><div class="action-heading">Your actions <span>${esc(T.player(state, viewer)?.name || 'Read-only spectator')}</span></div><fieldset ${active ? '' : 'disabled'}>
  <form class="action-line" data-action="draw"><button type="button" data-do="draw">Draw 1</button><input name="drawCount" type="number" aria-label="Draw quantity" min="1" max="500" required value="${actionDraft.drawCount}"><button type="submit">Draw X</button></form>
  <form class="action-line" data-action="mill"><button type="button" data-do="mill">Mill 1</button><input name="millCount" type="number" aria-label="Mill quantity" min="1" max="500" required value="${actionDraft.millCount}"><button type="submit">Mill X</button></form>
  <div class="action-pair"><button type="button" data-v="untap-all">Untap all</button><button type="button" data-do="roll">D20</button></div>
  <form class="token-form" data-action="token"><div class="token-line"><input id="token-type" name="tokenType" list="token-types" aria-label="Token type" placeholder="Find a token…" autocomplete="off" required value="${esc(actionDraft.tokenType)}" title="${esc(actionDraft.tokenType)}"><input name="tokenCount" type="number" aria-label="Token quantity" min="1" max="100" required value="${actionDraft.tokenCount}"><button type="submit">Token</button></div><div id="custom-token-fields" class="custom-token-fields" ${customToken(actionDraft.tokenType) ? '' : 'hidden'}><input name="tokenName" aria-label="Custom token name" placeholder="Token name" maxlength="80" value="${esc(actionDraft.tokenName)}"><select name="tokenKind" aria-label="Custom token kind">${['creature', 'artifact', 'enchantment', 'land', 'planeswalker'].map(k => `<option ${actionDraft.tokenKind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div></form>
  </fieldset><div class="action-footer"><button type="button" data-do="shuffle" ${active ? '' : 'disabled'}>Shuffle</button><button type="button" data-v="undo" ${$('undo').disabled ? 'disabled' : ''}>Undo</button><button type="button" data-v="tools">Tools ⋯</button></div></section>`;
}

// ---- Specialized Mode Renderers ----

function renderTeamMode() {
  const meta = presetMeta();
  const active = T.active(state, viewer);
  const teams = Object.entries(state.teams);
  return `<section class="mode-panel mode-team" aria-label="Team Battlefield">
    <div class="mode-head">
      <div><h2>Team Battlefield · ${esc(meta.label)}</h2><p>Attacks and defense concern each team as a group. Every card retains its individual owner and controller.</p></div>
      <span class="pill pill-manual">Poison threshold ${meta.poison} / team</span>
    </div>
    <div class="team-boards-grid">
      ${teams.map(([teamName, totals]) => {
        const members = state.players.filter(x => x.team === teamName);
        const memberIds = members.map(x => x.id);
        const permanents = state.cards.filter(c => c.zone === 'battlefield' && memberIds.includes(c.controller));
        const isCurrentTeam = state.turn === teamName;
        const rep = members.find(x => x.id === viewer) || members[0];
        const poisonSev = VR ? VR.getDamageSeverity(totals.poison, meta.poison) : 'normal';
        return `<div class="team-board-card ${isCurrentTeam ? 'is-attacking' : ''}">
          <div class="team-board-head">
            <div>
              <strong>Team ${esc(teamName)}</strong>
              <span class="team-members">${members.map(m => `${esc(m.name)}${m.id === viewer ? ' (You)' : ''}${m.status !== 'active' ? ` · ${m.status}` : !m.connected ? ' · disconnected' : ''}`).join(' + ')}</span>
            </div>
            <div class="team-totals">
              <span class="team-role-pill ${isCurrentTeam ? 'is-turn' : ''}">${isCurrentTeam ? (state.phase === 4 ? 'Attacking' : 'Active turn') : (state.phase === 4 ? 'Defending' : 'Waiting')}</span>
              ${totals.poison > 0 ? `<span class="poison-pill sev-${poisonSev}">☠ ${totals.poison}/${meta.poison}</span>` : `<span class="poison-pill d3">☠ 0/${meta.poison}</span>`}
              <div class="mini-life-ctl">
                <button type="button" data-v="life-direct" data-seat="${rep.id}" data-amount="-1" aria-label="Decrease Team ${esc(teamName)} life" ${!active ? 'disabled' : ''}>−</button>
                <strong class="tnum">${totals.life}</strong>
                <button type="button" data-v="life-direct" data-seat="${rep.id}" data-amount="1" aria-label="Increase Team ${esc(teamName)} life" ${!active ? 'disabled' : ''}>+</button>
              </div>
            </div>
          </div>
          <div class="team-permanents-list">
            ${permanents.length ? permanents.map(c => {
              const owner = T.player(state, c.owner);
              const ctrl = T.player(state, c.controller);
              const badge = `<span class="team-owner-strip"><i style="background:${seatColor(c.owner)}" title="Owner: ${esc(owner?.name || c.owner)}">${esc(owner?.name?.[0] || c.owner)}</i>${c.controller !== c.owner ? `<i class="is-ctl" style="background:${seatColor(c.controller)}" title="Controller: ${esc(ctrl?.name || c.controller)}">ctl ${esc(ctrl?.name?.[0] || c.controller)}</i>` : ''}</span>`;
              return `<div class="team-card-wrap">${visualCard(c)}${badge}</div>`;
            }).join('') : '<span class="empty-lane">No permanents on this team battlefield.</span>'}
          </div>
        </div>`;
      }).join('')}
    </div>
    <div class="mode-callout callout-info">
      <strong>Shared board ≠ shared control:</strong> Sharing the Team battlefield does not allow using a teammate’s mana or activating their permanents without Delegated control.
      <button type="button" class="inline-btn" data-v="mode" data-mode="elim">Manage Delegated control →</button>
    </div>
  </section>`;
}

function renderPinnacleMode() {
  const seatIds = state.originalSeatIds || state.players.map(p => p.id);
  const evalResult = T.pinnacleEvaluation(state);
  const subjectId = seatIds.includes(focusSeat) ? focusSeat : seatIds[0];
  const subject = T.player(state, subjectId);
  const seatEval = evalResult?.perSeat?.[subjectId];
  const rel = VR ? VR.getPinnacleRelationships(seatIds, subjectId) : { neighbors: [], opponents: [] };
  const cx = 210, cy = 188, radius = 136;
  const pts = seatIds.map((id, i) => {
    const angle = Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return { id, x: Math.round(cx + radius * Math.cos(angle)), y: Math.round(cy + radius * Math.sin(angle)) };
  });
  const ptById = Object.fromEntries(pts.map(pt => [pt.id, pt]));
  const subjectPt = ptById[subjectId];

  const pentagramLines = pts.map((pt, i) => {
    const target = pts[(i + 2) % 5];
    return `<line x1="${pt.x}" y1="${pt.y}" x2="${target.x}" y2="${target.y}" stroke="#b6a0ff" stroke-width="1.2" opacity="0.32" />`;
  }).join('');

  const neighborLines = rel.neighbors.map(nid => {
    const np = ptById[nid];
    return `<line x1="${subjectPt.x}" y1="${subjectPt.y}" x2="${np.x}" y2="${np.y}" stroke="#958f84" stroke-width="2" stroke-dasharray="5 5" />`;
  }).join('');

  const opponentLines = rel.opponents.map(oid => {
    const op = ptById[oid];
    return `<line x1="${subjectPt.x}" y1="${subjectPt.y}" x2="${op.x}" y2="${op.y}" stroke="#f08479" stroke-width="3" />`;
  }).join('');

  const nodes = pts.map((pt, idx) => {
    const pl = T.player(state, pt.id);
    const isSubj = pt.id === subjectId;
    const isOpp = rel.opponents.includes(pt.id);
    const isElim = pl.status !== 'active';
    const roleLabel = isSubj ? (pt.id === viewer ? 'YOU' : 'FOCUS') : isOpp ? 'OPPONENT' : 'NEIGHBOR';
    const stroke = isSubj ? '#5fd0b1' : isOpp ? '#f08479' : '#958f84';
    const art = commanderArtFor(pl);
    const labelY = pt.y > cy ? pt.y + 48 : pt.y - 44;
    const roleY = pt.y > cy ? pt.y + 62 : pt.y - 57;
    return `<g class="pin-node" data-v="visit" data-seat="${pt.id}" role="button" tabindex="0" aria-label="Focus ${esc(pl.name)} (${roleLabel}${isElim ? ', eliminated' : ''})">
      <circle cx="${pt.x}" cy="${pt.y}" r="34" fill="#10141b" stroke="${stroke}" stroke-width="3" />
      ${art ? `<clipPath id="pin-clip-${idx}"><circle cx="${pt.x}" cy="${pt.y}" r="29" /></clipPath><image href="${art}" x="${pt.x - 29}" y="${pt.y - 29}" width="58" height="58" preserveAspectRatio="xMidYMid slice" clip-path="url(#pin-clip-${idx})" opacity="${isElim ? '0.25' : '1'}" />` : ''}
      ${isElim ? `<path d="M${pt.x - 14} ${pt.y - 14}l28 28M${pt.x + 14} ${pt.y - 14}l-28 28" stroke="#f08479" stroke-width="3.5" stroke-linecap="round" />` : ''}
      <text x="${pt.x}" y="${labelY}" text-anchor="middle" font-size="12" font-weight="700" fill="#ede6d8">${esc(pl.name)} · ♥ ${pl.life}${pl.poison > 0 ? ` · ☠${pl.poison}` : ''}</text>
      <text x="${pt.x}" y="${roleY}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${stroke}" font-family="ui-monospace, monospace">${roleLabel}${isElim ? ' · ELIMINATED' : ''}</text>
    </g>`;
  }).join('');

  const elimCount = seatEval ? seatEval.eliminatedOpponentCount : 0;
  const activeOpponents = rel.opponents.map(id => T.player(state, id)).filter(x => x && x.status === 'active');
  const otherActive = state.players.filter(x => x.id !== subjectId && x.status === 'active' && !rel.opponents.includes(x.id));
  const winners = evalResult ? evalResult.winners : [];
  const outcome = evalResult ? evalResult.outcome : 'none';

  let outcomeBanner = '';
  if (state.result) {
    outcomeBanner = `<div class="callout-ok"><strong>Recorded table result:</strong> ${esc(state.result)}</div>`;
  } else if (outcome === 'draw') {
    const namesStr = winners.map(id => T.player(state, id)?.name || id).join(' & ');
    outcomeBanner = `<div class="callout-warn"><strong>Simultaneous qualification (${esc(namesStr)}) — Draw.</strong> Confirm manually; DeckLab never ends a game automatically. <button type="button" class="inline-btn" data-do="result" ${!T.active(state, viewer) ? 'disabled' : ''}>Confirm draw</button></div>`;
  } else if (outcome === 'win') {
    const wName = T.player(state, winners[0])?.name || winners[0];
    outcomeBanner = `<div class="callout-ok"><strong>${winners[0] === viewer ? 'You qualify to win.' : `${esc(wName)} qualifies to win.`}</strong> Confirm manually; if multiple active players qualify simultaneously, the game is a draw. <button type="button" class="inline-btn" data-do="result" ${!T.active(state, viewer) ? 'disabled' : ''}>Record agreed result</button></div>`;
  } else {
    outcomeBanner = `<div class="callout-muted">Not yet qualified (${elimCount}/2 Opponents eliminated). Elimination by any cause counts; confirm outcomes manually.</div>`;
  }

  return `<section class="mode-panel mode-pinnacle" aria-label="Pinnacle Ring">
    <div class="pin-layout">
      <div class="pin-diagram">
        <svg class="pin-svg" viewBox="0 0 420 385" aria-label="Five-seat Pinnacle ring diagram">
          <g class="d3">${pentagramLines}</g>
          ${neighborLines}
          ${opponentLines}
          ${nodes}
        </svg>
        <div class="pin-legend">
          <span><i class="leg-dot leg-self"></i>Focused (${esc(subject.name)})</span>
          <span><i class="leg-dot leg-opp"></i>Fixed Opponents</span>
          <span><i class="leg-dot leg-nbr"></i>Neighbors</span>
        </div>
      </div>
      <div class="pin-details">
        <div class="eyebrow">Pinnacle · 5 fixed seats · 40 life</div>
        <h2>Qualification check · ${esc(subject.name)}</h2>
        <div class="pin-card">
          <div class="pin-card-head"><strong>Fixed Opponents</strong><span class="tnum ${elimCount === 2 ? 'cv-text' : 'cl-text'}">${elimCount}/2 Opponents eliminated</span></div>
          ${rel.opponents.map(oid => {
            const op = T.player(state, oid);
            return `<div class="pin-row"><span>${esc(op.name)} <small>(${oid})</small></span><span class="status-tag ${op.status !== 'active' ? 'is-elim' : 'is-active'}">${op.status !== 'active' ? '✕ eliminated' : '● active'}</span></div>`;
          }).join('')}
          <div class="pin-subhead">Fixed Neighbors (not required for qualification)</div>
          ${rel.neighbors.map(nid => {
            const nb = T.player(state, nid);
            return `<div class="pin-row is-muted"><span>${esc(nb.name)} <small>(${nid})</small></span><span class="status-tag ${nb.status !== 'active' ? 'is-elim' : ''}">${nb.status !== 'active' ? '✕ eliminated' : '● active'}</span></div>`;
          }).join('')}
        </div>
        ${outcomeBanner}
        <p class="mode-note">Your two Opponents are fixed by the original seating and stay your Opponents after any elimination. Elimination by any cause counts. If multiple active players qualify simultaneously, the game is a draw.</p>
        <div class="pin-demo-box">
          <div class="eyebrow">Local demo controls</div>
          <div class="pin-demo-actions">
            ${activeOpponents.map(op => `<button type="button" data-v="pin-elim" data-seat="${op.id}">Demo: mark ${esc(op.name)} eliminated</button>`).join('')}
            ${otherActive.slice(0, 1).map(nb => `<button type="button" data-v="pin-elim" data-seat="${nb.id}">Demo: mark ${esc(nb.name)} eliminated</button>`).join('')}
            <button type="button" class="btn-ghost" data-v="pin-reset">Reset</button>
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

function stackItemsList() {
  const entries = [...state.stack].reverse().map(entry => ({
    kind: 'entry',
    id: entry.id,
    actor: entry.actor,
    actorName: T.player(state, entry.actor)?.name || entry.actor,
    itemKind: entry.kind || 'Spell',
    title: entry.cardName || entry.text,
    text: entry.text,
    target: entry.target || '',
    art: entry.cardName && artKeys[entry.cardName] ? 'tabletop-art/' + artKeys[entry.cardName] + '.jpg' : '',
  }));
  const cards = [...state.cards.filter(c => c.zone === 'stack')].reverse().map(c => {
    const v = T.viewCard(state, viewer, c);
    return {
      kind: 'card',
      id: c.id,
      actor: c.controller,
      actorName: T.player(state, c.controller)?.name || c.controller,
      itemKind: c.commander ? 'Commander spell' : 'Spell',
      title: v.name,
      text: v.note || `${v.name} (cast from ${c.commander ? 'command zone' : 'hand'})`,
      target: c.attack ? `→ ${c.attack}` : '',
      art: artPath(v),
    };
  });
  return [...entries, ...cards];
}

function renderStackMode() {
  const items = stackItemsList();
  const active = T.active(state, viewer);
  const priorityPlayer = T.player(state, state.priority || state.turn) || state.players[0];
  return `<section class="mode-panel mode-stack" aria-label="The Stack">
    <div class="mode-head">
      <div><h2>The Stack</h2><p>Top resolves first · Manual resolution · Priority: <strong>${esc(priorityPlayer?.name || '—')}</strong></p></div>
      <div class="mode-actions">
        <button type="button" data-v="pass-priority" ${!active ? 'disabled' : ''}>Pass priority</button>
        <button type="button" class="btn-primary" data-v="resolve-top" ${!active || !items.length ? 'disabled' : ''}>Resolve top (manual)</button>
      </div>
    </div>
    <div class="stack-list">
      ${items.length ? items.map((item, idx) => `<div class="stack-row ${idx === 0 ? 'is-top' : ''}">
        <span class="stack-ord tnum">${idx + 1}</span>
        ${item.art ? `<img class="stack-thumb" src="${item.art}" alt="">` : `<span class="stack-thumb-fallback">✦</span>`}
        <div class="stack-info">
          <strong>${esc(item.title)}</strong>
          ${item.text !== item.title ? `<div class="stack-desc">${esc(item.text)}</div>` : ''}
          <div class="stack-tags">
            <span class="tag tag-kind">${esc(item.itemKind)}</span>
            <span class="tag">controller · ${esc(item.actorName)}</span>
            ${item.target ? `<span class="tag tag-target">${esc(item.target)}</span>` : ''}
          </div>
        </div>
        <div class="stack-row-end">
          <span class="stack-state ${idx === 0 ? 'is-next' : ''}">${idx === 0 ? 'resolves next' : 'waiting'}</span>
          ${item.kind === 'entry' ? `<button type="button" class="btn-sm" data-v="resolve-stack" data-entry="${item.id}" ${!active ? 'disabled' : ''}>Resolve</button>` : `<button type="button" class="btn-sm" data-v="card" data-id="${item.id}">Inspect</button>`}
        </div>
      </div>`).join('') : '<div class="empty-box">The Stack is empty. Add a spell, triggered ability, or activated ability below.</div>'}
    </div>
    <form data-action="stack-note" class="stack-add-form">
      <select name="stackKind" aria-label="Stack item kind" ${!active ? 'disabled' : ''}>
        <option value="Spell">Spell</option>
        <option value="Triggered ability">Triggered ability</option>
        <option value="Activated ability">Activated ability</option>
      </select>
      <input name="stackNote" aria-label="Spell or ability text" placeholder="Spell, ability, or modes…" required maxlength="400" ${!active ? 'disabled' : ''}>
      <input name="stackTarget" aria-label="Targets annotation" placeholder="Targets (optional)…" maxlength="200" ${!active ? 'disabled' : ''}>
      <button type="submit" ${!active ? 'disabled' : ''}>Add to Stack</button>
    </form>
    <p class="mode-note">Resolving pops the top item and logs it. You apply its effects manually with table controls — DeckLab never decides legality or rules outcomes.</p>
  </section>`;
}

function tutorLibraryCards() {
  const me = T.player(state, viewer);
  if (!me || !T.active(state, viewer) || !state.looks.includes(viewer)) return [];
  const q = libraryQuery.trim().toLowerCase();
  return T.zoneCards(state, viewer, 'library')
    .filter(c => !q || c.name.toLowerCase().includes(q) || c.print.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name) || a.print.localeCompare(b.print) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

function renderTutorListHtml(cards) {
  if (!cards.length) return '<div class="empty-box">No cards in your library match that search.</div>';
  let currentLetter = '';
  let html = '';
  for (const c of cards) {
    const letter = c.name[0].toUpperCase();
    if (letter !== currentLetter) {
      currentLetter = letter;
      html += `<div class="tutor-letter">${esc(letter)}</div>`;
    }
    const art = artPath({ ...c, visible: true });
    const checked = tutorSelection.has(c.id);
    html += `<div class="tutor-row ${checked ? 'is-chosen' : ''}">
      <label class="tutor-check"><input type="checkbox" data-tutor-card="${c.id}" ${checked ? 'checked' : ''} aria-label="Select ${esc(c.name)}"></label>
      ${art ? `<img class="tutor-thumb" src="${art}" alt="">` : '<span class="tutor-thumb-fallback">✦</span>'}
      <span class="tutor-name">${esc(c.name)} <small>${esc(c.print)}</small></span>
      <button type="button" class="btn-sm" data-v="tutor-quick" data-id="${c.id}">To ${esc(tutorDestination)}</button>
    </div>`;
  }
  return html;
}

function renderTutorMode() {
  const me = T.player(state, viewer);
  const active = T.active(state, viewer);
  if (!active || !me) {
    return `<section class="mode-panel mode-tutor" aria-label="Private Tutor">
      <div class="mode-head"><div><h2>Private Tutor</h2><p>Library search is private to active players.</p></div></div>
      <div class="empty-box">Private Tutor is unavailable for spectators or eliminated seats. Libraries remain hidden.</div>
    </section>`;
  }
  const allLib = T.zoneCards(state, viewer, 'library');
  const shown = tutorLibraryCards();
  return `<section class="mode-panel mode-tutor" aria-label="Private Tutor">
    <div class="callout-sky">
      <strong>Public notice on the table:</strong> “${esc(me.name)} is viewing their library” — card identities stay private to you.
    </div>
    <div class="tutor-controls">
      <input id="library-query" type="search" aria-label="Search your library alphabetically" placeholder="Search your library (alphabetical)…" value="${esc(libraryQuery)}" autocomplete="off">
      <span class="tutor-count tnum" id="tutor-count">${shown.length} shown · ${allLib.length} in library</span>
      <select id="tutor-destination" aria-label="Destination zone">
        ${[['hand', 'Hand'], ['battlefield', 'Battlefield'], ['graveyard', 'Graveyard'], ['exile', 'Exile'], ['top', 'Library top'], ['bottom', 'Library bottom']]
          .map(([val, lbl]) => `<option value="${val}" ${tutorDestination === val ? 'selected' : ''}>${lbl}</option>`).join('')}
      </select>
      <button type="button" id="tutor-move" data-v="tutor-move" ${tutorSelection.size ? '' : 'disabled'}>Move selected (<span id="tutor-selected">${tutorSelection.size}</span>)</button>
    </div>
    <div class="tutor-alpha-list" id="tutor-list">${renderTutorListHtml(shown)}</div>
    <div class="callout-warn tutor-shuffle-bar">
      <span>↻ Reminder: shuffle your library when you finish searching.</span>
      <button type="button" class="btn-primary" data-v="tutor-shuffle-close">Shuffle &amp; close</button>
    </div>
  </section>`;
}

function renderFanMode() {
  const targetSeatId = fanSeat && T.player(state, fanSeat) ? fanSeat : focusSeat;
  const p = T.player(state, targetSeatId) || state.players[0];
  const gyCards = T.zoneCards(state, p.id, 'graveyard');
  const exCards = T.zoneCards(state, p.id, 'exile');
  const cards = fanZone === 'exile' ? exCards : gyCards;
  const oppositeZone = fanZone === 'exile' ? 'graveyard' : 'exile';
  const oppositeLabel = fanZone === 'exile' ? 'To graveyard' : 'To exile';
  const selectedFanCard = cards.find(c => c.id === zoneActionCard) || cards[zonePage ?? Math.max(0, cards.length - 1)] || null;
  const canMove = selectedFanCard && T.zoneMoveAllowed(state, viewer, selectedFanCard);

  return `<section class="mode-panel mode-fan" aria-label="Graveyard and Exile">
    <div class="mode-head">
      <div class="fan-head-controls">
        <div class="seg" role="group" aria-label="Public pile">
          <button type="button" class="${fanZone === 'graveyard' ? 'on' : ''}" data-v="fan-pile" data-zone="graveyard">Graveyard <b class="tnum">${gyCards.length}</b></button>
          <button type="button" class="${fanZone === 'exile' ? 'on' : ''}" data-v="fan-pile" data-zone="exile">Exile <b class="tnum">${exCards.length}</b></button>
        </div>
        <label class="inline-select">Seat
          <select data-v="fan-seat" aria-label="Choose seat public pile">
            ${state.players.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
          </select>
        </label>
      </div>
      <span class="mode-subtitle">Public zone · click or scroll to pick a card · moves preserve owner</span>
    </div>
    <div class="fan-stage" id="zone-carousel">
      ${cards.length ? cards.map((c, i) => {
        const v = T.viewCard(state, viewer, c);
        const owner = T.player(state, c.owner);
        return `<div class="fan-card" data-fan-index="${i}" data-fan-card="${c.id}">
          ${visualCard(c)}
          <div class="fan-card-owner">owner · ${esc(owner?.name || c.owner)}</div>
        </div>`;
      }).join('') : `<div class="empty-box">${esc(p.name)}’s ${esc(fanZone)} is empty.</div>`}
      ${cards.length > 1 ? `<button type="button" class="zone-fan-nav fan-prev" data-v="zone-prev" aria-label="Earlier card">‹</button><button type="button" class="zone-fan-nav fan-next" data-v="zone-next" aria-label="More recent card">›</button>` : ''}
    </div>
    <div class="fan-action-bar">
      <span class="fan-selected-label">${selectedFanCard ? `<strong>${esc(T.viewCard(state, viewer, selectedFanCard).name)}</strong> · owner ${esc(T.player(state, selectedFanCard.owner)?.name || selectedFanCard.owner)}` : 'Select a card in the fan'}</span>
      <div class="fan-bar-buttons">
        <button type="button" data-v="zone-move" data-id="${selectedFanCard?.id || ''}" data-zone="hand" ${!canMove ? 'disabled' : ''}>Move to owner’s hand</button>
        <button type="button" data-v="zone-move" data-id="${selectedFanCard?.id || ''}" data-zone="battlefield" ${!canMove ? 'disabled' : ''}>To your battlefield</button>
        <button type="button" data-v="zone-move" data-id="${selectedFanCard?.id || ''}" data-zone="${oppositeZone}" ${!canMove ? 'disabled' : ''}>${oppositeLabel}</button>
      </div>
    </div>
  </section>`;
}

function renderCommanderDamageMode() {
  const meta = presetMeta();
  const active = T.active(state, viewer);
  const perTeam = meta.per === 'team';
  const rows = perTeam
    ? Object.entries(state.teams).map(([teamName, totals]) => ({
        key: teamName,
        label: `Team ${teamName}`,
        life: totals.life,
        poison: totals.poison,
        repSeatId: state.players.find(x => x.team === teamName)?.id || 'A',
        team: teamName,
      }))
    : state.players.map(pl => ({
        key: pl.id,
        label: pl.name,
        life: pl.life,
        poison: pl.poison,
        repSeatId: pl.id,
        team: null,
        eliminated: pl.status !== 'active',
      }));
  const cols = state.commanderCatalog;
  const notices = T.thresholdNotices(state);

  return `<section class="mode-panel mode-cmd" aria-label="Commander Damage">
    <div class="mode-head">
      <div><h2>Commander Damage</h2><p>Rows take damage · columns are individual commanders (partners tracked separately) · per ${esc(meta.per)}.</p></div>
      <div class="mode-head-pills">
        <span class="pill pill-lumen">Lumen ≥ 70%</span>
        <span class="pill pill-rose">Threshold ${meta.commanderDamage}</span>
      </div>
    </div>
    <div class="cd-scroll">
      <table class="cdm" aria-label="Commander damage matrix">
        <thead>
          <tr>
            <th class="rh">Recipient</th>
            ${cols.map(col => {
              const owner = T.player(state, col.owner);
              return `<th><span class="cd-cmd-name">${esc(col.name.split(',')[0])}</span><small>${esc(owner?.name || col.owner)}</small></th>`;
            }).join('')}
            <th class="cd-poison-col">Poison<small>/ ${meta.poison}</small></th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(row => {
            const pSev = VR ? VR.getDamageSeverity(row.poison, meta.poison) : 'normal';
            return `<tr class="${row.eliminated ? 'is-elim-row' : ''}">
              <th class="rh"><strong>${esc(row.label)}</strong><small class="tnum">♥ ${row.life}</small></th>
              ${cols.map(col => {
                const owner = T.player(state, col.owner);
                const isOwn = perTeam ? owner?.team === row.key : col.owner === row.key;
                const val = (state.damage[col.id] && state.damage[col.id][row.key]) || 0;
                const sev = VR ? VR.getDamageSeverity(val, meta.commanderDamage) : 'normal';
                const pct = Math.min(100, Math.round((val / meta.commanderDamage) * 100));
                return `<td class="cd-cell ${isOwn ? 'is-self' : ''} sev-${sev}">
                  <button type="button" class="cd-btn cd-mi" data-v="cd-step" data-source="${col.id}" data-target="${row.repSeatId}" data-team="${row.team || ''}" data-amount="-1" aria-label="Subtract 1 commander damage from ${esc(col.name)} to ${esc(row.label)}" ${!active || val <= 0 ? 'disabled' : ''}>−</button>
                  <span class="cd-val tnum">${val}</span>
                  <button type="button" class="cd-btn cd-pl" data-v="cd-step" data-source="${col.id}" data-target="${row.repSeatId}" data-team="${row.team || ''}" data-amount="1" aria-label="Add 1 commander damage from ${esc(col.name)} to ${esc(row.label)}" ${!active ? 'disabled' : ''}>+</button>
                  <span class="cd-bar"><i style="width:${pct}%"></i></span>
                </td>`;
              }).join('')}
              <td class="cd-cell sev-${pSev}">
                <button type="button" class="cd-btn cd-mi" data-v="poison-direct" data-seat="${row.repSeatId}" data-amount="-1" aria-label="Subtract 1 poison from ${esc(row.label)}" ${!active || row.poison <= 0 ? 'disabled' : ''}>−</button>
                <span class="cd-val tnum">☠ ${row.poison}</span>
                <button type="button" class="cd-btn cd-pl" data-v="poison-direct" data-seat="${row.repSeatId}" data-amount="1" aria-label="Add 1 poison to ${esc(row.label)}" ${!active ? 'disabled' : ''}>+</button>
                <span class="cd-bar"><i style="width:${Math.min(100, Math.round((row.poison / meta.poison) * 100))}%"></i></span>
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    <div class="cd-notices">
      ${notices.length ? notices.map(n => `<div class="threshold-banner tone-${n.tone}">
        <div class="tb-copy"><strong>${n.severity === 'threshold' ? 'Threshold reached' : 'Approaching threshold'}</strong> · ${esc(n.message)}</div>
        ${n.severity === 'threshold' ? `<button type="button" class="btn-danger" data-v="mode" data-mode="elim">Elimination &amp; Permissions →</button>` : ''}
      </div>`).join('') : `<p class="mode-note">Cells turn Lumen at ≥ 70% (${Math.ceil(meta.commanderDamage * 0.7)}/${meta.commanderDamage}) and Rose at 100% (${meta.commanderDamage}/${meta.commanderDamage}). Threshold notices never eliminate anyone automatically.</p>`}
    </div>
  </section>`;
}

function renderEliminationMode() {
  const me = T.player(state, viewer);
  const active = T.active(state, viewer);
  const isOrg = viewer === state.organizer;
  const isSpectator = !me || me.status === 'eliminated';
  const owned = me && VR ? VR.selectEliminationCleanupCards(state.cards, me.id) : [];
  const publicOwned = owned.filter(c => !c.concealed);
  const hiddenByZone = {};
  for (const item of owned.filter(c => c.concealed)) {
    hiddenByZone[item.zone] = (hiddenByZone[item.zone] || 0) + 1;
  }

  const otherSeats = state.players.filter(p => p.id !== viewer);
  if (!delegateTarget || !otherSeats.some(p => p.id === delegateTarget)) {
    delegateTarget = otherSeats[0]?.id || null;
  }
  const delegateSeat = otherSeats.find(p => p.id === delegateTarget);
  const currentGrant = (state.delegationCaps || []).find(d => d.from === viewer && d.to === delegateTarget);
  const enabledCaps = new Set(currentGrant ? currentGrant.capabilities : []);
  const grantsToMe = (state.delegationCaps || []).filter(d => d.to === viewer && d.capabilities.length);
  const legacyGrantsToMe = state.delegations.filter(d => d.to === viewer);

  const effectiveLogRole = isSpectator ? 'spectator' : logView;
  const logRows = T.filteredLogs(state, viewer, effectiveLogRole, 30);

  return `<section class="mode-panel mode-elim" aria-label="Elimination and Permissions">
    <div class="ecol">
      <div class="elim-col">
        <h3>Elimination cleanup</h3>
        <p class="mode-note">Removing your cards selects by <strong>owner</strong> — including cards controlled by other players. Hidden cards leave face-down and unidentified before you become a read-only Spectator.</p>
        ${isSpectator ? `<div class="callout-sky"><strong>You are now a read-only Spectator.</strong><br>Public information only. Hidden hands, libraries, and editing controls are closed.</div>` : `
          <div class="owned-list">
            ${publicOwned.slice(0, 8).map(item => {
              const foreign = item.controller !== item.owner;
              const ctrlName = T.player(state, item.controller)?.name || item.controller;
              return `<div class="owned-row"><strong>${esc(item.label)}</strong><span class="${foreign ? 'cl-text' : 'muted-text'}">${foreign ? `controlled by ${esc(ctrlName)}` : esc(item.zone)}</span></div>`;
            }).join('')}
            ${publicOwned.length > 8 ? `<div class="owned-row"><span>+ ${publicOwned.length - 8} more public cards</span><span class="muted-text">public</span></div>` : ''}
            ${Object.entries(hiddenByZone).map(([z, count]) => `<div class="owned-row"><strong>${esc(z[0].toUpperCase() + z.slice(1))} · ${cardsLabel(count)}</strong><span class="muted-text">leaves face-down (unidentified)</span></div>`).join('')}
          </div>
          <div class="elim-actions">
            <button type="button" class="btn-danger" data-v="cleanup-self" ${!me || me.status === 'eliminated' ? 'disabled' : ''}>Remove all my cards</button>
            ${me?.team ? `<button type="button" data-do="eliminate" ${!active ? 'disabled' : ''}>Individual elimination (teammates continue)</button><button type="button" class="btn-danger" data-do="defeat" ${!active ? 'disabled' : ''}>Confirm team defeat</button>` : ''}
          </div>
        `}
        <div class="org-fallback-box">
          <strong>Organizer fallback cleanup</strong>
          <p class="mode-note">If an eliminated player is unavailable, the Organizer runs the same owner cleanup as a <strong>logged</strong> fallback — hidden cards leave unidentified with no peeking.</p>
          <div class="org-rows">
            ${state.players.filter(p => p.status !== 'eliminated').map(pl => `<div class="org-row">
              <span>${esc(pl.name)} <small>(${pl.connected ? pl.status : 'unavailable'})</small></span>
              <div class="org-row-btns">
                <button type="button" class="btn-sm" data-do="connection-${pl.id}" ${!isOrg && viewer !== pl.id ? 'disabled' : ''}>${pl.connected ? 'Mark unavailable' : 'Reconnect'}</button>
                <button type="button" class="btn-sm btn-danger" data-v="org-cleanup" data-seat="${pl.id}" ${!isOrg || pl.connected ? 'disabled' : ''}>Fallback cleanup</button>
              </div>
            </div>`).join('')}
          </div>
        </div>
      </div>

      <div class="elim-col">
        <h3>Delegated control</h3>
        <p class="mode-note">Grant explicit per-capability permission for another player to act on your behalf. Ownership and controller relationships never change.</p>
        ${delegateSeat ? `<label class="inline-select">Delegate to
          <select data-v="delegate-target" aria-label="Choose delegate seat" ${!active ? 'disabled' : ''}>
            ${otherSeats.map(x => `<option value="${x.id}" ${x.id === delegateTarget ? 'selected' : ''}>${esc(x.name)} (${x.id})</option>`).join('')}
          </select>
        </label>` : ''}
        <div class="cap-list">
          ${(VR ? VR.DELEGATABLE_CAPABILITIES : Object.keys(DELEGATION_LABELS)).map(cap => {
            const on = enabledCaps.has(cap);
            return `<div class="cap-row">
              <span>${esc(DELEGATION_LABELS[cap] || cap)}</span>
              <button type="button" class="toggle-btn ${on ? 'is-on' : ''}" role="switch" aria-checked="${on}" data-v="delegate-cap" data-cap="${cap}" ${!active || !delegateSeat ? 'disabled' : ''}>${on ? 'On' : 'Off'}</button>
            </div>`;
          }).join('')}
          <div class="cap-row is-locked">
            <span>View my hand</span>
            <span class="locked-pill">never delegable</span>
          </div>
        </div>
        <p class="mode-note">Every delegated action is logged as <strong>“${esc(delegateSeat?.name || 'Delegate')} for ${esc(me?.name || 'Player')}”</strong>.</p>
        ${(grantsToMe.length || legacyGrantsToMe.length) ? `<div class="delegated-act-box">
          <strong>Act via Delegated control</strong>
          ${grantsToMe.map(g => {
            const owner = T.player(state, g.from);
            const label = VR ? VR.formatDelegatedActor(me?.name || viewer, owner?.name || g.from) : `${me?.name} for ${owner?.name}`;
            return `<div class="delegated-act-row"><span>${esc(label)}</span>${g.capabilities.slice(0, 2).map(cap => `<button type="button" class="btn-sm" data-v="run-delegated" data-from="${g.from}" data-cap="${cap}" ${!active ? 'disabled' : ''}>${esc(DELEGATION_LABELS[cap] || cap)}</button>`).join('')}</div>`;
          }).join('')}
          ${legacyGrantsToMe.map(g => {
            const owner = T.player(state, g.from);
            return `<div class="delegated-act-row"><span>${esc(me?.name || viewer)} for ${esc(owner?.name || g.from)} · card actions active</span></div>`;
          }).join('')}
        </div>` : ''}
      </div>

      <div class="elim-col elim-log-col">
        <div class="elim-log-head">
          <h3>Action log</h3>
          <div class="seg" role="group" aria-label="Action log privacy view">
            <button type="button" class="${effectiveLogRole === 'me' ? 'on' : ''}" data-v="log-view" data-role="me" ${isSpectator ? 'disabled' : ''}>Me</button>
            <button type="button" class="${effectiveLogRole === 'table' ? 'on' : ''}" data-v="log-view" data-role="table" ${isSpectator ? 'disabled' : ''}>Table</button>
            <button type="button" class="${effectiveLogRole === 'spectator' ? 'on' : ''}" data-v="log-view" data-role="spectator">Spectator</button>
          </div>
        </div>
        <p class="mode-note">${effectiveLogRole === 'me' ? 'Me view: includes your own hidden draws and tutors; other seats stay private.' : effectiveLogRole === 'table' ? 'Table view: what every active player sees — hidden card identities replaced.' : 'Spectator view: public information only — no hands, no library identities.'}</p>
        <div class="privacy-log-list">
          ${logRows.map(entry => `<div class="log-line ${entry.privateVisible ? 'is-private' : ''}">
            <span class="log-ts tnum">${esc(entry.timestamp || '')}</span>
            <span class="log-msg">${esc(entry.text)}</span>
          </div>`).join('')}
        </div>
      </div>
    </div>
  </section>`;
}

function stageView(p) {
  if (activeMode === 'team' && presetMeta().teamCount > 0) return renderTeamMode();
  if (activeMode === 'pin' && presetVariantId() === 'pin') return renderPinnacleMode();
  if (activeMode === 'stack') return renderStackMode();
  if (activeMode === 'tutor') return renderTutorMode();
  if (activeMode === 'fan') return renderFanMode();
  if (activeMode === 'cmd') return renderCommanderDamageMode();
  if (activeMode === 'elim') return renderEliminationMode();
  return battlefield(p);
}

// ---- Seat Scouting Strip ----

function seatStrip(p) {
  const meta = presetMeta();
  const me = T.player(state, viewer);
  const viewing = state.looks.filter(id => T.active(state, id));
  return `<nav class="scout-bar" aria-label="Table seats">
    ${viewing.map(id => `<div class="library-notice" role="status">👁 ${esc(T.player(state, id).name)} is viewing their library — identities stay private</div>`).join('')}
    <div class="scout-chips" role="group" aria-label="Scout seats">
      ${state.players.map(x => {
        const hand = T.handCards(state, x.id);
        const own = x.id === viewer && T.active(state, viewer);
        const teammate = !own && T.handAccess(state, viewer, x.id);
        const revCount = hand.filter(c => isCardRevealedToViewer(c)).length;
        const hiddenCount = Math.max(0, hand.length - revCount);
        const art = commanderArtFor(x);
        const poison = seatPoison(x);
        const poisonSev = VR ? VR.getDamageSeverity(poison, meta.poison) : 'normal';
        const isTurn = state.turn === x.id || (x.team && state.turn === x.team);
        let handVisual = '';
        if (own) {
          handVisual = `${'<i class="hb-face"></i>'.repeat(Math.min(hand.length, 7))}<span>your hand · ${hand.length}</span>`;
        } else if (teammate) {
          handVisual = `${'<i class="hb-face"></i>'.repeat(Math.min(hand.length, 7))}<span class="cv-text">visible teammate hand · ${hand.length}</span>`;
        } else {
          handVisual = `${'<i class="hb-back"></i>'.repeat(Math.min(hiddenCount, 6))}${'<i class="hb-rev" title="Revealed to you"></i>'.repeat(Math.min(revCount, 4))}<span>${hand.length}${revCount ? ` · ${revCount} revealed` : ' hidden'}</span>`;
        }
        return `<button type="button" class="sc ${x.id === p.id ? 'on' : ''} ${x.id === viewer ? 'home' : ''} ${x.status !== 'active' ? 'el' : ''} ${x.team ? 'team-' + x.team : ''}" data-v="visit" data-seat="${x.id}" aria-pressed="${x.id === p.id}" aria-label="${esc(x.name)} · ${seatLife(x)} life${poison > 0 ? ` · ${poison} poison` : ''} · ${cardsLabel(hand.length)} in hand">
          ${art ? `<img class="sc-art" src="${art}" alt="">` : `<span class="sc-art sc-art-fallback" style="background:${seatColor(x.id)}">${esc(x.name[0])}</span>`}
          <span class="sc-top">
            <strong class="sc-name">${esc(x.name)}${x.id === viewer ? ' <em class="you-tag">YOU</em>' : ''}</strong>
            <span class="sc-life tnum">♥ ${seatLife(x)}</span>
            ${poison > 0 ? `<span class="sc-poison tnum sev-${poisonSev}" title="Poison counters">☠ ${poison}</span>` : ''}
            ${isTurn ? '<i class="turn-dot" title="Current turn"></i>' : ''}
          </span>
          <span class="sc-hand">${handVisual}</span>
          ${x.status !== 'active' ? `<span class="sc-status is-elim">${x.status === 'cleanup' ? 'cleanup' : 'eliminated'}</span>` : !x.connected ? '<span class="sc-status is-disc">disconnected</span>' : ''}
        </button>`;
      }).join('')}
    </div>
    <div class="scout-nav-controls">
      <button type="button" data-v="prev" aria-label="Previous seat (A)">← <kbd>A</kbd></button>
      <button type="button" class="home-button" data-v="home" aria-label="Return to your seat (Space)">⌂ <kbd>Space</kbd></button>
      <button type="button" data-v="next" aria-label="Next seat (D)"><kbd>D</kbd> →</button>
    </div>
  </nav>`;
}

// ---- Calm-Visible Threshold & Blocking Alerts ----

function calmAlertsBar() {
  const notices = T.thresholdNotices(state).filter(n => n.severity === 'threshold');
  const waitingCleanup = state.players.filter(x => x.status === 'cleanup');
  const candidates = T.candidates(state);
  const zeroLife = presetMeta().per === 'team'
    ? Object.entries(state.teams).filter(([, t]) => t.life <= 0).map(([name]) => `Team ${name} is at 0 or less life. Confirm manually; DeckLab never eliminates a player automatically.`)
    : state.players.filter(x => x.status === 'active' && x.life <= 0).map(x => `${x.name} is at 0 or less life. Confirm manually; DeckLab never eliminates a player automatically.`);

  const parts = [];
  if (state.pending) {
    const req = state.pending;
    const me = T.player(state, viewer);
    parts.push(`<div class="calm-banner tone-sky" role="status">
      <span><strong>Confirmation needed:</strong> ${esc(req.action.type)} requested for seat ${esc(req.confirm)}${req.team ? ` (${esc(req.team)} team)` : ''}.</span>
      <span class="banner-actions">
        <button type="button" class="btn-sm btn-primary" data-do="approve" ${!T.active(state, viewer) ? 'disabled' : ''}>Confirm as ${esc(me?.name || 'spectator')}</button>
        <button type="button" class="btn-sm" data-do="reject" ${viewer !== req.confirm && viewer !== state.organizer ? 'disabled' : ''}>Decline</button>
      </span>
    </div>`);
  }
  for (const pl of waitingCleanup) {
    parts.push(`<div class="calm-banner tone-lumen" role="status">
      <span><strong>${esc(pl.name)} is eliminated — Elimination cleanup pending.</strong> Owned cards remain until removed.</span>
      <span class="banner-actions">
        ${viewer === pl.id ? `<button type="button" class="btn-sm btn-danger" data-do="cleanup-own">Remove all my cards</button>` : ''}
        <button type="button" class="btn-sm" data-v="mode" data-mode="elim">Elimination &amp; Permissions →</button>
      </span>
    </div>`);
  }
  for (const n of notices) {
    parts.push(`<div class="calm-banner tone-rose" role="alert">
      <span><strong>Threshold reached:</strong> ${esc(n.message)}</span>
      <button type="button" class="btn-sm btn-danger" data-v="mode" data-mode="elim">Elimination &amp; Permissions →</button>
    </div>`);
  }
  for (const msg of zeroLife) {
    parts.push(`<div class="calm-banner tone-rose" role="alert">
      <span><strong>Life threshold:</strong> ${esc(msg)}</span>
      <button type="button" class="btn-sm btn-danger" data-v="mode" data-mode="elim">Elimination &amp; Permissions →</button>
    </div>`);
  }
  if (state.result) {
    parts.push(`<div class="calm-banner tone-ok" role="status"><span><strong>Recorded result:</strong> ${esc(state.result)}</span></div>`);
  } else if (candidates.length) {
    const label = candidates.length > 1
      ? `Simultaneous Pinnacle qualification (${candidates.map(id => T.player(state, id)?.name || id).join(' & ')}) — Draw.`
      : `${T.player(state, candidates[0])?.name || candidates[0]} qualifies to win Pinnacle.`;
    parts.push(`<div class="calm-banner tone-ok" role="status">
      <span><strong>${esc(label)}</strong> Confirm manually.</span>
      <span class="banner-actions">
        <button type="button" class="btn-sm" data-v="mode" data-mode="pin">Pinnacle Ring</button>
        <button type="button" class="btn-sm btn-primary" data-do="result" ${!T.active(state, viewer) ? 'disabled' : ''}>Confirm result</button>
      </span>
    </div>`);
  }
  return parts.length ? `<div class="calm-banners">${parts.join('')}</div>` : '';
}

// ---- Right Rail (Inspect+ .d2) ----

function maxCommanderDamageSummary() {
  const meta = presetMeta();
  let best = { amount: 0, targetLabel: '', commanderName: '', severity: 'normal' };
  for (const [srcId, targets] of Object.entries(state.damage)) {
    const cmdName = (state.commanderCatalog.find(c => c.id === srcId)?.name || srcId).split(',')[0];
    for (const [key, amount] of Object.entries(targets)) {
      if (amount > best.amount) {
        const targetLabel = meta.per === 'team' ? `Team ${key}` : (T.player(state, key)?.name || key);
        best = {
          amount,
          targetLabel,
          commanderName: cmdName,
          severity: VR ? VR.getDamageSeverity(amount, meta.commanderDamage) : 'normal',
        };
      }
    }
  }
  return best;
}

function commanderDamageTakenBy(p) {
  const key = p.team || p.id;
  let max = 0;
  for (const targets of Object.values(state.damage)) {
    if ((targets[key] || 0) > max) max = targets[key];
  }
  return max;
}

function renderRightRail() {
  const meta = presetMeta();
  const active = T.active(state, viewer);
  const perTeam = meta.per === 'team';
  const lifeRows = perTeam
    ? Object.entries(state.teams).map(([teamName, totals], idx) => ({
        id: state.players.find(x => x.team === teamName)?.id || 'A',
        label: `Team ${teamName}`,
        initial: teamName[0],
        color: seatColors[idx % seatColors.length],
        life: totals.life,
        poison: totals.poison,
        eliminated: state.players.filter(x => x.team === teamName).every(x => x.status !== 'active'),
      }))
    : state.players.map((pl, idx) => ({
        id: pl.id,
        label: pl.name,
        initial: pl.name[0],
        color: seatColors[idx % seatColors.length],
        life: pl.life,
        poison: pl.poison,
        eliminated: pl.status !== 'active',
      }));
  const cdMax = maxCommanderDamageSummary();
  const isSpectator = !T.active(state, viewer);
  const effectiveRole = isSpectator ? 'spectator' : logView;
  const logRows = T.filteredLogs(state, viewer, effectiveRole, 20);

  return `<aside class="table-rail d2" aria-label="Life totals, commander damage and action log">
    <div class="rail-section">
      <div class="rail-sec-head">
        <strong>Life</strong>
        <span class="muted-text">poison / ${meta.poison}</span>
      </div>
      <div class="rail-life-list">
        ${lifeRows.map(row => {
          const pSev = VR ? VR.getDamageSeverity(row.poison, meta.poison) : 'normal';
          return `<div class="rail-life-row ${row.eliminated ? 'is-elim' : ''}">
            <span class="rail-avatar" style="background:${row.color}">${esc(row.initial)}</span>
            <span class="rail-life-name">${esc(row.label)}${row.poison > 0 ? `<span class="rail-poison sev-${pSev}"> · ☠ ${row.poison}</span>` : `<span class="rail-poison d3"> · ☠ 0</span>`}</span>
            <span class="rail-life-ctl">
              <button type="button" data-v="life-direct" data-seat="${row.id}" data-amount="-1" aria-label="Lose 1 life for ${esc(row.label)}" ${!active ? 'disabled' : ''}>−</button>
              <strong class="tnum">${row.life}</strong>
              <button type="button" data-v="life-direct" data-seat="${row.id}" data-amount="1" aria-label="Gain 1 life for ${esc(row.label)}" ${!active ? 'disabled' : ''}>+</button>
            </span>
          </div>`;
        }).join('')}
      </div>
      <button type="button" class="rail-cd-btn sev-${cdMax.severity}" data-v="mode" data-mode="cmd">
        <span>Commander damage</span>
        <strong class="tnum">${cdMax.amount > 0 ? `${esc(cdMax.targetLabel)} ${cdMax.amount}/${meta.commanderDamage}` : `0/${meta.commanderDamage}`}</strong>
      </button>
    </div>

    <div class="rail-section rail-log-sec">
      <div class="rail-sec-head">
        <strong>Action log</strong>
        <button type="button" class="rail-link-btn" data-v="mode" data-mode="elim">${effectiveRole === 'me' ? 'Me' : effectiveRole === 'table' ? 'Table' : 'Spectator'} view ↗</button>
      </div>
      <div class="rail-log-list">
        ${logRows.map(entry => `<div class="log-line ${entry.privateVisible ? 'is-private' : ''}">
          <span class="log-ts tnum">${esc(entry.timestamp || '')}</span>
          <span class="log-msg">${esc(entry.text)}</span>
        </div>`).join('')}
      </div>
    </div>

    <section class="preview-slot" aria-label="Card preview">
      <div class="preview-placeholder">Hover a card to preview</div>
      <div class="hover-zoom" id="hover-zoom" hidden></div>
    </section>
  </aside>`;
}

// ---- Mobile Companion Control Bar & Bottom Sheet (Stack / Card / Counters) ----

function renderMobileCompanionBar(p) {
  const active = T.active(state, viewer);
  const stackCount = stackItemsList().length;
  const cdTaken = commanderDamageTakenBy(p);
  const meta = presetMeta();
  const canAdjustLife = active && (p.id === viewer || (p.team && p.team === T.player(state, viewer)?.team));
  return `<section class="mobile-companion-card" aria-label="Companion controls">
    <div class="mc-top">
      <div class="mc-life">
        <button type="button" data-v="life-direct" data-seat="${p.id}" data-amount="-1" aria-label="Lose 1 life" ${!canAdjustLife ? 'disabled' : ''}>−</button>
        <strong class="tnum">${seatLife(p)}</strong>
        <button type="button" data-v="life-direct" data-seat="${p.id}" data-amount="1" aria-label="Gain 1 life" ${!canAdjustLife ? 'disabled' : ''}>+</button>
        <span class="mc-life-lbl">${p.team ? `${esc(p.team)} life` : 'Life'}${seatPoison(p) > 0 ? ` · ☠ ${seatPoison(p)}` : ''}</span>
      </div>
      <div class="mc-meta">
        <button type="button" class="pill pill-phase" data-do="phase-marker" ${!active ? 'disabled' : ''}>${esc(phaseShort[state.phase])} ▸</button>
        <button type="button" class="mc-cd-link" data-v="mode" data-mode="cmd">Cmdr dmg taken <b class="tnum">${cdTaken}/${meta.commanderDamage}</b></button>
      </div>
    </div>
    <div class="mc-quick-grid">
      <button type="button" data-do="draw" ${!active ? 'disabled' : ''}>Draw</button>
      <button type="button" data-v="untap-all" ${!active ? 'disabled' : ''}>Untap</button>
      <button type="button" data-v="mobile-sheet" data-sheet="stack">Stack <b class="tnum">${stackCount}</b></button>
      <button type="button" class="btn-primary" data-v="pass-priority" ${!active ? 'disabled' : ''}>Pass</button>
    </div>
  </section>`;
}

function renderMobileBottomSheet() {
  if (!compactMode() || !mobileSheet) return '';
  const active = T.active(state, viewer);
  const items = stackItemsList();
  const c = state.cards.find(x => x.id === selected) || state.cards.find(x => x.zone === 'battlefield' && x.controller === viewer) || null;
  const v = c ? T.viewCard(state, viewer, c) : null;
  const can = c && T.allowed(state, viewer, c);
  const pt = v && VR ? VR.computeCardPowerToughness(v) : null;
  const kwArt = globalThis.TabletopCounterArt || {};
  const plusCount = c && c.counters['+1/+1'] ? c.counters['+1/+1'] : 0;
  const minusCount = c && c.counters['-1/-1'] ? c.counters['-1/-1'] : 0;

  let body = '';
  if (mobileSheet === 'stack') {
    body = `<div class="msheet-body">
      <div class="msheet-stack-list">
        ${items.length ? items.map((item, idx) => `<div class="stack-row ${idx === 0 ? 'is-top' : ''}">
          <span class="stack-ord tnum">${idx + 1}</span>
          ${item.art ? `<img class="stack-thumb" src="${item.art}" alt="">` : '<span class="stack-thumb-fallback">✦</span>'}
          <div class="stack-info"><strong>${esc(item.title)}</strong><div class="stack-tags"><span class="tag tag-kind">${esc(item.itemKind)}</span>${item.target ? `<span class="tag tag-target">${esc(item.target)}</span>` : `<span class="tag">${esc(item.actorName)}</span>`}</div></div>
        </div>`).join('') : '<div class="empty-box">The Stack is empty.</div>'}
      </div>
      <div class="msheet-actions">
        <button type="button" data-v="pass-priority" ${!active ? 'disabled' : ''}>Pass priority</button>
        <button type="button" class="btn-primary" data-v="resolve-top" ${!active || !items.length ? 'disabled' : ''}>Resolve top (manual)</button>
      </div>
      <form data-action="stack-note" class="msheet-stack-form">
        <input name="stackNote" placeholder="Add spell or ability…" required maxlength="300" ${!active ? 'disabled' : ''}>
        <button type="submit" ${!active ? 'disabled' : ''}>Add</button>
      </form>
      <p class="mode-note">You apply the outcome — manual resolution, no automatic rules engine.</p>
    </div>`;
  } else if (mobileSheet === 'card') {
    if (!c || !v) {
      body = '<div class="msheet-body"><div class="empty-box">Tap any card on the board or hand to inspect it.</div></div>';
    } else {
      const path = artPath(v);
      const hand = c.zone === 'hand' ? T.handCards(state, c.owner) : [];
      const handIndex = hand.findIndex(x => x.id === c.id);
      body = `<div class="msheet-body">
        <div class="msheet-card-top">
          ${path ? `<img class="msheet-card-art" src="${path}" alt="${esc(v.name)}">` : `<div class="msheet-card-art is-fallback">${v.visible ? esc(v.name) : '✦ Hidden'}</div>`}
          <div class="msheet-card-info">
            <h3>${esc(v.name)}</h3>
            <p class="mode-note">${esc(c.zone)} · owner ${c.owner} / ctl ${c.controller}${pt ? ` · <strong>${pt.power}/${pt.toughness}</strong>` : ''}</p>
            <div class="msheet-counters-tags">${Object.entries(v.counters).filter(([, n]) => n).map(([n, a]) => `<span class="tag">${esc(n)} ×${a}</span>`).join('') || '<span class="muted-text">No counters</span>'}</div>
          </div>
        </div>
        <div class="msheet-card-grid">
          <button type="button" data-do="card-tap" ${!can ? 'disabled' : ''}>${c.tapped ? 'Untap' : 'Tap'} ↷</button>
          <button type="button" data-v="mobile-sheet" data-sheet="counters" ${!can ? 'disabled' : ''}>Counters ⊕</button>
          ${c.zone === 'hand' ? `<button type="button" class="btn-primary" data-v="quick-move" data-zone="battlefield" ${!can ? 'disabled' : ''}>Play to battlefield</button>` : `<button type="button" data-v="quick-move" data-zone="hand" ${!can ? 'disabled' : ''}>To hand</button>`}
          <button type="button" data-v="quick-move" data-zone="graveyard" ${!can ? 'disabled' : ''}>To graveyard</button>
          <button type="button" data-v="quick-move" data-zone="exile" ${!can ? 'disabled' : ''}>To exile</button>
          <button type="button" data-v="reveal-all" data-id="${c.id}" ${!can ? 'disabled' : ''}>Reveal to table</button>
          ${c.zone === 'hand' && can && c.owner === viewer ? `<button type="button" data-v="hand-shift" data-dir="-1" ${handIndex <= 0 ? 'disabled' : ''}>← Earlier</button><button type="button" data-v="hand-shift" data-dir="1" ${handIndex >= hand.length - 1 ? 'disabled' : ''}>Later →</button>` : ''}
          ${c.commander ? `<button type="button" data-do="card-cast" ${!can ? 'disabled' : ''}>Record cast</button>` : ''}
        </div>
      </div>`;
    }
  } else {
    // Counters tab
    body = `<div class="msheet-body">
      ${c && v ? `
        <div class="msheet-ctr-target"><strong>${esc(v.name)}</strong><span>${can ? 'Tap to adjust counters' : 'Read-only card'}</span></div>
        <div class="stepper-row">
          <span>+1/+1 counters</span>
          <span class="stepper">
            <button type="button" data-v="sheet-counter" data-id="${c.id}" data-name="+1/+1" data-amount="-1" ${!can || plusCount <= 0 ? 'disabled' : ''}>−</button>
            <strong class="tnum">${plusCount}</strong>
            <button type="button" data-v="sheet-counter" data-id="${c.id}" data-name="+1/+1" data-amount="1" ${!can ? 'disabled' : ''}>+</button>
          </span>
        </div>
        <div class="stepper-row">
          <span>−1/−1 counters</span>
          <span class="stepper">
            <button type="button" data-v="sheet-counter" data-id="${c.id}" data-name="-1/-1" data-amount="-1" ${!can || minusCount <= 0 ? 'disabled' : ''}>−</button>
            <strong class="tnum">${minusCount}</strong>
            <button type="button" data-v="sheet-counter" data-id="${c.id}" data-name="-1/-1" data-amount="1" ${!can ? 'disabled' : ''}>+</button>
          </span>
        </div>
        <div class="eyebrow">Keyword counters</div>
        <div class="kw-picker-grid">
          ${Object.entries(kwArt).map(([name, path]) => {
            const count = c.counters[name] || 0;
            return `<button type="button" class="kw-pick-btn ${count > 0 ? 'is-on' : ''}" data-v="sheet-counter" data-id="${c.id}" data-name="${esc(name)}" data-amount="${count > 0 ? -count : 1}" ${!can ? 'disabled' : ''} aria-pressed="${count > 0}">
              <img src="${esc(path)}" alt="">
              <span>${esc(name)}</span>
            </button>`;
          }).join('')}
        </div>
        <form data-action="sheet-custom-counter" class="msheet-stack-form">
          <input name="counterName" list="counter-types" placeholder="Custom counter…" required maxlength="80" ${!can ? 'disabled' : ''}>
          <button type="submit" ${!can ? 'disabled' : ''}>+1</button>
        </form>
      ` : '<div class="empty-box">Select a card first to manage its counters.</div>'}
    </div>`;
  }

  return `<div class="msheet-backdrop"><section class="msheet" role="dialog" aria-modal="true" aria-label="Companion ${esc(mobileSheet)} sheet">
    <div class="msheet-grabber" aria-hidden="true"></div>
    <div class="msheet-head">
      <div class="seg" role="tablist" aria-label="Companion sheets">
        <button type="button" role="tab" aria-selected="${mobileSheet === 'stack'}" class="${mobileSheet === 'stack' ? 'on' : ''}" data-v="mobile-sheet" data-sheet="stack">Stack</button>
        <button type="button" role="tab" aria-selected="${mobileSheet === 'card'}" class="${mobileSheet === 'card' ? 'on' : ''}" data-v="mobile-sheet" data-sheet="card">Card</button>
        <button type="button" role="tab" aria-selected="${mobileSheet === 'counters'}" class="${mobileSheet === 'counters' ? 'on' : ''}" data-v="mobile-sheet" data-sheet="counters">Counters</button>
      </div>
      <button type="button" class="msheet-close" data-v="close-mobile-sheet" aria-label="Close sheet">×</button>
    </div>
    ${body}
  </section></div>`;
}

// ---- Desktop Overlays (Card Inspector, Counter Picker, ⌘K Palette) ----

function counterPicker() {
  if (compactMode()) return '';
  const c = state.cards.find(x => x.id === counterCard);
  if (!c || !T.allowed(state, viewer, c)) return '';
  const v = T.viewCard(state, viewer, c);
  const counts = Object.entries(v.counters).filter(([, n]) => n);
  const kwArt = globalThis.TabletopCounterArt || {};
  return `<section class="counter-picker" role="dialog" aria-modal="true" aria-label="Card counters" style="left:${counterAnchor.x}px;top:${counterAnchor.y}px">
    <div class="counter-picker-head"><strong>${esc(v.name)}</strong><button type="button" data-v="close-counter" aria-label="Close counter picker">×</button></div>
    <div class="current-counters">${counts.map(([name, n]) => `<div><span>${esc(name)} · ${n}</span><button type="button" data-v="counter-step" data-name="${esc(name)}" data-amount="-1" aria-label="Remove one ${esc(name)} counter">−</button><button type="button" data-v="counter-step" data-name="${esc(name)}" data-amount="1" aria-label="Add one ${esc(name)} counter">+</button></div>`).join('') || '<span>No counters yet</span>'}</div>
    <div class="kw-mini-strip" role="group" aria-label="Keyword counters">${Object.entries(kwArt).map(([name, path]) => {
      const on = (c.counters[name] || 0) > 0;
      return `<button type="button" class="kw-mini-btn ${on ? 'is-on' : ''}" data-v="counter-step" data-name="${esc(name)}" data-amount="${on ? -c.counters[name] : 1}" title="${esc(name)}" aria-label="Toggle ${esc(name)} counter" aria-pressed="${on}"><img src="${esc(path)}" alt=""></button>`;
    }).join('')}</div>
    <form data-action="counter">
      <div class="counter-type-field">
        <label>Counter type<input id="counter-name" name="counterName" list="counter-types" placeholder="Type a counter name…" autocomplete="off" value="${esc(counterDraft.counterName)}" required maxlength="80"></label>
        <div class="counter-quick-types" role="group" aria-label="Quick counter types">${quickCounterTypes.map(name => `<button type="button" data-v="counter-type" data-name="${name}" aria-label="Use ${name} counters" aria-pressed="${counterDraft.counterName.trim().toLowerCase() === name.toLowerCase()}">${name}</button>`).join('')}</div>
      </div>
      <label>Number<input name="counterCount" type="number" aria-label="Counter quantity" value="${esc(counterDraft.counterCount)}" min="1" max="9999" required></label>
      <div class="action-pair"><button type="submit" value="1">Add counters</button><button type="submit" value="-1">Remove counters</button></div>
    </form>
  </section>`;
}

function openCounter(id, button) {
  const card = state.cards.find(c => c.id === id);
  if (!card || !T.allowed(state, viewer, card)) return;
  selected = id;
  if (compactMode()) {
    mobileSheet = 'counters';
    cardOpen = false;
    renderVisual();
    return;
  }
  const rect = button.getBoundingClientRect();
  counterAnchor = {
    x: Math.max(8, Math.min(window.innerWidth - 296, rect.right + 8)),
    y: Math.max(55, Math.min(window.innerHeight - 440, rect.top)),
  };
  counterCard = id;
  cardOpen = false;
  renderVisual();
  if (!coarseQuery.matches) $('counter-name')?.focus();
}

function visualInspector() {
  if (compactMode()) return '';
  const c = state.cards.find(x => x.id === selected);
  if (!cardOpen || !c) return '';
  const v = T.viewCard(state, viewer, c);
  const path = artPath(v);
  const can = T.allowed(state, viewer, c);
  const pt = VR ? VR.computeCardPowerToughness(v) : null;
  const hand = c.zone === 'hand' ? T.handCards(state, c.owner) : [];
  const handIndex = hand.findIndex(x => x.id === c.id);
  const handShift = c.zone === 'hand' && can && c.owner === viewer
    ? `<button type="button" data-v="hand-shift" data-dir="-1" ${handIndex <= 0 ? 'disabled' : ''}>← Earlier in hand</button><button type="button" data-v="hand-shift" data-dir="1" ${handIndex >= hand.length - 1 ? 'disabled' : ''}>Later in hand →</button>`
    : '';
  return `<aside class="card-peek" role="dialog" aria-modal="true" aria-label="Selected card">
    <button type="button" class="close-peek" data-v="close-card" aria-label="Close card inspector">×</button>
    ${path ? `<img class="zoom-face" src="${path}" alt="${esc(v.name)}">` : `<div class="zoom-back">${v.visible ? esc(v.name) : '✦<br>Hidden card'}</div>`}
    <div class="peek-content">
      <h2>${esc(v.name)}</h2>
      <p>${esc(c.zone)} · owner ${c.owner} / controller ${c.controller}${pt ? ` · <strong>${pt.power}/${pt.toughness}</strong>` : ''}</p>
      ${v.token && v.typeLine ? `<p class="token-details">${esc(v.typeLine)}${v.power !== null && v.power !== undefined ? ' · ' + esc(v.power) + '/' + esc(v.toughness) : ''}${v.loyalty ? ' · Loyalty ' + esc(v.loyalty) : ''}</p><p>${esc(v.rulesText || '')}</p>` : ''}
      ${Object.entries(v.counters).filter(([, a]) => a).map(([n, a]) => `<span class="peek-counter">${esc(n)} ×${a}</span>`).join('')}
      <div class="quick-actions">
        <button type="button" data-do="card-tap" ${!can ? 'disabled' : ''}>${c.tapped ? 'Untap' : 'Tap'} ↷</button>
        <button type="button" data-v="counter-picker" data-id="${c.id}" ${!can ? 'disabled' : ''}>Counters ⊕</button>
        ${c.zone === 'hand' ? `<button type="button" class="play-action" data-v="quick-move" data-zone="battlefield" ${!can ? 'disabled' : ''}>Play to battlefield</button>` : ''}
        ${c.zone === 'hand' ? '' : `<button type="button" data-v="quick-move" data-zone="hand" ${!can ? 'disabled' : ''}>To hand</button>`}
        ${c.zone === 'hand' ? '' : `<button type="button" data-v="quick-move" data-zone="battlefield" ${!can ? 'disabled' : ''}>To battlefield</button>`}
        <button type="button" data-v="quick-move" data-zone="graveyard" ${!can ? 'disabled' : ''}>To graveyard</button>
        <button type="button" data-v="quick-move" data-zone="exile" ${!can ? 'disabled' : ''}>To exile</button>
        <button type="button" data-v="reveal-all" data-id="${c.id}" ${!can ? 'disabled' : ''}>Reveal to table</button>
        ${handShift}
        ${c.commander ? `<button type="button" data-do="card-cast" ${!can ? 'disabled' : ''}>Record cast</button>` : ''}
        <button type="button" data-v="tools">All card tools ↗</button>
      </div>
      <p class="peek-hint">${can ? 'Double-click a permanent to tap or press T. Drag to reorder your hand, place cards on the grid, or stack identical cards. Effects resolve manually.' : 'Scouting this board shows public information only and never grants control.'}</p>
    </div>
  </aside>`;
}

// ---- Table-Actions ⌘K Command Palette ----

function buildTableCommands() {
  const modes = VR ? VR.getAvailableTabletopModes(presetVariantId()) : [];
  const active = T.active(state, viewer);
  const commands = [];
  for (const m of modes) {
    commands.push({ id: `mode:${m.id}`, group: 'Tabletop modes', label: m.label, keywords: m.id, run: () => switchMode(m.id) });
  }
  commands.push({
    id: 'scout:home',
    group: 'Seat scouting',
    label: 'Return to my seat (Space)',
    keywords: 'home space board',
    run: () => visit(T.player(state, viewer) ? viewer : state.players[0].id),
  });
  for (const pl of state.players) {
    commands.push({
      id: `scout:${pl.id}`,
      group: 'Seat scouting',
      label: `Scout ${pl.name} (${pl.id})`,
      keywords: `seat ${pl.team || ''}`,
      run: () => { switchMode('board'); visit(pl.id); },
    });
  }
  if (active) {
    commands.push(
      { id: 'act:draw', group: 'Table actions', label: 'Draw 1 card', keywords: 'library hand', run: () => doAction({ type: 'draw' }) },
      { id: 'act:untap', group: 'Table actions', label: 'Untap all permanents', keywords: 'untap step', run: () => doAction({ type: 'untap-all' }) },
      { id: 'act:pass', group: 'Table actions', label: 'Pass priority', keywords: 'stack priority', run: () => doAction({ type: 'pass-priority' }) },
      { id: 'act:resolve', group: 'Table actions', label: 'Resolve top of Stack (manual)', keywords: 'stack resolve', run: () => doAction({ type: 'resolve-top' }) },
      { id: 'act:phase', group: 'Table actions', label: 'Advance phase marker', keywords: 'turn phase', run: () => doAction({ type: 'phase-marker' }) },
      { id: 'act:turn', group: 'Table actions', label: 'Next turn marker', keywords: 'turn pass', run: () => doAction({ type: 'next-turn' }) },
      { id: 'act:shuffle', group: 'Table actions', label: 'Shuffle library', keywords: 'tutor library', run: () => doAction({ type: 'shuffle' }) }
    );
  }
  commands.push(
    { id: 'depth:1', group: 'Depth', label: 'Depth: Calm (essentials & blocking notices)', keywords: 'calm 1', run: () => setDepth(1) },
    { id: 'depth:2', group: 'Depth', label: 'Depth: Inspect (life rail & log)', keywords: 'inspect 2', run: () => setDepth(2) },
    { id: 'depth:3', group: 'Depth', label: 'Depth: Instrument (full diagnostics)', keywords: 'instrument 3', run: () => setDepth(3) },
    { id: 'util:guides', group: 'Table tools', label: 'Open Walkthroughs', keywords: 'scenarios guides', run: () => showTools(true) },
    { id: 'util:tools', group: 'Table tools', label: 'Open Manual tools workbench', keywords: 'workbench inspector', run: () => showTools(false) },
    { id: 'util:reset', group: 'Table tools', label: 'Reset local sample table', keywords: 'restart demo', run: () => $('reset').click() }
  );
  if (dashboardHref) {
    commands.push({
      id: 'ws:home',
      group: 'Workspace',
      label: 'Return to workspace Home',
      keywords: 'dashboard decks lab games',
      run: () => { location.href = dashboardHref; },
    });
  }
  return commands;
}

function filteredPaletteCommands() {
  const all = buildTableCommands();
  return VR ? VR.filterTableCommands(all, paletteQuery) : all;
}

function renderPalette() {
  if (!paletteOpen) return '';
  const items = filteredPaletteCommands();
  paletteIndex = items.length ? Math.max(0, Math.min(paletteIndex, items.length - 1)) : 0;
  return `<div class="palette-shade"><section class="palette-dialog" role="dialog" aria-modal="true" aria-label="Table actions command palette">
    <div class="palette-head">
      <input id="palette-input" type="search" aria-label="Search table modes and actions" placeholder="Search table modes, seats, actions…" value="${esc(paletteQuery)}" autocomplete="off">
      <button type="button" data-v="close-palette" aria-label="Close palette">Esc</button>
    </div>
    <div class="palette-list" id="palette-list" role="listbox">
      ${items.length ? items.map((cmd, i) => `<button type="button" class="palette-item ${i === paletteIndex ? 'is-active' : ''}" role="option" aria-selected="${i === paletteIndex}" data-v="run-cmd" data-index="${i}">
        <span class="palette-group">${esc(cmd.group)}</span>
        <span class="palette-label">${esc(cmd.label)}</span>
      </button>`).join('') : `<div class="palette-empty">No table actions match “${esc(paletteQuery)}”. Try: <strong>Stack</strong>, <strong>Private Tutor</strong>, <strong>Commander Damage</strong>, <strong>Depth</strong>, or <strong>Home</strong>.</div>`}
    </div>
  </section></div>`;
}

function updatePaletteList() {
  const list = $('palette-list');
  if (!list) return;
  const items = filteredPaletteCommands();
  paletteIndex = items.length ? Math.max(0, Math.min(paletteIndex, items.length - 1)) : 0;
  list.innerHTML = items.length
    ? items.map((cmd, i) => `<button type="button" class="palette-item ${i === paletteIndex ? 'is-active' : ''}" role="option" aria-selected="${i === paletteIndex}" data-v="run-cmd" data-index="${i}">
        <span class="palette-group">${esc(cmd.group)}</span>
        <span class="palette-label">${esc(cmd.label)}</span>
      </button>`).join('')
    : `<div class="palette-empty">No table actions match “${esc(paletteQuery)}”. Try: <strong>Stack</strong>, <strong>Private Tutor</strong>, <strong>Commander Damage</strong>, <strong>Depth</strong>, or <strong>Home</strong>.</div>`;
}

// ---- Grid & Carousel Sizing ----

let gridObserver;
const cardRatio = 680 / 488;

function gridFit(width, height, count, wide, tall, ideal) {
  const gap = 3, maxColumns = Math.max(count, Math.ceil(width / (ideal * 0.5)));
  let best = { size: 0, columns: 1, rows: count };
  for (let columns = 1; columns <= maxColumns; columns++) {
    const rows = Math.ceil(count / columns);
    const size = Math.min((width - (columns - 1) * gap) / (columns * wide), (height - (rows - 1) * gap) / (rows * tall));
    if (size > ideal * 1.12) continue;
    if (size > best.size + 0.1 || (Math.abs(size - best.size) <= 0.1 && columns > best.columns)) best = { size, columns, rows };
  }
  best.size = Math.max(1, Math.floor(best.size * 10) / 10);
  best.rows = Math.max(best.rows, Math.floor((height + gap) / (best.size * tall + gap)));
  return best;
}

function fitGrid(grid, ideal, height = grid.parentElement.clientHeight) {
  const cells = [...grid.querySelectorAll(':scope > .grid-cell')];
  const occupied = cells.filter(el => el.classList.contains('occupied'));
  const gallery = !cells.length;
  const items = gallery ? [...grid.querySelectorAll(':scope > .card-slot,:scope > .card')] : occupied;
  const count = gallery ? Math.max(1, items.length) : Math.max(1, ...occupied.map(el => Number(el.dataset.slot) + 2));
  const wide = Math.max(1, ...items.map(el => {
    const pile = el.querySelector('.land-stack');
    const depthVal = pile && !pile.classList.contains('expanded') ? Number(pile.style.getPropertyValue('--stack-depth')) : 0;
    return (el.matches('.tapped-slot') || el.querySelector('.tapped-slot') ? cardRatio : 1) + depthVal * 0.18;
  }));
  const tall = items.length && items.every(el => el.matches('.tapped-slot') || el.querySelector('.tapped-slot')) ? 1 : cardRatio;
  const fit = gridFit(grid.clientWidth, Math.max(40, height), count, wide, tall, ideal);
  grid.style.setProperty('--board-card', fit.size + 'px');
  grid.style.setProperty('--card-height', fit.size * cardRatio + 'px');
  grid.style.setProperty('--grid-columns', fit.columns);
  grid.style.setProperty('--grid-rows', fit.rows);
  if (!gallery) {
    const capacity = fit.columns * fit.rows, template = grid.querySelector('.vacant');
    if (template) {
      for (let slot = grid.children.length; slot < capacity; slot++) {
        const cell = template.cloneNode(true);
        cell.classList.remove('drag-over');
        cell.dataset.slot = slot;
        grid.append(cell);
      }
      while (grid.children.length > capacity && grid.lastElementChild.classList.contains('vacant')) grid.lastElementChild.remove();
    }
  }
  return { ...fit, tall };
}

function fitHand() {
  const dock = visualRoot.querySelector('.home-hand'), fan = dock?.querySelector('.hand-fan');
  if (!fan) return;
  const slots = [...fan.querySelectorAll('.hand-slot')];
  if (!slots.length) {
    handBrowse.key = '';
    updateHandNav();
    return;
  }
  if (compactMode()) {
    dock.style.removeProperty('--board-card');
    handBrowse.key = '';
    fan.classList.remove('hand-carousel');
    fan.classList.add('hand-scroll');
    fan.style.removeProperty('--hand-fade-left');
    fan.style.removeProperty('--hand-fade-right');
    let row = fan.querySelector('.hand-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'hand-row';
      row.append(...slots);
      fan.replaceChildren(row);
    }
    row.removeAttribute('style');
    for (const slot of slots) {
      slot.removeAttribute('style');
      slot.inert = false;
      slot.querySelector('.vcard')?.removeAttribute('aria-current');
    }
    dock.querySelector('.hand-browse-hint').hidden = true;
    updateHandNav();
    return;
  }
  fan.classList.remove('hand-scroll');
  dock.style.removeProperty('--board-card');
  const ideal = slots[0].querySelector('.vcard').offsetWidth || 100;
  const limit = Math.max(1, Math.min(820, dock.clientWidth - 20));
  const size = Math.min(ideal, limit);
  const available = Math.max(size, limit - size * 0.56);
  const step = Math.max(28, size * 0.55);
  const carousel = size + (slots.length - 1) * step > available;
  const key = viewer + '|' + state.preset + '|' + dock.dataset.owner + '|' + slots.map(el => el.dataset.handCard).join(',');
  if (carousel && handBrowse.key !== key) Object.assign(handBrowse, { key, index: Math.floor(slots.length / 2), delta: 0, at: 0, stepAt: 0 });
  if (!carousel) handBrowse.key = '';
  const edgePadding = Math.min(size * 0.36, limit / 4);
  const visibleRadius = Math.min((slots.length - 1) / 2, Math.max(0, (limit - size - 2 * edgePadding) / (2 * step)));
  handBrowse.step = step;
  handBrowse.min = carousel ? visibleRadius : 0;
  handBrowse.max = slots.length - 1 - handBrowse.min;
  handBrowse.index = Math.max(handBrowse.min, Math.min(handBrowse.max, handBrowse.index));
  const fade = Math.min(56, limit * 0.12);
  fan.style.setProperty('--hand-fade-left', carousel && handBrowse.index > handBrowse.min + 0.001 ? fade + 'px' : '0px');
  fan.style.setProperty('--hand-fade-right', carousel && handBrowse.index < handBrowse.max - 0.001 ? fade + 'px' : '0px');
  dock.style.setProperty('--board-card', size + 'px');
  fan.classList.toggle('hand-carousel', carousel);
  dock.querySelector('.hand-browse-hint').hidden = !carousel;
  if (!fan.querySelector('.hand-row')) {
    const row = document.createElement('div');
    row.className = 'hand-row';
    row.append(...slots);
    fan.replaceChildren(row);
  }
  const row = fan.firstElementChild;
  row.style.width = (carousel ? limit : size + (slots.length - 1) * step) + 'px';
  row.style.gridTemplateColumns = carousel ? '' : slots.length > 1 ? `repeat(${slots.length - 1},${step}px) ${size}px` : `${size}px`;
  slots.forEach((card, i) => {
    const distance = i - (carousel ? handBrowse.index : (slots.length - 1) / 2);
    // Anchor once, then move with the composited `translate` property (not `left`).
    card.style.left = carousel ? `calc(50% - ${size / 2}px)` : '';
    card.style.translate = carousel ? `${distance * step}px 0` : '';
    card.style.setProperty('--fan', Math.max(-12, Math.min(12, distance * 3)) + 'deg');
    card.style.setProperty('--lift', Math.min(20, Math.abs(distance) * 3) + 'px');
    card.style.zIndex = carousel ? String(100 - Math.round(Math.abs(distance))) : '';
    card.inert = carousel && Math.abs(distance) * step > (limit + size) / 2 + edgePadding;
    const button = card.querySelector('.vcard');
    if (carousel) button.setAttribute('aria-current', String(i === Math.round(handBrowse.index)));
    else button.removeAttribute('aria-current');
  });
  updateHandNav();
}

function fitCarousel() {
  const viewport = $('zone-carousel');
  if (!viewport) return;
  const items = [...viewport.querySelectorAll('.fan-card')];
  if (!items.length) return;
  const last = Math.max(0, items.length - 1);
  if (zoneActionCard) {
    const foundIdx = items.findIndex(el => el.dataset.fanCard === zoneActionCard);
    if (foundIdx >= 0) zonePage = foundIdx;
  }
  zonePage = zonePage === null ? last : Math.max(0, Math.min(zonePage, last));
  zoneActionCard = items[zonePage]?.dataset.fanCard || null;
  const width = items[0]?.offsetWidth || 150, step = width * 0.52;
  items.forEach((el, i) => {
    const distance = i - zonePage;
    el.style.transform = `translateX(calc(-50% + ${distance * step}px)) translateY(calc(-50% + ${Math.min(26, Math.abs(distance) * 8)}px)) rotate(${Math.max(-18, Math.min(18, distance * 5))}deg) scale(${i === zonePage ? 1 : 0.86})`;
    el.style.zIndex = String(100 - Math.abs(distance));
    el.classList.toggle('centered', i === zonePage);
    el.inert = Math.abs(distance) * step > viewport.clientWidth / 2 + width / 2;
    el.querySelector('.vcard')?.setAttribute('aria-current', String(i === zonePage));
  });
  const prev = visualRoot.querySelector('[data-v="zone-prev"]');
  const next = visualRoot.querySelector('[data-v="zone-next"]');
  if (prev) prev.disabled = zonePage === 0;
  if (next) next.disabled = zonePage >= last;
}

function fitZones() {
  clearCounterHover();
  fitHand();
  const compact = compactMode();
  const ideal = Math.min(200, window.innerWidth * (compact ? 0.22 : 0.095));
  const zoneCap = compact ? 50 : 116;
  for (const surface of visualRoot.querySelectorAll('.battle-surface')) {
    const right = surface.querySelector('.right-zones');
    const commanders = right.querySelectorAll('.command-spine .vcard').length;
    const lanes = surface.querySelector('.battle-lanes');
    const land = surface.querySelector('.land-bar');
    const landGrid = land?.querySelector('.land-grid');
    if (!lanes || !land || !landGrid) continue;
    const factor = (commanders + 2) * cardRatio + 1;
    const hasSelector = !!right.querySelector('select');
    let zoneSize = (lanes.clientHeight - 104 - commanders * 16 - (hasSelector ? (compact ? 62 : 40) : 0)) / factor;
    const tight = zoneSize < 38;
    right.classList.toggle('compact-zones', tight);
    if (tight) zoneSize = (lanes.clientHeight - 20 - (hasSelector ? (compact ? 56 : 18) : 0)) / factor;
    surface.style.setProperty('--zone-card', Math.max(1, Math.min(ideal, zoneCap, zoneSize)) + 'px');
    const landFit = fitGrid(landGrid, ideal, Math.max(40, lanes.clientHeight * 0.36 - 20));
    land.style.height = landFit.rows * (landFit.size * landFit.tall + 3) + 22 + 'px';
    const mainGrid = surface.querySelector('.battle-grid-zone .card-grid');
    if (mainGrid) fitGrid(mainGrid, ideal);
  }
  fitCarousel();
  for (const grid of document.querySelectorAll('.workspace .zone-cards')) {
    if (grid.clientWidth) fitGrid(grid, 65, grid.clientHeight);
  }
}

function updateHandNav() {
  const dock = visualRoot.querySelector('.home-hand'), nav = dock?.querySelector('.hand-nav'), fan = dock?.querySelector('.hand-fan');
  if (!nav || !fan) return;
  const [prev, next] = nav.children;
  if (compactMode()) {
    const max = fan.scrollWidth - fan.clientWidth;
    nav.hidden = max <= 2;
    prev.disabled = fan.scrollLeft <= 1;
    next.disabled = fan.scrollLeft >= max - 1;
  } else {
    const carousel = fan.classList.contains('hand-carousel');
    nav.hidden = !carousel;
    prev.disabled = !carousel || handBrowse.index <= handBrowse.min + 0.001;
    next.disabled = !carousel || handBrowse.index >= handBrowse.max - 0.001;
  }
}

// ---- Modals & Focus Management ----

function currentModal() {
  const settings = visualRoot.querySelector('.demo-settings');
  const pick = (kind, sel) => {
    const el = typeof sel === 'string' ? visualRoot.querySelector(sel) : sel;
    return el ? { kind, el } : null;
  };
  if (paletteOpen) return pick('palette', '.palette-dialog');
  if (mobileSheet && compactMode()) return pick('msheet', '.msheet');
  if (counterCard) return pick('counter', '.counter-picker');
  if (cardOpen) return pick('card', '.card-peek');
  if (document.body.classList.contains('tools-open')) return pick('tools', document.querySelector('body>.workspace'));
  if (settings?.open) return pick('settings', settings);
  return null;
}

function closeSettings() {
  const settings = visualRoot.querySelector('.demo-settings');
  if (!settings?.open) return false;
  settings.open = false;
  syncModal();
  return true;
}

function closeTopModal() {
  if (paletteOpen) { paletteOpen = false; paletteQuery = ''; renderVisual(); return true; }
  if (mobileSheet && compactMode()) { mobileSheet = null; renderVisual(); return true; }
  if (counterCard) { counterCard = null; renderVisual(); return true; }
  if (cardOpen) { cardOpen = false; renderVisual(); return true; }
  if (document.body.classList.contains('tools-open')) { document.body.classList.remove('tools-open', 'guides-open'); renderVisual(); return true; }
  return closeSettings();
}

function syncModal(activeSelector = null) {
  const modal = currentModal();
  const modalSettings = modal?.kind === 'settings' && compactMode();
  const blocksBoard = !!modal && (modal.kind !== 'settings' || modalSettings);
  for (const child of visualRoot.children) {
    child.inert = blocksBoard && child !== modal.el && !child.contains(modal.el) && !(modal.kind === 'tools' && child.matches('.close-tools'));
  }
  const kind = modal?.kind || null;
  if (kind !== lastModalKind) {
    if (kind && !lastModalKind) modalReturn = lastActivator;
    if (kind) {
      const el = modal.el;
      const target = kind === 'palette'
        ? $('palette-input')
        : kind === 'tools'
          ? visualRoot.querySelector('.close-tools')
          : (!coarseQuery.matches && el.querySelector('input:not([type=checkbox]),select')) || el.querySelector('button') || el;
      if (target) {
        if (target === el && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    } else if (lastModalKind) {
      if (!focusDescribed(modalReturn, visualRoot)) visualRoot.querySelector('.back-link,.v-brand')?.focus();
      modalReturn = null;
    }
    lastModalKind = kind;
  } else if (activeSelector) {
    focusDescribed(activeSelector, kind === 'tools' ? document : visualRoot);
  }
}

// ---- Mode, Depth & Navigation Helpers ----

function setDepth(nextDepth) {
  depth = VR ? VR.normalizeDepthLevel(nextDepth, 2) : [1, 2, 3].includes(nextDepth) ? nextDepth : 2;
  saveStoredDepth(depth);
  renderVisual();
}

function switchMode(nextMode) {
  const vid = presetVariantId();
  const resolved = VR ? VR.resolveTabletopMode(vid, nextMode) : nextMode;
  const leavingTutor = activeMode === 'tutor' && resolved !== 'tutor' && state.looks.includes(viewer);
  activeMode = resolved;
  cardOpen = false;
  counterCard = null;
  mobileSheet = null;
  if (resolved === 'tutor') {
    libraryQuery = '';
    tutorSelection.clear();
    if (T.active(state, viewer) && !state.looks.includes(viewer)) {
      doAction({ type: 'search' });
    } else {
      renderVisual();
    }
    if (!coarseQuery.matches) $('library-query')?.focus();
    return;
  }
  if (leavingTutor) {
    doAction({ type: 'end-search' });
    return;
  }
  if (resolved === 'fan') {
    if (!fanSeat || !T.player(state, fanSeat)) fanSeat = focusSeat;
    zonePage = null;
    zoneActionCard = null;
  }
  renderVisual();
}

function visit(id) {
  if (activeMode === 'tutor' && state.looks.includes(viewer)) {
    activeMode = 'board';
    focusSeat = id;
    doAction({ type: 'end-search' });
    return;
  }
  handScrollLeft = 0;
  focusSeat = id;
  fanSeat = id;
  cardOpen = false;
  counterCard = null;
  renderVisual();
}

function cycleSeat(direction) {
  const i = state.players.findIndex(x => x.id === focusSeat);
  visit(state.players[(i + direction + state.players.length) % state.players.length].id);
}

function showTools(guides = false) {
  paletteOpen = false;
  mobileSheet = null;
  counterCard = null;
  cardOpen = false;
  document.body.classList.add('tools-open');
  document.body.classList.toggle('guides-open', guides);
  renderVisual();
}

// ---- Main Render ----

function renderVisual() {
  clearCounterHover();
  if (pointerDrag) clearDrag();
  const toolbar = document.querySelector('.toolbar');
  const prevFan = visualRoot.querySelector('.hand-scroll');
  const prevChips = visualRoot.querySelector('.scout-chips');
  const prevSettings = visualRoot.querySelector('.demo-settings');
  if (prevFan) handScrollLeft = prevFan.scrollLeft;
  if (prevChips) chipScrollLeft = prevChips.scrollLeft;
  const settingsKeep = !!prevSettings?.open && prevSettings.contains(document.activeElement);
  const activeSelector = visualRoot.contains(document.activeElement) ? describeEl(document.activeElement) : null;

  if (previousViewer !== viewer) {
    focusSeat = state.players.some(p => p.id === viewer) ? viewer : state.players[0].id;
    previousViewer = viewer;
    cardOpen = false;
    counterCard = null;
    mobileSheet = null;
    tutorSelection.clear();
    handScrollLeft = 0;
  }
  if (!state.players.some(p => p.id === focusSeat)) focusSeat = state.players[0].id;

  const vid = presetVariantId();
  activeMode = VR ? VR.resolveTabletopMode(vid, activeMode) : activeMode;
  const modes = VR ? VR.getAvailableTabletopModes(vid) : [];
  const meta = presetMeta();
  const p = T.player(state, focusSeat);
  const me = T.player(state, viewer);
  const own = focusSeat === viewer;
  const canAct = T.active(state, viewer);
  const stackCount = stackItemsList().length;
  const turnLabel = state.players.find(x => x.id === state.turn)?.name || (meta.teamCount ? `Team ${state.turn}` : state.turn);
  const hasThresholdAlert = T.thresholdNotices(state).some(n => n.severity === 'threshold');
  const hasElimAlert = Boolean(state.pending) || state.players.some(x => x.status === 'cleanup');

  document.documentElement.dataset.depth = String(depth);
  visualRoot.dataset.depth = String(depth);
  document.body.classList.toggle('scouting', !own);
  document.body.classList.toggle('team-combat', activeMode === 'team');

  visualRoot.innerHTML = `
    <header class="v-header tbar">
      <div class="tbar-left">
        ${dashboardHref ? `<a class="back-link" href="${dashboardHref}" aria-label="Back to workspace Home"><span aria-hidden="true">‹</span><span class="back-text">Home</span></a>` : ''}
        <div class="v-brand" tabindex="-1">
          <span class="brand-logo" aria-hidden="true">D</span>
          <div class="game-title-block">
            <strong>Sample table · Turn ${state.turnNumber || 1}</strong>
            <span class="game-sub">${esc(meta.summary)} · ${esc(turnLabel)}’s turn</span>
            <span class="companion-sub">Companion board · full table on desktop/tablet</span>
          </div>
        </div>
      </div>

      <div class="phase-track" role="group" aria-label="Turn phase track">
        ${phaseShort.map((label, i) => `<button type="button" class="${i === state.phase ? 'on' : i < state.phase ? 'past' : ''}" data-v="phase" data-phase="${i}" aria-current="${i === state.phase ? 'step' : 'false'}" ${!canAct ? 'disabled' : ''}>${label}</button>`).join('')}
        <button type="button" class="phase-next-turn" data-do="next-turn" title="Advance to next turn" aria-label="Next turn" ${!canAct ? 'disabled' : ''}>Turn ›</button>
      </div>

      <div class="tbar-pills">
        <span class="pill pill-dev">In development</span>
        <span class="pill pill-manual">Manual resolution</span>
      </div>

      <div class="v-header-right">
        <button type="button" class="kbtn" data-v="palette" aria-label="Open table actions palette" aria-keyshortcuts="Meta+K Control+K /">
          <span>Table actions…</span><kbd>⌘K</kbd>
        </button>
        <div class="seg depth-dial" role="group" aria-label="Depth dial">
          ${[[1, 'Calm'], [2, 'Inspect'], [3, 'Instrument']].map(([lvl, lbl]) => `<button type="button" class="${depth === lvl ? 'on' : ''}" data-v="depth" data-depth="${lvl}" aria-pressed="${depth === lvl}">${lbl}</button>`).join('')}
        </div>
        <button type="button" class="util-btn" data-v="guides" aria-label="Walkthroughs">Guides</button>
        <button type="button" class="util-btn" data-v="tools" aria-label="Manual tools">Tools</button>
        <details class="demo-settings">
          <summary aria-label="Table settings">⚙</summary>
          <div id="demo-controls" role="dialog" aria-label="Table settings" ${compactMode() ? 'aria-modal="true"' : ''}>
            <div class="settings-head"><strong>Table settings</strong><button type="button" data-v="close-settings" aria-label="Close settings">×</button></div>
            <p><strong>In development · Manual resolution.</strong> Local single-tab demo that resets on reload. <b>Acting seat</b> controls which player you act as and what hidden cards you can see; scouting seats never changes it.</p>
            ${vid === 'ffa' ? `<label class="ffa-seats-label">FFA seat count (2–6)<select id="ffa-seats" data-v="ffa-seats" aria-label="FFA seat count">${[2, 3, 4, 5, 6].map(n => `<option value="${n}" ${state.players.length === n ? 'selected' : ''}>${n} seats</option>`).join('')}</select></label>` : ''}
          </div>
        </details>
      </div>
    </header>

    <nav class="tmodes" aria-label="Tabletop modes">
      ${modes.map(m => {
        let badge = '';
        if (m.id === 'stack') badge = ` <b class="mode-badge tnum">${stackCount}</b>`;
        if (m.id === 'cmd' && hasThresholdAlert) badge = ' <b class="mode-badge is-rose">!</b>';
        if (m.id === 'elim' && hasElimAlert) badge = ' <b class="mode-badge is-lumen">!</b>';
        return `<button type="button" class="tmode-btn ${activeMode === m.id ? 'on' : ''}" data-v="mode" data-mode="${m.id}" aria-current="${activeMode === m.id ? 'page' : 'false'}">${esc(m.label)}${badge}</button>`;
      }).join('')}
      <span class="tmodes-spacer"></span>
      <span class="acting-pill ${own ? '' : 'is-scouting'}">Acting: <strong>${esc(me?.name || 'Spectator')}</strong>${!own ? ` · scouting ${esc(p.name)}` : ''}</span>
    </nav>

    ${calmAlertsBar()}

    <div class="visual-layout">
      <main class="board-stage">
        ${seatStrip(p)}
        <div class="stage-content">${stageView(p)}</div>
        ${activeMode === 'board' ? `
          ${renderMobileCompanionBar(p)}
          <div class="bottom-dock">
            <div class="identity-dock">
              <div class="player-identity"><strong>${esc(p.name)}</strong><span>${esc(relation(p))}${p.team ? ' · Team ' + esc(p.team) : ''}</span></div>
              <div class="life-orb">
                <button type="button" data-v="life-direct" data-seat="${p.id}" data-amount="-1" aria-label="Lose one life" ${!canAct ? 'disabled' : ''}>−</button>
                <b class="tnum">${seatLife(p)}</b>
                <button type="button" data-v="life-direct" data-seat="${p.id}" data-amount="1" aria-label="Gain one life" ${!canAct ? 'disabled' : ''}>+</button>
                <span>${p.team ? 'TEAM LIFE' : 'LIFE'}${seatPoison(p) > 0 ? ` · ☠ ${seatPoison(p)}` : ''}</span>
              </div>
            </div>
            <div class="hand-column">
              ${handView(p)}
              <div class="phase-status" role="status" title="${esc(notice)}">${esc(notice)}</div>
            </div>
            ${actionDock()}
          </div>
        ` : `<div class="mode-status-bar" role="status">${esc(notice)}</div>`}
      </main>
      ${renderRightRail()}
    </div>

    <div id="counter-flyout" class="counter-flyout" hidden aria-hidden="true"></div>
    ${catalogLists()}
    ${visualInspector()}
    ${counterPicker()}
    ${renderMobileBottomSheet()}
    ${renderPalette()}
    <button type="button" class="close-tools" data-v="close-tools">Close tools ×</button>
  `;

  gridObserver?.disconnect();
  fitZones();
  gridObserver = new ResizeObserver(fitZones);
  visualRoot.querySelectorAll('.battle-surface,.hand-column,.fan-stage').forEach(el => gridObserver.observe(el));

  const controls = $('demo-controls');
  if (controls && toolbar) {
    controls.append(toolbar);
    controls.insertAdjacentHTML('beforeend', '<a class="art-credit" href="tabletop-art/README.md" target="_blank">Card artwork © Wizards / artists · via Scryfall</a>');
  }
  if ($('viewer')?.parentElement?.firstChild) {
    $('viewer').parentElement.firstChild.textContent = 'Acting seat (demo)';
  }
  if (settingsKeep) visualRoot.querySelector('.demo-settings').open = true;

  const fan = visualRoot.querySelector('.hand-scroll');
  if (fan) fan.scrollLeft = handScrollLeft;
  const chips = visualRoot.querySelector('.scout-chips');
  if (chips) {
    chips.scrollLeft = chipScrollLeft;
    const cur = chips.querySelector('.on');
    if (cur) {
      const left = cur.offsetLeft, right = left + cur.offsetWidth;
      if (left < chips.scrollLeft) chips.scrollLeft = Math.max(0, left - 8);
      else if (right > chips.scrollLeft + chips.clientWidth) chips.scrollLeft = right - chips.clientWidth + 8;
    }
  }
  updateHandNav();
  syncModal(activeSelector);
}

const renderLogic = render;
render = function () {
  const bench = document.querySelector('body>.workspace');
  const benchFocus = bench?.contains(document.activeElement) ? describeEl(document.activeElement) : null;
  renderLogic();
  renderVisual();
  if (benchFocus && document.body.classList.contains('tools-open')) focusDescribed(benchFocus, bench);
};

compactQuery.addEventListener('change', () => {
  if (!compactMode()) mobileSheet = null;
  renderVisual();
});

// ---- Event Handlers ----

visualRoot.addEventListener('click', e => {
  const b = e.target.closest('[data-v]');
  if (!b || b.disabled) return;
  switch (b.dataset.v) {
    case 'mode': switchMode(b.dataset.mode); break;
    case 'depth': setDepth(Number(b.dataset.depth)); break;
    case 'palette': paletteOpen = !paletteOpen; paletteQuery = ''; paletteIndex = 0; renderVisual(); break;
    case 'close-palette': paletteOpen = false; paletteQuery = ''; renderVisual(); break;
    case 'run-cmd': {
      const items = filteredPaletteCommands();
      const cmd = items[Number(b.dataset.index)];
      paletteOpen = false;
      paletteQuery = '';
      if (cmd) cmd.run();
      else renderVisual();
      break;
    }
    case 'visit': visit(b.dataset.seat); break;
    case 'prev': cycleSeat(-1); break;
    case 'next': cycleSeat(1); break;
    case 'home': visit(T.player(state, viewer) ? viewer : state.players[0].id); break;
    case 'land-stack':
      expandedPiles.has(b.dataset.group) ? expandedPiles.delete(b.dataset.group) : expandedPiles.add(b.dataset.group);
      renderVisual();
      break;
    case 'undo': $('undo').click(); break;
    case 'card': {
      if (performance.now() < ignoreCardClickUntil) return;
      if (activeMode === 'fan' && b.closest('[data-fan-index]')) {
        zonePage = Number(b.closest('[data-fan-index]').dataset.fanIndex);
        zoneActionCard = b.dataset.id;
        renderVisual();
        return;
      }
      const clickedCard = state.cards.find(x => x.id === b.dataset.id);
      const isDouble =
        e.detail === 2 &&
        e.pointerType === 'mouse' &&
        lastCardClick?.id === b.dataset.id &&
        Math.hypot(e.clientX - lastCardClick.x, e.clientY - lastCardClick.y) < 8;
      selected = b.dataset.id;
      lastCardClick = e.pointerType === 'mouse' && e.detail === 1 ? { id: selected, x: e.clientX, y: e.clientY } : null;
      counterCard = null;
      if (compactMode()) {
        mobileSheet = 'card';
        cardOpen = false;
        render();
      } else if (isDouble && clickedCard?.zone === 'battlefield' && T.allowed(state, viewer, clickedCard, 'tap_permanents')) {
        cardOpen = false;
        doAction({ type: 'tap', card: clickedCard.id });
      } else if (activeMode === 'board' && clickedCard?.zone === 'battlefield') {
        // Select on the Personal Board without blocking keyboard shortcuts (T to tap, A/D to scout, Space home).
        cardOpen = false;
        render();
      } else {
        cardOpen = true;
        render();
      }
      break;
    }
    case 'inspect-selected':
      if (selected) {
        if (compactMode()) mobileSheet = 'card';
        else cardOpen = true;
        renderVisual();
      }
      break;
    case 'close-card': cardOpen = false; renderVisual(); break;
    case 'tools': showTools(false); break;
    case 'guides': showTools(true); break;
    case 'close-tools': document.body.classList.remove('tools-open', 'guides-open'); renderVisual(); break;
    case 'phase': doAction({ type: 'phase-marker', phase: Number(b.dataset.phase) }); break;
    case 'untap-all': doAction({ type: 'untap-all' }); break;
    case 'pass-priority': doAction({ type: 'pass-priority' }); break;
    case 'resolve-top': doAction({ type: 'resolve-top' }); break;
    case 'resolve-stack': doAction({ type: 'resolve', entry: Number(b.dataset.entry) }); break;
    case 'open-tutor': switchMode('tutor'); break;
    case 'open-fan':
      fanSeat = b.dataset.seat;
      fanZone = b.dataset.zone === 'exile' ? 'exile' : 'graveyard';
      zonePage = null;
      zoneActionCard = null;
      switchMode('fan');
      break;
    case 'fan-pile':
      fanZone = b.dataset.zone === 'exile' ? 'exile' : 'graveyard';
      zonePage = null;
      zoneActionCard = null;
      renderVisual();
      break;
    case 'zone-move':
      if (!b.dataset.id) break;
      zoneActionCard = null;
      doAction({ type: 'zone-move', card: b.dataset.id, zone: b.dataset.zone });
      break;
    case 'zone-prev': zonePage = Math.max(0, (zonePage || 0) - 1); zoneActionCard = null; renderVisual(); break;
    case 'zone-next': zonePage = (zonePage || 0) + 1; zoneActionCard = null; renderVisual(); break;
    case 'tutor-quick':
      doAction({ type: 'tutor', cards: [b.dataset.id], destination: tutorDestination, keepOpen: true });
      break;
    case 'tutor-move': {
      const ids = [...tutorSelection];
      const result = doAction({ type: 'tutor', cards: ids, destination: tutorDestination, keepOpen: true });
      if (result.changed) tutorSelection.clear();
      break;
    }
    case 'tutor-shuffle-close':
      activeMode = 'board';
      tutorSelection.clear();
      doAction({ type: 'shuffle' });
      break;
    case 'cd-step':
      doAction({ type: 'commander-direct', source: b.dataset.source, target: b.dataset.target, team: b.dataset.team || null, amount: Number(b.dataset.amount) });
      break;
    case 'life-direct':
      doAction({ type: 'life-direct', target: b.dataset.seat, amount: Number(b.dataset.amount) });
      break;
    case 'poison-direct':
      doAction({ type: 'poison-direct', target: b.dataset.seat, amount: Number(b.dataset.amount) });
      break;
    case 'pin-elim':
      doAction({ type: 'pinnacle-demo-elim', target: b.dataset.seat, reason: 'local demo' });
      break;
    case 'pin-reset':
      doAction({ type: 'pinnacle-demo-reset' });
      break;
    case 'cleanup-self':
      doAction({ type: 'cleanup-self', target: viewer });
      break;
    case 'org-cleanup':
      doAction({ type: 'cleanup-self', target: b.dataset.seat });
      break;
    case 'delegate-cap':
      doAction({ type: 'delegate-toggle', to: delegateTarget, capability: b.dataset.cap });
      break;
    case 'run-delegated':
      doAction({ type: 'delegated-action', from: b.dataset.from, capability: b.dataset.cap });
      break;
    case 'log-view':
      logView = b.dataset.role;
      renderVisual();
      break;
    case 'counter-picker': openCounter(b.dataset.id, b); break;
    case 'close-counter': counterCard = null; renderVisual(); break;
    case 'counter-type':
      counterDraft.counterName = b.dataset.name;
      visualRoot.querySelector('.counter-picker [name=counterName]').value = b.dataset.name;
      updateQuickCounterTypes();
      visualRoot.querySelector('.counter-picker [name=counterCount]')?.focus();
      break;
    case 'counter-step':
      doAction({ type: 'counter', card: counterCard, name: b.dataset.name, amount: Number(b.dataset.amount) });
      break;
    case 'quick-counter':
      if (selected) doAction({ type: 'counter', card: selected, name: b.dataset.name, amount: Number(b.dataset.amount) });
      break;
    case 'sheet-counter':
      doAction({ type: 'counter', card: b.dataset.id, name: b.dataset.name, amount: Number(b.dataset.amount) });
      break;
    case 'reveal-all':
      doAction({ type: 'reveal', card: b.dataset.id, to: 'all' });
      break;
    case 'quick-move': {
      const result = doAction({ type: 'move', card: selected, zone: b.dataset.zone });
      if (result.changed && compactMode()) { mobileSheet = null; renderVisual(); }
      break;
    }
    case 'hand-shift': {
      const hand = T.handCards(state, state.cards.find(c => c.id === selected)?.owner);
      const i = hand.findIndex(c => c.id === selected);
      const dir = Number(b.dataset.dir);
      if (i >= 0) doAction({ type: 'reorder', card: selected, before: dir < 0 ? hand[i - 1]?.id : hand[i + 2]?.id });
      break;
    }
    case 'hand-prev':
    case 'hand-next': {
      const dir = b.dataset.v === 'hand-prev' ? -1 : 1;
      const fan = visualRoot.querySelector('.hand-scroll');
      if (fan) fan.scrollBy({ left: dir * fan.clientWidth * 0.75, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      else { handBrowse.index += dir * 3; fitHand(); }
      break;
    }
    case 'mobile-sheet':
      mobileSheet = b.dataset.sheet;
      renderVisual();
      break;
    case 'close-mobile-sheet':
      mobileSheet = null;
      renderVisual();
      break;
    case 'close-settings': closeSettings(); break;
  }
});

visualRoot.addEventListener('toggle', e => {
  if (e.target.matches?.('.demo-settings')) syncModal();
}, true);

function updateQuickCounterTypes() {
  for (const button of visualRoot.querySelectorAll('[data-v=counter-type]')) {
    button.setAttribute('aria-pressed', String(button.dataset.name.toLowerCase() === counterDraft.counterName.trim().toLowerCase()));
  }
}

visualRoot.addEventListener('focusin', e => {
  if (e.target.matches('#token-type,#counter-name')) e.target.select();
});

visualRoot.addEventListener('change', e => {
  if (e.target.dataset.v === 'personal-zone-seat') visit(e.target.value);
  if (e.target.dataset.v === 'fan-seat') { fanSeat = e.target.value; zonePage = null; zoneActionCard = null; renderVisual(); }
  if (e.target.dataset.v === 'delegate-target') { delegateTarget = e.target.value; renderVisual(); }
  if (e.target.dataset.v === 'ffa-seats') {
    const n = VR ? VR.validateFfaSeats(e.target.value) : Number(e.target.value) || 4;
    state = T.seed(n === 6 ? 'six' : 'commander', n);
    visualFixture();
    viewer = 'A';
    focusSeat = 'A';
    selected = 'A-3';
    history = [];
    render();
  }
  if (e.target.id === 'tutor-destination') { tutorDestination = e.target.value; renderVisual(); }
  if (e.target.dataset.tutorCard) {
    const id = e.target.dataset.tutorCard;
    if (tutorSelection.has(id)) tutorSelection.delete(id);
    else tutorSelection.add(id);
    const selEl = $('tutor-selected');
    if (selEl) selEl.textContent = String(tutorSelection.size);
    const mvBtn = $('tutor-move');
    if (mvBtn) mvBtn.disabled = !tutorSelection.size;
    e.target.closest('.tutor-row')?.classList.toggle('is-chosen', tutorSelection.has(id));
  }
  if (e.target.name === 'tokenType' && $('custom-token-fields')) {
    $('custom-token-fields').hidden = !customToken(e.target.value);
  }
  if (e.target.closest('.action-dock') && e.target.name) actionDraft[e.target.name] = e.target.value;
});

visualRoot.addEventListener('input', e => {
  if (e.target.id === 'palette-input') {
    paletteQuery = e.target.value;
    paletteIndex = 0;
    updatePaletteList();
    return;
  }
  if (e.target.id === 'library-query' && activeMode === 'tutor') {
    libraryQuery = e.target.value;
    const shown = tutorLibraryCards();
    const list = $('tutor-list');
    if (list) list.innerHTML = renderTutorListHtml(shown);
    const countEl = $('tutor-count');
    if (countEl) countEl.textContent = `${shown.length} shown · ${T.zoneCards(state, viewer, 'library').length} in library`;
    return;
  }
  if (e.target.closest('.action-dock') && e.target.name) actionDraft[e.target.name] = e.target.value;
  if (e.target.closest('.counter-picker') && e.target.name) {
    counterDraft[e.target.name] = e.target.value;
    if (e.target.name === 'counterName') updateQuickCounterTypes();
  }
  if (e.target.name === 'tokenName' || e.target.name === 'tokenType') e.target.setCustomValidity('');
  if (e.target.name === 'tokenType') {
    if ($('custom-token-fields')) $('custom-token-fields').hidden = !customToken(e.target.value);
    e.target.title = e.target.value;
  }
});

visualRoot.addEventListener('submit', e => {
  const form = e.target;
  if (!form.dataset.action) return;
  e.preventDefault();
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  if (form.dataset.action === 'draw' || form.dataset.action === 'mill') {
    doAction({ type: form.dataset.action, count: Number(values.get(form.dataset.action + 'Count')) });
  }
  if (form.dataset.action === 'token') {
    const type = String(values.get('tokenType'));
    const custom = customToken(type);
    const preset = selectedToken(type);
    if (!custom && !preset) {
      form.elements.tokenType.setCustomValidity('Choose a token variant from the list, or choose Custom…');
      form.elements.tokenType.reportValidity();
      return;
    }
    const name = custom ? String(values.get('tokenName')).trim() : preset.name;
    if (!name) {
      form.elements.tokenName.setCustomValidity('Enter a token name.');
      form.elements.tokenName.reportValidity();
      return;
    }
    if (preset) actionDraft.tokenType = preset.label || preset.name;
    doAction({ type: 'token', preset: preset?.id, name, kind: preset?.kind || values.get('tokenKind'), count: Number(values.get('tokenCount')) });
  }
  if (form.dataset.action === 'stack-note') {
    const text = String(values.get('stackNote') || '').trim();
    const kind = String(values.get('stackKind') || 'Spell');
    const target = String(values.get('stackTarget') || '').trim();
    doAction({ type: 'stack', kind, target: target ? `→ ${target}` : '', text });
  }
  if (form.dataset.action === 'counter') {
    doAction({ type: 'counter', card: counterCard, name: String(values.get('counterName')).trim(), amount: Number(values.get('counterCount')) * Number(e.submitter?.value || 1) });
  }
  if (form.dataset.action === 'sheet-custom-counter' && selected) {
    doAction({ type: 'counter', card: selected, name: String(values.get('counterName')).trim(), amount: 1 });
  }
});

visualRoot.addEventListener('wheel', e => {
  const hand = e.target.closest('.hand-carousel');
  if (hand && !cardOpen && !counterCard && !paletteOpen && !document.body.classList.contains('tools-open') && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const delta = (horizontal ? e.deltaX : -e.deltaY) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
    if (!delta) return;
    const now = performance.now();
    if (now - handBrowse.at > 160 || Math.sign(delta) !== Math.sign(handBrowse.delta)) handBrowse.delta = 0;
    handBrowse.at = now;
    handBrowse.delta += delta;
    if (Math.abs(handBrowse.delta) < 40 || now - handBrowse.stepAt < 90) return;
    clearCounterHover();
    handBrowse.index += Math.sign(handBrowse.delta);
    fitHand();
    handBrowse.delta = 0;
    handBrowse.stepAt = now;
    return;
  }
  if (activeMode === 'fan' && !counterCard && !cardOpen && !paletteOpen && !e.ctrlKey && !e.metaKey && e.target.closest('.fan-stage')) {
    e.preventDefault();
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const delta = (horizontal ? e.deltaX : -e.deltaY) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
    if (!delta) return;
    const now = performance.now();
    if (now - carouselWheelAt > 160 || Math.sign(delta) !== Math.sign(carouselWheelDelta)) carouselWheelDelta = 0;
    carouselWheelAt = now;
    carouselWheelDelta += delta;
    if (Math.abs(carouselWheelDelta) < 40 || now - carouselWheelStepAt < 90) return;
    zonePage = (zonePage || 0) + Math.sign(carouselWheelDelta);
    zoneActionCard = null;
    renderVisual();
    carouselWheelDelta = 0;
    carouselWheelStepAt = now;
  }
}, { passive: false });

document.addEventListener('click', e => {
  let dismiss = null;
  const settings = visualRoot.querySelector('.demo-settings');
  if (paletteOpen) {
    if (!e.target.closest('.palette-dialog')) dismiss = () => { paletteOpen = false; paletteQuery = ''; renderVisual(); };
  } else if (mobileSheet && compactMode()) {
    if (!e.target.closest('.msheet')) dismiss = () => { mobileSheet = null; renderVisual(); };
  } else if (counterCard) {
    if (!e.target.closest('.counter-picker')) dismiss = () => { counterCard = null; renderVisual(); };
  } else if (cardOpen) {
    if (e.target.closest('.card-peek')) return;
    dismiss = () => {
      const doubleClick = e.detail === 2 && e.pointerType === 'mouse' && lastCardClick?.id === selected && Math.hypot(e.clientX - lastCardClick.x, e.clientY - lastCardClick.y) < 6;
      const card = doubleClick && state.cards.find(c => c.id === selected);
      lastCardClick = null;
      cardOpen = false;
      if (card?.zone === 'battlefield' && T.allowed(state, viewer, card, 'tap_permanents')) doAction({ type: 'tap', card: card.id });
      else renderVisual();
    };
  } else if (document.body.classList.contains('tools-open')) {
    if (!e.target.closest('.workspace,.close-tools')) dismiss = () => { document.body.classList.remove('tools-open', 'guides-open'); renderVisual(); };
  } else if (settings?.open && !e.target.closest('.demo-settings')) {
    if (compactMode()) dismiss = closeSettings;
    else closeSettings();
  }
  if (dismiss) {
    e.preventDefault();
    e.stopImmediatePropagation();
    dismiss();
  }
}, true);

// Keyboard shortcuts: ⌘K/Ctrl+K, /, A/D/Arrows, Space home, T tap toggle.
// All table shortcuts are strictly suspended when an input, select, textarea, or dialog has focus.
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    paletteOpen = !paletteOpen;
    paletteQuery = '';
    paletteIndex = 0;
    renderVisual();
    return;
  }
  if (e.key === 'Escape') {
    if (!e.defaultPrevented && closeTopModal()) e.preventDefault();
    return;
  }
  if (paletteOpen) {
    const items = filteredPaletteCommands();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      paletteIndex = items.length ? Math.min(items.length - 1, paletteIndex + 1) : 0;
      updatePaletteList();
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      paletteIndex = Math.max(0, paletteIndex - 1);
      updatePaletteList();
      return;
    }
    if (e.key === 'Enter' && items[paletteIndex]) {
      e.preventDefault();
      const cmd = items[paletteIndex];
      paletteOpen = false;
      paletteQuery = '';
      cmd.run();
      return;
    }
    return;
  }
  const modal = currentModal();
  if (e.key === 'Tab' && modal && (modal.kind !== 'settings' || compactMode())) {
    const scope = modal.kind === 'settings' ? $('demo-controls') : modal.el;
    const stops = [...scope.querySelectorAll('button,a[href],input,select,textarea,summary,[tabindex]')].filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length && !el.closest('[inert]'));
    if (modal.kind === 'tools') stops.unshift(visualRoot.querySelector('.close-tools'));
    const index = stops.indexOf(document.activeElement);
    if (stops.length && (index < 0 || (e.shiftKey ? index === 0 : index === stops.length - 1))) {
      e.preventDefault();
      stops[e.shiftKey ? stops.length - 1 : 0].focus();
    }
    return;
  }
  // Suspend all board shortcuts whenever an input, textarea, select, or dialog has focus.
  if (
    e.target.closest('input,textarea,select,summary,[contenteditable="true"],[role="dialog"],dialog') ||
    modal ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey
  ) {
    return;
  }
  if (e.key === '/') {
    e.preventDefault();
    paletteOpen = true;
    paletteQuery = '';
    paletteIndex = 0;
    renderVisual();
    return;
  }
  if (activeMode === 'fan' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    zonePage = (zonePage || 0) + (e.key === 'ArrowLeft' ? -1 : 1);
    zoneActionCard = null;
    renderVisual();
    return;
  }
  if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
    e.preventDefault();
    cycleSeat(-1);
    return;
  }
  if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
    e.preventDefault();
    cycleSeat(1);
    return;
  }
  if (e.code === 'Space' && !e.target.closest('button,a')) {
    e.preventDefault();
    visit(T.player(state, viewer) ? viewer : state.players[0].id);
    return;
  }
  if (e.key.toLowerCase() === 't') {
    const card = state.cards.find(c => c.id === selected);
    if (card && card.zone === 'battlefield' && T.allowed(state, viewer, card, 'tap_permanents')) {
      e.preventDefault();
      doAction({ type: 'tap', card: card.id });
    }
  }
});

// ---- Drag & Drop + Touch Swipe (Preserved) ----

function handInsertion(z, x, cardId, y) {
  const rows = [...z.querySelectorAll('.hand-row')];
  const row = rows.reduce((best, el) => {
    const r = el.getBoundingClientRect(), distance = Math.abs(y - (r.top + r.height / 2));
    return !best || distance < best.distance ? { el, distance } : best;
  }, null)?.el;
  if (!row) return;
  const slots = [...row.querySelectorAll('[data-hand-card]')].filter(el => el.dataset.handCard !== cardId);
  const rect = row.getBoundingClientRect();
  const before = slots.find((el, i) => {
    const next = slots[i + 1], exposed = next ? next.offsetLeft - el.offsetLeft : el.offsetWidth;
    return x < rect.left + el.offsetLeft + exposed / 2;
  });
  if (before) return before.dataset.handCard;
  return rows.slice(rows.indexOf(row) + 1).flatMap(el => [...el.querySelectorAll('[data-hand-card]')]).find(el => el.dataset.handCard !== cardId)?.dataset.handCard;
}

function dropCard(c, z, x, y) {
  if (!c || !z) return;
  if (c.owner !== z.dataset.owner && ['hand', 'library', 'graveyard', 'exile', 'command'].includes(z.dataset.drop)) {
    notice = 'Move this card to its owner’s personal zone.';
    renderVisual();
    return;
  }
  const controller = T.player(state, c.controller);
  if (z.dataset.drop === 'battlefield' && c.controller !== z.dataset.owner && (!z.dataset.team || controller?.team !== z.dataset.team)) {
    notice = 'Use the card tools to offer control to another player. Organization does not transfer control.';
    renderVisual();
    return;
  }
  if (z.dataset.drop === 'hand' && c.zone === 'hand') {
    doAction({ type: 'reorder', card: c.id, before: handInsertion(z, x, c.id, y) });
    return;
  }
  if (z.dataset.drop === 'battlefield') {
    if (z.dataset.stack === c.id) return;
    expandedPiles.clear();
    doAction({ type: c.zone === 'battlefield' ? 'arrange' : 'move', card: c.id, zone: 'battlefield', lane: z.dataset.lane, slot: z.dataset.slot === undefined ? undefined : Number(z.dataset.slot), stack: z.dataset.stack, combined: !!z.dataset.team });
    return;
  }
  doAction({ type: 'move', card: c.id, zone: z.dataset.drop });
}

function dragTarget(x, y) {
  return document.elementFromPoint(x, y)?.closest('[data-drop]');
}

function markDragTarget(zone, x, y) {
  document.querySelectorAll('.drag-over,.hand-insert').forEach(el => el.classList.remove('drag-over', 'hand-insert'));
  if (zone?.dataset.drop === 'hand') {
    const before = handInsertion(zone, x, pointerDrag.id, y);
    const slot = before ? [...zone.querySelectorAll('[data-hand-card]')].find(el => el.dataset.handCard === before) : null;
    if (slot) slot.classList.add('hand-insert');
    else zone.classList.add('drag-over');
  } else {
    zone?.classList.add('drag-over');
  }
}

let pointerDrag = null, ignoreCardClickUntil = 0;
function clearDrag() {
  pointerDrag?.ghost?.remove();
  pointerDrag = null;
  document.body.classList.remove('dragging-card');
  document.querySelectorAll('.drag-over,.hand-insert').forEach(x => x.classList.remove('drag-over', 'hand-insert'));
}

visualRoot.addEventListener('pointerdown', e => {
  if (e.target.closest('.palette-shade,.msheet-backdrop,.fan-stage')) return;
  const card = e.target.closest('.vcard');
  if (e.pointerType === 'touch' || e.button !== 0 || card?.dataset.canDrag !== 'true') return;
  pointerDrag = { id: card.dataset.id, card, x: e.clientX, y: e.clientY, pointerId: e.pointerId, started: false };
});

visualRoot.addEventListener('pointermove', e => {
  const d = pointerDrag;
  if (!d || d.pointerId !== e.pointerId) return;
  if (!d.started && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return;
  if (!d.started) {
    clearCounterHover();
    d.started = true;
    d.card.setPointerCapture(e.pointerId);
    d.ghost = d.card.cloneNode(true);
    d.ghost.classList.add('drag-ghost');
    d.ghost.style.width = d.card.offsetWidth + 'px';
    visualRoot.append(d.ghost);
    document.body.classList.add('dragging-card');
    if ($('hover-zoom')) $('hover-zoom').hidden = true;
  }
  e.preventDefault();
  d.ghost.style.left = e.clientX - 30 + 'px';
  d.ghost.style.top = e.clientY - 35 + 'px';
  markDragTarget(dragTarget(e.clientX, e.clientY), e.clientX, e.clientY);
});

visualRoot.addEventListener('pointerup', e => {
  const d = pointerDrag;
  if (!d || d.pointerId !== e.pointerId) return;
  if (!d.started) { clearDrag(); return; }
  e.preventDefault();
  ignoreCardClickUntil = performance.now() + 250;
  const zone = dragTarget(e.clientX, e.clientY), c = state.cards.find(x => x.id === d.id);
  d.card.releasePointerCapture(e.pointerId);
  clearDrag();
  cardOpen = false;
  dropCard(c, zone, e.clientX, e.clientY);
});
visualRoot.addEventListener('pointercancel', clearDrag);

let swipe = null;
visualRoot.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || !e.isPrimary) return;
  if (e.target.closest('.fan-stage')) swipe = { kind: 'zone', id: e.pointerId, x: e.clientX, y: e.clientY };
  else if (e.target.closest('.hand-carousel')) swipe = { kind: 'hand', id: e.pointerId, x: e.clientX, index: handBrowse.index, moved: false };
});
visualRoot.addEventListener('pointermove', e => {
  if (swipe?.kind !== 'hand' || swipe.id !== e.pointerId) return;
  const dx = e.clientX - swipe.x;
  if (!swipe.moved && Math.abs(dx) < 10) return;
  swipe.moved = true;
  visualRoot.querySelector('.hand-carousel')?.classList.add('swiping');
  clearCounterHover();
  handBrowse.index = Math.max(handBrowse.min, Math.min(handBrowse.max, swipe.index - dx / (handBrowse.step || 60)));
  fitHand();
});
function endSwipe(e) {
  const s = swipe;
  if (!s || s.id !== e.pointerId) return;
  swipe = null;
  if (s.kind === 'hand') {
    visualRoot.querySelector('.hand-carousel')?.classList.remove('swiping');
    if (s.moved) {
      ignoreCardClickUntil = performance.now() + 250;
      handBrowse.index = Math.max(handBrowse.min, Math.min(handBrowse.max, Math.round(handBrowse.index)));
      fitHand();
    }
  } else if (e.type === 'pointerup') {
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4 && zonePage !== null) {
      ignoreCardClickUntil = performance.now() + 300;
      zonePage += dx < 0 ? 1 : -1;
      zoneActionCard = null;
      renderVisual();
    }
  }
}
visualRoot.addEventListener('pointerup', endSwipe);
visualRoot.addEventListener('pointercancel', endSwipe);

visualRoot.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  if (cardOpen || counterCard || paletteOpen || document.body.classList.contains('tools-open') || document.body.classList.contains('dragging-card')) return;
  const b = e.target.closest('.vcard');
  if (!b) return;
  const c = state.cards.find(x => x.id === b.dataset.id);
  if (!c) return;
  const v = T.viewCard(state, viewer, c), path = artPath(v);
  showCounterHover(v, b);
  const zoom = $('hover-zoom');
  if (!zoom || !path) return;
  zoom.innerHTML = `<img src="${path}" alt="${esc(v.name)}">`;
  zoom.hidden = false;
});
visualRoot.addEventListener('pointerout', e => {
  const slot = e.target.closest('.card-slot');
  if (slot && !slot.contains(e.relatedTarget)) {
    clearCounterHover();
    const zoom = $('hover-zoom');
    if (zoom) zoom.hidden = true;
  }
});

$('preset').addEventListener('change', () => {
  visualFixture();
  focusSeat = 'A';
  cardOpen = false;
  counterCard = null;
  mobileSheet = null;
  tutorSelection.clear();
  expandedPiles.clear();
  activeMode = VR ? VR.resolveTabletopMode(presetVariantId(), activeMode) : 'board';
  render();
});

// Quick-launch URL parameters: ?preset=commander|six|two|three|pinnacle|ffa|2hg|3hg|pin&seats=2..6&depth=1|2|3&mode=...&walkthroughs=1
(function applyLaunchParams() {
  const launch = VR
    ? VR.parseTabletopLaunchParams(location.search, loadStoredDepth())
    : { presetId: 'ffa', tabletopPresetId: 'commander', seats: 4, depth: loadStoredDepth(), mode: 'board', walkthroughs: false };
  depth = launch.depth;
  if (launch.tabletopPresetId !== state.preset || (launch.presetId === 'ffa' && launch.seats !== state.players.length)) {
    state = T.seed(launch.tabletopPresetId, launch.seats);
    visualFixture();
    viewer = 'A';
    focusSeat = 'A';
    selected = 'A-3';
    history = [];
  }
  activeMode = launch.mode;
  if (activeMode === 'tutor' && T.active(state, viewer) && !state.looks.includes(viewer)) {
    const res = T.reduce(state, { type: 'search', actor: viewer });
    if (res.changed) state = res.state;
  }
  render();
  if (launch.walkthroughs) showTools(true);
})();
