// Test du nettoyage des offres et des bornes de prix : bun scripts/test-nettoyage.mjs
import { offreContreditFiche, sanitizeCatalog } from './update-prices.mjs';
import { prixPlausible } from './bornes-prix.mjs';

let echecs = 0;
function check(nom, obtenu, attendu) {
    const ok = JSON.stringify(obtenu) === JSON.stringify(attendu);
    if (!ok) echecs++;
    console.log(`${ok ? 'OK   ' : 'ECHEC'} ${nom}${ok ? '' : ` : obtenu ${JSON.stringify(obtenu)}, attendu ${JSON.stringify(attendu)}`}`);
}
const cm = name => ({ category: 'motherboard', name });
const u = url => ({ url });
check('B860M sur une fiche B860', offreContreditFiche(cm('Gigabyte B860 DS3H WIFI6E'), u('https://www.alternate.de/GIGABYTE/B860M-DS3H-WIFI6E-Mainboard/html/product/1')), true);
check('B860 sur une fiche B860', offreContreditFiche(cm('Gigabyte B860 DS3H WIFI6E'), u('https://www.alternate.de/GIGABYTE/B860-DS3H-WIFI6E-Mainboard/html/product/2')), false);
check('Adresse sans chipset (Amazon)', offreContreditFiche(cm('Gigabyte B860 DS3H'), u('https://www.amazon.de/dp/B0DTVYBKKP')), false);
check('PC à configurer', offreContreditFiche({ category: 'case', name: 'Phanteks' }, u('https://www.caseking.de/wqhd-gaming-pc-konfigurator-phanteks/SIPC-1.html')), true);
check('Rubrique « processeur-pc-gamer » gardée', offreContreditFiche({ category: 'cpu', name: 'AMD Ryzen 7 5700X' }, u('https://infomaxparis.com/fr/processeur-pc-gamer/32117-amd.html')), false);

const offre = (merchant, price, url) => ({ merchant, price, url, stock: true, shipping: 0, updatedAt: '2026-12-20T10:00:00.000Z' });
const data = { components: [{ id: 'mb-a', category: 'motherboard', name: 'Gigabyte B860 DS3H', price: 100, priceSource: 'Alternate.de' }] };
const offers = { 'mb-a': [
    offre('Alternate.de', 100, 'https://www.alternate.de/B860M-DS3H/1'),
    offre('Alternate.de', 150, 'https://www.alternate.de/B860-DS3H/2'),
    offre('Alternate.de', 150, 'https://www.alternate.de/B860-DS3H/2'),
    offre('Caseking', 160, 'https://www.caseking.de/b860-ds3h/3')
] };
sanitizeCatalog(data, offers, { products: {} });
check('Doublon et mauvais modèle retirés', offers['mb-a'].map(o => o.price), [150, 160]);
check('Prix recalculé sur les vraies offres', data.components[0].price, 150);

check('RAM 96 Go à 2 500 € : plausible', prixPlausible('ram', 2500, 96), true);
check('RAM 96 Go à 12 772 € : suspect', prixPlausible('ram', 12772.8, 96), false);
check('RAM 16 Go à 2 500 € : suspect', prixPlausible('ram', 2500, 16), false);

console.log(echecs ? `test-nettoyage : ${echecs} échec(s)` : 'test-nettoyage : OK (0 échec)');
process.exitCode = echecs ? 1 : 0;
