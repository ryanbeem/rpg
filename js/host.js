// The GM's side of player devices: hosts a room, sends each player what they
// are allowed to see, and applies the moves and sheet edits they send back.

import { getAsset } from './assets.js';
import { newRoomCode, peerIdFor, peerOptions, PeerClass } from './net.js';

const ROOM_KEY = 'rpgaid.room';

export class Host extends EventTarget {
  constructor({ state, library }) {
    super();
    this.state = state;
    this.library = library;
    this.peer = null;
    this.players = new Map(); // DataConnection -> { name }
    this.code = null;
    this.status = 'off'; // off | starting | open | error
    this.error = '';
    this.pending = null;

    state.addEventListener('change', () => this.schedule());
    library.addEventListener('change', (e) => { if (e.detail.type !== 'loaded') this.schedule(); });
  }

  get playerNames() {
    return [...this.players.values()].map((p) => p.name).filter(Boolean);
  }

  emitStatus() {
    this.dispatchEvent(new CustomEvent('status'));
  }

  start() {
    if (this.peer) return;
    let code;
    try { code = localStorage.getItem(ROOM_KEY); } catch { /* storage blocked */ }
    if (!code) {
      code = newRoomCode();
      try { localStorage.setItem(ROOM_KEY, code); } catch { /* storage blocked */ }
    }
    this.code = code;
    this.open(0);
  }

  newCode() {
    try { localStorage.removeItem(ROOM_KEY); } catch { /* storage blocked */ }
    this.stop();
    this.start();
  }

  open(attempt) {
    this.status = 'starting';
    this.error = '';
    this.emitStatus();
    let Peer;
    try { Peer = PeerClass(); } catch (err) { this.fail(err.message); return; }
    const peer = new Peer(peerIdFor(this.code), peerOptions());
    this.peer = peer;
    peer.on('open', () => { this.status = 'open'; this.emitStatus(); });
    peer.on('connection', (conn) => this.accept(conn));
    peer.on('disconnected', () => { if (this.peer === peer && !peer.destroyed) peer.reconnect(); });
    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      // After a reload the old registration can linger for a few seconds.
      if (err.type === 'unavailable-id' && attempt < 6) {
        peer.destroy();
        this.peer = null;
        setTimeout(() => { if (!this.peer && this.code) this.open(attempt + 1); }, 2500);
        return;
      }
      if (err.type === 'unavailable-id') this.fail('That room code is in use (is the game open in another window?). Try a new code.');
      else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') this.fail('Could not reach the connection server. Check the internet connection.');
      else if (err.type === 'browser-incompatible') this.fail('This browser cannot host players.');
      else console.warn('Player connection problem:', err);
    });
  }

  fail(msg) {
    this.status = 'error';
    this.error = msg;
    this.emitStatus();
  }

  stop() {
    for (const conn of this.players.keys()) conn.close();
    this.players.clear();
    this.peer?.destroy();
    this.peer = null;
    this.status = 'off';
    this.emitStatus();
  }

  accept(conn) {
    this.players.set(conn, { name: '', sent: new Map() });
    conn.on('data', (msg) => this.receive(conn, msg));
    conn.on('close', () => { this.players.delete(conn); this.emitStatus(); });
    conn.on('error', (err) => console.warn('Player connection error:', err));
  }

  receive(conn, msg) {
    const player = this.players.get(conn);
    if (!player || !msg || typeof msg !== 'object') return;
    if (msg.type === 'hello') {
      player.name = String(msg.name || '').trim().slice(0, 40) || 'Player';
      this.emitStatus();
      conn.send({ type: 'welcome' });
      this.sendScene(conn);
      return;
    }
    if (!player.name) return;
    if (msg.type === 'need') {
      this.sendAssets(conn, msg.ids);
      return;
    }
    const piece = this.state.get(msg.id);
    if (!piece || !this.owns(player, piece)) return;
    if (msg.type === 'move') {
      const s = this.state.snap(Number(msg.x), Number(msg.z), piece.size);
      if (s.x === piece.x && s.z === piece.z) return;
      this.state.checkpoint();
      this.state.update(piece.id, s);
    } else if (msg.type === 'turn') {
      const rot = ((Math.round(Number(msg.rot) / 45) * 45) % 360 + 360) % 360;
      if (rot === piece.rot) return;
      this.state.checkpoint();
      this.state.update(piece.id, { rot });
    } else if (msg.type === 'sheet' && msg.sheet && typeof msg.sheet === 'object') {
      this.state.update(piece.id, { sheet: msg.sheet });
    }
  }

  owns(player, piece) {
    return (piece.owner || '').trim().toLowerCase() === player.name.toLowerCase();
  }

  // ---- what each player sees -------------------------------------------------------

  // Hidden pieces and pieces under fog are left out entirely, and so are GM
  // notes and other players' sheets.
  sceneFor(player) {
    const data = this.state.toJSON();
    data.pieces = data.pieces
      .filter((p) => !p.hidden && !this.state.pieceFogged(p))
      .map((p) => {
        const mine = this.owns(player, p);
        const { notes, sheet, ...rest } = p;
        return mine ? { ...rest, sheet: sheet || null, mine: true } : rest;
      });
    return data;
  }

  schedule() {
    if (this.pending || !this.players.size) return;
    this.pending = setTimeout(() => {
      this.pending = null;
      for (const conn of this.players.keys()) this.sendScene(conn);
    }, 40);
  }

  sendScene(conn) {
    const player = this.players.get(conn);
    if (!player?.name || !conn.open) return;
    const scene = this.sceneFor(player);
    conn.send({ type: 'scene', scene, you: player.name });
    // offer any imported assets the player doesn't have (or has an old copy of)
    const ids = new Set(scene.pieces.map((p) => p.assetId));
    if (scene.board.background) ids.add(scene.board.background);
    const versions = {};
    for (const id of ids) if (getAsset(id).custom) versions[id] = this.library.version(id);
    conn.send({ type: 'assets', versions });
  }

  async sendAssets(conn, ids = []) {
    for (const id of ids.slice(0, 50)) {
      const asset = await this.library.forPeer(id);
      if (asset && conn.open) conn.send({ type: 'asset', asset, version: this.library.version(id) });
    }
  }

  broadcast(msg) {
    for (const [conn, p] of this.players) if (p.name && conn.open) conn.send(msg);
  }

  // A cue for one piece goes only to players who can see it.
  cue(id, clip) {
    const piece = this.state.get(id);
    if (!piece || piece.hidden || this.state.pieceFogged(piece)) return;
    this.broadcast({ type: 'cue', id, clip });
  }
}
