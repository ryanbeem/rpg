// Imported assets: 3D models and pictures you bring in yourself.
//
// Supported files
//   .glb / .gltf ........ 3D models (the format most free asset packs use)
//   .obj (+ .mtl) ....... older 3D models
//   .png .jpg .webp ..... pictures, shown as a standing figure, a round token,
//                         or a floor tile
//   .zip ................ a whole asset pack: every model inside is imported
//                         into a category named after the zip. A pack exported
//                         from this app also carries names, sizes and settings.
//
// Everything is kept in this browser's IndexedDB storage. Models are stored as
// .glb (a .gltf with separate files, or an .obj, is converted on import), so
// each asset is a single file that can go into packs and scene files.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { registerAsset, unregisterAsset, buildAsset } from './assets.js';
import { renderThumbnail } from './thumbs.js';

const DEG = Math.PI / 180;
const MODEL_EXT = ['glb', 'gltf', 'obj'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
export const PACK_FORMAT = 'rpg-battle-mat-pack';
export const IMAGE_STYLES = { standee: 'Standing figure', token: 'Round token', tile: 'Floor tile' };

// ---- small helpers ------------------------------------------------------------

const ext = (name) => (name.split('.').pop() || '').toLowerCase();
const baseName = (path) => path.split('/').pop();
const stripExt = (name) => name.replace(/\.[^.]+$/, '');

export function prettyName(file) {
  const s = stripExt(baseName(file)).replace(/[_\-.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : 'Asset';
}

function newId() {
  const r = globalThis.crypto?.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `my-${r}`;
}

function blobToDataUrl(blob) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(url) {
  return (await fetch(url)).blob();
}

// ---- IndexedDB ----------------------------------------------------------------

const DB_NAME = 'rpgaid';
const STORE = 'assets';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// ---- model loading -------------------------------------------------------------

// Loading manager that serves files from an in-memory folder (a zip, or
// several files picked together) instead of the network.
function folderManager(entries) {
  const urls = new Map();
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(data|blob):/.test(url)) return url;
    const clean = decodeURIComponent(url).replace(/^(\.\/)+/, '').replace(/\\/g, '/').toLowerCase();
    const entry = entries.find((e) => e.path.toLowerCase().endsWith(clean))
      || entries.find((e) => baseName(e.path).toLowerCase() === baseName(clean));
    if (!entry) return url;
    if (!urls.has(entry.path)) urls.set(entry.path, URL.createObjectURL(new Blob([entry.data])));
    return urls.get(entry.path);
  });
  manager.dispose = () => urls.forEach((u) => URL.revokeObjectURL(u));
  return manager;
}

// Wait until a loading manager has finished fetching anything it started.
function settled(manager) {
  return new Promise((resolve) => {
    let started = false;
    let done = false;
    manager.onStart = () => { started = true; };
    manager.onLoad = () => { done = true; resolve(); };
    manager.onError = () => {};
    setTimeout(() => { if (!started || done) resolve(); }, 50);
    setTimeout(resolve, 15000);
  });
}

async function toGlb(object) {
  const exporter = new GLTFExporter();
  return exporter.parseAsync(object, { binary: true, onlyVisible: true });
}

// Turn one model file (plus the other files around it) into GLB bytes.
async function modelToGlb(entry, entries) {
  const kind = ext(entry.path);
  if (kind === 'glb') return entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.data.byteLength);

  const manager = folderManager(entries);
  try {
    if (kind === 'gltf') {
      const loader = new GLTFLoader(manager);
      const gltf = await loader.parseAsync(strFromU8(entry.data), '');
      return await toGlb(gltf.scene);
    }
    // OBJ, with its .mtl materials when the pack includes them
    const text = strFromU8(entry.data);
    const objLoader = new OBJLoader(manager);
    const mtlName = (text.match(/^mtllib\s+(.+)$/m) || [])[1]?.trim();
    const mtlEntry = mtlName && (entries.find((e) => e.path.toLowerCase().endsWith(mtlName.toLowerCase()))
      || entries.find((e) => baseName(e.path).toLowerCase() === baseName(mtlName).toLowerCase()));
    const wait = settled(manager);
    if (mtlEntry) {
      const mtl = new MTLLoader(manager).parse(strFromU8(mtlEntry.data), '');
      mtl.preload();
      objLoader.setMaterials(mtl);
    }
    const obj = objLoader.parse(text);
    await wait;
    return await toGlb(obj);
  } finally {
    manager.dispose();
  }
}

// ---- the library ----------------------------------------------------------------

export class AssetLibrary extends EventTarget {
  constructor() {
    super();
    this.records = new Map(); // id -> stored record (metadata + file)
    this.templates = new Map(); // id -> loaded model/picture, ready to clone
    this.loading = new Map(); // id -> Promise
    this.db = null;
  }

  async init() {
    try {
      this.db = await openDb();
      const all = await run(this.db, 'readonly', (s) => s.getAll());
      for (const rec of all || []) this.adopt(rec);
    } catch (err) {
      console.warn('Imported assets are unavailable in this browser:', err);
      this.db = null;
    }
  }

  get available() {
    return !!this.db;
  }

  list() {
    return [...this.records.values()].map((r) => this.meta(r));
  }

  meta(rec) {
    const { data, ...meta } = rec;
    return meta;
  }

  // Put a record in the asset registry so it shows in the library and can be built.
  adopt(rec) {
    this.records.set(rec.id, rec);
    registerAsset({
      id: rec.id,
      name: rec.name,
      category: rec.category,
      size: rec.size,
      creature: rec.creature,
      solid: !!rec.solid,
      accent: rec.accent,
      tags: rec.tags || [],
      thumb: rec.thumb,
      map: !!rec.map,
      custom: true,
      kind: rec.kind,
      build: () => this.build(rec.id),
    });
  }

  emitChange(id, type) {
    this.dispatchEvent(new CustomEvent('change', { detail: { id, type } }));
  }

  async save(rec) {
    if (this.db) await run(this.db, 'readwrite', (s) => s.put(rec));
  }

  // ---- building ------------------------------------------------------------------

  // Load the stored file into a template once; later builds are cheap clones.
  ensureLoaded(id) {
    if (this.templates.has(id)) return Promise.resolve(this.templates.get(id));
    if (this.loading.has(id)) return this.loading.get(id);
    const rec = this.records.get(id);
    if (!rec) return Promise.resolve(null);
    const p = this.loadTemplate(rec).then((t) => {
      this.templates.set(id, t);
      this.loading.delete(id);
      this.emitChange(id, 'loaded');
      return t;
    }).catch((err) => {
      console.warn(`Couldn't load asset "${rec.name}":`, err);
      this.loading.delete(id);
      this.templates.set(id, { broken: true });
      this.emitChange(id, 'loaded');
      return null;
    });
    this.loading.set(id, p);
    return p;
  }

  async loadTemplate(rec) {
    if (rec.kind === 'image') {
      const bitmapUrl = URL.createObjectURL(rec.data);
      try {
        const tex = await new THREE.TextureLoader().loadAsync(bitmapUrl);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return { texture: tex, aspect: tex.image.width / tex.image.height };
      } finally {
        URL.revokeObjectURL(bitmapUrl);
      }
    }
    const buf = await rec.data.arrayBuffer();
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const root = gltf.scene;
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const dims = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    return { root, dims, offset: new THREE.Vector3(-center.x, -box.min.y, -center.z) };
  }

  build(id) {
    const rec = this.records.get(id);
    const t = this.templates.get(id);
    if (!rec || !t || t.broken) {
      if (rec && !t) this.ensureLoaded(id);
      return placeholder(rec?.size || 1, !!t?.broken);
    }
    return rec.kind === 'image' ? buildPicture(rec, t) : buildModel(rec, t);
  }

  // ---- importing -------------------------------------------------------------------

  // files: File objects from a file picker or a drop.
  // onProgress(done, total, name) is called as each asset is processed.
  async importFiles(files, onProgress = () => {}) {
    if (!this.db) throw new Error('This browser is blocking storage, so imported assets cannot be kept.');
    const report = { added: [], skipped: [] };
    const loose = [];
    const zips = [];
    for (const f of files) (ext(f.name) === 'zip' ? zips : loose).push(f);

    const looseEntries = await Promise.all(loose.map(async (f) => ({ path: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
    const jobs = [];
    if (looseEntries.length) jobs.push({ entries: looseEntries, category: 'My assets', isPack: false });
    for (const z of zips) {
      try {
        const raw = unzipSync(new Uint8Array(await z.arrayBuffer()));
        const entries = Object.entries(raw)
          .filter(([p, d]) => !p.endsWith('/') && d.length && !/(^|\/)(__MACOSX|\.)/.test(p))
          .map(([path, data]) => ({ path, data }));
        jobs.push({ entries, category: prettyName(stripExt(z.name).replace(/[_\- ]v?\d+(\.\d+)*$/i, '')), isPack: true });
      } catch (err) {
        report.skipped.push({ name: z.name, reason: `not a readable zip file (${err.message})` });
      }
    }

    for (const job of jobs) await this.importFolder(job, report, onProgress);
    return report;
  }

  async importFolder({ entries, category, isPack }, report, onProgress) {
    const manifestEntry = entries.find((e) => baseName(e.path) === 'pack.json');
    let manifest = null;
    if (manifestEntry) {
      try {
        manifest = JSON.parse(strFromU8(manifestEntry.data));
        if (manifest.format !== PACK_FORMAT) manifest = null;
      } catch { manifest = null; }
    }

    // Work out which files become assets, with what settings.
    let items;
    if (manifest) {
      items = (manifest.assets || []).map((m) => ({ meta: m, entry: entries.find((e) => e.path === m.file) }));
    } else {
      // Packs often ship each model in several formats; keep the best one.
      const rank = { glb: 0, gltf: 1, obj: 2 };
      const best = new Map();
      for (const e of entries.filter((x) => MODEL_EXT.includes(ext(x.path)))) {
        const key = stripExt(baseName(e.path)).toLowerCase();
        const cur = best.get(key);
        if (!cur || rank[ext(e.path)] < rank[ext(cur.path)]) best.set(key, e);
      }
      const models = [...best.values()].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
      // In a pack with models, pictures are the models' textures, not assets.
      const pictures = models.length && isPack ? [] : entries.filter((e) => IMAGE_EXT.includes(ext(e.path)));
      items = [...models, ...pictures].map((entry) => ({ entry, meta: {} }));
      for (const e of entries) {
        const x = ext(e.path);
        if (!MODEL_EXT.includes(x) && !IMAGE_EXT.includes(x) && !['bin', 'mtl', 'json', 'txt', 'md', 'url', 'html'].includes(x) && !isPack) {
          report.skipped.push({ name: e.path, reason: 'not a supported file type' });
        }
      }
    }

    let done = 0;
    for (const { entry, meta } of items) {
      const name = meta.name || prettyName(entry?.path || 'asset');
      onProgress(done, items.length, name);
      if (!entry) {
        report.skipped.push({ name, reason: 'file missing from the pack' });
        continue;
      }
      if (meta.id && this.records.has(meta.id)) {
        report.skipped.push({ name, reason: 'already in your library' });
        continue;
      }
      try {
        const rec = await this.createRecord(entry, entries, { category: manifest?.name ? meta.category || manifest.name : category, ...meta });
        report.added.push(rec);
      } catch (err) {
        const msg = /DRACOLoader|KHR_draco|meshopt/i.test(err.message) ? 'uses compressed meshes, which are not supported yet' : err.message;
        report.skipped.push({ name: entry.path, reason: msg });
      }
      done++;
      onProgress(done, items.length, name);
    }
  }

  async createRecord(entry, entries, meta) {
    const isImage = IMAGE_EXT.includes(ext(entry.path));
    const rec = {
      id: meta.id && !this.records.has(meta.id) ? meta.id : newId(),
      name: meta.name || prettyName(entry.path),
      category: meta.category || 'My assets',
      size: Number(meta.size) || 1,
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      creature: meta.creature ?? false,
      accent: meta.accent || '#d9a441',
      kind: isImage ? 'image' : 'model',
      style: meta.style || 'standee',
      scale: Number(meta.scale) || 1,
      turn: Number(meta.turn) || 0,
      map: !!meta.map,
      created: Date.now(),
    };
    if (isImage) {
      rec.data = new Blob([entry.data], { type: IMAGE_MIME[ext(entry.path)] || 'image/png' });
      if (meta.creature === undefined) rec.creature = rec.style === 'standee';
    } else {
      rec.data = new Blob([await modelToGlb(entry, entries)], { type: 'model/gltf-binary' });
    }

    // Check it loads, guess a sensible size for big models, and draw its picture.
    const t = await this.loadTemplate(rec);
    if (!isImage && !meta.size) rec.size = guessSize(t.dims);
    this.templates.set(rec.id, t);
    this.adopt(rec);
    rec.thumb = renderThumbnail(buildAsset(rec.id));
    this.adopt(rec);
    await this.save(rec);
    this.emitChange(rec.id, 'add');
    return rec;
  }

  // A picture to lay under the grid as the map. Kept with your assets, but not
  // listed in the library.
  async importMapImage(file) {
    if (!this.db) throw new Error('This browser is blocking storage, so map pictures cannot be kept.');
    const entry = { path: file.name, data: new Uint8Array(await file.arrayBuffer()) };
    return this.createRecord(entry, [entry], { category: 'Map pictures', map: true, style: 'tile', creature: false });
  }

  // The loaded picture of a map, or null while it is still loading.
  mapTexture(id) {
    const t = this.templates.get(id);
    if (t?.texture) return t.texture;
    if (this.records.has(id)) this.ensureLoaded(id);
    return null;
  }

  mapAspect(id) {
    return this.templates.get(id)?.aspect || 1;
  }

  // ---- editing ---------------------------------------------------------------------

  async update(id, patch) {
    const rec = this.records.get(id);
    if (!rec) return;
    Object.assign(rec, patch);
    this.adopt(rec);
    await this.ensureLoaded(id);
    rec.thumb = renderThumbnail(buildAsset(id));
    this.adopt(rec);
    await this.save(rec);
    this.emitChange(id, 'update');
  }

  // Picture of the asset with unsaved changes, for the edit dialog.
  previewThumb(id, patch) {
    const rec = this.records.get(id);
    const t = this.templates.get(id);
    if (!rec || !t || t.broken) return rec?.thumb;
    const draft = { ...rec, ...patch };
    const g = new THREE.Group();
    g.add(draft.kind === 'image' ? buildPicture(draft, t) : buildModel(draft, t));
    return renderThumbnail(g);
  }

  async remove(id) {
    if (!this.records.has(id)) return;
    this.records.delete(id);
    this.templates.delete(id);
    unregisterAsset(id);
    if (this.db) await run(this.db, 'readwrite', (s) => s.delete(id));
    this.emitChange(id, 'remove');
  }

  async renameCategory(from, to) {
    for (const rec of this.records.values()) {
      if (rec.category !== from) continue;
      rec.category = to;
      this.adopt(rec);
      await this.save(rec);
    }
    this.emitChange(null, 'update');
  }

  async removeCategory(category) {
    const ids = [...this.records.values()].filter((r) => r.category === category).map((r) => r.id);
    for (const id of ids) {
      this.records.delete(id);
      this.templates.delete(id);
      unregisterAsset(id);
      if (this.db) await run(this.db, 'readwrite', (s) => s.delete(id));
    }
    this.emitChange(null, 'remove');
    return ids.length;
  }

  // ---- packs and scene files ---------------------------------------------------------

  async exportPack(name = 'My assets', ids = [...this.records.keys()]) {
    const files = {};
    const assets = [];
    for (const id of ids) {
      const rec = this.records.get(id);
      if (!rec) continue;
      const fileExt = rec.kind === 'image' ? (rec.data.type.split('/')[1] || 'png').replace('jpeg', 'jpg') : 'glb';
      const file = `${rec.kind === 'image' ? 'images' : 'models'}/${rec.id}.${fileExt}`;
      files[file] = new Uint8Array(await rec.data.arrayBuffer());
      const { data, thumb, created, ...meta } = rec;
      assets.push({ ...meta, file });
    }
    files['pack.json'] = strToU8(JSON.stringify({ format: PACK_FORMAT, version: 1, name, assets }, null, 2));
    return new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' });
  }

  // Imported assets a scene uses, packed into the scene file so it opens anywhere.
  async embed(ids) {
    const out = [];
    for (const id of new Set(ids)) {
      const rec = this.records.get(id);
      if (!rec) continue;
      const { data, thumb, created, ...meta } = rec;
      out.push({ ...meta, data: await blobToDataUrl(data) });
    }
    return out;
  }

  // Add any embedded assets this browser doesn't have yet. Returns how many.
  async installEmbedded(list = []) {
    let added = 0;
    for (const item of list) {
      if (!item?.id || this.records.has(item.id) || !item.data) continue;
      const { data, ...meta } = item;
      const rec = { ...meta, data: await dataUrlToBlob(data), created: Date.now() };
      try {
        await this.loadTemplate(rec).then((t) => this.templates.set(rec.id, t));
        this.adopt(rec);
        rec.thumb = renderThumbnail(buildAsset(rec.id));
        this.adopt(rec);
        await this.save(rec);
        added++;
      } catch (err) {
        console.warn('Skipped an embedded asset:', err);
      }
    }
    if (added) this.emitChange(null, 'add');
    return added;
  }
}

// ---- builders ----------------------------------------------------------------------

function guessSize(dims) {
  const footprint = Math.max(dims.x, dims.z);
  // Unit-less models: assume metres when it looks like a building (wider than tall).
  if (footprint > 3 && dims.x > dims.y) return Math.min(6, Math.max(1, Math.round(footprint / 1.5)));
  return 1;
}

function buildModel(rec, t) {
  // Fit the model to its square(s): as wide as the footprint, and not
  // absurdly tall for one square.
  const fit = (rec.size * 0.9) / Math.max(t.dims.x, t.dims.z, t.dims.y * 0.6, 1e-6);
  const outer = new THREE.Group();
  const inner = SkeletonUtils.clone(t.root);
  const centred = new THREE.Group();
  centred.position.copy(t.offset);
  centred.add(inner);
  outer.add(centred);
  outer.rotation.y = (rec.turn || 0) * DEG;
  outer.scale.setScalar(fit * (rec.scale || 1));
  if (rec.creature) outer.position.y = 0.08; // stand on the base
  return outer;
}

const pictureMats = new Map();
function pictureMaterial(t, key, extra = {}) {
  const k = `${t.texture.uuid}:${key}`;
  if (!pictureMats.has(k)) {
    pictureMats.set(k, new THREE.MeshStandardMaterial({ map: t.texture, roughness: 0.9, alphaTest: 0.5, ...extra }));
  }
  return pictureMats.get(k);
}

function buildPicture(rec, t) {
  const g = new THREE.Group();
  const s = rec.size * (rec.scale || 1);
  if (rec.style === 'tile') {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), pictureMaterial(t, 'flat'));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.012;
    m.receiveShadow = true;
    g.add(m);
  } else if (rec.style === 'token') {
    const r = s * 0.45;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 40), new THREE.MeshStandardMaterial({ color: rec.accent || '#d9a441', roughness: 0.6 }));
    rim.position.y = 0.03;
    rim.castShadow = true;
    rim.receiveShadow = true;
    const face = new THREE.Mesh(new THREE.CircleGeometry(r * 0.9, 40), pictureMaterial(t, 'flat'));
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.061;
    g.add(rim, face);
  } else {
    // standing figure: picture on an upright card, facing forward
    let h = s * 1.3;
    let w = h * t.aspect;
    if (w > s * 0.95) { w = s * 0.95; h = w / t.aspect; }
    const card = new THREE.Mesh(new THREE.PlaneGeometry(w, h), pictureMaterial(t, 'card', { side: THREE.DoubleSide }));
    card.position.y = h / 2 + (rec.creature ? 0.08 : 0);
    card.castShadow = true;
    g.add(card);
  }
  return g;
}

function placeholder(size, broken) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(size * 0.6, size * 0.6, size * 0.6),
    new THREE.MeshStandardMaterial({ color: broken ? '#c4544a' : '#888888', transparent: true, opacity: 0.5 }),
  );
  m.position.y = size * 0.3;
  return m;
}
