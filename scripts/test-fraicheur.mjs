// Tests de fraîcheur des offres (dates simulées en mémoire, aucune donnée modifiée).
// Usage : node scripts/test-fraicheur.mjs
import { offerAgeHours, offerIsStale, sortOffers, pickBestOffer, formatOfferAge } from '../src/pages/offer-logic.js';

let fails = 0;
function check(label, actual, expected) {
    if (JSON.stringify(actual) === JSON.stringify(expected)) return;
    fails++;
    console.log(`ÉCHEC : ${label} — attendu ${JSON.stringify(expected)}, obtenu ${JSON.stringify(actual)}`);
}

const now = Date.parse('2026-12-20T12:00:00Z');
const ago = h => new Date(now - h * 36e5).toISOString();
const offers = [
    { id: 'stale-cheap', stock: true, price: 100, total: 100, updatedAt: ago(30) },
    { id: 'fresh-expensive', stock: true, price: 130, total: 130, updatedAt: ago(2) },
    { id: 'fresh-mid', stock: true, price: 120, total: 120, updatedAt: ago(1) },
    { id: 'oos-fresh', stock: false, price: 90, total: 90, updatedAt: ago(1) },
    { id: 'stale-oos', stock: false, price: 80, total: 80, updatedAt: ago(48) }
];

check('âge 2 h', Math.round(offerAgeHours(offers[1], now) * 100) / 100, 2);
check('périmée à 30 h', offerIsStale(offers[0], now), true);
check('fraîche à 23 h', offerIsStale({ updatedAt: ago(23) }, now), false);
check('date absente = périmée', offerIsStale({ updatedAt: null }, now), true);

const sorted = sortOffers(offers, now).map(o => o.id);
check('tri fraîche en stock, périmée en stock, rupture fraîche, rupture périmée',
    sorted, ['fresh-mid', 'fresh-expensive', 'stale-cheap', 'oos-fresh', 'stale-oos']);

check('meilleur prix = offre fraîche la moins chère', pickBestOffer(offers, now).id, 'fresh-mid');
check('meilleur prix sans offre fraîche = dernier prix connu', pickBestOffer([
    { id: 'stale', stock: true, price: 100, total: 100, updatedAt: ago(30) }
], now).id, 'stale');
check('aucune offre en stock', pickBestOffer([{ id: 'x', stock: false, price: 10, total: 10, updatedAt: ago(1) }], now), null);

check('libellé 2 h', formatOfferAge(2), 'relevé il y a 2 h');
check('libellé 30 min', formatOfferAge(0.5), 'relevé il y a 30 min');
check('libellé 3 j', formatOfferAge(72), 'relevé il y a 3 j');
check('libellé inconnu', formatOfferAge(Infinity), 'date de relevé inconnue');

console.log(fails === 0 ? 'test-fraicheur : OK (0 échec)' : `test-fraicheur : ${fails} échec(s)`);
process.exitCode = fails === 0 ? 0 : 1;
