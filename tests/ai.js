const BB=require('../engine.js'); const AI=require('../ai.js');
// odds check: one die each, no mods: P(attacker wins)=15/36
const M=AI.marginDist([0],1,0); let w=0; for(const k in M) if(+k>0) w+=M[k];
if(Math.abs(w-15/36)>1e-9) {console.error('FAIL odds',w);process.exitCode=1}
function play(lvUS,lvCS,seed){
 const tiles=Object.keys(BB.TILES);
 const st=BB.newGame({seed,tiles:{US:{tile:tiles[seed%3],rot:seed%4},CS:{tile:tiles[(seed+1)%3],rot:(seed*3)%4}},settings:{river:seed%2?'barrier':'crossable'}});
 const lv={US:lvUS,CS:lvCS};
 for(const s of ['US','CS']){ BB.setPresetFor(st,s,AI.choosePreset(lv[s])); for(let b=0;b<3;b++) BB.autoDeploy(st,s,b); }
 BB.startBattle(st,seed%2?'US':'CS');
 let guard=0;
 while(!st.winner && st.turn<120 && guard++<2000){
   const L=lv[st.active];
   if(st.phase==='move'){ for(const a of AI.planMoves(st,L)){ const r=BB.doMove(st,a.id,a.P); if(!r.ok) throw new Error('bad plan '+a.id); } }
   else if(st.phase==='fire'){ for(const g of st.units.filter(u=>u.alive&&u.side===st.active&&u.type==='art')){ const t=AI.chooseFire(st,g,L); if(t) BB.doFire(st,g.id,t); if(st.winner) break; } }
   else if(st.phase==='fight'){ st.fightAssign=AI.chooseFights(st,L); BB.resolveFights(st); }
   while(BB.standPending(st)) BB.lastStand(st,BB.standPending(st),'roll');
   if(!st.winner) BB.nextPhase(st);
 }
 return {winner:st.winner,turn:st.turn};
}
const pairs=(process.argv[3]?[process.argv[3].split(',')]:[['captain','captain'],['general','recruit'],['general','captain'],['captain','recruit']]);
const N=+process.argv[2]||16; const t0=Date.now();
for(const [a,b] of pairs){
  let r={a:0,b:0,none:0,turns:0};
  for(let i=0;i<N;i++){ const swap=i%2; const g=play(swap?b:a,swap?a:b,700+i); const wa= g.winner? ((g.winner==='US')!==!!swap?'a':'b'):'none'; r[wa]++; r.turns+=g.turn; }
  console.log(a,'vs',b, 'wins',r.a,'-',r.b,'unfinished',r.none,'avg turns',(r.turns/N).toFixed(1));
}
console.log('ms per game',((Date.now()-t0)/(N*pairs.length)).toFixed(0));
