// Map tools that take over left-drag on the map: fog brush and measuring.
// Each tool gets down / move / up with the point on the mat under the pointer.

import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

// ---- fog brush ------------------------------------------------------------------

export class FogTool {
  constructor({ state }) {
    this.state = state;
    this.mode = 'reveal'; // or 'hide'
    this.brush = 1; // squares across: 1, 3 or 5
  }

  squaresAround(p) {
    const { c, r } = this.state.cellAt(p.x, p.z);
    const k = Math.floor(this.brush / 2);
    const out = [];
    for (let dc = -k; dc <= k; dc++) {
      for (let dr = -k; dr <= k; dr++) {
        // round brush for the bigger sizes
        if (this.brush > 3 && Math.hypot(dc, dr) > k + 0.5) continue;
        out.push([c + dc, r + dr]);
      }
    }
    return out;
  }

  down(p, e) {
    if (!this.state.board.fog?.on) this.state.setFogEnabled(true);
    this.state.checkpoint();
    // Alt (or right-click-free touch users: the mode buttons) paints the opposite way
    this.painting = e.altKey ? this.mode !== 'hide' : this.mode === 'hide';
    this.state.paintFog(this.squaresAround(p), this.painting);
  }

  move(p) {
    if (this.painting === undefined) return;
    this.state.paintFog(this.squaresAround(p), this.painting);
  }

  up() {
    this.painting = undefined;
  }
}

// ---- measuring ----------------------------------------------------------------------

const DIAGONAL_RULES = {
  five: 'Diagonals 5 ft',
  alternate: 'Diagonals 5/10 ft',
  exact: 'Exact distance',
};
export { DIAGONAL_RULES };

export const SHAPES = {
  ruler: 'Ruler',
  circle: 'Circle (radius)',
  cone: 'Cone',
  square: 'Square',
};

const CONE_HALF_ANGLE = Math.atan(0.5); // cone as wide as it is long

export class MeasureTool {
  constructor({ state, board }) {
    this.state = state;
    this.board = board;
    this.shape = 'ruler';
    this.rule = 'five';
    this.feetPerSquare = 5;

    this.group = new THREE.Group();
    board.scene.add(this.group);

    const color = new THREE.Color('#ffd24a');
    this.cellMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false });
    this.lineMat = new THREE.MeshBasicMaterial({ color, depthWrite: false, transparent: true, opacity: 0.95 });

    const el = document.createElement('div');
    el.className = 'measure-label';
    this.label = new CSS2DObject(el);
    this.label.visible = false;
    this.group.add(this.label);
    this.cells = null;
  }

  // centre of the square under a point
  snap(p) {
    const { c, r } = this.state.cellAt(p.x, p.z);
    const { cols, rows } = this.state.board;
    return { c, r, x: c - cols / 2 + 0.5, z: r - rows / 2 + 0.5 };
  }

  gridDistance(dc, dr) {
    const a = Math.abs(dc);
    const b = Math.abs(dr);
    const fps = this.feetPerSquare;
    if (this.rule === 'alternate') return (Math.max(a, b) + Math.floor(Math.min(a, b) / 2)) * fps;
    if (this.rule === 'exact') return Math.round(Math.hypot(a, b) * fps);
    return Math.max(a, b) * fps;
  }

  down(p) {
    this.start = this.snap(p);
    this.update(p);
  }

  move(p) {
    if (this.start) this.update(p);
  }

  up() {
    // the measurement stays on the map until the next one, Esc, or a tool change
    this.start = null;
  }

  clear() {
    this.start = null;
    for (const o of [...this.group.children]) {
      if (o === this.label) continue;
      this.group.remove(o);
      o.geometry?.dispose();
    }
    this.label.visible = false;
  }

  update(p) {
    const a = this.start;
    const b = this.snap(p);
    this.clear();
    this.start = a;
    const dc = b.c - a.c;
    const dr = b.r - a.r;
    let squares = [];
    let text = '';
    let labelAt = new THREE.Vector3(b.x, 0, b.z);

    if (this.shape === 'ruler') {
      squares = lineSquares(a.c, a.r, b.c, b.r);
      text = `${this.gridDistance(dc, dr)} ft`;
      this.addSegment(a.x, a.z, b.x, b.z);
    } else if (this.shape === 'circle') {
      const radiusSq = Math.max(1, Math.round(Math.hypot(dc, dr)));
      squares = this.within(a, (c, r) => Math.hypot(c - a.c, r - a.r) <= radiusSq + 0.01);
      text = `${radiusSq * this.feetPerSquare} ft radius`;
      this.addRing(a.x, a.z, radiusSq + 0.5);
      this.addSegment(a.x, a.z, b.x, b.z);
    } else if (this.shape === 'cone') {
      const len = Math.max(1, Math.round(Math.hypot(dc, dr)));
      const ang = dc === 0 && dr === 0 ? 0 : Math.atan2(dr, dc);
      squares = this.within(a, (c, r) => {
        const vx = c - a.c;
        const vr = r - a.r;
        const d = Math.hypot(vx, vr);
        if (d === 0 || d > len + 0.01) return false;
        let diff = Math.atan2(vr, vx) - ang;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        return Math.abs(diff) <= CONE_HALF_ANGLE + 0.02;
      });
      text = `${len * this.feetPerSquare} ft cone`;
      const ex = Math.cos(ang) * len;
      const ez = Math.sin(ang) * len;
      const px = -Math.sin(ang) * len * 0.5;
      const pz = Math.cos(ang) * len * 0.5;
      this.addSegment(a.x, a.z, a.x + ex + px, a.z + ez + pz);
      this.addSegment(a.x, a.z, a.x + ex - px, a.z + ez - pz);
      this.addSegment(a.x + ex + px, a.z + ez + pz, a.x + ex - px, a.z + ez - pz);
    } else {
      const c0 = Math.min(a.c, b.c);
      const c1 = Math.max(a.c, b.c);
      const r0 = Math.min(a.r, b.r);
      const r1 = Math.max(a.r, b.r);
      for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) squares.push([c, r]);
      const w = (c1 - c0 + 1) * this.feetPerSquare;
      const h = (r1 - r0 + 1) * this.feetPerSquare;
      text = `${w} × ${h} ft`;
      const { cols, rows } = this.state.board;
      const x0 = c0 - cols / 2;
      const z0 = r0 - rows / 2;
      const x1 = c1 + 1 - cols / 2;
      const z1 = r1 + 1 - rows / 2;
      this.addSegment(x0, z0, x1, z0);
      this.addSegment(x1, z0, x1, z1);
      this.addSegment(x1, z1, x0, z1);
      this.addSegment(x0, z1, x0, z0);
      labelAt = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
    }

    this.addSquares(squares);
    this.label.element.textContent = text;
    this.label.position.copy(labelAt).setY(0.6);
    this.label.visible = true;
  }

  // board squares for which test(c, r) is true
  within(a, test) {
    const out = [];
    const { cols, rows } = this.state.board;
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) if (test(c, r)) out.push([c, r]);
    return out;
  }

  addSquares(squares) {
    const { cols, rows } = this.state.board;
    const inside = squares.filter(([c, r]) => c >= 0 && r >= 0 && c < cols && r < rows);
    if (!inside.length) return;
    const geo = new THREE.PlaneGeometry(0.94, 0.94);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.InstancedMesh(geo, this.cellMat, inside.length);
    const m = new THREE.Matrix4();
    inside.forEach(([c, r], i) => {
      m.makeTranslation(c - cols / 2 + 0.5, 0.022, r - rows / 2 + 0.5);
      mesh.setMatrixAt(i, m);
    });
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }

  addSegment(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-3) return;
    const geo = new THREE.BoxGeometry(0.06, 0.02, len);
    const m = new THREE.Mesh(geo, this.lineMat);
    m.position.set((x0 + x1) / 2, 0.035, (z0 + z1) / 2);
    m.rotation.y = Math.atan2(x1 - x0, z1 - z0);
    m.renderOrder = 3;
    this.group.add(m);
  }

  addRing(x, z, radius) {
    const geo = new THREE.RingGeometry(radius - 0.04, radius + 0.04, 64);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, this.lineMat);
    m.position.set(x, 0.035, z);
    m.renderOrder = 3;
    this.group.add(m);
  }
}

// Squares crossed by a straight line between two squares (Bresenham).
function lineSquares(c0, r0, c1, r1) {
  const out = [];
  let dc = Math.abs(c1 - c0);
  let dr = -Math.abs(r1 - r0);
  const sc = c0 < c1 ? 1 : -1;
  const sr = r0 < r1 ? 1 : -1;
  let err = dc + dr;
  let c = c0;
  let r = r0;
  for (;;) {
    out.push([c, r]);
    if (c === c1 && r === r1) break;
    const e2 = 2 * err;
    if (e2 >= dr) { err += dr; c += sc; }
    if (e2 <= dc) { err += dc; r += sr; }
  }
  return out;
}
