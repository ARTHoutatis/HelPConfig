// Tests des règles d'inférence du catalogue de masse (titres réels problématiques).
// Usage : node scripts/test-inference.mjs
import { inferBulkProduct, cleanProductName, sanitizeCatalog } from './update-prices.mjs';

let fails = 0;
function check(label, cond, detail = '') {
    if (cond) return;
    fails++;
    console.log(`ÉCHEC : ${label}${detail ? ' — ' + detail : ''}`);
}
const infer = title => inferBulkProduct({ title, categoryHint: null });

// RAM hors grand public rejetée
check('V-Color 512 Go (4x128) rejetée', infer('V-Color 512 Go (4x128) DDR5 6400') === null, JSON.stringify(infer('V-Color 512 Go (4x128) DDR5 6400')));
check('HP Necc 16 Go rejetée', infer('HP Necc 16 Go DDR5 4800') === null, JSON.stringify(infer('HP Necc 16 Go DDR5 4800')));
check('RAM ECC rejetée', infer('Kingston 16 Go DDR5 4800 ECC') === null);

// Faux boîtier rejeté
check('ASUS Tinker Board rejetée en boîtier', infer('ASUS Tinker Board Noir') === null, JSON.stringify(infer('ASUS Tinker Board Noir')));

// Noms nettoyés
check('WD WD → WD', cleanProductName('WD WD Blue SN5100 1 To NVMe') === 'WD Blue SN5100 1 To NVMe', cleanProductName('WD WD Blue SN5100 1 To NVMe'));
check('WiFi WiFi → WiFi', cleanProductName('MSI MPG X870E Carbon WiFi WiFi') === 'MSI MPG X870E Carbon WiFi', cleanProductName('MSI MPG X870E Carbon WiFi WiFi'));
check('Emplacement retiré', cleanProductName('ASRock B550M HDV AMD B550 Emplacement') === 'ASRock B550M HDV AMD B550', cleanProductName('ASRock B550M HDV AMD B550 Emplacement'));
check('Kingston Technology → Kingston', cleanProductName('Kingston Technology FURY Beast 16 Go') === 'Kingston FURY Beast 16 Go');
check('Proart → ProArt', cleanProductName('ASUS Proart B650 Creator') === 'ASUS ProArt B650 Creator');
check('Braun → Marron', cleanProductName('Noctua NL LC1 Braun Noir 240 mm') === 'Noctua NL LC1 Marron Noir 240 mm');

// Cas valides conservés
const ram = infer('Corsair Vengeance 32 Go (2x16) DDR5 6000');
check('RAM Corsair Vengeance 32 Go conservée', ram && ram.category === 'ram' && ram.capacityGo === 32 && ram.type === 'DDR5', JSON.stringify(ram));
const pcCase = infer('Fractal Design North Gehäuse Schwarz');
check('Boîtier Fractal Design North conservé', pcCase && pcCase.category === 'case', JSON.stringify(pcCase));
const name = pcCase ? cleanProductName(pcCase.name) : '';
check('Nom de boîtier sans doublon', name === pcCase?.name, `${name} vs ${pcCase?.name}`);

// Migration douce : nettoyage et retrait sans casser les ids conservés
const data = { components: [
    { id: 'ram-ecc-1', category: 'ram', name: 'HP Necc 16 Go DDR5 4800', capacityGo: 16 },
    { id: 'ram-big-1', category: 'ram', name: 'V-Color 512 Go (4×128) DDR5 6400', capacityGo: 512 },
    { id: 'case-tinker', category: 'case', name: 'ASUS Tinker Board Noir' },
    { id: 'ram-ok', category: 'ram', name: 'Corsair Corsair Vengeance 32 Go (2×16) DDR5 6000', capacityGo: 32, priceSource: 'Amazon.fr (Topbiz)' },
    { id: 'gpu-ok', category: 'gpu', name: 'MSI GeForce RTX 4070 SUPER 12 Go', priceSource: 'undefined' },
    { id: 'orphan', category: 'ram', name: 'Sans offre 16 Go', capacityGo: 16 },
    { id: 'mb-first', category: 'motherboard', name: 'MSI MPG X870E Carbon WiFi', socket: 'AM5', ramType: 'DDR5', formFactor: 'ATX' },
    { id: 'mb-twin', category: 'motherboard', name: 'MSI MPG X870E Carbon WiFi WiFi', socket: 'AM5', ramType: 'DDR5', formFactor: 'ATX' }
] };
const offers = { 'ram-ecc-1': [{ merchant: 'X', price: 1 }], 'ram-big-1': [{ merchant: 'X', price: 1 }], 'case-tinker': [{ merchant: 'X', price: 1 }], 'ram-ok': [{ merchant: 'Amazon.fr', seller: 'Topbiz', price: 100, url: 'https://www.amazon.fr/dp/B000000000' }], 'gpu-ok': [{ merchant: 'LDLC', price: 500 }], 'mb-twin': [{ merchant: 'LDLC', price: 250, stock: true, url: 'https://a.example/twin' }], 'mb-first': [{ merchant: 'LDLC', price: 260, stock: true, url: 'https://a.example/first' }] };
const history = { products: { 'ram-ecc-1': [{}], 'gpu-ok': [{}] } };
const st = sanitizeCatalog(data, offers, history);
check('5 composants retirés (3 invalides + 1 sans offre + 1 doublon)', st.removedComponents === 5, JSON.stringify(st));
check('doublon fusionné', st.mergedDuplicates === 1, JSON.stringify(st));
check('il reste ram-ok, gpu-ok et mb-first', data.components.map(c => c.id).join(',') === 'ram-ok,gpu-ok,mb-first', data.components.map(c => c.id).join(','));
check('offres du doublon fusionnées dans l\'id conservé', offers['mb-first'].length === 2 && !offers['mb-twin'], JSON.stringify(offers['mb-first']));
check('offre de l\'id conservé garde son id', Array.isArray(offers['ram-ok']) && offers['ram-ok'].length === 1);
check('offres des ids retirés supprimées', !offers['case-tinker'] && !offers['ram-ecc-1']);
check('historique des ids retirés supprimé', !history.products['ram-ecc-1'] && Array.isArray(history.products['gpu-ok']));
check('nom corrigé', data.components.find(c => c.id === 'ram-ok').name === 'Corsair Vengeance 32 Go (2×16) DDR5 6000', data.components.find(c => c.id === 'ram-ok').name);
check('priceSource sans vendeur', data.components.find(c => c.id === 'ram-ok').priceSource === 'Amazon.fr', data.components.find(c => c.id === 'ram-ok').priceSource);
check('priceSource undefined vidé', data.components.find(c => c.id === 'gpu-ok').priceSource === '', JSON.stringify(data.components.find(c => c.id === 'gpu-ok').priceSource));
check('vramGo complété', data.components.find(c => c.id === 'gpu-ok').vramGo === 12);
check('sellerType calculé', offers['ram-ok'][0].sellerType === 'marketplace', JSON.stringify(offers['ram-ok'][0]));

// Idempotence
const st2 = sanitizeCatalog(data, offers, history);
check('seconde passe sans retrait', st2.removedComponents === 0);

// Doublons qui partagent la même URL d'offre : la fiche avec le plus d'offres reste, les autres sont fusionnées.
const dupData = { components: [
    { id: 'gpu-a', category: 'gpu', name: 'Sapphire Pulse Radeon RX 9070 XT 16 Go', price: 1185.6 },
    { id: 'gpu-b', category: 'gpu', name: 'Sapphire Radeon RX 9070 XT Pulse 16 Go', price: 1307.9 }
] };
const dupOffers = {
    'gpu-a': [{ merchant: 'Infomax', price: 1185.6, stock: true, url: 'https://x.example/pulse' }],
    'gpu-b': [
        { merchant: 'Infomax', price: 1307.9, stock: true, url: 'https://x.example/pulse' },
        { merchant: 'LDLC', price: 1200, stock: true, url: 'https://ldlc.example/pulse' }
    ]
};
const dupHistory = { products: { 'gpu-a': [{ date: '2026-01-01', price: 1190 }], 'gpu-b': [] } };
const stDup = sanitizeCatalog(dupData, dupOffers, dupHistory);
check('doublon même URL fusionné', stDup.mergedDuplicates === 1 && stDup.removedComponents === 1, JSON.stringify(stDup));
check('fiche avec le plus d\'offres conservée', dupData.components.map(c => c.id).join(',') === 'gpu-b', dupData.components.map(c => c.id).join(','));
check('offres fusionnées sans doublon', dupOffers['gpu-b'].length === 2 && !dupOffers['gpu-a'], JSON.stringify(dupOffers['gpu-b']));
check('historique transféré vers la fiche conservée', dupHistory.products['gpu-b'].length === 1 && !dupHistory.products['gpu-a'], JSON.stringify(dupHistory.products));
const stDup2 = sanitizeCatalog(dupData, dupOffers, dupHistory);
check('fusion même URL idempotente', stDup2.mergedDuplicates === 0 && stDup2.removedComponents === 0, JSON.stringify(stDup2));

console.log(fails === 0 ? 'test-inference : OK (0 échec)' : `test-inference : ${fails} échec(s)`);
process.exitCode = fails === 0 ? 0 : 1;
