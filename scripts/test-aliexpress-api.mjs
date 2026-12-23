/**
 * Test de la lecture par l'API AliExpress (sans réseau, réponses simulées).
 * Lancement : bun scripts/test-aliexpress-api.mjs
 */
import { signer, creerClient, erreurApi, lireTitre, libelleSku, lireDetail, collecter } from './aliexpress-api.mjs';
import { construireVariantes } from '../src/pages/variantes-logic.js';
import { budgetOfferEligible } from '../src/pages/assistant-logic.js';

let failures = 0;
const egal = (label, recu, attendu) => {
    const ok = JSON.stringify(recu) === JSON.stringify(attendu);
    if (!ok) failures++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${ok ? '' : ' — reçu ' + JSON.stringify(recu)}`);
};
const NOW = Date.parse('2026-12-23T20:00:00Z');
const TITRE = 'Mémoire RAM Netac Shadow III DDR4 8G 16G 8Gx2 3200MHz 3600MHz avec dissipateur thermique pour ordinateur de bureau';
const sku = (props, prix, plus = {}) => ({ sku_properties: props, sale_price_with_tax: String(prix), currency: 'EUR', shipping_fees: '0', ...plus });
// Prix inventés pour le test seulement : ils ne vont dans aucun fichier du site.
const detail = (skus, titre = TITRE, info = {}) => ({ result: { code: 200, success: true, result: { ae_item_info: { title: titre, ...info }, ae_item_sku_info: { traffic_sku_info_list: skus } } } });
const P = { id: '1005012345678901', titre: TITRE };

egal('signature HMAC-SHA256 (exemple connu)', signer({ 'The quick brown fox jumps over the lazy ': 'dog' }, 'key'), 'F7BC83F430538424B13298E6AA6FB143EF4D59A14946175997479DBC2D1A3CD8');
egal('signature : ordre des paramètres sans effet', signer({ b: '2', a: '1' }, 's'), signer({ a: '1', b: '2' }, 's'));
egal('titres', [
    lireTitre(TITRE), lireTitre('CUSU SSD NVMe M.2 1TB 2TB PCIe 4.0'), lireTitre('Netac SSD externe portable USB 1TB'), lireTitre('RAM DDR4 8GB sans marque'),
    lireTitre('JUHOR DDR4 SODIMM laptop 16GB').format, lireTitre('Netac DDR4 ECC REG serveur 32GB')
], [{ marque: 'Netac', categorie: 'ram', format: 'DIMM', type: 'DDR4' }, { marque: 'CUSU', categorie: 'storage', interface: 'NVMe' }, null, null, 'SODIMM', null]);
egal('libellé : trois formes possibles, pays retiré', [
    libelleSku({ sku_properties: 'Memory Capacity:3200MHz 8GBx2;Ships From:China Mainland' }),
    libelleSku({ sku_properties: '[{"sku_property_name":"Capacité","sku_property_value":"16GB"},{"sku_property_name":"Expédié de","sku_property_value":"France"}]' }),
    libelleSku({ color: 'Noir', size: '1TB' })
], ['3200MHz 8GBx2', '16GB', 'Noir 1TB']);

const lu = lireDetail(detail([
    sku('Capacity:3200MHz 8GB', 30), sku('Capacity:3200MHz 16GB', 55), sku('Capacity:3200MHz 8GBx2;Ships From:China', 60, { shipping_fees: '5' }),
    sku('Capacity:3200MHz 8GBx2;Ships From:France', 62), sku('Capacity:3600MHz 16GBx2', 110),
    sku('Capacity:3200MHz 16GB 2pcs', 100), sku('Capacity:3200MHz 32GB', 90, { currency: 'USD' }), sku('Capacity:3200MHz 4GB', '')
]), P, NOW);
egal('une variante par choix, avec son prix', lu.annonces[0].variantes.map(v => [v.capaciteGo, v.barrettes, v.frequence, v.prix, v.port]),
    [[8, 1, 3200, 30, 0], [16, 1, 3200, 55, 0], [16, 2, 3200, 62, 0], [32, 2, 3600, 110, 0]]);
egal('le douteux est écarté, pas deviné', lu.ecartees.map(e => e.raison), ['libellé pas assez clair', 'pas de prix TTC en euros', 'pas de prix TTC en euros']);
egal('occasion refusée', lireDetail(detail([sku('Capacity:3200MHz 8GB', 30)], TITRE, { condition: 'used' }), P, NOW).annonces, []);
egal('DDR4 et DDR5 dans la même annonce : deux annonces', lireDetail(detail([sku('T:DDR4 3200MHz 8GB', 30), sku('T:DDR5 5600MHz 16GB', 80)], 'KingBank RAM DDR4 DDR5 desktop'), P, NOW).annonces.map(a => a.type), ['DDR4', 'DDR5']);
egal('SSD : une pièce par capacité', lireDetail(detail([sku('Size:512GB', 40), sku('Size:1TB', 70), sku('Size:2TB', 130)], 'Fanxiang SSD NVMe M.2 PCIe 4.0 interne'), P, NOW).annonces[0].variantes.map(v => v.capaciteGo), [512, 1000, 2000]);

const { products, offers } = construireVariantes({ annonces: lu.annonces }, { auto: true });
const offre = Object.values(offers)[2][0];
egal('pièces et offres du configurateur', [products.length, products[2].name, offre.price, offre.shipping, offre.url, products[0].annonce.auto],
    [4, 'Netac Shadow III 16 Go (2×8) DDR4 3200', 62, 0, 'https://fr.aliexpress.com/item/1005012345678901.html', true]);
egal('l\'assistant écarte toujours AliExpress', budgetOfferEligible(offre, NOW, { maxAgeH: 24 }), false);

// Client : la clé secrète ne part jamais, et les erreurs sont claires.
let envoye = '';
const client = rep => creerClient({ cle: '123', secret: 'SECRET-TEST', pause: 0, chercher: async (url, o) => { envoye = url + ' ' + o.body; return { ok: true, json: async () => rep }; } });
await client({ resp_result: {} })('m', { keywords: 'Netac' });
egal('la clé secrète n\'est pas envoyée', [envoye.includes('SECRET-TEST'), /sign=[0-9A-F]{64}/.test(envoye), envoye.includes('keywords=Netac')], [false, true, true]);
egal('droit manquant : message clair', erreurApi({ code: 'InsufficientPermission', type: 'ISV', message: 'x' }).startsWith('ta clé n\'a pas encore ce droit'), true);

// Collecte.
const faux = etat => async (methode) => {
    if (etat.panne) return client({ error_response: { code: 7, msg: 'App Call Limited' } })(methode, {});
    return methode.endsWith('product.query')
        ? { resp_result: { result: { products: [{ product_id: Number(P.id), product_title: TITRE }, { product_id: 1005099999999999, product_title: 'Coque de téléphone' }] } } }
        : detail(etat.skus);
};
const etat = { skus: [sku('Capacity:3200MHz 8GB', 30)] };
const lancer = anciennes => collecter({ appeler: faux(etat), anciennes, recherches: ['Netac'], maintenant: () => NOW });
const un = await lancer([]);
egal('collecte : seule la bonne annonce est lue', [un.bilan.lues, un.annonces.length, un.bilan.variantes], [1, 1, 1]);
etat.skus = [];
let suite = await lancer(un.annonces);
egal('annonce absente une fois : gardée', suite.annonces.length, 1);
suite = await lancer((await lancer(suite.annonces)).annonces);
egal('absente trois fois : retirée', suite.annonces.length, 0);
etat.panne = true;
const panne = await lancer(un.annonces);
egal('quota atteint : arrêt, rien n\'est perdu', [panne.annonces.length, panne.bilan.lues, panne.bilan.arret], [1, 0, 'limite d\'appels atteinte. Relance plus tard.']);

console.log(failures ? `\n${failures} échec(s)` : '\ntest-aliexpress-api : OK');
if (failures) process.exitCode = 1;
