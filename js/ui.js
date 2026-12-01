// Side panels: asset library, the list of pieces on the table, the details
// panel for the selected piece, and the dialog for editing imported assets.

import { allAssets, categories, getAsset, buildAsset } from './assets.js';
import { renderThumbnail } from './thumbs.js';
import { IMAGE_STYLES } from './library.js';
import { sheetForm, sheetSummary } from './sheet.js';

const $ = (sel, root = document) => root.querySelector(sel);

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export class Panels extends EventTarget {
  constructor({ state, board, interaction, library, toast }) {
    super();
    this.state = state;
    this.board = board;
    this.ix = interaction;
    this.library = library;
    this.toast = toast;
    this.thumbs = new Map(); // built-in asset id -> data URL

    this.libList = $('#lib-list');
    this.libSearch = $('#lib-search');
    this.pieceList = $('#piece-list');
    this.pieceFilter = $('#piece-filter');
    this.inspector = $('#inspector');

    this.libSearch.addEventListener('input', () => this.renderLibrary());
    this.pieceFilter.addEventListener('input', () => this.renderPieceList());

    try {
      for (const a of allAssets()) if (a.builtin) this.thumbs.set(a.id, renderThumbnail(buildAsset(a.id)));
    } catch (err) {
      console.warn('Thumbnails failed', err);
    }
    this.renderLibrary();
    this.renderPieceList();
    this.renderInspector();

    state.addEventListener('change', () => this.schedule());
    interaction.addEventListener('select', () => { this.renderPieceList(); this.renderInspector(); });
    interaction.addEventListener('placing', () => this.markArmed());
    library.addEventListener('change', (e) => {
      if (e.detail.type !== 'loaded') { this.renderLibrary(); this.schedule(); }
    });
    this.bindInspector();
    this.bindAssetDialog();
  }

  thumb(assetId) {
    const a = getAsset(assetId);
    return a.thumb || this.thumbs.get(assetId) || '';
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
    const assets = allAssets().filter((a) => !a.map);
    const matches = (a) => !q || [a.name, a.category, ...(a.tags || [])].some((s) => String(s).toLowerCase().includes(q));
    const parts = [];
    for (const cat of categories()) {
      const items = assets.filter((a) => a.category === cat && matches(a));
      if (!items.length) continue;
      items.sort((a, b) => (a.builtin ? 0 : a.name.localeCompare(b.name, undefined, { numeric: true })));
      const own = items.every((a) => a.custom);
      parts.push(`<h3 data-cat="${esc(cat)}"><span class="cat-name" title="${esc(cat)}">${esc(cat)}</span> <span class="count">${items.length}</span>${own ? `
        <button class="cat-btn" data-cat-rename title="Rename this category">Rename</button>
        <button class="cat-btn danger" data-cat-delete title="Delete every asset in this category">Delete all</button>` : ''}</h3><div class="asset-grid">`);
      for (const a of items) {
        const img = this.thumb(a.id);
        parts.push(`<div class="asset-cell">
          <button class="asset" draggable="true" data-asset="${esc(a.id)}" title="${esc(a.name)}: drag onto the map, or click then click the map">
            ${img ? `<img src="${img}" alt="" draggable="false">` : '<span class="noimg"></span>'}
            <span>${esc(a.name)}</span></button>
          ${a.custom ? `<button class="asset-edit" data-edit="${esc(a.id)}" title="Edit ${esc(a.name)}" aria-label="Edit ${esc(a.name)}">✎</button>` : ''}
        </div>`);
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
    for (const b of this.libList.querySelectorAll('[data-cat-rename]')) {
      b.addEventListener('click', async () => {
        const from = b.closest('h3').dataset.cat;
        const to = window.prompt(`New name for "${from}"`, from)?.trim();
        if (to && to !== from) await this.library.renameCategory(from, to);
      });
    }
    for (const b of this.libList.querySelectorAll('[data-cat-delete]')) {
      b.addEventListener('click', async () => {
        const cat = b.closest('h3').dataset.cat;
        const n = allAssets().filter((a) => a.category === cat).length;
        if (!window.confirm(`Delete all ${n} assets in "${cat}" from your library? Pieces on the table that use them will show as grey boxes.`)) return;
        await this.library.removeCategory(cat);
        this.toast(`Deleted "${cat}"`);
      });
    }
    for (const b of this.libList.querySelectorAll('.asset-edit')) {
      b.addEventListener('click', () => this.openAssetDialog(b.dataset.edit));
    }
    this.markArmed();
  }

  markArmed() {
    const armed = this.ix.placing?.assetId;
    for (const b of this.libList.querySelectorAll('.asset')) b.classList.toggle('armed', b.dataset.asset === armed);
  }

  // ---- pieces on the table ----------------------------------------------------

  renderPieceList() {
    const q = this.pieceFilter.value.trim().toLowerCase();
    const pieces = [...this.state.pieces.values()];
    const rank = (p) => (getAsset(p.assetId).creature ? 0 : 1);
    pieces.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    $('#piece-count').textContent = pieces.length;

    const shown = pieces.filter((p) => !q || `${p.name} ${p.owner} ${getAsset(p.assetId).name}`.toLowerCase().includes(q));
    if (!pieces.length) {
      this.pieceList.innerHTML = '<li class="empty">Nothing on the table yet. Drag something in from the library.</li>';
      return;
    }
    this.pieceList.innerHTML = shown.map((p) => {
      const a = getAsset(p.assetId);
      const img = this.thumb(p.assetId);
      return `<li data-id="${esc(p.id)}" class="${p.id === this.ix.selectedId ? 'selected' : ''} ${p.hidden ? 'is-hidden' : ''}">
        ${img ? `<img src="${img}" alt="">` : '<span class="noimg"></span>'}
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
    if (active !== f.notes) f.notes.value = piece.notes || '';
    if (![...f.size.options].some((o) => o.value === String(piece.size))) {
      f.size.add(new Option(`${piece.size} × ${piece.size}`, String(piece.size)));
    }
    f.size.value = String(piece.size);
    f.hidden.checked = !!piece.hidden;
    f.solid.checked = !!piece.solid;
    $('#insp-asset').textContent = `${a.name} · ${this.state.cellLabel(piece.x, piece.z, piece.size)}`;
    $('#insp-facing').textContent = facingText(piece.rot);
    $('#insp-facing-arrow').style.transform = `rotate(${-piece.rot}deg)`;
    $('#insp-edit-asset').hidden = !a.custom;
    this.refreshAnim(piece, a);
    $('#insp-sheet-box').hidden = !a.creature;
    $('#insp-sheet-summary').textContent = sheetSummary(piece.sheet);
    if (this.sheetFor !== piece.id || JSON.stringify(piece.sheet) !== this.sheetJson) {
      this.sheetFor = piece.id;
      this.sheetJson = JSON.stringify(piece.sheet);
      this.sheet.set(piece.sheet);
      this.fullSheet.set(piece.sheet);
    }
    $('#sheet-title').textContent = `${piece.name}: character sheet`;

    // GM, Everyone, players who have joined, and names already used on this table
    const joined = this.extraOwners?.() || [];
    const owners = new Set(['GM', 'Everyone', ...joined]);
    for (const p of this.state.pieces.values()) if (p.owner) owners.add(p.owner);
    const key = [...owners, '|', ...joined].join('\n');
    if (f.owner.dataset.key !== key) {
      f.owner.dataset.key = key;
      const label = (o) => (o === 'GM' ? 'GM only' : o === 'Everyone' ? 'Everyone' : joined.includes(o) ? `${o} (joined)` : o);
      f.owner.innerHTML = [...owners].map((o) => `<option value="${esc(o)}">${esc(label(o))}</option>`).join('')
        + '<option value="__other">Another player…</option>';
    }
    if (active !== f.owner) f.owner.value = piece.owner || 'GM';
  }

  refreshAnim(piece, a) {
    const clips = a.clips || [];
    $('#insp-anim-box').hidden = !clips.length;
    if (!clips.length) return;
    const sel = $('#insp-anim');
    const key = `${a.id}|${a.idle}|${clips.join('|')}`;
    if (sel.dataset.key !== key) {
      sel.dataset.key = key;
      sel.innerHTML = [
        `<option value="default">Default${a.idle ? ` (${esc(a.idle)})` : ' (still)'}</option>`,
        '<option value="still">Stand still</option>',
        ...clips.map((c) => `<option value="clip:${esc(c)}">${esc(c)}</option>`),
      ].join('');
      $('#insp-cues').innerHTML = clips.map((c) => `<button type="button" data-clip="${esc(c)}">▶ ${esc(c)}</button>`).join('');
    }
    sel.value = piece.anim == null ? 'default' : piece.anim === '' ? 'still' : `clip:${piece.anim}`;
    if (sel.selectedIndex < 0) sel.value = 'default';
  }

  bindInspector() {
    const f = {
      name: $('#insp-name'),
      owner: $('#insp-owner'),
      size: $('#insp-size'),
      hidden: $('#insp-hidden'),
      solid: $('#insp-solid'),
      notes: $('#insp-notes'),
    };
    this.form = f;
    const id = () => this.ix.selectedId;

    // text fields: one undo step per edit session
    f.owner.addEventListener('change', () => {
      const p = this.state.get(id());
      if (!p) return;
      let v = f.owner.value;
      if (v === '__other') {
        v = (window.prompt('Player\'s name (the name they join with):') || '').trim();
        if (!v) { f.owner.value = p.owner || 'GM'; return; }
      }
      this.state.checkpoint();
      this.state.update(p.id, { owner: v });
      f.owner.blur();
    });
    for (const key of ['name', 'notes']) {
      f[key].addEventListener('focus', () => { this.editing = false; });
      f[key].addEventListener('input', () => {
        if (!id()) return;
        if (!this.editing) { this.state.checkpoint(); this.editing = true; }
        const v = f[key].value;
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
    f.solid.addEventListener('change', () => {
      if (!id()) return;
      this.state.checkpoint();
      this.state.update(id(), { solid: f.solid.checked });
    });
    const onSheet = (sheet) => {
      if (!id()) return;
      if (!this.sheetEditing) { this.state.checkpoint(); this.sheetEditing = true; }
      this.sheetJson = '';
      this.state.update(id(), { sheet });
    };
    this.sheet = sheetForm($('#insp-sheet'), onSheet, { compact: true });
    this.fullSheet = sheetForm($('#sheet-full'), onSheet);
    for (const el of [$('#insp-sheet'), $('#sheet-full')]) {
      // one undo step per field typed in, or per button pressed
      el.addEventListener('focusout', () => { this.sheetEditing = false; });
      el.addEventListener('click', () => { this.sheetEditing = false; }, true);
    }
    $('#insp-sheet-full').addEventListener('click', () => $('#sheet-dialog').showModal());
    $('#sheet-close').addEventListener('click', () => $('#sheet-dialog').close());
    $('#insp-anim').addEventListener('change', (e) => {
      if (!id()) return;
      const v = e.target.value;
      this.state.checkpoint();
      this.state.update(id(), { anim: v === 'default' ? null : v === 'still' ? '' : v.slice(5) });
    });
    $('#insp-cues').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-clip]');
      if (b && id()) this.board.cue(id(), b.dataset.clip);
    });
    $('#insp-rot-left').addEventListener('click', () => this.ix.rotateSelected(45));
    $('#insp-rot-right').addEventListener('click', () => this.ix.rotateSelected(-45));
    $('#insp-dup').addEventListener('click', () => this.ix.duplicateSelected());
    $('#insp-del').addEventListener('click', () => this.ix.deleteSelected());
    $('#insp-focus').addEventListener('click', () => {
      const p = this.state.get(id());
      if (p) this.board.focus(p.x, p.z);
    });
    $('#insp-edit-asset').addEventListener('click', () => {
      const p = this.state.get(id());
      if (p) this.openAssetDialog(p.assetId);
    });
  }

  // ---- edit an imported asset -----------------------------------------------------

  bindAssetDialog() {
    const d = $('#asset-dialog');
    this.assetDialog = d;
    const f = {
      name: $('#ad-name'),
      category: $('#ad-category'),
      tags: $('#ad-tags'),
      size: $('#ad-size'),
      scale: $('#ad-scale'),
      turn: $('#ad-turn'),
      creature: $('#ad-creature'),
      accent: $('#ad-accent'),
      solid: $('#ad-solid'),
      style: $('#ad-style'),
      idle: $('#ad-idle'),
      inPlace: $('#ad-inplace'),
    };
    this.adForm = f;
    $('#ad-add-anim').addEventListener('click', () => $('#ad-anim-file').click());
    $('#ad-anim-file').addEventListener('change', async (e) => {
      const files = [...e.target.files];
      e.target.value = '';
      const id = this.editingAsset;
      if (!files.length || !id) return;
      $('#ad-add-anim').disabled = true;
      try {
        const n = await this.library.addAnimationFiles(id, files);
        this.toast(n ? `Added ${n} animation${n > 1 ? 's' : ''}` : 'Those animations are already there');
        if (this.editingAsset === id) this.fillAnimFields(this.library.records.get(id));
      } catch (err) {
        this.toast(err.message || String(err));
      } finally {
        $('#ad-add-anim').disabled = false;
      }
    });
    $('#ad-style').innerHTML = Object.entries(IMAGE_STYLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');

    const preview = () => {
      if (!this.editingAsset) return;
      $('#ad-preview').src = this.library.previewThumb(this.editingAsset, this.readAssetForm()) || '';
      $('#ad-scale-value').textContent = `${Math.round(Number(f.scale.value) * 100)}%`;
    };
    for (const el of Object.values(f)) el.addEventListener('input', preview);

    $('#ad-cancel').addEventListener('click', () => d.close());
    $('#ad-save').addEventListener('click', async () => {
      const id = this.editingAsset;
      d.close();
      await this.library.update(id, this.readAssetForm());
      this.toast('Asset updated');
    });
    $('#ad-delete').addEventListener('click', async () => {
      const id = this.editingAsset;
      const a = getAsset(id);
      const used = [...this.state.pieces.values()].filter((p) => p.assetId === id).length;
      const msg = used
        ? `Delete "${a.name}" from your library? ${used} piece${used > 1 ? 's' : ''} on the table use${used > 1 ? '' : 's'} it and will show as a grey box.`
        : `Delete "${a.name}" from your library?`;
      if (!window.confirm(msg)) return;
      d.close();
      await this.library.remove(id);
      this.toast(`Deleted "${a.name}"`);
    });
  }

  readAssetForm() {
    const f = this.adForm;
    return {
      name: f.name.value.trim() || 'Asset',
      category: f.category.value.trim() || 'My assets',
      tags: f.tags.value.split(',').map((t) => t.trim()).filter(Boolean),
      size: Number(f.size.value) || 1,
      scale: Number(f.scale.value) || 1,
      turn: Number(f.turn.value) || 0,
      creature: f.creature.checked,
      accent: f.accent.value,
      solid: f.solid.checked,
      style: f.style.value,
      ...(this.library.records.get(this.editingAsset)?.kind === 'image' ? {} : {
        idle: f.idle.value || null,
        inPlace: f.inPlace.checked,
      }),
    };
  }

  fillAnimFields(rec) {
    const clips = rec.clips || [];
    const f = this.adForm;
    f.idle.innerHTML = ['<option value="">Nothing (stand still)</option>', ...clips.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)].join('');
    f.idle.value = rec.idle && clips.includes(rec.idle) ? rec.idle : '';
    f.idle.disabled = !clips.length;
    f.inPlace.checked = rec.inPlace !== false;
    $('#ad-anim-count').textContent = clips.length ? `(${clips.length})` : '(none yet)';
  }

  async openAssetDialog(id) {
    const rec = this.library.records.get(id);
    if (!rec) return;
    this.editingAsset = id;
    const f = this.adForm;
    f.name.value = rec.name;
    f.category.value = rec.category;
    f.tags.value = (rec.tags || []).join(', ');
    f.size.value = String(rec.size);
    f.scale.value = String(rec.scale || 1);
    f.turn.value = String(rec.turn || 0);
    f.creature.checked = !!rec.creature;
    f.accent.value = rec.accent || '#d9a441';
    f.solid.checked = !!rec.solid;
    f.style.value = rec.style || 'standee';
    this.fillAnimFields(rec);
    $('#ad-category-options').innerHTML = categories().map((c) => `<option value="${esc(c)}">`).join('');
    this.assetDialog.classList.toggle('is-image', rec.kind === 'image');
    $('#ad-preview').src = rec.thumb || '';
    $('#ad-scale-value').textContent = `${Math.round((rec.scale || 1) * 100)}%`;
    this.assetDialog.showModal();
    await this.library.ensureLoaded(id);
    $('#ad-preview').src = this.library.previewThumb(id, this.readAssetForm()) || rec.thumb || '';
  }
}

// Rotation 0 faces "south" (towards the viewer in the default view).
function facingText(rot) {
  const names = ['South', 'South-east', 'East', 'North-east', 'North', 'North-west', 'West', 'South-west'];
  const i = Math.round((((rot % 360) + 360) % 360) / 45) % 8;
  return `${names[i]} (${Math.round(rot)}°)`;
}
