/* Brigade Battles computer opponent.
   Plays by the same rules engine and sees only what a player sees. Dice are never peeked:
   it plans with exact D6 odds. Difficulty comes from how well it plans, not from cheating. */
(function (root) {
'use strict';
const BB = root.BB || (typeof require !== 'undefined' ? require('./engine.js') : null);

const LEVELS = {
  recruit: { name: 'Recruit', noise: 6, blunder: 0.25, cohesion: 3, terrain: 0, threat: 0, focus: 0, smartFight: false, plan: false, attackBar: 0 },
  captain: { name: 'Captain', noise: 1.5, blunder: 0.04, cohesion: 9, terrain: 0, threat: 0.5, focus: 0.5, smartFight: true, plan: true, attackBar: 0.5 },
  general: { name: 'General', noise: 0.3, blunder: 0, cohesion: 10, terrain: 2.5, threat: 1, focus: 1, smartFight: true, plan: true, attackBar: 1 }
};

/* ---------- odds ---------- */
// distribution of the highest of dice, each with its own modifier
function bestDist(mods) {
  // P(best <= s) = product of P(die + m <= s)
  const lo = Math.min(...mods) + 1, hi = Math.max(...mods) + 6, out = {};
  let prev = 0;
  for (let s = lo; s <= hi; s++) {
    let p = 1; mods.forEach(m => { p *= Math.min(1, Math.max(0, (s - m) / 6)); });
    out[s] = p - prev; prev = p;
  }
  return out;
}
// probabilities of each margin (attacker best minus defender best)
function marginDist(aMods, dDice, dMod) {
  const A = bestDist(aMods), D = bestDist(new Array(dDice).fill(dMod)), M = {};
  for (const a in A) for (const d in D) { const k = a - d; M[k] = (M[k] || 0) + A[a] * D[d]; }
  return M;
}
function unitValue(st, u, lvl) {
  let v = u.type === 'art' ? 9 : 10;
  const mates = st.units.filter(x => x.alive && x.side === u.side && x.brig === u.brig && x.type !== 'brig').length;
  if (mates === 1) v += 12 * (lvl.focus || 0.3);          // removing it destroys a brigade
  else if (mates === 2) v += 4 * lvl.focus;
  const lost = BB.destroyedBrigades(st, u.side).length;
  if (lost === 1 && mates === 1) v += 15;                  // that would win (or lose) the battle
  return v;
}
function lossValue(v, margin, isArt) {
  if (margin >= 3) return v;
  if (margin === 2) return v * (isArt ? 0.75 : 0.6);       // falls back; rally fails 1/2 (2/3 for guns)
  if (margin === 1) return v * 0.15;
  return 0;
}
// expected value of a fight, from the attacking side's view
function fightEV(st, As, d, lvl) {
  const aMods = As.map(a => BB.attackMods(st, a, d).reduce((s, m) => s + m[0], 0));
  const dm = BB.defendMods(st, d, As); const dMod = dm.m.reduce((s, m) => s + m[0], 0);
  const M = marginDist(aMods, dm.dice, dMod);
  const vd = unitValue(st, d, lvl), lead = As[0], va = unitValue(st, lead, lvl);
  let ev = 0, win = 0;
  for (const k in M) {
    const m = +k;
    if (m > 0) { ev += M[k] * lossValue(vd, m, d.type === 'art'); win += M[k]; }
    else if (m < 0) ev -= M[k] * lossValue(va, -m, lead.type === 'art');
  }
  return { ev, win };
}

/* ---------- helpers ---------- */
const enemiesOf = (st, side) => st.units.filter(u => u.alive && u.side !== side && u.type !== 'brig');
function centre(u) { const n = u.cells.length; return [u.cells.reduce((s, c) => s + c[0], 0) / n, u.cells.reduce((s, c) => s + c[1], 0) / n]; }
function withCells(u, cells, fn) { const keep = u.cells; u.cells = cells; try { return fn(); } finally { u.cells = keep; } }
function clone(st) { return JSON.parse(JSON.stringify(st)); }

// how much a battlefield position is worth to this unit
function terrainScore(st, u) {
  let s = 0;
  if (BB.onHill(st, u)) s += 1;
  if (u.type === 'inf' && BB.builtUp(st, u)) s += 1.5;
  if (u.type === 'inf' && BB.inWood(st, u)) s += 1;
  if (u.type === 'art' && BB.onHill(st, u)) s += 1;
  return s;
}
// enemy guns that could hit this unit next turn
function gunThreat(st, u) {
  let n = 0;
  st.units.forEach(g => {
    if (!g.alive || g.side === u.side || g.type !== 'art') return;
    const r = BB.unitDist(g, u); if (r < 2 || r > 6) return;
    n += (7 - Math.max(2, r)) / 6;
  });
  return n;
}
function linkedCount(st, side, b, brigCells) {
  const members = st.units.filter(u => u.alive && u.side === side && u.brig === b);
  const brig = members.find(u => u.type === 'brig'); if (!brig) return 0;
  return withCells(brig, brigCells, () => {
    const seen = new Set([brig.id]), q = [brig];
    while (q.length) { const c = q.shift(); members.forEach(m => { if (!seen.has(m.id) && BB.touching(c, m)) { seen.add(m.id); q.push(m); } }); }
    return seen.size - 1;
  });
}


/* ---------- attack planning ---------- */
function canCharge(st, a, f) { return !(BB.isMountedCav(a) && BB.isInfLike(f) && (BB.inWood(st, f) || BB.builtUp(st, f))); }
function contactPlacements(st, u, f) {
  return BB.moveOptions(st, u).filter(P => !P.bump.length && withCells(u, BB.placementCells(P), () => BB.inContact(u, f)));
}
function bestContact(st, u, f, lvl) {
  const opts = contactPlacements(st, u, f); if (!opts.length) return null;
  let best = null, bs = -1e9;
  opts.forEach(P => {
    const s = withCells(u, BB.placementCells(P), () => {
      const others = enemiesOf(st, u.side).filter(e => e !== f && BB.inContact(u, e)).length;   // avoid touching extra enemies
      return BB.attackMods(st, u, f).reduce((t, m) => t + m[0], 0) * 3 + terrainScore(st, u) * lvl.terrain - others * 2 - P.d * 0.1;
    });
    if (s > bs) { bs = s; best = P; }
  });
  return best;
}
function planAttacks(st, side, lvl, used, acts) {
  for (let round = 0; round < 6; round++) {
    let pick = null;
    enemiesOf(st, side).forEach(f => {
      const already = st.units.filter(a => a.alive && a.side === side && a.type !== 'brig' && BB.inContact(a, f) && canCharge(st, a, f));
      const cand = [];
      st.units.forEach(a => {
        if (!a.alive || a.side !== side || a.type === 'brig' || a.type === 'art' || used.has(a.id) || already.includes(a) || !BB.canMove(st, a) || !canCharge(st, a, f)) return;
        const P = bestContact(st, a, f, lvl); if (P) cand.push({ a, P });
      });
      if (!cand.length) return;
      // take the attackers in order and see how the odds grow
      let group = [], cells = [], bestEV = -1e9, bestN = 0;
      const sorted = cand.slice(0, 4);
      for (let n = 1; n <= sorted.length && n + already.length <= 4; n++) {
        const g = sorted.slice(0, n);
        const r = withMany(g.map(c => [c.a, BB.placementCells(c.P)]), () => fightEV(st, already.concat(g.map(c => c.a)), f, lvl));
        // count the counter-attack risk lightly: each unit committed is exposed next turn
        const ev = r.ev - n * 0.6 * lvl.threat + (r.win > 0.6 ? 1 : 0);
        if (ev > bestEV) { bestEV = ev; bestN = n; }
      }
      if (bestEV > lvl.attackBar && (!pick || bestEV > pick.ev)) pick = { f, ev: bestEV, group: sorted.slice(0, bestN) };
    });
    if (!pick) return;
    let moved = 0;
    for (const { a } of pick.group) {
      const P = bestContact(st, a, pick.f, lvl);
      used.add(a.id);
      if (!P) continue;
      BB.doMove(st, a.id, P); moved++;
      acts.push({ type: 'move', id: a.id, P: { x: P.x, y: P.y, o: P.o } });
    }
    if (!moved) return;
  }
}
function withMany(list, fn) {
  const keep = list.map(([u]) => u.cells); list.forEach(([u, c]) => { u.cells = c; });
  try { return fn(); } finally { list.forEach(([u], i) => { u.cells = keep[i]; }); }
}

/* ---------- move planning ---------- */
function scoreFighter(st, u, P, lvl, ctx) {
  const cells = BB.placementCells(P);
  return withCells(u, cells, () => {
    let s = 0;
    const foes = enemiesOf(st, u.side);
    const dist = foes.length ? Math.min(...foes.map(f => BB.unitDist(u, f))) : 0;
    // contact: what would this unit's attack be worth this turn?
    const contact = foes.filter(f => BB.inContact(u, f));
    if (contact.length) {
      const opts = contact.filter(f => !(BB.isMountedCav(u) && BB.isInfLike(f) && (BB.inWood(st, f) || BB.builtUp(st, f))));
      if (opts.length) {
        const best = Math.max(...opts.map(f => {
          const friends = st.units.filter(a => a.alive && a.side === u.side && a !== u && a.type !== 'brig' && BB.inContact(a, f));
          return fightEV(st, [u].concat(friends), f, lvl).ev - (friends.length ? fightEV(st, friends, f, lvl).ev : 0);
        }));
        s += best * 1.2;
      } else s -= 4;   // stuck against infantry it may not charge
    }
    if (u.type === 'art') {
      // guns want targets at range 3 to 5 and no enemy within reach
      const inRange = foes.filter(f => { const r = BB.unitDist(u, f); return r >= 2 && r <= 6; }).length;
      s += Math.min(inRange, 3) * 2 - (dist <= 2 ? 8 : 0) - (dist > 6 ? (dist - 6) * 1.5 : 0);
    } else {
      s -= dist * (ctx.aggro || 1.6);
    }
    // stay with the brigade
    const mates = st.units.filter(m => m.alive && m.side === u.side && m.brig === u.brig && m !== u);
    const touch = mates.some(m => BB.touching(u, m));
    s += touch ? lvl.cohesion * 0.4 : -lvl.cohesion;
    // terrain, guns, focus
    s += terrainScore(st, u) * lvl.terrain;
    s -= gunThreat(st, u) * 2 * lvl.threat;
    if (lvl.focus && ctx.weakSide) {
      const weak = foes.filter(f => f.brig === ctx.weakBrig);
      if (weak.length) s -= Math.min(...weak.map(f => BB.unitDist(u, f))) * 0.4 * lvl.focus;
    }
    // don't wander back towards our own edge
    s += (BB.HOME_ROW[u.side] === 9 ? (9 - centre(u)[1]) : centre(u)[1]) * 0.15;
    return s + (Math.random() - 0.5) * lvl.noise;
  });
}
function scoreBrigadier(st, b, P, lvl) {
  const cells = BB.placementCells(P);
  const linked = linkedCount(st, b.side, b.brig, cells);
  return withCells(b, cells, () => {
    const mates = st.units.filter(m => m.alive && m.side === b.side && m.brig === b.brig && m !== b);
    let cx = 0, cy = 0; mates.forEach(m => { const c = centre(m); cx += c[0]; cy += c[1]; });
    if (mates.length) { cx /= mates.length; cy /= mates.length; }
    const dc = Math.hypot(cells[0][0] - cx, cells[0][1] - cy);
    const danger = enemiesOf(st, b.side).some(f => BB.touching(b, f)) ? 4 : 0;
    // stay a step behind the line
    const back = BB.HOME_ROW[b.side] === 9 ? cells[0][1] - cy : cy - cells[0][1];
    return linked * 10 - dc * 0.8 - danger + (back > 0 && back < 2.5 ? 1 : 0) + (Math.random() - 0.5) * lvl.noise * 0.3;
  });
}
function planMoves(st0, level) {
  const lvl = LEVELS[level] || LEVELS.captain;
  const st = clone(st0); st.log = []; const side = st.active, acts = [];
  const foes = enemiesOf(st, side);
  // weakest enemy brigade (fewest fighting units left)
  const counts = [0, 1, 2].map(b => foes.filter(f => f.brig === b).length);
  const alive = counts.map((c, b) => [c, b]).filter(x => x[0] > 0).sort((a, b) => a[0] - b[0]);
  const ctx = { weakSide: alive.length > 0, weakBrig: alive.length ? alive[0][1] : -1, aggro: 1.6 + Math.max(0, (st.turn - 30) / 20) };   // press harder in a long game
  const used = new Set();
  // 1. plan attacks: bring two or three units onto one enemy where the odds favour us
  if (lvl.plan) planAttacks(st, side, lvl, used, acts);
  // 2. everyone else advances, holds good ground and keeps the brigade together
  const mine = st.units.filter(u => u.alive && u.side === side && u.type !== 'brig' && !used.has(u.id) && BB.canMove(st, u));
  const order = mine.sort((a, b) => {
    const da = foes.length ? Math.min(...foes.map(f => BB.unitDist(a, f))) : 0, db = foes.length ? Math.min(...foes.map(f => BB.unitDist(b, f))) : 0;
    return da - db;
  });
  for (const u of order) {
    if (u.type === 'art') {          // guns that can already fire stay put
      const save = st.phase; st.phase = 'fire';
      const canShoot = !BB.whyCantFire(st, u) && BB.fireTargets(st, u).some(t => t.ok);
      st.phase = save;
      if (canShoot) continue;
    }
    const opts = BB.moveOptions(st, u); if (!opts.length) continue;
    const here = BB.unitPlacement(u);
    let best = null, bestS = scoreFighter(st, u, here, lvl, ctx);
    if (Math.random() < lvl.blunder) { best = opts[Math.floor(Math.random() * opts.length)]; }
    else opts.forEach(P => { const s = scoreFighter(st, u, P, lvl, ctx); if (s > bestS) { bestS = s; best = P; } });
    if (best) { BB.doMove(st, u.id, best); acts.push({ type: 'move', id: u.id, P: { x: best.x, y: best.y, o: best.o } }); }
  }
  // Brigadiers last, to keep their brigades linked for next turn
  st.units.filter(u => u.alive && u.side === side && u.type === 'brig' && BB.canMove(st, u)).forEach(b => {
    const opts = BB.moveOptions(st, b); if (!opts.length) return;
    let best = null, bestS = scoreBrigadier(st, b, BB.unitPlacement(b), lvl);
    opts.forEach(P => { const s = scoreBrigadier(st, b, P, lvl); if (s > bestS) { bestS = s; best = P; } });
    if (best) { BB.doMove(st, b.id, best); acts.push({ type: 'move', id: b.id, P: { x: best.x, y: best.y, o: best.o } }); }
  });
  return acts;
}

/* ---------- fire ---------- */
function chooseFire(st, gun, level) {
  const lvl = LEVELS[level] || LEVELS.captain;
  const ts = BB.fireTargets(st, gun).filter(t => t.ok); if (!ts.length) return null;
  if (Math.random() < lvl.blunder) return ts[Math.floor(Math.random() * ts.length)].id;
  let best = null, bs = -1;
  ts.forEach(t => {
    const u = st.units.find(x => x.id === t.id), v = unitValue(st, u, lvl);
    const ph = (7 - t.need) / 6, cover = BB.coverVsGuns(st, u) ? 1 : 0;
    // effect roll: 6 removes, 5 falls back, 4 turns round (one lower in cover)
    const p6 = cover ? 0 : 1 / 6, p5 = 1 / 6, p4 = 1 / 6;
    const ev = ph * (p6 * v + p5 * v * (u.type === 'art' ? 0.75 : 0.6) + p4 * 1.5) + (Math.random() - 0.5) * lvl.noise * 0.05;
    if (ev > bs) { bs = ev; best = t.id; }
  });
  return best;
}

/* ---------- fight ---------- */
function chooseFights(st, level) {
  const lvl = LEVELS[level] || LEVELS.captain;
  const as = BB.attackers(st); const assign = {};
  if (!lvl.smartFight) {
    as.forEach(a => { const o = BB.attackTargets(st, a).filter(t => t.ok); assign[a.id] = o[Math.floor(Math.random() * o.length)].id; });
    return assign;
  }
  // start with each attacker on its best single target, then improve one change at a time
  const total = A => {
    const g = {}; Object.keys(A).forEach(k => (g[A[k]] = g[A[k]] || []).push(st.units.find(u => u.id === k)));
    return Object.keys(g).reduce((s, d) => s + fightEV(st, g[d], st.units.find(u => u.id === d), lvl).ev, 0);
  };
  as.forEach(a => {
    const o = BB.attackTargets(st, a).filter(t => t.ok);
    let b = o[0].id, bs = -1e9;
    o.forEach(t => { const v = fightEV(st, [a], st.units.find(u => u.id === t.id), lvl).ev; if (v > bs) { bs = v; b = t.id; } });
    assign[a.id] = b;
  });
  let improved = true, guard = 0;
  while (improved && guard++ < 20) {
    improved = false; const base = total(assign);
    for (const a of as) for (const t of BB.attackTargets(st, a).filter(t => t.ok)) {
      if (t.id === assign[a.id]) continue;
      const old = assign[a.id]; assign[a.id] = t.id;
      if (total(assign) > base + 0.01) { improved = true; break; }
      assign[a.id] = old;
    }
  }
  return assign;
}

/* ---------- army ---------- */
function choosePreset(level) {
  const p = level === 'recruit' ? ['balanced', 'screen', 'gunline'] : ['balanced', 'gunline', 'balanced'];
  return p[Math.floor(Math.random() * p.length)];
}

const api = { LEVELS, planMoves, chooseFire, chooseFights, choosePreset, fightEV, marginDist };
root.BBAI = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
