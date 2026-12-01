// The 3D table: renderer, camera, lights, the gridded mat, and the 3D objects
// for every piece in the TableState.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { BOARD_THEMES } from './state.js';
import { buildAsset, getAsset } from './assets.js';
import { STAYS_DOWN } from './library.js';

const DEG = Math.PI / 180;

export class Board {
  constructor(container, state) {
    this.container = container;
    this.state = state;
    this.showNames = true;
    this.showGrid = true;
    this.objects = new Map(); // piece id -> Object3D

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const labels = new CSS2DRenderer();
    labels.domElement.className = 'label-layer';
    container.appendChild(labels.domElement);
    this.labelRenderer = labels;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#15181d');
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.screenSpacePanning = false;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 3;
    controls.maxDistance = 80;
    controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.controls = controls;

    scene.add(new THREE.HemisphereLight('#dfe8ff', '#4a3f30', 1.4));
    const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    scene.add(sun, sun.target);
    this.sun = sun;

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: '#2f3a28', roughness: 1 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.02;
    this.ground.receiveShadow = true;
    scene.add(this.ground);

    this.mat = new THREE.Group();
    scene.add(this.mat);
    this.pieceGroup = new THREE.Group();
    scene.add(this.pieceGroup);

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.58, 40),
      new THREE.MeshBasicMaterial({ color: '#ffd24a', transparent: true, opacity: 0.95, depthWrite: false }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.02;
    this.selectionRing.visible = false;
    scene.add(this.selectionRing);

    this.buildMat();
    this.view3D();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();

    state.addEventListener('add', (e) => this.addPiece(e.detail.piece));
    state.addEventListener('update', (e) => this.updatePiece(e.detail.piece));
    state.addEventListener('remove', (e) => this.removePiece(e.detail.piece.id));
    state.addEventListener('reset', () => this.rebuild());
    state.addEventListener('board', () => { this.buildMat(); this.syncAll(); });
    state.addEventListener('fog', () => this.updateFog());

    this.clock = new THREE.Clock();
    this.mixers = new Set();
    this.frameHooks = new Set(); // called every frame with the seconds since the last
    renderer.setAnimationLoop(() => this.render());
  }

  // ---- the mat --------------------------------------------------------------

  buildMat() {
    const { theme } = this.state.board;
    const grid = this.state.grid;
    const cols = grid.width; // the mat's size in world units (hex boards are a little wider)
    const rows = grid.height;
    const t = BOARD_THEMES[theme] || BOARD_THEMES.grass;
    this.mat.clear();

    const bgTexture = this.state.board.background && this.backgroundTexture?.(this.state.board.background);
    const surface = new THREE.Mesh(
      new THREE.PlaneGeometry(cols, rows),
      new THREE.MeshStandardMaterial(bgTexture
        ? { color: '#ffffff', map: bgTexture, roughness: 0.95 }
        : { color: t.surface, roughness: 0.95 }),
    );
    surface.rotation.x = -Math.PI / 2;
    surface.receiveShadow = true;
    this.mat.add(surface);
    // Some software renderers leave a hairline gap along the plane's diagonal;
    // a matching plane just underneath hides it.
    const under = new THREE.Mesh(new THREE.PlaneGeometry(cols, rows), new THREE.MeshBasicMaterial({ color: t.surface, side: THREE.DoubleSide }));
    under.rotation.set(-Math.PI / 2, 0, 0);
    under.scale.x = -1;
    under.position.y = -0.004;
    this.mat.add(under);

    const pts = grid.lines();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const light = new THREE.Color(t.surface).getHSL({}).l > 0.6;
    this.grid = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: '#000000', transparent: true, opacity: light ? 0.22 : 0.32,
    }));
    this.grid.position.y = 0.005;
    this.grid.visible = this.showGrid;
    this.mat.add(this.grid);

    // raised border so the mat reads as a table
    const border = new THREE.Mesh(
      new THREE.BoxGeometry(cols + 0.4, 0.1, rows + 0.4),
      new THREE.MeshStandardMaterial({ color: '#3b2a1c', roughness: 0.8 }),
    );
    border.position.y = -0.06;
    border.receiveShadow = true;
    this.mat.add(border);

    this.ground.material.color.set(t.ground);
    this.buildFog();

    const span = Math.max(cols, rows);
    this.sun.position.set(span * 0.35, span * 0.9, span * 0.55);
    const sc = this.sun.shadow.camera;
    sc.left = -span * 0.8; sc.right = span * 0.8; sc.top = span * 0.8; sc.bottom = -span * 0.8;
    sc.near = 1; sc.far = span * 3;
    sc.updateProjectionMatrix();
  }

  // ---- fog of war ------------------------------------------------------------
  // One texel per square; the GM sees fog as a dark tint, players (TV mode)
  // see it solid and pieces under it are not drawn.

  buildFog() {
    const { cols, rows } = this.state.board;
    const grid = this.state.grid;
    if (this.fogMesh) {
      this.scene.remove(this.fogMesh);
      this.fogMesh.geometry.dispose();
      this.fogMesh.material.alphaMap?.dispose();
      this.fogMesh.material.dispose();
    }
    let m;
    if (grid.kind === 'hex') {
      // one hexagon per cell; revealed ones are shrunk to nothing
      const shape = new THREE.Shape(grid.cellOutline(1.002).map(([x, z]) => new THREE.Vector2(x, z)));
      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(Math.PI / 2);
      m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#07080a', transparent: true, depthWrite: false, side: THREE.DoubleSide }), cols * rows);
      m.frustumCulled = false;
      this.fogData = null;
    } else {
      const data = new Uint8Array(cols * rows * 4);
      const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      m = new THREE.Mesh(
        new THREE.PlaneGeometry(cols, rows),
        new THREE.MeshBasicMaterial({ color: '#07080a', alphaMap: tex, transparent: true, depthWrite: false }),
      );
      m.rotation.x = -Math.PI / 2;
      this.fogData = data;
    }
    m.position.y = 0.016;
    m.renderOrder = 1;
    this.fogMesh = m;
    this.scene.add(m);
    this.updateFog();
  }

  updateFog() {
    if (!this.fogMesh) return;
    const { cols, rows, fog } = this.state.board;
    const on = !!fog?.on;
    this.fogMesh.visible = on;
    if (on) {
      if (this.fogMesh.isInstancedMesh) {
        const grid = this.state.grid;
        const mtx = new THREE.Matrix4();
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const i = r * cols + c;
            const { x, z } = grid.center(c, r);
            mtx.makeTranslation(x, 0, z);
            if (fog.cells[i] !== '1') mtx.scale(new THREE.Vector3(0, 0, 0));
            this.fogMesh.setMatrixAt(i, mtx);
          }
        }
        this.fogMesh.instanceMatrix.needsUpdate = true;
      } else {
        const d = this.fogData;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            // texture row 0 is the bottom of the plane (the last board row)
            const i = ((rows - 1 - r) * cols + c) * 4;
            const v = fog.cells[r * cols + c] === '1' ? 255 : 0;
            d[i] = d[i + 1] = d[i + 2] = d[i + 3] = v;
          }
        }
        this.fogMesh.material.alphaMap.needsUpdate = true;
      }
      this.fogMesh.material.opacity = this.playerView ? 1 : 0.55;
    }
    this.syncAll();
  }

  setGridVisible(on) {
    this.showGrid = on;
    if (this.grid) this.grid.visible = on;
  }

  // Player view hides GM-only pieces and the selection ring.
  setPlayerView(on) {
    this.playerView = on;
    this.selectionRing.material.visible = !on;
    this.updateFog();
  }

  setNamesVisible(on) {
    this.showNames = on;
    this.syncAll();
  }

  // ---- camera ---------------------------------------------------------------

  view3D() {
    const span = Math.max(this.state.grid.width, this.state.grid.height);
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(0, span * 0.75, span * 0.85);
    this.controls.update();
  }

  viewTop() {
    const span = Math.max(this.state.grid.width, this.state.grid.height * 1.4);
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(0, span * 1.25, 0.01);
    this.controls.update();
  }

  focus(x, z) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    this.controls.target.set(x, 0, z);
    this.camera.position.set(x, 0, z).add(offset);
    this.controls.update();
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---- piece's-eye view -------------------------------------------------------
  // Look out from a piece: eye height of its model, facing where it faces.
  // look = { yaw, pitch } in degrees on top of its facing (drag to look around).

  setPov(pieceId) {
    if (this.pov?.id === pieceId) return;
    const prev = this.pov && this.objects.get(this.pov.id);
    if (prev) prev.userData.model.visible = true;
    if (pieceId) {
      if (!this.pov) this.savedCam = { pos: this.camera.position.clone(), target: this.controls.target.clone(), fov: this.camera.fov };
      this.pov = { id: pieceId, yaw: 0, pitch: -8 };
      this.controls.enabled = false;
      this.camera.fov = 70;
    } else {
      this.pov = null;
      this.controls.enabled = true;
      if (this.savedCam) {
        this.camera.position.copy(this.savedCam.pos);
        this.controls.target.copy(this.savedCam.target);
        this.camera.fov = this.savedCam.fov;
      }
    }
    this.camera.updateProjectionMatrix();
  }

  lookAround(dYaw, dPitch) {
    if (!this.pov) return;
    this.pov.yaw = ((this.pov.yaw + dYaw + 540) % 360) - 180;
    this.pov.pitch = Math.max(-60, Math.min(45, this.pov.pitch + dPitch));
  }

  placePovCamera() {
    const root = this.objects.get(this.pov.id);
    const piece = this.state.get(this.pov.id);
    if (!root || !piece) return;
    root.userData.model.visible = false; // don't look out from inside your own head
    root.userData.label.visible = false;
    const eye = Math.max(0.5, this.modelHeight(root) * 0.85);
    const yaw = ((piece.rot || 0) + this.pov.yaw) * DEG;
    const pitch = this.pov.pitch * DEG;
    this.camera.position.set(piece.x, (piece.y || 0) + eye, piece.z);
    this.camera.lookAt(
      piece.x + Math.sin(yaw) * Math.cos(pitch),
      (piece.y || 0) + eye + Math.sin(pitch),
      piece.z + Math.cos(yaw) * Math.cos(pitch),
    );
  }

  render() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    for (const m of this.mixers) m.update(dt);
    for (const f of this.frameHooks) f(dt);
    if (this.pov) this.placePovCamera();
    else this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }

  // ---- pieces ---------------------------------------------------------------

  addPiece(piece) {
    const root = new THREE.Group();
    root.userData.pieceId = piece.id;
    const model = buildAsset(piece.assetId);
    model.userData.pieceId = piece.id;
    root.add(model);
    root.userData.model = model;
    model.traverse((o) => {
      if (o.userData.anim && !root.userData.anim) {
        root.userData.anim = o.userData.anim;
        const mixer = new THREE.AnimationMixer(o.userData.anim.root);
        mixer.addEventListener('finished', (e) => this.cueFinished(root, e.action));
        root.userData.mixer = mixer;
        this.mixers.add(mixer);
      }
    });

    const el = document.createElement('div');
    el.className = 'piece-label';
    const label = new CSS2DObject(el);
    root.add(label);
    root.userData.label = label;

    this.pieceGroup.add(root);
    this.objects.set(piece.id, root);
    this.updatePiece(piece);
  }

  updatePiece(piece) {
    const root = this.objects.get(piece.id);
    if (!root) return;
    const asset = getAsset(piece.assetId);
    const scale = piece.size / asset.size;
    root.position.set(piece.x, piece.y || 0, piece.z);
    root.rotation.y = (piece.rot || 0) * DEG;
    root.userData.model.scale.setScalar(scale);

    const label = root.userData.label;
    const isCreature = !!asset.creature;
    label.element.textContent = piece.name;
    label.element.classList.toggle('hidden-piece', !!piece.hidden);
    label.position.set(0, (asset.labelHeight || this.modelHeight(root)) + 0.25, 0);

    this.setOpacity(root, piece.hidden ? 0.4 : 1);
    // On the players' screen (TV mode) hidden pieces are not drawn at all.
    root.visible = !((piece.hidden || this.state.pieceFogged(piece)) && this.playerView);
    // labels are drawn separately, so they need hiding too
    label.visible = root.visible && this.showNames && isCreature;
    this.applyAnim(root, piece);
    if (this.pov?.id === piece.id) root.userData.model.visible = false;
    if (this.selectedId === piece.id) this.placeRing(piece);
  }

  // ---- animation ------------------------------------------------------------

  // The looping animation a piece should show.
  loopClip(root, piece) {
    const anim = root.userData.anim;
    if (!anim) return '';
    const want = piece.anim == null ? anim.idle : piece.anim;
    return anim.clips.some((c) => c.name === want) ? want : '';
  }

  applyAnim(root, piece) {
    if (!root.userData.mixer || root.userData.cueing) return;
    const want = this.loopClip(root, piece);
    if (root.userData.playing === want) return;
    this.playClip(root, want, true);
  }

  playClip(root, name, loop, fade = 0.25) {
    const { mixer, anim } = root.userData;
    const prev = root.userData.action;
    const clip = anim.clips.find((c) => c.name === name);
    root.userData.playing = name;
    if (!clip) {
      root.userData.action = null;
      if (prev) prev.fadeOut(fade);
      else this.stillPose(root);
      // once faded out, rest in the model's own pose
      setTimeout(() => { if (!root.userData.action) { mixer.stopAllAction(); this.stillPose(root); } }, fade * 1000 + 50);
      return;
    }
    const action = mixer.clipAction(clip);
    action.reset();
    action.enabled = true;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    if (prev && prev !== action) action.crossFadeFrom(prev, fade, false);
    action.play();
    root.userData.action = action;
  }

  stillPose(root) {
    root.userData.anim.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.pose(); });
  }

  // Play an animation once (attack, cast…), then go back to the loop.
  cue(pieceId, name) {
    const root = this.objects.get(pieceId);
    if (!root?.userData.mixer) return false;
    if (!root.userData.anim.clips.some((c) => c.name === name)) return false;
    root.userData.cueing = name;
    this.playClip(root, name, false, 0.15);
    return true;
  }

  cueFinished(root, action) {
    if (!root.userData.cueing || action !== root.userData.action) return;
    const name = root.userData.cueing;
    root.userData.cueing = null;
    if (STAYS_DOWN.test(name)) return; // the fallen stay down until told otherwise
    const piece = this.state.get(root.userData.pieceId);
    if (piece) this.playClip(root, this.loopClip(root, piece), true, 0.3);
  }

  modelHeight(root) {
    if (root.userData.height === undefined || root.userData.heightScale !== root.userData.model.scale.x) {
      const rot = root.rotation.y;
      root.rotation.y = 0;
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root.userData.model);
      root.rotation.y = rot;
      root.userData.height = box.max.y - root.position.y;
      root.userData.heightScale = root.userData.model.scale.x;
    }
    return root.userData.height;
  }

  // Hidden pieces render see-through for the GM. Materials are shared between
  // pieces, so a piece gets its own copies the first time it needs them.
  setOpacity(root, opacity) {
    if ((root.userData.opacity ?? 1) === opacity) return;
    root.userData.opacity = opacity;
    root.userData.model.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.userData.ownMaterial) {
        o.material = o.material.clone();
        o.userData.ownMaterial = true;
      }
      o.material.transparent = opacity < 1;
      o.material.opacity = opacity;
      o.material.depthWrite = opacity >= 1;
    });
  }

  // Height of a piece's model as drawn, for stacking.
  pieceHeight(id) {
    const root = this.objects.get(id);
    return root ? this.modelHeight(root) : 0;
  }

  removePiece(id) {
    const root = this.objects.get(id);
    if (!root) return;
    root.userData.label.element.remove();
    if (root.userData.mixer) this.mixers.delete(root.userData.mixer);
    this.pieceGroup.remove(root);
    this.objects.delete(id);
    if (this.selectedId === id) this.select(null);
  }

  rebuild() {
    for (const id of [...this.objects.keys()]) this.removePiece(id);
    this.buildMat();
    for (const p of this.state.pieces.values()) this.addPiece(p);
    if (this.selectedId && !this.state.get(this.selectedId)) this.select(null);
    else if (this.selectedId) this.select(this.selectedId);
  }

  // An asset's model changed (finished loading, edited, or deleted):
  // rebuild every piece that uses it.
  refreshAsset(assetId) {
    for (const p of this.state.pieces.values()) {
      if (assetId && p.assetId !== assetId) continue;
      this.removePieceObject(p.id);
      this.addPiece(p);
    }
    if (this.selectedId) this.select(this.selectedId);
  }

  removePieceObject(id) {
    const root = this.objects.get(id);
    if (!root) return;
    root.userData.label.element.remove();
    if (root.userData.mixer) this.mixers.delete(root.userData.mixer);
    this.pieceGroup.remove(root);
    this.objects.delete(id);
  }

  syncAll() {
    for (const p of this.state.pieces.values()) this.updatePiece(p);
  }

  select(id) {
    this.selectedId = id;
    const piece = id && this.state.get(id);
    this.selectionRing.visible = !!piece;
    if (piece) this.placeRing(piece);
  }

  placeRing(piece) {
    this.selectionRing.position.x = piece.x;
    this.selectionRing.position.z = piece.z;
    this.selectionRing.position.y = (piece.y || 0) + 0.02;
    this.selectionRing.scale.setScalar(piece.size * 0.95);
  }

  // ---- picking --------------------------------------------------------------

  raycaster = new THREE.Raycaster();
  plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  setRay(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
  }

  groundPoint(clientX, clientY) {
    this.setRay(clientX, clientY);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.plane, p) ? p : null;
  }

  pickPiece(clientX, clientY) {
    this.setRay(clientX, clientY);
    const hits = this.raycaster.intersectObjects(this.pieceGroup.children, true);
    for (const h of hits) {
      let o = h.object;
      while (o && o.userData.pieceId === undefined) o = o.parent;
      if (o) return o.userData.pieceId;
    }
    return null;
  }

  // ---- placement ghost ------------------------------------------------------

  showGhost(assetId) {
    this.hideGhost();
    const g = buildAsset(assetId);
    g.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.material.transparent = true;
        o.material.opacity = 0.5;
        o.material.depthWrite = false;
        o.castShadow = false;
      }
    });
    g.visible = false;
    this.ghost = g;
    this.scene.add(g);
  }

  moveGhost(x, z) {
    if (!this.ghost) return;
    this.ghost.visible = true;
    this.ghost.position.set(x, 0, z);
  }

  hideGhost() {
    if (this.ghost) this.scene.remove(this.ghost);
    this.ghost = null;
  }
}
