{
'use strict';
const BB = window.BB;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SAVE_KEY = 'brigade-battles-save-v1';
const BRIG_COL = ['#e69f00', '#56b4e9', '#cc79a7'];
const SIDE_COL = { US: '#2f4d8f', CS: '#7d848c' };
const PH = [['move', 'Move', 'var(--move)'], ['fire', 'Fire', 'var(--fire)'], ['fight', 'Fight', 'var(--fight)'], ['recover', 'Recover', 'var(--recover)']];
const ART = { US: { inf: 'us_inf', cav: 'us_cav', art: 'us_art', brig: 'us_brig' }, CS: { inf: 'cs_inf', cav: 'cs_cav', art: 'cs_art', brig: 'cs_brig' } };
const img = (u, bust) => 'img/' + ART[u.side][u.type] + (bust ? '_b' : '') + '.webp';
const NS = 'http://www.w3.org/2000/svg';

let app = null;
window.__app = () => app;
function fresh() {
  return { screen: 'title', st: null, setup: { tiles: { US: { tile: 'farm', rot: null, roll: null }, CS: { tile: 'creek', rot: null, roll: null } }, river: 'crossable', woods: 1 },
    armySide: 'US', dep: null, sel: null, ghost: null, flip: true, zoom: 1, undo: [], logOpen: false,
    mode: 'pnp', aiSide: 'CS', aiPick: 'random', level: 'captain', aiSpeed: '1x', aiNote: '' };
}

/* ---------- save ---------- */
function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(app)); } catch (e) {}
}
function loadSaved() {
  try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
window.claude?.hot?.snapshot?.(() => app);

/* ---------- dice drawing ---------- */
const PIPS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
function dieSVG(n, tint) {
  const p = (PIPS[n] || []).map(([x, y]) => `<circle cx="${10 + x * 10}" cy="${10 + y * 10}" r="3.2" fill="#2a2218"/>`).join('');
  return `<svg class="die" viewBox="0 0 40 40" aria-label="die showing ${n}"><rect x="2" y="2" width="36" height="36" rx="8" fill="${tint || '#fbf3dc'}" stroke="#2a2218" stroke-width="2.5"/><g transform="translate(0,0)">${p}</g></svg>`;
}

/* ---------- screens ---------- */
function show(id) {
  ['title', 'setup', 'army', 'battle'].forEach(s => $(s).classList.toggle('show', s === id));
  app.screen = id;
}
function modal(html, opts) {
  $('mbox').innerHTML = html; $('modal').classList.add('show');
  const ok = $('mbox').querySelector('[data-close]');
  if (ok) ok.focus();
}
function closeModal() { $('modal').classList.remove('show'); $('mbox').innerHTML = ''; }
$('modal').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'close') { closeModal(); render(); }
  else if (MACT[a]) MACT[a](b);
});
const MACT = {};

/* ---------- terrain drawing ---------- */
function terrainSVG(cells, w, h, view) {
  const S = 100;
  const D = view ? view.D : (x, y) => [x, y];
  const DW = view ? view.DW : w, DH = view ? view.DH : h;
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h) ? cells[y * w + x] : null;
  let o = '';
  // ground
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y), [dx, dy] = D(x, y);
    let f = x < w / 2 ? '#b5cc84' : '#aec77e';
    if (c.hill) f = '#cdbb7e';
    if (c.t === 'yard') f = c.hill ? '#cdb98a' : '#d9c79a';
    o += `<rect x="${dx * S}" y="${dy * S}" width="${S}" height="${S}" fill="${f}"/>`;
    if (c.hill && !c.road && c.t === 'open') o += `<path d="M${dx * S + 20} ${dy * S + 70}q15 -14 30 0M${dx * S + 52} ${dy * S + 40}q12 -10 24 0" stroke="#a8935a" stroke-width="4" fill="none" stroke-linecap="round"/>`;
  }
  // river
  const isRiv = c => c && (c.t === 'river' || c.t === 'ford' || c.t === 'bridge');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y); if (!isRiv(c)) continue; const [dx, dy] = D(x, y);
    o += `<rect x="${dx * S}" y="${dy * S}" width="${S}" height="${S}" fill="${c.t === 'ford' ? '#8fc0de' : '#5f9bd0'}"/>`;
    [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(([ax, ay]) => {
      const n = at(x + ax, y + ay);
      if (isRiv(n) && !isRiv(at(x + ax, y)) && !isRiv(at(x, y + ay))) {
        const [ex, ey] = D(x + ax, y + ay);
        o += `<line x1="${dx * S + 50}" y1="${dy * S + 50}" x2="${ex * S + 50}" y2="${ey * S + 50}" stroke="#5f9bd0" stroke-width="72" stroke-linecap="round"/>`;
      }
    });
    o += `<path d="M${dx * S + 18} ${dy * S + 40}q16 -10 32 0t32 0M${dx * S + 18} ${dy * S + 68}q16 -10 32 0t32 0" stroke="#cfe6f5" stroke-width="4" fill="none" opacity=".8"/>`;
    if (c.t === 'ford') o += [20, 45, 70].map((k, i) => `<circle cx="${dx * S + k + 6}" cy="${dy * S + 30 + i * 18}" r="7" fill="#9a958a" stroke="#5d584f" stroke-width="2"/>`).join('');
  }
  // roads: dark verge then pale track
  const isRoad = c => c && c.road;
  const segs = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!isRoad(at(x, y))) continue;
    [[1, 0], [0, 1], [1, 1], [1, -1]].forEach(([ax, ay]) => {
      if (!isRoad(at(x + ax, y + ay))) return;
      if (ax && ay && (isRoad(at(x + ax, y)) || isRoad(at(x, y + ay)))) return;
      segs.push([x, y, x + ax, y + ay]);
    });
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([ax, ay]) => isRoad(at(x + ax, y + ay))).length;
    if (nb <= 1) [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([ax, ay]) => { if (at(x + ax, y + ay) === null) segs.push([x, y, x + ax * .5, y + ay * .5]); });
  }
  [['#8c7550', 30], ['#e2cf9f', 20]].forEach(([col, sw]) => segs.forEach(([x1, y1, x2, y2]) => {
    const [a1, b1] = D(x1, y1), [a2, b2] = D(x2, y2);
    o += `<line x1="${a1 * S + 50}" y1="${b1 * S + 50}" x2="${a2 * S + 50}" y2="${b2 * S + 50}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>`;
  }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y); if (!c.road) continue; const [dx, dy] = D(x, y);
    if (c.t === 'bridge') o += `<rect x="${dx * S + 6}" y="${dy * S + 22}" width="88" height="56" rx="6" fill="#bdb6a6" stroke="#5d584f" stroke-width="5"/><rect x="${dx * S + 6}" y="${dy * S + 40}" width="88" height="20" fill="#e2cf9f"/>`;
  }
  // woods
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y); if (c.t !== 'wood') continue; const [dx, dy] = D(x, y);
    o += `<rect x="${dx * S}" y="${dy * S}" width="${S}" height="${S}" fill="${c.hill ? '#6f8f45' : '#5e8a48'}"/>`;
    [[28, 30, 20], [70, 28, 18], [48, 62, 22], [22, 76, 15], [78, 72, 16]].forEach(([a, b, r]) =>
      o += `<circle cx="${dx * S + a}" cy="${dy * S + b}" r="${r}" fill="#3f6b33" stroke="#2c4d24" stroke-width="3"/>`);
  }
  // buildings
  const doneB = new Set();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y); if (c.t !== 'bld' || doneB.has(c.b)) continue; doneB.add(c.b);
    let x0 = 99, y0 = 99, x1 = -1, y1 = -1;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (at(i, j).t === 'bld' && at(i, j).b === c.b) {
      const [a, b] = D(i, j); x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, a); y1 = Math.max(y1, b);
    }
    const X = x0 * S + 12, Y = y0 * S + 12, Wd = (x1 - x0 + 1) * S - 24, Hd = (y1 - y0 + 1) * S - 24;
    const red = c.b % 2;
    o += `<rect x="${X}" y="${Y}" width="${Wd}" height="${Hd}" rx="6" fill="${red ? '#b5412f' : '#f1ece0'}" stroke="#2a2218" stroke-width="5"/>`;
    o += Wd > Hd ? `<line x1="${X}" y1="${Y + Hd / 2}" x2="${X + Wd}" y2="${Y + Hd / 2}" stroke="${red ? '#7c2a1f' : '#b9b09b'}" stroke-width="6"/>`
      : `<line x1="${X + Wd / 2}" y1="${Y}" x2="${X + Wd / 2}" y2="${Y + Hd}" stroke="${red ? '#7c2a1f' : '#b9b09b'}" stroke-width="6"/>`;
  }
  // edges: wood edge, hill rim, yard walls
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y), [dx, dy] = D(x, y);
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([ax, ay]) => {
      const n = at(x + ax, y + ay); if (!n) return;
      const [nx, ny] = D(x + ax, y + ay); const sx = nx - dx, sy = ny - dy;
      const x1 = dx * S + (sx === 1 ? S : 0), y1 = dy * S + (sy === 1 ? S : 0);
      const x2 = sx ? x1 : x1 + S, y2 = sy ? y1 : y1 + S;
      if (c.t === 'wood' && n.t !== 'wood') o += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f3a18" stroke-width="9" stroke-linecap="round"/>`;
      if (c.hill && !n.hill) o += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#8a6a35" stroke-width="8" stroke-linecap="round"/>`;
      if (c.t === 'yard' && n.t !== 'yard' && n.t !== 'bld') o += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#8d8676" stroke-width="10" stroke-dasharray="14 6"/>`;
    });
  }
  // grid
  for (let x = 1; x < DW; x++) o += `<line x1="${x * S}" y1="0" x2="${x * S}" y2="${DH * S}" stroke="#30401c" stroke-opacity=".16" stroke-width="2"/>`;
  for (let y = 1; y < DH; y++) o += `<line x1="0" y1="${y * S}" x2="${DW * S}" y2="${y * S}" stroke="#30401c" stroke-opacity=".16" stroke-width="2"/>`;
  if (w === 20) { // seam between the two terrain boards
    const [a1, b1] = D(9, 0), [a2, b2] = D(10, 0);
    o += a1 !== a2 ? `<line x1="${Math.max(a1, a2) * S}" y1="0" x2="${Math.max(a1, a2) * S}" y2="${DH * S}" stroke="#30401c" stroke-opacity=".55" stroke-width="5"/>`
      : `<line x1="0" y1="${Math.max(b1, b2) * S}" x2="${DW * S}" y2="${Math.max(b1, b2) * S}" stroke="#30401c" stroke-opacity=".55" stroke-width="5"/>`;
  }
  return o;
}
function tilePreview(key, rot) {
  const t = { US: { tile: key, rot: rot || 0 }, CS: { tile: key, rot: rot || 0 } };
  const cells = BB.buildTerrain(t).filter((_, i) => i % 20 < 10);
  return `<svg viewBox="0 0 1000 1000">${terrainSVG(cells, 10, 10)}</svg>`;
}

/* ---------- setup screen ---------- */
const isAI = () => app.mode === 'ai';
const humanSide = () => isAI() ? BB.OTHER[app.aiSide] : null;
function aiBoardRoll() {
  const T = app.setup.tiles[app.aiSide];
  const r = 1 + Math.floor(Math.random() * 6); T.roll = r; T.rot = r <= 4 ? r - 1 : Math.floor(Math.random() * 4);
}
function renderSetup() {
  const S = app.setup;
  $('aiCard').hidden = !isAI();
  if (isAI()) {
    [...$('optSide').children].forEach(b => b.classList.toggle('on', b.dataset.v === app.aiPick));
    [...$('optLevel').children].forEach(b => b.classList.toggle('on', b.dataset.v === app.level));
  }
  ['US', 'CS'].forEach(side => {
    $('tiles' + side).innerHTML = Object.keys(BB.TILES).map(k =>
      `<button class="tile${S.tiles[side].tile === k ? ' on' : ''}" data-side="${side}" data-tile="${k}">${tilePreview(k, 0)}<span>${esc(BB.TILES[k].name)}</span></button>`).join('');
    const T = S.tiles[side]; let e = '';
    const comp = isAI() && side === app.aiSide;
    $('roll' + side).hidden = comp;
    $('tiles' + side).querySelectorAll('button').forEach(b => { b.disabled = comp; });
    if (comp) { $('edge' + side).innerHTML = (T.roll ? dieSVG(T.roll) + ' ' : '') + 'The computer’s board: edge ' + (T.rot + 1) + ' faces it.'; return; }
    if (T.roll) e = dieSVG(T.roll) + ' ';
    if (T.roll >= 5 && T.rot === null) e += 'You rolled ' + T.roll + ': choose the edge. ' + [0, 1, 2, 3].map(r => `<button class="sm" data-side="${side}" data-rot="${r}">Edge ${r + 1}</button>`).join(' ');
    else if (T.rot !== null) e += 'Edge ' + (T.rot + 1) + ' faces you.' + (T.roll >= 5 ? ' ' + [0, 1, 2, 3].map(r => `<button class="sm${T.rot === r ? ' on' : ''}" data-side="${side}" data-rot="${r}">Edge ${r + 1}</button>`).join(' ') : '');
    $('edge' + side).innerHTML = e;
  });
  const tl = { US: { tile: S.tiles.US.tile, rot: S.tiles.US.rot || 0 }, CS: { tile: S.tiles.CS.tile, rot: S.tiles.CS.rot || 0 } };
  const cells = BB.buildTerrain(tl);
  let dz = '';
  [0, 1, 8, 9].forEach(y => dz += `<rect x="0" y="${y * 100}" width="2000" height="100" fill="${y < 5 ? '#7d848c' : '#2f4d8f'}" opacity=".18"/>`);
  $('fieldPrev').innerHTML = `<svg viewBox="0 0 2000 1000">${terrainSVG(cells, 20, 10)}${dz}</svg>`;
  [...$('optRiver').children].forEach(b => b.classList.toggle('on', b.dataset.v === S.river));
  [...$('optWoods').children].forEach(b => b.classList.toggle('on', +b.dataset.v === S.woods));
  $('sNext').disabled = S.tiles.US.rot === null || S.tiles.CS.rot === null;
  $('sNext').textContent = $('sNext').disabled ? 'Both players roll for their edge first' : 'Next: build the armies';
}
$('setup').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const S = app.setup;
  if (b.dataset.tile) { S.tiles[b.dataset.side].tile = b.dataset.tile; }
  else if (b.dataset.rot !== undefined) { S.tiles[b.dataset.side].rot = +b.dataset.rot; }
  else if (b.id === 'rollUS' || b.id === 'rollCS') {
    const side = b.id.slice(4), r = 1 + Math.floor(Math.random() * 6);
    S.tiles[side].roll = r; S.tiles[side].rot = r <= 4 ? r - 1 : null;
  }
  else if (b.parentElement.id === 'optRiver') S.river = b.dataset.v;
  else if (b.parentElement.id === 'optSide') { app.aiPick = b.dataset.v; setAISide(); }
  else if (b.parentElement.id === 'optLevel') app.level = b.dataset.v;
  else if (b.parentElement.id === 'optWoods') S.woods = +b.dataset.v;
  else if (b.id === 'sBack') { show('title'); renderTitle(); save(); return; }
  else if (b.id === 'sNext') {
    const t = S.tiles;
    app.st = BB.newGame({ seed: (Math.random() * 2 ** 31) | 0, tiles: { US: { tile: t.US.tile, rot: t.US.rot }, CS: { tile: t.CS.tile, rot: t.CS.rot } },
      settings: { river: S.river, dismWoods: !!S.woods } });
    BB.log(app.st, 'Battlefield: ' + BB.TILES[t.US.tile].name + ' and ' + BB.TILES[t.CS.tile].name + '. River ' + (S.river === 'barrier' ? 'is a barrier' : 'is crossable') + '.');
    app.armySide = isAI() ? humanSide() : 'US';
    if (isAI()) BB.setPreset(app.st, app.aiSide, BBAI.choosePreset(app.level));
    show('army'); renderArmy(); save(); return;
  }
  renderSetup(); save();
});

/* ---------- army screen ---------- */
function renderArmy() {
  const st = app.st, side = app.armySide;
  $('aTitle').textContent = BB.SIDE_NAME[side] + ' brigades';
  $('aSides').innerHTML = (isAI() ? [side] : ['US', 'CS']).map(s => `<button class="sm${s === side ? ' on' : ''}" data-aside="${s}">${BB.SIDE_NAME[s]}</button>`).join('');
  $('aPresets').innerHTML = '<span class="muted">Presets:</span> ' + Object.keys(BB.PRESETS).map(k => `<button class="sm" data-preset="${k}">${esc(BB.PRESETS[k].name)}</button>`).join('');
  $('aBrigs').innerHTML = [0, 1, 2].map(b => {
    const us = st.units.filter(u => u.side === side && u.brig === b);
    return `<div class="brig" style="border-top-color:${BRIG_COL[b]}"><h3>${BB.BRIG_NAME[b]}</h3>` +
      us.map(u => `<button class="chip" data-unit="${u.id}" ${u.type === 'brig' ? 'disabled' : ''}><img src="${img(u, 1)}" alt="">${BB.TYPE[u.type].name}</button>`).join('') + '</div>';
  }).join('');
  const p = (isAI() ? [side] : ['US', 'CS']).flatMap(sd => BB.armyProblems(st, sd).map(x => BB.SIDE_NAME[sd] + ': ' + x));
  $('aProb').textContent = p.join('. ');
  $('aNext').disabled = !!p.length;
  $('aNext').textContent = side === 'US' && !isAI() ? 'Next: Confederate brigades' : 'Next: deploy';
}
$('army').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const st = app.st;
  if (b.dataset.aside) app.armySide = b.dataset.aside;
  else if (b.dataset.preset) BB.setPreset(st, app.armySide, b.dataset.preset);
  else if (b.dataset.unit) BB.cycleBrigade(st, b.dataset.unit);
  else if (b.id === 'aBack') { show('setup'); renderSetup(); save(); return; }
  else if (b.id === 'aNext') {
    if (app.armySide === 'US' && !isAI()) app.armySide = 'CS';
    else { startDeploy(); return; }
  }
  renderArmy(); save();
});

/* ---------- deployment ---------- */
function rollOff(label, cb) {
  let a, c; do { a = 1 + Math.floor(Math.random() * 6); c = 1 + Math.floor(Math.random() * 6); } while (a === c);
  const win = a > c ? 'US' : 'CS';
  modal(`<h2>${esc(label)}</h2><div class="row" style="gap:18px;margin:8px 0 12px">
    <div><div class="lab side-us"><b>Union</b></div>${dieSVG(a, '#dbe6fb')}</div>
    <div><div class="lab side-cs"><b>Confederate</b></div>${dieSVG(c, '#e6e7e9')}</div></div>
    <p><b>${BB.SIDE_NAME[win]}</b> rolled higher.</p><button class="pri" data-act="rolled">Continue</button>`);
  MACT.rolled = () => { closeModal(); cb(win); };
}
function startDeploy() {
  const st = app.st; st.phase = 'deploy';
  st.units.forEach(u => { u.cells = []; });
  show('battle');
  rollOff('Who places the first brigade?', win => {
    BB.log(st, BB.SIDE_NAME[win] + ' places the first brigade.');
    app.dep = { placer: win, brig: firstOpenBrig(win), unit: null, orient: 'h', count: 0 };
    render(); save(); aiDeploy();
  });
  render();
}
function firstOpenBrig(side) { for (let b = 0; b < 3; b++) if (!BB.brigadeDeployed(app.st, side, b)) return b; return -1; }
function deployDoneBrig() {
  const st = app.st, d = app.dep;
  d.count++;
  const other = BB.OTHER[d.placer];
  const next = firstOpenBrig(other) >= 0 ? other : (firstOpenBrig(d.placer) >= 0 ? d.placer : null);
  if (!next) {
    app.dep = null;
    rollOff('Who moves first?', win => {
      BB.log(st, BB.SIDE_NAME[win] + ' moves first.');
      BB.startBattle(st, win); st.pendingHandover = true; app.undo = []; render(); save();
    });
    render(); return;
  }
  d.placer = next; d.brig = firstOpenBrig(next); d.unit = null;
  render(); save(); aiDeploy();
}
function aiDeploy() {
  const d = app.dep; if (!isAI() || !d || d.placer !== app.aiSide) return;
  setTimeout(() => {
    if (!app.dep || app.dep.placer !== app.aiSide) return;
    BB.autoDeploy(app.st, app.aiSide, app.dep.brig);
    BB.log(app.st, 'The computer places its ' + BB.BRIG_NAME[app.dep.brig] + '.');
    deployDoneBrig();
  }, 700);
}

/* ---------- board ---------- */
let terrainKey = '', terrainCache = '';
let VIEW = null;
function makeView() {
  const f = flipped(), tall = innerHeight > innerWidth * 1.1;
  if (!tall) return { DW: 20, DH: 10, tall, D: f ? (x, y) => [19 - x, 9 - y] : (x, y) => [x, y] };
  // phone held upright: turn the field so each army's edge runs down the left or right side
  return { DW: 10, DH: 20, tall, D: f ? (x, y) => [y, 19 - x] : (x, y) => [9 - y, x] };
}
function D(x, y) { return VIEW.D(x, y); }
window.__D = (x, y) => [...D(x, y), VIEW.DW, VIEW.DH];
function flipped() {
  const st = app.st; if (!st) return false;
  if (isAI()) return humanSide() === 'CS';
  if (!app.flip) return false;
  const side = st.phase === 'deploy' ? (app.dep ? app.dep.placer : 'US') : st.active;
  return side === 'CS';
}
function unitRect(u) {
  const ds = u.cells.map(([x, y]) => D(x, y));
  const x0 = Math.min(...ds.map(c => c[0])), y0 = Math.min(...ds.map(c => c[1]));
  const x1 = Math.max(...ds.map(c => c[0])), y1 = Math.max(...ds.map(c => c[1]));
  return { x: x0 * 100, y: y0 * 100, w: (x1 - x0 + 1) * 100, h: (y1 - y0 + 1) * 100, ds };
}
function symbol(u, cx, cy) {
  const w = 56, h = 38, x = cx - w / 2, y = cy - h / 2;
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fffaf0" stroke="#2a2218" stroke-width="4"/>`;
  if (u.type === 'inf') s += `<path d="M${x} ${y}L${x + w} ${y + h}M${x + w} ${y}L${x} ${y + h}" stroke="#2a2218" stroke-width="4"/>`;
  if (u.type === 'cav') s += `<path d="M${x} ${y + h}L${x + w} ${y}" stroke="#2a2218" stroke-width="4"/>` + (u.mounted ? '' : `<path d="M${x} ${y}L${x + w} ${y + h}" stroke="#2a2218" stroke-width="4" stroke-dasharray="6 5"/>`);
  if (u.type === 'art') s += `<circle cx="${cx}" cy="${cy}" r="9" fill="#2a2218"/>`;
  return s;
}
function renderBoard() {
  const st = app.st, svg = $('board');
  VIEW = makeView();
  svg.setAttribute('viewBox', `0 0 ${VIEW.DW * 100} ${VIEW.DH * 100}`);
  const tk = JSON.stringify(st.tiles) + flipped() + VIEW.tall;
  if (tk !== terrainKey) { terrainKey = tk; terrainCache = terrainSVG(st.terrain, 20, 10, VIEW); }
  let o = terrainCache;
  const ph = st.phase;
  // deployment zone
  if (ph === 'deploy' && app.dep) BB.DEPLOY_ROWS[app.dep.placer].forEach(y => { for (let x = 0; x < 20; x++) { const [dx, dy] = D(x, y); o += `<rect x="${dx * 100}" y="${dy * 100}" width="100" height="100" fill="#fff3a0" opacity=".38"/>`; } });
  // move options
  const sel = app.sel && st.units.find(u => u.id === app.sel && u.alive);
  let opts = [];
  if (sel && ph === 'move' && sel.side === st.active) {
    opts = BB.moveOptions(st, sel);
    const seen = new Set();
    opts.forEach(p => BB.placementCells(p).forEach(([x, y]) => {
      const k = x + ',' + y; if (seen.has(k) || sel.cells.some(c => c[0] === x && c[1] === y)) return; seen.add(k);
      const [dx, dy] = D(x, y); o += `<rect x="${dx * 100 + 4}" y="${dy * 100 + 4}" width="92" height="92" rx="10" fill="#5fb6ff" opacity=".42"/>`;
    }));
  }
  // units
  const links = st.links || {};
  st.units.filter(u => u.alive && u.cells.length).forEach(u => {
    const r = unitRect(u), active = u.side === st.active;
    const canAct = ph === 'move' ? active && BB.canMove(st, u) : ph === 'fire' ? active && u.type === 'art' && !BB.whyCantFire(st, u) : false;
    const done = (ph === 'move' && active && u.moved);
    const isSel = sel === u;
    const op = done ? .62 : 1;
    if (u.type === 'brig') {
      const cx = r.x + 50, cy = r.y + 50;
      o += `<g opacity="${op}" data-u="${u.id}">`;
      if (canAct || isSel) o += `<circle cx="${cx}" cy="${cy}" r="47" fill="none" stroke="${isSel ? '#ffd400' : '#fff6b0'}" stroke-width="${isSel ? 10 : 6}"/>`;
      o += `<circle cx="${cx}" cy="${cy}" r="41" fill="${SIDE_COL[u.side]}" stroke="${BRIG_COL[u.brig]}" stroke-width="8"/>`;
      o += `<clipPath id="c${u.id}"><circle cx="${cx}" cy="${cy}" r="33"/></clipPath><image href="${img(u, 1)}" x="${cx - 33}" y="${cy - 33}" width="66" height="66" clip-path="url(#c${u.id})"/>`;
      o += `<circle cx="${cx + 30}" cy="${cy - 30}" r="15" fill="${BRIG_COL[u.brig]}" stroke="#2a2218" stroke-width="3"/><text x="${cx + 30}" y="${cy - 24}" font-size="18" font-weight="700" text-anchor="middle" fill="#2a2218">${u.brig + 1}</text>`;
      o += `</g>`; return;
    }
    const cut = active && ph === 'move' && !links[u.id];
    o += `<g opacity="${op}" data-u="${u.id}">`;
    if (canAct || isSel) o += `<rect x="${r.x + 1}" y="${r.y + 1}" width="${r.w - 2}" height="${r.h - 2}" rx="18" fill="none" stroke="${isSel ? '#ffd400' : '#fff6b0'}" stroke-width="${isSel ? 10 : 6}"/>`;
    o += `<rect x="${r.x + 7}" y="${r.y + 7}" width="${r.w - 14}" height="${r.h - 14}" rx="14" fill="${SIDE_COL[u.side]}" stroke="${BRIG_COL[u.brig]}" stroke-width="8" ${cut ? 'stroke-dasharray="14 8"' : ''}/>`;
    // bust in the cell nearer the unit's own rear-left, symbol in the other
    const c0 = r.ds[0], c1 = r.ds[1] || r.ds[0];
    const [a, b] = (c0[0] + c0[1] <= c1[0] + c1[1]) ? [c0, c1] : [c1, c0];
    const bx = a[0] * 100 + 50, by = a[1] * 100 + 50;
    o += `<clipPath id="c${u.id}"><circle cx="${bx}" cy="${by}" r="32"/></clipPath><circle cx="${bx}" cy="${by}" r="34" fill="#fffaf0"/><image href="${img(u, 1)}" x="${bx - 32}" y="${by - 32}" width="64" height="64" clip-path="url(#c${u.id})"/>`;
    o += symbol(u, b[0] * 100 + 50, b[1] * 100 + 50);
    o += `<text x="${b[0] * 100 + 50}" y="${b[1] * 100 + 86}" font-size="17" font-weight="700" text-anchor="middle" fill="#fff">${u.brig + 1}</text>`;
    // facing arrow toward the enemy, reversed when turned round
    const turned = u.shakenTurn !== null;
    const fy = (u.side === 'US' ? -1 : 1) * (turned ? -1 : 1);
    const p0 = D(5, 5), p1 = D(5, 5 + fy), vx = p1[0] - p0[0], vy = p1[1] - p0[1];
    const ax = b[0] * 100 + 50 + vx * 38, ay = b[1] * 100 + 50 + vy * 38;
    o += `<path d="M${ax + vx * 8} ${ay + vy * 8}L${ax - vx * 4 - vy * 10} ${ay - vy * 4 - vx * 10}L${ax - vx * 4 + vy * 10} ${ay - vy * 4 + vx * 10}Z" fill="${turned ? '#ff6b5a' : '#fff'}" stroke="#2a2218" stroke-width="2"/>`;
    if (turned) o += `<circle cx="${r.x + r.w - 20}" cy="${r.y + 20}" r="15" fill="#ff6b5a" stroke="#2a2218" stroke-width="3"/><path d="M${r.x + r.w - 27} ${r.y + 22}a8 8 0 1 1 6 6" stroke="#fff" stroke-width="3.5" fill="none"/>`;
    if (u.held) o += `<rect x="${r.x + 10}" y="${r.y + r.h - 34}" width="56" height="24" rx="6" fill="#fff3a0" stroke="#2a2218" stroke-width="2"/><text x="${r.x + 38}" y="${r.y + r.h - 16}" font-size="16" font-weight="700" text-anchor="middle" fill="#2a2218">WAIT</text>`;
    else if (cut) o += `<rect x="${r.x + 10}" y="${r.y + r.h - 34}" width="44" height="24" rx="6" fill="#f8d7d3" stroke="#b3261e" stroke-width="2"/><text x="${r.x + 32}" y="${r.y + r.h - 16}" font-size="16" font-weight="700" text-anchor="middle" fill="#b3261e">CUT</text>`;
    o += `</g>`;
  });
  // ghost
  if (app.ghost && sel) {
    BB.placementCells(app.ghost).forEach(([x, y]) => { const [dx, dy] = D(x, y); o += `<rect x="${dx * 100 + 6}" y="${dy * 100 + 6}" width="88" height="88" rx="12" fill="#ffd400" fill-opacity=".35" stroke="#2a2218" stroke-width="5" stroke-dasharray="12 8"/>`; });
  }
  // fire targets
  if (sel && ph === 'fire' && sel.type === 'art' && sel.side === st.active) {
    BB.fireTargets(st, sel).forEach(t => {
      const u = st.units.find(v => v.id === t.id), r = unitRect(u);
      o += `<rect x="${r.x + 2}" y="${r.y + 2}" width="${r.w - 4}" height="${r.h - 4}" rx="16" fill="none" stroke="${t.ok ? '#d7263d' : '#6b5b43'}" stroke-width="${t.ok ? 9 : 4}" ${t.ok ? '' : 'stroke-dasharray="8 8"'}/>`;
      if (t.ok) o += `<rect x="${r.x + r.w / 2 - 30}" y="${r.y - 4}" width="60" height="30" rx="8" fill="#d7263d"/><text x="${r.x + r.w / 2}" y="${r.y + 19}" font-size="22" font-weight="700" text-anchor="middle" fill="#fff">${t.need}+</text>`;
    });
  }
  // fight pairs
  if (ph === 'fight') {
    Object.entries(st.fightAssign || {}).forEach(([a, d]) => {
      const A = st.units.find(u => u.id === a), Dd = st.units.find(u => u.id === d); if (!A || !Dd || !A.alive || !Dd.alive) return;
      const ra = unitRect(A), rd = unitRect(Dd);
      const ax = ra.x + ra.w / 2, ay = ra.y + ra.h / 2, dx = rd.x + rd.w / 2, dy = rd.y + rd.h / 2;
      const mx = (ax + dx) / 2, my = (ay + dy) / 2;
      o += `<line x1="${ax}" y1="${ay}" x2="${dx}" y2="${dy}" stroke="#d7263d" stroke-width="8" stroke-linecap="round" opacity=".85"/>`;
      o += `<circle cx="${mx}" cy="${my}" r="20" fill="#fffaf0" stroke="#d7263d" stroke-width="5"/><path d="M${mx - 9} ${my - 9}L${mx + 9} ${my + 9}M${mx + 9} ${my - 9}L${mx - 9} ${my + 9}" stroke="#d7263d" stroke-width="5" stroke-linecap="round"/>`;
    });
  }
  svg.innerHTML = o;
  sizeBoard();
}
function sizeBoard() {
  const wrap = $('boardwrap'), svg = $('board');
  const W = wrap.clientWidth, H = wrap.clientHeight, r = VIEW ? VIEW.DH / VIEW.DW : .5;
  let w = VIEW && VIEW.tall ? W : Math.min(W, H / r); if (w < 200) w = W;
  w = w * app.zoom;
  svg.style.width = w + 'px'; svg.style.height = (w * r) + 'px';
}
addEventListener('resize', () => { if (app.screen === 'battle' && app.st) { renderBoard(); } });

function cellFromEvent(e) {
  const svg = $('board'), pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM().inverse());
  const dx = Math.floor(p.x / 100), dy = Math.floor(p.y / 100);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 20; x++) { const q = D(x, y); if (q[0] === dx && q[1] === dy) return [x, y]; }
  return null;
}
$('board').addEventListener('click', e => {
  const c = cellFromEvent(e); if (!c) return;
  const st = app.st;
  if (aiTurn()) return;
  if (st.phase === 'deploy' && isAI() && app.dep && app.dep.placer === app.aiSide) return; const [x, y] = c; const u = BB.unitAt(st, x, y);
  if (st.phase === 'deploy') return deployClick(x, y, u);
  if (st.phase === 'move') return moveClick(x, y, u);
  if (st.phase === 'fire') return fireClick(x, y, u);
  if (st.phase === 'fight') return fightClick(x, y, u);
  app.sel = u ? u.id : null; render();
});

function deployClick(x, y, u) {
  const st = app.st, d = app.dep; if (!d) return;
  if (u) {
    if (u.side === d.placer && u.brig === d.brig) { BB.undeploy(st, u.id); d.unit = u.id; }
    app.sel = u.id; render(); save(); return;
  }
  if (!d.unit) { const next = st.units.find(v => v.side === d.placer && v.brig === d.brig && !v.cells.length); if (next) d.unit = next.id; }
  if (!d.unit) return;
  const unit = st.units.find(v => v.id === d.unit);
  const tries = unit.type === 'brig' ? [{ x, y, o: 's' }] : d.orient === 'h' ? [{ x, y, o: 'h' }, { x: x - 1, y, o: 'h' }] : [{ x, y, o: 'v' }, { x, y: y - 1, o: 'v' }];
  const P = tries.find(p => BB.canDeployAt(st, unit, p));
  if (!P) { flash('That square is outside your two deployment rows, taken, or the wrong terrain for this unit.'); return; }
  BB.deployUnit(st, unit.id, P); app.sel = unit.id;
  const next = st.units.find(v => v.side === d.placer && v.brig === d.brig && !v.cells.length);
  d.unit = next ? next.id : null;
  render(); save();
}
function bestPlacement(sel, opts, x, y) {
  const has = opts.filter(p => BB.placementCells(p).some(c => c[0] === x && c[1] === y));
  if (!has.length) return [];
  const cur = BB.unitPlacement(sel);
  const cx = sel.cells.reduce((s, c) => s + c[0], 0) / sel.cells.length, cy = sel.cells.reduce((s, c) => s + c[1], 0) / sel.cells.length;
  const score = p => { const cs = BB.placementCells(p); const px = cs.reduce((s, c) => s + c[0], 0) / cs.length, py = cs.reduce((s, c) => s + c[1], 0) / cs.length;
    return (p.o === cur.o ? 0 : 100) + p.d * 10 + Math.hypot(px - cx, py - cy); };
  return has.sort((a, b) => score(a) - score(b));
}
function moveClick(x, y, u) {
  const st = app.st;
  const sel = app.sel && st.units.find(v => v.id === app.sel);
  if (sel && sel.side === st.active && BB.canMove(st, sel)) {
    const opts = BB.moveOptions(st, sel);
    const cands = bestPlacement(sel, opts, x, y);
    const onSelf = sel.cells.some(c => c[0] === x && c[1] === y);
    if (cands.length && !(u && u.side === st.active && u !== sel && !onSelf)) {
      if (app.ghost && BB.placementCells(app.ghost).some(c => c[0] === x && c[1] === y)) {
        const i = cands.findIndex(p => BB.pkey(p) === BB.pkey(app.ghost));
        app.ghost = cands[(i + 1) % cands.length];
      } else app.ghost = cands[0];
      render(); return;
    }
  }
  app.ghost = null;
  app.sel = u ? u.id : null;
  render();
}
function fireClick(x, y, u) {
  const st = app.st;
  const sel = app.sel && st.units.find(v => v.id === app.sel);
  if (sel && sel.type === 'art' && sel.side === st.active && u && u.side !== st.active) {
    const t = BB.fireTargets(st, sel).find(t => t.id === u.id);
    if (t && t.ok) {
      const res = BB.doFire(st, sel.id, u.id); app.sel = null; showFire(res); render(); save(); return;
    }
    if (t) { flash('Cannot fire at that unit: ' + t.why + '.'); return; }
  }
  app.sel = u ? u.id : null; render();
}
function fightClick(x, y, u) {
  const st = app.st;
  if (u && u.side === st.active && st.fightAssign[u.id]) { BB.cycleTarget(st, u.id); app.sel = u.id; render(); save(); return; }
  app.sel = u ? u.id : null; render();
}
let flashT = 0;
function flash(msg) { $('help').textContent = msg; $('help').style.background = '#f8d7d3'; clearTimeout(flashT); flashT = setTimeout(renderPanel, 2600); }

/* ---------- results ---------- */
function showFire(r) {
  const st = app.st, g = st.units.find(u => u.id === r.gun), t = st.units.find(u => u.id === r.target);
  let h = `<h2>${r.hits ? 'Hit!' : 'Missed'}</h2><p>${esc(BB.SIDE_NAME[g.side])} artillery fires at ${esc(BB.SIDE_NAME[t.side] + ' ' + BB.shortLabel(t))}, range ${r.range}.</p>
  <div class="row"><span>To hit (needs ${r.need}+):</span>${dieSVG(r.hit)}</div>`;
  if (r.hits) h += `<div class="row" style="margin-top:6px"><span>Effect:</span>${dieSVG(r.effect)}${r.mod ? '<span>−1 for wood or building = ' + r.total + '</span>' : ''}</div>`;
  h += `<p class="out"><b>${esc(r.outcome)}</b>${r.rally ? '. Rally roll ' + r.rally.roll + ' (needs ' + r.rally.need + '+): ' + (r.rally.pass ? 'holds at the board edge.' : 'leaves the battle.') : ''}</p>
  <p class="muted">Artillery: 1–3 carries on, 4 turns round and cannot move next turn, 5 falls back and must rally, 6 removed (section 8).</p>
  <button class="pri" data-act="close" data-close>OK</button>`;
  modal(h); checkOver();
}
function showFights(rs) {
  const st = app.st;
  let h = `<h2>Fight results</h2>`;
  rs.forEach(r => {
    const aName = BB.SIDE_NAME[r.aSide], dName = BB.SIDE_NAME[BB.OTHER[r.aSide]];
    h += `<div class="fightres"><div class="sides"><div><div class="lab">${esc(aName)} attack</div>` +
      r.attackers.map(a => `<div class="row">${dieSVG(a.roll, r.aSide === 'US' ? '#dbe6fb' : '#e6e7e9')}<span style="font-size:13px">${esc(a.label)}${a.mods.length ? '<br><span class="mods">' + a.mods.map(m => (m[0] > 0 ? '+' : '−') + Math.abs(m[0]) + ' ' + esc(m[1])).join(', ') + ' = ' + a.score + '</span>' : ''}</span></div>`).join('') +
      `</div><div><div class="lab">${esc(dName)} defend</div><div class="row">${r.defender.rolls.map(n => dieSVG(n, r.aSide === 'US' ? '#e6e7e9' : '#dbe6fb')).join('')}<span style="font-size:13px">${esc(r.defender.label)}</span></div>` +
      (r.defender.mods.length ? `<div class="mods">${r.defender.mods.map(m => (m[0] ? (m[0] > 0 ? '+' : '−') + Math.abs(m[0]) + ' ' : '') + esc(m[1])).join(', ')}; score ${r.defender.score}</div>` : '') +
      `</div></div><div class="out">${r.loserLabel ? esc(r.loserLabel) + '. ' : ''}${esc(r.outcome)}</div></div>`;
  });
  h += `<p class="muted">Highest die on each side counts. Lose by 1: back 1 and turn round. Lose by 2: back to the board edge and rally. Lose by 3 or more: removed (section 9).</p><button class="pri" data-act="close" data-close>OK</button>`;
  modal(h); checkOver();
}
function checkOver() {
  const st = app.st; if (!st.winner) return;
  const w = st.winner, l = BB.OTHER[w];
  const lost = s => BB.destroyedBrigades(st, s).length;
  const gone = s => st.units.filter(u => u.side === s && !u.alive && u.type !== 'brig').length;
  MACT.over = () => { closeModal(); render(); modal(victoryHTML()); };
  const btn = $('mbox').querySelector('[data-close]');
  if (btn) { btn.dataset.act = 'over'; btn.textContent = 'See the result'; }
  else modal(victoryHTML());
  function victoryHTML() {
    return `<div class="hand"><img src="img/${w === 'US' ? 'us_brig' : 'cs_brig'}.webp" alt=""><h2>${isAI() ? (w === app.aiSide ? 'The computer wins' : 'You win!') : BB.SIDE_NAME[w] + ' victory'}</h2>
    <p>${st.lastStand && st.lastStand[l] === false && lost(l) < 3 ? 'The ' + BB.SIDE_NAME[l] + ' army could not fight on' : 'The ' + BB.SIDE_NAME[l] + ' army is beaten'} after ${st.turn} turns.</p>
    <p>Brigades lost: Union ${lost('US')}, Confederate ${lost('CS')}.<br>Units removed: Union ${gone('US')}, Confederate ${gone('CS')}.</p>
    <div class="row" style="justify-content:center"><button data-act="close">Look at the field</button><button class="pri" data-act="newgame">New battle</button></div></div>`;
  }
}
MACT.newgame = (b, mode) => { closeModal(); const keep = app.setup, k2 = { mode: mode || app.mode, aiPick: app.aiPick, level: app.level, aiSpeed: app.aiSpeed }; app = fresh(); Object.keys(k2).forEach(k => { if (k2[k] !== undefined) app[k] = k2[k]; }); app.setup = keep; setAISide(); app.setup.tiles.US.rot = app.setup.tiles.CS.rot = null; app.setup.tiles.US.roll = app.setup.tiles.CS.roll = null; if (isAI()) aiBoardRoll(); show('setup'); renderSetup(); save(); };

/* ---------- panel ---------- */
function statusTags(u) {
  const st = app.st, t = [];
  if (u.type === 'cav') t.push(u.mounted ? 'Mounted' : 'Dismounted');
  if (u.shakenTurn !== null) t.push(['Turned round', 1]);
  if (u.held) t.push(['Waiting for its Brigadier', 1]);
  if (u.side === st.active && st.phase === 'move' && u.type !== 'brig') t.push(st.links[u.id] ? 'Linked to Brigadier' : ['Cut off', 1]);
  const c = st.terrain[u.cells[0][1] * 20 + u.cells[0][0]];
  if (BB.inWood(st, u)) t.push('In woods'); if (BB.builtUp(st, u)) t.push('Built-up area'); if (BB.onHill(st, u)) t.push('On a hill');
  return t.map(x => Array.isArray(x) ? `<span class="tag bad">${x[0]}</span>` : `<span class="tag">${x}</span>`).join('');
}
function renderPanel() {
  const st = app.st, ph = st.phase;
  $('help').style.background = '';
  // top bar
  if (ph === 'deploy') {
    $('who').textContent = 'Deployment';
    $('phases').innerHTML = '';
  } else {
    $('who').textContent = 'Turn ' + st.turn + ' · ' + (isAI() ? (st.active === app.aiSide ? 'Computer' : 'You') + ' (' + BB.SIDE_NAME[st.active] + ')' : BB.SIDE_NAME[st.active]);
    $('phases').innerHTML = PH.map(([k, n, c]) => `<span class="${k === ph ? 'on' : ''}" style="${k === ph ? 'background:' + c : ''}">${n}</span>`).join('');
  }
  $('strength').innerHTML = ['US', 'CS'].map(s => {
    const lost = BB.destroyedBrigades(st, s);
    return `<span>${s === 'US' ? 'Union' : 'Conf.'}${[0, 1, 2].map(b => `<i class="pip" style="background:${lost.includes(b) ? 'transparent' : BRIG_COL[b]}" title="${BB.BRIG_NAME[b]}"></i>`).join('')}</span>`;
  }).join('');
  const help = $('help'); let acts = '';
  const sel = app.sel && st.units.find(u => u.id === app.sel && u.alive);
  const phc = (PH.find(p => p[0] === ph) || [])[2];
  help.style.background = phc || '#fff3a0';
  if (ph === 'deploy') {
    const d = app.dep;
    if (!d) { help.textContent = 'Rolling…'; }
    else {
      const left = st.units.filter(u => u.side === d.placer && u.brig === d.brig && !u.cells.length);
      if (isAI() && d.placer === app.aiSide) { help.textContent = 'The computer is placing a brigade.'; $('ucard').innerHTML = ''; $('actions').innerHTML = ''; renderLog(); return; }
      help.innerHTML = `<b>${BB.SIDE_NAME[d.placer]}</b>: place your ${BB.BRIG_NAME[d.brig]} in the shaded rows. Pick a unit, then tap a square. Tap a placed unit of this brigade to pick it up again.`;
      const open = [0, 1, 2].filter(b => !BB.brigadeDeployed(st, d.placer, b) || b === d.brig);
      acts += `<div class="row" style="width:100%">${open.map(b => `<button class="sm${b === d.brig ? ' on' : ''}" data-dbrig="${b}" style="border-color:${BRIG_COL[b]}">${BB.BRIG_NAME[b]}</button>`).join('')}</div>`;
      acts += `<div style="width:100%">${st.units.filter(u => u.side === d.placer && u.brig === d.brig).map(u => `<button class="chip${u.cells.length ? ' placed' : ''}${d.unit === u.id ? ' sel' : ''}" data-dunit="${u.id}" style="display:inline-flex;width:auto;margin:2px"><img src="${img(u, 1)}" alt="">${BB.TYPE[u.type].name}</button>`).join('')}</div>`;
      acts += `<button class="sm" data-act2="orient">${d.orient === 'h' ? 'Placing side by side' : 'Placing end-on'}</button><button class="sm" data-act2="auto">Auto-place brigade</button>`;
      acts += `<button class="pri" data-act2="depdone" ${left.length ? 'disabled' : ''}>${left.length ? left.length + ' to place' : 'Brigade placed'}</button>`;
    }
    $('ucard').innerHTML = '';
  } else if (aiTurn() || aiRunning) {
    help.textContent = app.aiNote || 'The computer (' + BBAI.LEVELS[app.level].name + ') is thinking.';
    acts = ['1x', '2x', 'skip'].map(v => `<button class="sm${app.aiSpeed === v ? ' on' : ''}" data-speed="${v}">${v === '1x' ? 'Normal speed' : v === '2x' ? 'Fast' : 'Skip to my turn'}</button>`).join('');
  } else if (st.winner) {
    help.textContent = BB.SIDE_NAME[st.winner] + ' won the battle.';
    acts = `<button class="pri" data-act2="result">Show result</button>`;
  } else if (ph === 'move') {
    help.textContent = sel && BB.canMove(st, sel) && sel.side === st.active
      ? (app.ghost ? 'Tap the dashed spot again to try another facing, then confirm.' : 'Tap a blue square to move there.')
      : 'Move: tap a glowing unit. Only units linked to their Brigadier can move.';
    if (app.ghost && sel) acts += `<button class="pri" data-act2="confirm">Confirm move</button><button class="sm" data-act2="cancel">Cancel</button>`;
    if (sel && BB.canDismount(st, sel)) acts += `<button class="sm" data-act2="dismount">Dismount</button>`;
    if (sel && BB.canRemount(st, sel)) acts += `<button class="sm" data-act2="remount">Remount</button>`;
    acts += `<button class="sm" data-act2="undo" ${app.undo.length ? '' : 'disabled'}>Undo move</button><button class="navy" data-act2="next">Done moving</button>`;
  } else if (ph === 'fire') {
    help.textContent = sel && sel.type === 'art' && sel.side === st.active && !BB.whyCantFire(st, sel) ? 'Tap a target with a red outline. The number is the roll needed to hit.' : 'Fire: tap a glowing battery to aim it.';
    acts += `<button class="navy" data-act2="next">Done firing</button>`;
  } else if (ph === 'fight') {
    const n = Object.keys(st.fightAssign).length;
    help.textContent = 'Fight: every unit in contact fights. Tap one of your units to change which enemy it attacks. ' + n + ' attacking.';
    acts += `<button class="pri" data-act2="fight">Roll the fights</button>`;
  } else if (ph === 'recover') {
    help.textContent = 'Recover: units pushed back last turn turn round to face the front.';
    acts += `<button class="navy" data-act2="next">End turn</button>`;
  }
  // unit card
  if (sel && ph !== 'deploy') {
    const why = sel.side === st.active ? (ph === 'move' ? BB.whyCantMove(st, sel) : ph === 'fire' && sel.type === 'art' ? BB.whyCantFire(st, sel) : '') : '';
    const mv = sel.type === 'cav' ? (sel.mounted ? 2 : 1) : BB.TYPE[sel.type].mv;
    $('ucard').innerHTML = `<img src="${img(sel)}" alt=""><div><h3>${esc(BB.unitLabel(sel))}</h3>
      <div class="st">Moves ${mv} square${mv > 1 ? 's' : ''}${sel.type === 'brig' ? '. Cannot fight.' : ''}${sel.type === 'art' ? '. Range 6.' : ''}</div>
      <div>${statusTags(sel)}</div>${why ? `<div class="st" style="color:#6b5b43">${esc(why)}</div>` : ''}</div>`;
  } else if (ph !== 'deploy') $('ucard').innerHTML = '';
  $('actions').innerHTML = acts;
  renderLog();
}
function renderLog() {
  const st = app.st;
  const L = st.log.slice(-(app.logOpen ? 60 : 4)).reverse();
  $('log').innerHTML = L.map(l => `<div>${esc(l.txt)}${l.why ? `<div class="why">${esc(l.why)}</div>` : ''}</div>`).join('') +
    `<button class="sm" data-act2="log" style="margin-top:4px">${app.logOpen ? 'Show less' : 'Full battle log'}</button>`;
}
$('panel').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const st = app.st, a = b.dataset.act2;
  if (b.dataset.speed) { app.aiSpeed = b.dataset.speed; save(); renderPanel(); return; }
  if (b.dataset.dbrig !== undefined) { app.dep.brig = +b.dataset.dbrig; app.dep.unit = null; }
  else if (b.dataset.dunit) { app.dep.unit = b.dataset.dunit; BB.undeploy(st, b.dataset.dunit); }
  else if (a === 'orient') app.dep.orient = app.dep.orient === 'h' ? 'v' : 'h';
  else if (a === 'auto') { BB.autoDeploy(st, app.dep.placer, app.dep.brig); app.dep.unit = null; }
  else if (a === 'depdone') { app.sel = null; deployDoneBrig(); return; }
  else if (a === 'confirm') {
    app.undo.push(JSON.stringify(st));
    const r = BB.doMove(st, app.sel, app.ghost);
    if (!r.ok) { app.undo.pop(); flash(r.msg); }
    app.ghost = null; app.sel = null;
  }
  else if (a === 'cancel') { app.ghost = null; }
  else if (a === 'dismount') { app.undo.push(JSON.stringify(st)); BB.dismount(st, app.sel); app.ghost = null; }
  else if (a === 'remount') { app.undo.push(JSON.stringify(st)); BB.remount(st, app.sel); app.ghost = null; app.sel = null; }
  else if (a === 'undo') { const s = app.undo.pop(); if (s) app.st = JSON.parse(s); app.ghost = null; app.sel = null; }
  else if (a === 'next') {
    const before = st.turn;
    app.undo = []; app.sel = null; app.ghost = null;
    BB.nextPhase(st);
    if (st.phase === 'fight') BB.defaultAssign(st);
  }
  else if (a === 'fight') { const rs = BB.resolveFights(st); app.sel = null; BB.nextPhase(st); render(); save(); showFights(rs); return; }
  else if (a === 'log') app.logOpen = !app.logOpen;
  else if (a === 'result') { checkOver(); return; }
  render(); save();
});

/* ---------- last stand ---------- */
function handleStand() {
  const st = app.st, side = BB.standPending(st); if (!side) return;
  const comp = isAI() && side === app.aiSide;
  const who = comp ? 'The computer' : isAI() ? 'You' : 'The ' + BB.SIDE_NAME[side] + ' player';
  if (comp) { showStand(BB.lastStand(st, side, 'roll'), 'The computer has lost two brigades and rolls for a last stand.'); return; }
  modal(`<div class="hand"><img src="img/${side === 'US' ? 'us_brig' : 'cs_brig'}.webp" alt=""><h2>Two brigades lost</h2>
    <p>${who} ${isAI() || comp ? 'have' : 'has'} lost two of three brigades. Fight on or concede?</p>
    <p>Roll a die for a last stand: <b>4–6</b> the battle goes on until the last brigade falls, <b>1–3</b> defeat.</p>
    <div class="row" style="justify-content:center"><button data-act="standConcede">Concede</button><button class="pri" data-act="standRoll">Roll for a last stand</button></div></div>`);
  MACT.standRoll = () => { const r = BB.lastStand(st, side, 'roll'); save(); showStand(r, ''); };
  MACT.standConcede = () => { BB.lastStand(st, side, 'concede'); save(); closeModal(); render(); checkOver(); };
}
function showStand(r, intro) {
  save();
  modal(`<div class="hand"><h2>${r.survive ? 'They fight on!' : 'Defeat'}</h2>${intro ? `<p>${esc(intro)}</p>` : ''}
    <div class="row" style="justify-content:center;margin:8px 0">${dieSVG(r.roll)}</div>
    <p>${esc(BB.SIDE_NAME[r.side])} rolled ${r.roll}. ${r.survive ? 'The battle goes on until the last brigade falls.' : 'The battle is lost.'}</p>
    <button class="pri" data-act="close" data-close>OK</button></div>`);
  if (!r.survive) checkOver();
}

/* ---------- computer turn ---------- */
let aiRunning = false;
function aiTurn() { const st = app.st; return isAI() && st && !st.winner && st.active === app.aiSide && ['move', 'fire', 'fight', 'recover'].includes(st.phase); }
const pause = ms => new Promise(r => setTimeout(r, app.aiSpeed === 'skip' ? 0 : app.aiSpeed === '2x' ? ms / 2.5 : ms));
const modalClosed = () => new Promise(r => { const t = setInterval(() => { if (!$('modal').classList.contains('show')) { clearInterval(t); r(); } }, 150); });
async function runAI() {
  if (aiRunning || !aiTurn()) return;
  aiRunning = true;
  const L = app.level;
  try {
    while (aiTurn() || BB.standPending(app.st)) {
      const st = app.st;
      if (BB.standPending(st)) { handleStand(); await modalClosed(); continue; }
      if (st.phase === 'move') {
        app.aiNote = 'The computer is moving.'; renderPanel();
        const plan = BBAI.planMoves(st, L);
        for (const a of plan) {
          if (app.st !== st) return;
          app.sel = a.id; app.ghost = a.P; renderBoard(); await pause(520);
          BB.doMove(st, a.id, a.P); app.ghost = null; app.sel = null; render(); save(); await pause(160);
        }
        BB.nextPhase(st);
      } else if (st.phase === 'fire') {
        const guns = st.units.filter(u => u.alive && u.side === st.active && u.type === 'art');
        for (const g of guns) {
          const t = BBAI.chooseFire(st, g, L); if (!t) continue;
          app.sel = g.id; app.aiNote = 'The computer’s guns take aim.'; render(); await pause(600);
          const r = BB.doFire(st, g.id, t);
          const tu = st.units.find(u => u.id === t);
          app.aiNote = 'Artillery fires at your ' + BB.shortLabel(tu) + ': ' + (r.hits ? r.outcome.toLowerCase() : 'missed') + '.';
          app.sel = null; render(); save(); await pause(1100);
          if (st.winner) break;
        }
        if (!st.winner) BB.nextPhase(st);
      } else if (st.phase === 'fight') {
        st.fightAssign = BBAI.chooseFights(st, L);
        app.aiNote = 'The computer attacks.'; render(); await pause(900);
        const rs = BB.resolveFights(st);
        if (!st.winner) BB.nextPhase(st);
        render(); save();
        if (rs.length) { showFights(rs); await modalClosed(); }
      } else if (st.phase === 'recover') {
        await pause(300);
        BB.nextPhase(st); st.pendingHandover = false;
      }
      save();
    }
  } finally {
    aiRunning = false; app.sel = null; app.ghost = null; app.aiNote = '';
    if (app.screen === 'battle') render();
    if (app.st && app.st.winner && !$('modal').classList.contains('show')) checkOver();
  }
}

/* ---------- handover ---------- */
function handover() {
  const st = app.st, s = st.active;
  modal(`<div class="hand"><img src="img/${s === 'US' ? 'us_brig' : 'cs_brig'}.webp" alt=""><h2>${BB.SIDE_NAME[s]} player’s turn</h2>
    <p>Pass the device to the ${BB.SIDE_NAME[s]} player. Turn ${st.turn}.</p>
    ${st.log.slice(-8).filter(l => l.side !== s).length ? '<p class="muted">Since your last turn: ' + esc(st.log.slice(-8).filter(l => l.side !== s && !/^Turn /.test(l.txt)).map(l => l.txt).slice(-4).join(' ')) + '</p>' : ''}
    <button class="pri" data-act="close" data-close>I’m ready</button></div>`);
}

/* ---------- menu ---------- */
$('bMenu').addEventListener('click', () => {
  modal(`<h2>Menu</h2><div style="display:grid;gap:8px">
    <button data-act="flip">${app.flip ? 'Board turns to face each player: on' : 'Board turns to face each player: off'}</button>
    <button data-act="zoom">Zoom: ${app.zoom}x</button>
    <button data-act="rules">How to play</button>
    <button data-act="title">Back to the title screen (game is saved)</button>
    <button data-act="askNew">Abandon this battle and start again</button>
    <button class="pri" data-act="close" data-close>Back to the battle</button></div>`);
});
MACT.flip = () => { app.flip = !app.flip; closeModal(); render(); save(); };
MACT.zoom = () => { app.zoom = app.zoom >= 3 ? 1 : app.zoom + 1; closeModal(); render(); save(); };
MACT.title = () => { closeModal(); show('title'); renderTitle(); save(); };
MACT.askNew = () => modal(`<h2>Start again?</h2><p>This battle will be lost.</p><div class="row"><button data-act="close">Keep playing</button><button class="pri" data-act="newgame">Start a new battle</button></div>`);
MACT.rules = () => modal(rulesHTML() + `<button class="pri" data-act="close" data-close>Close</button>`);
function rulesHTML() {
  return `<h2>How to play</h2>
  <p><b>Win</b> by destroying two of the three enemy brigades. A brigade with only its Brigadier left is destroyed. The losing player may concede, or roll a die for a last stand: 4–6 the battle goes on until their last brigade falls, 1–3 defeat.</p>
  <p><b>Each turn</b>: 1 Move, 2 Fire, 3 Fight, 4 Recover.</p>
  <table class="ref"><tr><td>Infantry</td><td>1 square. Fights in line. Only troops allowed into woods.</td></tr>
  <tr><td>Cavalry</td><td>2 squares. No attack bonus. Can dismount (uses 1 square, then 1 on foot).</td></tr>
  <tr><td>Artillery</td><td>1 square or fire, never both. Range 6.</td></tr>
  <tr><td>Brigadier</td><td>2 squares. Cannot fight.</td></tr>
  <tr><td>Road</td><td>+1 square if the move starts and ends on the road.</td></tr></table>
  <p><b>Keep the brigade together.</b> A unit can move only if a chain of touching units from its brigade (corners count) links it to its Brigadier at the start of the turn. Cut-off units show a dashed border and CUT.</p>
  <p><b>Every base is two squares wide.</b> No part of a base may travel further than its move, which also applies to diagonals and turning.</p>
  <table class="ref"><tr><td>Range</td><td>2</td><td>3</td><td>4</td><td>5</td><td>6</td></tr><tr><td>To hit</td><td>2+</td><td>3+</td><td>4+</td><td>5+</td><td>6</td></tr></table>
  <p>Artillery effect: 1–3 carries on, 4 turns round and cannot move next turn, 5 falls back and must rally, 6 removed. −1 if the target is in a wood or building. Both gun squares must see half the target; hills, buildings and units block.</p>
  <p><b>Fighting.</b> Units whose bases share a square edge fight (corners do not count). Each attacker rolls a D6, the defender rolls one; highest counts. Lose by 1: back 1 and turn round. Lose by 2: back to the board edge and rally (4+, guns 5+). Lose by 3+: removed.</p>
  <table class="ref"><tr><td>Infantry defending a built-up area</td><td>+1 die</td></tr><tr><td>Defending a hill edge / attacking off one</td><td>+1</td></tr>
  <tr><td>Defending a crossable river</td><td>+1</td></tr><tr><td>Infantry on a wood’s edge vs infantry</td><td>+1</td></tr><tr><td>Dismounted cavalry in the open</td><td>−1</td></tr></table>
  <p>Mounted cavalry cannot attack infantry in woods, buildings or behind walls.</p>`;
}

/* ---------- title ---------- */
function renderTitle() {
  const has = app.st && app.st.phase !== 'army' && !app.st.winner;
  $('bContinue').hidden = !has;
}
function newFrom(mode) {
  if (app.st && !app.st.winner && app.st.phase !== 'army') {
    MACT.newgameConfirmed = () => MACT.newgame(null, mode);
    return modal(`<h2>Start a new battle?</h2><p>Your current battle will be lost. Saving several battles comes in a later phase.</p><div class="row"><button data-act="close">Cancel</button><button class="pri" data-act="newgameConfirmed">New battle</button></div>`);
  }
  MACT.newgame(null, mode);
}
$('bNew').addEventListener('click', () => newFrom('pnp'));
$('bAI').addEventListener('click', () => newFrom('ai'));
$('bContinue').addEventListener('click', () => { show(app.st.phase === 'army' ? 'army' : 'battle'); render(); });
$('bRules').addEventListener('click', () => modal(rulesHTML() + `<button class="pri" data-act="close" data-close>Close</button>`));

/* ---------- install as an app ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('bInstall').hidden = false; });
addEventListener('appinstalled', () => { $('bInstall').hidden = true; installEvt = null; });
$('bInstall').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  try { await installEvt.userChoice; } catch (e) {}
  installEvt = null; $('bInstall').hidden = true;
});
if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ---------- render ---------- */
function setAISide() {
  app.aiSide = app.aiPick === 'random' ? (Math.random() < .5 ? 'US' : 'CS') : BB.OTHER[app.aiPick];
  const other = BB.OTHER[app.aiSide];
  if (app.setup.tiles[other].roll === null || app.mode === 'ai') { app.setup.tiles[other].rot = null; app.setup.tiles[other].roll = null; }
  if (isAI()) aiBoardRoll();
}
function render() {
  if (app.screen === 'setup') return renderSetup();
  if (app.screen === 'army') return renderArmy();
  if (app.screen !== 'battle' || !app.st) return renderTitle();
  renderBoard(); renderPanel();
  const open = $('modal').classList.contains('show');
  if (app.st.pendingHandover && !open) { app.st.pendingHandover = false; save(); if (!isAI()) handover(); }
  if (BB.standPending(app.st) && !aiRunning && !open) { handleStand(); return; }
  if (aiTurn() && !aiRunning && !open) setTimeout(runAI, 400);
}

function start(data) {
  app = (data && data.setup) ? data : (loadSaved() || fresh());
  if (!app.setup) app = fresh();
  else { const f = fresh(); Object.keys(f).forEach(k => { if (app[k] === undefined) app[k] = f[k]; }); }   // saves from older versions
  const scr = app.screen === 'battle' && !app.st ? 'title' : app.screen;
  show(scr);
  if (scr === 'battle' && app.st.phase === 'deploy' && !app.dep) startDeploy();
  else render();
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? null);
}
