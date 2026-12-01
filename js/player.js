// A player's device: joins the GM's room, shows the players' map, a view
// from their character's eyes, their character portrait and sheet.

import { TableState } from './state.js';
import { Board } from './board.js';
import { AssetLibrary } from './library.js';
import { getAsset, buildAsset } from './assets.js';
import { renderThumbnail } from './thumbs.js';
import { sheetForm } from './sheet.js';
import { peerIdFor, peerOptions, cleanCode, PeerClass } from './net.js';

const $ = (sel) => document.querySelector(sel);
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

let toastTimer;
function toast(msg, ms = 3000) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---- joining ----------------------------------------------------------------------

const params = new URLSearchParams(location.search);
$('#join-code').value = cleanCode(params.get('room') || store.get('rpgaid.player.room'));
$('#join-name').value = store.get('rpgaid.player.name');
if ($('#join-code').value) $('#join-name').focus();

let peer = null;
let conn = null;
let myName = '';
let room = '';
let joined = false;
let retryTimer = null;

$('#join').addEventListener('submit', (e) => {
  e.preventDefault();
  room = cleanCode($('#join-code').value);
  myName = $('#join-name').value.trim();
  if (!room || !myName) return;
  store.set('rpgaid.player.room', room);
  store.set('rpgaid.player.name', myName);
  $('#join-go').disabled = true;
  $('#join-msg').textContent = 'Connecting…';
  connect();
});

function setConn(text, ok) {
  const el = $('#pl-conn');
  el.textContent = text;
  el.classList.toggle('ok', !!ok);
}

function connect() {
  clearTimeout(retryTimer);
  let Peer;
  try { Peer = PeerClass(); } catch (err) { joinFailed(err.message); return; }
  if (!peer || peer.destroyed) {
    peer = new Peer(undefined, peerOptions());
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        if (!joined) joinFailed(`No game with room code ${room} is open. Check the code with your GM.`);
        else retry();
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
        if (!joined) joinFailed('Could not reach the connection server. Check the internet connection.');
        else retry();
      } else {
        console.warn('Connection problem:', err);
      }
    });
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  }
  const go = () => {
    conn = peer.connect(peerIdFor(room), { reliable: true });
    conn.on('open', () => conn.send({ type: 'hello', name: myName }));
    conn.on('data', receive);
    conn.on('close', () => { if (joined) retry(); });
  };
  if (peer.open) go();
  else peer.once('open', go);
}

function retry() {
  setConn('Reconnecting…', false);
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, 3000);
}

function joinFailed(msg) {
  $('#join-msg').textContent = msg;
  $('#join-go').disabled = false;
  peer?.destroy();
  peer = null;
}

// ---- the table --------------------------------------------------------------------

const library = new AssetLibrary(); // GM's imported assets, kept in memory
const state = new TableState();
let board = null;
const portraits = new Map();
let myPieceId = store.get('rpgaid.player.piece');
let tab = 'map';
let diceTimer;
const sheet = sheetForm($('#pl-sheet'), (s) => {
  if (!myPieceId) return;
  state.update(myPieceId, { sheet: s });
  send({ type: 'sheet', id: myPieceId, sheet: s });
});

function send(msg) {
  if (conn?.open) conn.send(msg);
}

function startGame() {
  joined = true;
  $('#join').hidden = true;
  $('#game').hidden = false;
  $('#pl-who').textContent = `${myName} · room ${room}`;
  board = new Board($('#table'), state);
  board.backgroundTexture = (id) => library.mapTexture(id);
  board.setPlayerView(true);
  library.addEventListener('change', (e) => {
    if (e.detail.id && e.detail.id === state.board.background) board.buildMat();
    if (!library.records.get(e.detail.id)?.map) board.refreshAsset(e.detail.id);
    portraits.delete(e.detail.id);
    refreshMine();
  });
  bindTable();
  setTab('map');
}

function receive(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'welcome') {
    if (!joined) startGame();
    setConn('Connected', true);
    return;
  }
  if (!joined) return;
  if (msg.type === 'scene') {
    const first = !state.pieces.size;
    state.applySnapshot(msg.scene);
    if (first) board.view3D();
    refreshMine();
  } else if (msg.type === 'assets') {
    const need = Object.entries(msg.versions || {}).filter(([id, v]) => library.version(id) !== v && !requested.has(`${id}@${v}`)).map(([id, v]) => { requested.add(`${id}@${v}`); return id; });
    if (need.length) send({ type: 'need', ids: need });
  } else if (msg.type === 'asset') {
    library.adoptRemote(msg.asset);
  } else if (msg.type === 'cue') {
    board.cue(msg.id, msg.clip);
  } else if (msg.type === 'dice') {
    const el = $('#dice-show');
    el.innerHTML = msg.html;
    el.hidden = false;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(diceTimer);
    diceTimer = setTimeout(() => { el.hidden = true; }, 4500);
  }
}
const requested = new Set();

// ---- my character ------------------------------------------------------------------

function myPieces() {
  return [...state.pieces.values()].filter((p) => p.mine);
}

function portrait(assetId) {
  const a = getAsset(assetId);
  if (a.thumb) return a.thumb;
  if (!portraits.has(assetId)) portraits.set(assetId, renderThumbnail(buildAsset(assetId)));
  return portraits.get(assetId);
}

let lastSheetJson = '';
function refreshMine() {
  const mine = myPieces();
  if (!mine.some((p) => p.id === myPieceId)) myPieceId = mine[0]?.id || null;
  const sel = $('#pl-piece');
  const key = mine.map((p) => `${p.id}:${p.name}`).join('|');
  if (sel.dataset.key !== key) {
    sel.dataset.key = key;
    sel.innerHTML = mine.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
  }
  sel.value = myPieceId || '';
  sel.hidden = mine.length < 2;
  const piece = state.get(myPieceId);
  $('#pl-none').hidden = !!piece;
  $('#pl-sheet').hidden = !piece;
  document.querySelector('.pl-char').hidden = !piece;
  for (const b of ['#pl-left', '#pl-right', '#pl-center']) $(b).disabled = !piece;
  if (!piece) {
    if (tab === 'eyes') setTab('map');
    return;
  }
  const img = $('#pl-portrait');
  const src = portrait(piece.assetId);
  if (img.getAttribute('src') !== src) img.src = src;
  $('#pl-where').innerHTML = `<b>${escapeHtml(piece.name)}</b> · square ${state.cellLabel(piece.x, piece.z, piece.size)} · facing ${facing(piece.rot)}`;
  const json = JSON.stringify(piece.sheet);
  if (json !== lastSheetJson) {
    lastSheetJson = json;
    sheet.set(piece.sheet);
  }
  if (tab === 'eyes') board.setPov(piece.id);
}
$('#pl-piece').addEventListener('change', (e) => {
  myPieceId = e.target.value;
  store.set('rpgaid.player.piece', myPieceId);
  lastSheetJson = '';
  refreshMine();
});

function facing(rot) {
  return ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'][Math.round(((rot || 0) % 360) / 45) % 8];
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// ---- views ------------------------------------------------------------------------

function setTab(t) {
  tab = t;
  for (const b of document.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === t);
  document.body.dataset.tab = t;
  if (!board) return;
  board.setPov(t === 'eyes' && myPieceId ? myPieceId : null);
  $('#pl-hint').textContent = t === 'eyes' ? 'Drag to look around' : 'Drag your character to move it · drag elsewhere to pan';
  board.resize();
}
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => setTab(b.dataset.tab));

function turn(delta) {
  const p = state.get(myPieceId);
  if (!p) return;
  const rot = (((p.rot || 0) + delta) % 360 + 360) % 360;
  state.update(p.id, { rot });
  send({ type: 'turn', id: p.id, rot });
}

function bindTable() {
  const table = $('#table');
  $('#pl-left').addEventListener('click', () => turn(45));
  $('#pl-right').addEventListener('click', () => turn(-45));
  $('#pl-3d').addEventListener('click', () => board.view3D());
  $('#pl-top').addEventListener('click', () => board.viewTop());
  $('#pl-center').addEventListener('click', () => {
    const p = state.get(myPieceId);
    if (p) board.focus(p.x, p.z);
  });
  window.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'q') turn(45);
    else if (k === 'e') turn(-45);
  });

  // Drag your own piece on the map; drag in the eye view to look around.
  let drag = null;
  table.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.overlay-ui') || e.button !== 0) return;
    if (tab === 'eyes') {
      drag = { look: true, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      table.setPointerCapture(e.pointerId);
      return;
    }
    const id = board.pickPiece(e.clientX, e.clientY);
    const piece = state.get(id);
    if (!piece?.mine) return;
    e.stopPropagation(); // keep the camera still
    if (id !== myPieceId) { myPieceId = id; store.set('rpgaid.player.piece', id); lastSheetJson = ''; refreshMine(); }
    const g = board.groundPoint(e.clientX, e.clientY) || { x: piece.x, z: piece.z };
    drag = { id, dx: piece.x - g.x, dz: piece.z - g.z, pointerId: e.pointerId, moved: false };
    table.setPointerCapture(e.pointerId);
  }, { capture: true });
  table.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (drag.look) {
      board.lookAround(-(e.clientX - drag.x) * 0.25, -(e.clientY - drag.y) * 0.2);
      drag.x = e.clientX;
      drag.y = e.clientY;
      return;
    }
    const g = board.groundPoint(e.clientX, e.clientY);
    const piece = state.get(drag.id);
    if (!g || !piece) return;
    const s = state.snap(g.x + drag.dx, g.z + drag.dz, piece.size);
    if (s.x !== piece.x || s.z !== piece.z) {
      state.update(piece.id, s); // show it moving here; the GM's table has the final say
      drag.moved = true;
    }
  });
  const end = () => {
    if (!drag) return;
    if (table.hasPointerCapture?.(drag.pointerId)) table.releasePointerCapture(drag.pointerId);
    if (!drag.look && drag.moved) {
      const p = state.get(drag.id);
      if (p) send({ type: 'move', id: p.id, x: p.x, z: p.z });
    }
    drag = null;
  };
  table.addEventListener('pointerup', end);
  table.addEventListener('pointercancel', end);
  table.addEventListener('contextmenu', (e) => e.preventDefault());
}

window.rpg = { state, get board() { return board; }, library, get conn() { return conn; } };
