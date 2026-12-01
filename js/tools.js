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
    const grid = this.state.grid;
    const { c, r } = grid.cellAt(p.x, p.z);
    // round brush for the bigger sizes (hex brushes are round anyway)
    return grid.cellsWithin(c, r, Math.floor(this.brush / 2), this.brush > 3);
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

  // centre of the cell under a point
  snap(p) {
    const grid = this.state.grid;
    const { c, r } = grid.cellAt(p.x, p.z);
    return { c, r, ...grid.center(c, r) };
  }

  // distance in feet between two cells
  gridDistance(a, b) {
    const fps = this.feetPerSquare;
    if (this.state.grid.kind === 'hex') {
      if (this.rule === 'exact') return Math.round(Math.hypot(a.x - b.x, a.z - b.z) * fps);
      return this.state.grid.distance(a, b) * fps;
    }
    const x = Math.abs(a.c - b.c);
    const y = Math.abs(a.r - b.r);
    if (this.rule === 'alternate') return (Math.max(x, y) + Math.floor(Math.min(x, y) / 2)) * fps;
    if (this.rule === 'exact') return Math.round(Math.hypot(x, y) * fps);
    return Math.max(x, y) * fps;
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
    const grid = this.state.grid;
    const hex = grid.kind === 'hex';
    let squares = [];
    let text = '';
    let labelAt = new THREE.Vector3(b.x, 0, b.z);

    if (this.shape === 'ruler') {
      squares = grid.line(a, b);
      text = `${this.gridDistance(a, b)} ft`;
      this.addSegment(a.x, a.z, b.x, b.z);
    } else if (this.shape === 'circle') {
      const radiusSq = Math.max(1, hex ? grid.distance(a, b) : Math.round(Math.hypot(b.c - a.c, b.r - a.r)));
      squares = hex
        ? grid.cellsWithin(a.c, a.r, radiusSq)
        : this.within(a, (c, r) => Math.hypot(c - a.c, r - a.r) <= radiusSq + 0.01);
      text = `${radiusSq * this.feetPerSquare} ft radius`;
      this.addRing(a.x, a.z, radiusSq + 0.5);
      this.addSegment(a.x, a.z, b.x, b.z);
    } else if (this.shape === 'cone') {
      // worked out on cell centres, so it suits squares and hexes alike
      const len = Math.max(1, hex ? grid.distance(a, b) : Math.round(Math.hypot(b.c - a.c, b.r - a.r)));
      const ang = b.x === a.x && b.z === a.z ? 0 : Math.atan2(b.z - a.z, b.x - a.x);
      squares = this.within(a, (c, r) => {
        const o = grid.center(c, r);
        const vx = o.x - a.x;
        const vz = o.z - a.z;
        const d = Math.hypot(vx, vz);
        if (d < 1e-6 || d > len + 0.01) return false;
        let diff = Math.atan2(vz, vx) - ang;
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
      const x0 = Math.min(a.x, b.x) - 0.5;
      const x1 = Math.max(a.x, b.x) + 0.5;
      const z0 = Math.min(a.z, b.z) - (hex ? 0.5 : 0.5);
      const z1 = Math.max(a.z, b.z) + 0.5;
      squares = this.within(a, (c, r) => {
        const o = grid.center(c, r);
        return o.x > x0 + 0.01 && o.x < x1 - 0.01 && o.z > z0 + 0.01 && o.z < z1 - 0.01;
      });
      const w = Math.round(x1 - x0) * this.feetPerSquare;
      const h = (hex ? Math.round(Math.abs(a.r - b.r) + 1) : Math.round(z1 - z0)) * this.feetPerSquare;
      text = `${w} × ${h} ft`;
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
    const grid = this.state.grid;
    const inside = squares.filter(([c, r]) => grid.inside(c, r));
    if (!inside.length) return;
    const shape = new THREE.Shape(grid.cellOutline(0.94).map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.InstancedMesh(geo, this.cellMat, inside.length);
    this.cellMat.side = THREE.DoubleSide;
    const m = new THREE.Matrix4();
    inside.forEach(([c, r], i) => {
      const o = grid.center(c, r);
      m.makeTranslation(o.x, 0.022, o.z);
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
