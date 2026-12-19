/* Brigade Battles rules engine.
   Follows "American Civil War: Complete Illustrated Rules", Version 3, December 2026,
   with TravelBattle booklet values where the house rules defer to it.
   Pure state in, state out: no DOM. Dice come from a seeded generator kept in the state. */
(function (root) {
'use strict';

const W = 20, H = 10;
const SIDES = ['US', 'CS'];
const SIDE_NAME = { US: 'Union', CS: 'Confederate' };
const OTHER = { US: 'CS', CS: 'US' };
const HOME_ROW = { US: 9, CS: 0 };          // own board edge
const DEPLOY_ROWS = { US: [8, 9], CS: [0, 1] };
const REAR = { US: 1, CS: -1 };             // direction of "back"
const TYPE = {
  inf:  { name: 'Infantry',  mv: 1, len: 2 },
  cav:  { name: 'Cavalry',   mv: 2, len: 2 },
  art:  { name: 'Artillery', mv: 1, len: 2 },
  brig: { name: 'Brigadier', mv: 2, len: 1 }
};
const BRIG_NAME = ['1st Brigade', '2nd Brigade', '3rd Brigade'];

/* ---------- dice ---------- */
function rnd(st) {
  let t = (st.rng = (st.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function d6(st) {
  if (st.forced && st.forced.length) return st.forced.shift();
  return 1 + Math.floor(rnd(st) * 6);
}

/* ---------- terrain ---------- */
// . open  r road  w wood  h hill  H hill+road  t hill+wood  b building  y walled yard
// ~ river  = bridge  f ford
const TILES = {
  farm: { name: 'Farmstead', rows: [
    '...r......',
    '...r......',
    '.wwr...hh.',
    '.wwr..hhhh',
    '...rbbyhhh',
    '...ryyy.h.',
    '....r.....',
    '..ww.r....',
    '..ww..r...',
    '......r...'] },
  creek: { name: 'Creek crossing', rows: [
    '....~.....',
    '....~.....',
    'hh..~...ww',
    'hhh.~..www',
    'rrrr=rrrrr',
    'hh...~....',
    'h....~..b.',
    '...ww~..by',
    '...wwf..yy',
    '.....~....'] },
  ridge: { name: 'Ridge road', rows: [
    '..........',
    '..ww......',
    '.www..yb..',
    '......yb..',
    'rrrrrrrrrr',
    '..hhhhh...',
    '.hhhHhhh..',
    '.hhthHhh..',
    '..hhhhH.ww',
    '......r.w.'] }
};
const CH = {
  '.': { t: 'open' }, r: { t: 'open', road: 1 }, w: { t: 'wood' }, h: { t: 'open', hill: 1 },
  H: { t: 'open', hill: 1, road: 1 }, t: { t: 'wood', hill: 1 }, b: { t: 'bld' }, y: { t: 'yard' },
  '~': { t: 'river' }, '=': { t: 'bridge', road: 1 }, f: { t: 'ford' }
};
function rotRows(rows, k) {
  let g = rows.map(r => r.split(''));
  for (let i = 0; i < (k % 4 + 4) % 4; i++) {
    const n = g.length, old = g;
    g = old.map((row, y) => row.map((_, x) => old[n - 1 - x][y]));
  }
  return g;
}
function buildTerrain(tiles) {
  // tiles: { US:{tile,rot}, CS:{tile,rot} }  Union board on the left, Confederate on the right.
  const cells = new Array(W * H);
  [['US', 0], ['CS', 10]].forEach(([s, ox]) => {
    const g = rotRows(TILES[tiles[s].tile].rows, tiles[s].rot);
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
      const c = CH[g[y][x]] || CH['.'];
      cells[y * W + x + ox] = { t: c.t, road: c.road || 0, hill: c.hill || 0 };
    }
  });
  // building ids (one unit per building)
  let bid = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].t !== 'bld' || cells[i].b) continue;
    bid++; const stack = [i];
    while (stack.length) {
      const j = stack.pop(); if (cells[j].b) continue; cells[j].b = bid;
      const x = j % W, y = (j / W) | 0;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        if (inB(nx, ny) && cells[ny * W + nx].t === 'bld' && !cells[ny * W + nx].b) stack.push(ny * W + nx);
      });
    }
  }
  // edges
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = cells[y * W + x];
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => inB(x + dx, y + dy)).map(([dx, dy]) => cells[(y + dy) * W + x + dx]);
    if (c.t === 'wood') c.woodEdge = nb.some(n => n.t !== 'wood') ? 1 : 0;
    if (c.hill) c.hillEdge = nb.some(n => !n.hill) ? 1 : 0;
  }
  return cells;
}
function inB(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }
function T(st, x, y) { return st.terrain[y * W + x]; }

/* ---------- units ---------- */
const PRESETS = {
  balanced: { name: 'Balanced', b: [['inf', 'inf', 'inf', 'cav', 'art'], ['inf', 'inf', 'inf', 'cav', 'art'], ['inf', 'inf', 'cav', 'cav']] },
  screen:   { name: 'Cavalry screen', b: [['cav', 'cav', 'cav', 'cav'], ['inf', 'inf', 'inf', 'inf', 'art'], ['inf', 'inf', 'inf', 'inf', 'art']] },
  gunline:  { name: 'Gun line', b: [['inf', 'inf', 'inf', 'art', 'art'], ['inf', 'inf', 'inf', 'cav'], ['inf', 'inf', 'cav', 'cav', 'cav']] }
};
function makeArmy(side, preset) {
  const units = []; const n = { inf: 0, cav: 0, art: 0 };
  PRESETS[preset].b.forEach((list, b) => {
    units.push(mkUnit(side, 'brig', b, 'b' + (b + 1)));
    list.forEach(t => { n[t]++; units.push(mkUnit(side, t, b, t[0] + n[t])); });
  });
  return units;
}
function mkUnit(side, type, brig, tag) {
  return { id: side + '-' + tag, side, type, brig, cells: [], mounted: type === 'cav', alive: true,
    moved: false, moveLeft: 0, fired: false, shakenTurn: null, held: false, dismountedNow: false };
}
function setPreset(st, side, preset) {
  st.units = st.units.filter(u => u.side !== side).concat(makeArmy(side, preset));
}
function cycleBrigade(st, id) {
  const u = st.units.find(x => x.id === id); if (!u || u.type === 'brig') return;
  u.brig = (u.brig + 1) % 3;
}
function armyProblems(st, side) {
  const p = [];
  for (let b = 0; b < 3; b++) if (!st.units.some(u => u.side === side && u.brig === b && u.type !== 'brig'))
    p.push(BRIG_NAME[b] + ' needs at least one unit');
  return p;
}
function unitLabel(u) {
  const t = u.type === 'cav' && !u.mounted ? 'Cavalry (dismounted)' : TYPE[u.type].name;
  return SIDE_NAME[u.side] + ' ' + t + ', ' + BRIG_NAME[u.brig];
}
function shortLabel(u) {
  return (u.type === 'cav' && !u.mounted ? 'Dismounted cavalry' : TYPE[u.type].name) + ' (' + (u.brig + 1) + ')';
}

/* ---------- game creation ---------- */
function newGame(opts) {
  const st = {
    v: 1, rng: (opts.seed >>> 0) || 1, forced: null,
    settings: Object.assign({ river: 'crossable', dismWoods: true }, opts.settings || {}),
    tiles: opts.tiles, terrain: buildTerrain(opts.tiles),
    units: makeArmy('US', 'balanced').concat(makeArmy('CS', 'balanced')),
    phase: 'army', turn: 0, active: 'US', winner: null, log: [], fightAssign: {},
    deploy: null, pendingHandover: false
  };
  return st;
}
function log(st, txt, why) {
  st.log.push({ turn: st.turn, side: st.active, txt, why: why || '' });
  if (st.log.length > 300) st.log.splice(0, st.log.length - 300);
}

/* ---------- geometry ---------- */
function cheb(a, b) { return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])); }
function unitDist(a, b) { let m = 99; a.cells.forEach(p => b.cells.forEach(q => { m = Math.min(m, cheb(p, q)); })); return m; }
function touching(a, b) { return unitDist(a, b) <= 1; }           // corners count (brigade chain)
function inContact(a, b) {                                          // bases overlap by a square edge
  return a.cells.some(p => b.cells.some(q => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) === 1));
}
function placementCells(p) {
  return p.o === 's' ? [[p.x, p.y]] : p.o === 'h' ? [[p.x, p.y], [p.x + 1, p.y]] : [[p.x, p.y], [p.x, p.y + 1]];
}
function unitPlacement(u) {
  if (u.cells.length === 1) return { x: u.cells[0][0], y: u.cells[0][1], o: 's' };
  const [a, b] = u.cells;
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), o: a[1] === b[1] ? 'h' : 'v' };
}
function pkey(p) { return p.x + ',' + p.y + ',' + p.o; }
function stepOK(P, Q) {
  const a = placementCells(P), b = placementCells(Q);
  if (a.length === 1) return cheb(a[0], b[0]) <= 1;
  return (cheb(a[0], b[0]) <= 1 && cheb(a[1], b[1]) <= 1) || (cheb(a[0], b[1]) <= 1 && cheb(a[1], b[0]) <= 1);
}
function alive(st) { return st.units.filter(u => u.alive); }
function unitAt(st, x, y) { return st.units.find(u => u.alive && u.cells.some(c => c[0] === x && c[1] === y)); }
function cellsOf(u, f) { return u.cells.some(([x, y]) => f(x, y)); }
const isInfLike = u => u.type === 'inf' || (u.type === 'cav' && !u.mounted);
const isMountedCav = u => u.type === 'cav' && u.mounted;
const isDismounted = u => u.type === 'cav' && !u.mounted;
function inWood(st, u) { return cellsOf(u, (x, y) => T(st, x, y).t === 'wood'); }
function inBld(st, u) { return cellsOf(u, (x, y) => T(st, x, y).t === 'bld'); }
function builtUp(st, u) { return cellsOf(u, (x, y) => T(st, x, y).t === 'bld' || T(st, x, y).t === 'yard'); }
function onHill(st, u) { return cellsOf(u, (x, y) => T(st, x, y).hill); }
function inRiver(st, u) { return cellsOf(u, (x, y) => T(st, x, y).t === 'river' || T(st, x, y).t === 'ford'); }
function onRoad(st, cells) { return cells.some(([x, y]) => T(st, x, y).road); }
function inOpen(st, u) { return !inWood(st, u) && !builtUp(st, u); }

/* ---------- terrain permissions ---------- */
function canEnter(st, u, x, y, mountedOverride) {
  if (!inB(x, y)) return false;
  const c = T(st, x, y);
  const mounted = mountedOverride === undefined ? u.mounted : mountedOverride;
  const infLike = u.type === 'inf' || (u.type === 'cav' && !mounted);
  if (c.t === 'river' && st.settings.river === 'barrier') return false;
  if (c.t === 'wood') return u.type === 'inf' || (u.type === 'cav' && !mounted && st.settings.dismWoods);
  if (c.t === 'bld') return infLike;
  return true;
}
// is placement P legal for u (ignoring u itself). final=true allows ending on an enemy Brigadier.
function placementFree(st, u, P, final, mountedOverride) {
  const cells = placementCells(P); const bump = [];
  for (const [x, y] of cells) {
    if (!canEnter(st, u, x, y, mountedOverride)) return null;
    const o = unitAt(st, x, y);
    if (o && o !== u) {
      if (final && o.type === 'brig' && o.side !== u.side && u.type !== 'brig') { if (!bump.includes(o)) bump.push(o); }
      else return null;
    }
    const c = T(st, x, y);
    if (c.t === 'bld') {
      const other = st.units.find(v => v.alive && v !== u && cellsOf(v, (a, b) => T(st, a, b).b === c.b));
      if (other && !(other.type === 'brig' && other.side !== u.side && final)) return null;
    }
  }
  return { bump };
}

/* ---------- command: brigade chain ---------- */
function computeLinks(st, side) {
  const res = {};
  for (let b = 0; b < 3; b++) {
    const members = st.units.filter(u => u.alive && u.side === side && u.brig === b);
    const brig = members.find(u => u.type === 'brig'); if (!brig) continue;
    // a unit held after a rally waits for its Brigadier to reach it
    members.forEach(u => { if (u.held && touching(u, brig)) { u.held = false; log(st, shortLabel(u) + ' rejoins its Brigadier.'); } });
    const seen = new Set([brig.id]); const q = [brig];
    while (q.length) {
      const c = q.shift();
      members.forEach(m => { if (!seen.has(m.id) && touching(c, m)) { seen.add(m.id); q.push(m); } });
    }
    members.forEach(m => { res[m.id] = seen.has(m.id); });
  }
  return res;
}

/* ---------- turn flow ---------- */
function beginTurn(st) {
  st.links = computeLinks(st, st.active);
  st.units.forEach(u => {
    if (u.side !== st.active) return;
    u.moved = false; u.fired = false; u.dismountedNow = false;
    u.moveLeft = u.type === 'cav' ? (u.mounted ? 2 : 1) : TYPE[u.type].mv;
  });
  st.phase = 'move'; st.fightAssign = {}; st.fought = false;
  log(st, 'Turn ' + st.turn + ': ' + SIDE_NAME[st.active] + ' to move.');
}
function startBattle(st, first) {
  st.turn = 1; st.active = first; st.deploy = null; beginTurn(st);
}
function whyCantMove(st, u) {
  if (!u.alive) return 'Removed';
  if (u.side !== st.active) return 'Not your unit';
  if (st.phase !== 'move') return 'Units move only in the Move step';
  if (u.moved || u.moveLeft <= 0) return 'Already moved this turn';
  if (u.type !== 'brig' && u.shakenTurn === st.turn) return 'Turned round: it can only turn to face the front this turn (section 9)';
  if (u.held) return 'Waiting at the board edge for its Brigadier to reach it (section 10)';
  if (u.type !== 'brig' && !st.links[u.id]) return 'Cut off: no chain of touching units links it to its Brigadier at the start of the turn (section 1)';
  return '';
}
function canMove(st, u) { return !whyCantMove(st, u); }

function moveOptions(st, u) {
  if (!canMove(st, u)) return [];
  const allow = u.moveLeft, start = unitPlacement(u);
  const startRoad = onRoad(st, u.cells);
  const maxD = allow + (startRoad ? 1 : 0);
  const shapes = u.cells.length === 1 ? ['s'] : ['h', 'v'];
  const seen = new Set([pkey(start)]); let frontier = [start]; const out = [];
  for (let d = 1; d <= maxD; d++) {
    const next = [];
    for (const P of frontier) {
      for (const o of shapes) for (let x = P.x - 2; x <= P.x + 2; x++) for (let y = P.y - 2; y <= P.y + 2; y++) {
        const Q = { x, y, o }, k = pkey(Q);
        if (seen.has(k) || !stepOK(P, Q)) continue;
        const pass = placementFree(st, u, Q, false);
        const fin = pass || placementFree(st, u, Q, true);
        if (!fin) continue;
        seen.add(k);
        const roadOK = d <= allow || onRoad(st, placementCells(Q));
        if (roadOK) out.push(Object.assign({}, Q, { d, bump: fin.bump.map(b => b.id), road: d > allow }));
        if (pass) next.push(Q);
      }
    }
    frontier = next;
  }
  return out;
}
function doMove(st, id, P) {
  const u = st.units.find(x => x.id === id);
  const opt = moveOptions(st, u).find(o => pkey(o) === pkey(P));
  if (!opt) return { ok: false, msg: 'That move is not allowed.' };
  u.cells = placementCells(opt); u.moveLeft = 0; u.moved = true;
  log(st, shortLabel(u) + ' moves' + (opt.road ? ' (+1 for starting and ending on a road)' : '') + '.');
  opt.bump.forEach(id => displaceBrigadier(st, st.units.find(x => x.id === id)));
  return { ok: true };
}
function displaceBrigadier(st, b) {
  const [bx, by] = b.cells[0]; const cand = [];
  for (let r = 1; r <= 2; r++) for (let x = bx - r; x <= bx + r; x++) for (let y = by - r; y <= by + r; y++) {
    if (cheb([x, y], [bx, by]) !== r || !inB(x, y) || !canEnter(st, b, x, y) || unitAt(st, x, y)) continue;
    cand.push({ x, y, s: r * 10 - (y - by) * REAR[b.side] });
  }
  cand.sort((a, c) => a.s - c.s);
  if (cand.length) {
    b.cells = [[cand[0].x, cand[0].y]];
    log(st, SIDE_NAME[b.side] + ' Brigadier (' + (b.brig + 1) + ') steps out of the way.', 'Brigadiers cannot fight; an enemy moving into their square moves them 1 or 2 squares (section 9).');
  } else {
    b.cells = []; b.alive = false;
    log(st, SIDE_NAME[b.side] + ' Brigadier (' + (b.brig + 1) + ') has nowhere to go and is captured.');
  }
}
function canDismount(st, u) { return u.type === 'cav' && u.mounted && canMove(st, u) && u.moveLeft === 2; }
function canRemount(st, u) {
  return u.type === 'cav' && !u.mounted && !u.dismountedNow && canMove(st, u) &&
    u.cells.every(([x, y]) => canEnter(st, u, x, y, true));
}
function dismount(st, id) {
  const u = st.units.find(x => x.id === id); if (!canDismount(st, u)) return false;
  u.mounted = false; u.moveLeft = 1; u.dismountedNow = true;
  log(st, shortLabel(u) + ' dismounts and can move 1 square on foot.', 'Dismounting uses one of its two movement squares (section 5).');
  return true;
}
function remount(st, id) {
  const u = st.units.find(x => x.id === id); if (!canRemount(st, u)) return false;
  u.mounted = true; u.moveLeft = 0; u.moved = true;
  log(st, shortLabel(u) + ' remounts.', 'Remounting uses its move for the turn (match setting).');
  return true;
}

/* ---------- fire ---------- */
function enemyContact(st, u) { return alive(st).some(v => v.side !== u.side && v.type !== 'brig' && inContact(u, v)); }
function whyCantFire(st, u) {
  if (u.type !== 'art') return 'Only artillery fires';
  if (u.side !== st.active || st.phase !== 'fire') return 'Guns fire in their own Fire step';
  if (u.fired) return 'Already fired this turn';
  if (u.moved) return 'Moved this turn: a battery moves or fires, never both (section 8)';
  if (u.shakenTurn === st.turn) return 'Turned round this turn: cannot fire';
  if (enemyContact(st, u)) return 'Touching an enemy: it fights at close range instead (section 8)';
  const fr = alive(st).find(v => v.side === u.side && v !== u && v.type !== 'brig' && inContact(u, v) && enemyContact(st, v));
  if (fr) return 'Beside friendly units that are fighting: it joins the combat and cannot fire (section 8)';
  return '';
}
function lineCells(a, b) {
  const ax = a[0] + .5, ay = a[1] + .5, bx = b[0] + .5, by = b[1] + .5;
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 8); const out = []; const seen = new Set();
  for (let i = 1; i < n; i++) {
    const x = Math.floor(ax + (bx - ax) * i / n), y = Math.floor(ay + (by - ay) * i / n);
    if ((x === a[0] && y === a[1]) || (x === b[0] && y === b[1])) continue;
    const k = x + ',' + y; if (!seen.has(k)) { seen.add(k); out.push([x, y]); }
  }
  return out;
}
function cellSees(st, g, t, gun, target) {
  const gc = T(st, g[0], g[1]), tc = T(st, t[0], t[1]);
  if (gc.hill && !tc.hill && !gc.hillEdge) return 'the guns are not on the edge of the plateau';
  if (!gc.hill && tc.hill && !tc.hillEdge) return 'the target is not on the edge of the plateau';
  for (const [x, y] of lineCells(g, t)) {
    const c = T(st, x, y);
    if (c.t === 'bld') return 'a building is in the way';
    if (c.hill && !gc.hill) return 'a hill is in the way';
    const o = unitAt(st, x, y);
    if (o && o !== gun && o !== target && o.type !== 'brig' && !gc.hill && !tc.hill) return 'a unit is in the way';
  }
  return '';
}
function losCheck(st, gun, target) {
  // both gun squares must each see at least half of the target (one of its two squares)
  for (const g of gun.cells) {
    let ok = false, why = '';
    for (const t of target.cells) { const r = cellSees(st, g, t, gun, target); if (!r) { ok = true; break; } why = r; }
    if (!ok) return why;
  }
  return '';
}
function fireTargets(st, gun) {
  if (whyCantFire(st, gun)) return [];
  const out = [];
  alive(st).forEach(t => {
    if (t.side === gun.side || t.type === 'brig') return;
    const range = unitDist(gun, t); if (range > 6) return;
    const engaged = alive(st).some(v => v.side === gun.side && v.type !== 'brig' && inContact(v, t));
    const block = engaged ? 'it is in contact with your troops' : losCheck(st, gun, t);
    out.push({ id: t.id, range, need: Math.max(2, range), ok: !block, why: block });
  });
  return out;
}
function coverVsGuns(st, u) { return cellsOf(u, (x, y) => T(st, x, y).t === 'wood' || T(st, x, y).t === 'bld'); }
function doFire(st, gunId, targetId) {
  const gun = st.units.find(u => u.id === gunId), tgt = st.units.find(u => u.id === targetId);
  const opt = fireTargets(st, gun).find(o => o.id === targetId && o.ok);
  if (!opt) return null;
  gun.fired = true;
  const hit = d6(st); const res = { gun: gunId, target: targetId, range: opt.range, need: opt.need, hit, hits: hit >= opt.need, lines: [] };
  if (!res.hits) {
    res.outcome = 'Missed';
    log(st, shortLabel(gun) + ' fires at range ' + opt.range + ': rolled ' + hit + ', needed ' + opt.need + '+. Missed.');
    return res;
  }
  const e = d6(st), mod = coverVsGuns(st, tgt) ? -1 : 0, tot = e + mod;
  res.effect = e; res.mod = mod; res.total = tot;
  const why = 'Artillery hit: rolled ' + hit + ' (needed ' + opt.need + '+ at range ' + opt.range + '). Effect ' + e + (mod ? ' −1 for wood or building = ' + tot : '') + '.';
  if (tot <= 3) { res.outcome = 'Carries on'; log(st, shortLabel(gun) + ' hits ' + shortLabel(tgt) + ': it carries on.', why); }
  else if (tot === 4) { shake(st, tgt); res.outcome = 'Turns round and cannot move next turn'; log(st, shortLabel(gun) + ' hits ' + shortLabel(tgt) + ': it turns round and cannot move next turn.', why); }
  else if (tot === 5) { res.outcome = 'Falls back to its board edge and must rally'; log(st, shortLabel(gun) + ' hits ' + shortLabel(tgt) + ': it falls back to its board edge.', why); res.rally = fallBack(st, tgt, tgt.cells[0][0]); }
  else { res.outcome = 'Removed'; log(st, shortLabel(gun) + ' hits ' + shortLabel(tgt) + ': removed.', why); removeUnit(st, tgt); }
  return res;
}

/* ---------- results ---------- */
function shake(st, u) {
  const t = u.side === st.active ? st.turn + 2 : st.turn + 1;
  u.shakenTurn = Math.max(u.shakenTurn || 0, t);
}
function removeUnit(st, u) {
  u.alive = false; u.cells = [];
  const left = st.units.some(v => v.alive && v.side === u.side && v.brig === u.brig && v.type !== 'brig');
  if (!left && u.type !== 'brig') {
    const b = st.units.find(v => v.alive && v.side === u.side && v.brig === u.brig && v.type === 'brig');
    if (b) { b.alive = false; b.cells = []; }
    log(st, SIDE_NAME[u.side] + ' ' + BRIG_NAME[u.brig] + ' is destroyed.', 'A brigade with only its Brigadier left counts as destroyed.');
  }
  checkVictory(st);
}
function destroyedBrigades(st, side) {
  return [0, 1, 2].filter(b => !st.units.some(v => v.alive && v.side === side && v.brig === b && v.type !== 'brig'));
}
// House rule (Dec 2026): losing a second brigade does not end the battle at once. The losing player
// may concede or roll a D6 for a last stand: 1-3 defeat, 4-6 the battle goes on to the last man standing.
function lossLimit(st, side) { return st.lastStand && st.lastStand[side] ? 3 : 2; }
function checkVictory(st) {
  if (st.winner) return;
  st.lastStand = st.lastStand || {}; st.pendingStand = st.pendingStand || [];
  for (const side of [OTHER[st.active], st.active]) {
    const lost = destroyedBrigades(st, side).length;
    if (lost >= 3 || (lost >= 2 && st.lastStand[side] === false)) {
      st.winner = OTHER[side]; st.pendingStand = [];
      st.phase = 'over'; log(st, SIDE_NAME[st.winner] + ' wins: ' + (lost >= 3 ? 'every' : 'two') + ' enemy brigades destroyed.');
      return;
    }
    if (lost === 2 && st.lastStand[side] === undefined && !st.pendingStand.includes(side)) {
      st.pendingStand.push(side);
      log(st, SIDE_NAME[side] + ' has lost two brigades: fight on or concede?');
    }
  }
}
function standPending(st) { return st.pendingStand && st.pendingStand.length ? st.pendingStand[0] : null; }
// choice: 'roll' or 'concede'. Returns { side, roll, survive }.
function lastStand(st, side, choice) {
  if (!st.pendingStand || !st.pendingStand.includes(side)) return null;
  st.pendingStand = st.pendingStand.filter(s => s !== side);
  if (choice === 'concede') {
    st.lastStand[side] = false;
    log(st, SIDE_NAME[side] + ' concedes the battle.');
    st.winner = OTHER[side]; st.phase = 'over'; st.pendingStand = [];
    log(st, SIDE_NAME[st.winner] + ' wins.');
    return { side, roll: 0, survive: false };
  }
  const roll = d6(st), survive = roll >= 4;
  st.lastStand[side] = survive;
  log(st, SIDE_NAME[side] + ' rolls ' + roll + ' for a last stand: ' + (survive ? 'the battle goes on to the last man standing.' : 'defeat.'),
    'Last stand: 1–3 ends in defeat, 4–6 fights on until the last brigade falls.');
  if (!survive) checkVictory(st);
  return { side, roll, survive };
}
function fallBack(st, u, refX) {
  const rows = []; for (let i = 0; i < H; i++) rows.push(HOME_ROW[u.side] - i * REAR[u.side]);
  let dest = null;
  for (const y of rows) {
    const xs = []; for (let x = 0; x < W - 1; x++) xs.push(x);
    xs.sort((a, b) => Math.abs(a - refX) - Math.abs(b - refX));
    for (const x of xs) { const P = { x, y, o: 'h' }; if (placementFree(st, u, P, false)) { dest = P; break; } }
    if (dest) break;
  }
  if (!dest) { log(st, shortLabel(u) + ' finds no room at the board edge and leaves the battle.'); removeUnit(st, u); return { pass: false, roll: 0, need: 0 }; }
  u.cells = placementCells(dest);
  const need = u.type === 'art' ? 5 : 4, roll = d6(st);
  if (roll >= need) {
    u.held = true; shake(st, u);
    log(st, shortLabel(u) + ' rallies (rolled ' + roll + ', needed ' + need + '+). It waits for its Brigadier.', 'Rally: infantry and cavalry 4+, artillery 5+ (section 10).');
    return { pass: true, roll, need };
  }
  log(st, shortLabel(u) + ' fails to rally (rolled ' + roll + ', needed ' + need + '+) and leaves the battle.', 'Rally: infantry and cavalry 4+, artillery 5+ (section 10).');
  removeUnit(st, u);
  return { pass: false, roll, need };
}
function pushBack(st, u) {
  const dy = REAR[u.side];
  const dest = u.cells.map(([x, y]) => [x, y + dy]);
  const blocked = () => 'cannot fall back: blocked';
  for (const [x, y] of dest) if (!canEnter(st, u, x, y)) { shake(st, u); return blocked(); }
  const others = [...new Set(dest.map(([x, y]) => unitAt(st, x, y)).filter(o => o && o !== u))];
  for (const o of others) {
    if (o.type === 'brig' && o.side !== u.side) continue;
    const od = o.cells.map(([x, y]) => [x, y + dy]);
    const ok = od.every(([x, y]) => { const w = unitAt(st, x, y); return canEnter(st, o, x, y) && (!w || w === o || w === u || (w.type === 'brig' && w.side !== o.side && o.type !== 'brig')); });
    if (!ok) { shake(st, u); return blocked(); }
  }
  const bumped = [];
  for (const o of others) {
    if (o.type === 'brig' && o.side !== u.side) { bumped.push(o); continue; }
    const od = o.cells.map(([x, y]) => [x, y + dy]);
    od.forEach(([x, y]) => { const e = unitAt(st, x, y); if (e && e.type === 'brig' && e.side !== o.side && e !== o && !bumped.includes(e)) bumped.push(e); });
    o.cells = od;
    if (o.type !== 'brig') shake(st, o);
    log(st, shortLabel(o) + ' directly behind is pushed back too.');
  }
  u.cells = dest; shake(st, u);
  bumped.forEach(b => displaceBrigadier(st, b));
  return '';
}

/* ---------- fight ---------- */
function attackTargets(st, a) {
  return alive(st).filter(d => d.side !== a.side && d.type !== 'brig' && inContact(a, d))
    .map(d => {
      let why = '';
      if (isMountedCav(a) && isInfLike(d) && (inWood(st, d) || builtUp(st, d)))
        why = 'Mounted cavalry cannot attack infantry in woods, buildings or behind walls and fences (section 5)';
      return { id: d.id, ok: !why, why };
    });
}
function attackers(st) {
  return alive(st).filter(a => a.side === st.active && a.type !== 'brig' && attackTargets(st, a).some(t => t.ok));
}
function defaultAssign(st) {
  const as = {};
  attackers(st).forEach(a => {
    const cur = st.fightAssign[a.id];
    const opts = attackTargets(st, a).filter(t => t.ok);
    as[a.id] = opts.some(o => o.id === cur) ? cur : opts[0].id;
  });
  st.fightAssign = as; return as;
}
function cycleTarget(st, aId) {
  const a = st.units.find(u => u.id === aId); const opts = attackTargets(st, a).filter(t => t.ok);
  if (!opts.length) return;
  const i = opts.findIndex(o => o.id === st.fightAssign[aId]);
  st.fightAssign[aId] = opts[(i + 1) % opts.length].id;
}
function attackMods(st, a, d) {
  const m = [];
  if (onHill(st, a) && !onHill(st, d)) m.push([1, 'Attacking down off the edge of a hill']);
  if (isDismounted(a) && inOpen(st, a)) m.push([-1, 'Dismounted cavalry fighting in the open']);
  return m;
}
function defendMods(st, d, as) {
  const m = []; let dice = 1;
  if (d.type === 'inf' && builtUp(st, d)) { dice = 2; m.push([0, 'Infantry defending in a built-up area: +1 die']); }
  if (onHill(st, d) && as.some(a => !onHill(st, a))) m.push([1, 'Defending on the edge of a hill']);
  if (st.settings.river === 'crossable' && !inRiver(st, d) && as.some(a => inRiver(st, a))) m.push([1, 'Defending along a crossable river']);
  if (d.type === 'inf' && inWood(st, d) && as.some(a => isInfLike(a) && !inWood(st, a))) m.push([1, 'Infantry on a wood’s edge, attacked by infantry']);
  if (isDismounted(d) && inOpen(st, d)) m.push([-1, 'Dismounted cavalry fighting in the open']);
  return { dice, m };
}
function resolveFights(st) {
  const as = defaultAssign(st); const groups = {};
  Object.keys(as).forEach(a => { (groups[as[a]] = groups[as[a]] || []).push(a); });
  const results = [];
  // roll every die first, then apply results in order
  const plans = Object.keys(groups).map(dId => {
    const d = st.units.find(u => u.id === dId), As = groups[dId].map(id => st.units.find(u => u.id === id));
    const aRolls = As.map(a => { const mods = attackMods(st, a, d); const r = d6(st); return { id: a.id, roll: r, mods, score: r + mods.reduce((s, x) => s + x[0], 0) }; });
    const dm = defendMods(st, d, As); const dr = []; for (let i = 0; i < dm.dice; i++) dr.push(d6(st));
    const dRaw = Math.max(...dr), dScore = dRaw + dm.m.reduce((s, x) => s + x[0], 0);
    return { d, As, aRolls, dRolls: dr, dMods: dm.m, dScore };
  });
  for (const p of plans) {
    const best = p.aRolls.reduce((b, r) => r.score > b.score ? r : b, p.aRolls[0]);
    const diff = best.score - p.dScore;
    const r = { attackers: p.aRolls.map(x => Object.assign({ label: shortLabel(st.units.find(u => u.id === x.id)) }, x)),
      defender: { id: p.d.id, label: shortLabel(p.d), rolls: p.dRolls, mods: p.dMods, score: p.dScore },
      aSide: st.active, diff };
    if (!p.d.alive || !p.As.some(a => a.alive)) { r.outcome = 'No fight: a unit had already left'; results.push(r); continue; }
    let loser = null, margin = Math.abs(diff);
    if (diff > 0) loser = p.d; else if (diff < 0) loser = st.units.find(u => u.id === best.id);
    if (diff < 0) { // attacking side lost: the unit whose die counted takes the result
      const top = p.aRolls.slice().sort((x, y) => y.score - x.score).map(x => st.units.find(u => u.id === x.id)).find(u => u.alive);
      loser = top || loser;
    }
    if (!loser || !loser.alive) { r.outcome = diff === 0 ? 'Scores equal: the fight goes on next turn' : 'No effect'; results.push(r); log(st, 'Fight vs ' + shortLabel(p.d) + ': draw. The fight goes on.'); continue; }
    r.loser = loser.id; r.loserLabel = SIDE_NAME[loser.side] + ' ' + shortLabel(loser);
    const head = SIDE_NAME[loser.side] + ' ' + shortLabel(loser) + ' loses by ' + margin;
    const why = 'Highest attacking score ' + best.score + ' against defending ' + p.dScore + ' (section 9).';
    if (margin === 1) {
      const b = pushBack(st, loser);
      r.outcome = 'Lost by 1: moves back 1 square and turns round' + (b ? ' (' + b + ')' : '');
      log(st, head + ': moves back and turns round.', why);
    } else if (margin === 2) {
      const brig = st.units.find(u => u.alive && u.side === loser.side && u.brig === loser.brig && u.type === 'brig');
      const refX = brig ? brig.cells[0][0] : loser.cells[0][0];
      log(st, head + ': falls back to the board edge nearest its Brigadier.', why);
      const ra = fallBack(st, loser, refX);
      r.outcome = 'Lost by 2: falls back to the board edge. Rally ' + ra.roll + ' (needed ' + ra.need + '+): ' + (ra.pass ? 'holds' : 'leaves the battle');
    } else {
      r.outcome = 'Lost by ' + margin + ': removed';
      log(st, head + ': removed.', why);
      removeUnit(st, loser);
    }
    results.push(r);
    if (st.winner) break;
  }
  st.fightAssign = {}; st.fought = true;
  return results;
}

/* ---------- phase changes ---------- */
function gunsReady(st) { return alive(st).some(u => u.side === st.active && u.type === 'art' && !whyCantFire(st, u) && fireTargets(st, u).some(t => t.ok)); }
function nextPhase(st) {
  if (st.winner || standPending(st)) return;
  if (st.phase === 'move') {
    st.phase = 'fire';
    if (!gunsReady(st)) { log(st, 'No guns can fire.'); return nextPhase(st); }
    return;
  }
  if (st.phase === 'fire') {
    st.phase = 'fight';
    if (!attackers(st).length) { log(st, 'No units in contact.'); return nextPhase(st); }
    defaultAssign(st); return;
  }
  if (st.phase === 'fight') {
    if (!st.fought && attackers(st).length) resolveFights(st);
    if (st.winner) return;
    st.phase = 'recover';
    const rec = st.units.filter(u => u.alive && u.side === st.active && u.shakenTurn !== null && u.shakenTurn <= st.turn);
    rec.forEach(u => { u.shakenTurn = null; });
    if (rec.length) log(st, rec.length + ' unit' + (rec.length > 1 ? 's turn' : ' turns') + ' round to face the front.');
    return;
  }
  if (st.phase === 'recover') {
    st.turn++; st.active = OTHER[st.active]; st.pendingHandover = true; beginTurn(st);
  }
}

/* ---------- deployment ---------- */
function deployZone(side, x, y) { return DEPLOY_ROWS[side].includes(y); }
function canDeployAt(st, u, P) {
  return placementCells(P).every(([x, y]) => inB(x, y) && deployZone(u.side, x, y)) && !!placementFree(st, u, P, false) &&
    !placementFree(st, u, P, false).bump.length;
}
function deployUnit(st, id, P) {
  const u = st.units.find(x => x.id === id);
  if (!canDeployAt(st, u, P)) return false;
  u.cells = placementCells(P); return true;
}
function undeploy(st, id) { const u = st.units.find(x => x.id === id); if (u) u.cells = []; }
function autoDeploy(st, side, b) {
  const us = st.units.filter(u => u.side === side && u.brig === b && u.alive && !u.cells.length);
  const [r0, r1] = side === 'US' ? [8, 9] : [1, 0];   // front row first
  const centre = 3 + b * 7;
  const order = []; for (let x = 0; x < W; x++) order.push(x);
  order.sort((a, c) => Math.abs(a - centre) - Math.abs(c - centre));
  const fighters = us.filter(u => u.type !== 'brig').sort((a, c) => (a.type === 'art') - (c.type === 'art'));
  const placed = () => st.units.filter(v => v.side === side && v.brig === b && v.cells.length && v.type !== 'brig');
  fighters.forEach(u => {
    const cands = [];
    for (const y of [r0, r1]) for (const o of ['h', 'v']) for (let x = 0; x < W; x++) {
      const P = { x, y: o === 'v' ? Math.min(r0, r1) : y, o };
      if (!canDeployAt(st, u, P)) continue;
      const cs = placementCells(P), mates = placed();
      const touch = !mates.length || mates.some(m => m.cells.some(c => cs.some(q => cheb(c, q) <= 1)));
      cands.push({ P, s: (touch ? 0 : 1000) + (o === 'v' ? 50 : 0) + (y === r0 ? 0 : 3) + Math.abs(x + .5 - centre) });
    }
    cands.sort((a, c) => a.s - c.s);
    if (cands.length) u.cells = placementCells(cands[0].P);
  });
  const br = us.find(u => u.type === 'brig');
  if (br) {
    const mates = st.units.filter(u => u.side === side && u.brig === b && u.cells.length && u !== br);
    let best = null;
    for (const y of [r1, r0]) for (let x = 0; x < W; x++) {
      if (!canDeployAt(st, br, { x, y, o: 's' })) continue;
      const touch = mates.filter(m => m.cells.some(c => cheb(c, [x, y]) <= 1)).length;
      const s = touch * 10 - Math.abs(x - centre);
      if (!best || s > best.s) best = { x, y, s };
    }
    if (best) br.cells = [[best.x, best.y]];
  }
  return st.units.filter(u => u.side === side && u.brig === b && !u.cells.length).length === 0;
}
function brigadeDeployed(st, side, b) { return st.units.filter(u => u.side === side && u.brig === b).every(u => u.cells.length); }

const api = { W, H, SIDES, SIDE_NAME, OTHER, TYPE, TILES, PRESETS, BRIG_NAME, DEPLOY_ROWS, HOME_ROW,
  d6, newGame, buildTerrain, setPreset, cycleBrigade, armyProblems, unitLabel, shortLabel, log,
  placementCells, unitPlacement, pkey, unitAt, inContact, touching, computeLinks,
  whyCantMove, canMove, moveOptions, doMove, canDismount, canRemount, dismount, remount,
  whyCantFire, fireTargets, doFire, attackTargets, attackers, defaultAssign, cycleTarget, resolveFights,
  nextPhase, startBattle, standPending, lastStand, lossLimit, beginTurn, destroyedBrigades, deployZone, canDeployAt, deployUnit, undeploy, autoDeploy, brigadeDeployed,
  inWood, builtUp, onHill, inOpen, inRiver, pushBack, fallBack, removeUnit,
  unitDist, attackMods, defendMods, coverVsGuns, alive, isInfLike, isMountedCav, T, cheb, setPresetFor: setPreset };
root.BB = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
