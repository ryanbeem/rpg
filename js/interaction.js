// Mouse, touch and keyboard handling on the table.
//
//  Left-drag a piece ............ move it (snaps to the grid; hold Alt for free)
//  Shift + left-drag a piece .... turn it to face the pointer
//  Left-drag empty space ........ pan          Right-drag ... rotate view
//  Wheel ........................ zoom
//  Q / E ........................ turn selected piece 45°
//  Arrow keys ................... move selected piece one square
//  Delete / Backspace ........... remove       Ctrl+D ....... duplicate
//  H ............................ hide/show from players
//  Ctrl+Z / Ctrl+Shift+Z ........ undo / redo  Esc .......... cancel / deselect

import { getAsset } from './assets.js';

const CLICK_SLOP = 5;

export class Interaction extends EventTarget {
  constructor({ state, board, container }) {
    super();
    this.state = state;
    this.board = board;
    this.container = container;
    this.selectedId = null;
    this.placing = null; // { assetId, repeat }
    this.drag = null;
    this.down = null;
    this.tool = 'select'; // or a key of this.tools
    this.tools = {}; // name -> tool with down/move/up (see tools.js)
    this.toolDrag = null;

    // Capture on the container so we see the event before the camera controls
    // on the canvas, and can keep them from panning while a piece is dragged.
    container.addEventListener('pointerdown', (e) => this.onDown(e), { capture: true });
    container.addEventListener('pointermove', (e) => this.onMove(e));
    container.addEventListener('pointerup', (e) => this.onUp(e));
    container.addEventListener('pointercancel', (e) => this.onUp(e, true));
    container.addEventListener('pointerleave', () => this.board.ghost && (this.board.ghost.visible = false));
    container.addEventListener('contextmenu', (e) => e.preventDefault());

    // Drag and drop from the library panel
    container.addEventListener('dragover', (e) => {
      if (e.dataTransfer.types.includes('application/x-rpg-asset')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    container.addEventListener('drop', (e) => {
      const assetId = e.dataTransfer.getData('application/x-rpg-asset');
      if (!assetId) return;
      e.preventDefault();
      const p = this.board.groundPoint(e.clientX, e.clientY);
      if (p) this.placeAt(assetId, p.x, p.z, !e.altKey);
    });

    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  // ---- selection ------------------------------------------------------------

  select(id) {
    this.selectedId = id;
    this.board.select(id);
    this.dispatchEvent(new CustomEvent('select', { detail: { id } }));
  }

  // ---- placing new pieces ---------------------------------------------------

  startPlacing(assetId, repeat = false) {
    if (this.tool !== 'select') this.setTool('select');
    this.placing = { assetId, repeat };
    this.board.showGhost(assetId);
    this.container.classList.add('placing');
    this.dispatchEvent(new CustomEvent('placing', { detail: { assetId } }));
  }

  stopPlacing() {
    this.placing = null;
    this.board.hideGhost();
    this.container.classList.remove('placing');
    this.dispatchEvent(new CustomEvent('placing', { detail: { assetId: null } }));
  }

  nextName(asset) {
    let n = 1;
    const names = new Set([...this.state.pieces.values()].map((p) => p.name));
    if (!names.has(asset.name)) return asset.name;
    while (names.has(`${asset.name} ${n + 1}`)) n++;
    return `${asset.name} ${n + 1}`;
  }

  placeAt(assetId, x, z, snap = true) {
    const asset = getAsset(assetId);
    const pos = this.state.snap(x, z, asset.size, snap);
    this.state.checkpoint();
    const piece = this.state.add({
      assetId, name: this.nextName(asset), x: pos.x, z: pos.z, rot: 0, size: asset.size, solid: !!asset.solid,
    });
    this.select(piece.id);
    return piece;
  }

  // ---- pointer --------------------------------------------------------------

  onDown(e) {
    if (e.target.closest('.overlay-ui')) return;
    this.down = { x: e.clientX, y: e.clientY, button: e.button };
    if (e.button !== 0 || this.placing) return;

    const tool = this.tools[this.tool];
    if (tool) {
      const p = this.board.groundPoint(e.clientX, e.clientY);
      if (!p || !this.inBoard(p)) return; // outside the mat: pan as usual
      e.stopPropagation();
      this.toolDrag = { pointerId: e.pointerId };
      this.container.setPointerCapture(e.pointerId);
      tool.down(p, e);
      return;
    }

    const id = this.board.pickPiece(e.clientX, e.clientY);
    if (!id) return;
    const piece = this.state.get(id);
    this.select(id);
    e.stopPropagation(); // keep the camera still
    const p = this.board.groundPoint(e.clientX, e.clientY) || { x: piece.x, z: piece.z };
    this.drag = {
      id,
      mode: e.shiftKey ? 'turn' : 'move',
      dx: piece.x - p.x,
      dz: piece.z - p.z,
      started: false,
      pointerId: e.pointerId,
    };
    this.container.setPointerCapture(e.pointerId);
  }

  onMove(e) {
    const p = this.board.groundPoint(e.clientX, e.clientY);
    if (p) this.dispatchEvent(new CustomEvent('hover', { detail: { label: this.inBoard(p) ? this.state.cellLabel(p.x, p.z) : '' } }));

    if (this.toolDrag && p) {
      this.tools[this.tool]?.move(this.clampToBoard(p), e);
      return;
    }

    if (this.placing && p) {
      const asset = getAsset(this.placing.assetId);
      const s = this.state.snap(p.x, p.z, asset.size, !e.altKey);
      this.board.moveGhost(s.x, s.z);
    }

    const d = this.drag;
    if (!d || !p) return;
    const piece = this.state.get(d.id);
    if (!piece) return;
    if (!d.started) {
      const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y);
      if (moved < CLICK_SLOP) return;
      d.started = true;
      this.state.checkpoint();
      this.container.classList.add('dragging');
    }
    if (d.mode === 'move') {
      const s = this.state.snap(p.x + d.dx, p.z + d.dz, piece.size, !e.altKey);
      if (s.x !== piece.x || s.z !== piece.z) this.state.update(d.id, s);
    } else {
      let deg = Math.atan2(p.x - piece.x, p.z - piece.z) * (180 / Math.PI);
      if (!e.altKey) deg = Math.round(deg / 45) * 45;
      deg = ((deg % 360) + 360) % 360;
      if (deg !== piece.rot) this.state.update(d.id, { rot: deg });
    }
  }

  onUp(e, cancelled = false) {
    const down = this.down;
    this.down = null;
    if (this.toolDrag) {
      if (this.container.hasPointerCapture?.(this.toolDrag.pointerId)) this.container.releasePointerCapture(this.toolDrag.pointerId);
      this.toolDrag = null;
      this.tools[this.tool]?.up();
      return;
    }
    if (this.drag) {
      if (this.container.hasPointerCapture?.(this.drag.pointerId)) this.container.releasePointerCapture(this.drag.pointerId);
      this.drag = null;
      this.container.classList.remove('dragging');
      return;
    }
    if (cancelled || !down || down.button !== 0) return;
    const isClick = Math.hypot(e.clientX - down.x, e.clientY - down.y) < CLICK_SLOP;
    if (!isClick) return;

    if (this.placing) {
      const p = this.board.groundPoint(e.clientX, e.clientY);
      if (p && this.inBoard(p)) {
        const { assetId, repeat } = this.placing;
        this.placeAt(assetId, p.x, p.z, !e.altKey);
        if (!repeat && !e.shiftKey) this.stopPlacing();
      }
      return;
    }
    this.select(null);
  }

  clampToBoard(p) {
    const { cols, rows } = this.state.board;
    p.x = Math.max(-cols / 2 + 0.01, Math.min(cols / 2 - 0.01, p.x));
    p.z = Math.max(-rows / 2 + 0.01, Math.min(rows / 2 - 0.01, p.z));
    return p;
  }

  setTool(name) {
    if (this.tool === name) return;
    this.tools[this.tool]?.clear?.();
    this.tool = name;
    if (this.placing) this.stopPlacing();
    this.container.dataset.tool = name;
    this.dispatchEvent(new CustomEvent('tool', { detail: { tool: name } }));
  }

  inBoard(p) {
    const { cols, rows } = this.state.board;
    return Math.abs(p.x) <= cols / 2 && Math.abs(p.z) <= rows / 2;
  }

  // ---- actions on the selected piece -----------------------------------------

  rotateSelected(delta) {
    const piece = this.state.get(this.selectedId);
    if (!piece) return;
    this.state.checkpoint();
    this.state.update(piece.id, { rot: (((piece.rot + delta) % 360) + 360) % 360 });
  }

  nudgeSelected(dc, dr) {
    const piece = this.state.get(this.selectedId);
    if (!piece) return;
    this.state.checkpoint();
    this.state.update(piece.id, this.state.snap(piece.x + dc, piece.z + dr, piece.size, false));
  }

  deleteSelected() {
    if (!this.selectedId) return;
    this.state.checkpoint();
    this.state.remove(this.selectedId);
    this.select(null);
  }

  duplicateSelected() {
    const piece = this.state.get(this.selectedId);
    if (!piece) return;
    this.state.checkpoint();
    const pos = this.state.snap(piece.x + piece.size, piece.z, piece.size, false);
    const copy = this.state.add({
      ...piece, id: undefined, name: this.nextName({ name: piece.name.replace(/ \d+$/, '') }), ...pos,
    });
    this.select(copy.id);
  }

  toggleHiddenSelected() {
    const piece = this.state.get(this.selectedId);
    if (!piece) return;
    this.state.checkpoint();
    this.state.update(piece.id, { hidden: !piece.hidden });
  }

  // ---- keyboard -------------------------------------------------------------

  onKey(e) {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();

    if (mod && k === 'z') {
      e.preventDefault();
      (e.shiftKey ? this.state.redo() : this.state.undo());
      return;
    }
    if (mod && k === 'y') { e.preventDefault(); this.state.redo(); return; }
    if (mod && k === 'd') { e.preventDefault(); this.duplicateSelected(); return; }
    if (mod) return;

    switch (k) {
      case 'escape':
        if (this.placing) this.stopPlacing();
        else if (this.tool !== 'select') this.setTool('select');
        else this.select(null);
        break;
      case 'v': this.setTool('select'); break;
      case 'm': this.setTool(this.tool === 'measure' ? 'select' : 'measure'); break;
      case 'f': this.setTool(this.tool === 'fog' ? 'select' : 'fog'); break;
      case 'q': this.rotateSelected(45); break;
      case 'e': this.rotateSelected(-45); break;
      case 'delete':
      case 'backspace': e.preventDefault(); this.deleteSelected(); break;
      case 'h': this.toggleHiddenSelected(); break;
      case 'arrowleft': e.preventDefault(); this.nudgeSelected(-1, 0); break;
      case 'arrowright': e.preventDefault(); this.nudgeSelected(1, 0); break;
      case 'arrowup': e.preventDefault(); this.nudgeSelected(0, -1); break;
      case 'arrowdown': e.preventDefault(); this.nudgeSelected(0, 1); break;
      default: return;
    }
  }
}
