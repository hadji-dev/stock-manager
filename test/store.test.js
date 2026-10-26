// Tests fonctionnels de la couche métier (src/store.js) avec les données de démonstration.
const fs = require('fs');
const path = require('path');
const Store = require('../src/store');
const seed = require('../src/seed');

const file = path.join(require('os').tmpdir(), 'agglostock-test-' + process.pid + '.json');
if (fs.existsSync(file)) fs.unlinkSync(file);
const s = new Store(file, seed);
const P = ref => s.data.products.find(p => p.ref === ref);
const M = ref => s.data.materials.find(m => m.ref === ref);
const today = Store.localDate();
let n = 0, ok = 0;

function test(name, fn) {
  n++;
  try { fn(); ok++; console.log('OK   ', name); }
  catch (e) { console.log('FAIL ', name, '->', e.message); }
}
function expectError(fn, re) {
  const before = JSON.stringify(s.data);
  try { fn(); } catch (e) {
    if (!re.test(e.message)) throw new Error('message inattendu : ' + e.message);
    if (JSON.stringify(s.data) !== before) throw new Error('données modifiées malgré le refus');
    return;
  }
  throw new Error("aucune erreur levée");
}
const eq = (a, b, what) => { if (a !== b) throw new Error(`${what} : attendu ${b}, obtenu ${a}`); };

test('Ajout d\'un produit avec dosage et stock initial', () => {
  s.saveProduct({ ref: 'agg-12', name: 'Agglo creux 12', dimensions: '12 × 20 × 50 cm', price: '0,75', threshold: 400, stock: 100,
    recipe: [{ materialId: M('MP-CIM').id, qty: '1' }, { materialId: M('MP-SAB').id, qty: '' }] });
  const p = P('AGG-12');
  eq(p.stock, 100, 'stock'); eq(p.price, 0.75, 'prix (virgule acceptée)'); eq(p.recipe.length, 1, 'lignes de dosage');
});
test('Référence en double refusée', () => expectError(() => s.saveProduct({ ref: 'AGG-20', name: 'x', price: 1, threshold: 1 }), /existe déjà/));
test('Champ obligatoire vide refusé', () => expectError(() => s.saveMaterial({ ref: 'MP-X', name: '', unit: 'kg', cost: 1, threshold: 1 }), /obligatoire/));
test('Production : déduction des matières selon le dosage', () => {
  const c0 = M('MP-CIM').stock, s0 = M('MP-SAB').stock, p0 = P('AGG-10').stock;
  s.addProduction({ productId: P('AGG-10').id, qty: 1000, date: today });
  eq(P('AGG-10').stock, p0 + 1000, 'stock produit');
  eq(M('MP-CIM').stock, Math.round((c0 - 900) * 1000) / 1000, 'ciment');
  eq(M('MP-SAB').stock, Math.round((s0 - 5) * 1000) / 1000, 'sable');
});
test('Production refusée si matières insuffisantes (aucune modification)', () =>
  expectError(() => s.addProduction({ productId: P('AGG-20').id, qty: 50000, date: today }), /insuffisantes/));
test('Vente : sortie de stock et total du BL', () => {
  const p0 = P('AGG-15').stock;
  const num = s.addSale({ clientId: s.data.clients[0].id, date: today, lines: [{ productId: P('AGG-15').id, qty: 300, price: 0.85 }] });
  eq(P('AGG-15').stock, p0 - 300, 'stock'); eq(s.data.sales.at(-1).total, 255, 'total'); eq(/^BL-\d{4}-\d{4}$/.test(num), true, 'numéro');
});
test('Vente refusée si stock insuffisant (même produit sur 2 lignes)', () =>
  expectError(() => s.addSale({ date: today, lines: [{ productId: P('AGP-10').id, qty: 200, price: 1 }, { productId: P('AGP-10').id, qty: 200, price: 1 }] }), /Stock insuffisant/));
test('Annulation d\'une vente : remise en stock', () => {
  const sale = s.data.sales.at(-1), p0 = P('AGG-15').stock;
  s.cancelSale(sale.id);
  eq(P('AGG-15').stock, p0 + 300, 'stock'); eq(sale.status, 'annulée', 'statut');
});
test('Double annulation refusée', () => expectError(() => s.cancelSale(s.data.sales.at(-1).id), /déjà annulée/));
test('Réception : entrée en stock et mise à jour du coût', () => {
  const c0 = M('MP-CIM').stock;
  s.addPurchase({ supplierId: s.data.suppliers[0].id, materialId: M('MP-CIM').id, qty: 10000, unitCost: 0.23, date: today });
  eq(M('MP-CIM').stock, c0 + 10000, 'stock'); eq(M('MP-CIM').cost, 0.23, 'coût');
});
test('Inventaire : ajustement tracé par un mouvement', () => {
  s.adjustStock({ itemType: 'material', itemId: M('MP-SAB').id, counted: 15.5, note: 'Inventaire' });
  const mv = s.data.movements.at(-1);
  eq(M('MP-SAB').stock, 15.5, 'stock'); eq(mv.type, 'ajustement', 'type'); eq(mv.balance, 15.5, 'stock après');
});
test('Suppression d\'un produit encore en stock refusée', () => expectError(() => s.deleteProduct(P('AGG-20').id), /il reste/));
test('Suppression d\'une matière utilisée dans un dosage refusée', () => expectError(() => s.deleteMaterial(M('MP-CIM').id), /dosage/));
test('Chaque variation de stock est tracée (stock = somme des mouvements)', () => {
  for (const [type, list] of [['product', s.data.products], ['material', s.data.materials]]) {
    for (const it of list) {
      const total = s.data.movements.filter(m => m.itemType === type && m.itemId === it.id).reduce((a, m) => a + m.qty, 0);
      eq(Math.round(total * 1000) / 1000, it.stock, `${it.ref}`);
    }
  }
});
test('Persistance : les données sont relues après redémarrage', () => {
  const again = new Store(file, seed);
  eq(JSON.stringify(again.data), JSON.stringify(s.data), 'contenu');
});
test('Sauvegarde / restauration', () => {
  const backup = JSON.parse(JSON.stringify(s.data));
  s.reset({ demo: false });
  eq(s.data.products.length, 0, 'base vidée');
  s.restore(backup);
  eq(s.data.products.length, backup.products.length, 'produits restaurés');
});
test('Restauration d\'un fichier invalide refusée', () => expectError(() => s.restore({ foo: 1 }), /invalide/));

console.log(`\n${ok}/${n} tests réussis`);
process.exitCode = ok === n ? 0 : 1;
fs.unlinkSync(file);
