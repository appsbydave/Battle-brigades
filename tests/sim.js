const BB=require('../engine.js');
function assert(c,m){if(!c){console.error('FAIL',m);process.exitCode=1}}
// rulebook example: two Union infantry roll 1 and 5, Confederate rolls 2 -> removed
{
 const st=BB.newGame({seed:5,tiles:{US:{tile:'farm',rot:0},CS:{tile:'creek',rot:0}}});
 st.terrain.forEach(c=>{c.t='open';c.hill=0;c.road=0});
 st.units.forEach(u=>u.cells=[]);
 const U=id=>st.units.find(u=>u.id===id);
 U('US-i1').cells=[[4,5],[5,5]]; U('US-i2').cells=[[6,4],[6,5]];
 U('CS-i1').cells=[[4,4],[5,4]];
 // park everyone else far away
 let x=0; st.units.forEach(u=>{if(!u.cells.length){u.cells=u.type==='brig'?[[x,u.side==='US'?9:0]]:[[x,u.side==='US'?9:0]].concat([[x+1,u.side==='US'?9:0]]);x+= u.type==='brig'?1:2; if(x>18){x=0}}});
 // simpler: put remaining units dead-free positions
 st.units.forEach(u=>{ if(!['US-i1','US-i2','CS-i1'].includes(u.id)) u.cells=[]; });
 let y={US:9,CS:0},xx={US:0,CS:0};
 st.units.forEach(u=>{ if(u.cells.length) return; const s=u.side; const len=u.type==='brig'?1:2; if(xx[s]+len>20){xx[s]=0;y[s]+= s==='US'?-1:1;} u.cells=len===1?[[xx[s],y[s]]]:[[xx[s],y[s]],[xx[s]+1,y[s]]]; xx[s]+=len+1; });
 BB.startBattle(st,'US'); st.phase='fight';
 BB.defaultAssign(st);
 st.fightAssign={'US-i1':'CS-i1','US-i2':'CS-i1'};
 // attackers' dice in assignment order, then defender
 st.forced=[1,5,2];
 const r=BB.resolveFights(st);
 assert(r.length===1 && r[0].diff===3 && !U('CS-i1').alive,'rulebook example '+JSON.stringify(r));
 console.log('example:',r[0].outcome);
}
// random self-play to shake out crashes
let games=0,turnsTot=0,wins={US:0,CS:0,none:0};
for(let g=0;g<60;g++){
 const tiles=Object.keys(BB.TILES);
 const st=BB.newGame({seed:1000+g,tiles:{US:{tile:tiles[g%3],rot:g%4},CS:{tile:tiles[(g+1)%3],rot:(g*3)%4}},settings:{river:g%2?'barrier':'crossable'}});
 for(const s of ['US','CS']) for(let b=0;b<3;b++) BB.autoDeploy(st,s,b);
 const und=st.units.filter(u=>!u.cells.length); assert(!und.length,'deploy '+und.map(u=>u.id));
 BB.startBattle(st,'US');
 let guard=0;
 while(!st.winner && st.turn<150 && guard++<5000){
   if(st.phase==='move'){
     const mine=st.units.filter(u=>u.alive&&u.side===st.active);
     for(const u of mine){
       const opts=BB.moveOptions(st,u); if(!opts.length) continue;
       // greedy: move toward enemy
       const dir=st.active==='US'?-1:1;
       opts.sort((a,b)=>(a.y-b.y)*dir*-1 + (Math.random()-.5)*2 );
       const pick=opts[Math.floor(Math.random()*Math.min(3,opts.length))];
       const r=BB.doMove(st,u.id,pick); assert(r.ok,'move');
       // invariant: no overlap
       const seen=new Set(); st.units.filter(v=>v.alive).forEach(v=>v.cells.forEach(c=>{const k=c+'';assert(!seen.has(k),'overlap '+k+' '+v.id);seen.add(k)}));
     }
   } else if(st.phase==='fire'){
     st.units.filter(u=>u.alive&&u.side===st.active&&u.type==='art').forEach(g=>{const t=BB.fireTargets(st,g).filter(t=>t.ok);if(t.length)BB.doFire(st,g.id,t[0].id)});
   } else if(st.phase==='fight'){ BB.resolveFights(st); }
   while(BB.standPending(st)) BB.lastStand(st,BB.standPending(st),'roll');
   if(st.winner) break;
   BB.nextPhase(st);
   st.pendingHandover=false;
   const seen=new Set(); st.units.filter(v=>v.alive).forEach(v=>v.cells.forEach(c=>{const k=c+'';assert(!seen.has(k),'overlap after '+k+' '+v.id);seen.add(k); assert(c[0]>=0&&c[0]<20&&c[1]>=0&&c[1]<10,'oob')}));
 }
 games++; turnsTot+=st.turn; wins[st.winner||'none']++;
 JSON.stringify(st);
}
console.log({games,avgTurns:turnsTot/games,wins});
{
 const st=BB.newGame({seed:77,tiles:{US:{tile:'farm',rot:0},CS:{tile:'ridge',rot:0}}});
 for(const s of ['US','CS']) for(let b=0;b<3;b++) BB.autoDeploy(st,s,b);
 BB.startBattle(st,'US');
 for(let i=0;i<400&&!st.winner;i++){
   if(st.phase==='move'){ for(const u of st.units.filter(u=>u.alive&&u.side===st.active)){const o=BB.moveOptions(st,u); if(!o.length)continue; const dir=st.active==='US'?-1:1; o.sort((a,b)=>(b.y-a.y)*dir); BB.doMove(st,u.id,o[0]);}}
   else if(st.phase==='fire'){st.units.filter(u=>u.alive&&u.side===st.active&&u.type==='art').forEach(g=>{const t=BB.fireTargets(st,g).filter(t=>t.ok);if(t.length)BB.doFire(st,g.id,t[0].id)});}
   else if(st.phase==='fight') BB.resolveFights(st);
   if(!st.winner) BB.nextPhase(st);
 }
 const c={};st.log.forEach(l=>{const k=l.txt.replace(/[0-9]/g,'#').slice(0,40);c[k]=(c[k]||0)+1});
 console.log(st.turn,st.winner,Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,25));
 console.log(st.units.filter(u=>u.alive).map(u=>u.id+':'+u.cells.join('|')+(st.links[u.id]?'':' cut')).join('  '));
}
