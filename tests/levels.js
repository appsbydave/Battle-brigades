const BB=require('../engine.js'); const AI=require('../ai.js');
const [A,B]=(process.argv[2]||'captain,recruit').split(',');
const S={}; const add=(k,v=1)=>S[k]=(S[k]||0)+v;
for(let i=0;i<20;i++){
 const seed=900+i, sw=i%2; const lv={US:sw?B:A,CS:sw?A:B};
 const tiles=Object.keys(BB.TILES);
 const st=BB.newGame({seed,tiles:{US:{tile:tiles[seed%3],rot:seed%4},CS:{tile:tiles[(seed+1)%3],rot:(seed*3)%4}}});
 for(const s of ['US','CS']) for(let b=0;b<3;b++) BB.autoDeploy(st,s,b);
 BB.startBattle(st,seed%2?'US':'CS'); let g=0;
 while(!st.winner&&st.turn<120&&g++<2000){ const L=lv[st.active];
  if(st.phase==='move'){for(const a of AI.planMoves(st,L))BB.doMove(st,a.id,a.P)}
  else if(st.phase==='fire'){for(const gn of st.units.filter(u=>u.alive&&u.side===st.active&&u.type==='art')){const t=AI.chooseFire(st,gn,L);if(t){add(L+' shots');BB.doFire(st,gn.id,t)}if(st.winner)break}}
  else if(st.phase==='fight'){st.fightAssign=AI.chooseFights(st,L);const rs=BB.resolveFights(st);rs.forEach(r=>{add(L+' fights');add(L+' attackers',r.attackers.length);add(L+(r.diff>0?' won':r.diff<0?' lost':' drew'))})}
  while(BB.standPending(st))BB.lastStand(st,BB.standPending(st),'roll');if(!st.winner)BB.nextPhase(st);}
 add((st.winner?lv[st.winner]:'none')+' WINS'); add('turns',st.turn);
}
console.log(S);
