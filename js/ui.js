// Side panels: asset library, the list of pieces on the table, and the
// details panel for the selected piece.

import * as THREE from 'three';
import { ASSETS, CATEGORIES, getAsset, buildAsset, CREATURE_CATEGORIES } from './assets.js';

const $ = (sel, root = document) => root.querySelector(sel);

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Render a small picture of every asset once, for the library buttons.
export function renderThumbnails(size = 112) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#555048', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const out = new Map();
  for (const asset of ASSETS) {
    const obj = buildAsset(asset.id);
    obj.rotation.y = -0.5;
    scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dist = sphere.radius / Math.sin((camera.fov * Math.PI) / 360) * 0.8;
    const dir = new THREE.Vector3(0, 0.55, 1).normalize();
    camera.position.copy(sphere.center).addScaledVector(dir, dist);
    camera.lookAt(sphere.center);
    renderer.render(scene, camera);
    out.set(asset.id, renderer.domElement.toDataURL('image/png'));
    scene.remove(obj);
  }
  renderer.dispose();
  renderer.forceContextLoss?.();
  return out;
}

export class Panels {
  constructor({ state, board, interaction }) {
    this.state = state;
    this.board = board;
    this.ix = interaction;
    this.thumbs = new Map();

    this.libList = $('#lib-list');
    this.libSearch = $('#lib-search');
    this.pieceList = $('#piece-list');
    this.pieceFilter = $('#piece-filter');
    this.inspector = $('#inspector');

    this.libSearch.addEventListener('input', () => this.renderLibrary());
    this.pieceFilter.addEventListener('input', () => this.renderPieceList());

    try { this.thumbs = renderThumbnails(); } catch (err) { console.warn('Thumbnails failed', err); }
    this.renderLibrary();
    this.renderPieceList();
    this.renderInspector();

    state.addEventListener('change', () => this.schedule());
    interaction.addEventListener('select', () => { this.renderPieceList(); this.renderInspector(); });
    interaction.addEventListener('placing', (e) => {
      for (const b of this.libList.querySelectorAll('.asset')) {
        b.classList.toggle('armed', b.dataset.asset === e.detail.assetId);
      }
    });
    this.bindInspector();
  }

  // Batch redraws of the panels to once per frame while dragging.
  schedule() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = null;
      this.renderPieceList();
      this.refreshInspector();
    });
  }

  // ---- library --------------------------------------------------------------

  renderLibrary() {
    const q = this.libSearch.value.trim().toLowerCase();
    const parts = [];
    for (const cat of CATEGORIES) {
      const items = ASSETS.filter((a) => a.category === cat && (!q || a.name.toLowerCase().includes(q) || cat.toLowerCase().includes(q)));
      if (!items.length) continue;
      parts.push(`<h3>${esc(cat)}</h3><div class="asset-grid">`);
      for (const a of items) {
        const img = this.thumbs.get(a.id);
        parts.push(`<button class="asset" draggable="true" data-asset="${a.id}" title="${esc(a.name)}: drag onto the map, or click then click the map">
          ${img ? `<img src="${img}" alt="" draggable="false">` : '<span class="noimg"></span>'}
          <span>${esc(a.name)}</span></button>`);
      }
      parts.push('</div>');
    }
    this.libList.innerHTML = parts.join('') || '<p class="empty">No assets match.</p>';
    for (const b of this.libList.querySelectorAll('.asset')) {
      b.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-rpg-asset', b.dataset.asset);
        e.dataTransfer.effectAllowed = 'copy';
        const img = b.querySelector('img');
        if (img) e.dataTransfer.setDragImage(img, 40, 40);
      });
      b.addEventListener('click', (e) => {
        if (this.ix.placing?.assetId === b.dataset.asset) this.ix.stopPlacing();
        else this.ix.startPlacing(b.dataset.asset, e.shiftKey);
      });
    }
  }

  // ---- pieces on the table ----------------------------------------------------

  renderPieceList() {
    const q = this.pieceFilter.value.trim().toLowerCase();
    const pieces = [...this.state.pieces.values()];
    const rank = (p) => (CREATURE_CATEGORIES.has(getAsset(p.assetId).category) ? 0 : 1);
    pieces.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    $('#piece-count').textContent = pieces.length;

    const shown = pieces.filter((p) => !q || `${p.name} ${p.owner} ${getAsset(p.assetId).name}`.toLowerCase().includes(q));
    if (!pieces.length) {
      this.pieceList.innerHTML = '<li class="empty">Nothing on the table yet. Drag something in from the library.</li>';
      return;
    }
    this.pieceList.innerHTML = shown.map((p) => {
      const a = getAsset(p.assetId);
      const img = this.thumbs.get(p.assetId);
      return `<li data-id="${p.id}" class="${p.id === this.ix.selectedId ? 'selected' : ''} ${p.hidden ? 'is-hidden' : ''}">
        ${img ? `<img src="${img}" alt="">` : ''}
        <span class="pname">${esc(p.name)}<small>${esc(a.name)} · ${this.state.cellLabel(p.x, p.z, p.size)}</small></span>
        <span class="owner ${p.owner === 'GM' ? 'gm' : p.owner === 'Everyone' ? 'pub' : 'player'}">${esc(p.owner || 'GM')}</span>
        ${p.hidden ? '<span class="hid" title="Hidden from players">hidden</span>' : ''}
      </li>`;
    }).join('');
    for (const li of this.pieceList.querySelectorAll('li[data-id]')) {
      li.addEventListener('click', () => {
        const p = this.state.get(li.dataset.id);
        this.ix.select(li.dataset.id);
        if (p) this.board.focus(p.x, p.z);
      });
    }
  }

  // ---- selected piece ---------------------------------------------------------

  renderInspector() {
    const piece = this.state.get(this.ix.selectedId);
    this.inspector.classList.toggle('empty', !piece);
    this.refreshInspector();
  }

  refreshInspector() {
    const piece = this.state.get(this.ix.selectedId);
    if (!piece) {
      this.inspector.classList.add('empty');
      return;
    }
    this.inspector.classList.remove('empty');
    const a = getAsset(piece.assetId);
    const f = this.form;
    const active = document.activeElement;
    if (active !== f.name) f.name.value = piece.name;
    if (active !== f.owner) f.owner.value = piece.owner;
    if (active !== f.notes) f.notes.value = piece.notes || '';
    f.size.value = String(piece.size);
    f.hidden.checked = !!piece.hidden;
    $('#insp-asset').textContent = `${a.name} · ${this.state.cellLabel(piece.x, piece.z, piece.size)}`;
    $('#insp-facing').textContent = facingText(piece.rot);
    $('#insp-facing-arrow').style.transform = `rotate(${-piece.rot}deg)`;

    // suggest owners already used on this table
    const owners = new Set(['GM', 'Everyone']);
    for (const p of this.state.pieces.values()) if (p.owner) owners.add(p.owner);
    $('#owner-options').innerHTML = [...owners].map((o) => `<option value="${esc(o)}">`).join('');
  }

  bindInspector() {
    const f = {
      name: $('#insp-name'),
      owner: $('#insp-owner'),
      size: $('#insp-size'),
      hidden: $('#insp-hidden'),
      notes: $('#insp-notes'),
    };
    this.form = f;
    const id = () => this.ix.selectedId;

    // text fields: one undo step per edit session
    for (const key of ['name', 'owner', 'notes']) {
      f[key].addEventListener('focus', () => { this.editing = false; });
      f[key].addEventListener('input', () => {
        if (!id()) return;
        if (!this.editing) { this.state.checkpoint(); this.editing = true; }
        const v = key === 'owner' ? f[key].value.trim() || 'GM' : f[key].value;
        this.state.update(id(), { [key]: v });
      });
    }
    f.size.addEventListener('change', () => {
      const p = this.state.get(id());
      if (!p) return;
      this.state.checkpoint();
      const size = Number(f.size.value);
      this.state.update(p.id, { size, ...this.state.snap(p.x, p.z, size) });
      this.board.select(p.id);
    });
    f.hidden.addEventListener('change', () => {
      if (!id()) return;
      this.state.checkpoint();
      this.state.update(id(), { hidden: f.hidden.checked });
    });
    $('#insp-rot-left').addEventListener('click', () => this.ix.rotateSelected(45));
    $('#insp-rot-right').addEventListener('click', () => this.ix.rotateSelected(-45));
    $('#insp-dup').addEventListener('click', () => this.ix.duplicateSelected());
    $('#insp-del').addEventListener('click', () => this.ix.deleteSelected());
    $('#insp-focus').addEventListener('click', () => {
      const p = this.state.get(id());
      if (p) this.board.focus(p.x, p.z);
    });
  }
}

// Rotation 0 faces "south" (towards the viewer in the default view).
function facingText(rot) {
  const names = ['South', 'South-east', 'East', 'North-east', 'North', 'North-west', 'West', 'South-west'];
  const i = Math.round((((rot % 360) + 360) % 360) / 45) % 8;
  return `${names[i]} (${Math.round(rot)}°)`;
}
