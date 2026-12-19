const BB=require('../engine.js');
let wins={US:0,CS:0,none:0},turns=0,fights=0,fires=0;
for(let g=0;g<80;g++){
 const tiles=Object.keys(BB.TILES);
 const st=BB.newGame({seed:500+g,tiles:{US:{tile:tiles[g%3],rot:g%4},CS:{tile:tiles[(g+1)%3],rot:(g*3)%4}},settings:{river:g%2?'barrier':'crossable'}});
 for(const s of ['US','CS']) for(let b=0;b<3;b++) BB.autoDeploy(st,s,b);
 BB.startBattle(st,g%2?'US':'CS');
 for(let i=0;i<2000&&!st.winner&&st.turn<200;i++){
   if(st.phase==='move'){
     const mine=st.units.filter(u=>u.alive&&u.side===st.active);
     const dir=st.active==='US'?-1:1;
     // advance whole brigades: front units first
     mine.filter(u=>u.type!=='brig').sort((a,b)=>(a.cells[0][1]-b.cells[0][1])*dir*-1).forEach(u=>{const o=BB.moveOptions(st,u).filter(p=>p.o==='h'||Math.random()<.2); if(!o.length)return; o.sort((a,b)=>(b.y-a.y)*dir + (Math.random()-.5)); BB.doMove(st,u.id,o[0]);});
     mine.filter(u=>u.type==='brig').forEach(b=>{const o=BB.moveOptions(st,b); if(!o.length)return; const mates=st.units.filter(m=>m.alive&&m.side===b.side&&m.brig===b.brig&&m!==b);
       const sc=p=>mates.filter(m=>m.cells.some(c=>Math.max(Math.abs(c[0]-p.x),Math.abs(c[1]-p.y))<=1)).length*10-Math.abs(p.y-(st.active==='US'?6:3)); o.sort((a,c)=>sc(c)-sc(a)); BB.doMove(st,b.id,o[0]);});
   } else if(st.phase==='fire'){st.units.filter(u=>u.alive&&u.side===st.active&&u.type==='art').forEach(gn=>{const t=BB.fireTargets(st,gn).filter(t=>t.ok);if(t.length){fires++;BB.doFire(st,gn.id,t[0].id)}});}
   else if(st.phase==='fight'){fights+=BB.resolveFights(st).length;}
   while(BB.standPending(st)) BB.lastStand(st,BB.standPending(st),'roll');
   if(!st.winner) BB.nextPhase(st);
 }
 wins[st.winner||'none']++; turns+=st.turn;
}
console.log(wins,'avg turns',turns/80,'fights',fights,'fires',fires);
