// Three visual studies on the existing prototype route: ?variant=A (Focus), B (Duel), C (Atlas).
// QUESTION: Does a card-first board with seat scouting make manual Commander feel playable?
// Throwaway, in-memory UI over the existing manual-action model. Browsing is never a seat change.
const visualRoot = document.createElement('div');
visualRoot.id = 'visual-tabletop';
document.body.prepend(visualRoot);
const variants = {A:'Focus', B:'Duel', C:'Atlas'};
let variant = new URLSearchParams(location.search).get('variant') || 'A';
if (!variants[variant]) variant = 'A';
let focusSeat = 'A', cardOpen = false, openZone = null, previousViewer = viewer;
let libraryQuery='';
const expandedPiles=new Set();
const artKeys = {
  'Aesi, Tyrant of Gyre Strait':'aesi', 'Giada, Font of Hope':'giada',
  'Krenko, Mob Boss':'krenko', 'Muldrotha, the Gravetide':'muldrotha',
  'Yuriko, the Tiger’s Shadow':'yuriko', "Yuriko, the Tiger's Shadow":'yuriko',
  'Wilhelt, the Rotcleaver':'wilhelt', 'Forest':'forest', 'Island':'island',
  'Sol Ring':'sol-ring', 'Llanowar Elves':'llanowar-elves', 'Arcane Signet':'arcane-signet',
  'Counterspell':'counterspell', 'Cultivate':'cultivate', 'Evolving Wilds':'evolving-wilds',
  'Elvish Mystic':'elvish-mystic', 'Rampant Growth':'rampant-growth',
  'Thrasios, Triton Hero':'thrasios', 'Tymna the Weaver':'tymna'
};
const phases = ['Untap','Upkeep','Draw','Main phase','Combat','Second main','End step'];
function artPath(v) {
  if (!v.visible) return '';
  const key = v.name === 'Forest' && v.print === 'Sunlit' ? 'forest-sunlit' : artKeys[v.name];
  return key ? 'tabletop-art/' + key + '.jpg' : '';
}
function visualFixture() {
  state.players.forEach(p => {
    for (let i=8;i<=11;i++) state.cards.find(c=>c.id===p.id+'-'+i).zone='hand';
    for (const i of [12,14,16,17]) state.cards.find(c=>c.id===p.id+'-'+i).zone='battlefield';
    const signet=state.cards.find(c=>c.id===p.id+'-14');
    signet.name='Arcane Signet';signet.kind='artifact';
  });
  notice='Your board is home. Browse the table with A / D or ← / →. Space returns home. Click a card for manual actions.';
}
visualFixture();
function visualCard(c, extra='') {
  const v=T.viewCard(state,viewer,c), path=artPath(v), counters=Object.entries(v.counters).filter(([,n])=>n);
  return `<span class="card-slot ${c.tapped?'tapped-slot':''}"><button class="vcard ${v.visible?'face':'cardback'} ${c.tapped?'is-tapped':''} ${selected===c.id&&cardOpen?'is-selected':''} ${c.phased?'is-phased':''} ${extra}" data-v="card" data-id="${c.id}" data-can-drag="${T.allowed(state,viewer,c)&&(c.zone!=='hand'||c.owner===viewer)}" draggable="false" aria-label="${esc(v.visible?v.name:'Face-down card')} · ${esc(c.zone)} · ${c.controller}${c.tapped?' · tapped':''}" style="--tilt:0deg">
    ${path?`<img src="${path}" alt="${esc(v.name)}" draggable="false">`:v.visible?`<span class="fallback-art">✧</span><strong>${esc(v.name)}</strong>`:'<span class="back-glyph">✦</span><span class="back-word">DECKLAB</span>'}
    ${v.visible?`<span class="card-caption">${esc(v.name)}</span>`:''}
    ${counters.length?`<span class="v-counter">${counters.map(([n,a])=>esc(n)+' ×'+a).join(' · ')}</span>`:''}
    ${v.damage?`<span class="v-damage">${v.damage} damage</span>`:''}
    ${c.tapped?'<span class="tap-badge">↷</span>':''}
    ${c.owner!==c.controller?`<span class="owner-badge">Owner ${c.owner} → ${c.controller}</span>`:T.player(state,c.controller)?.team?`<span class="owner-badge">${c.controller} · ${esc(T.player(state,c.controller).name)}</span>`:''}
  </button></span>`;
}
function seatLife(p) {return p.team ? state.teams[p.team].life : p.life;}
function relation(p) {
  const me=T.player(state,viewer);
  if(p.id===viewer) return 'Your seat';
  if(me?.team&&me.team===p.team) return 'Teammate';
  if(state.preset==='pinnacle'&&me) return state.originalOpponents[me.id].includes(p.id)?'Opponent':'Neighbor';
  return me?'Opponent':'Player';
}
function boardMembers(p,combined=false) {return combined&&p.team?state.players.filter(x=>x.team===p.team):[p];}
function pileView(group) {
  const expanded=expandedPiles.has(group.key),cards=expanded?[group.cards[0]]:group.cards;
  if(group.cards.length===1)return visualCard(cards[0]);
  return `<div class="land-stack ${expanded?'expanded':''} ${cards[0].tapped?'tapped-stack':''}" style="--stack-depth:${Math.min(cards.length-1,4)}" aria-label="${group.cards.length} ${esc(cards[0].name)} cards"><div class="land-layers">${cards.map((c,i)=>`<div class="land-layer" style="--layer:${Math.min(i,4)}">${visualCard(c)}</div>`).join('')}</div><button class="land-stack-toggle" data-v="land-stack" data-group="${esc(group.key)}" aria-label="${expanded?'Collapse':'Expand'} ${group.cards.length} ${esc(cards[0].name)} cards">${group.cards.length} × ${expanded?'−':'↔'}</button></div>`;
}
function laneGrid(cards,lane,p,combined) {
  const piles=T.boardLayout(state,viewer,cards,lane),cells=new Map(piles.map(g=>[g.slot,g]));
  for(const group of piles)if(expandedPiles.has(group.key))for(const c of group.cards.slice(1)){
    let slot=0;while(cells.has(slot))slot++;cells.set(slot,{key:c.id,cards:[c],slot});
  }
  const count=Math.max(2,...[...cells.keys()].map(i=>i+2));
  const attrs=`data-drop="battlefield" data-lane="${lane}" data-owner="${p.id}" ${combined?`data-team="${p.team}"`:''}`;
  return `<div class="${lane==='main'?'battle-grid-zone':'land-bar'}" ${attrs} aria-label="${esc(combined?p.team:p.name)} ${lane==='main'?'battlefield grid':'lands'}"><div class="card-grid ${lane==='lands'?'land-grid':''}">${Array.from({length:count},(_,slot)=>{
    const group=cells.get(slot);
    return `<div class="grid-cell ${group?'occupied':'vacant'}" ${attrs} data-slot="${slot}" ${group?`data-stack="${group.cards[0].id}"`:''} aria-label="${lane==='main'?'Battlefield':'Land'} slot ${slot+1}${group?'':', empty'}">${group?pileView(group):'<span class="grid-plus" aria-hidden="true">+</span>'}</div>`;
  }).join('')}</div></div>`;
}
function zonePile(p, zone, label) {
  const cards=state.cards.filter(c=>c.owner===p.id&&c.zone===zone), top=cards.at(-1), v=top&&T.viewCard(state,viewer,top), image=v&&artPath(v);
  return `<button class="zone-pile ${zone}" data-v="zone" data-seat="${p.id}" data-zone="${zone}" aria-label="${p.name} ${label}, ${cards.length} cards" data-drop="${zone}" data-owner="${p.id}">
    <span class="pile-face ${zone==='library'?'pattern':''}">${image?`<img class="pile-image" src="${image}" alt="${esc(v.name)}" draggable="false">`:zone==='library'?'✦':zone==='graveyard'?'◇':'⊘'}</span><span class="pile-count">${cards.length}</span><span>${label}</span></button>`;
}
function battlefield(p, compact=false, combined=false) {
  const members=boardMembers(p,combined), ids=members.map(x=>x.id), permanents=state.cards.filter(c=>c.zone==='battlefield'&&ids.includes(c.controller));
  const cmd=state.cards.filter(c=>ids.includes(c.owner)&&c.zone==='command');
  return `<section class="battle-surface ${compact?'compact':''} ${combined?'team-surface':''}" style="--seat-hue:${state.players.indexOf(p)*51+145}" aria-label="${esc(combined?p.team:p.name)} battlefield">
    <div class="surface-etch" aria-hidden="true">✧</div>
    <div class="surface-top"><span>${combined?esc(p.team)+' team · '+members.map(x=>esc(x.name)).join(' / '):esc(p.name)+'’s battlefield'+(p.team?' · '+esc(p.team)+' team':'')}</span><span>${permanents.length} permanents ${combined?'· attacked as a group':''}</span></div>
    <div class="battle-lanes">${laneGrid(permanents,'main',p,combined)}${laneGrid(permanents,'lands',p,combined)}</div>
    <div class="right-zones"><div class="command-spine" data-drop="command" data-owner="${p.id}"><div class="zone-label">Command <span>${cmd.length}</span></div>${cmd.map(c=>`<div>${visualCard(c)}<span class="tax-label">${c.owner} · tax +${(state.casts[c.id]||0)*2}</span></div>`).join('')||'<span class="empty-lane">Commander in play</span>'}</div>
    <div class="zone-spine">${members.length>1?`<label>Personal zones<select data-v="personal-zone-seat">${members.map(x=>`<option value="${x.id}" ${x.id===p.id?'selected':''}>${x.name}</option>`).join('')}</select></label>`:''}${zonePile(p,'library','Library')}${zonePile(p,'graveyard','Graveyard')}${zonePile(p,'exile','Exile')}</div></div>
  </section>`;
}
function handView(p, own=false) {
  const cards=T.handCards(state,p.id), access=T.handAccess(state,viewer,p.id);
  return `<section class="hand-dock ${own?'home-hand':'away-hand'}" data-drop="hand" data-owner="${p.id}" aria-label="${esc(p.name)} hand"><div class="hand-label"><strong>${own?'Your hand':esc(p.name)+'’s hand'}</strong><span>${cards.length} cards · ${own?'Drag to reorder':access?'Visible to you':'Identities hidden'}</span></div><div class="hand-fan" style="--hand-size:${cards.length}">${cards.map((c,i)=>`<div class="hand-slot" data-hand-card="${c.id}" style="--fan:${(i-(cards.length-1)/2)*3}deg;--lift:${Math.abs(i-(cards.length-1)/2)*3}px">${visualCard(c)}</div>`).join('')||'<span class="empty-lane">No cards in hand</span>'}</div></section>`;
}
function minimap() {
  const n=state.players.length,teamSize=T.presets[state.preset].teamSize;
  return `<div class="table-map ${teamSize?'team-map':''}">${teamSize?'<div class="map-side side-Sun"><span>SUN</span></div><div class="map-side side-Moon"><span>MOON</span></div>':'<div class="map-ring"></div>'}<div class="map-center"><span>${teamSize?'VS':'TABLE'}</span>${teamSize?'':`<strong>${n} seats</strong>`}</div>${state.players.map((p,i)=>{
    const angle=Math.PI/2+i*2*Math.PI/n, teammates=state.players.filter(x=>x.team===p.team), index=teammates.indexOf(p);
    const x=teamSize?50+(index-(teamSize-1)/2)*29:50+36*Math.cos(angle), y=teamSize?(p.team==='Sun'?76:21):48+34*Math.sin(angle);
    return `<button class="map-seat ${focusSeat===p.id?'focused':''} ${viewer===p.id?'home':''} ${p.status!=='active'?'eliminated':''} ${p.team?'team-'+p.team:''}" data-v="visit" data-seat="${p.id}" style="left:${x}%;top:${y}%" aria-label="Visit ${p.name} · ${seatLife(p)} life · ${relation(p)}" aria-pressed="${focusSeat===p.id}"><b>${p.id}</b><span>${esc(p.name)}${viewer===p.id?' •':''}</span></button>`;
  }).join('')}</div>`;
}
function visualInspector() {
  const c=state.cards.find(c=>c.id===selected);if(!cardOpen||!c)return '';
  const v=T.viewCard(state,viewer,c), path=artPath(v), can=T.allowed(state,viewer,c);
  return `<aside class="card-peek" aria-label="Selected card"><button class="close-peek" data-v="close-card" aria-label="Close card inspector">×</button>${path?`<img class="zoom-face" src="${path}" alt="${esc(v.name)}">`:`<div class="zoom-back">${v.visible?esc(v.name):'✦<br>Hidden card'}</div>`}<div class="peek-content"><h2>${esc(v.name)}</h2><p>${esc(c.zone)} · owner ${c.owner} / controller ${c.controller}</p>${Object.entries(v.counters).map(([n,a])=>`<span class="peek-counter">${esc(n)} ×${a}</span>`).join('')}
    <div class="quick-actions"><button data-do="card-tap" ${!can?'disabled':''}>${c.tapped?'Untap':'Tap'} ↷</button><button data-v="add-counter" ${!can?'disabled':''}>+1/+1 counter</button><button data-v="quick-move" data-zone="hand" ${!can?'disabled':''}>To hand</button><button data-v="quick-move" data-zone="battlefield" ${!can?'disabled':''}>To battlefield</button><button data-v="quick-move" data-zone="graveyard" ${!can?'disabled':''}>To graveyard</button>${c.commander?`<button data-do="card-cast" ${!can?'disabled':''}>Record cast</button>`:''}<button data-v="tools">All card tools ↗</button></div><p class="peek-hint">${can?'Double-click a permanent to tap. Drag to reorder your hand, place cards on the grid, or stack identical cards. Effects resolve manually.':'Browsing this board does not grant control or reveal hidden cards.'}</p></div></aside>`;
}
function librarySearching(p) {return openZone?.zone==='library'&&p?.id===viewer&&T.active(state,viewer)&&state.looks.includes(viewer);}
function zoneGalleryCards() {
  if(!openZone)return [];
  const cards=state.cards.filter(c=>c.owner===openZone.seat&&c.zone===openZone.zone);
  return librarySearching(T.player(state,openZone.seat))?cards.filter(c=>T.viewCard(state,viewer,c).name.toLowerCase().includes(libraryQuery.trim().toLowerCase())):cards;
}
function closeZone() {
  const searching=librarySearching(T.player(state,openZone?.seat));
  openZone=null;cardOpen=false;libraryQuery='';
  if(searching)doAction({type:'end-search'});else renderVisual();
}
function visualZone() {
  if(!openZone)return '';
  const p=T.player(state,openZone.seat);if(!p)return '';
  const cards=state.cards.filter(c=>c.owner===p.id&&c.zone===openZone.zone),visible=cards.filter(c=>T.canSee(state,viewer,c));
  const ownLibrary=openZone.zone==='library'&&p.id===viewer&&T.active(state,viewer),searching=librarySearching(p),shown=zoneGalleryCards();
  return `<div class="zone-shade"><section class="zone-dialog" role="dialog" aria-modal="true" aria-label="${p.name} ${openZone.zone}"><div class="zone-dialog-head"><div><span class="v-eyebrow">${esc(p.name)} · ${cards.length} cards</span><h2>${esc(openZone.zone)}</h2></div><button data-v="close-zone" aria-label="Close zone">×</button></div><p>${searching?'Your library is visible only to you. The table can see that you are viewing it.':visible.length===cards.length?'Cards visible to your seat.':'Hidden identities stay hidden. Browsing a board does not change your permissions.'}</p>
    ${ownLibrary?`<div class="library-tools">${searching?`<label>Find a card<input id="library-query" type="search" value="${esc(libraryQuery)}" placeholder="Card name…" autocomplete="off"></label><button data-v="finish-search">Done viewing</button><button data-v="shuffle-finish">Shuffle & finish</button>`:'<button data-v="search-library">Find cards</button><span>Reveal your library privately to find a card.</span>'}</div>`:''}
    <span id="zone-result-count" class="zone-result-count">${shown.length} cards</span><div class="zone-gallery" id="zone-gallery">${shown.map(c=>visualCard(c)).join('')||'<span>No matching cards.</span>'}</div></section></div>`;
}
function stageView(p,me) {
  if(p.team&&state.phase===4){
    return `<div class="combat-overview" aria-label="Combined Giant combat boards">${Object.keys(state.teams).map(team=>{
      const representative=p.team===team?p:state.players.find(x=>x.team===team);
      return `<div class="combat-side"><div class="combat-heading">${esc(team)} team <span>${state.teams[team].life} life · group attacks & defense</span></div>${battlefield(representative,true,true)}</div>`;
    }).join('')}</div>`;
  }
  if(variant==='C')return `<div class="atlas-grid">${state.players.map(x=>`<div class="atlas-seat ${x.id===focusSeat?'atlas-focused':''}"><button class="atlas-visit" data-v="visit" data-seat="${x.id}">${esc(x.name)} <span>${seatLife(x)} life · Visit →</span></button>${battlefield(x,true)}</div>`).join('')}</div>`;
  if(variant==='B'){
    const other=p.id===viewer?(state.players.find(x=>x.id!==viewer&&(!me?.team||x.team!==me.team))||p):p;
    return `<div class="duel-grid"><div>${handView(other)}${battlefield(other,true)}</div><div><div class="duel-label">${me?'Your battlefield':'Public view'}</div>${battlefield(me||p,true)}</div></div>`;
  }
  return `${p.id!==viewer?handView(p):''}${battlefield(p)}`;
}
let gridObserver;
const cardRatio=680/488;
// Fit the full logical grid, including deliberately empty positions, into its zone.
function gridFit(width,height,count,wide,tall,ideal) {
  const gap=3,maxColumns=Math.max(count,Math.ceil(width/(ideal*.5)));
  let best={size:0,columns:1,rows:count};
  for(let columns=1;columns<=maxColumns;columns++){
    const rows=Math.ceil(count/columns);
    const size=Math.min((width-(columns-1)*gap)/(columns*wide),(height-(rows-1)*gap)/(rows*tall));
    if(size>ideal*1.12)continue;
    if(size>best.size+.1||Math.abs(size-best.size)<=.1&&columns>best.columns)best={size,columns,rows};
  }
  best.size=Math.max(1,Math.floor(best.size*10)/10);
  best.rows=Math.max(best.rows,Math.floor((height+gap)/(best.size*tall+gap)));
  return best;
}
function fitGrid(grid,ideal,height=grid.parentElement.clientHeight) {
  const cells=[...grid.querySelectorAll(':scope > .grid-cell')],occupied=cells.filter(el=>el.classList.contains('occupied'));
  const gallery=!cells.length,items=gallery?[...grid.querySelectorAll(':scope > .card-slot,:scope > .card')]:occupied;
  const count=gallery?Math.max(1,items.length):Math.max(1,...occupied.map(el=>Number(el.dataset.slot)+2));
  const wide=Math.max(1,...items.map(el=>{
    const pile=el.querySelector('.land-stack'),depth=pile&&!pile.classList.contains('expanded')?Number(pile.style.getPropertyValue('--stack-depth')):0;
    return (el.matches('.tapped-slot')||el.querySelector('.tapped-slot')?cardRatio:1)+depth*.18;
  }));
  const tall=items.length&&items.every(el=>el.matches('.tapped-slot')||el.querySelector('.tapped-slot'))?1:cardRatio;
  const fit=gridFit(grid.clientWidth,height,count,wide,tall,ideal);
  grid.style.setProperty('--board-card',fit.size+'px');
  grid.style.setProperty('--card-height',(fit.size*cardRatio)+'px');
  grid.style.setProperty('--grid-columns',fit.columns);
  grid.style.setProperty('--grid-rows',fit.rows);
  if(!gallery){
    const capacity=fit.columns*fit.rows,template=grid.querySelector('.vacant');
    for(let slot=grid.children.length;slot<capacity;slot++){
      const cell=template.cloneNode(true);cell.classList.remove('drag-over');cell.dataset.slot=slot;
      cell.setAttribute('aria-label',(grid.classList.contains('land-grid')?'Land':'Battlefield')+' slot '+(slot+1)+', empty');grid.append(cell);
    }
    while(grid.children.length>capacity&&grid.lastElementChild.classList.contains('vacant'))grid.lastElementChild.remove();
  }
  return {...fit,tall};
}
function fitZones() {
  const ideal=Math.min(216,window.innerWidth*.104);
  for(const surface of visualRoot.querySelectorAll('.battle-surface')){
    const right=surface.querySelector('.right-zones'),commanders=right.querySelectorAll('.command-spine .vcard').length;
    const lanes=surface.querySelector('.battle-lanes'),land=surface.querySelector('.land-bar'),landGrid=land.firstElementChild;
    const factor=(commanders+2)*cardRatio+1,hasSelector=!!right.querySelector('select');
    let zoneSize=(lanes.clientHeight-112-commanders*16-(hasSelector?40:0))/factor;
    const compact=zoneSize<40;right.classList.toggle('compact-zones',compact);
    if(compact)zoneSize=(lanes.clientHeight-20-(hasSelector?18:0))/factor;
    surface.style.setProperty('--zone-card',Math.max(1,Math.min(ideal,132,zoneSize))+'px');
    const landFit=fitGrid(landGrid,ideal,Math.max(1,lanes.clientHeight*.41-3));
    land.style.height=(landFit.rows*(landFit.size*landFit.tall+3))+'px';
    fitGrid(surface.querySelector('.battle-grid-zone .card-grid'),ideal);
  }
  const gallery=$('zone-gallery');if(gallery)fitGrid(gallery,135,gallery.clientHeight);
  for(const grid of document.querySelectorAll('.workspace .zone-cards'))if(grid.clientWidth)fitGrid(grid,65,grid.clientHeight);
}
function renderVisual() {
  if(pointerDrag)clearDrag();
  const toolbar=document.querySelector('.toolbar');
  if(previousViewer!==viewer){focusSeat=state.players.some(p=>p.id===viewer)?viewer:state.players[0].id;previousViewer=viewer;cardOpen=false;openZone=null;}
  if(!state.players.some(p=>p.id===focusSeat))focusSeat=state.players[0].id;
  const p=T.player(state,focusSeat),me=T.player(state,viewer),own=focusSeat===viewer,combat=!!p.team&&state.phase===4;
  const turn=state.players.find(x=>x.id===state.turn)?.name||state.turn;
  document.body.dataset.variant=variant;
  document.body.classList.toggle('scouting',!own);
  document.body.classList.toggle('team-combat',combat);
  visualRoot.innerHTML=`<header class="v-header"><div class="v-brand"><span class="brand-symbol">✦</span> DECKLAB <span class="v-development">In development</span></div><div class="board-context"><strong>${combat?'Team combat':own?'Your battlefield':esc(p.name)+'’s battlefield'}</strong><span>${esc(T.presets[state.preset].name)}${!own?' · scouting as '+esc(me?.name||'spectator'):''}</span></div><div class="board-nav"><button data-v="prev" aria-label="Previous board">← <kbd>A</kbd></button><button data-v="home" class="home-button">⌂ Home <kbd>Space</kbd></button><button data-v="next" aria-label="Next board"><kbd>D</kbd> →</button></div><div class="v-header-right"><button data-v="combat-toggle" ${!T.active(state,viewer)?'disabled':''}>${state.phase===4?'Leave combat':'Enter combat'}</button><button data-v="guides">Walkthroughs</button><button data-v="tools">Manual tools</button><details class="demo-settings"><summary aria-label="Prototype settings">⚙</summary><div id="demo-controls"><p>In development · local sample table. Your seat controls privacy; browsing does not change it.</p><div class="visual-switcher" aria-label="Visual layout studies">${Object.entries(variants).map(([k,n])=>`<button class="${variant===k?'active':''}" data-v="variant" data-variant="${k}" aria-pressed="${variant===k}">${k} · ${n}</button>`).join('')}</div></div></details></div></header>
  <div class="visual-layout"><main class="board-stage"><div class="stage-content">${stageView(p,me)}</div>
  <div class="bottom-dock"><div class="identity-dock"><div class="player-identity"><strong>${esc(me?.name||'Spectator')}</strong><span>${me?.team?esc(me.team)+' team · ':''}${me?.status==='active'?'Your seat':esc(me?.status||'Public view')}</span></div><div class="life-orb"><button data-v="life" data-amount="-1" aria-label="Lose one life" ${!me||!T.active(state,viewer)?'disabled':''}>−</button><b>${me?seatLife(me):'—'}</b><button data-v="life" data-amount="1" aria-label="Gain one life" ${!me||!T.active(state,viewer)?'disabled':''}>+</button><span>${me?.team?'TEAM LIFE':'LIFE'}</span></div></div>
  ${me?handView(me,true):'<div class="spectator-dock">Public spectator view · hidden cards remain hidden</div>'}
  <div class="common-actions"><button data-do="draw" ${!T.active(state,viewer)?'disabled':''}>Draw card</button><button data-do="shuffle" ${!T.active(state,viewer)?'disabled':''}>Shuffle</button><button data-do="mill" ${!T.active(state,viewer)?'disabled':''}>Mill a card</button><button data-v="undo" ${$('undo').disabled?'disabled':''}>Undo</button><button data-v="tools">More actions ⋯</button></div></div>
  </main><aside class="table-rail"><div class="rail-scroll">${state.looks.filter(id=>T.active(state,id)).map(id=>`<div class="library-notice" role="status">${esc(T.player(state,id).name)} is viewing their library${id===viewer?'<button data-v="stop-library">Finish</button>':''}</div>`).join('')}<div class="rail-heading"><span class="v-eyebrow">AROUND THE TABLE</span><span>${state.players.filter(x=>x.status==='active').length} active</span></div>${minimap()}<div class="seat-list">${state.players.map(x=>`<button class="seat-link ${focusSeat===x.id?'current':''} ${x.status!=='active'?'seat-out':''}" data-v="visit" data-seat="${x.id}"><span class="seat-initial">${x.id}</span><span class="seat-info"><b>${esc(x.name)}${x.id===viewer?' <small>YOU</small>':''}</b><em>${x.status!=='active'?esc(x.status):relation(x)}${x.team?' · '+esc(x.team):''}${state.looks.includes(x.id)&&T.active(state,x.id)?' · Viewing library':''}</em></span><strong>${seatLife(x)}</strong>${(state.turn===x.id||x.team&&state.turn===x.team)?'<i class="turn-dot" title="Current turn"></i>':''}</button>`).join('')}</div>
  <div class="turn-panel"><span class="v-eyebrow">CURRENT TURN · ${esc(turn)}</span><strong>${phases[state.phase]}</strong><div class="phase-track">${phases.map((x,i)=>`<span class="${i===state.phase?'active':''}" title="${x}"></span>`).join('')}</div><button data-do="phase-marker" ${!T.active(state,viewer)?'disabled':''}>Next phase →</button><span class="rail-fineprint">${combat?'Combined boards for combat':'Personal boards'} · manual resolution</span></div>
  <div class="stack-preview"><span class="v-eyebrow">STACK <b>${state.stack.length+state.cards.filter(c=>c.zone==='stack').length}</b></span>${state.stack.length?`<p>${esc(state.stack.at(-1).text)}</p>`:'<p>The stack is clear.</p>'}<button data-v="stack">Open stack & targets ↗</button></div><div class="table-event" role="status">${esc(notice)}</div><a class="art-credit" href="tabletop-art/README.md" target="_blank">Card artwork © Wizards / artists · via Scryfall</a></div><section class="preview-slot" aria-label="Card preview"><div class="preview-placeholder">Hover a visible card to inspect it</div><div class="hover-zoom" id="hover-zoom" hidden></div></section></aside></div>
  ${visualInspector()}${visualZone()}<button class="close-tools" data-v="close-tools">Close tools ×</button>`;
  gridObserver?.disconnect();fitZones();
  gridObserver=new ResizeObserver(fitZones);
  visualRoot.querySelectorAll('.battle-surface,.zone-dialog').forEach(el=>gridObserver.observe(el));
  $('demo-controls').append(toolbar);
  $('viewer').parentElement.firstChild.textContent='Your seat (demo)';
  if(state.pending||state.players.some(x=>x.status==='cleanup')||T.thresholds(state).length||state.result||T.candidates(state).length){
    const warnings=document.createElement('div');warnings.className='visual-alert';
    warnings.innerHTML=`${state.result?esc(state.result):state.pending?'Player confirmation needed':state.players.some(x=>x.status==='cleanup')?'Elimination cleanup required':T.candidates(state).length?'Confirm the table result':'Damage / life threshold reached'} <button data-v="tools">Review →</button>`;
    visualRoot.append(warnings);
  }
}
const renderLogic=render;
render=function(){renderLogic();renderVisual();};
function visit(id){if(openZone)closeZone();focusSeat=id;cardOpen=false;openZone=null;renderVisual();}
function cycleSeat(direction){const i=state.players.findIndex(x=>x.id===focusSeat);visit(state.players[(i+direction+state.players.length)%state.players.length].id);}
function setVariant(key){variant=key;const url=new URL(location.href);url.searchParams.set('variant',key);try{window.history.replaceState(null,'',url);}catch{}renderVisual();}
function cycleVariant(direction){const keys=Object.keys(variants);setVariant(keys[(keys.indexOf(variant)+direction+keys.length)%keys.length]);}
function showTools(guides=false){if(openZone)closeZone();document.body.classList.add('tools-open');document.body.classList.toggle('guides-open',guides);cardOpen=false;openZone=null;renderVisual();}
visualRoot.addEventListener('click',e=>{
  const b=e.target.closest('[data-v]');if(!b||b.disabled)return;
  switch(b.dataset.v){
    case 'visit':visit(b.dataset.seat);break;
    case 'prev':cycleSeat(-1);break;case 'next':cycleSeat(1);break;
    case 'home':visit(T.player(state,viewer)?viewer:state.players[0].id);break;
    case 'variant':setVariant(b.dataset.variant);break;
    case 'variant-prev':cycleVariant(-1);break;case 'variant-next':cycleVariant(1);break;
    case 'combat-toggle':doAction({type:'phase-marker',phase:state.phase===4?5:4});break;
    case 'land-stack':expandedPiles.has(b.dataset.group)?expandedPiles.delete(b.dataset.group):expandedPiles.add(b.dataset.group);renderVisual();break;
    case 'undo':$('undo').click();break;
    case 'card':if(performance.now()<ignoreCardClickUntil)return;selected=b.dataset.id;cardOpen=true;if(!librarySearching(T.player(state,openZone?.seat)))openZone=null;render();break;
    case 'close-card':cardOpen=false;renderVisual();break;
    case 'tools':showTools();break;case 'guides':showTools(true);break;
    case 'stack':showTools();document.querySelector('#stack-text')?.scrollIntoView({block:'center'});break;
    case 'close-tools':document.body.classList.remove('tools-open','guides-open');renderVisual();break;
    case 'zone':openZone={seat:b.dataset.seat,zone:b.dataset.zone};libraryQuery='';cardOpen=false;renderVisual();break;
    case 'close-zone':case 'finish-search':closeZone();break;
    case 'stop-library':if(librarySearching(T.player(state,openZone?.seat)))closeZone();else doAction({type:'end-search'});break;
    case 'search-library':if(openZone?.seat===viewer&&openZone.zone==='library'){libraryQuery='';doAction({type:'search'});$('library-query')?.focus();}break;
    case 'shuffle-finish':if(librarySearching(T.player(state,openZone?.seat))){openZone=null;cardOpen=false;libraryQuery='';doAction({type:'shuffle'});}break;
    case 'add-counter':doAction({type:'counter',card:selected,name:'+1/+1',amount:1});break;
    case 'quick-move':doAction({type:'move',card:selected,zone:b.dataset.zone});break;
    case 'life':doAction({type:'life',target:viewer,amount:Number(b.dataset.amount)});break;
  }
});
visualRoot.addEventListener('change',e=>{if(e.target.dataset.v==='personal-zone-seat')visit(e.target.value);});
visualRoot.addEventListener('input',e=>{
  if(e.target.id!=='library-query'||!librarySearching(T.player(state,openZone?.seat)))return;
  libraryQuery=e.target.value;const cards=zoneGalleryCards();
  $('zone-gallery').innerHTML=cards.map(c=>visualCard(c)).join('')||'<span>No matching cards.</span>';
  $('zone-result-count').textContent=cards.length+' cards';fitZones();
});
visualRoot.addEventListener('dblclick',e=>{const b=e.target.closest('.vcard');if(b){const c=state.cards.find(c=>c.id===b.dataset.id);if(c?.zone==='battlefield'&&T.allowed(state,viewer,c)){selected=c.id;doAction({type:'tap',card:c.id});}}});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(cardOpen){cardOpen=false;renderVisual();return;}if(openZone){closeZone();return;}document.body.classList.remove('tools-open','guides-open');renderVisual();return;}
  if(e.target.closest('input,textarea,select,summary,[contenteditable="true"]')||e.altKey||e.ctrlKey||e.metaKey)return;
  if(document.body.classList.contains('tools-open')||openZone)return;
  if(e.shiftKey&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();cycleVariant(e.key==='ArrowLeft'?-1:1);return;}
  if(e.key==='ArrowLeft'||e.key.toLowerCase()==='a'){e.preventDefault();cycleSeat(-1);}
  if(e.key==='ArrowRight'||e.key.toLowerCase()==='d'){e.preventDefault();cycleSeat(1);}
  if(e.code==='Space'&&!e.target.closest('button')){e.preventDefault();visit(T.player(state,viewer)?viewer:state.players[0].id);}
});
function handInsertion(z,x,cardId) {
  const slots=[...z.querySelectorAll('[data-hand-card]')].filter(el=>el.dataset.handCard!==cardId);
  const inverted=z.classList.contains('away-hand');
  return slots.find(el=>{const r=el.getBoundingClientRect();return inverted?x>r.left+r.width/2:x<r.left+r.width/2;})?.dataset.handCard;
}
function dropCard(c,z,x) {
  if(!c||!z)return;
  if(c.owner!==z.dataset.owner&&['hand','library','graveyard','exile','command'].includes(z.dataset.drop)){notice='Move this card to its owner’s personal zone.';renderVisual();return;}
  const controller=T.player(state,c.controller);
  if(z.dataset.drop==='battlefield'&&c.controller!==z.dataset.owner&&(!z.dataset.team||controller?.team!==z.dataset.team)){notice='Use the card tools to offer control to another player. Organization does not transfer control.';renderVisual();return;}
  if(z.dataset.drop==='hand'&&c.zone==='hand'){
    doAction({type:'reorder',card:c.id,before:handInsertion(z,x,c.id)});return;
  }
  if(z.dataset.drop==='battlefield'){
    if(z.dataset.stack===c.id)return;
    expandedPiles.clear();
    doAction({type:c.zone==='battlefield'?'arrange':'move',card:c.id,zone:'battlefield',lane:z.dataset.lane,slot:z.dataset.slot===undefined?undefined:Number(z.dataset.slot),stack:z.dataset.stack,combined:!!z.dataset.team});return;
  }
  doAction({type:'move',card:c.id,zone:z.dataset.drop});
}
function dragTarget(x,y) {
  return document.elementFromPoint(x,y)?.closest('[data-drop]');
}
function markDragTarget(zone,x) {
  document.querySelectorAll('.drag-over,.hand-insert').forEach(el=>el.classList.remove('drag-over','hand-insert'));
  if(zone?.dataset.drop==='hand'){
    const before=handInsertion(zone,x,pointerDrag.id);
    const slot=before?[...zone.querySelectorAll('[data-hand-card]')].find(el=>el.dataset.handCard===before):null;
    if(slot)slot.classList.add('hand-insert');else zone.classList.add('drag-over');
  }else zone?.classList.add('drag-over');
}
let pointerDrag=null,ignoreCardClickUntil=0;
function clearDrag() {
  pointerDrag?.ghost?.remove();pointerDrag=null;
  document.body.classList.remove('dragging-card');
  document.querySelectorAll('.drag-over,.hand-insert').forEach(x=>x.classList.remove('drag-over','hand-insert'));
}
visualRoot.addEventListener('pointerdown',e=>{
  const card=e.target.closest('.vcard');
  if(e.button!==0||card?.dataset.canDrag!=='true')return;
  pointerDrag={id:card.dataset.id,card,x:e.clientX,y:e.clientY,pointerId:e.pointerId,started:false};
});
visualRoot.addEventListener('pointermove',e=>{
  const d=pointerDrag;if(!d||d.pointerId!==e.pointerId)return;
  if(!d.started&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<7)return;
  if(!d.started){
    d.started=true;d.card.setPointerCapture(e.pointerId);
    d.ghost=d.card.cloneNode(true);d.ghost.classList.add('drag-ghost');
    d.ghost.style.width=d.card.offsetWidth+'px';
    visualRoot.append(d.ghost);document.body.classList.add('dragging-card');$('hover-zoom').hidden=true;
  }
  e.preventDefault();d.ghost.style.left=(e.clientX-30)+'px';d.ghost.style.top=(e.clientY-35)+'px';
  const zone=dragTarget(e.clientX,e.clientY);
  markDragTarget(zone,e.clientX);
});
visualRoot.addEventListener('pointerup',e=>{
  const d=pointerDrag;if(!d||d.pointerId!==e.pointerId)return;
  if(!d.started){clearDrag();return;}
  e.preventDefault();ignoreCardClickUntil=performance.now()+250;
  const zone=dragTarget(e.clientX,e.clientY),c=state.cards.find(c=>c.id===d.id);
  d.card.releasePointerCapture(e.pointerId);clearDrag();cardOpen=false;dropCard(c,zone,e.clientX);
});
visualRoot.addEventListener('pointercancel',clearDrag);
visualRoot.addEventListener('pointerover',e=>{
  if(cardOpen||openZone||document.body.classList.contains('dragging-card'))return;
  const b=e.target.closest('.vcard');if(!b)return;const c=state.cards.find(c=>c.id===b.dataset.id);if(!c)return;
  const v=T.viewCard(state,viewer,c),path=artPath(v);if(!path)return;
  const zoom=$('hover-zoom');zoom.innerHTML=`<img src="${path}" alt="${esc(v.name)}">`;zoom.hidden=false;
});
visualRoot.addEventListener('pointerout',e=>{if(e.target.closest('.vcard'))$('hover-zoom').hidden=true;});
$('preset').addEventListener('change',()=>{visualFixture();focusSeat='A';cardOpen=false;openZone=null;expandedPiles.clear();render();});
window.addEventListener('popstate',()=>{const key=new URLSearchParams(location.search).get('variant');variant=variants[key]?key:'A';renderVisual();});
render();
