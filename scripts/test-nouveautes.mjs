/**
 * Test de la recherche de nouveautés (crawl-sitemaps.mjs), des codes-barres et des prix notés à la main.
 * Aucune vraie boutique n'est lue : les réponses sont fausses et les fichiers sont dans un dossier temporaire.
 * Lancement : bun scripts/test-nouveautes.mjs
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { codeBarres, articleAlternate, vendeurGalaxus, portGalaxus } from './codes-produits.mjs';
import { SHOPS, autreVersion, collecter, enFrancais, titreCaseking, precisionsCaseking } from './crawl-sitemaps.mjs';
import { creerRelecteur } from './prix-direct.mjs';
import { reprendre } from './releve-continu.mjs';
import { __remiseAZero } from './politesse.mjs';

// 1. Codes-barres
assert.equal(codeBarres('0730143314190'), '730143314190');
assert.equal(codeBarres('730143314190'), '730143314190', 'avec ou sans zéro au début : même code');
assert.equal(codeBarres('4711498480859'), '4711498480859');
for (const faux of ['4711498480858', 'GCAS-473', '100-100000927MPK', '', null, '0000000000000', '2000000000008', '12345670']) assert.equal(codeBarres(faux), '', `refusé : ${faux}`);
assert.equal(articleAlternate('https://www.alternate.fr/AMD/Ryzen-5/html/product/1831263'), '1831263');
assert.equal(articleAlternate('https://www.alternate.be/AMD/Ryzen-5/html/product/1831263'), '');
assert.equal(vendeurGalaxus('x\\"merchant\\":null,\\"y'), 'direct');
assert.equal(vendeurGalaxus('{"merchant":{"name":"Autre"}} "merchant":null'), 'tiers');
assert.equal(vendeurGalaxus('<html>'), 'inconnu');
assert.deepEqual([portGalaxus(38.99), portGalaxus(39)], [3.9, 0]);

// 2. Catégorie lue dans l'adresse
const cat = (boutique, url) => (SHOPS[boutique].discoverCandidate(url) ? SHOPS[boutique].urlCategory(url) : null);
const ck = fin => cat('caseking', 'https://www.caseking.de/' + fin);
assert.equal(ck('asus-geforce-gt-730-2g-2048-mb-gddr5/GCAS-473.html'), 'gpu');
assert.equal(ck('en/asus-geforce-gt-730/GCAS-473.html'), null, 'page anglaise : doublon');
assert.equal(ck('alpenfoehn-brocken-4-cpu-kuehler-120mm/CPAF-056.html'), 'cooling');
assert.equal(ck('alpenfoehn-brocken-4-cpu-kuehler-120mm/CPAF-056-A1.html'), null, 'retour client : pas neuf');
assert.equal(ck('patriot-p300-nvme-ssd-256gb/MEPM-033.html'), 'storage');
assert.equal(ck('lian-li-galahad-ii-240-aio-wasserkuehlung-argb/WASE-100.html'), 'cooling');
assert.equal(ck('bitspower-kabelbinder-set/ZUUV-018.html'), null);
const im = fin => cat('infomax', 'https://infomaxparis.com/fr/' + fin);
assert.deepEqual([im('memoire-ram/34665-adata.html'), im('ventilateur-pc-gamer/35867-masterfan.html'), im('341-boitier-atx-blanc')], ['ram', null, null]);
const al = nom => cat('alternate', `https://www.alternate.fr/X/${encodeURIComponent(nom)}/html/product/100`);
assert.equal(al('32-Go-DDR5-6000-1x-32-Go-mémoire-vive'), 'ram');
assert.equal(al('ROG-MAXIMUS-Z890-APEX-carte-mère-socket-1851'), 'motherboard');
assert.equal(al('icue-link-titan-360-reconditionné-watercooling'), null);
assert.equal(al('Dynamic-3-120-ventilateur-de-boîtier'), null);
const gx = nom => cat('galaxus', `https://www.galaxus.fr/fr/s1/product/${nom}-123`);
assert.deepEqual([gx('ocypus-delta-c40-digital-white-matx-mini-itx-boitier-pc'), gx('cooler-master-hyper-212-ventirad-processeur'), gx('hp-omen-geforce-rtx-5060-ti-pc'), gx('phs-memory-pour-asus-1-x-16gb-ram')], ['case', 'cooling', null, null]);
assert.ok(SHOPS.rueducommerce.sitemapPick('https://www.rueducommerce.fr/products_sitemap.xml'));
assert.ok(!SHOPS.rueducommerce.sitemapPick('https://www.rueducommerce.fr/product-mktp-sitemap_02.xml'), 'vendeurs tiers jamais lus');
assert.equal(cat('1fodiscount', 'https://www.1fodiscount.com/p179356-processeur-amd-ryzen-5-5600-44-ghz-am4-sans-igpu/'), 'cpu');

// 3. Titres allemands
assert.equal(titreCaseking('Lian Li SX850P SX Series Netzteil, vollmodular, ATX 3.1, PCIe 5.1, 80 PLUS Platinum - 850 Watt, schwarz', 'psu'), 'Lian Li SX850P SX Series alimentation 850 W noir');
assert.equal(titreCaseking('ASUS TUF B850M', 'motherboard'), 'ASUS TUF B850M');
assert.equal(enFrancais('Corsair Rot Edition'), 'Corsair Rot Edition', 'texte non allemand : rien ne change');
assert.equal(precisionsCaseking('<li>Intel-Sockel: LGA 1700, 1200<br> AMD-Sockel: AM5, AM4</li>', 'cooling'), 'socket LGA 1700, 1200 AM5, AM4');

// Même gamme, autre produit
const carteMere = { category: 'motherboard', name: 'ASRock B850 PRO A WiFi', ramType: 'DDR5' };
assert.ok(autreVersion(carteMere, null, 'ASRock B850M Pro-A WiFi DDR5'));
assert.equal(autreVersion(carteMere, null, 'ASRock B850 Pro-A WiFi, AMD B850 Mainboard'), null);
assert.ok(autreVersion({ ...carteMere, name: 'Gigabyte B760M DS3H' }, null, 'Gigabyte B760M DS3H DDR4'));
assert.ok(autreVersion({ ...carteMere, name: 'ASRock B760M HDV M' }, { url: 'https://www.alternate.de/ASRock/B760M-HDV-M-2-D4-Mainboard/html/product/1' }, 'ASRock B760M-HDV/M.2'));
const kit = { category: 'ram', name: 'Kit', capacityGo: 32, modules: 2, type: 'DDR5' };
assert.ok(autreVersion(kit, null, 'Corsair 32 Go (1x 32 Go) DDR5'));
assert.equal(autreVersion(kit, null, 'Corsair 32 Go (2x 16 Go) DDR5'), null);
assert.ok(autreVersion({ category: 'gpu', name: 'Inno3D RTX 5080 iChill X3' }, null, 'Inno3D RTX 5080 iChill Frostbite'));

// 4. Passage complet avec de fausses boutiques
const dossier = await mkdtemp(path.join(os.tmpdir(), 'nouveautes-'));
const lireJson = async n => JSON.parse(await readFile(path.join(dossier, n), 'utf8'));
const ecrireJson = (n, d, dans = dossier) => writeFile(path.join(dans, n), JSON.stringify(d));
const VIEUX = '2026-12-20T10:00:00.000Z';
const vraiFetch = globalThis.fetch;
const fiche = ({ nom, marque, ean, prix, stock = 'InStock', vendeur, fil, extra = '' }) => `<html><head><script type="application/ld+json">${JSON.stringify([
    { '@context': 'https://schema.org', '@type': 'Product', name: nom, brand: { '@type': 'Brand', name: marque }, gtin: ean,
        offers: { '@type': 'Offer', price: prix, priceCurrency: 'EUR', availability: `https://schema.org/${stock}`, itemCondition: 'https://schema.org/NewCondition', ...(vendeur ? { seller: { name: vendeur } } : {}) } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: fil.map((name, i) => ({ '@type': 'ListItem', position: i + 1, name })) }
])}</script></head><body>${extra}${' '.repeat(1500)}</body></html>`;
const plan = urls => `<urlset>${urls.map(u => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
const index = urls => `<sitemapindex>${urls.map(u => `<sitemap><loc>${u}</loc></sitemap>`).join('')}</sitemapindex>`;
const rdc = 'https://www.rueducommerce.fr', gal = 'https://www.galaxus.fr';
const EAN = '4711377460880';
const pages = {
    [`${rdc}/robots.txt`]: 'User-agent: *\nDisallow: /recherche/',
    [`${rdc}/sitemap_index.xml`]: index([`${rdc}/product-mktp-sitemap.xml`, `${rdc}/products_sitemap.xml`]),
    [`${rdc}/products_sitemap.xml`]: plan([1, 2, 3].map(n => `${rdc}/p/r${n}.html`)),
    [`${rdc}/p/r1.html`]: fiche({ nom: 'Carte au nom illisible XZ-9', marque: 'MSI', ean: EAN, prix: 330, vendeur: 'Rue du Commerce', fil: ['Informatique', 'Composants', 'Carte graphique', 'x'] }),
    [`${rdc}/p/r2.html`]: fiche({ nom: 'Boîtier tiers', marque: 'Antec', ean: '', prix: 50, vendeur: 'Boutique inconnue', fil: ['Informatique', 'Boîtier', 'x'] }),
    [`${rdc}/p/r3.html`]: fiche({ nom: 'Aspirateur', marque: 'X', ean: '', prix: 50, vendeur: 'Rue du Commerce', fil: ['Maison', 'Aspirateur', 'x'] }),
    [`${gal}/robots.txt`]: 'User-agent: *\nDisallow: */search',
    [`${gal}/sitemap/v2/products-sitemap.xml`]: index([`${gal}/sitemap/v2/products-0.xml`]),
    [`${gal}/sitemap/v2/products-0.xml`]: plan([`${gal}/fr/s8/product/sandales-1`, `${gal}/fr/s1/product/msi-ventus-carte-graphique-11`, `${gal}/fr/s1/product/msi-ventus-carte-graphique-12`]),
    [`${gal}/fr/s1/product/msi-ventus-carte-graphique-11`]: fiche({ nom: 'Ventus', marque: 'MSI', ean: EAN, prix: 320, fil: ['IT', 'Carte graphique', 'x'], extra: '"merchant":{"name":"Tiers"}' }),
    [`${gal}/fr/s1/product/msi-ventus-carte-graphique-12`]: fiche({ nom: 'Ventus', marque: 'MSI', ean: EAN, prix: 325, fil: ['IT', 'Carte graphique', 'x'], extra: '"merchant":null' })
};
const demandees = [];
const log = console.log;
try {
    const gpu = { id: 'gpu-1', category: 'gpu', name: 'MSI GeForce RTX 5060 Ventus 2X OC 8 Go', price: 340, priceSource: 'A', priceUpdatedAt: VIEUX };
    const pcc = { merchant: 'PcComponentes', price: 300, url: 'https://www.pccomponentes.fr/x', stock: true, updatedAt: VIEUX, shipping: 0, sellerType: 'direct' };
    await ecrireJson('components.json', { components: [gpu] });
    await ecrireJson('offers.json', { offers: { 'gpu-1': [{ merchant: 'A', price: 340, url: 'https://a.fr/1', stock: true, updatedAt: VIEUX, shipping: 0, sellerType: 'direct', ean: EAN }, pcc] } });
    await ecrireJson('price-history.json', { products: {} });
    globalThis.fetch = async adresse => {
        const url = String(adresse);
        demandees.push(url);
        const texte = pages[url];
        return new Response(texte ?? 'absent', { status: texte ? 200 : 404, headers: { 'content-type': 'text/html' } });
    };
    console.log = () => {};
    const etat = path.join(dossier, 'etat.json');
    const options = { dossier, etat, refresh: false, minutes: 1, gapMs: 1, shops: ['rueducommerce', 'galaxus'], marque: true };
    const bilan = await collecter(options);
    console.log = log;
    const offres = (await lireJson('offers.json')).offers['gpu-1'];
    assert.equal(bilan.offres, 2);
    assert.deepEqual(offres.filter(o => o.enLigne).map(o => [o.merchant, o.price, o.ean]).sort(), [['Galaxus', 325, EAN], ['Rue du Commerce', 330, EAN]], 'reliées par code-barres, vendeurs tiers écartés');
    assert.equal(offres.find(o => o.merchant === 'Galaxus').shipping, 0);
    assert.ok(offres.some(o => o.merchant === 'A'), 'les autres offres restent');
    assert.ok(!demandees.some(u => u.includes('mktp') || u.includes('sandales')));
    // Au passage suivant, rien de connu n'est relu.
    demandees.length = 0;
    console.log = () => {};
    await collecter(options);
    console.log = log;
    assert.ok(!demandees.some(u => u.endsWith('/p/r1.html') || u.endsWith('/p/r3.html') || u.endsWith('graphique-12')));
    // Boutique qui a refusé il y a peu : aucune requête.
    demandees.length = 0;
    __remiseAZero();
    await ecrireJson('arrets.json', { 'www.galaxus.fr': { fin: new Date(Date.now() + 1e6).toISOString(), raison: 'refus' } });
    console.log = () => {};
    await collecter({ ...options, shops: ['galaxus'], arrets: path.join(dossier, 'arrets.json') });
    console.log = log;
    assert.deepEqual(demandees, []);

    // 5. Prix noté à la main
    const relecteur = creerRelecteur({ dossier, miroir: null, fichierArrets: path.join(dossier, 'a.json') });
    assert.ok((await relecteur.noterPrixVu({ id: 'gpu-1', url: 'https://www.pccomponentes.fr/autre', prix: 300 })).erreur);
    assert.ok((await relecteur.noterPrixVu({ id: 'gpu-1', url: pcc.url, prix: 1 })).erreur);
    assert.ok((await relecteur.noterPrixVu({ id: 'gpu-1', url: pcc.url, prix: 100 })).aConfirmer);
    const note = await relecteur.noterPrixVu({ id: 'gpu-1', url: pcc.url, prix: 289.9 });
    assert.equal(note.offre.price, 289.9);
    const relu = (await lireJson('offers.json')).offers['gpu-1'].find(o => o.merchant === 'PcComponentes');
    assert.ok(relu.price === 289.9 && relu.vuParMoi && Date.parse(relu.updatedAt) > Date.parse(VIEUX));
    assert.equal((await lireJson('components.json')).components[0].price, 289.9);

    // 6. Reprise du relevé en ligne : les ajouts reviennent, les offres retirées du dépôt non.
    const precedent = await mkdtemp(path.join(os.tmpdir(), 'nouveautes-avant-'));
    const avantO = await lireJson('offers.json');
    avantO.offers['gpu-1'].push({ merchant: 'Retirée', price: 10, url: 'https://r.fr/1', stock: true, updatedAt: new Date().toISOString() });
    avantO.offers['gpu-2'] = [{ merchant: 'Galaxus', price: 400, url: 'https://www.galaxus.fr/fr/s1/product/b-2', stock: true, updatedAt: VIEUX, enLigne: true }];
    avantO.offers['gpu-3'] = [{ merchant: 'Galaxus', price: 9, url: 'https://www.galaxus.fr/fr/s1/product/b-3', stock: true, updatedAt: VIEUX, enLigne: true }];
    avantO.offers['gpu-4'] = [{ merchant: 'B', price: 400, url: 'https://b.fr/4', stock: true, updatedAt: VIEUX }];
    await ecrireJson('components.json', { components: [gpu, ...['gpu-2', 'gpu-3'].map(id => ({ id, category: 'gpu', name: id, price: 400, enLigne: true })), { id: 'gpu-4', category: 'gpu', name: 'retirée du dépôt', price: 400 }] }, precedent);
    await ecrireJson('offers.json', avantO, precedent);
    await ecrireJson('price-history.json', { products: {} }, precedent);
    await ecrireJson('components.json', { components: [gpu] });
    await ecrireJson('offers.json', { offers: { 'gpu-1': [{ merchant: 'A', price: 340, url: 'https://a.fr/1', stock: true, updatedAt: VIEUX, sellerType: 'direct' }] } });
    await reprendre(dossier, precedent);
    const repris = await lireJson('offers.json');
    assert.deepEqual((await lireJson('components.json')).components.map(c => c.id), ['gpu-1', 'gpu-2'], 'prix impossible et pièce retirée : pas repris');
    assert.deepEqual(repris.offers['gpu-1'].map(o => o.merchant).sort(), ['A', 'Galaxus', 'Rue du Commerce']);
    await rm(precedent, { recursive: true, force: true });
} finally {
    console.log = log;
    globalThis.fetch = vraiFetch;
    await rm(dossier, { recursive: true, force: true });
}
console.log('Nouveautés et prix notés : tests OK');
