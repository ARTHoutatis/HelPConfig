// Test du nombre de barrettes de RAM : bun scripts/test-ram-barrettes.mjs
import { barrettesLues, barrettesOffre, corrigerBarrettes, nomAvecBarrettes } from './ram-barrettes.mjs';
import { inferBulkProduct, matchScore, sanitizeCatalog } from './update-prices.mjs';

let echecs = 0;
function check(nom, obtenu, attendu) {
    const ok = JSON.stringify(obtenu) === JSON.stringify(attendu);
    if (!ok) echecs++;
    console.log(`${ok ? 'OK   ' : 'ECHEC'} ${nom}${ok ? '' : ` : obtenu ${JSON.stringify(obtenu)}, attendu ${JSON.stringify(attendu)}`}`);
}
const o = (merchant, url, price = 100) => ({ merchant, url, price, stock: true, shipping: 0, updatedAt: '2026-12-23T10:00:00.000Z' });

check('2x8 lu', barrettesLues('kit 16 Go (2x8 Go) DDR4', 16), 2);
check('1x 16 lu', barrettesLues('Aegis-16-Go-DDR4-3200-1x-16-Go', 16), 1);
check('Dual-Kit lu', barrettesLues('ddr5-5600-ram-16-gb-dual-kit-schwarz', 16), 2);
check('2x8 sur une fiche de 32 Go : refusé', barrettesLues('2x8 Go', 32), null);
check('Rien d\'écrit : inconnu', barrettesLues('Aegis 16 Go DDR4 3200 CL16', 16), null);
check('Alternate sans « 2x » : une barrette', barrettesOffre(o('Alternate.de', 'https://www.alternate.de/G-Skill/DIMM-16-GB-DDR4-3200-Arbeitsspeicher/html/product/1230508'), 16), 1);
check('1FODiscount « barrette » : une', barrettesOffre(o('1FODiscount', 'https://www.1fodiscount.com/p1-barrette-memoire-16go-dimm-ddr5-lexar/'), 16), 1);
check('1FODiscount « kit » sans détail : inconnu', barrettesOffre(o('1FODiscount', 'https://www.1fodiscount.com/p1-kit-barrettes-memoire-16go-dimm-ddr5-lexar/'), 16), null);
check('LDLC : adresse sans indice', barrettesOffre(o('LDLC', 'https://www.ldlc.com/fiche/PB00278853.html'), 16), null);
check('Nom avec le nombre', nomAvecBarrettes('G.Skill Aegis 16 Go DDR4 3200', 16, 1), 'G.Skill Aegis 16 Go (1×16) DDR4 3200');
check('Nom sans nombre supposé', nomAvecBarrettes('G.Skill Aegis 16 Go (2×8) DDR4 3200', 16, null), 'G.Skill Aegis 16 Go DDR4 3200');

const lot = inferBulkProduct({ title: 'Patriot Viper Steel 16 Go DDR4 3200', url: 'https://www.caseking.de/x', source: 'Caseking', categoryHint: 'ram' });
check('Reconnaissance : nombre inconnu gardé inconnu', lot && [lot.modules, /×/.test(lot.name)], [null, false]);
const kit = inferBulkProduct({ title: 'Patriot Viper Steel 16 Go (2x8 Go) DDR4 3200', url: 'https://x.test/', source: 'Caseking', categoryHint: 'ram' });
check('Reconnaissance : kit écrit', kit && kit.modules, 2);
const seule = { category: 'ram', name: 'G.Skill Aegis 16 Go (1×16) DDR4 3200', type: 'DDR4', capacityGo: 16, modules: 1, speed: 3200, formFactor: 'DIMM' };
check('Barrette seule : un kit est refusé', matchScore(seule, 'G.Skill Aegis 16 Go (2x8 Go) DDR4 3200'), null);
check('Barrette seule : la bonne est acceptée', matchScore(seule, 'G.Skill Aegis 16 Go (1x16 Go) DDR4 3200') != null, true);

const ram = (id, extra) => ({ id, category: 'ram', name: 'G.Skill Aegis 16 Go (2×8) DDR4 3200', type: 'DDR4', capacityGo: 16, modules: 2, speed: 3200, formFactor: 'DIMM', bulk: true, price: 90, priceSource: 'Alternate', ...extra });
const data = { components: [ram('ram-melange'), ram('ram-inconnue', { name: 'Klevv 16 Go (2×8) DDR4 3200' })] };
const offers = {
    'ram-melange': [o('Alternate', 'https://www.alternate.fr/G-Skill/Aegis-16-Go-DDR4-3200-1x-16-Go-mémoire-vive/html/product/1584019', 90), o('PcComponentes', 'https://www.pccomponentes.com/aegis-16gb-2x8gb', 120), o('Caseking', 'https://www.caseking.de/aegis-16-gb-dual-kit/1.html', 130)],
    'ram-inconnue': [o('LDLC', 'https://www.ldlc.com/fiche/PB1.html')]
};
const hist = { products: { 'ram-melange': [{ date: 'a', price: 90, merchant: 'Alternate' }, { date: 'b', price: 120, merchant: 'PcComponentes' }] } };
corrigerBarrettes(data, offers, hist, { effacerSupposees: true });
sanitizeCatalog(data, offers, hist);
const par = Object.fromEntries(data.components.map(c => [c.id, c]));
check('Mélange : le kit reste', [par['ram-melange'].modules, offers['ram-melange'].length, par['ram-melange'].price], [2, 2, 120]);
check('Mélange : la barrette a sa fiche', [par['ram-melange-1x16'].modules, par['ram-melange-1x16'].name, par['ram-melange-1x16'].price], [1, 'G.Skill Aegis 16 Go (1×16) DDR4 3200', 90]);
check('Historique séparé', [hist.products['ram-melange'].length, hist.products['ram-melange-1x16'].length], [1, 1]);
check('Sans preuve : null, champ présent', [par['ram-inconnue'].modules, 'modules' in par['ram-inconnue']], [null, true]);
const avant = JSON.stringify(data);
sanitizeCatalog(data, offers, hist);
check('Deuxième passage : rien ne change', JSON.stringify(data) === avant, true);

console.log(echecs ? `test-ram-barrettes : ${echecs} échec(s)` : 'test-ram-barrettes : OK (0 échec)');
process.exitCode = echecs ? 1 : 0;
