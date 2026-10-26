'use strict';

const fs = require('fs');

// Arrondi à 3 décimales (millimes, m³, kg) pour éviter les erreurs de virgule flottante.
const r3 = x => Math.round(x * 1000) / 1000;

function localDate(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

function fail(msg) {
  throw new Error(msg);
}

function text(v, label, required = true) {
  const s = String(v ?? '').trim();
  if (required && !s) fail(`${label} est obligatoire.`);
  return s;
}

function num(v, label, { min = 0, int = false, gt = false } = {}) {
  const s = String(v ?? '').trim().replace(',', '.');
  const n = Number(s);
  if (s === '' || !Number.isFinite(n)) fail(`${label} doit être un nombre.`);
  if (int && !Number.isInteger(n)) fail(`${label} doit être un nombre entier.`);
  if (gt ? n <= min : n < min) fail(`${label} doit être ${gt ? 'supérieur à' : 'au moins égal à'} ${min}.`);
  return n;
}

function day(v) {
  const s = text(v, 'La date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail('La date est invalide.');
  return s;
}

const EMPTY = () => ({
  version: 1,
  seq: {},
  settings: { company: 'Mon entreprise', address: '', phone: '', taxId: '' },
  products: [],
  materials: [],
  clients: [],
  suppliers: [],
  productions: [],
  sales: [],
  purchases: [],
  movements: [],
});

function normalize(d) {
  if (!d || typeof d !== 'object') fail('Fichier de données invalide.');
  const base = EMPTY();
  for (const [k, v] of Object.entries(base)) {
    if (Array.isArray(v) && !Array.isArray(d[k])) fail(`Fichier de données invalide (« ${k} » manquant).`);
  }
  return { ...base, ...d, seq: { ...d.seq }, settings: { ...base.settings, ...d.settings } };
}

const PARTY_KINDS = { clients: 'Client', suppliers: 'Fournisseur' };

class Store {
  constructor(file, seed) {
    this.file = file;
    this.seed = seed;
    if (fs.existsSync(file)) {
      try {
        this.data = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch {
        // On garde le fichier illisible de côté au lieu de l'écraser.
        fs.renameSync(file, `${file}.corrompu-${Date.now()}`);
      }
    }
    if (!this.data) this.reset({ demo: true });
  }

  // ---------- Infrastructure ----------

  save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  // Exécute une opération de façon atomique : si elle échoue, rien n'est modifié.
  tx(fn) {
    const backup = structuredClone(this.data);
    try {
      const result = fn();
      this.save();
      return result;
    } catch (e) {
      this.data = backup;
      throw e;
    }
  }

  nextId(key) {
    this.data.seq[key] = (this.data.seq[key] || 0) + 1;
    return this.data.seq[key];
  }

  get(col, id, label) {
    const item = this.data[col].find(x => x.id === Number(id));
    if (!item) fail(`${label} introuvable.`);
    return item;
  }

  docNumber(prefix, date) {
    const year = date.slice(0, 4);
    return `${prefix}-${year}-${String(this.nextId(`${prefix}-${year}`)).padStart(4, '0')}`;
  }

  // Modifie le stock d'un article et trace le mouvement correspondant.
  apply(itemType, item, delta, m) {
    const unit = itemType === 'product' ? 'pcs' : item.unit;
    const after = r3(item.stock + delta);
    if (after < 0) {
      fail(`Stock insuffisant pour « ${item.name} » : ${item.stock} ${unit} disponible(s), ${r3(-delta)} demandé(s).`);
    }
    item.stock = after;
    this.data.movements.push({
      id: this.nextId('movements'),
      date: m.date,
      type: m.type,
      ref: m.ref || '',
      itemType,
      itemId: item.id,
      itemName: item.name,
      unit,
      qty: r3(delta),
      balance: after,
      unitPrice: m.unitPrice ?? null,
      party: m.party || '',
      note: m.note || '',
      createdAt: new Date().toISOString(),
    });
  }

  // ---------- Lecture ----------

  snapshot() {
    return this.data;
  }

  // ---------- Paramètres ----------

  saveSettings(s) {
    return this.tx(() => {
      Object.assign(this.data.settings, {
        company: text(s.company, 'Le nom de la société'),
        address: text(s.address, 'Adresse', false),
        phone: text(s.phone, 'Téléphone', false),
        taxId: text(s.taxId, 'Matricule fiscal', false),
      });
    });
  }

  // ---------- Produits finis (agglos) ----------

  saveProduct(p) {
    return this.tx(() => {
      const id = Number(p.id) || null;
      const ref = text(p.ref, 'La référence').toUpperCase();
      if (this.data.products.some(x => x.ref === ref && x.id !== id)) fail(`La référence ${ref} existe déjà.`);

      const recipe = (p.recipe || [])
        .filter(r => String(r.qty ?? '').trim() !== '' && Number(r.qty) !== 0)
        .map(r => {
          const m = this.get('materials', r.materialId, 'Matière première');
          return { materialId: m.id, qty: num(r.qty, `Le dosage de ${m.name}`, { gt: true }) };
        });

      const fields = {
        ref,
        name: text(p.name, 'La désignation'),
        dimensions: text(p.dimensions, 'Dimensions', false),
        price: num(p.price, 'Le prix de vente'),
        threshold: num(p.threshold, "Le seuil d'alerte", { int: true }),
        recipe,
      };

      if (id) {
        Object.assign(this.get('products', id, 'Produit'), fields);
        return id;
      }
      const item = { id: this.nextId('products'), stock: 0, ...fields };
      this.data.products.push(item);
      const initial = num(p.stock || 0, 'Le stock initial', { int: true });
      if (initial > 0) {
        this.apply('product', item, initial, { date: p.date ? day(p.date) : localDate(), type: 'ajustement', note: 'Stock initial' });
      }
      return item.id;
    });
  }

  deleteProduct(id) {
    return this.tx(() => {
      const p = this.get('products', id, 'Produit');
      if (p.stock !== 0) fail(`Impossible de supprimer « ${p.name} » : il reste ${p.stock} pcs en stock. Ajustez le stock à 0 d'abord.`);
      this.data.products = this.data.products.filter(x => x.id !== p.id);
    });
  }

  // ---------- Matières premières ----------

  saveMaterial(m) {
    return this.tx(() => {
      const id = Number(m.id) || null;
      const ref = text(m.ref, 'La référence').toUpperCase();
      if (this.data.materials.some(x => x.ref === ref && x.id !== id)) fail(`La référence ${ref} existe déjà.`);

      const fields = {
        ref,
        name: text(m.name, 'La désignation'),
        unit: text(m.unit, "L'unité"),
        cost: num(m.cost, 'Le coût unitaire'),
        threshold: num(m.threshold, "Le seuil d'alerte"),
      };

      if (id) {
        Object.assign(this.get('materials', id, 'Matière première'), fields);
        return id;
      }
      const item = { id: this.nextId('materials'), stock: 0, ...fields };
      this.data.materials.push(item);
      const initial = num(m.stock || 0, 'Le stock initial');
      if (initial > 0) {
        this.apply('material', item, initial, { date: m.date ? day(m.date) : localDate(), type: 'ajustement', note: 'Stock initial' });
      }
      return item.id;
    });
  }

  deleteMaterial(id) {
    return this.tx(() => {
      const m = this.get('materials', id, 'Matière première');
      const users = this.data.products.filter(p => p.recipe.some(r => r.materialId === m.id));
      if (users.length) fail(`« ${m.name} » est utilisé dans le dosage de : ${users.map(p => p.name).join(', ')}.`);
      if (m.stock !== 0) fail(`Impossible de supprimer « ${m.name} » : il reste ${m.stock} ${m.unit} en stock.`);
      this.data.materials = this.data.materials.filter(x => x.id !== m.id);
    });
  }

  // ---------- Clients et fournisseurs ----------

  saveParty(p) {
    return this.tx(() => {
      const label = PARTY_KINDS[p.kind] || fail('Type de tiers invalide.');
      const fields = {
        name: text(p.name, 'Le nom'),
        phone: text(p.phone, 'Téléphone', false),
        address: text(p.address, 'Adresse', false),
        taxId: text(p.taxId, 'Matricule fiscal', false),
      };
      if (p.id) {
        Object.assign(this.get(p.kind, p.id, label), fields);
        return Number(p.id);
      }
      const item = { id: this.nextId(p.kind), ...fields };
      this.data[p.kind].push(item);
      return item.id;
    });
  }

  deleteParty({ kind, id }) {
    return this.tx(() => {
      const label = PARTY_KINDS[kind] || fail('Type de tiers invalide.');
      this.get(kind, id, label);
      this.data[kind] = this.data[kind].filter(x => x.id !== Number(id));
    });
  }

  // ---------- Production : consomme les matières, ajoute des agglos ----------

  addProduction(p) {
    return this.tx(() => {
      const prod = this.get('products', p.productId, 'Produit');
      const qty = num(p.qty, 'La quantité produite', { int: true, gt: true });
      const date = day(p.date);
      const note = text(p.note, 'Remarque', false);

      const needs = prod.recipe.map(r => {
        const m = this.get('materials', r.materialId, 'Matière première');
        return { m, need: r3(r.qty * qty) };
      });
      const shortages = needs.filter(({ m, need }) => need > m.stock);
      if (shortages.length) {
        fail('Matières premières insuffisantes :\n' +
          shortages.map(({ m, need }) => `• ${m.name} : besoin ${need} ${m.unit}, disponible ${m.stock} ${m.unit}`).join('\n'));
      }

      const number = this.docNumber('OF', date);
      for (const { m, need } of needs) {
        this.apply('material', m, -need, { date, type: 'consommation', ref: number, note: `Fabrication de ${qty} × ${prod.name}` });
      }
      this.apply('product', prod, qty, { date, type: 'production', ref: number, note });

      this.data.productions.push({
        id: this.nextId('productions'),
        number,
        date,
        productId: prod.id,
        productName: prod.name,
        qty,
        consumption: needs.map(({ m, need }) => ({ materialId: m.id, name: m.name, unit: m.unit, qty: need })),
        note,
      });
      return number;
    });
  }

  // ---------- Ventes (bons de livraison) ----------

  addSale(s) {
    return this.tx(() => {
      const date = day(s.date);
      const client = s.clientId ? this.get('clients', s.clientId, 'Client') : null;
      const clientName = client ? client.name : 'Client comptoir';

      const lines = (s.lines || []).filter(l => l.productId).map(l => {
        const p = this.get('products', l.productId, 'Produit');
        return {
          productId: p.id,
          ref: p.ref,
          name: p.name,
          qty: num(l.qty, `La quantité (${p.name})`, { int: true, gt: true }),
          price: num(l.price, `Le prix unitaire (${p.name})`),
        };
      });
      if (!lines.length) fail('Ajoutez au moins un produit.');

      // Contrôle sur la quantité totale par produit (un produit peut figurer sur plusieurs lignes).
      const totals = new Map();
      for (const l of lines) totals.set(l.productId, (totals.get(l.productId) || 0) + l.qty);
      const missing = [...totals].map(([pid, qty]) => [this.get('products', pid, 'Produit'), qty]).filter(([p, qty]) => qty > p.stock);
      if (missing.length) {
        fail('Stock insuffisant :\n' + missing.map(([p, qty]) => `• ${p.name} : ${qty} pcs demandées, ${p.stock} pcs disponibles`).join('\n'));
      }

      const number = this.docNumber('BL', date);
      for (const l of lines) {
        this.apply('product', this.get('products', l.productId, 'Produit'), -l.qty, {
          date, type: 'vente', ref: number, party: clientName, unitPrice: l.price,
        });
      }

      this.data.sales.push({
        id: this.nextId('sales'),
        number,
        date,
        clientId: client ? client.id : null,
        clientName,
        lines,
        total: r3(lines.reduce((a, l) => a + l.qty * l.price, 0)),
        note: text(s.note, 'Remarque', false),
        status: 'validée',
      });
      return number;
    });
  }

  cancelSale(id) {
    return this.tx(() => {
      const sale = this.get('sales', id, 'Vente');
      if (sale.status !== 'validée') fail('Cette vente est déjà annulée.');
      const date = localDate();
      for (const l of sale.lines) {
        const p = this.data.products.find(x => x.id === l.productId);
        if (!p) fail(`Le produit « ${l.name} » a été supprimé : annulation impossible.`);
        this.apply('product', p, l.qty, { date, type: 'annulation', ref: sale.number, party: sale.clientName, note: 'Annulation de la vente' });
      }
      sale.status = 'annulée';
      sale.cancelledAt = date;
    });
  }

  // ---------- Achats / réceptions de matières premières ----------

  addPurchase(a) {
    return this.tx(() => {
      const date = day(a.date);
      const supplier = a.supplierId ? this.get('suppliers', a.supplierId, 'Fournisseur') : null;
      const supplierName = supplier ? supplier.name : 'Fournisseur non précisé';
      const m = this.get('materials', a.materialId, 'Matière première');
      const qty = num(a.qty, 'La quantité reçue', { gt: true });
      const unitCost = num(a.unitCost, 'Le coût unitaire');
      const number = this.docNumber('BR', date);

      this.apply('material', m, qty, { date, type: 'achat', ref: number, party: supplierName, unitPrice: unitCost, note: text(a.note, 'Remarque', false) });
      if (unitCost > 0) m.cost = unitCost;

      this.data.purchases.push({
        id: this.nextId('purchases'),
        number,
        date,
        supplierId: supplier ? supplier.id : null,
        supplierName,
        materialId: m.id,
        materialName: m.name,
        unit: m.unit,
        qty,
        unitCost,
        total: r3(qty * unitCost),
        note: text(a.note, 'Remarque', false),
      });
      return number;
    });
  }

  // ---------- Inventaire : corrige le stock après comptage ----------

  adjustStock({ itemType, itemId, counted, note }) {
    return this.tx(() => {
      const isProduct = itemType === 'product';
      const item = this.get(isProduct ? 'products' : 'materials', itemId, 'Article');
      const target = num(counted, 'Le stock compté', { int: isProduct });
      const delta = r3(target - item.stock);
      if (delta === 0) fail("Le stock compté est identique au stock actuel : aucun ajustement nécessaire.");
      this.apply(itemType === 'product' ? 'product' : 'material', item, delta, {
        date: localDate(), type: 'ajustement', note: text(note, 'Motif', false) || 'Inventaire',
      });
    });
  }

  // ---------- Sauvegarde / réinitialisation ----------

  restore(data) {
    this.data = normalize(data);
    this.save();
  }

  reset({ demo } = {}) {
    this.data = EMPTY();
    if (demo && this.seed) this.seed(this);
    this.save();
  }
}

// Méthodes que l'interface a le droit d'appeler via IPC.
Store.API = [
  'snapshot', 'saveSettings',
  'saveProduct', 'deleteProduct', 'saveMaterial', 'deleteMaterial',
  'saveParty', 'deleteParty',
  'addProduction', 'addSale', 'cancelSale', 'addPurchase', 'adjustStock',
  'reset',
];
Store.localDate = localDate;

module.exports = Store;
