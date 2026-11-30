// Starter asset library. Every model is built from simple low-poly shapes in
// code, so the app needs no model files to get going. Imported packs and your
// own models (step 2) will register into the same ASSETS list.
//
// Conventions: 1 unit = one 5 ft grid square, models stand on y = 0,
// and the front of a model faces +Z (rotation 0).

import * as THREE from 'three';

const matCache = new Map();
function mat(color, extra) {
  const key = color + (extra ? JSON.stringify(extra) : '');
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({
      color, flatShading: true, roughness: 0.85, metalness: 0, ...extra,
    }));
  }
  return matCache.get(key);
}

function part(geo, color, p = {}, extra) {
  const m = new THREE.Mesh(geo, mat(color, extra));
  m.position.set(p.x || 0, p.y || 0, p.z || 0);
  m.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0);
  if (p.s !== undefined) {
    const s = Array.isArray(p.s) ? p.s : [p.s, p.s, p.s];
    m.scale.set(...s);
  }
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
const cone = (r, h, seg = 10) => new THREE.ConeGeometry(r, h, seg);
const ball = (r, detail = 1) => new THREE.IcosahedronGeometry(r, detail);
const rockGeo = (r) => new THREE.DodecahedronGeometry(r, 0);

function group(...children) {
  const g = new THREE.Group();
  children.flat().forEach((c) => c && g.add(c));
  return g;
}

// Triangular prism (roofs, tents): triangle in X/Y, extruded along Z.
function prism(width, height, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

// ---- creature parts ---------------------------------------------------------

// Round base with an arrow that shows which way the creature is facing.
function base(size, accent) {
  const r = size * 0.45;
  return group(
    part(cyl(r, r * 1.03, 0.08, 28), '#2a2522', { y: 0.04 }),
    part(cone(r * 0.24, r * 0.38, 3), accent, { y: 0.09, z: r * 0.74, rx: Math.PI / 2, s: [1, 1, 0.25] }),
  );
}

function humanoid({ skin = '#e0b48a', body, legs = '#4a3b2c', robe = false, eyes = '#1a1a1a' }) {
  const g = new THREE.Group();
  if (robe) {
    g.add(part(cyl(0.15, 0.3, 0.66, 10), body, { y: 0.41 }));
  } else {
    g.add(part(box(0.11, 0.34, 0.13), legs, { x: -0.08, y: 0.25 }));
    g.add(part(box(0.11, 0.34, 0.13), legs, { x: 0.08, y: 0.25 }));
    g.add(part(cyl(0.15, 0.17, 0.36, 8), body, { y: 0.58 }));
  }
  g.add(part(box(0.08, 0.32, 0.09), body, { x: -0.22, y: 0.56 }));
  g.add(part(box(0.08, 0.32, 0.09), body, { x: 0.22, y: 0.56 }));
  g.add(part(ball(0.13), skin, { y: 0.88 }));
  g.add(part(box(0.04, 0.04, 0.02), eyes, { x: -0.045, y: 0.9, z: 0.12 }));
  g.add(part(box(0.04, 0.04, 0.02), eyes, { x: 0.045, y: 0.9, z: 0.12 }));
  return g;
}

function scaled(obj, s) {
  obj.scale.setScalar(s);
  return obj;
}

const sword = (x = 0.24) => group(
  part(box(0.045, 0.5, 0.015), '#d6dbe0', { x, y: 0.72, z: 0.1 }, { metalness: 0.6, roughness: 0.3 }),
  part(box(0.16, 0.03, 0.04), '#8a6a2a', { x, y: 0.46, z: 0.1 }),
);

// ---- terrain ----------------------------------------------------------------

const pine = () => group(
  part(cyl(0.08, 0.1, 0.4, 6), '#5b3d23', { y: 0.2 }),
  part(cone(0.45, 0.7, 8), '#2f5d34', { y: 0.7 }),
  part(cone(0.36, 0.6, 8), '#356b3a', { y: 1.05 }),
  part(cone(0.26, 0.5, 8), '#3d7742', { y: 1.38 }),
);

const oak = () => group(
  part(cyl(0.15, 0.22, 0.9, 7), '#5b3d23', { y: 0.45 }),
  part(ball(0.62), '#4f7d32', { y: 1.45 }),
  part(ball(0.45), '#5a8a38', { x: 0.45, y: 1.25, z: 0.2 }),
  part(ball(0.45), '#476f2c', { x: -0.42, y: 1.3, z: -0.15 }),
  part(ball(0.4), '#5a8a38', { x: 0.05, y: 1.75, z: -0.35 }),
);

const bush = () => group(
  part(ball(0.3), '#4a7a33', { y: 0.25 }),
  part(ball(0.24), '#558a3a', { x: 0.22, y: 0.2, z: 0.1 }),
  part(ball(0.22), '#3f6c2c', { x: -0.2, y: 0.18, z: -0.08 }),
);

const rock = () => group(
  part(rockGeo(0.36), '#8a8780', { y: 0.16, s: [1, 0.6, 0.85], ry: 0.4 }),
  part(rockGeo(0.18), '#7b7871', { x: 0.28, y: 0.08, z: 0.18, s: [1, 0.7, 1] }),
);

const pond = () => {
  const water = part(cyl(0.92, 0.92, 0.03, 28), '#3d7ea6', { y: 0.02 }, { roughness: 0.15, metalness: 0.1 });
  water.castShadow = false;
  const stones = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    stones.push(part(rockGeo(0.12 + (i % 3) * 0.03), '#8a8780', { x: Math.cos(a) * 0.95, y: 0.05, z: Math.sin(a) * 0.95, s: [1, 0.6, 1] }));
  }
  return group(water, stones);
};

// ---- buildings ----------------------------------------------------------------

const cottage = () => group(
  part(box(2.4, 1.2, 2.0), '#d8c8a0', { y: 0.6 }),
  part(prism(2.7, 1.0, 2.3), '#8b3a2b', { y: 1.2 }),
  part(box(0.45, 0.75, 0.06), '#5b3d23', { y: 0.375, z: 1.01 }),
  part(box(0.4, 0.35, 0.05), '#38556b', { x: -0.75, y: 0.75, z: 1.01 }),
  part(box(0.4, 0.35, 0.05), '#38556b', { x: 0.75, y: 0.75, z: 1.01 }),
  part(box(0.3, 0.8, 0.3), '#7a746a', { x: 0.7, y: 1.9, z: -0.45 }),
);

const tower = () => group(
  part(cyl(0.82, 0.92, 2.6, 10), '#8f8b82', { y: 1.3 }),
  part(cone(1.02, 1.1, 10), '#44506a', { y: 3.15 }),
  part(box(0.4, 0.75, 0.08), '#5b3d23', { y: 0.375, z: 0.9 }),
  part(box(0.12, 0.35, 0.06), '#222', { y: 1.8, z: 0.84 }),
  part(box(0.12, 0.35, 0.06), '#222', { x: 0.84, y: 1.5, rz: 0, ry: Math.PI / 2 }),
);

const wall = () => group(
  part(box(1, 0.9, 0.3), '#8f8b82', { y: 0.45 }),
  part(box(1.0, 0.08, 0.36), '#7b7871', { y: 0.94 }),
);

const fence = () => group(
  part(box(0.08, 0.6, 0.08), '#7a5432', { x: -0.45, y: 0.3 }),
  part(box(0.08, 0.6, 0.08), '#7a5432', { x: 0.45, y: 0.3 }),
  part(box(1, 0.07, 0.04), '#8a6440', { y: 0.45 }),
  part(box(1, 0.07, 0.04), '#8a6440', { y: 0.22 }),
);

const tent = () => group(
  part(prism(1.8, 1.2, 1.8), '#cdbf9a', {}),
  part(prism(0.6, 0.8, 0.02), '#4a3b2c', { z: 0.91 }),
);

const well = () => group(
  part(cyl(0.4, 0.42, 0.45, 12), '#8f8b82', { y: 0.225 }),
  part(cyl(0.32, 0.32, 0.02, 12), '#1f3a4a', { y: 0.44 }),
  part(box(0.06, 0.9, 0.06), '#5b3d23', { x: -0.36, y: 0.6 }),
  part(box(0.06, 0.9, 0.06), '#5b3d23', { x: 0.36, y: 0.6 }),
  part(prism(1.0, 0.35, 0.6), '#8b3a2b', { y: 1.05, ry: Math.PI / 2 }),
);

// ---- props ------------------------------------------------------------------

const barrel = () => group(
  part(cyl(0.24, 0.24, 0.55, 12), '#8a5d34', { y: 0.275 }),
  part(cyl(0.25, 0.25, 0.04, 12), '#3a332c', { y: 0.12 }),
  part(cyl(0.25, 0.25, 0.04, 12), '#3a332c', { y: 0.43 }),
);

const crate = () => group(
  part(box(0.55, 0.55, 0.55), '#a07845', { y: 0.275 }),
  part(box(0.57, 0.06, 0.57), '#7a5432', { y: 0.5 }),
  part(box(0.57, 0.06, 0.57), '#7a5432', { y: 0.05 }),
);

const chest = () => group(
  part(box(0.5, 0.28, 0.32), '#7a4a26', { y: 0.14 }),
  part(cyl(0.16, 0.16, 0.5, 10), '#8a5a2e', { y: 0.28, rz: Math.PI / 2, s: [1, 1, 1] }),
  part(box(0.08, 0.1, 0.03), '#d4b04a', { y: 0.27, z: 0.17 }, { metalness: 0.6, roughness: 0.4 }),
);

const campfire = () => {
  const stones = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    stones.push(part(rockGeo(0.09), '#777', { x: Math.cos(a) * 0.3, y: 0.05, z: Math.sin(a) * 0.3 }));
  }
  const light = new THREE.PointLight('#ff9a3c', 1.5, 4, 1.5);
  light.position.y = 0.5;
  return group(
    stones,
    part(cyl(0.04, 0.04, 0.45, 6), '#4a3220', { y: 0.08, rz: Math.PI / 2, ry: 0.5 }),
    part(cyl(0.04, 0.04, 0.45, 6), '#4a3220', { y: 0.1, rz: Math.PI / 2, ry: -0.6 }),
    part(cone(0.16, 0.42, 6), '#ff8a1c', { y: 0.3 }, { emissive: '#ff6a00', emissiveIntensity: 1.2 }),
    part(cone(0.09, 0.3, 6), '#ffd24a', { y: 0.3, x: 0.05 }, { emissive: '#ffb400', emissiveIntensity: 1.2 }),
    light,
  );
};

const wagon = () => {
  const wheels = [];
  for (const x of [-0.52, 0.52]) {
    for (const z of [-0.55, 0.5]) {
      wheels.push(part(cyl(0.3, 0.3, 0.06, 12), '#4a3220', { x, y: 0.3, z, rz: Math.PI / 2 }));
    }
  }
  return group(
    wheels,
    part(box(0.95, 0.12, 1.6), '#8a6440', { y: 0.55 }),
    part(box(0.05, 0.3, 1.6), '#7a5432', { x: -0.45, y: 0.76 }),
    part(box(0.05, 0.3, 1.6), '#7a5432', { x: 0.45, y: 0.76 }),
    part(box(0.95, 0.3, 0.05), '#7a5432', { y: 0.76, z: -0.78 }),
    part(box(0.06, 0.06, 0.6), '#5b3d23', { y: 0.45, z: 1.05 }),
    // canvas cover: the upper half of a cylinder lying along the wagon
    part(new THREE.CylinderGeometry(0.46, 0.46, 1.3, 10, 1, false, Math.PI / 2, Math.PI), '#e8e0c8',
      { y: 0.62, z: -0.1, rx: Math.PI / 2 }, { side: THREE.DoubleSide }),
  );
};

// ---- heroes -----------------------------------------------------------------

const fighter = () => group(
  humanoid({ body: '#9aa3ad', legs: '#4a4f57' }),
  part(cyl(0.14, 0.14, 0.1, 10), '#7d858f', { y: 0.97 }, { metalness: 0.5, roughness: 0.4 }),
  part(box(0.34, 0.5, 0.03), '#9b2c2c', { y: 0.52, z: -0.15 }),
  sword(0.24),
  part(cyl(0.17, 0.17, 0.04, 12), '#6b3a1f', { x: -0.28, y: 0.56, z: 0.06, rz: Math.PI / 2 }),
);

const wizard = () => group(
  humanoid({ body: '#3b4fa0', robe: true }),
  part(cyl(0.24, 0.24, 0.02, 14), '#2c3a78', { y: 0.97 }),
  part(cone(0.16, 0.38, 10), '#2c3a78', { y: 1.17 }),
  part(cone(0.08, 0.2, 6), '#eeeeee', { y: 0.76, z: 0.1, rx: Math.PI }),
  part(cyl(0.025, 0.025, 1.1, 6), '#6b4a2a', { x: 0.26, y: 0.6, z: 0.08 }),
  part(ball(0.06), '#7fe3ff', { x: 0.26, y: 1.18, z: 0.08 }, { emissive: '#3fb8ff', emissiveIntensity: 0.8 }),
);

const rogue = () => group(
  humanoid({ body: '#2e3b2e', legs: '#262626' }),
  part(ball(0.15), '#24301f', { y: 0.9, z: -0.035 }),
  part(box(0.03, 0.2, 0.01), '#d6dbe0', { x: 0.24, y: 0.42, z: 0.12, rx: 0.4 }),
  part(box(0.03, 0.2, 0.01), '#d6dbe0', { x: -0.24, y: 0.42, z: 0.12, rx: 0.4 }),
);

const cleric = () => group(
  humanoid({ body: '#e8e4d8', robe: true }),
  part(cyl(0.31, 0.31, 0.05, 10), '#c9a23a', { y: 0.1 }),
  part(cyl(0.07, 0.07, 0.02, 10), '#e1b93f', { y: 0.62, z: 0.17, rx: Math.PI / 2 }, { metalness: 0.6, roughness: 0.3 }),
  part(cyl(0.02, 0.02, 0.4, 6), '#6b4a2a', { x: 0.25, y: 0.55, z: 0.1 }),
  part(ball(0.07, 0), '#9aa3ad', { x: 0.25, y: 0.76, z: 0.1 }),
);

const ranger = () => {
  const bow = part(new THREE.TorusGeometry(0.3, 0.015, 4, 14, Math.PI), '#6b4a2a', { x: -0.28, y: 0.58, z: 0.08, rz: -Math.PI / 2 });
  return group(
    humanoid({ body: '#4f6b35', legs: '#4a3b2c' }),
    part(ball(0.14), '#3c5428', { y: 0.92, z: -0.03, s: [1, 0.8, 1] }),
    bow,
    part(cyl(0.06, 0.06, 0.4, 8), '#6b4a2a', { x: 0.08, y: 0.7, z: -0.17, rz: 0.3 }),
  );
};

// ---- monsters ---------------------------------------------------------------

const goblin = () => scaled(group(
  humanoid({ skin: '#6b8e3a', body: '#6b4f2a', legs: '#4a3b2c', eyes: '#ffdd33' }),
  part(cone(0.05, 0.18, 4), '#6b8e3a', { x: -0.15, y: 0.92, rz: Math.PI / 2 }),
  part(cone(0.05, 0.18, 4), '#6b8e3a', { x: 0.15, y: 0.92, rz: -Math.PI / 2 }),
  part(box(0.03, 0.28, 0.02), '#9a9a9a', { x: 0.24, y: 0.5, z: 0.1 }),
), 0.75);

const orc = () => scaled(group(
  humanoid({ skin: '#5d7a4a', body: '#3d3a35', legs: '#2c2a26', eyes: '#cc2222' }),
  part(cone(0.02, 0.06, 4), '#f0ead8', { x: -0.05, y: 0.83, z: 0.12 }),
  part(cone(0.02, 0.06, 4), '#f0ead8', { x: 0.05, y: 0.83, z: 0.12 }),
  part(cyl(0.02, 0.02, 0.6, 6), '#5b3d23', { x: 0.24, y: 0.6, z: 0.1 }),
  part(box(0.04, 0.2, 0.18), '#9aa3ad', { x: 0.24, y: 0.82, z: 0.17 }, { metalness: 0.5 }),
), 1.1);

const skeleton = () => group(
  humanoid({ skin: '#e8e2cc', body: '#d8d2bc', legs: '#d8d2bc', eyes: '#ff3b1a' }),
  sword(0.24),
);

const ogre = () => scaled(group(
  humanoid({ skin: '#a08055', body: '#5a4632', legs: '#3f3122', eyes: '#111' }),
  part(cyl(0.05, 0.09, 0.6, 7), '#5b3d23', { x: 0.25, y: 0.55, z: 0.18, rx: 0.5 }),
), 1.7);

const dragon = () => {
  const red = '#a3302a';
  const dark = '#6e1f1b';
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.lineTo(1.5, 0.5);
  wingShape.lineTo(1.3, -0.4);
  wingShape.lineTo(0.7, -0.6);
  wingShape.closePath();
  const wingGeo = new THREE.ShapeGeometry(wingShape);
  const wingMat = { side: THREE.DoubleSide };
  const legs = [];
  for (const x of [-0.4, 0.4]) {
    for (const z of [-0.5, 0.5]) legs.push(part(cyl(0.12, 0.1, 0.6, 7), dark, { x, y: 0.38, z }));
  }
  return group(
    legs,
    part(ball(0.62), red, { y: 0.95, s: [0.9, 0.75, 1.5] }),
    part(cyl(0.16, 0.24, 0.9, 8), red, { y: 1.45, z: 0.95, rx: 0.7 }),
    part(box(0.36, 0.3, 0.6), red, { y: 1.85, z: 1.35 }),
    part(box(0.3, 0.1, 0.4), dark, { y: 1.66, z: 1.45 }),
    part(cone(0.05, 0.3, 5), '#e8e0c8', { x: -0.12, y: 2.08, z: 1.15, rx: -0.6 }),
    part(cone(0.05, 0.3, 5), '#e8e0c8', { x: 0.12, y: 2.08, z: 1.15, rx: -0.6 }),
    part(box(0.06, 0.06, 0.02), '#ffd24a', { x: -0.12, y: 1.92, z: 1.66 }, { emissive: '#ffb400', emissiveIntensity: 1 }),
    part(box(0.06, 0.06, 0.02), '#ffd24a', { x: 0.12, y: 1.92, z: 1.66 }, { emissive: '#ffb400', emissiveIntensity: 1 }),
    part(cone(0.3, 1.4, 7), red, { y: 0.8, z: -1.5, rx: -Math.PI / 2 - 0.15 }),
    new THREE.Mesh(wingGeo, mat(dark, wingMat)).translateX(0.3).translateY(1.25).rotateZ(0.35).rotateX(-0.25),
    (() => { const w = new THREE.Mesh(wingGeo, mat(dark, wingMat)); w.scale.x = -1; w.position.set(-0.3, 1.25, 0); w.rotation.set(-0.25, 0, -0.35); return w; })(),
  );
};

// ---- animals ----------------------------------------------------------------

const horse = () => {
  const brown = '#7a4f2c';
  const legs = [];
  for (const x of [-0.17, 0.17]) {
    for (const z of [-0.5, 0.5]) legs.push(part(box(0.12, 0.8, 0.12), '#5a3a20', { x, y: 0.48, z }));
  }
  return group(
    legs,
    part(box(0.5, 0.55, 1.35), brown, { y: 1.1 }),
    part(box(0.3, 0.7, 0.3), brown, { y: 1.55, z: 0.68, rx: 0.55 }),
    part(box(0.24, 0.26, 0.55), brown, { y: 1.85, z: 0.95 }),
    part(box(0.08, 0.6, 0.12), '#2a1c10', { y: 1.65, z: 0.55, rx: 0.55 }),
    part(box(0.1, 0.5, 0.1), '#2a1c10', { y: 0.95, z: -0.72, rx: -0.3 }),
    part(box(0.55, 0.08, 0.45), '#5b2d1f', { y: 1.4, z: 0.05 }),
  );
};

const wolf = () => {
  const grey = '#7c7b78';
  const legs = [];
  for (const x of [-0.08, 0.08]) {
    for (const z of [-0.2, 0.2]) legs.push(part(box(0.07, 0.3, 0.07), '#5f5e5b', { x, y: 0.23, z }));
  }
  return group(
    legs,
    part(box(0.24, 0.24, 0.6), grey, { y: 0.48 }),
    part(box(0.2, 0.2, 0.22), grey, { y: 0.62, z: 0.36 }),
    part(box(0.1, 0.09, 0.14), '#5f5e5b', { y: 0.57, z: 0.52 }),
    part(cone(0.04, 0.1, 4), grey, { x: -0.06, y: 0.76, z: 0.33 }),
    part(cone(0.04, 0.1, 4), grey, { x: 0.06, y: 0.76, z: 0.33 }),
    part(box(0.06, 0.06, 0.32), grey, { y: 0.5, z: -0.42, rx: -0.4 }),
  );
};

// ---- registry ---------------------------------------------------------------

// creature: true adds a round base with a facing arrow in `accent` colour.
export const ASSETS = [
  { id: 'hero-fighter', name: 'Fighter', category: 'Heroes', size: 1, creature: true, accent: '#d94b4b', build: fighter },
  { id: 'hero-wizard', name: 'Wizard', category: 'Heroes', size: 1, creature: true, accent: '#4b7bd9', build: wizard },
  { id: 'hero-rogue', name: 'Rogue', category: 'Heroes', size: 1, creature: true, accent: '#4bd98a', build: rogue },
  { id: 'hero-cleric', name: 'Cleric', category: 'Heroes', size: 1, creature: true, accent: '#e8c84a', build: cleric },
  { id: 'hero-ranger', name: 'Ranger', category: 'Heroes', size: 1, creature: true, accent: '#9bd94b', build: ranger },

  { id: 'mon-goblin', name: 'Goblin', category: 'Monsters', size: 1, creature: true, accent: '#bbbbbb', build: goblin },
  { id: 'mon-orc', name: 'Orc', category: 'Monsters', size: 1, creature: true, accent: '#bbbbbb', build: orc },
  { id: 'mon-skeleton', name: 'Skeleton', category: 'Monsters', size: 1, creature: true, accent: '#bbbbbb', build: skeleton },
  { id: 'mon-ogre', name: 'Ogre', category: 'Monsters', size: 2, creature: true, accent: '#bbbbbb', build: ogre },
  { id: 'mon-dragon', name: 'Dragon', category: 'Monsters', size: 3, creature: true, accent: '#bbbbbb', build: dragon },

  { id: 'ani-horse', name: 'Horse', category: 'Animals', size: 2, creature: true, accent: '#c8a070', build: horse },
  { id: 'ani-wolf', name: 'Wolf', category: 'Animals', size: 1, creature: true, accent: '#c8a070', build: wolf },

  { id: 'bld-cottage', name: 'Cottage', category: 'Buildings', size: 3, build: cottage },
  { id: 'bld-tower', name: 'Tower', category: 'Buildings', size: 2, build: tower },
  { id: 'bld-tent', name: 'Tent', category: 'Buildings', size: 2, build: tent },
  { id: 'bld-well', name: 'Well', category: 'Buildings', size: 1, build: well },
  { id: 'bld-wall', name: 'Stone wall', category: 'Buildings', size: 1, solid: true, build: wall },
  { id: 'bld-fence', name: 'Fence', category: 'Buildings', size: 1, build: fence },

  { id: 'ter-pine', name: 'Pine tree', category: 'Terrain', size: 1, build: pine },
  { id: 'ter-oak', name: 'Oak tree', category: 'Terrain', size: 2, build: oak },
  { id: 'ter-bush', name: 'Bush', category: 'Terrain', size: 1, build: bush },
  { id: 'ter-rock', name: 'Rocks', category: 'Terrain', size: 1, solid: true, build: rock },
  { id: 'ter-pond', name: 'Pond', category: 'Terrain', size: 2, build: pond },

  { id: 'prop-campfire', name: 'Campfire', category: 'Props', size: 1, build: campfire },
  { id: 'prop-wagon', name: 'Wagon', category: 'Props', size: 2, build: wagon },
  { id: 'prop-barrel', name: 'Barrel', category: 'Props', size: 1, solid: true, build: barrel },
  { id: 'prop-crate', name: 'Crate', category: 'Props', size: 1, solid: true, build: crate },
  { id: 'prop-chest', name: 'Treasure chest', category: 'Props', size: 1, solid: true, build: chest },
];

export const BUILTIN_CATEGORIES = ['Heroes', 'Monsters', 'Animals', 'Buildings', 'Terrain', 'Props'];
export const CREATURE_CATEGORIES = new Set(['Heroes', 'Monsters', 'Animals']);
for (const a of ASSETS) a.builtin = true;

// ---- registry -----------------------------------------------------------------
// Built-in assets plus anything imported (see library.js). Imported assets are
// added and removed at runtime, so read the list through these functions.

const registry = new Map(ASSETS.map((a) => [a.id, a]));

export function allAssets() {
  return [...registry.values()];
}

export function registerAsset(def) {
  registry.set(def.id, def);
}

export function unregisterAsset(id) {
  registry.delete(id);
}

// Categories in display order: the built-in ones first, then imported ones A-Z.
export function categories() {
  const extra = new Set();
  for (const a of registry.values()) if (!BUILTIN_CATEGORIES.includes(a.category)) extra.add(a.category);
  return [...BUILTIN_CATEGORIES, ...[...extra].sort((a, b) => a.localeCompare(b))];
}

// Does this asset stand on a round base with a facing arrow?
export function isCreature(asset) {
  return !!asset.creature;
}

// Placeholder used when a scene names an asset this library does not have.
const missing = { id: 'missing', name: 'Missing asset', category: 'Props', size: 1, build: () => group(part(box(0.6, 0.6, 0.6), '#ff00ff', { y: 0.3 })) };

export function hasAsset(id) {
  return registry.has(id);
}

export function getAsset(id) {
  return registry.get(id) || missing;
}

export function buildAsset(id) {
  const asset = getAsset(id);
  const g = new THREE.Group();
  g.add(asset.build());
  if (asset.creature) g.add(base(asset.size, asset.accent || '#d9a441'));
  return g;
}
