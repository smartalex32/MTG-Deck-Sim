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
  return `<button class="vcard ${v.visible?'face':'cardback'} ${c.tapped?'is-tapped':''} ${selected===c.id&&cardOpen?'is-selected':''} ${c.phased?'is-phased':''} ${extra}" data-v="card" data-id="${c.id}" draggable="${T.allowed(state,viewer,c)}" aria-label="${esc(v.visible?v.name:'Face-down card')} · ${esc(c.zone)} · ${c.controller}" style="--tilt:0deg">
    ${path?`<img src="${path}" alt="${esc(v.name)}" draggable="false">`:v.visible?`<span class="fallback-art">✧</span><strong>${esc(v.name)}</strong>`:'<span class="back-glyph">✦</span><span class="back-word">DECKLAB</span>'}
    ${v.visible?`<span class="card-caption">${esc(v.name)}</span>`:''}
    ${counters.length?`<span class="v-counter">${counters.map(([n,a])=>esc(n)+' ×'+a).join(' · ')}</span>`:''}
    ${v.damage?`<span class="v-damage">${v.damage} damage</span>`:''}
    ${c.tapped?'<span class="tap-badge">↷</span>':''}
    ${c.owner!==c.controller?`<span class="owner-badge">Owner ${c.owner} → ${c.controller}</span>`:T.player(state,c.controller)?.team?`<span class="owner-badge">${c.controller} · ${esc(T.player(state,c.controller).name)}</span>`:''}
  </button>`;
}
function seatLife(p) {return p.team ? state.teams[p.team].life : p.life;}
function relation(p) {
  const me=T.player(state,viewer);
  if(p.id===viewer) return 'Your seat';
  if(me?.team&&me.team===p.team) return 'Teammate';
  if(state.preset==='pinnacle'&&me) return state.originalOpponents[me.id].includes(p.id)?'Opponent':'Neighbor';
  return me?'Opponent':'Player';
}
function boardMembers(p) {return p.team?state.players.filter(x=>x.team===p.team):[p];}
function zonePile(p, zone, label) {
  const cards=state.cards.filter(c=>c.owner===p.id&&c.zone===zone), top=cards.at(-1), v=top&&T.viewCard(state,viewer,top), image=v&&artPath(v);
  return `<button class="zone-pile ${zone}" data-v="zone" data-seat="${p.id}" data-zone="${zone}" aria-label="${p.name} ${label}, ${cards.length} cards" data-drop="${zone}" data-owner="${p.id}">
    <span class="pile-face ${zone==='library'?'pattern':''}" ${image?`style="background-image:url('${image}')"`:''}>${image?'':zone==='library'?'✦':zone==='graveyard'?'◇':'⊘'}</span><span class="pile-count">${cards.length}</span><span>${label}</span></button>`;
}
function battlefield(p, compact=false) {
  const members=boardMembers(p), ids=members.map(x=>x.id), permanents=state.cards.filter(c=>c.zone==='battlefield'&&ids.includes(c.controller));
  const lands=permanents.filter(c=>T.canSee(state,viewer,c)&&c.kind==='land'), creatures=permanents.filter(c=>!lands.includes(c));
  const cmd=state.cards.filter(c=>ids.includes(c.owner)&&c.zone==='command');
  return `<section class="battle-surface ${compact?'compact':''} ${p.team?'team-surface':''}" style="--seat-hue:${state.players.indexOf(p)*51+145}" aria-label="${esc(p.team||p.name)} battlefield">
    <div class="surface-etch" aria-hidden="true">✧</div>
    <div class="surface-top"><span>${p.team?esc(p.team)+' team · '+members.map(x=>esc(x.name)).join(' / '):esc(p.name)+'’s battlefield'}</span><span>${permanents.length} permanents ${p.team?'· attacked as a group':''}</span></div>
    <div class="zone-spine">${zonePile(p,'library','Library')}${zonePile(p,'graveyard','Graveyard')}${zonePile(p,'exile','Exile')}${members.length>1?`<label>Personal zones<select data-v="personal-zone-seat">${members.map(x=>`<option value="${x.id}" ${x.id===p.id?'selected':''}>${x.name}</option>`).join('')}</select></label>`:''}</div>
    <div class="battle-lanes"><div class="battle-lane" data-drop="battlefield" data-owner="${p.id}"><div class="zone-label">Creatures & other permanents <span>${creatures.length}</span></div><div class="permanents">${creatures.map(c=>visualCard(c)).join('')||'<span class="empty-lane">An open battlefield</span>'}</div></div>
    <div class="battle-lane land-lane" data-drop="battlefield" data-owner="${p.id}"><div class="zone-label">Lands <span>${lands.length}</span></div><div class="permanents">${lands.map(c=>visualCard(c)).join('')||'<span class="empty-lane">Lands appear here</span>'}</div></div></div>
    <div class="command-spine" data-drop="command" data-owner="${p.id}"><div class="zone-label">Command <span>${cmd.length}</span></div>${cmd.map(c=>`<div>${visualCard(c)}<span class="tax-label">${c.owner} · tax +${(state.casts[c.id]||0)*2}</span></div>`).join('')||'<span class="empty-lane">Commander in play</span>'}</div>
  </section>`;
}
function handView(p, own=false) {
  const cards=state.cards.filter(c=>c.owner===p.id&&c.zone==='hand'), access=T.handAccess(state,viewer,p.id);
  return `<section class="hand-dock ${own?'home-hand':'away-hand'}" data-drop="hand" data-owner="${p.id}" aria-label="${esc(p.name)} hand"><div class="hand-label"><strong>${own?'Your hand':esc(p.name)+'’s hand'}</strong><span>${cards.length} cards · ${access?'Visible to you':'Identities hidden'}</span></div><div class="hand-fan" style="--hand-size:${cards.length}">${cards.map((c,i)=>`<div class="hand-slot" style="--fan:${(i-(cards.length-1)/2)*3}deg;--lift:${Math.abs(i-(cards.length-1)/2)*3}px">${visualCard(c)}</div>`).join('')||'<span class="empty-lane">No cards in hand</span>'}</div></section>`;
}
function minimap() {
  const n=state.players.length;
  return `<div class="table-map"><div class="map-ring"></div><div class="map-center"><span>TABLE</span><strong>${n} seats</strong></div>${state.players.map((p,i)=>{
    const angle=Math.PI/2+i*2*Math.PI/n, x=50+36*Math.cos(angle), y=48+34*Math.sin(angle);
    return `<button class="map-seat ${focusSeat===p.id?'focused':''} ${viewer===p.id?'home':''} ${p.status!=='active'?'eliminated':''} ${p.team?'team-'+p.team:''}" data-v="visit" data-seat="${p.id}" style="left:${x}%;top:${y}%" aria-label="Visit ${p.name} · ${seatLife(p)} life · ${relation(p)}" aria-pressed="${focusSeat===p.id}"><b>${p.id}</b><span>${esc(p.name)}${viewer===p.id?' •':''}</span></button>`;
  }).join('')}</div>`;
}
function visualInspector() {
  const c=state.cards.find(c=>c.id===selected);if(!cardOpen||!c)return '';
  const v=T.viewCard(state,viewer,c), path=artPath(v), can=T.allowed(state,viewer,c);
  return `<aside class="card-peek" aria-label="Selected card"><button class="close-peek" data-v="close-card" aria-label="Close card inspector">×</button>${path?`<img class="zoom-face" src="${path}" alt="${esc(v.name)}">`:`<div class="zoom-back">${v.visible?esc(v.name):'✦<br>Hidden card'}</div>`}<div class="peek-content"><h2>${esc(v.name)}</h2><p>${esc(c.zone)} · owner ${c.owner} / controller ${c.controller}</p>${Object.entries(v.counters).map(([n,a])=>`<span class="peek-counter">${esc(n)} ×${a}</span>`).join('')}
    <div class="quick-actions"><button data-do="card-tap" ${!can?'disabled':''}>${c.tapped?'Untap':'Tap'} ↷</button><button data-v="add-counter" ${!can?'disabled':''}>+1/+1 counter</button><button data-v="quick-move" data-zone="battlefield" ${!can?'disabled':''}>To battlefield</button><button data-v="quick-move" data-zone="graveyard" ${!can?'disabled':''}>To graveyard</button>${c.commander?`<button data-do="card-cast" ${!can?'disabled':''}>Record cast</button>`:''}<button data-v="tools">All card tools ↗</button></div><p class="peek-hint">${can?'Double-click a permanent to tap. Drag your cards between labeled zones. Effects resolve manually.':'Browsing this board does not grant control or reveal hidden cards.'}</p></div></aside>`;
}
function visualZone() {
  if(!openZone)return '';
  const p=T.player(state,openZone.seat);if(!p)return '';
  const cards=state.cards.filter(c=>c.owner===p.id&&c.zone===openZone.zone), visible=cards.filter(c=>T.canSee(state,viewer,c));
  return `<div class="zone-shade"><section class="zone-dialog" role="dialog" aria-modal="true" aria-label="${p.name} ${openZone.zone}"><div class="zone-dialog-head"><div><span class="v-eyebrow">${esc(p.name)} · ${cards.length} cards</span><h2>${esc(openZone.zone)}</h2></div><button data-v="close-zone" aria-label="Close zone">×</button></div><p>${visible.length===cards.length?'Cards visible to your seat.':'Hidden identities stay hidden. Browsing a board does not change your permissions.'}</p><div class="zone-gallery">${cards.map(c=>visualCard(c)).join('')||'<span>This zone is empty.</span>'}</div></section></div>`;
}
function renderVisual() {
  const toolbar=document.querySelector('.toolbar');
  if(previousViewer!==viewer){focusSeat=state.players.some(p=>p.id===viewer)?viewer:state.players[0].id;previousViewer=viewer;cardOpen=false;openZone=null;}
  if(!state.players.some(p=>p.id===focusSeat))focusSeat=state.players[0].id;
  const p=T.player(state,focusSeat), me=T.player(state,viewer), own=focusSeat===viewer;
  const comp=state.players.find(x=>x.id!==viewer&&(!me?.team||x.team!==me.team))||p;
  const displayOther=own||(p.team&&p.team===me?.team)?comp:p;
  const turn=state.players.find(x=>x.id===state.turn)?.name||state.turn;
  document.body.dataset.variant=variant;
  document.body.classList.toggle('scouting',!own);
  visualRoot.innerHTML=`<header class="v-header"><div class="v-brand"><span class="brand-symbol">✦</span> DECKLAB <span class="v-development">In development · Visual prototype</span></div><div class="v-header-right"><span class="connection-dot"></span><span>Local sample table</span><button data-v="guides">Walkthroughs</button><button data-v="tools">Manual tools</button><details class="demo-settings"><summary aria-label="Prototype settings">⚙</summary><div id="demo-controls"><p>Prototype settings · switching your seat simulates another player.</p></div></details></div></header>
  <div class="visual-layout"><main class="board-stage"><div class="board-heading"><div><span class="v-eyebrow">${esc(T.presets[state.preset].name)} <span class="heading-dot">/</span> ${own?'HOME BOARD':'SCOUTING THE TABLE'}</span><h1>${own?'Your battlefield':esc(p.name)+'’s battlefield'}${p.team?`<span>${esc(p.team)} team</span>`:''}</h1><p>${own?'Your cards. Your decisions.':relation(p)+' · Your seat stays '+(me?.name||'spectator')+' · '+(T.handAccess(state,viewer,p.id)?'Shared hand visibility':'Hand identities hidden')}</p></div><div class="board-nav"><button data-v="prev" aria-label="Previous board">← <kbd>A</kbd></button><button data-v="home" class="home-button">⌂ Home <kbd>Space</kbd></button><button data-v="next" aria-label="Next board"><kbd>D</kbd> →</button></div></div>
  <div class="stage-content">${variant==='C'?`<div class="atlas-grid">${state.players.filter((x,i,arr)=>!x.team||arr.findIndex(y=>y.team===x.team)===i).map(x=>{const representative=x.team===p.team&&p.team?p:x;return `<div class="atlas-seat ${boardMembers(x).some(y=>y.id===focusSeat)?'atlas-focused':''}"><button class="atlas-visit" data-v="visit" data-seat="${representative.id}">${esc(x.team||x.name)} <span>${seatLife(x)} life · Visit →</span></button>${battlefield(representative,true)}</div>`;}).join('')}</div>`:variant==='B'?`<div class="duel-grid"><div><div class="duel-label">${esc(displayOther.name)} · ${relation(displayOther)}</div>${handView(displayOther)}${battlefield(displayOther,true)}</div><div><div class="duel-label">${me?'Your side of the table':'Public view'}</div>${battlefield(me||p,true)}</div></div>`:`${!own?handView(p):''}${battlefield(p)}`}</div>
  <div class="player-hud"><div class="avatar-emblem">${me?.id||'◇'}</div><div class="player-identity"><strong>${esc(me?.name||'Spectator')}</strong><span>${me?.team?esc(me.team)+' team · ':''}${me?.status==='active'?'Your seat':esc(me?.status||'Public view')}</span></div><div class="life-orb"><button data-v="life" data-amount="-1" aria-label="Lose one life" ${!me||!T.active(state,viewer)?'disabled':''}>−</button><b>${me?seatLife(me):'—'}</b><button data-v="life" data-amount="1" aria-label="Gain one life" ${!me||!T.active(state,viewer)?'disabled':''}>+</button><span>${me?.team?'TEAM LIFE':'LIFE'}</span></div><div class="hud-divider"></div><div class="mana-dots"><span class="mana blue">U</span><span class="mana green">G</span><span class="mana neutral">◇</span><small>${me?.mana||0} mana recorded</small></div><div class="hud-actions"><button data-do="draw" ${!T.active(state,viewer)?'disabled':''}>Draw card</button><button data-v="tools">More actions ⋯</button></div></div>
  ${me?handView(me,true):'<div class="spectator-dock">Public spectator view · hidden cards remain hidden</div>'}
  </main><aside class="table-rail"><div class="rail-heading"><span class="v-eyebrow">AROUND THE TABLE</span><span>${state.players.filter(x=>x.status==='active').length} active</span></div>${minimap()}<div class="seat-list">${state.players.map(x=>`<button class="seat-link ${focusSeat===x.id?'current':''} ${x.status!=='active'?'seat-out':''}" data-v="visit" data-seat="${x.id}"><span class="seat-initial">${x.id}</span><span class="seat-info"><b>${esc(x.name)}${x.id===viewer?' <small>YOU</small>':''}</b><em>${x.status!=='active'?esc(x.status):relation(x)}${x.team?' · '+esc(x.team):''}</em></span><strong>${seatLife(x)}</strong>${(state.turn===x.id||x.team&&state.turn===x.team)?'<i class="turn-dot" title="Current turn"></i>':''}</button>`).join('')}</div>
  <div class="turn-panel"><span class="v-eyebrow">CURRENT TURN · ${esc(turn)}</span><strong>${phases[state.phase]}</strong><div class="phase-track">${phases.map((x,i)=>`<span class="${i===state.phase?'active':''}" title="${x}"></span>`).join('')}</div><button data-do="phase-marker" ${!T.active(state,viewer)?'disabled':''}>Next phase →</button><span class="rail-fineprint">Phase marker · resolve effects manually</span></div>
  <div class="stack-preview"><span class="v-eyebrow">STACK <b>${state.stack.length+state.cards.filter(c=>c.zone==='stack').length}</b></span>${state.stack.length?`<p>${esc(state.stack.at(-1).text)}</p>`:'<p>The stack is clear.</p>'}<button data-v="stack">Open stack & targets ↗</button></div><div class="table-event" role="status">${esc(notice)}</div><a class="art-credit" href="tabletop-art/README.md" target="_blank">Card artwork © Wizards / artists · via Scryfall</a></aside></div>
  <div class="visual-switcher" aria-label="Visual layout studies"><span>LAYOUT STUDY</span><button data-v="variant-prev" aria-label="Previous layout study">‹</button>${Object.entries(variants).map(([k,n])=>`<button class="${variant===k?'active':''}" data-v="variant" data-variant="${k}" aria-pressed="${variant===k}">${k} · ${n}</button>`).join('')}<button data-v="variant-next" aria-label="Next layout study">›</button></div>
  ${visualInspector()}${visualZone()}<button class="close-tools" data-v="close-tools">Close tools ×</button><div class="hover-zoom" id="hover-zoom" hidden></div>`;
  // Keep existing action handlers attached to the original controls while moving them into the demo menu.
  $('demo-controls').append(toolbar);
  const viewingLabel=$('viewer').parentElement;viewingLabel.firstChild.textContent='Your seat (demo)';
  if(state.pending||state.players.some(x=>x.status==='cleanup')||T.thresholds(state).length||state.result||T.candidates(state).length){
    const warnings=document.createElement('div');warnings.className='visual-alert';
    warnings.innerHTML=`${state.result?esc(state.result):state.pending?'Player confirmation needed':state.players.some(x=>x.status==='cleanup')?'Elimination cleanup required':T.candidates(state).length?'Confirm the table result':'Damage / life threshold reached'} <button data-v="tools">Review →</button>`;
    visualRoot.append(warnings);
  }
}
const renderLogic=render;
render=function(){renderLogic();renderVisual();};
function visit(id){focusSeat=id;cardOpen=false;openZone=null;renderVisual();}
function cycleSeat(direction){const i=state.players.findIndex(x=>x.id===focusSeat);visit(state.players[(i+direction+state.players.length)%state.players.length].id);}
function setVariant(key){variant=key;const url=new URL(location.href);url.searchParams.set('variant',key);try{window.history.replaceState(null,'',url);}catch{}renderVisual();}
function cycleVariant(direction){const keys=Object.keys(variants);setVariant(keys[(keys.indexOf(variant)+direction+keys.length)%keys.length]);}
function showTools(guides=false){document.body.classList.add('tools-open');document.body.classList.toggle('guides-open',guides);cardOpen=false;openZone=null;renderVisual();}
visualRoot.addEventListener('click',e=>{
  const b=e.target.closest('[data-v]');if(!b||b.disabled)return;
  switch(b.dataset.v){
    case 'visit':visit(b.dataset.seat);break;
    case 'prev':cycleSeat(-1);break;case 'next':cycleSeat(1);break;
    case 'home':visit(T.player(state,viewer)?viewer:state.players[0].id);break;
    case 'variant':setVariant(b.dataset.variant);break;
    case 'variant-prev':cycleVariant(-1);break;case 'variant-next':cycleVariant(1);break;
    case 'card':selected=b.dataset.id;cardOpen=true;openZone=null;render();break;
    case 'close-card':cardOpen=false;renderVisual();break;
    case 'tools':showTools();break;case 'guides':showTools(true);break;
    case 'stack':showTools();document.querySelector('#stack-text')?.scrollIntoView({block:'center'});break;
    case 'close-tools':document.body.classList.remove('tools-open','guides-open');renderVisual();break;
    case 'zone':openZone={seat:b.dataset.seat,zone:b.dataset.zone};cardOpen=false;renderVisual();break;
    case 'close-zone':openZone=null;renderVisual();break;
    case 'add-counter':doAction({type:'counter',card:selected,name:'+1/+1',amount:1});break;
    case 'quick-move':doAction({type:'move',card:selected,zone:b.dataset.zone});break;
    case 'life':doAction({type:'life',target:viewer,amount:Number(b.dataset.amount)});break;
  }
});
visualRoot.addEventListener('change',e=>{if(e.target.dataset.v==='personal-zone-seat')visit(e.target.value);});
visualRoot.addEventListener('dblclick',e=>{const b=e.target.closest('.vcard');if(b){const c=state.cards.find(c=>c.id===b.dataset.id);if(c?.zone==='battlefield'&&T.allowed(state,viewer,c)){selected=c.id;doAction({type:'tap',card:c.id});}}});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){cardOpen=false;openZone=null;document.body.classList.remove('tools-open','guides-open');renderVisual();return;}
  if(e.target.closest('input,textarea,select,summary,[contenteditable="true"]')||e.altKey||e.ctrlKey||e.metaKey)return;
  if(document.body.classList.contains('tools-open')||openZone)return;
  if(e.shiftKey&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();cycleVariant(e.key==='ArrowLeft'?-1:1);return;}
  if(e.key==='ArrowLeft'||e.key.toLowerCase()==='a'){e.preventDefault();cycleSeat(-1);}
  if(e.key==='ArrowRight'||e.key.toLowerCase()==='d'){e.preventDefault();cycleSeat(1);}
  if(e.code==='Space'&&!e.target.closest('button')){e.preventDefault();visit(T.player(state,viewer)?viewer:state.players[0].id);}
});
visualRoot.addEventListener('dragstart',e=>{const b=e.target.closest('.vcard');if(!b||b.draggable===false)return;e.dataTransfer.setData('text/plain',b.dataset.id);e.dataTransfer.effectAllowed='move';cardOpen=false;});
visualRoot.addEventListener('dragover',e=>{const z=e.target.closest('[data-drop]');if(z){e.preventDefault();z.classList.add('drag-over');}});
visualRoot.addEventListener('dragleave',e=>e.target.closest('[data-drop]')?.classList.remove('drag-over'));
visualRoot.addEventListener('drop',e=>{const z=e.target.closest('[data-drop]');if(!z)return;e.preventDefault();z.classList.remove('drag-over');const id=e.dataTransfer.getData('text/plain'),c=state.cards.find(c=>c.id===id);if(!c)return;if(c.owner!==z.dataset.owner&&['hand','library','graveyard','exile','command'].includes(z.dataset.drop)){notice='Move this card to its owner’s personal zone.';renderVisual();return;}const controller=T.player(state,c.controller),destination=T.player(state,z.dataset.owner);if(z.dataset.drop==='battlefield'&&c.controller!==destination?.id&&(!controller?.team||controller.team!==destination?.team)){notice='Use the card tools to offer control to another player. Moving zones does not transfer control.';renderVisual();return;}doAction({type:'move',card:id,zone:z.dataset.drop});});
visualRoot.addEventListener('pointerover',e=>{
  if(cardOpen||openZone)return;
  const b=e.target.closest('.vcard');if(!b)return;const c=state.cards.find(c=>c.id===b.dataset.id);if(!c)return;
  const v=T.viewCard(state,viewer,c),path=artPath(v);if(!path)return;
  const zoom=$('hover-zoom');zoom.innerHTML=`<img src="${path}" alt="${esc(v.name)}">`;zoom.hidden=false;
});
visualRoot.addEventListener('pointerout',e=>{if(e.target.closest('.vcard'))$('hover-zoom').hidden=true;});
$('preset').addEventListener('change',()=>{visualFixture();focusSeat='A';cardOpen=false;openZone=null;render();});
window.addEventListener('popstate',()=>{const key=new URLSearchParams(location.search).get('variant');variant=variants[key]?key:'A';renderVisual();});
render();
