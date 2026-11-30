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
    this.board = { cols: 24, rows: 18, theme: 'grass' };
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
    Object.assign(this.board, patch);
    // keep pieces on the (possibly smaller) board
    for (const p of this.pieces.values()) {
      const s = this.snap(p.x, p.z, p.size, false);
      p.x = s.x;
      p.z = s.z;
    }
    this.emit('board', { board: this.board });
  }

  // ---- save / load ----------------------------------------------------------

  toJSON() {
    return {
      version: SCENE_VERSION,
      board: { ...this.board },
      pieces: [...this.pieces.values()].map((p) => ({ ...p })),
    };
  }

  load(data) {
    if (!data || !Array.isArray(data.pieces)) throw new Error('Not a battle mat scene file');
    this.board = { cols: 24, rows: 18, theme: 'grass', ...(data.board || {}) };
    this.pieces = new Map();
    for (const p of data.pieces) {
      if (p && p.assetId) this.pieces.set(p.id || newId(), { ...p, id: p.id || newId() });
    }
    this.emit('reset');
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
