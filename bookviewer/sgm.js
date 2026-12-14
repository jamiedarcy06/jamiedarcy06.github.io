'use strict';
// Multis: build a same-game multi from one game's markets and price it on
// every SGM book at once (POST /api/sgm, internal/sgm). Pricing hits the
// books' own SGM endpoints (TAB counts against its ~1000-request IP budget),
// so it runs only on the Price button -- never on the board's 5s refresh.
(function(){
 const panel=document.querySelector('#sgm-panel');
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const book=x=>(typeof bookName==='function'?bookName(x):x);
 const mname=k=>(typeof marketName==='function'?marketName(k):k);
 const odds=x=>x>1?x.toFixed(2):'—';
 const SPORTS={nba:'NBA',nfl:'NFL',ncaab:'NCAAB',ncaaf:'NCAAF',epl:'EPL',ucl:'Champions League',laliga:'La Liga',tennis:'Tennis'};
 let venues=[],fixtures=[],fixturesAt=0,markets=[],gameID='',legs=[],result=null,pricing=false,loadingGame=false;
 panel.innerHTML=`<div class="archive-heading"><h2>Same-game multis</h2><span id="sg-books" class="muted"></span></div>
 <p class="muted">Pick a game, add legs from any of its markets, then <b>Price</b> to ask every multi book for the combination at once. Prices are fetched live from each book only when you press Price (TAB requests count against its IP limit). Only markets at least one multi book lists are shown.</p>
 <div class="check-grid"><label>League <select id="sg-sport"><option value="">All</option>${Object.entries(SPORTS).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label>
 <label>Game <select id="sg-game"></select></label>
 <label>Search <input id="sg-search" type="search" placeholder="market, player or selection"></label>
 <button id="sg-reload" type="button">Reload markets</button></div>
 <p id="sg-error" class="error" role="alert"></p>
 <div class="parlay-layout sg-layout"><section><h3 id="sg-count">Markets</h3><div id="sg-markets"><p class="muted">Choose a game.</p></div></section>
 <aside class="parlay-slip"><h2>Your multi</h2><div id="sg-legs"></div><div class="sg-actions"><button id="sg-price" type="button">Price on every book</button><button id="sg-clear" type="button" class="text-button">Clear</button></div><div id="sg-result" aria-live="polite"></div></aside></div>`;
 const el=id=>panel.querySelector('#sg-'+id);
 const fixtureName=f=>f.name_a+' v '+f.name_b;
 function gameOptions(){
  const sport=el('sport').value,list=fixtures.filter(f=>!sport||f.sport===sport);
  const sel=el('game'),cur=gameID;
  sel.innerHTML='<option value="">'+(list.length?'Choose a game ('+list.length+')':'No games in the horizon')+'</option>'+list.map(f=>'<option value="'+esc(f.id)+'">'+esc((sport?'':(SPORTS[f.sport]||f.sport)+' · ')+fixtureName(f)+' · '+new Date(f.start).toLocaleString([],{weekday:'short',hour:'2-digit',minute:'2-digit'}))+'</option>').join('');
  sel.value=list.some(f=>f.id===cur)?cur:'';
 }
 // Main markets first, then game markets by name, then players by name.
 function rank(m){
  const k=m.key.replace(/^(nba|nfl|ncaab|ncaaf|epl|ucl|laliga|tennis)_/,'');
  const main=['match_winner','result','line','total_points','total_goals','btts'].indexOf(k);
  return [m.key.includes('_player_')?2:main>=0?0:1,main>=0?main:0,m.key.includes('_player_')?m.subject+'|'+k:k,m.line??0];
 }
 const cmp=(a,b)=>{const x=rank(a),y=rank(b);for(let i=0;i<x.length;i++){if(x[i]<y[i])return -1;if(x[i]>y[i])return 1}return 0};
 function slim(m){
  const sides=OddsModel.sides(m);
  return {id:m.id,key:m.key,subject:m.subject||'',line:m.line,fixture:m.fixture,
   sides:sides.map(s=>{
    const prices=venues.map(v=>m.quotes[v]?.legs?.[s]?.odds).filter(x=>x>1);
    return {side:s,label:OddsModel.selection(m,s),best:prices.length?Math.max(...prices):0,books:prices.length};
   })};
 }
 async function loadGame(){
  if(!gameID){markets=[];draw();return}
  loadingGame=true;el('error').textContent='';el('markets').innerHTML='<p class="muted">Loading markets…</p>';
  const want=gameID;
  try{
   const r=await fetch('/api/markets?fixture='+encodeURIComponent(want),{cache:'no-store'});if(!r.ok)throw new Error('HTTP '+r.status);
   const all=await r.json();if(want!==gameID)return;
   markets=all.filter(m=>venues.some(v=>m.quotes?.[v])).map(slim).sort(cmp);
  }catch(e){el('error').textContent='Could not load markets: '+e.message;markets=[]}
  finally{loadingGame=false;draw()}
 }
 function draw(){
  const q=el('search').value.trim().toLowerCase(),picked=new Set(legs.map(l=>l.market+':'+l.side)),used=new Set(legs.map(l=>l.market));
  const rows=markets.filter(m=>!q||[mname(m.key),m.subject,...m.sides.map(s=>s.label)].join(' ').toLowerCase().includes(q));
  el('count').textContent=gameID?'Markets ('+rows.length+(rows.length>300?', showing 300':'')+')':'Markets';
  if(gameID&&!loadingGame)el('markets').innerHTML=rows.length?'<div class="scroll"><table><thead><tr><th>Market</th><th>Selections · best single at a multi book</th></tr></thead><tbody>'+rows.slice(0,300).map(m=>
   '<tr><td><strong>'+esc(mname(m.key))+'</strong>'+(m.subject?'<small>'+esc(m.subject)+'</small>':'')+'</td><td class="sg-sides">'+m.sides.map(s=>{
    const on=picked.has(m.id+':'+s.side),other=!on&&used.has(m.id);
    return '<button type="button" class="'+(on?'sg-on':'')+'" data-sg-add="'+esc(m.id)+'" data-side="'+s.side+'" '+(other||legs.length>=20?'disabled':'')+' title="'+(other?'This market already has a leg':s.books+' multi book(s) list it')+'">'+esc(s.label)+' <b>'+odds(s.best)+'</b></button>';
   }).join('')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="empty">'+(markets.length?'No markets match the search.':'No market on this game is listed by a multi book yet.')+'</p>';
  el('legs').innerHTML=legs.length?legs.map((l,i)=>'<div class="parlay-leg"><button type="button" data-sg-remove="'+i+'" aria-label="Remove leg">×</button><strong>'+esc(l.label)+'</strong><p>'+esc(mname(l.key))+(l.subject?' · '+esc(l.subject):'')+'</p></div>').join(''):'<p class="muted">Add two or more legs from one game.</p>';
  el('price').disabled=pricing||legs.length<2;el('price').textContent=pricing?'Pricing…':'Price on every book';
  drawResult();
 }
 function drawResult(){
  const box=el('result');
  if(!result){box.innerHTML='';return}
  if(result.error){box.innerHTML='<p class="error">'+esc(result.error)+'</p>';return}
  const r=result.data,ok=r.books.filter(b=>b.status==='ok'&&b.odds>1),best=ok.length?Math.max(...ok.map(b=>b.odds)):0;
  const fairLegs=r.legs.every(l=>l.fair_prob>0);
  box.innerHTML='<p class="muted">Priced '+esc(new Date(r.at).toLocaleTimeString())+(result.stale?' · <b>legs changed since; press Price again</b>':'')+'</p>'+
   '<table class="sg-legs-table"><tbody>'+r.legs.map(l=>'<tr><td>'+esc(l.label)+'</td><td class="num">'+(l.fair_prob>0?'fair '+(100*l.fair_prob).toFixed(1)+'%':'<span class="muted">no fair</span>')+'</td></tr>').join('')+
   (fairLegs&&r.fair_indep_odds>1?'<tr><td><b>Fair if independent</b></td><td class="num"><b>'+r.fair_indep_odds.toFixed(2)+'</b></td></tr>':'')+'</tbody></table>'+
   '<div class="scroll"><table><thead><tr><th>Book</th><th class="num">Multi</th><th class="num">Singles ×</th><th class="num" title="Multi ÷ product of singles: below 1 = the book shortens the combination">Ratio</th><th class="num" title="Multi × product of fair probabilities − 1: the EV if the legs were independent. Correlated legs make this optimistic.">EV indep.</th></tr></thead><tbody>'+
   r.books.map(b=>{
    const good=b.status==='ok'&&b.odds>1;
    return '<tr'+(good?'':' class="muted"')+'><td>'+esc(book(b.venue))+(good?'':'<small>'+esc(b.status+(b.error?': '+b.error:b.note?': '+b.note:''))+'</small>')+'</td>'+
     '<td class="num'+(good&&b.odds===best?' positive':'')+'">'+(good?b.odds.toFixed(2):'—')+'</td>'+
     '<td class="num">'+(b.product>1?b.product.toFixed(2):'—')+'</td>'+
     '<td class="num">'+(good&&b.ratio>0?b.ratio.toFixed(3):'—')+'</td>'+
     '<td class="num'+(good&&b.ev_indep>0?' positive':'')+'">'+(good&&b.ev_indep!=null?(100*b.ev_indep).toFixed(1)+'%':'—')+'</td></tr>';
   }).join('')+'</tbody></table></div><p class="muted">Confirm the final price on the book before betting: each book prices the combination itself, and some legs may not combine there.</p>';
 }
 async function price(){
  if(pricing||legs.length<2)return;
  pricing=true;draw();
  try{
   const r=await fetch('/api/sgm',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({legs:legs.map(l=>({market:l.market,side:l.side}))})});
   const text=await r.text();
   result=r.ok?{data:JSON.parse(text)}:{error:text.trim()||'HTTP '+r.status};
  }catch(e){result={error:'Could not price: '+e.message}}
  finally{pricing=false;draw()}
 }
 async function refresh(){
  // Called on every board tick while this view is open: cheap, fixtures only.
  if(Date.now()-fixturesAt<30000&&venues.length)return;
  fixturesAt=Date.now();
  try{
   if(!venues.length){const h=await (await fetch('/api/sgm/health',{cache:'no-store'})).json();if(!h.configured)throw new Error('multi pricing is not configured on this server');venues=h.venues||[];el('books').textContent='Books: '+venues.map(book).join(', ')}
   fixtures=await (await fetch('/api/fixtures',{cache:'no-store'})).json();
   gameOptions();
  }catch(e){el('error').textContent='Could not load: '+e.message;fixturesAt=0}
 }
 el('sport').addEventListener('change',()=>{gameOptions();if(el('game').value!==gameID){gameID=el('game').value;legs=[];result=null;loadGame()}});
 el('game').addEventListener('change',()=>{gameID=el('game').value;legs=[];result=null;loadGame()});
 el('search').addEventListener('input',draw);
 el('reload').addEventListener('click',loadGame);
 el('price').addEventListener('click',price);
 el('clear').addEventListener('click',()=>{legs=[];result=null;draw()});
 panel.addEventListener('click',e=>{
  const add=e.target.closest('[data-sg-add]'),rm=e.target.closest('[data-sg-remove]');
  if(add){
   const m=markets.find(x=>x.id===add.dataset.sgAdd),side=Number(add.dataset.side),at=legs.findIndex(l=>l.market===m?.id&&l.side===side);
   if(!m)return;
   if(at>=0)legs.splice(at,1);
   else if(!legs.some(l=>l.market===m.id)&&legs.length<20){const s=m.sides.find(s=>s.side===side);legs.push({market:m.id,side,key:m.key,subject:m.subject,label:s.label})}
  }else if(rm)legs.splice(Number(rm.dataset.sgRemove),1);
  else return;
  if(result&&!result.error)result.stale=true;
  draw();
 });
 window.SGMView={refresh};
})();
