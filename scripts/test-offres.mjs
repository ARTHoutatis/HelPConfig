// Tests des règles vendeur direct / vendeur tiers et compteurs sur les données réelles.
// Usage : node scripts/test-offres.mjs   (ou bun scripts/test-offres.mjs)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { classifySeller, offerSellerIsDirect, offerShippingCost, optimizeBasketOffers, offerIsExcluded, textIsNotNew } from '../src/pages/offer-logic.js';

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

// Neuf seulement : reconditionné et occasion exclus (adresses réelles)
const neuf = url => !offerIsExcluded({ merchant: 'Alternate.de', url });
check('Alternate.de reconditionné', neuf('https://www.alternate.de/Corsair/RM850e-80-Plus-Gold-General%C3%BCberholt-PC-Netzteil/html/product/100192466'), false);
check('PcComponentes reconditionné', neuf('https://www.pccomponentes.com/asus-prime-b650m-a-wifi?refurbished=functional'), false);
check('PcComponentes comme neuf', neuf('https://www.pccomponentes.com/intel-core-i5-13600k-35-ghz-box?refurbished=seminew'), false);
check('produit neuf gardé', neuf('https://www.alternate.de/Corsair/RM1000e-1000W-Gold-PC-Netzteil/html/product/100098367'), true);
check('titre occasion', textIsNotNew("Carte graphique d'occasion"), true);
check('titre B-Ware', textIsNotNew('ASUS TUF B650 B-Ware'), true);
check('titre neuf', textIsNotNew('ASUS TUF Gaming B650-Plus WiFi'), false);

// Frais de port d'une sélection : un envoi par boutique, port connu le plus élevé sinon forfait.
check('port même boutique : le plus élevé', offerShippingCost([{ merchant: 'LDLC', price: 10, shipping: 5 }, { merchant: 'LDLC', price: 20, shipping: 7 }], 8.9), 7);
check('port même boutique : port offert prioritaire', offerShippingCost([{ merchant: 'LDLC', price: 10, shipping: 0 }, { merchant: 'LDLC', price: 20, shippingEstimated: true, shipping: 7 }], 8.9), 0);
check('port inconnu : forfait estimé', offerShippingCost([{ merchant: 'X', price: 10, shipping: null }], 8.9), 8.9);
check('port estimé : forfait', offerShippingCost([{ merchant: 'X', price: 10, shipping: 4, shippingEstimated: true }], 8.9), 8.9);
check('deux boutiques : somme des ports', offerShippingCost([{ merchant: 'A', price: 10, shipping: 4 }, { merchant: 'B', price: 20, shipping: null }], 8.9), 12.9);

// Optimisation du panier : déplacer deux composants chez un même marchand partage le port.
const a1 = { merchant: 'Boutique1', price: 100, shipping: 5 };
const a2 = { merchant: 'Boutique2', price: 102, shipping: 5 };
const b1 = { merchant: 'Boutique3', price: 50, shipping: 5 };
const b2 = { merchant: 'Boutique2', price: 51, shipping: 5 };
const opt = optimizeBasketOffers([a1, b1], [[a1, a2], [b1, b2]], 8.9);
check('répartition de départ 160', opt.baseTotal, 160);
check('regroupement trouvé à 158', opt.total, 158);
check('économie 2 €', opt.savings, 2);
check('changement signalé', opt.changed, true);
check('sélection regroupée chez Boutique2', opt.selection[0] === a2 && opt.selection[1] === b2, true);

// Aucun intérêt à changer : la sélection de départ reste.
const c1 = { merchant: 'A', price: 10, shipping: 4 };
const c2 = { merchant: 'B', price: 12, shipping: 4 };
const opt2 = optimizeBasketOffers([c1], [[c1, c2]], 8.9);
check('aucun changement sans économie', opt2.changed, false);
check('sélection inchangée', opt2.selection[0] === c1, true);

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
