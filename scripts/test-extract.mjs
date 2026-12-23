// Tests de l'extracteur JSON-LD / API interne (données synthétiques, aucun prix réel inventé).
// Usage : node scripts/test-extract.mjs   (ou bun scripts/test-extract.mjs)
import {
    extractJsonLdBlocks, extractJsonLdOffers, offersFromProductNode, parsePriceText, normalizeAvailability,
    apiTemplateFromUrl, fillApiTemplate, offersFromApiPayload, extractMetaOffer, extractOfferFromHtml
} from './extract-offer.mjs';
import { aliStrictScore, resolveAliOffer } from './update-prices.mjs';

let fails = 0;
function check(label, actual, expected) {
    if (JSON.stringify(actual) === JSON.stringify(expected)) return;
    fails++;
    console.log(`ÉCHEC : ${label} — attendu ${JSON.stringify(expected)}, obtenu ${JSON.stringify(actual)}`);
}

// --- Prix texte
check('prix FR', parsePriceText('1 299,00 €'), 1299);
check('prix FR espace insécable', parsePriceText('129,99\u00a0€'), 129.99);
check('prix EN', parsePriceText('1,299.00'), 1299);
check('prix nombre', parsePriceText(129.5), 129.5);
check('prix invalide', parsePriceText('gratuit'), null);
check('prix zéro rejeté', parsePriceText('0'), null);

// --- Disponibilité
check('InStock', normalizeAvailability('https://schema.org/InStock'), 'in_stock');
check('OutOfStock', normalizeAvailability('https://schema.org/OutOfStock'), 'out_of_stock');
check('PreOrder', normalizeAvailability('PreOrder'), 'preorder');
check('inconnue', normalizeAvailability(''), 'unknown');

// --- JSON-LD simple : Product + Offer
const html1 = `<!doctype html><html><head><title>Fiche</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Carte graphique Exemple RTX 0000 12 Go","brand":{"@type":"Brand","name":"Exemple"},"gtin13":"0000000000000","image":"https://shop.example/img/cg.webp","offers":{"@type":"Offer","url":"https://shop.example/p/123","priceCurrency":"EUR","price":"1 299,00","availability":"https://schema.org/InStock","itemCondition":"https://schema.org/NewCondition","seller":{"@type":"Organization","name":"Boutique Exemple"},"shippingDetails":{"@type":"OfferShippingDetails","shippingRate":{"@type":"MonetaryAmount","value":"5.90","priceCurrency":"EUR"}}}}</script>
</head><body></body></html>`;
const r1 = extractJsonLdOffers(html1, 'https://shop.example/p/123');
check('1 offre JSON-LD', r1.length, 1);
check('nom', r1[0].name, 'Carte graphique Exemple RTX 0000 12 Go');
check('marque', r1[0].brand, 'Exemple');
check('prix', r1[0].price, 1299);
check('devise', r1[0].currency, 'EUR');
check('stock', r1[0].stock, true);
check('état neuf', r1[0].condition, 'new');
check('vendeur', r1[0].seller, 'Boutique Exemple');
check('port', r1[0].shipping, 5.9);
check('url', r1[0].url, 'https://shop.example/p/123');
check('image', r1[0].image, 'https://shop.example/img/cg.webp');
check('gtin', r1[0].gtin, '0000000000000');
check('source', extractOfferFromHtml(html1, 'https://shop.example/p/123').source, 'json-ld');

// --- JSON-LD @graph + AggregateOffer + variantes + devise étrangère filtrée
const html2 = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
{"@type":"WebPage","name":"Page"},
{"@type":"Product","name":"SSD Exemple 1 To","offers":{"@type":"AggregateOffer","priceCurrency":"EUR","lowPrice":"79,90","highPrice":"99,90","offerCount":"2","availability":"https://schema.org/OutOfStock"}},
{"@type":"Product","name":"Clavier US","offers":{"@type":"Offer","priceCurrency":"USD","price":"49.99","availability":"https://schema.org/InStock"}}
]}</script>`;
const r2 = extractJsonLdOffers(html2);
check('1 seule offre EUR (USD ignorée)', r2.length, 1);
check('lowPrice retenu', r2[0].price, 79.9);
check('prix haut', r2[0].priceHigh, 99.9);
check('rupture', r2[0].stock, false);

// --- JSON-LD ItemList (page catégorie / recherche)
const html3 = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","itemListElement":[
{"@type":"ListItem","position":1,"item":{"@type":"Product","name":"Produit A","url":"https://shop.example/a","offers":{"@type":"Offer","price":100,"priceCurrency":"EUR","availability":"https://schema.org/InStock"}}},
{"@type":"ListItem","position":2,"item":{"@type":"Product","name":"Produit B","url":"https://shop.example/b","offers":{"@type":"Offer","price":50,"priceCurrency":"EUR","availability":"https://schema.org/OutOfStock"}}}
]}</script>`;
const r3 = extractJsonLdOffers(html3);
check('ItemList 2 produits', r3.length, 2);
check('offre en stock classée avant la rupture', r3[0].name, 'Produit A');
check('tri par stock puis prix', r3.map(o => o.name), ['Produit A', 'Produit B']);

// --- Plusieurs offres sur un même produit : vendeur tiers et occasion classés après le neuf en stock
const node = {
    '@type': 'Product', name: 'Produit C',
    offers: [
        { '@type': 'Offer', price: 120, priceCurrency: 'EUR', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/UsedCondition', seller: { name: 'Tiers Occasion' } },
        { '@type': 'Offer', price: 150, priceCurrency: 'EUR', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', seller: { name: 'Boutique' } }
    ]
};
const ro = offersFromProductNode(node, 'https://shop.example/c');
check('2 offres produit', ro.length, 2);
check('neuf avant occasion', extractJsonLdOffers(`<script type="application/ld+json">${JSON.stringify(node)}</script>`)[0].seller, 'Boutique');
check('condition occasion', ro.find(o => o.seller === 'Tiers Occasion').condition, 'used');

// --- JSON-LD invalide : ignoré sans erreur
check('bloc invalide ignoré', extractJsonLdBlocks('<script type="application/ld+json">{oops</script>').length, 0);

// --- Meta de secours
const htmlMeta = `<meta property="og:title" content="Produit Meta"><meta property="product:price:amount" content="42,50"><meta property="product:price:currency" content="EUR"><meta property="product:availability" content="in stock">`;
const rm = extractMetaOffer(htmlMeta, 'https://shop.example/m');
check('meta 1 offre', rm.length, 1);
check('meta prix', rm[0].price, 42.5);
check('meta stock', rm[0].stock, true);
check('source meta', extractOfferFromHtml(htmlMeta, 'https://shop.example/m').source, 'meta');
check('source none', extractOfferFromHtml('<html></html>').source, 'none');

// --- API interne : modèle + remplissage + lecture de la réponse
const tpl = apiTemplateFromUrl('https://shop.example/api/search?query=rtx&page=1&store=fr');
check('endpoint', tpl.endpoint, 'https://shop.example/api/search');
check('paramètres', tpl.params, ['query', 'page', 'store']);
check('remplissage', fillApiTemplate(tpl, { query: 'rtx 5070', page: 3, store: 'fr' }), 'https://shop.example/api/search?query=rtx+5070&page=3&store=fr');
check('paramètre vide retiré', fillApiTemplate(tpl, { query: 'ssd', page: 1 }), 'https://shop.example/api/search?query=ssd&page=1');

const payload = {
    meta: { total: 2 },
    products: [
        { title: 'Produit API A', price: { value: 199.99, currency: 'EUR' }, url: '/p/a', available: true },
        { title: 'Produit API B', price: '89,90 €', link: 'https://shop.example/p/b', availability: 'OutOfStock' },
        { title: 'Accessoire sans prix', url: '/p/c' }
    ]
};
const api = offersFromApiPayload(payload, 'https://shop.example/search');
check('API 2 offres', api.length, 2);
check('API nom', api[0].name, 'Produit API A');
check('API prix', api[0].price, 199.99);
check('API URL relative résolue', api[0].url, 'https://shop.example/p/a');
check('API stock', api[0].stock, true);
check('API rupture', api[1].stock, false);
check('API prix texte', api[1].price, 89.9);

// --- AliExpress : un kit RAM 2×8 ne doit jamais prendre le prix d'une barrette 8 Go seule
const juhorKit = { id: 'ram-juhor-16-3200', category: 'ram', name: 'JUHOR 16 Go (2×8) DDR4 3200', type: 'DDR4', capacityGo: 16, modules: 2, speed: 3200 };
const juhor8 = { id: 'ram-juhor-8-3200', category: 'ram', name: 'JUHOR 8 Go DDR4 3200', type: 'DDR4', capacityGo: 8, modules: 1, speed: 3200 };
const kitTitle = 'JUHOR DDR4 3200MHz 16GB 2x8 Desktop Memory Dual Channel';
check('kit 2x8 : titre explicite reconnu', aliStrictScore(juhorKit, kitTitle) != null, true);
check('kit 2x8 : titre 8 Go seul refusé', aliStrictScore(juhorKit, 'JUHOR DDR4 3200MHz 8GB Dual Channel Desktop Memory'), null);
const mixed = resolveAliOffer(juhorKit, { title: kitTitle, price: 64.2 }, {
    title: kitTitle,
    stock: true,
    variants: [
        { skuId: 's1', label: '8GB DDR4 3200MHz', price: 64.2, stock: true },
        { skuId: 's2', label: '16GB 2x8 DDR4 3200MHz', price: 128.9, stock: true }
    ]
});
check('kit 2x8 : variante 2x8 choisie, pas 8 Go', [mixed && mixed.price, mixed && mixed._sku], [128.9, 's2']);
const noKitVariant = resolveAliOffer(juhorKit, { title: kitTitle, price: 64.2 }, {
    title: kitTitle,
    stock: true,
    variants: [{ skuId: 's1', label: '8GB DDR4 3200MHz', price: 64.2, stock: true }]
});
check('kit 2x8 : annonce avec variante 8 Go seulement refusée', noKitVariant, null);
const noVariantList = resolveAliOffer(juhorKit, { title: kitTitle, price: 64.2 }, { title: kitTitle, stock: true });
check('kit 2x8 : prix carte sans variante refusé', noVariantList, null);
const single8Title = 'JUHOR DDR4 3200MHz 8GB Desktop Memory';
check('RAM 8 Go seule : titre reconnu', aliStrictScore(juhor8, single8Title) != null, true);
const single8 = resolveAliOffer(juhor8, { title: single8Title, price: 31.9 }, {
    title: single8Title,
    stock: true,
    variants: [{ skuId: 'v8', label: '8GB DDR4 3200MHz', price: 31.9, stock: true }]
});
check('RAM 8 Go seule : variante 8 Go acceptée', single8 && single8.price, 31.9);

// --- AliExpress : une annonce multi-capacités (CUSU D4/D5) doit donner la bonne variante pour chaque capacité
const cusuTitle = 'CUSU RAM DDR4 8GB 16GB mémoire 3200MHz 3600MHz DDR5 5600MHz 6400MHz Ram de bureau 288pin Udimm pour carte mère Intel AMD';
const cusuVariants = [
    { skuId: 'a8', label: 'D4 3200 8GB 1.35V', price: 55.9, stock: true },
    { skuId: 'a16', label: 'D4 3200 16GB 1.35V', price: 79.9, stock: true },
    { skuId: 'a8x2', label: 'D4 3200 8GBx2 1.35V', price: 109.39, stock: true },
    { skuId: 'a16x2', label: 'D4 3200 16GBx2 1.35V', price: 189.9, stock: true },
    { skuId: 'b16x2', label: 'D4 3600 16GBx2 1.35V', price: 199.9, stock: true },
    { skuId: 'c16x2', label: 'D4 3200 16GBx2 1.2V', price: 189.9, stock: true },
    { skuId: 'd16x2', label: 'D5 4800 16GBx2', price: 205.9, stock: true },
    { skuId: 'e16x2', label: 'D5 5600 16GBx2', price: 215.9, stock: true }
];
const cusuCand = { title: cusuTitle, price: 55.9, url: 'https://fr.aliexpress.com/item/1005001234567890.html' };
const cusuInfo = { title: cusuTitle, stock: true, variants: cusuVariants };
const cusu8 = { id: 'ram-cusu-8-3200', category: 'ram', name: 'CUSU 8 Go DDR4 3200', type: 'DDR4', capacityGo: 8, modules: 1, speed: 3200 };
const cusu16 = { id: 'ram-cusu-16-3200', category: 'ram', name: 'CUSU 16 Go (2×8) DDR4 3200', type: 'DDR4', capacityGo: 16, modules: 2, speed: 3200 };
const cusu32 = { id: 'ram-cusu-32-3200', category: 'ram', name: 'CUSU 32 Go (2×16) DDR4 3200', type: 'DDR4', capacityGo: 32, modules: 2, speed: 3200 };
const cusu32_3600 = { id: 'ram-cusu-32-3600', category: 'ram', name: 'CUSU 32 Go (2×16) DDR4 3600', type: 'DDR4', capacityGo: 32, modules: 2, speed: 3600 };
const r8 = resolveAliOffer(cusu8, cusuCand, cusuInfo);
const r16 = resolveAliOffer(cusu16, cusuCand, cusuInfo);
const r32 = resolveAliOffer(cusu32, cusuCand, cusuInfo);
const r32b = resolveAliOffer(cusu32_3600, cusuCand, cusuInfo);
check('CUSU 8 Go : variante 8GB seule', [r8 && r8.price, r8 && r8.variant], [55.9, 'D4 3200 8GB 1.35V']);
check('CUSU 16 Go 2×8 : variante 8GBx2', [r16 && r16.price, r16 && r16.variant], [109.39, 'D4 3200 8GBx2 1.35V']);
check('CUSU 32 Go 3200 : variante 16GBx2 la moins chère', [r32 && r32.price, r32 && String(r32.variant).startsWith('D4 3200 16GBx2')], [189.9, true]);
check('CUSU 32 Go 3600 : variante 16GBx2 3600', [r32b && r32b.price, r32b && r32b.variant], [199.9, 'D4 3600 16GBx2 1.35V']);
check('CUSU : skuId conservé et lien présélectionné', [r16 && r16.skuId, r16 && r16.url], ['a8x2', 'https://fr.aliexpress.com/item/1005001234567890.html?skuId=a8x2']);
check('CUSU : 4 capacités → 4 prix distincts', new Set([r8, r16, r32, r32b].map(r => r && r.price)).size, 4);

console.log(fails === 0 ? 'test-extract : OK (0 échec)' : `test-extract : ${fails} échec(s)`);
process.exitCode = fails === 0 ? 0 : 1;
