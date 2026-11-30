// App wiring: table state, 3D board, input, panels, toolbar and saving.

import { TableState, BOARD_THEMES } from './state.js';
import { Board } from './board.js';
import { Interaction } from './interaction.js';
import { Panels } from './ui.js';
import { DEMO_SCENE } from './demo.js';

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

const state = new TableState();
const container = $('#table');
const board = new Board(container, state);
const interaction = new Interaction({ state, board, container });
const panels = new Panels({ state, board, interaction });
const themeSel = $('#board-theme');

// ---- toast ------------------------------------------------------------------

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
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

$('#btn-export').addEventListener('click', () => {
  const data = { name: sceneName, ...state.toJSON() };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${sceneName.replace(/[^\w\- ]+/g, '').trim() || 'scene'}.battlemat.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#btn-import').addEventListener('click', () => $('#file-import').click());
$('#file-import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    state.checkpoint();
    loadScene(data, data.name || file.name.replace(/\.(battlemat\.)?json$/, ''));
    toast(`Imported "${sceneName}"`);
  } catch (err) {
    toast(`Couldn't read that file: ${err.message}`);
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
window.rpg = { state, board, interaction, panels };
