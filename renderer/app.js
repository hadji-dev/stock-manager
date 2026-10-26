'use strict';

/* =========================================================
   Utilitaires
   ========================================================= */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf = (n, opts) => Number(n || 0).toLocaleString('fr-FR', opts);
const fmtInt = n => nf(n, { maximumFractionDigits: 0 });
const fmtQty = n => nf(n, { maximumFractionDigits: 3 });
const fmtMoney = n => `${nf(n, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} DT`;
const fmtDate = s => (s ? s.split('-').reverse().join('/') : '');
const sum = (list, f) => list.reduce((a, x) => a + (typeof f === 'function' ? f(x) : x[f]), 0);

function localDate(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDate(d);
}

const LOGO = `<svg viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">
  <rect x="14" y="3" width="12" height="7" rx="1"/>
  <rect x="7" y="12" width="12" height="7" rx="1"/><rect x="21" y="12" width="12" height="7" rx="1"/>
  <rect x="14" y="21" width="12" height="7" rx="1"/>
  <path d="M3 37l9-6 8 4 8-7 9 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="12" cy="31" r="2"/><circle cx="20" cy="35" r="2"/><circle cx="28" cy="28" r="2"/>
</svg>`;

const ICON = {
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  adjust: '<svg viewBox="0 0 24 24"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/></svg>',
  cancel: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>',
};

const STATUS = { ok: ['OK', 'ok'], low: ['Stock bas', 'warn'], out: ['Rupture', 'danger'] };
const MOVE_TYPES = {
  production: ['Production', 'info'],
  consommation: ['Consommation', 'violet'],
  vente: ['Vente', 'ok'],
  achat: ['Achat', 'teal'],
  ajustement: ['Ajustement', 'neutral'],
  annulation: ['Annulation', 'warn'],
};

/* =========================================================
   État et accès aux données
   ========================================================= */

let DB = null;
let current = 'dashboard';
const ui = {
  mov: { type: '', item: '', from: '', to: '', q: '' },
  prodProduct: '',
};

const byId = (col, id) => DB[col].find(x => x.id === Number(id));
const unitOf = (itemType, item) => (itemType === 'product' ? 'pcs' : item.unit);
const stockStatus = item => (item.stock <= 0 ? 'out' : item.stock <= item.threshold ? 'low' : 'ok');
const badge = ([label, cls]) => `<span class="badge ${cls}">${esc(label)}</span>`;
const statusBadge = item => badge(STATUS[stockStatus(item)]);
const sortedMoves = () => [...DB.movements].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

function alertItems() {
  return [
    ...DB.materials.map(m => ({ kind: 'material', item: m })),
    ...DB.products.map(p => ({ kind: 'product', item: p })),
  ].filter(a => stockStatus(a.item) !== 'ok');
}

async function call(method, payload) {
  const r = await window.api.db(method, payload);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

// Exécute une opération, recharge les données, réaffiche la page et notifie.
async function act(method, payload, success) {
  const result = await call(method, payload);
  DB = await call('snapshot');
  render();
  if (success) toast(typeof success === 'function' ? success(result) : success);
  return result;
}

/* =========================================================
   Composants d'interface
   ========================================================= */

function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3500);
}

function attrs(o) {
  return Object.entries(o).filter(([, v]) => v != null && v !== false)
    .map(([k, v]) => (v === true ? k : `${k}="${esc(v)}"`)).join(' ');
}

function field(label, name, value = '', o = {}) {
  const a = attrs({ type: o.type || 'text', name, value, step: o.step, min: o.min, placeholder: o.placeholder, readonly: o.readonly, list: o.list });
  return `<label class="field ${o.full ? 'full' : ''}"><span>${esc(label)}${o.required ? ' *' : ''}</span><input ${a}></label>`;
}

function options(list, selected) {
  return list.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(selected ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
}

function selectField(label, name, list, selected, o = {}) {
  return `<label class="field ${o.full ? 'full' : ''}"><span>${esc(label)}${o.required ? ' *' : ''}</span><select name="${name}">${options(list, selected)}</select></label>`;
}

function iconBtn(icon, action, data, title, cls = '') {
  const d = Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
  return `<button type="button" class="icon-btn ${cls}" data-action="${action}" ${d} title="${esc(title)}" aria-label="${esc(title)}">${ICON[icon]}</button>`;
}

const emptyRow = (cols, msg) => `<tr><td colspan="${cols}" class="empty">${esc(msg)}</td></tr>`;
const searchBox = (table, placeholder) => `<input type="search" class="search" data-filter="${table}" placeholder="${esc(placeholder)}">`;
const formData = form => Object.fromEntries(new FormData(form));

function stockBar(item) {
  const st = stockStatus(item);
  const pct = item.threshold > 0 ? Math.min(100, (item.stock / (item.threshold * 3)) * 100) : 100;
  return `<div class="stock-bar ${st === 'ok' ? '' : st === 'low' ? 'warn' : 'danger'}"><span style="width:${pct.toFixed(0)}%"></span></div>`;
}

function openModal({ title, body, submitLabel = 'Enregistrer', danger = false, wide = false, onMount, onSubmit }) {
  const root = $('#modal-root');
  root.innerHTML = `
    <div class="modal-backdrop">
      <form class="modal ${wide ? 'wide' : ''}" novalidate>
        <header><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Fermer">×</button></header>
        <div class="modal-body">${body}</div>
        <div class="modal-error" hidden></div>
        <footer>
          <button type="button" class="btn ghost" data-close>Annuler</button>
          <button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(submitLabel)}</button>
        </footer>
      </form>
    </div>`;
  const form = $('form', root);
  const errBox = $('.modal-error', root);
  const onKey = e => { if (e.key === 'Escape') close(); };
  const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  document.addEventListener('keydown', onKey);
  $$('[data-close]', root).forEach(b => (b.onclick = close));
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    errBox.hidden = true;
    btn.disabled = true;
    try {
      await onSubmit(form);
      close();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      btn.disabled = false;
    }
  };
  onMount?.(form);
  $('.modal-body input:not([readonly]), .modal-body select', form)?.focus();
}

function confirmAction(title, message, label, fn) {
  openModal({ title, body: `<p style="margin:0">${esc(message)}</p>`, submitLabel: label, danger: true, onSubmit: fn });
}

/* =========================================================
   Tableau de bord
   ========================================================= */

function kpi(label, value, sub, cls = '') {
  return `<div class="kpi ${cls}"><div class="kpi-label">${esc(label)}</div><div class="kpi-value">${value}</div><div class="kpi-sub">${esc(sub)}</div></div>`;
}

function viewDashboard() {
  const today = localDate();
  const weekStart = daysAgo(6);
  const prodWeek = DB.productions.filter(p => p.date >= weekStart);
  const salesToday = DB.sales.filter(s => s.date === today && s.status === 'validée');
  const salesWeek = DB.sales.filter(s => s.date >= weekStart && s.status === 'validée');
  const alerts = alertItems();

  const alertRows = alerts.map(({ kind, item }) => `
    <tr>
      <td><div class="strong">${esc(item.name)}</div><small>${kind === 'product' ? 'Produit fini' : 'Matière première'} · ${esc(item.ref)}</small></td>
      <td class="num">${fmtQty(item.stock)} <small>${esc(unitOf(kind, item))}</small></td>
      <td class="num">${fmtQty(item.threshold)}</td>
      <td>${statusBadge(item)}</td>
      <td class="actions">${kind === 'product'
        ? `<button class="btn small" data-action="go-production" data-id="${item.id}">Produire</button>`
        : `<button class="btn small" data-action="purchase-form" data-material="${item.id}">Commander</button>`}</td>
    </tr>`).join('');

  const productRows = DB.products.map(p => `
    <tr>
      <td><div class="strong">${esc(p.name)}</div><small>${esc(p.ref)}</small></td>
      <td class="num">${fmtInt(p.stock)} <small>pcs</small>${stockBar(p)}</td>
      <td class="num">${fmtMoney(p.stock * p.price)}</td>
      <td>${statusBadge(p)}</td>
    </tr>`).join('');

  return `
    <div class="kpis">
      ${kpi('Agglos en stock', fmtInt(sum(DB.products, 'stock')), `pièces, ${DB.products.length} produits`)}
      ${kpi('Valeur du stock', fmtMoney(sum(DB.products, p => p.stock * p.price)), 'produits finis, au prix de vente')}
      ${kpi('Production (7 jours)', fmtInt(sum(prodWeek, 'qty')), `${prodWeek.length} ordre(s) de fabrication`)}
      ${kpi("Ventes aujourd'hui", fmtMoney(sum(salesToday, 'total')), `${salesToday.length} BL · 7 j : ${fmtMoney(sum(salesWeek, 'total'))}`)}
      ${kpi('Alertes de stock', alerts.length, alerts.length ? 'articles sous le seuil' : 'tout est en ordre', alerts.length ? 'danger' : 'okay')}
    </div>

    <div class="grid-2">
      <section class="card">
        <header><h3>Alertes de stock</h3></header>
        ${alerts.length
          ? `<table class="table"><thead><tr><th>Article</th><th class="num">Stock</th><th class="num">Seuil</th><th>État</th><th></th></tr></thead><tbody>${alertRows}</tbody></table>`
          : '<div class="empty-state">Tous les stocks sont au-dessus de leur seuil d\'alerte.</div>'}
      </section>
      <section class="card">
        <header><h3>Stock des produits finis</h3><button class="btn small ghost" data-action="go" data-view="products">Voir tout</button></header>
        <table class="table"><thead><tr><th>Produit</th><th class="num">Stock</th><th class="num">Valeur</th><th>État</th></tr></thead>
        <tbody>${productRows || emptyRow(4, 'Aucun produit')}</tbody></table>
      </section>
    </div>

    <section class="card flush">
      <header><h3>Derniers mouvements</h3><button class="btn small ghost" data-action="go" data-view="movements">Historique complet</button></header>
      <table class="table" style="margin-top:12px">${movesHead()}<tbody>${movesRows(sortedMoves().slice(0, 10)) || emptyRow(8, 'Aucun mouvement')}</tbody></table>
    </section>`;
}

/* =========================================================
   Mouvements de stock
   ========================================================= */

function movesHead() {
  return '<thead><tr><th>Date</th><th>N° doc.</th><th>Type</th><th>Article</th><th class="num">Quantité</th><th class="num">Stock après</th><th>Tiers</th><th>Remarque</th></tr></thead>';
}

function moveItemName(m) {
  return (m.itemType === 'product' ? byId('products', m.itemId) : byId('materials', m.itemId))?.name || m.itemName;
}

function movesRows(list) {
  return list.map(m => `
    <tr>
      <td>${fmtDate(m.date)}</td>
      <td class="mono">${esc(m.ref || '—')}</td>
      <td>${badge(MOVE_TYPES[m.type] || [m.type, 'neutral'])}</td>
      <td>${esc(moveItemName(m))}</td>
      <td class="num ${m.qty < 0 ? 'neg' : 'pos'}">${m.qty > 0 ? '+' : ''}${fmtQty(m.qty)} <small>${esc(m.unit)}</small></td>
      <td class="num">${fmtQty(m.balance)}</td>
      <td>${esc(m.party)}</td>
      <td class="muted">${esc(m.note)}</td>
    </tr>`).join('');
}

function filteredMoves() {
  const f = ui.mov;
  const q = f.q.trim().toLowerCase();
  return sortedMoves().filter(m =>
    (!f.type || m.type === f.type) &&
    (!f.item || m.itemType === f.item) &&
    (!f.from || m.date >= f.from) &&
    (!f.to || m.date <= f.to) &&
    (!q || [moveItemName(m), m.ref, m.party, m.note].join(' ').toLowerCase().includes(q)));
}

function viewMovements() {
  const f = ui.mov;
  const types = [{ value: '', label: 'Tous les types' }, ...Object.entries(MOVE_TYPES).map(([value, [label]]) => ({ value, label }))];
  const items = [{ value: '', label: 'Tous les articles' }, { value: 'product', label: 'Produits finis' }, { value: 'material', label: 'Matières premières' }];
  return `
    <div class="toolbar">
      <select data-mov="type">${options(types, f.type)}</select>
      <select data-mov="item">${options(items, f.item)}</select>
      <label>Du <input type="date" data-mov="from" value="${esc(f.from)}"></label>
      <label>au <input type="date" data-mov="to" value="${esc(f.to)}"></label>
      <input type="search" class="search" data-mov="q" value="${esc(f.q)}" placeholder="Article, N° de document, tiers…">
      <span class="spacer"></span>
      <span class="muted" id="mov-count"></span>
    </div>
    <section class="card flush"><table class="table">${movesHead()}<tbody id="mov-body"></tbody></table></section>`;
}

function mountMovements() {
  const fill = () => {
    const list = filteredMoves();
    $('#mov-body').innerHTML = movesRows(list) || emptyRow(8, 'Aucun mouvement ne correspond aux filtres.');
    $('#mov-count').textContent = `${list.length} mouvement(s)`;
  };
  $$('[data-mov]').forEach(el => el.addEventListener('input', () => { ui.mov[el.dataset.mov] = el.value; fill(); }));
  fill();
}

function csv(rows) {
  const cell = v => {
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map(r => r.map(cell).join(';')).join('\r\n');
}

async function exportCsv(name, rows) {
  const r = await window.api.saveFile({ defaultName: `${name}-${localDate()}.csv`, content: csv(rows), ext: 'csv', label: 'Fichier CSV (Excel)' });
  if (!r.ok) return toast(r.error, 'error');
  if (r.data) toast('Fichier exporté.');
}

/* =========================================================
   Produits finis
   ========================================================= */

function recipeText(p) {
  if (!p.recipe.length) return '<span class="muted">Non défini</span>';
  return p.recipe.map(r => {
    const m = byId('materials', r.materialId);
    return m ? `${fmtQty(r.qty)} ${esc(m.unit)} ${esc(m.name.split(' ')[0].toLowerCase())}` : '';
  }).filter(Boolean).join(' · ');
}

function viewProducts() {
  const rows = DB.products.map(p => `
    <tr>
      <td class="mono">${esc(p.ref)}</td>
      <td class="strong">${esc(p.name)}</td>
      <td>${esc(p.dimensions)}</td>
      <td class="num">${fmtMoney(p.price)}</td>
      <td class="num strong">${fmtInt(p.stock)}</td>
      <td class="num">${fmtInt(p.threshold)}</td>
      <td>${statusBadge(p)}</td>
      <td><small>${recipeText(p)}</small></td>
      <td class="actions">
        ${iconBtn('edit', 'product-form', { id: p.id }, 'Modifier')}
        ${iconBtn('adjust', 'adjust', { type: 'product', id: p.id }, 'Ajuster le stock (inventaire)')}
        ${iconBtn('trash', 'product-delete', { id: p.id }, 'Supprimer', 'danger')}
      </td>
    </tr>`).join('');
  return `
    <div class="toolbar">${searchBox('t-products', 'Rechercher un produit…')}<span class="spacer"></span>
      <button class="btn" data-action="print-stock">${ICON.print} Imprimer l'état du stock</button>
      <button class="btn primary" data-action="product-form">+ Nouveau produit</button>
    </div>
    <section class="card flush"><table class="table" id="t-products">
      <thead><tr><th>Réf.</th><th>Désignation</th><th>Dimensions</th><th class="num">Prix unitaire</th><th class="num">Stock (pcs)</th><th class="num">Seuil</th><th>État</th><th>Dosage par pièce</th><th></th></tr></thead>
      <tbody>${rows || emptyRow(9, 'Aucun produit. Cliquez sur « Nouveau produit » pour commencer.')}</tbody>
    </table></section>`;
}

function productForm({ id }) {
  const p = id ? byId('products', id) : { ref: '', name: '', dimensions: '', price: '', threshold: '', recipe: [] };
  const dose = mid => p.recipe.find(r => r.materialId === mid)?.qty ?? '';
  openModal({
    title: id ? `Modifier « ${p.name} »` : 'Nouveau produit',
    wide: true,
    body: `
      <div class="form-grid three">
        ${field('Référence', 'ref', p.ref, { required: true, placeholder: 'AGG-20' })}
        ${field('Désignation', 'name', p.name, { required: true, placeholder: 'Agglo creux 20' })}
        ${field('Dimensions', 'dimensions', p.dimensions, { placeholder: '20 × 20 × 50 cm' })}
        ${field('Prix de vente (DT / pièce)', 'price', p.price, { type: 'number', step: '0.001', min: 0, required: true })}
        ${field("Seuil d'alerte (pcs)", 'threshold', p.threshold, { type: 'number', step: 1, min: 0, required: true })}
        ${id ? '' : field('Stock initial (pcs)', 'stock', 0, { type: 'number', step: 1, min: 0 })}
      </div>
      <h4>Dosage par pièce</h4>
      <p class="hint">Quantité de chaque matière première consommée pour fabriquer <strong>une</strong> pièce. Laissez vide si la matière n'est pas utilisée.</p>
      <div class="form-grid three">
        ${DB.materials.map(m => field(`${m.name} (${m.unit})`, `dose_${m.id}`, dose(m.id), { type: 'number', step: 'any', min: 0 })).join('') || '<p class="muted">Ajoutez d\'abord des matières premières.</p>'}
      </div>`,
    onSubmit: async form => {
      const f = formData(form);
      await act('saveProduct', {
        ...f,
        id,
        recipe: DB.materials.map(m => ({ materialId: m.id, qty: f[`dose_${m.id}`] })),
      }, id ? 'Produit modifié.' : 'Produit ajouté.');
    },
  });
}

/* =========================================================
   Matières premières
   ========================================================= */

function viewMaterials() {
  const rows = DB.materials.map(m => `
    <tr>
      <td class="mono">${esc(m.ref)}</td>
      <td class="strong">${esc(m.name)}</td>
      <td>${esc(m.unit)}</td>
      <td class="num">${fmtMoney(m.cost)}</td>
      <td class="num strong">${fmtQty(m.stock)}${stockBar(m)}</td>
      <td class="num">${fmtQty(m.threshold)}</td>
      <td class="num">${fmtMoney(m.stock * m.cost)}</td>
      <td>${statusBadge(m)}</td>
      <td class="actions">
        <button class="btn small" data-action="purchase-form" data-material="${m.id}">Réception</button>
        ${iconBtn('edit', 'material-form', { id: m.id }, 'Modifier')}
        ${iconBtn('adjust', 'adjust', { type: 'material', id: m.id }, 'Ajuster le stock (inventaire)')}
        ${iconBtn('trash', 'material-delete', { id: m.id }, 'Supprimer', 'danger')}
      </td>
    </tr>`).join('');
  return `
    <div class="toolbar">${searchBox('t-materials', 'Rechercher une matière…')}<span class="spacer"></span>
      <span class="muted">Valeur totale : <strong>${fmtMoney(sum(DB.materials, m => m.stock * m.cost))}</strong></span>
      <button class="btn primary" data-action="material-form">+ Nouvelle matière</button>
    </div>
    <section class="card flush"><table class="table" id="t-materials">
      <thead><tr><th>Réf.</th><th>Désignation</th><th>Unité</th><th class="num">Coût unitaire</th><th class="num">Stock</th><th class="num">Seuil</th><th class="num">Valeur</th><th>État</th><th></th></tr></thead>
      <tbody>${rows || emptyRow(9, 'Aucune matière première.')}</tbody>
    </table></section>`;
}

function materialForm({ id }) {
  const m = id ? byId('materials', id) : { ref: '', name: '', unit: '', cost: '', threshold: '' };
  openModal({
    title: id ? `Modifier « ${m.name} »` : 'Nouvelle matière première',
    body: `
      <div class="form-grid">
        ${field('Référence', 'ref', m.ref, { required: true, placeholder: 'MP-CIM' })}
        ${field('Désignation', 'name', m.name, { required: true, placeholder: 'Ciment CEM II 32,5' })}
        ${field('Unité', 'unit', m.unit, { required: true, placeholder: 'kg, m³, L, sac…', list: 'units' })}
        ${field('Coût unitaire (DT)', 'cost', m.cost, { type: 'number', step: '0.001', min: 0, required: true })}
        ${field("Seuil d'alerte", 'threshold', m.threshold, { type: 'number', step: 'any', min: 0, required: true })}
        ${id ? '' : field('Stock initial', 'stock', 0, { type: 'number', step: 'any', min: 0 })}
      </div>
      <datalist id="units"><option value="kg"><option value="t"><option value="m³"><option value="L"><option value="sac"><option value="pcs"></datalist>`,
    onSubmit: async form => {
      await act('saveMaterial', { ...formData(form), id }, id ? 'Matière modifiée.' : 'Matière ajoutée.');
    },
  });
}

/* =========================================================
   Inventaire (ajustement)
   ========================================================= */

function adjustForm({ type, id }) {
  const item = type === 'product' ? byId('products', id) : byId('materials', id);
  const unit = unitOf(type, item);
  openModal({
    title: `Inventaire — ${item.name}`,
    submitLabel: 'Enregistrer l\'ajustement',
    body: `
      <p class="hint">Saisissez la quantité réellement comptée. L'écart sera enregistré comme mouvement d'ajustement.</p>
      <div class="form-grid">
        ${field(`Stock théorique (${unit})`, 'current', fmtQty(item.stock), { readonly: true })}
        ${field(`Stock compté (${unit})`, 'counted', '', { type: 'number', step: type === 'product' ? 1 : 'any', min: 0, required: true })}
        ${field('Motif', 'note', '', { full: true, placeholder: 'Inventaire mensuel, casse, perte…' })}
      </div>
      <div class="note info" id="adj-diff" hidden></div>`,
    onMount: form => {
      form.elements.counted.addEventListener('input', () => {
        const v = form.elements.counted.value;
        const box = $('#adj-diff', form);
        box.hidden = v === '';
        const d = Math.round((Number(v) - item.stock) * 1000) / 1000;
        box.textContent = `Écart : ${d > 0 ? '+' : ''}${fmtQty(d)} ${unit}`;
      });
    },
    onSubmit: async form => {
      const f = formData(form);
      await act('adjustStock', { itemType: type, itemId: id, counted: f.counted, note: f.note }, 'Stock ajusté.');
    },
  });
}

/* =========================================================
   Production
   ========================================================= */

function viewProduction() {
  const productOpts = DB.products.map(p => ({ value: p.id, label: `${p.ref} — ${p.name}` }));
  const rows = [...DB.productions].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).map(p => `
    <tr>
      <td class="mono">${esc(p.number)}</td>
      <td>${fmtDate(p.date)}</td>
      <td class="strong">${esc(byId('products', p.productId)?.name || p.productName)}</td>
      <td class="num pos">+${fmtInt(p.qty)} <small>pcs</small></td>
      <td><small>${p.consumption.map(c => `${fmtQty(c.qty)} ${esc(c.unit)} ${esc(c.name.split(' ')[0].toLowerCase())}`).join(' · ') || '—'}</small></td>
      <td class="muted">${esc(p.note)}</td>
    </tr>`).join('');

  return `
    <div class="grid-side">
      <section class="card">
        <header><h3>Nouvel ordre de fabrication</h3></header>
        ${DB.products.length ? `
        <form id="prod-form" class="stack" novalidate>
          ${selectField('Produit fabriqué', 'productId', productOpts, ui.prodProduct)}
          <div class="form-grid">
            ${field('Quantité (pcs)', 'qty', '', { type: 'number', step: 1, min: 1, required: true, placeholder: 'ex. 1200' })}
            ${field('Date', 'date', localDate(), { type: 'date', required: true })}
          </div>
          ${field('Remarque', 'note', '', { placeholder: 'Presse, équipe, observations…' })}
          <div id="prod-preview"></div>
          <div class="form-error" hidden></div>
          <button class="btn primary" type="submit">Enregistrer la production</button>
        </form>` : '<div class="empty-state">Ajoutez d\'abord un produit fini.</div>'}
      </section>
      <section class="card flush">
        <header><h3>Historique de production</h3><span class="muted">${DB.productions.length} ordre(s)</span></header>
        <table class="table" style="margin-top:12px">
          <thead><tr><th>N° OF</th><th>Date</th><th>Produit</th><th class="num">Quantité</th><th>Matières consommées</th><th>Remarque</th></tr></thead>
          <tbody>${rows || emptyRow(6, 'Aucune production enregistrée.')}</tbody>
        </table>
      </section>
    </div>`;
}

function productionPreview(form) {
  const p = byId('products', form.elements.productId.value);
  const qty = Math.max(0, Number(form.elements.qty.value) || 0);
  if (!p) return '';
  if (!p.recipe.length) {
    return '<div class="note warn">Aucun dosage défini pour ce produit : aucune matière ne sera déduite du stock.</div>';
  }
  const rows = p.recipe.map(r => {
    const m = byId('materials', r.materialId);
    if (!m) return '';
    const need = Math.round(r.qty * qty * 1000) / 1000;
    const ok = need <= m.stock;
    return `<tr><td>${esc(m.name)}</td><td class="num">${fmtQty(need)} ${esc(m.unit)}</td><td class="num">${fmtQty(m.stock)} ${esc(m.unit)}</td><td>${badge(ok ? ['OK', 'ok'] : ['Insuffisant', 'danger'])}</td></tr>`;
  }).join('');
  const maxPossible = Math.min(...p.recipe.map(r => Math.floor((byId('materials', r.materialId)?.stock || 0) / r.qty)));
  return `
    <div class="preview"><table class="table">
      <thead><tr><th>Matière</th><th class="num">Besoin</th><th class="num">Disponible</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="hint" style="margin-top:6px">Production maximale possible avec le stock actuel : <strong>${fmtInt(maxPossible)} pcs</strong></div>`;
}

function mountProduction() {
  const form = $('#prod-form');
  if (!form) return;
  const refresh = () => { $('#prod-preview').innerHTML = productionPreview(form); };
  form.addEventListener('input', refresh);
  form.addEventListener('change', () => { ui.prodProduct = form.elements.productId.value; refresh(); });
  refresh();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    err.hidden = true;
    try {
      ui.prodProduct = form.elements.productId.value;
      await act('addProduction', formData(form), n => `Production ${n} enregistrée.`);
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });
}

/* =========================================================
   Ventes / bons de livraison
   ========================================================= */

function viewSales() {
  const rows = [...DB.sales].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).map(s => `
    <tr class="${s.status === 'annulée' ? 'cancelled' : ''}">
      <td class="mono">${esc(s.number)}</td>
      <td>${fmtDate(s.date)}</td>
      <td class="strong">${esc(s.clientName)}</td>
      <td><small>${s.lines.map(l => `${esc(l.ref)} × ${fmtInt(l.qty)}`).join(' · ')}</small></td>
      <td class="num strong">${fmtMoney(s.total)}</td>
      <td>${badge(s.status === 'validée' ? ['Validée', 'ok'] : ['Annulée', 'neutral'])}</td>
      <td class="actions">
        ${iconBtn('print', 'sale-print', { id: s.id }, 'Imprimer le bon de livraison')}
        ${s.status === 'validée' ? iconBtn('cancel', 'sale-cancel', { id: s.id }, 'Annuler la vente', 'danger') : ''}
      </td>
    </tr>`).join('');
  const valid = DB.sales.filter(s => s.status === 'validée');
  const month = localDate().slice(0, 7);
  return `
    <div class="toolbar">${searchBox('t-sales', 'N° BL, client, produit…')}<span class="spacer"></span>
      <span class="muted">CA du mois : <strong>${fmtMoney(sum(valid.filter(s => s.date.startsWith(month)), 'total'))}</strong></span>
      <button class="btn primary" data-action="sale-form">+ Nouvelle vente</button>
    </div>
    <section class="card flush"><table class="table" id="t-sales">
      <thead><tr><th>N° BL</th><th>Date</th><th>Client</th><th>Articles</th><th class="num">Total</th><th>Statut</th><th></th></tr></thead>
      <tbody>${rows || emptyRow(7, 'Aucune vente enregistrée.')}</tbody>
    </table></section>`;
}

function saleLineRow() {
  const opts = [{ value: '', label: '— Choisir un produit —' }, ...DB.products.map(p => ({ value: p.id, label: `${p.ref} — ${p.name}` }))];
  return `
    <tr>
      <td style="width:40%"><select name="l_product">${options(opts, '')}</select></td>
      <td class="num" data-avail>—</td>
      <td style="width:15%"><input name="l_qty" type="number" min="1" step="1"></td>
      <td style="width:15%"><input name="l_price" type="number" min="0" step="0.001"></td>
      <td class="num" data-line-total>—</td>
      <td><button type="button" class="icon-btn danger" data-remove-line title="Retirer la ligne">×</button></td>
    </tr>`;
}

function saleForm() {
  if (!DB.products.length) return toast('Ajoutez d\'abord un produit.', 'error');
  const clientOpts = [{ value: '', label: 'Client comptoir (passager)' }, ...DB.clients.map(c => ({ value: c.id, label: c.name }))];
  openModal({
    title: 'Nouvelle vente — bon de livraison',
    wide: true,
    submitLabel: 'Valider la vente',
    body: `
      <div class="form-grid">
        ${selectField('Client', 'clientId', clientOpts, '')}
        ${field('Date', 'date', localDate(), { type: 'date', required: true })}
      </div>
      <table class="table lines">
        <thead><tr><th>Produit</th><th class="num">Disponible</th><th>Quantité</th><th>P.U. (DT)</th><th class="num">Total</th><th></th></tr></thead>
        <tbody></tbody>
      </table>
      <button type="button" class="btn small ghost" data-add-line>+ Ajouter un produit</button>
      <div style="margin-top:14px">${field('Remarque', 'note', '', { placeholder: 'Chantier, adresse de livraison, camion, chauffeur…' })}</div>
      <div class="total-box">Total : <strong data-total>${fmtMoney(0)}</strong></div>`,
    onMount: form => {
      const body = $('tbody', form);
      const recalc = () => {
        let total = 0;
        $$('tr', body).forEach(tr => {
          const p = byId('products', $('[name=l_product]', tr).value);
          const qty = Number($('[name=l_qty]', tr).value) || 0;
          const price = Number($('[name=l_price]', tr).value) || 0;
          $('[data-avail]', tr).innerHTML = p ? `${fmtInt(p.stock)} <small>pcs</small>` : '—';
          $('[data-avail]', tr).classList.toggle('neg', !!p && qty > p.stock);
          $('[data-line-total]', tr).textContent = p ? fmtMoney(qty * price) : '—';
          total += qty * price;
        });
        $('[data-total]', form).textContent = fmtMoney(total);
      };
      const addLine = () => { body.insertAdjacentHTML('beforeend', saleLineRow()); recalc(); };
      $('[data-add-line]', form).onclick = addLine;
      body.addEventListener('change', e => {
        if (e.target.name === 'l_product') {
          const p = byId('products', e.target.value);
          const tr = e.target.closest('tr');
          $('[name=l_price]', tr).value = p ? p.price.toFixed(3) : '';
          if (p && !$('[name=l_qty]', tr).value) $('[name=l_qty]', tr).focus();
        }
        recalc();
      });
      body.addEventListener('input', recalc);
      body.addEventListener('click', e => {
        if (e.target.closest('[data-remove-line]')) { e.target.closest('tr').remove(); recalc(); }
      });
      addLine();
    },
    onSubmit: async form => {
      const lines = $$('tbody tr', form).map(tr => ({
        productId: $('[name=l_product]', tr).value,
        qty: $('[name=l_qty]', tr).value,
        price: $('[name=l_price]', tr).value,
      }));
      const f = formData(form);
      const number = await act('addSale', { clientId: f.clientId, date: f.date, note: f.note, lines }, n => `Vente ${n} enregistrée.`);
      const sale = DB.sales.find(s => s.number === number);
      if (sale) setTimeout(() => offerPrint(sale), 0);
    },
  });
}

function offerPrint(sale) {
  openModal({
    title: `Vente ${sale.number} enregistrée`,
    body: `<p style="margin:0">Total : <strong>${fmtMoney(sale.total)}</strong>. Voulez-vous imprimer le bon de livraison ?</p>`,
    submitLabel: 'Imprimer le BL',
    onSubmit: async () => printSale(sale.id),
  });
}

/* =========================================================
   Approvisionnement (réceptions de matières premières)
   ========================================================= */

function viewPurchases() {
  const rows = [...DB.purchases].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).map(p => `
    <tr>
      <td class="mono">${esc(p.number)}</td>
      <td>${fmtDate(p.date)}</td>
      <td class="strong">${esc(p.supplierName)}</td>
      <td>${esc(byId('materials', p.materialId)?.name || p.materialName)}</td>
      <td class="num pos">+${fmtQty(p.qty)} <small>${esc(p.unit)}</small></td>
      <td class="num">${fmtMoney(p.unitCost)}</td>
      <td class="num strong">${fmtMoney(p.total)}</td>
      <td class="muted">${esc(p.note)}</td>
    </tr>`).join('');
  const month = localDate().slice(0, 7);
  return `
    <div class="toolbar">${searchBox('t-purchases', 'N° BR, fournisseur, matière…')}<span class="spacer"></span>
      <span class="muted">Achats du mois : <strong>${fmtMoney(sum(DB.purchases.filter(p => p.date.startsWith(month)), 'total'))}</strong></span>
      <button class="btn primary" data-action="purchase-form">+ Nouvelle réception</button>
    </div>
    <section class="card flush"><table class="table" id="t-purchases">
      <thead><tr><th>N° BR</th><th>Date</th><th>Fournisseur</th><th>Matière</th><th class="num">Quantité</th><th class="num">Coût unitaire</th><th class="num">Total</th><th>Remarque</th></tr></thead>
      <tbody>${rows || emptyRow(8, 'Aucune réception enregistrée.')}</tbody>
    </table></section>`;
}

function purchaseForm({ material }) {
  if (!DB.materials.length) return toast('Ajoutez d\'abord une matière première.', 'error');
  const first = byId('materials', material) || DB.materials[0];
  const supplierOpts = [{ value: '', label: '— Non précisé —' }, ...DB.suppliers.map(s => ({ value: s.id, label: s.name }))];
  const materialOpts = DB.materials.map(m => ({ value: m.id, label: `${m.name} (${m.unit})` }));
  openModal({
    title: 'Réception de matière première',
    submitLabel: 'Enregistrer la réception',
    body: `
      <div class="form-grid">
        ${selectField('Fournisseur', 'supplierId', supplierOpts, DB.suppliers[0]?.id ?? '', { full: true })}
        ${selectField('Matière première', 'materialId', materialOpts, first.id, { full: true })}
        ${field('Quantité reçue', 'qty', '', { type: 'number', step: 'any', min: 0, required: true })}
        ${field('Coût unitaire (DT)', 'unitCost', first.cost, { type: 'number', step: '0.001', min: 0, required: true })}
        ${field('Date', 'date', localDate(), { type: 'date', required: true })}
        ${field('Remarque', 'note', '', { placeholder: 'N° facture fournisseur, camion…' })}
      </div>
      <div class="note info" style="margin-top:12px" data-info></div>`,
    onMount: form => {
      const el = form.elements;
      const info = () => {
        const m = byId('materials', el.materialId.value);
        const total = (Number(el.qty.value) || 0) * (Number(el.unitCost.value) || 0);
        $('[data-info]', form).innerHTML = `Stock actuel : <strong>${fmtQty(m.stock)} ${esc(m.unit)}</strong> · Montant de la réception : <strong>${fmtMoney(total)}</strong>`;
      };
      el.materialId.addEventListener('change', () => { el.unitCost.value = byId('materials', el.materialId.value).cost; info(); });
      form.addEventListener('input', info);
      info();
      setTimeout(() => el.qty.focus(), 0);
    },
    onSubmit: async form => {
      await act('addPurchase', formData(form), n => `Réception ${n} enregistrée.`);
    },
  });
}

/* =========================================================
   Clients et fournisseurs
   ========================================================= */

function viewParties(kind) {
  const isClient = kind === 'clients';
  const rows = DB[kind].map(p => {
    const docs = isClient
      ? DB.sales.filter(s => s.clientId === p.id && s.status === 'validée')
      : DB.purchases.filter(a => a.supplierId === p.id);
    return `
      <tr>
        <td class="strong">${esc(p.name)}</td>
        <td>${esc(p.phone)}</td>
        <td>${esc(p.address)}</td>
        <td class="mono">${esc(p.taxId)}</td>
        <td class="num">${docs.length}</td>
        <td class="num strong">${fmtMoney(sum(docs, 'total'))}</td>
        <td class="actions">
          ${iconBtn('edit', 'party-form', { kind, id: p.id }, 'Modifier')}
          ${iconBtn('trash', 'party-delete', { kind, id: p.id }, 'Supprimer', 'danger')}
        </td>
      </tr>`;
  }).join('');
  return `
    <div class="toolbar">${searchBox(`t-${kind}`, 'Rechercher…')}<span class="spacer"></span>
      <button class="btn primary" data-action="party-form" data-kind="${kind}">+ ${isClient ? 'Nouveau client' : 'Nouveau fournisseur'}</button>
    </div>
    <section class="card flush"><table class="table" id="t-${kind}">
      <thead><tr><th>Nom</th><th>Téléphone</th><th>Adresse</th><th>Matricule fiscal</th><th class="num">${isClient ? 'Ventes' : 'Réceptions'}</th><th class="num">${isClient ? "Chiffre d'affaires" : 'Total achats'}</th><th></th></tr></thead>
      <tbody>${rows || emptyRow(7, isClient ? 'Aucun client.' : 'Aucun fournisseur.')}</tbody>
    </table></section>`;
}

function partyForm({ kind, id }) {
  const p = id ? byId(kind, id) : { name: '', phone: '', address: '', taxId: '' };
  const noun = kind === 'clients' ? 'client' : 'fournisseur';
  openModal({
    title: id ? `Modifier « ${p.name} »` : `Nouveau ${noun}`,
    body: `
      <div class="form-grid">
        ${field('Nom / Raison sociale', 'name', p.name, { required: true, full: true })}
        ${field('Téléphone', 'phone', p.phone)}
        ${field('Matricule fiscal', 'taxId', p.taxId)}
        ${field('Adresse', 'address', p.address, { full: true })}
      </div>`,
    onSubmit: async form => {
      await act('saveParty', { ...formData(form), kind, id }, id ? 'Modifications enregistrées.' : `${noun[0].toUpperCase()}${noun.slice(1)} ajouté.`);
    },
  });
}

/* =========================================================
   Paramètres
   ========================================================= */

function viewSettings() {
  const s = DB.settings;
  return `
    <div class="grid-2">
      <section class="card">
        <header><h3>Société</h3></header>
        <p class="hint">Ces informations apparaissent sur les bons de livraison et documents imprimés.</p>
        <form id="settings-form" class="stack" novalidate>
          ${field('Nom de la société', 'company', s.company, { required: true })}
          ${field('Adresse', 'address', s.address)}
          <div class="form-grid">
            ${field('Téléphone', 'phone', s.phone)}
            ${field('Matricule fiscal', 'taxId', s.taxId)}
          </div>
          <div class="form-error" hidden></div>
          <div><button class="btn primary" type="submit">Enregistrer</button></div>
        </form>
      </section>
      <section class="card">
        <header><h3>Données</h3></header>
        <dl class="info-list" id="app-info"></dl>
        <h4>Sauvegarde</h4>
        <p class="hint">Exportez régulièrement vos données vers une clé USB ou un autre disque.</p>
        <div class="toolbar">
          <button class="btn" data-action="backup-export">Exporter une sauvegarde</button>
          <button class="btn" data-action="backup-import">Restaurer une sauvegarde</button>
        </div>
        <h4>Exports Excel (CSV)</h4>
        <div class="toolbar">
          <button class="btn" data-action="export-stock">État du stock</button>
          <button class="btn" data-action="export-moves">Mouvements</button>
          <button class="btn" data-action="export-sales">Ventes</button>
        </div>
        <h4>Réinitialisation</h4>
        <div class="toolbar">
          <button class="btn" data-action="reset" data-demo="1">Recharger les données de démonstration</button>
          <button class="btn danger" data-action="reset">Vider toutes les données</button>
        </div>
      </section>
    </div>`;
}

async function mountSettings() {
  const form = $('#settings-form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    err.hidden = true;
    try {
      await act('saveSettings', formData(form), 'Paramètres enregistrés.');
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });
  const r = await window.api.info();
  if (r.ok && $('#app-info')) {
    $('#app-info').innerHTML = `
      <dt>Version</dt><dd>${esc(r.data.version)}</dd>
      <dt>Fichier de données</dt><dd class="mono">${esc(r.data.dataFile)}</dd>
      <dt>Contenu</dt><dd>${DB.products.length} produits, ${DB.materials.length} matières, ${DB.movements.length} mouvements</dd>`;
  }
}

/* =========================================================
   Impression
   ========================================================= */

function printHeader(title, sub) {
  const c = DB.settings;
  return `
    <div class="p-head">
      <div class="p-brand">${LOGO}<div><strong>${esc(c.company)}</strong><br>${esc(c.address)}
        ${c.phone ? `<br>Tél. : ${esc(c.phone)}` : ''}${c.taxId ? `<br>MF : ${esc(c.taxId)}` : ''}</div></div>
      <div class="p-title"><h1>${esc(title)}</h1>${sub}</div>
    </div>`;
}

function printSale(id) {
  const s = byId('sales', id);
  const client = s.clientId ? byId('clients', s.clientId) : null;
  $('#print-area').innerHTML = `
    ${printHeader('BON DE LIVRAISON', `<div>N° <strong>${esc(s.number)}</strong></div><div>Date : ${fmtDate(s.date)}</div>${s.status === 'annulée' ? '<div><strong>ANNULÉ</strong></div>' : ''}`)}
    <div class="p-meta">
      <div>${s.note ? `<strong>Remarque :</strong> ${esc(s.note)}` : ''}</div>
      <div class="p-box"><strong>Client :</strong> ${esc(s.clientName)}
        ${client?.address ? `<br>${esc(client.address)}` : ''}${client?.phone ? `<br>Tél. : ${esc(client.phone)}` : ''}${client?.taxId ? `<br>MF : ${esc(client.taxId)}` : ''}</div>
    </div>
    <table class="p-table">
      <thead><tr><th>Réf.</th><th>Désignation</th><th class="num">Quantité</th><th class="num">P.U. (DT)</th><th class="num">Montant (DT)</th></tr></thead>
      <tbody>${s.lines.map(l => `<tr><td>${esc(l.ref)}</td><td>${esc(l.name)}</td><td class="num">${fmtInt(l.qty)}</td><td class="num">${nf(l.price, { minimumFractionDigits: 3 })}</td><td class="num">${nf(l.qty * l.price, { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</td></tr>`).join('')}</tbody>
    </table>
    <div class="p-total">Total : <strong>${fmtMoney(s.total)}</strong> — ${fmtInt(sum(s.lines, 'qty'))} pièces</div>
    <div class="p-sign"><div>Signature du client</div><div>Cachet et signature ${esc(DB.settings.company)}</div></div>`;
  window.print();
}

function printStock() {
  const row = (r, name, unit, stock, threshold, value, item) =>
    `<tr><td>${esc(r)}</td><td>${esc(name)}</td><td class="num">${fmtQty(stock)} ${esc(unit)}</td><td class="num">${fmtQty(threshold)}</td><td class="num">${fmtMoney(value)}</td><td>${STATUS[stockStatus(item)][0]}</td></tr>`;
  const head = '<thead><tr><th>Réf.</th><th>Désignation</th><th class="num">Stock</th><th class="num">Seuil</th><th class="num">Valeur</th><th>État</th></tr></thead>';
  $('#print-area').innerHTML = `
    ${printHeader('ÉTAT DU STOCK', `<div>Au ${fmtDate(localDate())}</div>`)}
    <h3>Produits finis</h3>
    <table class="p-table">${head}<tbody>${DB.products.map(p => row(p.ref, p.name, 'pcs', p.stock, p.threshold, p.stock * p.price, p)).join('')}</tbody></table>
    <div class="p-total">Valeur (prix de vente) : <strong>${fmtMoney(sum(DB.products, p => p.stock * p.price))}</strong></div>
    <h3>Matières premières</h3>
    <table class="p-table">${head}<tbody>${DB.materials.map(m => row(m.ref, m.name, m.unit, m.stock, m.threshold, m.stock * m.cost, m)).join('')}</tbody></table>
    <div class="p-total">Valeur (coût d'achat) : <strong>${fmtMoney(sum(DB.materials, m => m.stock * m.cost))}</strong></div>
    <div class="p-foot">Document généré le ${new Date().toLocaleString('fr-FR')}</div>`;
  window.print();
}

/* =========================================================
   Actions (boutons data-action)
   ========================================================= */

const ACTIONS = {
  'go': d => go(d.view),
  'go-production': d => { ui.prodProduct = d.id; go('production'); },
  'product-form': d => productForm({ id: Number(d.id) || null }),
  'product-delete': d => {
    const p = byId('products', d.id);
    confirmAction('Supprimer le produit', `Supprimer définitivement « ${p.name} » ? L'historique des mouvements est conservé.`, 'Supprimer',
      () => act('deleteProduct', p.id, 'Produit supprimé.'));
  },
  'material-form': d => materialForm({ id: Number(d.id) || null }),
  'material-delete': d => {
    const m = byId('materials', d.id);
    confirmAction('Supprimer la matière', `Supprimer définitivement « ${m.name} » ?`, 'Supprimer',
      () => act('deleteMaterial', m.id, 'Matière supprimée.'));
  },
  'adjust': d => adjustForm({ type: d.type, id: Number(d.id) }),
  'sale-form': () => saleForm(),
  'sale-print': d => printSale(Number(d.id)),
  'sale-cancel': d => {
    const s = byId('sales', d.id);
    confirmAction('Annuler la vente', `Le bon ${s.number} (${fmtMoney(s.total)}) sera annulé et les quantités remises en stock.`, 'Annuler la vente',
      () => act('cancelSale', s.id, `Vente ${s.number} annulée.`));
  },
  'purchase-form': d => purchaseForm({ material: d.material }),
  'party-form': d => partyForm({ kind: d.kind, id: Number(d.id) || null }),
  'party-delete': d => {
    const p = byId(d.kind, d.id);
    confirmAction('Supprimer', `Supprimer « ${p.name} » ? Les documents existants conservent son nom.`, 'Supprimer',
      () => act('deleteParty', { kind: d.kind, id: p.id }, 'Supprimé.'));
  },
  'print-stock': () => printStock(),
  'export-moves': () => exportCsv('mouvements', [
    ['Date', 'N° document', 'Type', 'Type article', 'Article', 'Quantité', 'Unité', 'Stock après', 'Prix unitaire', 'Tiers', 'Remarque'],
    ...(current === 'movements' ? filteredMoves() : sortedMoves()).map(m => [
      fmtDate(m.date), m.ref, (MOVE_TYPES[m.type] || [m.type])[0], m.itemType === 'product' ? 'Produit fini' : 'Matière première',
      moveItemName(m), m.qty, m.unit, m.balance, m.unitPrice ?? '', m.party, m.note,
    ]),
  ]),
  'export-stock': () => exportCsv('etat-stock', [
    ['Catégorie', 'Référence', 'Désignation', 'Stock', 'Unité', 'Seuil', 'Prix/Coût unitaire', 'Valeur', 'État'],
    ...DB.products.map(p => ['Produit fini', p.ref, p.name, p.stock, 'pcs', p.threshold, p.price, Math.round(p.stock * p.price * 1000) / 1000, STATUS[stockStatus(p)][0]]),
    ...DB.materials.map(m => ['Matière première', m.ref, m.name, m.stock, m.unit, m.threshold, m.cost, Math.round(m.stock * m.cost * 1000) / 1000, STATUS[stockStatus(m)][0]]),
  ]),
  'export-sales': () => exportCsv('ventes', [
    ['N° BL', 'Date', 'Client', 'Référence', 'Produit', 'Quantité', 'Prix unitaire', 'Montant', 'Statut'],
    ...DB.sales.flatMap(s => s.lines.map(l => [s.number, fmtDate(s.date), s.clientName, l.ref, l.name, l.qty, l.price, Math.round(l.qty * l.price * 1000) / 1000, s.status])),
  ]),
  'backup-export': async () => {
    const r = await window.api.saveFile({
      defaultName: `sauvegarde-agglostock-${localDate()}.json`,
      content: JSON.stringify(DB, null, 2),
      ext: 'json',
      label: 'Sauvegarde AggloStock',
    });
    if (!r.ok) return toast(r.error, 'error');
    if (r.data) toast('Sauvegarde exportée.');
  },
  'backup-import': () => confirmAction('Restaurer une sauvegarde',
    'Les données actuelles seront remplacées par celles du fichier choisi. Pensez à exporter une sauvegarde avant.', 'Choisir le fichier…',
    async () => {
      const r = await window.api.importBackup();
      if (!r.ok) throw new Error(r.error);
      if (!r.data) return;
      DB = await call('snapshot');
      render();
      toast('Sauvegarde restaurée.');
    }),
  'reset': d => {
    const demo = !!d.demo;
    confirmAction(demo ? 'Données de démonstration' : 'Vider toutes les données',
      demo ? 'Toutes les données actuelles seront remplacées par le jeu de démonstration.'
        : 'Toutes les données (produits, matières, ventes, mouvements…) seront définitivement supprimées. Les paramètres de la société seront aussi réinitialisés.',
      demo ? 'Recharger' : 'Tout supprimer',
      () => act('reset', { demo }, demo ? 'Données de démonstration rechargées.' : 'Données supprimées.'));
  },
};

/* =========================================================
   Navigation et démarrage
   ========================================================= */

const VIEWS = {
  dashboard: { title: 'Tableau de bord', render: viewDashboard },
  movements: { title: 'Mouvements de stock', render: viewMovements, mount: mountMovements, actions: () => '<button class="btn" data-action="export-moves">Exporter (CSV)</button>' },
  products: { title: 'Produits finis', render: viewProducts },
  materials: { title: 'Matières premières', render: viewMaterials },
  production: { title: 'Production', render: viewProduction, mount: mountProduction },
  sales: { title: 'Ventes & bons de livraison', render: viewSales, actions: () => '<button class="btn" data-action="export-sales">Exporter (CSV)</button>' },
  purchases: { title: 'Approvisionnement', render: viewPurchases },
  clients: { title: 'Clients', render: () => viewParties('clients') },
  suppliers: { title: 'Fournisseurs', render: () => viewParties('suppliers') },
  settings: { title: 'Paramètres', render: viewSettings, mount: mountSettings },
};

function render() {
  const v = VIEWS[current];
  $('#page-title').textContent = v.title;
  $('#page-actions').innerHTML = v.actions ? v.actions() : '';
  $('#view').innerHTML = v.render();
  v.mount?.();
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === current));
  $('#brand-name').textContent = DB.settings.company;
  const n = alertItems().length;
  $('#alert-badge').hidden = !n;
  $('#alert-badge').textContent = n;
}

function go(view) {
  current = view;
  render();
  $('#view').scrollTop = 0;
}

document.addEventListener('click', e => {
  const nav = e.target.closest('.nav-item');
  if (nav) return go(nav.dataset.view);
  const el = e.target.closest('[data-action]');
  if (el && ACTIONS[el.dataset.action]) ACTIONS[el.dataset.action](el.dataset, el);
});

document.addEventListener('input', e => {
  const input = e.target.closest('[data-filter]');
  if (!input) return;
  const q = input.value.trim().toLowerCase();
  $$(`#${input.dataset.filter} tbody tr`).forEach(tr => { tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q); });
});

window.addEventListener('error', e => toast(e.message, 'error'));
window.addEventListener('unhandledrejection', e => toast(e.reason?.message || String(e.reason), 'error'));

(async function start() {
  $('#brand-logo').innerHTML = LOGO;
  $('#today').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  DB = await call('snapshot');
  render();
})();
