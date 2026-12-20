// Tests des règles vendeur direct / vendeur tiers et compteurs sur les données réelles.
// Usage : node scripts/test-offres.mjs   (ou bun scripts/test-offres.mjs)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { classifySeller, offerSellerIsDirect } from '../src/pages/offer-logic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
function check(label, actual, expected) {
    if (actual === expected) return;
    fails++;
    console.log(`ÉCHEC : ${label} — attendu ${expected}, obtenu ${actual}`);
}

// Cas de référence
check('sans vendeur', classifySeller('LDLC', ''), 'direct');
check('vendeur = boutique', classifySeller('LDLC', 'LDLC'), 'direct');
check('Amazon vendeur Amazon', classifySeller('Amazon.fr', 'Amazon'), 'direct');
check('Amazon vendeur tiers', classifySeller('Amazon.fr', 'x-kom'), 'marketplace');
check('E.Leclerc Topbiz', classifySeller('E.Leclerc', 'Topbiz'), 'marketplace');
check('E.Leclerc Stock e-commerce', classifySeller('E.Leclerc', 'Stock e-commerce'), 'marketplace');
check('E.Leclerc ZOOMICI', classifySeller('E.Leclerc', 'ZOOMICI'), 'marketplace');
check('PcComponentes vendeur tiers', classifySeller('PcComponentes', 'Leasi-fr'), 'marketplace');
check('PcComponentes direct', classifySeller('PcComponentes', 'PcComponentes'), 'direct');
check('ancien format sans sellerType', offerSellerIsDirect({ merchant: 'E.Leclerc', seller: 'Topbiz' }), false);
check('sellerType direct prioritaire', offerSellerIsDirect({ merchant: 'E.Leclerc', seller: 'Topbiz', sellerType: 'direct' }), true);
check('sellerType marketplace prioritaire', offerSellerIsDirect({ merchant: 'LDLC', seller: '', sellerType: 'marketplace' }), false);

// Compteurs sur public/data (si présent)
let data = null;
try { data = JSON.parse(readFileSync(path.join(ROOT, 'public', 'data', 'offers.json'), 'utf8')); } catch { /* absent */ }
if (data && data.offers) {
    let total = 0, inStock = 0, direct = 0, directStock = 0, marketStock = 0, eLeclercStock = 0, eLeclercDirect = 0;
    const byCat = new Map();
    let components = { components: [] };
    try { components = JSON.parse(readFileSync(path.join(ROOT, 'public', 'data', 'components.json'), 'utf8')); } catch { /* absent */ }
    const catOf = new Map((components.components || []).map(c => [c.id, c.category]));
    const eligible = new Map();
    for (const [id, list] of Object.entries(data.offers)) {
        if (!Array.isArray(list)) continue;
        for (const o of list) {
            if (!o) continue;
            total++;
            const directOffer = offerSellerIsDirect(o);
            if (directOffer) direct++;
            if (o.stock) {
                inStock++;
                if (directOffer) {
                    directStock++;
                    const cat = catOf.get(id);
                    if (cat) eligible.set(cat, (eligible.get(cat) || 0) + 1);
                } else marketStock++;
                if (o.merchant === 'E.Leclerc') {
                    eLeclercStock++;
                    if (directOffer) eLeclercDirect++;
                }
            }
        }
    }
    console.log(`Offres : ${total} au total, ${inStock} en stock.`);
    console.log(`Vendeurs directs : ${direct} offres (${directStock} en stock) ; vendeurs tiers en stock : ${marketStock}.`);
    console.log(`E.Leclerc : ${eLeclercStock} offres en stock, dont ${eLeclercDirect} classées directes.`);
    const cats = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling'];
    console.log('Composants avec au moins une offre directe en stock : ' + cats.map(c => `${c} ${eligible.get(c) || 0}`).join(', '));
}

console.log(fails === 0 ? 'test-offres : OK (0 échec)' : `test-offres : ${fails} échec(s)`);
process.exitCode = fails === 0 ? 0 : 1;
