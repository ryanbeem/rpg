// App wiring: table state, 3D board, input, panels, toolbar and saving.

import { TableState, BOARD_THEMES } from './state.js';
import { Board } from './board.js';
import { Interaction } from './interaction.js';
import { Panels } from './ui.js';
import { DEMO_SCENE } from './demo.js';
import { AssetLibrary } from './library.js';
import { getAsset } from './assets.js';
import { autoSettle } from './stacking.js';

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

library.addEventListener('change', (e) => { board.refreshAsset(e.detail.id); resettle(); });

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

// ---- help & status ----------------------------------------------------------

$('#btn-help').addEventListener('click', () => $('#help').showModal());
$('#help-close').addEventListener('click', () => $('#help').close());

const hoverEl = $('#hover-cell');
interaction.addEventListener('hover', (e) => { hoverEl.textContent = e.detail.label ? `Square ${e.detail.label}` : ''; });
interaction.addEventListener('placing', (e) => {
  $('#placing-hint').hidden = !e.detail.assetId;
});

// expose for debugging in the browser console
window.rpg = { state, board, interaction, panels, library };
