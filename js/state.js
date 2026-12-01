// Table state: the single source of truth for what is on the map.
// Everything the 3D view and the side panels show is derived from this,
// so later steps (online play, permissions) only need to sync this object.

export const SCENE_VERSION = 1;

export const BOARD_THEMES = {
  grass: { name: 'Grassland', surface: '#6f8f4e', ground: '#2f3a28' },
  stone: { name: 'Dungeon stone', surface: '#77746c', ground: '#26252a' },
  sand: { name: 'Desert', surface: '#c9ad78', ground: '#4a3d2a' },
  snow: { name: 'Snowfield', surface: '#dfe6ea', ground: '#5a6670' },
  wood: { name: 'Tavern floor', surface: '#8a6440', ground: '#2b2018' },
};

function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID().slice(0, 8);
  return Math.random().toString(36).slice(2, 10);
}

export function columnLabel(index) {
  let s = '';
  let n = index;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export class TableState extends EventTarget {
  constructor() {
    super();
    this.board = { cols: 24, rows: 18, theme: 'grass', fog: null, background: null };
    this.pieces = new Map();
    this.undoStack = [];
    this.redoStack = [];
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
    if (type !== 'select') this.dispatchEvent(new CustomEvent('change', { detail: { type, ...detail } }));
  }

  // ---- grid helpers -------------------------------------------------------

  // Snap a centre coordinate so a piece of `size` cells sits on the grid,
  // and keep it on the board.
  snapAxis(v, size, extent, snap = true) {
    const half = extent / 2;
    let out = v;
    if (snap) {
      out = size % 2 === 1
        ? Math.floor(v + half) - half + 0.5
        : Math.round(v + half) - half;
    }
    const min = -half + size / 2;
    const max = half - size / 2;
    return Math.min(max, Math.max(min, out));
  }

  snap(x, z, size = 1, snap = true) {
    return {
      x: this.snapAxis(x, size, this.board.cols, snap),
      z: this.snapAxis(z, size, this.board.rows, snap),
    };
  }

  // Grid label of the top-left cell a piece covers, e.g. "C7".
  cellLabel(x, z, size = 1) {
    const c = Math.floor(x - size / 2 + this.board.cols / 2 + 0.001);
    const r = Math.floor(z - size / 2 + this.board.rows / 2 + 0.001);
    return `${columnLabel(Math.max(0, c))}${Math.max(0, r) + 1}`;
  }

  // ---- pieces ---------------------------------------------------------------

  add(fields) {
    const piece = {
      ...fields, // keep any extra fields (e.g. 'mine' on a player's device)
      id: fields.id || newId(),
      assetId: fields.assetId,
      name: fields.name || 'Piece',
      x: fields.x ?? 0,
      z: fields.z ?? 0,
      y: fields.y ?? 0, // height above the mat (set by stacking)
      rot: fields.rot ?? 0,
      size: fields.size ?? 1,
      owner: fields.owner ?? 'GM',
      hidden: fields.hidden ?? false,
      notes: fields.notes ?? '',
      solid: fields.solid ?? false,
      sheet: fields.sheet ?? null, // character sheet (see sheet.js)
      // looping animation: null = the asset's default, '' = stand still
      anim: fields.anim ?? null,
    };
    this.pieces.set(piece.id, piece);
    this.emit('add', { piece });
    return piece;
  }

  update(id, patch) {
    const piece = this.pieces.get(id);
    if (!piece) return null;
    Object.assign(piece, patch);
    this.emit('update', { piece, patch });
    return piece;
  }

  remove(id) {
    const piece = this.pieces.get(id);
    if (!piece) return;
    this.pieces.delete(id);
    this.emit('remove', { piece });
  }

  get(id) {
    return this.pieces.get(id) || null;
  }

  setBoard(patch) {
    const old = { ...this.board };
    Object.assign(this.board, patch);
    if (this.board.fog && (old.cols !== this.board.cols || old.rows !== this.board.rows)) {
      this.board.fog = this.remapFog(old, this.board);
    }
    // keep pieces on the (possibly smaller) board
    for (const p of this.pieces.values()) {
      const s = this.snap(p.x, p.z, p.size, false);
      p.x = s.x;
      p.z = s.z;
    }
    this.emit('board', { board: this.board });
  }

  // ---- fog of war -------------------------------------------------------------
  // board.fog = { on, cells } where cells has one character per square,
  // row by row from the top-left: '1' fogged, '0' revealed.

  fogIndex(c, r) {
    return r * this.board.cols + c;
  }

  isFogged(c, r) {
    const f = this.board.fog;
    if (!f?.on) return false;
    if (c < 0 || r < 0 || c >= this.board.cols || r >= this.board.rows) return false;
    return f.cells[this.fogIndex(c, r)] === '1';
  }

  // Square (column, row) under a point on the mat.
  cellAt(x, z) {
    return { c: Math.floor(x + this.board.cols / 2), r: Math.floor(z + this.board.rows / 2) };
  }

  // Is a piece entirely under fog? (A big piece shows if any square is clear.)
  pieceFogged(p) {
    if (!this.board.fog?.on) return false;
    const c0 = Math.round(p.x - p.size / 2 + this.board.cols / 2);
    const r0 = Math.round(p.z - p.size / 2 + this.board.rows / 2);
    for (let c = c0; c < c0 + p.size; c++) {
      for (let r = r0; r < r0 + p.size; r++) if (!this.isFogged(c, r)) return false;
    }
    return true;
  }

  setFogEnabled(on) {
    if (!this.board.fog) this.board.fog = { on, cells: '1'.repeat(this.board.cols * this.board.rows) };
    else this.board.fog.on = on;
    this.emit('fog', { all: true });
  }

  fillFog(value) {
    this.board.fog = { on: true, cells: (value ? '1' : '0').repeat(this.board.cols * this.board.rows) };
    this.emit('fog', { all: true });
  }

  // Set a list of [c, r] squares to fogged (true) or revealed (false).
  paintFog(squares, fogged) {
    const f = this.board.fog;
    if (!f) return;
    const arr = f.cells.split('');
    let changed = false;
    const v = fogged ? '1' : '0';
    for (const [c, r] of squares) {
      if (c < 0 || r < 0 || c >= this.board.cols || r >= this.board.rows) continue;
      const i = this.fogIndex(c, r);
      if (arr[i] !== v) { arr[i] = v; changed = true; }
    }
    if (!changed) return;
    f.cells = arr.join('');
    this.emit('fog', {});
  }

  remapFog(oldBoard, newBoard) {
    const f = oldBoard.fog;
    const out = [];
    const dc = Math.floor((newBoard.cols - oldBoard.cols) / 2);
    const dr = Math.floor((newBoard.rows - oldBoard.rows) / 2);
    for (let r = 0; r < newBoard.rows; r++) {
      for (let c = 0; c < newBoard.cols; c++) {
        const oc = c - dc;
        const or = r - dr;
        const inside = oc >= 0 && or >= 0 && oc < oldBoard.cols && or < oldBoard.rows;
        out.push(inside ? f.cells[or * oldBoard.cols + oc] : '1');
      }
    }
    return { on: f.on, cells: out.join('') };
  }

  // ---- save / load ----------------------------------------------------------

  toJSON() {
    return {
      version: SCENE_VERSION,
      board: { ...this.board, fog: this.board.fog ? { ...this.board.fog } : null },
      pieces: [...this.pieces.values()].map((p) => ({ ...p })),
    };
  }

  load(data) {
    if (!data || !Array.isArray(data.pieces)) throw new Error('Not a battle mat scene file');
    this.board = { cols: 24, rows: 18, theme: 'grass', fog: null, background: null, ...(data.board || {}) };
    if (this.board.fog && this.board.fog.cells?.length !== this.board.cols * this.board.rows) this.board.fog = null;
    this.pieces = new Map();
    for (const p of data.pieces) {
      if (p && p.assetId) this.pieces.set(p.id || newId(), { ...p, id: p.id || newId() });
    }
    this.emit('reset');
  }

  // Bring this table in line with a snapshot from another window (toJSON
  // output), changing only what differs so the 3D view doesn't rebuild.
  applySnapshot(data) {
    if (!data || !Array.isArray(data.pieces)) return;
    const { fog, ...board } = { cols: 24, rows: 18, theme: 'grass', fog: null, background: null, ...(data.board || {}) };
    const { fog: oldFog, ...oldBoard } = this.board;
    const boardChanged = JSON.stringify(board) !== JSON.stringify(oldBoard);
    const fogChanged = JSON.stringify(fog) !== JSON.stringify(oldFog);
    if (boardChanged || fogChanged) {
      this.board = { ...board, fog: fog ? { ...fog } : null };
      if (boardChanged) this.emit('board', { board: this.board });
      else this.emit('fog', { all: true });
    }
    const seen = new Set();
    for (const p of data.pieces) {
      if (!p?.id || !p.assetId) continue;
      seen.add(p.id);
      const cur = this.pieces.get(p.id);
      if (!cur) { this.add(p); continue; }
      if (cur.assetId !== p.assetId) { this.remove(p.id); this.add(p); continue; }
      const patch = {};
      for (const [k, v] of Object.entries(p)) {
        const differs = v && typeof v === 'object' ? JSON.stringify(v) !== JSON.stringify(cur[k]) : cur[k] !== v;
        if (differs) patch[k] = v;
      }
      for (const k of Object.keys(cur)) if (!(k in p) && cur[k] !== undefined) patch[k] = undefined;
      if (Object.keys(patch).length) this.update(p.id, patch);
    }
    for (const id of [...this.pieces.keys()]) if (!seen.has(id)) this.remove(id);
  }

  // ---- undo -----------------------------------------------------------------

  checkpoint() {
    this.undoStack.push(JSON.stringify(this.toJSON()));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(JSON.stringify(this.toJSON()));
    this.load(JSON.parse(this.undoStack.pop()));
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(JSON.stringify(this.toJSON()));
    this.load(JSON.parse(this.redoStack.pop()));
    return true;
  }
}
