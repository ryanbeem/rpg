// Big 3D dice that tumble onto the table and land showing the rolled numbers.
// No physics engine: each die follows a bouncing path and its spin is wound
// down onto the orientation that shows its result, so it always lands right.

import * as THREE from 'three';

const DIE_SIZE = 2; // about two squares across: big enough to read on the TV
const DURATION = 1.7; // seconds from throw to rest
const STAY = 4.5; // seconds resting before fading out
const MAX_DICE = 12;

const COLORS = { 4: '#3f8f6a', 6: '#c4544a', 8: '#3f6fb0', 10: '#8a5cc4', 12: '#c07a2b', 20: '#d9a441', 100: '#8a5cc4' };

// ---- shapes ----------------------------------------------------------------------

// Pentagonal trapezohedron (d10): two apexes and two rings of five, with the
// ring height chosen so each kite-shaped face is flat.
function d10Geometry() {
  const h = 1;
  const pt = (a, y) => new THREE.Vector3(Math.cos(a), y, Math.sin(a));
  const step = (Math.PI * 2) / 5;
  const flatness = (b) => {
    const T = new THREE.Vector3(0, h, 0);
    const u0 = pt(0, b).sub(T); const l0 = pt(step / 2, -b).sub(T); const u1 = pt(step, b).sub(T);
    return u0.dot(l0.clone().cross(u1));
  };
  let lo = 0.01; let hi = 0.99;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (Math.sign(flatness(mid)) === Math.sign(flatness(lo))) lo = mid; else hi = mid; }
  const b = (lo + hi) / 2;
  const top = new THREE.Vector3(0, h, 0);
  const bottom = new THREE.Vector3(0, -h, 0);
  const up = [...Array(5)].map((_, k) => pt(k * step, b));
  const down = [...Array(5)].map((_, k) => pt(k * step + step / 2, -b));
  // upper kites: top, u_k, l_k, u_{k+1}; lower kites: bottom, l_k, u_{k+1}, l_{k+1}
  const tris = [];
  for (let k = 0; k < 5; k++) {
    const u0 = up[k]; const u1 = up[(k + 1) % 5]; const l0 = down[k]; const l1 = down[(k + 1) % 5];
    tris.push([top, u1, l0], [top, l0, u0]);
    tris.push([bottom, l0, u1], [bottom, u1, l1]);
  }
  const pos = [];
  for (const t of tris) {
    // make every triangle face outwards
    const n = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0]));
    const c = t[0].clone().add(t[1]).add(t[2]);
    const tri = n.dot(c) < 0 ? [t[0], t[2], t[1]] : t;
    for (const v of tri) pos.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function baseGeometry(sides) {
  switch (sides) {
    case 4: return new THREE.TetrahedronGeometry(0.75);
    case 6: return new THREE.BoxGeometry(0.9, 0.9, 0.9).toNonIndexed();
    case 8: return new THREE.OctahedronGeometry(0.7);
    case 10: return d10Geometry().scale(0.62, 0.62, 0.62);
    case 12: return new THREE.DodecahedronGeometry(0.66);
    default: return new THREE.IcosahedronGeometry(0.7);
  }
}

// Group a die's triangles into its faces (same outward normal), each with a
// centre and normal, in a fixed order.
function facesOf(geo) {
  const p = geo.getAttribute('position');
  const faces = [];
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    let f = faces.find((x) => x.normal.dot(n) > 0.999);
    if (!f) { f = { normal: n, sum: new THREE.Vector3(), count: 0 }; faces.push(f); }
    f.sum.add(a).add(b).add(c);
    f.count += 3;
  }
  for (const f of faces) f.center = f.sum.divideScalar(f.count);
  // a stable order: top to bottom, then around
  faces.sort((x, y) => (y.normal.y - x.normal.y) || (Math.atan2(x.normal.z, x.normal.x) - Math.atan2(y.normal.z, y.normal.x)));
  return faces;
}

const labelTextures = new Map();
function labelTexture(text) {
  if (labelTextures.has(text)) return labelTextures.get(text);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.font = `bold ${text.length > 2 ? 52 : 72}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 66);
  if (text === '6' || text === '9') g.fillRect(44, 104, 40, 7); // tell 6 from 9
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  labelTextures.set(text, t);
  return t;
}

const templates = new Map(); // kind -> { geo, faces }
function template(kind) {
  if (!templates.has(kind)) {
    const geo = baseGeometry(kind === 'd100' ? 10 : Number(kind.slice(1)));
    templates.set(kind, { geo, faces: facesOf(geo) });
  }
  return templates.get(kind);
}

// The text on each face of a die.
function faceLabels(kind, count) {
  if (kind === 'd100') return [...Array(count)].map((_, i) => `${i}0`.replace(/^00$/, '00'));
  if (kind === 'd10') return [...Array(count)].map((_, i) => String(i));
  return [...Array(count)].map((_, i) => String(i + 1));
}

// A d4 lands on a face and is read at the top point: each face carries three
// small numbers, one by each corner, the number of the face opposite that corner.
function addD4Labels(mesh, geo, faces, labels) {
  const p = geo.getAttribute('position');
  const verts = [];
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    if (!verts.some((w) => w.distanceTo(v) < 1e-4)) verts.push(v);
  }
  const onFace = (v, f) => Math.abs(v.clone().sub(f.center).dot(f.normal)) < 1e-4;
  const vertexValue = verts.map((v) => labels[faces.findIndex((f) => !onFace(v, f))]);
  for (const f of faces) {
    verts.forEach((v, vi) => {
      if (!onFace(v, f)) return;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.3, 0.3),
        new THREE.MeshBasicMaterial({ map: labelTexture(vertexValue[vi]), transparent: true, depthWrite: false }),
      );
      const toCorner = v.clone().sub(f.center);
      plane.position.copy(f.center).addScaledVector(toCorner, 0.55).addScaledVector(f.normal, 0.004);
      plane.up.copy(toCorner.normalize());
      plane.userData.text = vertexValue[vi];
      plane.userData.corner = true;
      plane.lookAt(plane.position.clone().add(f.normal));
      mesh.add(plane);
    });
  }
}

function buildDie(kind) {
  const { geo, faces } = template(kind);
  const sides = kind === 'd100' ? 100 : Number(kind.slice(1));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: COLORS[sides] || '#d9a441', roughness: 0.35, metalness: 0.1, flatShading: true, transparent: true }));
  mesh.castShadow = true;
  const labels = faceLabels(kind, faces.length);
  if (kind === 'd4') {
    addD4Labels(mesh, geo, faces, labels);
    mesh.scale.setScalar(DIE_SIZE / 1.2);
    return { mesh, faces, labels };
  }
  const size = kind === 'd6' ? 0.62 : kind === 'd12' ? 0.5 : 0.42;
  faces.forEach((f, i) => {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map: labelTexture(labels[i]), transparent: true, depthWrite: false }),
    );
    plane.position.copy(f.center).addScaledVector(f.normal, 0.004);
    plane.lookAt(plane.position.clone().add(f.normal));
    plane.userData.text = labels[i];
    mesh.add(plane);
  });
  mesh.scale.setScalar(DIE_SIZE / 1.2);
  return { mesh, faces, labels };
}

// ---- rolling ----------------------------------------------------------------------

export class Dice3D {
  constructor(board) {
    this.board = board;
    this.group = new THREE.Group();
    board.scene.add(this.group);
    this.active = [];
    board.frameHooks.add((dt) => this.update(dt));
  }

  // dice: [{ sides, value, dropped }] — the dice of one roll.
  // Returns the seconds until they come to rest.
  roll(dice) {
    this.clear();
    const shown = [];
    for (const d of dice) {
      if (shown.length >= MAX_DICE) break;
      if (d.sides === 100) {
        const tens = d.value === 100 ? 0 : Math.floor(d.value / 10);
        const units = d.value % 10;
        shown.push({ kind: 'd100', label: `${tens}0`.replace(/^00$/, '00'), dropped: d.dropped });
        shown.push({ kind: 'd10', label: String(units), dropped: d.dropped });
      } else if ([4, 6, 8, 10, 12, 20].includes(d.sides)) {
        shown.push({ kind: `d${d.sides}`, label: d.sides === 10 ? String(d.value % 10) : String(d.value), dropped: d.dropped });
      }
    }
    if (!shown.length) return 0;

    // Throw from the near side of the view towards where the camera looks.
    const b = this.board;
    const target = b.pov ? this.povTarget() : b.controls.target.clone();
    target.y = 0;
    const toward = target.clone().sub(b.camera.position).setY(0);
    if (toward.lengthSq() < 1e-6) toward.set(0, 0, -1);
    toward.normalize();
    const side = new THREE.Vector3(-toward.z, 0, toward.x);
    const spread = Math.min(shown.length, 6);

    shown.forEach((s, i) => {
      const die = buildDie(s.kind);
      const face = die.faces[Math.max(0, die.labels.indexOf(s.label))];
      // resting orientation: the result's face points up, turned at random
      // (a d4 shows its result at the top corner, so that face goes down)
      const rest = new THREE.Quaternion().setFromUnitVectors(face.normal, new THREE.Vector3(0, s.kind === 'd4' ? -1 : 1, 0));
      rest.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2));
      const row = Math.floor(i / 6);
      const col = (i % 6) - (spread - 1) / 2;
      const end = target.clone().addScaledVector(side, col * 2.4 + (Math.random() - 0.5) * 0.4).addScaledVector(toward, row * 2.4 + (Math.random() - 0.5) * 0.4);
      const start = end.clone().addScaledVector(toward, -9 - Math.random() * 2).addScaledVector(side, (Math.random() - 0.5) * 3);
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      die.mesh.position.copy(start);
      this.group.add(die.mesh);
      this.active.push({
        label: s.label,
        mesh: die.mesh, start, end, rest, axis,
        spins: 3 + Math.random() * 2,
        delay: i * 0.06,
        t: 0,
        settled: false,
        dropped: s.dropped,
      });
    });
    this.age = 0;
    return DURATION + shown.length * 0.06;
  }

  povTarget() {
    const dir = new THREE.Vector3();
    this.board.camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    return this.board.camera.position.clone().addScaledVector(dir, 4);
  }

  update(dt) {
    if (!this.active.length) return;
    this.age += dt;
    for (const d of this.active) {
      if (d.settled) continue;
      d.t += dt;
      const u = Math.max(0, Math.min(1, (d.t - d.delay) / DURATION));
      // slide in, slowing down
      const ease = 1 - (1 - u) ** 3;
      d.mesh.position.lerpVectors(d.start, d.end, ease);
      // three bounces, each lower
      const bounce = Math.abs(Math.sin(u * Math.PI * 3.2)) * (1 - u) ** 1.6 * 2.6;
      d.mesh.position.y = 0.45 * DIE_SIZE + bounce;
      // spin winds down onto the resting orientation
      const spin = new THREE.Quaternion().setFromAxisAngle(d.axis, (1 - ease) * d.spins * Math.PI * 2);
      d.mesh.quaternion.copy(d.rest).premultiply(spin);
      if (u >= 1) this.settle(d);
    }
    const fade = this.age - (DURATION + STAY);
    if (fade > 0) {
      const o = Math.max(0, 1 - fade / 0.6);
      for (const d of this.active) d.mesh.traverse((m) => { if (m.material) m.material.opacity = o * (d.dropped ? 0.45 : 1); });
      if (o === 0) this.clear();
    }
  }

  // Once at rest, sit the die flat on the table.
  settle(d) {
    if (d.settled) return;
    d.settled = true;
    d.mesh.quaternion.copy(d.rest);
    d.mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(d.mesh);
    d.mesh.position.y -= box.min.y - 0.01;
    d.end.y = d.mesh.position.y;
    if (d.dropped) d.mesh.traverse((m) => { if (m.material) m.material.opacity = 0.45; });
  }

  clear() {
    for (const d of this.active) {
      this.group.remove(d.mesh);
      d.mesh.material.dispose();
      d.mesh.traverse((m) => { if (m !== d.mesh && m.material) { m.geometry.dispose(); m.material.dispose(); } });
    }
    this.active = [];
  }
}

// The dice of a roll result (from dice.js), for Dice3D.roll().
export function diceOf(result) {
  const out = [];
  for (const p of result.parts) {
    if (!p.rolls) continue;
    p.rolls.forEach((v, j) => out.push({ sides: p.sides, value: v, dropped: !p.kept.has(j) }));
  }
  return out;
}

// Throw the dice (if any), then show the result card once they land.
export function showRoll(card, dice3d, html, dice = []) {
  clearTimeout(card.timer);
  card.hidden = true;
  const wait = dice.length ? dice3d.roll(dice) : 0;
  card.timer = setTimeout(() => {
    card.innerHTML = html;
    card.hidden = false;
    card.style.animation = 'none';
    void card.offsetWidth;
    card.style.animation = '';
    card.timer = setTimeout(() => { card.hidden = true; }, 4500);
  }, wait * 1000);
}
