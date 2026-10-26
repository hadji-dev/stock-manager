'use strict';

// Données de démonstration : deux semaines d'activité d'une usine d'agglos.
// Les dosages et les prix sont indicatifs et modifiables depuis l'application.

const { localDate } = require('./store');

module.exports = function seed(store) {
  const ago = n => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return localDate(d);
  };
  const start = ago(14);

  const M = {
    cim: store.saveMaterial({ ref: 'MP-CIM', name: 'Ciment CEM II 32,5', unit: 'kg', cost: 0.22, threshold: 5000, stock: 8000, date: start }),
    sab: store.saveMaterial({ ref: 'MP-SAB', name: 'Sable', unit: 'm³', cost: 28, threshold: 15, stock: 60, date: start }),
    grv: store.saveMaterial({ ref: 'MP-GRV', name: 'Gravillon 4/8', unit: 'm³', cost: 35, threshold: 10, stock: 35, date: start }),
    adj: store.saveMaterial({ ref: 'MP-ADJ', name: 'Adjuvant hydrofuge', unit: 'L', cost: 4.5, threshold: 50, stock: 30, date: start }),
  };

  // [réf, désignation, dimensions, prix DT, seuil, stock initial, [ciment kg, sable m³, gravillon m³] par pièce]
  const P = {};
  for (const [ref, name, dimensions, price, threshold, stock, [c, s, g]] of [
    ['AGG-10', 'Agglo creux 10', '10 × 20 × 50 cm', 0.65, 500, 1500, [0.9, 0.005, 0.003]],
    ['AGG-15', 'Agglo creux 15', '15 × 20 × 50 cm', 0.85, 800, 2000, [1.2, 0.007, 0.004]],
    ['AGG-20', 'Agglo creux 20', '20 × 20 × 50 cm', 1.05, 1000, 2500, [1.5, 0.008, 0.005]],
    ['AGG-25', 'Agglo creux 25', '25 × 20 × 50 cm', 1.3, 300, 600, [1.8, 0.01, 0.006]],
    ['HRD-16', 'Hourdis 16', '16 × 20 × 53 cm', 0.95, 500, 1200, [1.3, 0.007, 0.004]],
    ['AGP-10', 'Agglo plein 10', '10 × 20 × 50 cm', 0.9, 500, 300, [1.6, 0.009, 0.005]],
  ]) {
    P[ref] = store.saveProduct({
      ref, name, dimensions, price, threshold, stock, date: start,
      recipe: [{ materialId: M.cim, qty: c }, { materialId: M.sab, qty: s }, { materialId: M.grv, qty: g }],
    });
  }

  const client = (name, phone, address) => store.saveParty({ kind: 'clients', name, phone, address });
  const C1 = client('Entreprise Ben Amor Bâtiment', '75 270 000', 'Zone industrielle, Gabès');
  const C2 = client('Société El Bina Sud', '75 290 000', 'Route de Médenine, Gabès');
  const C3 = client('M. Karim Jlassi', '98 000 000', 'Métouia');

  const supplier = (name, phone, address) => store.saveParty({ kind: 'suppliers', name, phone, address });
  const F1 = supplier('Dépôt Ciment El Amel', '75 200 000', 'Gabès');
  const F2 = supplier('Carrière Oued Gabès', '75 210 000', 'El Hamma');
  supplier('Chimie Bâtiment Sud', '74 400 000', 'Sfax');

  const produce = (n, ref, qty, note = '') => store.addProduction({ productId: P[ref], qty, date: ago(n), note });
  const sell = (n, clientId, items) => store.addSale({
    date: ago(n),
    clientId,
    lines: items.map(([ref, qty]) => ({ productId: P[ref], qty, price: store.get('products', P[ref], '').price })),
  });
  const buy = (n, supplierId, materialId, qty, unitCost) => store.addPurchase({ date: ago(n), supplierId, materialId, qty, unitCost });

  produce(13, 'AGG-20', 1500, 'Presse 1');
  produce(12, 'AGG-15', 1200, 'Presse 1');
  buy(12, F1, M.cim, 10000, 0.22);
  sell(12, C1, [['AGG-20', 1000], ['AGG-15', 500]]);
  produce(11, 'AGG-10', 1000, 'Presse 2');
  buy(10, F2, M.sab, 50, 28);
  sell(10, C2, [['AGG-10', 400]]);
  produce(9, 'AGG-20', 1500, 'Presse 1');
  sell(9, null, [['AGG-20', 200]]);
  produce(8, 'HRD-16', 1000, 'Presse 2');
  buy(7, F2, M.grv, 30, 35);
  sell(7, C1, [['AGG-20', 1500], ['HRD-16', 600]]);
  produce(6, 'AGG-25', 600, 'Presse 1');
  produce(5, 'AGG-20', 1400, 'Presse 1');
  sell(5, C3, [['AGG-25', 400], ['AGG-15', 800]]);
  sell(4, C2, [['AGG-20', 1000]]);
  produce(3, 'AGG-15', 1000, 'Presse 2');
  produce(2, 'AGG-10', 800, 'Presse 2');
  sell(2, C1, [['HRD-16', 800], ['AGG-15', 600]]);
  produce(1, 'AGG-20', 1200, 'Presse 1');
  sell(1, null, [['AGG-10', 150]]);
  produce(0, 'HRD-16', 800, 'Presse 2');
  sell(0, C3, [['AGG-20', 900]]);
};
