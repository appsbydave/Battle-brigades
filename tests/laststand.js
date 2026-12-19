// Last-stand house rule: losing a second brigade asks for a roll; 1-3 defeat, 4-6 fight on to the last brigade.
const BB=require('../engine.js');
function assert(c,m){ if(!c){ console.error('FAIL',m); process.exitCode=1; } else console.log('ok',m); }
function setup(){
  const st=BB.newGame({seed:3,tiles:{US:{tile:'farm',rot:0},CS:{tile:'creek',rot:0}}});
  for(const s of ['US','CS']) for(let b=0;b<3;b++) BB.autoDeploy(st,s,b);
  BB.startBattle(st,'US');
  const kill=(side,b)=>st.units.filter(u=>u.alive&&u.side===side&&u.brig===b&&u.type!=='brig').forEach(u=>BB.removeUnit(st,u));
  return {st,kill};
}
{ const {st,kill}=setup(); kill('CS',0); kill('CS',1);
  assert(!st.winner && BB.standPending(st)==='CS','second brigade lost asks for a decision');
  BB.nextPhase(st); assert(st.phase==='move','play waits for the decision');
  st.forced=[3]; const r=BB.lastStand(st,'CS','roll');
  assert(!r.survive && st.winner==='US','roll of 3 is defeat'); }
{ const {st,kill}=setup(); kill('CS',0); kill('CS',1);
  st.forced=[4]; const r=BB.lastStand(st,'CS','roll');
  assert(r.survive && !st.winner && !BB.standPending(st),'roll of 4 fights on');
  kill('CS',2); assert(st.winner==='US','losing the last brigade ends it'); }
{ const {st,kill}=setup(); kill('US',1); kill('US',2);
  BB.lastStand(st,'US','concede'); assert(st.winner==='CS','conceding ends it'); }
