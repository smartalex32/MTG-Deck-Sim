// Focus: a personal board with seat scouting and combined Giant combat.
// QUESTION: Does a card-first board with seat scouting make manual Commander feel playable?
// Throwaway, in-memory UI over the existing manual-action model. Browsing is never a seat change.
const visualRoot = document.createElement('div');
visualRoot.id = 'visual-tabletop';
document.body.prepend(visualRoot);
let focusSeat = 'A', cardOpen = false, openZone = null, previousViewer = viewer;
let libraryQuery='',zonePage=null,zoneActionCard=null,counterCard=null,counterAnchor={x:20,y:100};
let carouselWheelDelta=0,carouselWheelAt=0,carouselWheelStepAt=0;
const handBrowse={key:'',index:0,delta:0,at:0,stepAt:0};
let tutorDestination='hand',tutorPage=0,stackOpen=false;
const tutorPageSize=8;
const tutorSelection=new Set();
const counterDraft={counterName:'+1/+1',counterCount:1};
const quickCounterTypes=['+1/+1','-1/-1','Loyalty'];
const actionDraft={drawCount:1,millCount:1,tokenType:T.tokenTypes.find(t=>t.name==='Treasure')?.label||'Treasure',tokenCount:1,tokenName:'',tokenKind:'creature'};
const expandedPiles=new Set();
let counterHoverSlot=null,counterHoverFrame=null;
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
function counterMarkers(v) {
  return Object.entries(v.counters).filter(([,amount])=>amount).map(([name,amount])=>{
    const pt=/^([+-]?\d+)\/([+-]?\d+)$/.exec(name),value=pt?`${Number(pt[1])*amount}/${Number(pt[2])*amount}`:String(amount);
    const art=globalThis.TabletopCounterArt,path=art&&Object.prototype.hasOwnProperty.call(art,name)?art[name]:'';
    const label=name+' counters ×'+amount+(pt?' · '+value:'');
    return `<span class="counter-marker ${pt?'power-counter':path?'counter-with-art':'counter-with-name'}" style="--counter-font:${Math.min(.09,.5/value.length)}" role="img" aria-label="${esc(label)}" title="${esc(label)}">${path?`<img src="${esc(path)}" alt="" draggable="false">`:''}${!pt?`<span class="counter-name">${esc(name)}</span>`:''}<strong class="counter-value">${esc(value)}</strong></span>`;
  });
}
function clearCounterHover() {
  counterHoverSlot?.classList.remove('counter-hovered');counterHoverSlot=null;
  if(counterHoverFrame!==null)cancelAnimationFrame(counterHoverFrame);counterHoverFrame=null;
  const flyout=$('counter-flyout');if(flyout){flyout.hidden=true;flyout.replaceChildren();}
}
function showCounterHover(v,button) {
  clearCounterHover();const markers=counterMarkers(v);if(!markers.length)return;
  const flyout=$('counter-flyout');if(!flyout)return;
  counterHoverSlot=button.closest('.card-slot');counterHoverSlot.classList.add('counter-hovered');
  const rect=button.getBoundingClientRect(),width=Math.min(140,Math.max(80,rect.width*.65));
  const sides=rect.left<width+14?['right']:window.innerWidth-rect.right<width+14?['left']:['left','right'];
  flyout.innerHTML=sides.map((side,i)=>`<div class="counter-flyout-side ${side}">${markers.filter((_,index)=>index%sides.length===i).join('')}</div>`).join('');flyout.hidden=false;
  const started=performance.now();
  function position(){
    if(!counterHoverSlot?.isConnected)return;
    const r=button.getBoundingClientRect();
    for(const column of flyout.children){
      column.style.width=width+'px';column.style.left=(column.classList.contains('left')?r.left-width-8:r.right+8)+'px';
      column.style.top=Math.max(8,Math.min(window.innerHeight-column.offsetHeight-8,r.top+r.height*.4-column.offsetHeight/2))+'px';
    }
    if(performance.now()-started<250)counterHoverFrame=requestAnimationFrame(position);else counterHoverFrame=null;
  }
  position();
}
function visualCard(c, extra='') {
  const v=T.viewCard(state,viewer,c), path=artPath(v), counters=counterMarkers(v);
  return `<span class="card-slot ${c.tapped?'tapped-slot':''}"><button class="vcard ${v.visible?'face':'cardback'} ${c.tapped?'is-tapped':''} ${selected===c.id&&cardOpen?'is-selected':''} ${c.phased?'is-phased':''} ${extra}" data-v="card" data-id="${c.id}" data-can-drag="${T.allowed(state,viewer,c)&&(c.zone!=='hand'||c.owner===viewer)}" draggable="false" aria-label="${esc(v.visible?v.name:'Face-down card')} · ${esc(c.zone)} · ${c.controller}${c.tapped?' · tapped':''}" style="--tilt:0deg">
    ${path?`<img src="${path}" alt="${esc(v.name)}" draggable="false">`:v.visible?`<span class="fallback-art">✧</span><strong>${esc(v.name)}</strong>`:'<span class="back-glyph">✦</span><span class="back-word">DECKLAB</span>'}
    ${v.visible?`<span class="card-caption">${esc(v.name)}</span>`:''}
    ${v.token&&v.power!==undefined&&v.power!==null?`<span class="token-stats">${esc(v.power)}/${esc(v.toughness)}</span>`:''}
    ${v.damage?`<span class="v-damage">${v.damage} damage</span>`:''}
    ${c.tapped?'<span class="tap-badge">↷</span>':''}
    ${c.owner!==c.controller?`<span class="owner-badge">Owner ${c.owner} → ${c.controller}</span>`:T.player(state,c.controller)?.team?`<span class="owner-badge">${c.controller} · ${esc(T.player(state,c.controller).name)}</span>`:''}
  </button>${counters.length?`<span class="card-counters" style="--counter-columns:${Math.min(3,counters.length)}">${counters.join('')}</span>`:''}${T.allowed(state,viewer,c)&&(c.zone!=='hand'||c.owner===viewer)?`<button class="card-counter-trigger" data-v="counter-picker" data-id="${c.id}" aria-label="Counters for ${esc(v.name)}" title="Add or remove counters">⊕</button>`:''}</span>`;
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
  const cards=T.zoneCards(state,p.id,zone), top=cards.at(-1), v=top&&T.viewCard(state,viewer,top), image=v&&artPath(v);
  return `<${zone==='library'?'div':'button'} class="zone-pile ${zone}" ${zone==='library'?'role="img"':'data-v="zone"'} data-seat="${p.id}" data-zone="${zone}" aria-label="${p.name} ${label}, ${cards.length} cards" data-drop="${zone}" data-owner="${p.id}">
    <span class="pile-face ${zone==='library'?'pattern':''}">${image?`<img class="pile-image" src="${image}" alt="${esc(v.name)}" draggable="false">`:zone==='library'?'✦':zone==='graveyard'?'◇':'⊘'}</span><span class="pile-count">${cards.length}</span><span>${label}</span></${zone==='library'?'div':'button'}>`;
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
function handView(p) {
  const cards=T.handCards(state,p.id),own=p.id===viewer,known=cards.filter(c=>T.canSee(state,viewer,c)).length;
  return `<section class="hand-dock home-hand" data-drop="hand" data-owner="${p.id}" aria-label="${esc(p.name)} hand"><div class="hand-label"><strong>${own?'Your hand':esc(p.name)+'’s hand'}</strong><span>${cards.length} cards · ${own?'Drag to reorder':known+' known · '+(cards.length-known)+' hidden'}</span><span class="hand-browse-hint" hidden>Scroll to browse</span></div><div class="hand-fan">${cards.map((c,i)=>`<div class="hand-slot" data-hand-card="${c.id}" style="--fan:${Math.max(cards.length>10?-8:-12,Math.min(cards.length>10?8:12,(i-(cards.length-1)/2)*3))}deg;--lift:${Math.min(cards.length>10?6:20,Math.abs(i-(cards.length-1)/2)*3)}px">${visualCard(c)}</div>`).join('')||'<span class="empty-lane">No cards in hand</span>'}</div></section>`;
}
function phaseDock() {
  const active=T.active(state,viewer),turn=state.players.find(p=>p.id===state.turn)?.name||state.turn;
  return `<section class="phase-dock" aria-label="Turn phases"><div class="phase-heading"><span>${esc(turn)} · turn</span><div><button data-do="phase-marker" aria-label="Next phase" ${active?'':'disabled'}>Next phase ›</button><button data-do="next-turn" ${active?'':'disabled'}>Next turn ›</button></div></div><div class="phase-steps">${['Untap','Upkeep','Draw','Main','Combat','Main 2','End'].map((label,i)=>`<button data-v="phase" data-phase="${i}" aria-label="Set phase to ${phases[i]}" aria-current="${i===state.phase?'step':'false'}" ${active?'':'disabled'}>${label}</button>`).join('')}</div><div class="phase-status" role="status" title="${esc(notice)}">${esc(notice)}</div></section>`;
}
function visualStack() {
  if(!stackOpen)return '';
  const cards=state.cards.filter(c=>c.zone==='stack'),active=T.active(state,viewer);
  return `<div class="stack-shade"><section class="stack-dialog" role="dialog" aria-modal="true" aria-label="Stack and targets"><div class="zone-dialog-head"><h2>Stack</h2><button data-v="close-stack" aria-label="Close stack">×</button></div>${cards.length?`<div class="stack-cards" id="stack-cards">${cards.map(c=>visualCard(c)).join('')}</div>`:''}<div class="stack-entries">${[...state.stack].reverse().map((entry,i)=>`<div class="stack-item"><span>${i===0?'Top · ':''}${esc(T.player(state,entry.actor)?.name||entry.actor)}</span><p>${esc(entry.text)}</p><button data-v="resolve-stack" data-entry="${entry.id}" ${active?'':'disabled'}>Resolved</button></div>`).join('')||(!cards.length?'<div class="stack-empty">The stack is empty</div>':'')}</div><form data-action="stack-note" class="stack-form"><input name="stackNote" aria-label="Spell, ability, modes and targets" placeholder="Spell, ability, modes and targets…" required maxlength="1000" ${active?'':'disabled'}><button type="submit" ${active?'':'disabled'}>Add entry</button></form><small>Players resolve effects manually.</small></section></div>`;
}
const customToken=value=>/^custom(?:…|\.\.\.)?$/i.test(value.trim());
function selectedToken(value) {
  const query=value.trim().toLowerCase();
  const exact=T.tokenTypes.find(t=>(t.label||t.name).toLowerCase()===query);
  if(exact)return exact;
  const named=T.tokenTypes.filter(t=>t.name.toLowerCase()===query);return named.length===1?named[0]:null;
}
function catalogLists() {
  return `<datalist id="token-types">${T.tokenTypes.map(t=>`<option value="${esc(t.label||t.name)}"></option>`).join('')}<option value="Custom…"></option></datalist><datalist id="counter-types">${T.counterTypes.map(name=>`<option value="${esc(name)}"></option>`).join('')}</datalist>`;
}
function actionDock() {
  const active=T.active(state,viewer);
  return `<section class="action-dock" aria-label="Your actions"><div class="action-heading">Your actions <span>${esc(T.player(state,viewer)?.name||'Read-only spectator')}</span></div><fieldset ${active?'':'disabled'}>
  <form class="action-line" data-action="draw"><button type="button" data-do="draw">Draw 1</button><input name="drawCount" type="number" aria-label="Draw quantity" min="1" max="500" required value="${actionDraft.drawCount}"><button type="submit">Draw X</button></form>
  <form class="action-line" data-action="mill"><button type="button" data-do="mill">Mill 1</button><input name="millCount" type="number" aria-label="Mill quantity" min="1" max="500" required value="${actionDraft.millCount}"><button type="submit">Mill X</button></form>
  <div class="action-pair"><button data-v="tutor">Tutor</button><button data-do="roll">D20</button></div>
  <form class="token-form" data-action="token"><div class="token-line"><input id="token-type" name="tokenType" list="token-types" aria-label="Token type" placeholder="Find a token…" autocomplete="off" required value="${esc(actionDraft.tokenType)}" title="${esc(actionDraft.tokenType)}"><input name="tokenCount" type="number" aria-label="Token quantity" min="1" max="100" required value="${actionDraft.tokenCount}"><button type="submit">Token</button></div><div id="custom-token-fields" class="custom-token-fields" ${customToken(actionDraft.tokenType)?'':'hidden'}><input name="tokenName" aria-label="Custom token name" placeholder="Token name" maxlength="80" value="${esc(actionDraft.tokenName)}"><select name="tokenKind" aria-label="Custom token kind">${['creature','artifact','enchantment','land','planeswalker'].map(k=>`<option ${actionDraft.tokenKind===k?'selected':''}>${k}</option>`).join('')}</select></div></form>
  </fieldset><div class="action-footer"><button data-do="shuffle" ${active?'':'disabled'}>Shuffle</button><button data-v="undo" ${$('undo').disabled?'disabled':''}>Undo</button><button data-v="tools">More ⋯</button></div></section>`;
}
function counterPicker() {
  const c=state.cards.find(c=>c.id===counterCard);if(!c||!T.allowed(state,viewer,c))return '';
  const v=T.viewCard(state,viewer,c),counts=Object.entries(v.counters).filter(([,n])=>n);
  return `<section class="counter-picker" role="dialog" aria-label="Card counters" style="left:${counterAnchor.x}px;top:${counterAnchor.y}px"><div class="counter-picker-head"><strong>${esc(v.name)}</strong><button data-v="close-counter" aria-label="Close counter picker">×</button></div><div class="current-counters">${counts.map(([name,n])=>`<div><span>${esc(name)} · ${n}</span><button data-v="counter-step" data-name="${esc(name)}" data-amount="-1" aria-label="Remove one ${esc(name)} counter">−</button><button data-v="counter-step" data-name="${esc(name)}" data-amount="1" aria-label="Add one ${esc(name)} counter">+</button></div>`).join('')||'<span>No counters yet</span>'}</div><form data-action="counter"><div class="counter-type-field"><label>Counter type<input id="counter-name" name="counterName" list="counter-types" placeholder="Type a counter name…" autocomplete="off" value="${esc(counterDraft.counterName)}" required maxlength="80"></label><div class="counter-quick-types" role="group" aria-label="Quick counter types">${quickCounterTypes.map(name=>`<button type="button" data-v="counter-type" data-name="${name}" aria-label="Use ${name} counters" aria-pressed="${counterDraft.counterName.trim().toLowerCase()===name.toLowerCase()}">${name}</button>`).join('')}</div></div><label>Number<input name="counterCount" type="number" aria-label="Counter quantity" value="${esc(counterDraft.counterCount)}" min="1" max="9999" required></label><div class="action-pair"><button type="submit" value="1">Add counters</button><button type="submit" value="-1">Remove counters</button></div></form></section>`;
}
function openCounter(id,button) {
  const card=state.cards.find(c=>c.id===id);if(!card||!T.allowed(state,viewer,card))return;
  const rect=button.getBoundingClientRect();counterAnchor={x:Math.max(8,Math.min(window.innerWidth-292,rect.right+8)),y:Math.max(55,Math.min(window.innerHeight-415,rect.top))};
  counterCard=id;cardOpen=false;renderVisual();$('counter-name')?.focus();
}
function minimap() {
  const n=state.players.length,teamSize=T.presets[state.preset].teamSize;
  return `<div class="table-map ${teamSize?'team-map':''}">${teamSize?'<div class="map-side side-Sun"><span>SUN</span></div><div class="map-side side-Moon"><span>MOON</span></div>':'<div class="map-ring"></div>'}${teamSize?'':`<div class="map-center"><span>TABLE</span><strong>${n} seats</strong></div>`}${state.players.map((p,i)=>{
    const angle=Math.PI/2+i*2*Math.PI/n, teammates=state.players.filter(x=>x.team===p.team), index=teammates.indexOf(p);
    const x=teamSize?50+(index-(teamSize-1)/2)*29:50+36*Math.cos(angle), y=teamSize?(p.team==='Sun'?76:21):48+34*Math.sin(angle);
    return `<button class="map-seat ${focusSeat===p.id?'focused':''} ${viewer===p.id?'home':''} ${p.status!=='active'?'eliminated':''} ${p.team?'team-'+p.team:''}" data-v="visit" data-seat="${p.id}" style="left:${x}%;top:${y}%" aria-label="Visit ${p.name} · ${seatLife(p)} life · ${relation(p)}" aria-pressed="${focusSeat===p.id}"><b>${p.id}</b><span>${esc(p.name)}${viewer===p.id?' •':''}</span></button>`;
  }).join('')}</div>`;
}
function visualInspector() {
  const c=state.cards.find(c=>c.id===selected);if(!cardOpen||!c)return '';
  const v=T.viewCard(state,viewer,c), path=artPath(v), can=T.allowed(state,viewer,c);
  return `<aside class="card-peek" aria-label="Selected card"><button class="close-peek" data-v="close-card" aria-label="Close card inspector">×</button>${path?`<img class="zoom-face" src="${path}" alt="${esc(v.name)}">`:`<div class="zoom-back">${v.visible?esc(v.name):'✦<br>Hidden card'}</div>`}<div class="peek-content"><h2>${esc(v.name)}</h2><p>${esc(c.zone)} · owner ${c.owner} / controller ${c.controller}</p>${v.token&&v.typeLine?`<p class="token-details">${esc(v.typeLine)}${v.power!==null&&v.power!==undefined?' · '+esc(v.power)+'/'+esc(v.toughness):''}${v.loyalty?' · Loyalty '+esc(v.loyalty):''}</p><p>${esc(v.rulesText||'')}</p>`:''}${Object.entries(v.counters).map(([n,a])=>`<span class="peek-counter">${esc(n)} ×${a}</span>`).join('')}
    <div class="quick-actions"><button data-do="card-tap" ${!can?'disabled':''}>${c.tapped?'Untap':'Tap'} ↷</button><button data-v="counter-picker" data-id="${c.id}" ${!can?'disabled':''}>Counters ⊕</button><button data-v="quick-move" data-zone="hand" ${!can?'disabled':''}>To hand</button><button data-v="quick-move" data-zone="battlefield" ${!can?'disabled':''}>To battlefield</button><button data-v="quick-move" data-zone="graveyard" ${!can?'disabled':''}>To graveyard</button>${c.commander?`<button data-do="card-cast" ${!can?'disabled':''}>Record cast</button>`:''}<button data-v="tools">All card tools ↗</button></div><p class="peek-hint">${can?'Double-click a permanent to tap. Drag to reorder your hand, place cards on the grid, or stack identical cards. Effects resolve manually.':'Browsing this board does not grant control or reveal hidden cards.'}</p></div></aside>`;
}
function librarySearching(p) {return openZone?.zone==='library'&&p?.id===viewer&&T.active(state,viewer)&&state.looks.includes(viewer);}
function zoneGalleryCards() {
  if(!openZone)return [];
  const cards=T.zoneCards(state,openZone.seat,openZone.zone);
  return librarySearching(T.player(state,openZone.seat))?cards.filter(c=>T.viewCard(state,viewer,c).name.toLowerCase().includes(libraryQuery.trim().toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)||a.print.localeCompare(b.print)||a.id.localeCompare(b.id,undefined,{numeric:true})):cards;
}
function closeZone() {
  const searching=librarySearching(T.player(state,openZone?.seat));
  openZone=null;cardOpen=false;counterCard=null;libraryQuery='';tutorSelection.clear();zonePage=null;zoneActionCard=null;
  if(searching)doAction({type:'end-search'});else renderVisual();
}
function openTutor() {
  if(!T.active(state,viewer))return;
  if(openZone)closeZone();
  openZone={seat:viewer,zone:'library',tutor:true};libraryQuery='';tutorSelection.clear();tutorPage=0;cardOpen=false;counterCard=null;
  if(state.looks.includes(viewer))renderVisual();else doAction({type:'search'});
  $('library-query')?.focus();
}
function tutorTile(c) {
  return `<div class="tutor-choice ${tutorSelection.has(c.id)?'chosen':''}">${visualCard(c)}<input type="checkbox" data-tutor-card="${c.id}" aria-label="Select ${esc(c.name)} · ${esc(c.print)} · ${c.id}" ${tutorSelection.has(c.id)?'checked':''}></div>`;
}
function updateTutorSelection() {
  for(const box of visualRoot.querySelectorAll('[data-tutor-card]')){box.checked=tutorSelection.has(box.dataset.tutorCard);box.closest('.tutor-choice').classList.toggle('chosen',box.checked);}
  if($('tutor-selected'))$('tutor-selected').textContent=tutorSelection.size+' selected';
  if($('tutor-move'))$('tutor-move').disabled=!tutorSelection.size;
}
function toggleTutor(id) {tutorSelection.has(id)?tutorSelection.delete(id):tutorSelection.add(id);updateTutorSelection();}
function tutorPageCards(cards=zoneGalleryCards()) {
  tutorPage=Math.max(0,Math.min(tutorPage,Math.ceil(cards.length/tutorPageSize)-1));
  return cards.slice(tutorPage*tutorPageSize,(tutorPage+1)*tutorPageSize);
}
function updateTutorPage() {
  const cards=zoneGalleryCards();
  $('zone-gallery').innerHTML=tutorPageCards(cards).map(tutorTile).join('')||'<span>No matching cards.</span>';
  $('tutor-page').textContent=`${tutorPage+1} / ${Math.max(1,Math.ceil(cards.length/tutorPageSize))}`;
  visualRoot.querySelector('[data-v="tutor-prev"]').disabled=tutorPage===0;
  visualRoot.querySelector('[data-v="tutor-next"]').disabled=(tutorPage+1)*tutorPageSize>=cards.length;
  fitZones();
}
function visualZone() {
  if(!openZone)return '';
  const p=T.player(state,openZone.seat);if(!p)return '';
  const cards=T.zoneCards(state,p.id,openZone.zone),searching=librarySearching(p),shown=zoneGalleryCards();
  if(openZone.zone!=='library')return `<div class="zone-shade fan-shade"><section class="zone-fan" role="dialog" aria-modal="true" aria-label="${esc(p.name)} ${openZone.zone}"><button class="zone-fan-close" data-v="close-zone" aria-label="Close zone">×</button><div class="zone-carousel" id="zone-carousel">${cards.map((c,i)=>`<div class="fan-card" data-fan-index="${i}" data-fan-card="${c.id}">${visualCard(c)}<div class="fan-actions" hidden aria-label="Move ${esc(T.viewCard(state,viewer,c).name)}">${[['hand','To owner’s hand'],['battlefield','To your battlefield'],[openZone.zone==='graveyard'?'exile':'graveyard',openZone.zone==='graveyard'?'To exile':'To graveyard']].map(([zone,label])=>`<button data-v="zone-move" data-id="${c.id}" data-zone="${zone}" ${T.zoneMoveAllowed(state,viewer,c)?'':'disabled'}>${label}</button>`).join('')}</div></div>`).join('')||'<span class="empty-lane">This zone is empty</span>'}</div><button class="zone-fan-nav fan-prev" data-v="zone-prev" aria-label="Earlier card">‹</button><button class="zone-fan-nav fan-next" data-v="zone-next" aria-label="More recent card">›</button></section></div>`;
  if(!searching)return '';
  const page=tutorPageCards(shown);
  return `<div class="zone-shade"><section class="zone-dialog tutor-dialog" role="dialog" aria-modal="true" aria-label="Tutor from your library"><div class="zone-dialog-head"><h2>Tutor</h2><button data-v="close-zone" aria-label="Close tutor">×</button></div><div class="library-tools"><input id="library-query" type="search" aria-label="Find a card" value="${esc(libraryQuery)}" placeholder="Find a card…" autocomplete="off"></div><div class="zone-gallery" id="zone-gallery">${page.map(tutorTile).join('')||'<span>No matching cards.</span>'}</div><div class="tutor-footer"><span id="tutor-selected">${tutorSelection.size} selected</span><select id="tutor-destination" aria-label="Move selections to">${[['hand','Hand'],['battlefield','Battlefield'],['graveyard','Graveyard'],['exile','Exile'],['top','Library top'],['bottom','Library bottom']].map(([v,label])=>`<option value="${v}" ${tutorDestination===v?'selected':''}>${label}</option>`).join('')}</select><button id="tutor-move" data-v="tutor-move" ${tutorSelection.size?'':'disabled'}>Move selected</button></div><div class="tutor-bottom"><small>Shuffle your library when you exit.</small><div class="tutor-pages"><button data-v="tutor-prev" aria-label="Previous tutor page" ${tutorPage===0?'disabled':''}>‹</button><span id="tutor-page">${tutorPage+1} / ${Math.max(1,Math.ceil(shown.length/tutorPageSize))}</span><button data-v="tutor-next" aria-label="Next tutor page" ${(tutorPage+1)*tutorPageSize>=shown.length?'disabled':''}>›</button></div></div></section></div>`;
}
function fitCarousel() {
  const viewport=$('zone-carousel');if(!viewport)return;
  const items=[...viewport.querySelectorAll('.fan-card')],last=Math.max(0,items.length-1);
  zonePage=zonePage===null?last:Math.max(0,Math.min(zonePage,last));
  const width=items[0]?.offsetWidth||200,step=width*.42;
  items.forEach((el,i)=>{
    const distance=i-zonePage;
    el.style.transform=`translateX(calc(-50% + ${distance*step}px)) translateY(calc(-50% + ${Math.min(30,Math.abs(distance)*8)}px)) scale(${i===zonePage?1:.86})`;
    el.style.zIndex=100-Math.abs(distance);el.classList.toggle('centered',i===zonePage);
    el.inert=Math.abs(distance)*step>viewport.clientWidth/2+width/2;
    el.querySelector('.vcard').setAttribute('aria-current',String(i===zonePage));
    const chosen=i===zonePage&&el.dataset.fanCard===zoneActionCard;
    el.querySelector('.fan-actions').hidden=!chosen;
  });
  visualRoot.querySelector('[data-v="zone-prev"]').disabled=zonePage===0;
  visualRoot.querySelector('[data-v="zone-next"]').disabled=zonePage>=last;
}
function stageView(p) {
  if(p.team&&state.phase===4){
    return `<div class="combat-overview" aria-label="Combined Giant combat boards">${Object.keys(state.teams).map(team=>{
      const representative=p.team===team?p:state.players.find(x=>x.team===team);
      return `<div class="combat-side"><div class="combat-heading">${esc(team)} team <span>${state.teams[team].life} life · group attacks & defense</span></div>${battlefield(representative,true,true)}</div>`;
    }).join('')}</div>`;
  }
  return battlefield(p);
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
  const gallery=!cells.length,items=gallery?[...grid.querySelectorAll(':scope > .card-slot,:scope > .card,:scope > .tutor-choice')]:occupied;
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
function fitHand() {
  const dock=visualRoot.querySelector('.home-hand'),fan=dock?.querySelector('.hand-fan');if(!fan)return;
  const slots=[...fan.querySelectorAll('.hand-slot')];if(!slots.length){handBrowse.key='';return;}
  dock.style.removeProperty('--board-card');
  const ideal=slots[0].querySelector('.vcard').offsetWidth,limit=Math.max(1,Math.min(860,dock.clientWidth-20));
  const size=Math.min(ideal,limit),available=Math.max(size,limit-size*.56),step=Math.max(28,size*.55);
  const carousel=size+(slots.length-1)*step>available;
  const key=viewer+'|'+state.preset+'|'+dock.dataset.owner+'|'+slots.map(el=>el.dataset.handCard).join(',');
  if(carousel&&handBrowse.key!==key){Object.assign(handBrowse,{key,index:Math.floor(slots.length/2),delta:0,at:0,stepAt:0});}
  if(!carousel)handBrowse.key='';
  // Keep terminal cards inside the viewport, allowing room for the fan's rotation.
  const edgePadding=Math.min(size*.36,limit/4);
  const visibleRadius=Math.min((slots.length-1)/2,Math.max(0,(limit-size-2*edgePadding)/(2*step)));
  handBrowse.min=carousel?visibleRadius:0;handBrowse.max=slots.length-1-handBrowse.min;
  handBrowse.index=Math.max(handBrowse.min,Math.min(handBrowse.max,handBrowse.index));
  const fade=Math.min(56,limit*.12);
  fan.style.setProperty('--hand-fade-left',carousel&&handBrowse.index>handBrowse.min+.001?fade+'px':'0px');
  fan.style.setProperty('--hand-fade-right',carousel&&handBrowse.index<handBrowse.max-.001?fade+'px':'0px');
  dock.style.setProperty('--board-card',size+'px');
  fan.classList.toggle('hand-carousel',carousel);
  dock.querySelector('.hand-browse-hint').hidden=!carousel;
  if(!fan.querySelector('.hand-row')){
    const row=document.createElement('div');row.className='hand-row';row.append(...slots);fan.replaceChildren(row);
  }
  const row=fan.firstElementChild;
  row.style.width=(carousel?limit:size+(slots.length-1)*step)+'px';
  row.style.gridTemplateColumns=carousel?'':slots.length>1?`repeat(${slots.length-1},${step}px) ${size}px`:`${size}px`;
  slots.forEach((card,i)=>{
    const distance=i-(carousel?handBrowse.index:(slots.length-1)/2);
    card.style.left=carousel?`calc(50% + ${distance*step-size/2}px)`:'';
    card.style.setProperty('--fan',Math.max(-12,Math.min(12,distance*3))+'deg');
    card.style.setProperty('--lift',Math.min(20,Math.abs(distance)*3)+'px');
    card.style.zIndex=carousel?String(100-Math.round(Math.abs(distance))):'';
    card.inert=carousel&&Math.abs(distance)*step>(limit+size)/2+edgePadding;
    const button=card.querySelector('.vcard');
    if(carousel)button.setAttribute('aria-current',String(i===Math.round(handBrowse.index)));else button.removeAttribute('aria-current');
  });
}

function fitZones() {
  clearCounterHover();fitHand();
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
  const gallery=$('zone-gallery');if(gallery)fitGrid(gallery,200,gallery.clientHeight);
  const stackCards=$('stack-cards');if(stackCards)fitGrid(stackCards,180,stackCards.clientHeight);
  fitCarousel();
  for(const grid of document.querySelectorAll('.workspace .zone-cards'))if(grid.clientWidth)fitGrid(grid,65,grid.clientHeight);
}
function renderVisual() {
  clearCounterHover();if(pointerDrag)clearDrag();
  const toolbar=document.querySelector('.toolbar');
  if(previousViewer!==viewer){focusSeat=state.players.some(p=>p.id===viewer)?viewer:state.players[0].id;previousViewer=viewer;cardOpen=false;openZone=null;counterCard=null;stackOpen=false;tutorSelection.clear();}
  if(!state.players.some(p=>p.id===focusSeat))focusSeat=state.players[0].id;
  const p=T.player(state,focusSeat),me=T.player(state,viewer),own=focusSeat===viewer,combat=!!p.team&&state.phase===4;
  document.body.classList.toggle('scouting',!own);
  document.body.classList.toggle('team-combat',combat);
  visualRoot.innerHTML=`<header class="v-header"><div class="v-brand"><span class="brand-symbol">✦</span> DECKLAB <span class="v-development">In development</span></div><div class="board-context"><strong>${combat?'Team combat':own?'Your battlefield':esc(p.name)+'’s battlefield'}</strong><span>${esc(T.presets[state.preset].name)}${!own?' · scouting as '+esc(me?.name||'spectator'):''}</span></div><div class="board-nav"><button data-v="prev" aria-label="Previous board">← <kbd>A</kbd></button><button data-v="home" class="home-button">⌂ Home <kbd>Space</kbd></button><button data-v="next" aria-label="Next board"><kbd>D</kbd> →</button></div><div class="v-header-right"><button data-v="combat-toggle" ${!T.active(state,viewer)?'disabled':''}>${state.phase===4?'Leave combat':'Enter combat'}</button><button data-v="guides">Walkthroughs</button><button data-v="tools">Manual tools</button><details class="demo-settings"><summary aria-label="Prototype settings">⚙</summary><div id="demo-controls"><p>In development · local sample table. Your seat controls privacy; browsing does not change it.</p></div></details></div></header>
  <div class="visual-layout"><main class="board-stage"><div class="stage-content">${stageView(p)}</div>
  <div class="bottom-dock"><div class="identity-dock"><div class="player-identity"><strong>${esc(p.name)}</strong><span>${esc(relation(p))}${p.team?' · '+esc(p.team):''}</span></div><div class="life-orb"><button data-v="life" data-amount="-1" aria-label="Lose one life" ${!own||!T.active(state,viewer)?'disabled':''}>−</button><b>${seatLife(p)}</b><button data-v="life" data-amount="1" aria-label="Gain one life" ${!own||!T.active(state,viewer)?'disabled':''}>+</button><span>${p.team?'TEAM LIFE':'LIFE'}</span></div></div><div class="hand-column">${handView(p)}${phaseDock()}</div>${actionDock()}</div>
  </main><aside class="table-rail" aria-label="Table overview"><div class="rail-scroll">${state.looks.filter(id=>T.active(state,id)).map(id=>`<div class="library-notice" role="status">${esc(T.player(state,id).name)} is viewing their library</div>`).join('')}${minimap()}<div class="seat-list" aria-label="Player life totals">${state.players.map(x=>`<button class="seat-link ${focusSeat===x.id?'current':''} ${x.status!=='active'?'seat-out':''}" data-v="visit" data-seat="${x.id}" aria-pressed="${focusSeat===x.id}" aria-label="Visit ${esc(x.name)} · ${seatLife(x)} life · ${esc(x.status!=='active'?x.status:relation(x))}${x.team?' · '+esc(x.team):''}"><span class="seat-info"><b>${esc(x.name)}${x.id===viewer?' <small>YOU</small>':''}</b></span><strong>${seatLife(x)}</strong>${(state.turn===x.id||x.team&&state.turn===x.team)?'<i class="turn-dot" title="Current turn"></i>':''}</button>`).join('')}</div><button class="stack-launch" data-v="stack" aria-label="Open stack · ${state.stack.length+state.cards.filter(c=>c.zone==='stack').length} items"><span>Stack <b>${state.stack.length+state.cards.filter(c=>c.zone==='stack').length}</b></span><span aria-hidden="true">↗</span></button></div><section class="preview-slot" aria-label="Card preview"><div class="preview-placeholder">Card preview</div><div class="hover-zoom" id="hover-zoom" hidden></div></section></aside></div>
  <div id="counter-flyout" class="counter-flyout" hidden aria-hidden="true"></div>${catalogLists()}${visualStack()}${visualInspector()}${visualZone()}${counterPicker()}<button class="close-tools" data-v="close-tools">Close tools ×</button>`;
  gridObserver?.disconnect();fitZones();
  gridObserver=new ResizeObserver(fitZones);
  visualRoot.querySelectorAll('.battle-surface,.zone-dialog,.stack-dialog,.hand-column').forEach(el=>gridObserver.observe(el));
  $('demo-controls').append(toolbar);
  $('demo-controls').insertAdjacentHTML('beforeend','<a class="art-credit" href="tabletop-art/README.md" target="_blank">Card artwork © Wizards / artists · via Scryfall</a>');
  $('viewer').parentElement.firstChild.textContent='Your seat (demo)';
  if(state.pending||state.players.some(x=>x.status==='cleanup')||T.thresholds(state).length||state.result||T.candidates(state).length){
    const warnings=document.createElement('div');warnings.className='visual-alert';
    warnings.innerHTML=`${state.result?esc(state.result):state.pending?'Player confirmation needed':state.players.some(x=>x.status==='cleanup')?'Elimination cleanup required':T.candidates(state).length?'Confirm the table result':'Damage / life threshold reached'} <button data-v="tools">Review →</button>`;
    visualRoot.append(warnings);
  }
}
const renderLogic=render;
render=function(){renderLogic();renderVisual();};
function visit(id){stackOpen=false;if(openZone)closeZone();focusSeat=id;cardOpen=false;openZone=null;counterCard=null;renderVisual();}
function cycleSeat(direction){const i=state.players.findIndex(x=>x.id===focusSeat);visit(state.players[(i+direction+state.players.length)%state.players.length].id);}
function showTools(guides=false){stackOpen=false;if(openZone)closeZone();counterCard=null;document.body.classList.add('tools-open');document.body.classList.toggle('guides-open',guides);cardOpen=false;openZone=null;renderVisual();}
visualRoot.addEventListener('click',e=>{
  const b=e.target.closest('[data-v]');if(!b||b.disabled)return;
  switch(b.dataset.v){
    case 'visit':visit(b.dataset.seat);break;
    case 'prev':cycleSeat(-1);break;case 'next':cycleSeat(1);break;
    case 'home':visit(T.player(state,viewer)?viewer:state.players[0].id);break;
    case 'combat-toggle':doAction({type:'phase-marker',phase:state.phase===4?5:4});break;
    case 'land-stack':expandedPiles.has(b.dataset.group)?expandedPiles.delete(b.dataset.group):expandedPiles.add(b.dataset.group);renderVisual();break;
    case 'undo':$('undo').click();break;
    case 'card':if(performance.now()<ignoreCardClickUntil)return;if(openZone?.tutor){toggleTutor(b.dataset.id);break;}if(openZone){zonePage=Number(b.closest('[data-fan-index]').dataset.fanIndex);zoneActionCard=b.dataset.id;fitCarousel();break;}selected=b.dataset.id;cardOpen=true;counterCard=null;render();break;
    case 'close-card':cardOpen=false;renderVisual();break;
    case 'tools':showTools();break;case 'guides':showTools(true);break;
    case 'stack':if(openZone)closeZone();cardOpen=false;counterCard=null;stackOpen=true;renderVisual();break;
    case 'close-stack':stackOpen=false;renderVisual();break;
    case 'resolve-stack':doAction({type:'resolve',entry:Number(b.dataset.entry)});break;
    case 'phase':doAction({type:'phase-marker',phase:Number(b.dataset.phase)});break;
    case 'close-tools':document.body.classList.remove('tools-open','guides-open');renderVisual();break;
    case 'zone':if(b.dataset.zone==='library')break;openZone={seat:b.dataset.seat,zone:b.dataset.zone};zonePage=null;zoneActionCard=null;carouselWheelDelta=0;carouselWheelStepAt=0;libraryQuery='';cardOpen=false;counterCard=null;renderVisual();break;
    case 'zone-move':zoneActionCard=null;doAction({type:'zone-move',card:b.dataset.id,zone:b.dataset.zone});break;
    case 'zone-prev':zonePage=Math.max(0,zonePage-1);fitCarousel();break;
    case 'zone-next':zonePage++;fitCarousel();break;
    case 'tutor':openTutor();break;
    case 'tutor-prev':tutorPage--;updateTutorPage();break;
    case 'tutor-next':tutorPage++;updateTutorPage();break;
    case 'tutor-move':{const ids=[...tutorSelection],previous=openZone;openZone=null;const result=doAction({type:'tutor',cards:ids,destination:tutorDestination});if(result.changed)tutorSelection.clear();else{openZone=previous;renderVisual();}break;}
    case 'counter-picker':openCounter(b.dataset.id,b);break;
    case 'close-counter':counterCard=null;renderVisual();break;
    case 'counter-type':counterDraft.counterName=b.dataset.name;visualRoot.querySelector('.counter-picker [name=counterName]').value=b.dataset.name;updateQuickCounterTypes();visualRoot.querySelector('.counter-picker [name=counterCount]').focus();break;
    case 'counter-step':doAction({type:'counter',card:counterCard,name:b.dataset.name,amount:Number(b.dataset.amount)});break;
    case 'close-zone':closeZone();break;
    case 'stop-library':if(librarySearching(T.player(state,openZone?.seat)))closeZone();else doAction({type:'end-search'});break;
    case 'add-counter':doAction({type:'counter',card:selected,name:'+1/+1',amount:1});break;
    case 'quick-move':doAction({type:'move',card:selected,zone:b.dataset.zone});break;
    case 'life':doAction({type:'life',target:viewer,amount:Number(b.dataset.amount)});break;
  }
});
function updateQuickCounterTypes(){for(const button of visualRoot.querySelectorAll('[data-v=counter-type]'))button.setAttribute('aria-pressed',String(button.dataset.name.toLowerCase()===counterDraft.counterName.trim().toLowerCase()));}
visualRoot.addEventListener('focusin',e=>{if(e.target.matches('#token-type,#counter-name'))e.target.select();});
visualRoot.addEventListener('change',e=>{
  if(e.target.dataset.v==='personal-zone-seat')visit(e.target.value);
  if(e.target.id==='tutor-destination')tutorDestination=e.target.value;
  if(e.target.dataset.tutorCard)toggleTutor(e.target.dataset.tutorCard);
  if(e.target.name==='tokenType')$('custom-token-fields').hidden=!customToken(e.target.value);
  if(e.target.closest('.action-dock')&&e.target.name)actionDraft[e.target.name]=e.target.value;
});
visualRoot.addEventListener('input',e=>{
  if(e.target.closest('.action-dock')&&e.target.name)actionDraft[e.target.name]=e.target.value;
  if(e.target.closest('.counter-picker')&&e.target.name){counterDraft[e.target.name]=e.target.value;if(e.target.name==='counterName')updateQuickCounterTypes();}
  if(e.target.name==='tokenName'||e.target.name==='tokenType')e.target.setCustomValidity('');
  if(e.target.name==='tokenType'){$('custom-token-fields').hidden=!customToken(e.target.value);e.target.title=e.target.value;}
  if(e.target.id!=='library-query'||!librarySearching(T.player(state,openZone?.seat)))return;
  libraryQuery=e.target.value;tutorPage=0;updateTutorPage();
});
visualRoot.addEventListener('submit',e=>{
  const form=e.target;if(!form.dataset.action)return;e.preventDefault();
  if(!form.reportValidity())return;
  const values=new FormData(form);
  if(form.dataset.action==='draw'||form.dataset.action==='mill')doAction({type:form.dataset.action,count:Number(values.get(form.dataset.action+'Count'))});
  if(form.dataset.action==='token'){
    const type=String(values.get('tokenType')),custom=customToken(type),preset=selectedToken(type);
    if(!custom&&!preset){form.elements.tokenType.setCustomValidity('Choose a token variant from the list, or choose Custom…');form.elements.tokenType.reportValidity();return;}
    const name=custom?String(values.get('tokenName')).trim():preset.name;
    if(!name){form.elements.tokenName.setCustomValidity('Enter a token name.');form.elements.tokenName.reportValidity();return;}
    if(preset)actionDraft.tokenType=preset.label||preset.name;
    doAction({type:'token',preset:preset?.id,name,kind:preset?.kind||values.get('tokenKind'),count:Number(values.get('tokenCount'))});
  }
  if(form.dataset.action==='stack-note')doAction({type:'stack',text:String(values.get('stackNote')).trim()});
  if(form.dataset.action==='counter')doAction({type:'counter',card:counterCard,name:String(values.get('counterName')).trim(),amount:Number(values.get('counterCount'))*Number(e.submitter?.value||1)});
});
visualRoot.addEventListener('wheel',e=>{
  const hand=e.target.closest('.hand-carousel');
  if(hand&&!openZone&&!cardOpen&&!counterCard&&!stackOpen&&!document.body.classList.contains('tools-open')&&!e.ctrlKey&&!e.metaKey){
    e.preventDefault();
    const horizontal=Math.abs(e.deltaX)>Math.abs(e.deltaY);
    const delta=(horizontal?e.deltaX:-e.deltaY)*(e.deltaMode===1?16:e.deltaMode===2?window.innerHeight:1);
    if(!delta)return;
    const now=performance.now();
    if(now-handBrowse.at>160||Math.sign(delta)!==Math.sign(handBrowse.delta))handBrowse.delta=0;
    handBrowse.at=now;handBrowse.delta+=delta;
    if(Math.abs(handBrowse.delta)<40||now-handBrowse.stepAt<90)return;
    clearCounterHover();handBrowse.index+=Math.sign(handBrowse.delta);fitHand();
    handBrowse.delta=0;handBrowse.stepAt=now;return;
  }
  if(!['graveyard','exile'].includes(openZone?.zone)||counterCard||cardOpen||e.ctrlKey||e.metaKey||!e.target.closest('.fan-shade'))return;
  e.preventDefault();
  // Down browses older cards from the newest-first opening; horizontal swipes follow the fan.
  const horizontal=Math.abs(e.deltaX)>Math.abs(e.deltaY);
  const delta=(horizontal?e.deltaX:-e.deltaY)*(e.deltaMode===1?16:e.deltaMode===2?window.innerHeight:1);
  if(!delta)return;
  const now=performance.now();
  if(now-carouselWheelAt>160||Math.sign(delta)!==Math.sign(carouselWheelDelta))carouselWheelDelta=0;
  carouselWheelAt=now;carouselWheelDelta+=delta;
  if(Math.abs(carouselWheelDelta)<40||now-carouselWheelStepAt<90)return;
  zonePage+=Math.sign(carouselWheelDelta);fitCarousel();
  carouselWheelDelta=0;carouselWheelStepAt=now;
},{passive:false});
visualRoot.addEventListener('dblclick',e=>{if(e.target.closest('.zone-fan'))return;const b=e.target.closest('.vcard');if(b){const c=state.cards.find(c=>c.id===b.dataset.id);if(c?.zone==='battlefield'&&T.allowed(state,viewer,c)){selected=c.id;doAction({type:'tap',card:c.id});}}});
document.addEventListener('click',e=>{
  let dismiss=null;
  if(counterCard){if(!e.target.closest('.counter-picker'))dismiss=()=>{counterCard=null;renderVisual();};}
  else if(cardOpen){if(!e.target.closest('.card-peek'))dismiss=()=>{cardOpen=false;renderVisual();};}
  else if(openZone){
    const inside=openZone.tutor?e.target.closest('.tutor-dialog'):e.target.closest('.fan-card,.zone-fan-nav,.zone-fan-close');
    if(!inside)dismiss=closeZone;
  }else if(stackOpen){
    if(!e.target.closest('.stack-dialog'))dismiss=()=>{stackOpen=false;renderVisual();};
  }else if(document.body.classList.contains('tools-open')){
    if(!e.target.closest('.workspace,.close-tools'))dismiss=()=>{document.body.classList.remove('tools-open','guides-open');renderVisual();};
  }
  if(dismiss){e.preventDefault();e.stopImmediatePropagation();dismiss();}
  const settings=visualRoot.querySelector('.demo-settings');if(settings?.open&&!e.target.closest('.demo-settings'))settings.open=false;
},true);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(counterCard){counterCard=null;renderVisual();return;}if(cardOpen){cardOpen=false;renderVisual();return;}if(openZone){closeZone();return;}if(stackOpen){stackOpen=false;renderVisual();return;}document.body.classList.remove('tools-open','guides-open');renderVisual();return;}
  if(e.target.closest('input,textarea,select,summary,[contenteditable="true"]')||e.altKey||e.ctrlKey||e.metaKey)return;
  if(openZone&&!openZone.tutor&&!counterCard&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();zonePage+=(e.key==='ArrowLeft'?-1:1);fitCarousel();return;}
  if(document.body.classList.contains('tools-open')||openZone||counterCard||stackOpen)return;
  if(e.key==='ArrowLeft'||e.key.toLowerCase()==='a'){e.preventDefault();cycleSeat(-1);}
  if(e.key==='ArrowRight'||e.key.toLowerCase()==='d'){e.preventDefault();cycleSeat(1);}
  if(e.code==='Space'&&!e.target.closest('button')){e.preventDefault();visit(T.player(state,viewer)?viewer:state.players[0].id);}
});
function handInsertion(z,x,cardId,y) {
  const rows=[...z.querySelectorAll('.hand-row')];
  const row=rows.reduce((best,el)=>{const r=el.getBoundingClientRect(),distance=Math.abs(y-(r.top+r.height/2));return !best||distance<best.distance?{el,distance}:best;},null)?.el;
  if(!row)return;
  const slots=[...row.querySelectorAll('[data-hand-card]')].filter(el=>el.dataset.handCard!==cardId),rect=row.getBoundingClientRect();
  const before=slots.find((el,i)=>{const next=slots[i+1],exposed=next?next.offsetLeft-el.offsetLeft:el.offsetWidth;return x<rect.left+el.offsetLeft+exposed/2;});
  if(before)return before.dataset.handCard;
  return rows.slice(rows.indexOf(row)+1).flatMap(el=>[...el.querySelectorAll('[data-hand-card]')]).find(el=>el.dataset.handCard!==cardId)?.dataset.handCard;
}
function dropCard(c,z,x,y) {
  if(!c||!z)return;
  if(c.owner!==z.dataset.owner&&['hand','library','graveyard','exile','command'].includes(z.dataset.drop)){notice='Move this card to its owner’s personal zone.';renderVisual();return;}
  const controller=T.player(state,c.controller);
  if(z.dataset.drop==='battlefield'&&c.controller!==z.dataset.owner&&(!z.dataset.team||controller?.team!==z.dataset.team)){notice='Use the card tools to offer control to another player. Organization does not transfer control.';renderVisual();return;}
  if(z.dataset.drop==='hand'&&c.zone==='hand'){
    doAction({type:'reorder',card:c.id,before:handInsertion(z,x,c.id,y)});return;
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
function markDragTarget(zone,x,y) {
  document.querySelectorAll('.drag-over,.hand-insert').forEach(el=>el.classList.remove('drag-over','hand-insert'));
  if(zone?.dataset.drop==='hand'){
    const before=handInsertion(zone,x,pointerDrag.id,y);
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
  if(e.target.closest('.zone-shade,.stack-shade'))return;
  const card=e.target.closest('.vcard');
  if(e.button!==0||card?.dataset.canDrag!=='true')return;
  pointerDrag={id:card.dataset.id,card,x:e.clientX,y:e.clientY,pointerId:e.pointerId,started:false};
});
visualRoot.addEventListener('pointermove',e=>{
  const d=pointerDrag;if(!d||d.pointerId!==e.pointerId)return;
  if(!d.started&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<7)return;
  if(!d.started){
    clearCounterHover();d.started=true;d.card.setPointerCapture(e.pointerId);
    d.ghost=d.card.cloneNode(true);d.ghost.classList.add('drag-ghost');
    d.ghost.style.width=d.card.offsetWidth+'px';
    visualRoot.append(d.ghost);document.body.classList.add('dragging-card');$('hover-zoom').hidden=true;
  }
  e.preventDefault();d.ghost.style.left=(e.clientX-30)+'px';d.ghost.style.top=(e.clientY-35)+'px';
  const zone=dragTarget(e.clientX,e.clientY);
  markDragTarget(zone,e.clientX,e.clientY);
});
visualRoot.addEventListener('pointerup',e=>{
  const d=pointerDrag;if(!d||d.pointerId!==e.pointerId)return;
  if(!d.started){clearDrag();return;}
  e.preventDefault();ignoreCardClickUntil=performance.now()+250;
  const zone=dragTarget(e.clientX,e.clientY),c=state.cards.find(c=>c.id===d.id);
  d.card.releasePointerCapture(e.pointerId);clearDrag();cardOpen=false;dropCard(c,zone,e.clientX,e.clientY);
});
visualRoot.addEventListener('pointercancel',clearDrag);
visualRoot.addEventListener('pointerover',e=>{
  if(cardOpen||counterCard||stackOpen||document.body.classList.contains('tools-open')||document.body.classList.contains('dragging-card'))return;
  const b=e.target.closest('.vcard');if(!b)return;const c=state.cards.find(c=>c.id===b.dataset.id);if(!c)return;
  const v=T.viewCard(state,viewer,c),path=artPath(v);showCounterHover(v,b);if(openZone||!path)return;
  const zoom=$('hover-zoom');zoom.innerHTML=`<img src="${path}" alt="${esc(v.name)}">`;zoom.hidden=false;
});
visualRoot.addEventListener('pointerout',e=>{const slot=e.target.closest('.card-slot');if(slot&&!slot.contains(e.relatedTarget)){clearCounterHover();$('hover-zoom').hidden=true;}});
$('preset').addEventListener('change',()=>{visualFixture();focusSeat='A';cardOpen=false;openZone=null;counterCard=null;stackOpen=false;tutorSelection.clear();expandedPiles.clear();render();});
render();
