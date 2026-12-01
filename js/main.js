// App wiring: table state, 3D board, input, panels, toolbar and saving.

import { TableState, BOARD_THEMES } from './state.js';
import { GRID_TYPES } from './grid.js';
import { Board } from './board.js';
import { Interaction } from './interaction.js';
import { Panels } from './ui.js';
import { DEMO_SCENE } from './demo.js';
import { AssetLibrary } from './library.js';
import { getAsset } from './assets.js';
import { autoSettle } from './stacking.js';
import { FogTool, MeasureTool, SHAPES, DIAGONAL_RULES } from './tools.js';
import { roll, describe } from './dice.js';
import { Dice3D, diceOf, showRoll } from './dice3d.js';
import { esc } from './ui.js';
import { openLink } from './link.js';
import { Host } from './host.js';

const $ = (sel) => document.querySelector(sel);
const AUTOSAVE_KEY = 'rpgaid.autosave';
const SCENES_KEY = 'rpgaid.scenes';

// localStorage can be unavailable (private windows, blocked storage);
// the app still works, it just can't remember things between visits.
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  },
};

// Imported assets have to be registered before a saved scene that uses them loads.
const library = new AssetLibrary();
await library.init();

const state = new TableState();
const container = $('#table');
const board = new Board(container, state);
const interaction = new Interaction({ state, board, container });
board.backgroundTexture = (id) => library.mapTexture(id);
const resettle = autoSettle(state, (id) => board.pieceHeight(id));
const panels = new Panels({ state, board, interaction, library, toast });
const themeSel = $('#board-theme');

// ---- toast ------------------------------------------------------------------

let toastTimer;
function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---- scenes -----------------------------------------------------------------

let sceneName = 'Untitled scene';

function loadScene(data, name) {
  state.load(data);
  interaction.select(null);
  sceneName = name || data.name || sceneName;
  $('#scene-name').value = sceneName;
  syncBoardControls();
  board.view3D();
}

const saved = store.get(AUTOSAVE_KEY, null);
try {
  if (saved?.scene) loadScene(saved.scene, saved.name);
  else loadScene(DEMO_SCENE, 'Roadside camp (demo)');
} catch {
  loadScene(DEMO_SCENE, 'Roadside camp (demo)');
}

let autosaveTimer;
state.addEventListener('change', () => {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => store.set(AUTOSAVE_KEY, { name: sceneName, scene: state.toJSON() }), 400);
});

function savedScenes() {
  return store.get(SCENES_KEY, {});
}

function refreshSceneMenu() {
  const scenes = savedScenes();
  const names = Object.keys(scenes).sort();
  $('#scene-open').innerHTML = '<option value="">Open saved…</option>'
    + names.map((n) => `<option value="${n.replace(/"/g, '&quot;')}">${n.replace(/</g, '&lt;')}</option>`).join('')
    + '<option value="__demo">Demo: Roadside camp</option>';
}
refreshSceneMenu();

$('#scene-name').addEventListener('input', (e) => { sceneName = e.target.value.trim() || 'Untitled scene'; });

$('#btn-save').addEventListener('click', () => {
  const scenes = savedScenes();
  scenes[sceneName] = state.toJSON();
  if (store.set(SCENES_KEY, scenes)) toast(`Saved "${sceneName}" in this browser`);
  else toast('This browser blocked saving. Use Export to keep a file instead.');
  refreshSceneMenu();
});

$('#scene-open').addEventListener('change', (e) => {
  const name = e.target.value;
  e.target.value = '';
  if (!name) return;
  state.checkpoint();
  if (name === '__demo') loadScene(DEMO_SCENE, 'Roadside camp (demo)');
  else loadScene(savedScenes()[name], name);
  toast(`Opened "${sceneName}". Ctrl+Z goes back.`);
});

$('#btn-new').addEventListener('click', () => {
  state.checkpoint();
  loadScene({ board: { ...state.board }, pieces: [] }, 'Untitled scene');
  toast('New empty scene. Ctrl+Z brings the last one back.');
});

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileSafe = (s) => s.replace(/[^\w\- ]+/g, '').trim();

// Scene files carry the imported assets they use, so they open on any computer.
$('#btn-export').addEventListener('click', async () => {
  const data = { name: sceneName, ...state.toJSON() };
  const custom = data.pieces.map((p) => p.assetId).filter((id) => getAsset(id).custom);
  if (data.board.background) custom.push(data.board.background);
  if (custom.length) data.assets = await library.embed(custom);
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${fileSafe(sceneName) || 'scene'}.battlemat.json`);
});

$('#btn-import').addEventListener('click', () => $('#file-import').click());
$('#file-import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const added = await library.installEmbedded(data.assets);
    if (added) toast(`Added ${added} asset${added > 1 ? 's' : ''} from the scene file to your library`);
    state.checkpoint();
    loadScene(data, data.name || file.name.replace(/\.(battlemat\.)?json$/, ''));
    if (!added) toast(`Imported "${sceneName}"`);
  } catch (err) {
    toast(`Couldn't read that file: ${err.message}`);
  }
});

// ---- imported assets ----------------------------------------------------------

library.addEventListener('change', (e) => {
  if (e.detail.id && e.detail.id === state.board.background) board.buildMat();
  if (e.detail.type !== 'loaded' || !library.records.get(e.detail.id)?.map) board.refreshAsset(e.detail.id);
  resettle();
  refreshMapMenu();
});

const progressEl = $('#import-progress');
async function importAssets(files) {
  files = [...files];
  if (!files.length) return;
  progressEl.hidden = false;
  const bar = progressEl.querySelector('progress');
  const label = progressEl.querySelector('span');
  label.textContent = 'Reading files…';
  bar.removeAttribute('value');
  try {
    const report = await library.importFiles(files, (done, total, name) => {
      bar.max = total || 1;
      bar.value = done;
      label.textContent = `Importing ${Math.min(done + 1, total)} of ${total}: ${name}`;
    });
    const n = report.added.length;
    let msg = n ? `Added ${n} asset${n > 1 ? 's' : ''} to your library` : 'Nothing was imported';
    if (report.skipped.length) {
      msg += `. Skipped ${report.skipped.length}: ${report.skipped.slice(0, 3).map((s) => `${s.name} (${s.reason})`).join('; ')}`;
      if (report.skipped.length > 3) msg += '…';
      console.info('Skipped while importing:', report.skipped);
    }
    toast(msg, report.skipped.length ? 8000 : 3500);
    if (n) {
      panelsReveal(report.added[0].category);
      if (n === 1) interaction.startPlacing(report.added[0].id);
    }
  } catch (err) {
    toast(`Import failed: ${err.message}`, 8000);
  } finally {
    progressEl.hidden = true;
  }
}

// Scroll the library to a category's heading so new assets are in view.
function panelsReveal(category) {
  const h = [...document.querySelectorAll('#lib-list h3')].find((el) => el.dataset.cat === category);
  h?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

$('#btn-asset-import').addEventListener('click', () => $('#asset-file').click());
$('#asset-file').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  importAssets(files);
});

$('#btn-asset-export').addEventListener('click', async () => {
  if (!library.records.size) {
    toast('You have no imported assets yet. Use + Import to add some.');
    return;
  }
  toast('Packing your assets…');
  download(await library.exportPack('My assets'), 'my-battle-mat-assets.zip');
});

// Dropping files from the computer onto the library or the map imports them.
for (const zone of [$('#library'), container]) {
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  zone.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    zone.classList.add('drop-target');
  });
  zone.addEventListener('dragleave', (e) => {
    if (!zone.contains(e.relatedTarget)) zone.classList.remove('drop-target');
  });
  zone.addEventListener('drop', (e) => {
    zone.classList.remove('drop-target');
    if (!hasFiles(e) || !e.dataTransfer.files.length) return;
    e.preventDefault();
    importAssets(e.dataTransfer.files);
  });
}

// ---- map tools ------------------------------------------------------------------

const fogTool = new FogTool({ state });
const measureTool = new MeasureTool({ state, board });
interaction.tools = { fog: fogTool, measure: measureTool };
const toolOptions = $('#tool-options');

interaction.addEventListener('tool', (e) => {
  const t = e.detail.tool;
  for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  toolOptions.hidden = t === 'select';
  toolOptions.dataset.tool = t;
  if (t === 'fog') syncFogControls();
});
for (const b of document.querySelectorAll('#toolbar [data-tool]')) {
  b.addEventListener('click', () => interaction.setTool(b.dataset.tool));
}

$('#measure-shape').innerHTML = Object.entries(SHAPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('#measure-rule').innerHTML = Object.entries(DIAGONAL_RULES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
const prefs = store.get('rpgaid.prefs', {});
measureTool.rule = prefs.diagonals || 'five';
$('#measure-rule').value = measureTool.rule;
$('#measure-shape').addEventListener('change', (e) => { measureTool.shape = e.target.value; measureTool.clear(); });
$('#measure-rule').addEventListener('change', (e) => {
  measureTool.rule = e.target.value;
  measureTool.clear();
  store.set('rpgaid.prefs', { ...store.get('rpgaid.prefs', {}), diagonals: e.target.value });
});

function syncFogControls() {
  $('#fog-on').checked = !!state.board.fog?.on;
  $('#fog-reveal').classList.toggle('on', fogTool.mode === 'reveal');
  $('#fog-hide').classList.toggle('on', fogTool.mode === 'hide');
  $('#tool-fog').classList.toggle('has-fog', !!state.board.fog?.on);
}
state.addEventListener('fog', syncFogControls);
state.addEventListener('reset', syncFogControls);
$('#fog-on').addEventListener('change', (e) => { state.checkpoint(); state.setFogEnabled(e.target.checked); });
$('#fog-reveal').addEventListener('click', () => { fogTool.mode = 'reveal'; syncFogControls(); });
$('#fog-hide').addEventListener('click', () => { fogTool.mode = 'hide'; syncFogControls(); });
$('#fog-brush').addEventListener('change', (e) => { fogTool.brush = Number(e.target.value); });
$('#fog-clear').addEventListener('click', () => { state.checkpoint(); state.fillFog(false); toast('Fog cleared. Ctrl+Z to undo.'); });
$('#fog-fill').addEventListener('click', () => { state.checkpoint(); state.fillFog(true); });
syncFogControls();

// ---- dice -------------------------------------------------------------------------

const dicePanel = $('#dice-panel');
const diceShow = $('#dice-show');
function toggleDice(open = dicePanel.hidden) {
  dicePanel.hidden = !open;
  $('#btn-dice').classList.toggle('on', open);
  if (open) $('#dice-expr').focus();
}
function doRoll(expr) {
  let result;
  try {
    result = roll(expr);
  } catch (err) {
    toast(err.message, 4000);
    return;
  }
  const secret = $('#dice-secret').checked;
  const detail = describe(result, esc);
  const li = document.createElement('li');
  li.innerHTML = `<span class="expr">${esc(expr)}</span> ${detail} <span class="total">${result.total}</span>${secret ? '<span class="secret">secret</span>' : ''}`;
  const log = $('#dice-log');
  log.prepend(li);
  while (log.children.length > 30) log.lastChild.remove();
  // big result on the map; secret rolls only show in the panel
  if (!secret) {
    const html = `<div class="who">${esc(expr)}</div><div class="big">${result.total}</div><div class="detail">${detail}</div>`;
    const dice = $('#dice-3d').checked ? diceOf(result) : [];
    link.send({ type: 'dice', html, dice });
    host.broadcast({ type: 'dice', html, dice });
    showRoll(diceShow, dice3d, html, dice);
  }
}
const dice3d = new Dice3D(board);
$('#dice-3d').checked = store.get('rpgaid.prefs', {}).dice3d !== false;
$('#dice-3d').addEventListener('change', (e) => store.set('rpgaid.prefs', { ...store.get('rpgaid.prefs', {}), dice3d: e.target.checked }));
$('#btn-dice').addEventListener('click', () => toggleDice());
$('#dice-close').addEventListener('click', () => toggleDice(false));
for (const b of document.querySelectorAll('[data-roll]')) b.addEventListener('click', () => doRoll(b.dataset.roll));
$('#dice-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#dice-expr').value.trim();
  if (v) doRoll(v);
});
window.addEventListener('keydown', (e) => {
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.toLowerCase() === 'r') { e.preventDefault(); toggleDice(); }
});

// ---- map picture ------------------------------------------------------------------

const mapSel = $('#board-map');
function refreshMapMenu() {
  const mapSel = $('#board-map');
  const maps = library.list().filter((r) => r.map).sort((a, b) => a.name.localeCompare(b.name));
  mapSel.innerHTML = '<option value="">No map picture</option>'
    + maps.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')
    + '<option value="__upload">Add a map picture…</option>';
  mapSel.value = state.board.background && maps.some((m) => m.id === state.board.background) ? state.board.background : '';
}
refreshMapMenu();
state.addEventListener('reset', refreshMapMenu);

async function useMap(id) {
  if (id) await library.ensureLoaded(id);
  state.checkpoint();
  const patch = { background: id };
  if (id) {
    // match the board's shape to the picture, keeping its width
    const rows = Math.max(4, Math.min(80, Math.round(state.board.cols / library.mapAspect(id))));
    patch.rows = rows;
  }
  state.setBoard(patch);
  syncBoardControls();
  refreshMapMenu();
  board.view3D();
}

mapSel.addEventListener('change', () => {
  const v = mapSel.value;
  if (v === '__upload') {
    refreshMapMenu();
    $('#map-file').click();
    return;
  }
  useMap(v || null);
});
$('#map-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const rec = await library.importMapImage(file);
    await useMap(rec.id);
    toast('Map added. Change the columns and rows to line the grid up with the picture\'s own squares.', 7000);
  } catch (err) {
    toast(`Couldn't use that picture: ${err.message}`, 6000);
  }
});

// ---- view & board -----------------------------------------------------------

$('#btn-3d').addEventListener('click', () => board.view3D());
$('#btn-top').addEventListener('click', () => board.viewTop());
$('#btn-names').addEventListener('click', (e) => {
  board.setNamesVisible(!board.showNames);
  e.currentTarget.classList.toggle('on', board.showNames);
});
$('#btn-grid').addEventListener('click', (e) => {
  board.setGridVisible(!board.showGrid);
  e.currentTarget.classList.toggle('on', board.showGrid);
});
$('#btn-undo').addEventListener('click', () => state.undo() || toast('Nothing to undo'));
$('#btn-redo').addEventListener('click', () => state.redo() || toast('Nothing to redo'));

themeSel.innerHTML = Object.entries(BOARD_THEMES).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
syncBoardControls();
themeSel.addEventListener('change', () => { state.checkpoint(); state.setBoard({ theme: themeSel.value }); });
const gridSel = $('#board-grid');
gridSel.innerHTML = Object.entries(GRID_TYPES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
gridSel.addEventListener('change', () => {
  state.checkpoint();
  state.setBoard({ gridType: gridSel.value });
  syncBoardControls();
  board.view3D();
  toast(`This map now uses ${GRID_TYPES[gridSel.value].toLowerCase()}. Ctrl+Z switches back.`);
});
syncBoardControls();

function applyBoardSize() {
  const cols = Math.max(4, Math.min(80, Number($('#board-cols').value) || 24));
  const rows = Math.max(4, Math.min(80, Number($('#board-rows').value) || 18));
  if (cols === state.board.cols && rows === state.board.rows) return;
  state.checkpoint();
  state.setBoard({ cols, rows });
  syncBoardControls();
}
$('#board-cols').addEventListener('change', applyBoardSize);
$('#board-rows').addEventListener('change', applyBoardSize);

function syncBoardControls() {
  themeSel.value = state.board.theme;
  $('#board-grid').value = state.board.gridType || 'square';
  // words that depend on the grid
  const hex = state.board.gridType === 'hex';
  for (const o of $('#fog-brush').options) o.textContent = `${o.value} ${hex ? (o.value === '1' ? 'hex' : 'hexes') : (o.value === '1' ? 'square' : 'squares')}`;
  $('#measure-rule').hidden = hex; // diagonals don't come up on hexes
  $('#board-cols').value = state.board.cols;
  $('#board-rows').value = state.board.rows;
}
state.addEventListener('reset', syncBoardControls);

// ---- TV mode ----------------------------------------------------------------

function setTv(on) {
  document.body.classList.toggle('tv', on);
  board.setPlayerView(on);
  if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}
$('#btn-tv').addEventListener('click', () => setTv(true));
$('#btn-tv-exit').addEventListener('click', () => setTv(false));
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && document.body.classList.contains('tv')) setTv(false);
});

// ---- TV window ----------------------------------------------------------------
// A second window showing the players' view, kept in step over a
// BroadcastChannel. Drag it onto the TV and press Full screen there.

const link = openLink((msg) => {
  if (msg.type === 'hello') sendScene();
});
let scenePending = 0;
function sendScene() {
  if (scenePending) return;
  // a timer, not requestAnimationFrame: that pauses when this window is behind others
  scenePending = setTimeout(() => {
    scenePending = 0;
    link.send({ type: 'scene', scene: state.toJSON() });
  }, 33);
}
state.addEventListener('change', sendScene);
library.addEventListener('change', (e) => { if (e.detail.type !== 'loaded') link.send({ type: 'library' }); });
const cueHere = board.cue.bind(board);
board.cue = (id, clip) => {
  link.send({ type: 'cue', id, clip });
  host.cue(id, clip);
  return cueHere(id, clip);
};
$('#btn-tv-window').addEventListener('click', () => {
  if (!link.available) { toast('This browser can\'t link windows; use TV mode instead.', 4000); return; }
  const w = window.open('tv.html', 'rpgaid-tv', 'popup,width=1280,height=720');
  if (!w) toast('The browser blocked the new window. Allow pop-ups for this site and try again.', 5000);
  else w.focus();
});

// ---- players on their own devices -------------------------------------------------

const host = new Host({ state, library });
panels.extraOwners = () => host.playerNames;
const plDialog = $('#players-dialog');
function joinLink() {
  const u = new URL('player.html', location.href);
  u.search = '';
  u.searchParams.set('room', host.code || '');
  const signal = new URLSearchParams(location.search).get('signal');
  if (signal) u.searchParams.set('signal', signal);
  return u.href;
}
function renderPlayers() {
  const on = host.status !== 'off';
  $('#pl-off').hidden = on;
  $('#pl-on').hidden = !on;
  $('#pl-code').textContent = host.code || '';
  $('#pl-link').value = joinLink();
  $('#pl-status').textContent = {
    starting: 'Opening the room…',
    open: 'The room is open. Players can join now.',
    error: host.error,
    off: '',
  }[host.status];
  $('#pl-status').classList.toggle('error', host.status === 'error');
  const names = host.playerNames;
  const owned = (n) => [...state.pieces.values()].filter((p) => (p.owner || '').toLowerCase() === n.toLowerCase()).map((p) => p.name);
  const creatures = [...state.pieces.values()].filter((p) => getAsset(p.assetId).creature).sort((a, b) => a.name.localeCompare(b.name));
  $('#pl-list').innerHTML = names.length
    ? names.map((n) => {
      const pcs = owned(n);
      const choices = creatures.filter((p) => (p.owner || '').toLowerCase() !== n.toLowerCase())
        .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.owner && p.owner !== 'GM' && p.owner !== 'Everyone' ? ` (now ${esc(p.owner)})` : ''}</option>`).join('');
      return `<li><div><b>${esc(n)}</b> <span class="muted">${pcs.length ? `controls ${esc(pcs.join(', '))}` : 'controls no pieces yet'}</span></div>
        <select class="pl-assign" data-player="${esc(n)}" aria-label="Give ${esc(n)} a piece"><option value="">Give ${esc(n)} a piece…</option>${choices}</select></li>`;
    }).join('')
    : '<li class="muted">Nobody yet.</li>';
  const count = $('#players-count');
  count.hidden = !names.length;
  count.textContent = names.length;
  $('#btn-players').classList.toggle('on', host.status === 'open');
  panels.schedule();
}
host.addEventListener('status', renderPlayers);
state.addEventListener('change', () => { if (plDialog.open) renderPlayers(); });
$('#btn-players').addEventListener('click', () => { renderPlayers(); plDialog.showModal(); });
$('#pl-start').addEventListener('click', () => host.start());
$('#pl-list').addEventListener('change', (e) => {
  const sel = e.target.closest('.pl-assign');
  if (!sel?.value) return;
  state.checkpoint();
  state.update(sel.value, { owner: sel.dataset.player });
  toast(`${state.get(sel.value).name} now belongs to ${sel.dataset.player}`);
});
$('#pl-stop').addEventListener('click', () => host.stop());
$('#pl-new').addEventListener('click', () => host.newCode());
$('#pl-close').addEventListener('click', () => plDialog.close());
$('#pl-close-off').addEventListener('click', () => plDialog.close());
$('#pl-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(joinLink()); toast('Link copied'); } catch { $('#pl-link').select(); }
});
// Reopen the room after a reload if it was open, so players reconnect by themselves.
if (store.get('rpgaid.roomOpen', false)) host.start();
host.addEventListener('status', () => store.set('rpgaid.roomOpen', host.status !== 'off'));

// ---- help & status ----------------------------------------------------------

$('#btn-help').addEventListener('click', () => $('#help').showModal());
$('#help-close').addEventListener('click', () => $('#help').close());

const hoverEl = $('#hover-cell');
interaction.addEventListener('hover', (e) => { hoverEl.textContent = e.detail.label ? `${state.board.gridType === 'hex' ? 'Hex' : 'Square'} ${e.detail.label}` : ''; });
interaction.addEventListener('placing', (e) => {
  $('#placing-hint').hidden = !e.detail.assetId;
});

// expose for debugging in the browser console
window.rpg = { state, board, interaction, panels, library, host, dice3d };
