// The TV window: the players' view of the table, following the GM window
// open on the same computer. Drag it to the second screen and press Full screen.

import { TableState } from './state.js';
import { Board } from './board.js';
import { AssetLibrary } from './library.js';
import { openLink } from './link.js';
import { Dice3D, showRoll } from './dice3d.js';

const $ = (sel) => document.querySelector(sel);

const library = new AssetLibrary();
await library.init();

const state = new TableState();
const board = new Board($('#table'), state);
board.backgroundTexture = (id) => library.mapTexture(id);
board.setPlayerView(true);

library.addEventListener('change', (e) => {
  if (e.detail.id && e.detail.id === state.board.background) board.buildMat();
  if (e.detail.type !== 'loaded' || !library.records.get(e.detail.id)?.map) board.refreshAsset(e.detail.id);
});

// Start from the GM's last autosave so the TV isn't empty, then follow live.
try {
  const saved = JSON.parse(localStorage.getItem('rpgaid.autosave') || 'null');
  if (saved?.scene) state.load(saved.scene);
} catch { /* nothing saved */ }
board.view3D();

let heard = false;
let dice3d = null;
const link = openLink(async (msg) => {
  heard = true;
  $('#tv-waiting').hidden = true;
  if (msg.type === 'scene') state.applySnapshot(msg.scene);
  else if (msg.type === 'library') {
    for (const id of await library.refresh()) board.refreshAsset(id);
    if (state.board.background) board.buildMat();
  } else if (msg.type === 'cue') board.cue(msg.id, msg.clip);
  else if (msg.type === 'dice') {
    dice3d ||= new Dice3D(board);
    showRoll($('#dice-show'), dice3d, msg.html, msg.dice);
  }
});
link.send({ type: 'hello' });
setTimeout(() => { if (!heard) $('#tv-waiting').hidden = false; }, 1500);

// ---- controls (shown when the mouse is over the window) ----

$('#tv-3d').addEventListener('click', () => board.view3D());
$('#tv-top').addEventListener('click', () => board.viewTop());
$('#tv-names').addEventListener('click', (e) => {
  const on = !board.showNames;
  board.setNamesVisible(on);
  e.currentTarget.classList.toggle('on', on);
});
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
$('#tv-full').addEventListener('click', toggleFull);
$('#table').addEventListener('dblclick', toggleFull);
document.addEventListener('fullscreenchange', () => {
  $('#tv-full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen';
});

window.rpg = { state, board, library };
