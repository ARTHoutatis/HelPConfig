// Test de la reconnaissance des processeurs (titres lus dans les boutiques) : bun scripts/test-processeurs.mjs
import assert from 'node:assert/strict';
import { inferBulkProduct, matchScore } from './update-prices.mjs';

const lire = title => inferBulkProduct({ title, categoryHint: 'cpu' });
const attendus = [
    ['AMD Ryzen 7 7800X3D (4.2 GHz) - Version Tray', 'AMD Ryzen 7 7800X3D', 'AM5', 120],
    ['AMD Ryzen 7 7700X3D WOF', 'AMD Ryzen 7 7700X3D', 'AM5', 120],
    ['AMD Ryzen 5 7500X3D Tray', 'AMD Ryzen 5 7500X3D', 'AM5', 65],
    ['AMD Ryzen 5 7500 BOX', 'AMD Ryzen 5 7500', 'AM5', 65],
    ['AMD Ryzen 5 5500F (3.0 GHz)', 'AMD Ryzen 5 5500F', 'AM4', 65],
    ['AMD Ryzen 9 7900 BOX', 'AMD Ryzen 9 7900', 'AM5', 65],
    ['Intel Core i7-14700KF 3,4 GHz (Raptor Lake Refresh) socket 1700 - tray', 'Intel Core i7-14700KF', 'LGA1700', 125],
    ['Intel Core i7-14700F 2,1 GHz (Raptor Lake Refresh) socket 1700 - boxed', 'Intel Core i7-14700F', 'LGA1700', 65],
    ['Intel Core i7-12700F 2,10 GHz (Alder Lake-S) socket 1700 - boxed', 'Intel Core i7-12700F', 'LGA1700', 65],
    ['Intel Core Ultra 7 270K Plus', 'Intel Core Ultra 7 270K Plus', 'LGA1851', 125],
    ['Intel Core Ultra 5 250K Plus - tray', 'Intel Core Ultra 5 250K Plus', 'LGA1851', 125]
];
for (const [titre, nom, socket, tdp] of attendus) {
    const c = lire(titre);
    assert.ok(c, `reconnu : ${titre}`);
    assert.deepEqual([c.name, c.socket, c.tdp], [nom, socket, tdp], titre);
}
// Pas un processeur seul et neuf, ou modèle inconnu
for (const titre of ['Intel Core Ultra 7 270K', 'AMD Ryzen Threadripper 2950X WOF', 'PC gamer Ryzen 5 7600', 'AMD Ryzen 7 7800X3D Tray occasion',
    'Ventirad pour AMD Ryzen 7 7700X3D', 'AMD Ryzen 5 7600 Tray + ventirad']) assert.equal(lire(titre), null, titre);
// Modèles voisins jamais mélangés
const fiche = name => ({ category: 'cpu', name });
assert.equal(matchScore(fiche('AMD Ryzen 5 7500'), 'AMD Ryzen 5 7500F Tray'), null);
assert.equal(matchScore(fiche('AMD Ryzen 5 7500'), 'AMD Ryzen 5 7500X3D'), null);
assert.equal(matchScore(fiche('Intel Core Ultra 7 265K'), 'Intel Core Ultra 7 265K Plus'), null);
assert.notEqual(matchScore(fiche('AMD Ryzen 7 9800X3D'), 'AMD Ryzen 7 9800X3D Tray'), null);
// « Tray » reste refusé hors processeurs
assert.equal(matchScore({ category: 'storage', name: 'Samsung 990 Pro 1 To' }, 'Samsung 990 Pro 1 To tray'), null);
console.log('Processeurs : tout est bon');
