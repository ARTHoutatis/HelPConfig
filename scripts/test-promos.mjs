// Tests des règles d'éligibilité des codes promo (données réelles du fichier promo-codes.json).
// Usage : node scripts/test-promos.mjs   (ou bun scripts/test-promos.mjs)
import { readFileSync } from 'node:fs';
import { promoMatchesProduct, promoMatchesBasket, promoRequiresDirect } from '../src/pages/promo-logic.js';

const promos = JSON.parse(readFileSync(new URL('../public/data/promo-codes.json', import.meta.url), 'utf8')).codes;
const byCode = code => promos.find(p => p.code === code);

let fails = 0;
function check(label, actual, expected) {
    if (actual === expected) return;
    fails++;
    console.log(`ÉCHEC : ${label} — attendu ${expected}, obtenu ${actual}`);
}

const gskillDdr5 = { id: 'ram-test', name: 'G.Skill Flare X5 32 Go (2×16) DDR5 6000 CL30', category: 'ram' };
const gskillDdr4 = { id: 'ram-ddr4', name: 'G.Skill Aegis 16 Go (2×8) DDR4 3200', category: 'ram' };
const rtxSoyo = { id: 'gpu-test', name: 'Soyo Radeon RX 6500 XT 4 Go', category: 'gpu' };
const rtxMsi = { id: 'gpu-msi', name: 'MSI GeForce RTX 5060 Ventus 2X OC 8 Go', category: 'gpu' };
const seasonicBc = { id: 'psu-bc', name: 'Seasonic Core BC 750 W 80+ Bronze', category: 'psu' };
const seasonicGc = { id: 'psu-gc', name: 'Seasonic Core GC 850 W 80+ Gold', category: 'psu' };
const thermalright = { id: 'cool-tr', name: 'Thermalright Peerless Assassin 120 SE', category: 'cooling' };
const lianLi = { id: 'case-ll', name: 'Lian Li Lancool 216', category: 'case' };
const beQuiet = { id: 'psu-bq', name: 'be quiet! Pure Power 12 M 850 W 80+ Gold', category: 'psu' };

// Une règle d'éligibilité existe pour chaque code.
for (const p of promos) {
    if (!p.applies || typeof p.applies !== 'object') { fails++; console.log(`ÉCHEC : règle manquante pour ${p.code}`); }
}

// Codes produit : uniquement sur les références concernées.
check('NOELGSKILL sur RAM DDR5 G.Skill', promoMatchesProduct(byCode('NOELGSKILL'), gskillDdr5), true);
check('NOELGSKILL sur RAM DDR4 G.Skill', promoMatchesProduct(byCode('NOELGSKILL'), gskillDdr4), false);
check('NOELGSKILL sur GPU Soyo', promoMatchesProduct(byCode('NOELGSKILL'), rtxSoyo), false);
check('NOELGSKILL exige un vendeur direct', promoRequiresDirect(byCode('NOELGSKILL')), true);
check('SEAS5 sur Seasonic Core BC', promoMatchesProduct(byCode('1FONOELSEAS5'), seasonicBc), true);
check('SEAS5 sur Seasonic Core GC', promoMatchesProduct(byCode('1FONOELSEAS5'), seasonicGc), false);
check('THE5 sur Thermalright', promoMatchesProduct(byCode('1FONOELTHE5'), thermalright), true);
check('THE5 sur GPU Soyo', promoMatchesProduct(byCode('1FONOELTHE5'), rtxSoyo), false);
check('IAN5 sur Lian Li', promoMatchesProduct(byCode('1FONOELIAN5'), lianLi), true);
check('BQ5 sur be quiet!', promoMatchesProduct(byCode('1FONOELBQ5'), beQuiet), true);

// Code ambigu (MSI) : pas sur la carte produit, mais visible dans le panier avec ses conditions.
check('MSI pas sur la carte GPU MSI', promoMatchesProduct(byCode('MSI'), rtxMsi), false);
check('MSI dans le panier avec un GPU MSI', promoMatchesBasket(byCode('MSI'), [{ product: rtxMsi, price: 300, direct: true }]), true);
check('MSI dans le panier sans produit MSI', promoMatchesBasket(byCode('MSI'), [{ product: rtxSoyo, price: 100, direct: true }]), false);

// Codes de commande : montant minimum et vendeur direct.
check('ZOU sous 50 € masqué', promoMatchesBasket(byCode('ZOU'), [{ product: rtxSoyo, price: 40, direct: true }]), false);
check('ZOU à 50 € affiché', promoMatchesBasket(byCode('ZOU'), [{ product: gskillDdr5, price: 120, direct: true }]), true);
check('ZOU vendeur tiers masqué', promoMatchesBasket(byCode('ZOU'), [{ product: gskillDdr5, price: 120, direct: false }]), false);
check('HOPLA sous 100 € masqué', promoMatchesBasket(byCode('HOPLA'), [{ product: rtxSoyo, price: 99, direct: true }]), false);
check('NOEL5 vendeur tiers masqué', promoMatchesBasket(byCode('NOEL5'), [{ product: rtxSoyo, price: 100, direct: false }]), false);

// Achat groupé boîtier + alimentation : les deux catégories chez le même marchand.
check('BUNCASEPSU boîtier seul masqué', promoMatchesBasket(byCode('BUNCASEPSU'), [{ product: lianLi, price: 100, direct: true }]), false);
check('BUNCASEPSU boîtier + alim affiché', promoMatchesBasket(byCode('BUNCASEPSU'), [
    { product: lianLi, price: 100, direct: true },
    { product: beQuiet, price: 110, direct: true }
]), true);
check('BUNCASEPSU boîtier + GPU masqué', promoMatchesBasket(byCode('BUNCASEPSU'), [
    { product: lianLi, price: 100, direct: true },
    { product: rtxSoyo, price: 100, direct: true }
]), false);

// Codes sans rapport avec une config GPU + RAM affichés nulle part.
for (const code of ['1FONOELXIG10', '1FONOELTHE5', '1FONOELSEAS5', '1FONOELBQ5', '1FONOELPHT5', '1FONOELIAN5', '1FONOELMON20', '1FONOELZA10', '1FONOELGAM10']) {
    check(`${code} masqué sur GPU Soyo`, promoMatchesProduct(byCode(code), rtxSoyo), false);
    check(`${code} masqué sur RAM G.Skill`, promoMatchesProduct(byCode(code), gskillDdr5), false);
}

// Codes génériques uniquement dans le panier, jamais sur une carte produit.
for (const code of ['ZOU', 'APPLI', 'FAVORI', 'HOPLA', 'NOEL5', 'FREESHIP']) {
    check(`${code} jamais sur une carte produit`, promoMatchesProduct(byCode(code), rtxSoyo), false);
}

if (fails) {
    console.log(`test-promos : ${fails} échec(s)`);
    process.exit(1);
}
console.log('test-promos : OK (0 échec)');
