# AggloStock — Gestion de stock

Application de bureau (Electron) de gestion de stock pour une usine de fabrication d'agglos
(blocs de béton creux, hourdis…). Projet réalisé dans le cadre d'un stage d'été (août 2026).

## Fonctionnalités

| Module | Description |
| --- | --- |
| **Tableau de bord** | Stock total, valeur du stock, production et ventes récentes, alertes de stock bas, derniers mouvements |
| **Produits finis** | Agglos 10/15/20/25, hourdis, etc. : prix, seuil d'alerte, **dosage par pièce** (ciment, sable, gravillon…) |
| **Matières premières** | Ciment, sable, gravillon, adjuvants : unité, coût, seuil d'alerte, valeur du stock |
| **Production** | Ordre de fabrication (OF) : ajoute les agglos au stock et **déduit automatiquement les matières** selon le dosage. Aperçu des besoins et de la production maximale possible ; refus si les matières sont insuffisantes |
| **Ventes & livraisons** | Bons de livraison (BL) multi-produits, contrôle du stock disponible, **impression du BL**, annulation avec remise en stock |
| **Approvisionnement** | Bons de réception (BR) de matières premières auprès des fournisseurs ; mise à jour du coût unitaire |
| **Inventaire** | Ajustement du stock après comptage physique (écart tracé avec motif) |
| **Mouvements** | Historique complet de chaque entrée/sortie avec stock après mouvement, filtres par type, article, période et recherche |
| **Clients / Fournisseurs** | Fiches tiers avec chiffre d'affaires / total des achats |
| **Paramètres** | Coordonnées de la société (en-tête des documents), sauvegarde/restauration, exports CSV pour Excel, réinitialisation |

Au premier lancement, l'application charge un **jeu de données de démonstration** (deux semaines
d'activité). Il peut être vidé dans *Paramètres → Vider toutes les données*.

## Installation et lancement

Prérequis : [Node.js](https://nodejs.org) 18 ou plus.

```bash
npm install
npm start
```

Créer un exécutable Windows portable (dossier `dist/`) :

```bash
npm run dist
```

Lancer les tests automatisés de la couche métier :

```bash
npm test
```

Raccourcis : `F5` recharge l'interface, `F12` ouvre les outils de développement.

## Architecture

```
main.js            Processus principal Electron : fenêtre, IPC, dialogues fichiers
preload.js         Pont sécurisé (contextBridge) entre l'interface et le processus principal
src/store.js       Logique métier et persistance (règles de stock, numérotation, validation)
src/seed.js        Données de démonstration
renderer/
  index.html       Structure de l'interface
  styles.css       Styles (écran + impression A4)
  app.js           Pages, formulaires, impression, exports
```

- **Sécurité** : `contextIsolation`, `sandbox` et `nodeIntegration: false` ; l'interface n'appelle
  que les opérations listées dans `Store.API`.
- **Persistance** : un fichier JSON dans le dossier utilisateur
  (`%APPDATA%\AggloStock\donnees-stock.json`, chemin affiché dans *Paramètres*), écrit de façon atomique (fichier temporaire puis renommage).
- **Transactions** : chaque opération travaille sur l'état complet ; en cas d'erreur (ex. stock
  insuffisant sur une ligne de vente), tout est annulé et rien n'est enregistré.
- **Traçabilité** : chaque variation de stock crée un mouvement (type, document, quantité signée,
  stock après, tiers). Les documents sont numérotés par année : `OF-2026-0001`, `BL-2026-0001`, `BR-2026-0001`.

## Remarques

Les dosages et les prix du jeu de démonstration sont **indicatifs** ; ils se modifient depuis
*Produits finis → Modifier* et *Matières premières → Modifier*.
