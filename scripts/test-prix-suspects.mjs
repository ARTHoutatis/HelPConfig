// Test du contrôle des prix démesurés : bun scripts/test-prix-suspects.mjs
import { creerControlePrix, offresSuspectes } from './prix-suspects.mjs';
import { offreContreditFiche, sanitizeCatalog } from './update-prices.mjs';
import { reprendre } from './releve-continu.mjs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let echecs = 0;
function check(nom, obtenu, attendu) {
    const ok = JSON.stringify(obtenu) === JSON.stringify(attendu);
    if (!ok) echecs++;
    console.log(`${ok ? 'OK   ' : 'ECHEC'} ${nom}${ok ? '' : ` : obtenu ${JSON.stringify(obtenu)}, attendu ${JSON.stringify(attendu)}`}`);
}
let n = 0;
const offre = (merchant, price, seller = '') => ({ merchant, price, seller, url: `https://exemple.test/${++n}`, stock: true, shipping: 0, updatedAt: '2026-12-23T10:00:00.000Z' });
const ram = (id, go = 96, speed = 5600) => ({ id, category: 'ram', name: `RAM ${id}`, type: 'DDR5', formFactor: 'DIMM', capacityGo: go, speed, price: 0, priceSource: '' });

// Six kits de 96 Go vendus par des boutiques, entre 2 400 et 2 900 €.
const composants = [2400, 2500, 2550, 2600, 2700, 2900].map((p, i) => ram('ram-ref' + i));
const offres = Object.fromEntries(composants.map((c, i) => [c.id, [offre('Alternate', [2400, 2500, 2550, 2600, 2700, 2900][i])]]));
const ajouter = (c, liste) => { composants.push(c); offres[c.id] = liste; return c; };
const raison = (c, o) => creerControlePrix(composants, offres)(c, o) !== null;

const nowbuy = ajouter(ram('ram-nowbuy'), [offre('PcComponentes', 12742.8, 'NOWBUY')]);
check('RAM 96 Go à 12 742 € chez un vendeur tiers : écartée', raison(nowbuy, offres['ram-nowbuy'][0]), true);
const cher = ajouter(ram('ram-cher'), [offre('PcComponentes', 3200, 'NOWBUY')]);
check('RAM chère mais dans le marché : gardée', raison(cher, offres['ram-cher'][0]), false);
const boutique = ajouter(ram('ram-boutique'), [offre('Alternate.de', 7000)]);
check('Prix élevé publié par la boutique elle-même : gardé', raison(boutique, offres['ram-boutique'][0]), false);
const seule = ajouter(ram('ram-seule', 24), [offre('PcComponentes', 5000, 'NOWBUY')]);
check('Pas de comparaison possible : gardée', raison(seule, offres['ram-seule'][0]), false);
const amazon = ajouter(ram('ram-amazon'), [offre('Amazon.fr', 9000)]);
check('Amazon sans nom de vendeur : contrôlé comme un vendeur tiers', raison(amazon, offres['ram-amazon'][0]), true);

const cpu = { id: 'cpu-a', category: 'cpu', name: 'Intel Core i5-14600KF', perfScore: 80, price: 0, priceSource: '' };
ajouter(cpu, [offre('LDLC', 270), offre('Alternate', 260), offre('Amazon.es', 554, 'bisenlishop'), offre('Amazon.it', 340, 'autre')]);
check('Le double des autres boutiques : écarté', offres['cpu-a'].map(o => raison(cpu, o)), [false, false, true, false]);

for (let i = 0; i < 5; i++) ajouter({ id: 'case-' + i, category: 'case', name: 'Boîtier ' + i, price: 0, priceSource: '' }, [offre('Caseking', 100 + i), offre('Amazon.de', 55.99, 'vendeur inconnu')]);
check('Même prix sur 5 boîtiers différents : prix bidon', offres['case-0'].map(o => raison(composants.find(c => c.id === 'case-0'), o)), [false, true]);
const promo = ajouter({ id: 'case-promo', category: 'case', name: 'Boîtier promo', price: 0, priceSource: '' }, [offre('Caseking', 100), offre('Amazon.de', 50, 'vendeur connu')]);
check('Une seule bonne affaire : gardée', raison(promo, offres['case-promo'][1]), false);

check('Liste complète', offresSuspectes(composants, offres).length, 8);
const historique = { products: { 'cpu-a': [{ date: 'a', price: 260, merchant: 'Alternate' }, { date: 'b', price: 554, merchant: 'Amazon.es' }] } };
const data = { components: composants };
sanitizeCatalog(data, offres, historique);
check('Nettoyage : plus aucune offre suspecte', offresSuspectes(data.components, offres).length, 0);
check('Nettoyage : pièce sans autre offre retirée', data.components.some(c => c.id === 'ram-nowbuy'), false);
check('Nettoyage : point d\'historique retiré', historique.products['cpu-a'].length, 1);

// Adresse d'un autre produit que la fiche.
const contredit = (category, name, url) => offreContreditFiche({ category, name }, { url });
check('PC tout-en-un sur une fiche de processeur', contredit('cpu', 'Intel Core i5-12500', 'https://www.grosbill.com/27-zen-all-in-one-162961'), true);
check('Watercooling « all-in-one » gardé', contredit('cooling', 'be quiet! Light Loop', 'https://www.caseking.de/be-quiet-light-loop-all-in-one-wasserkuehlung/WASE-895.html'), false);
check('PC portable sur une fiche de carte graphique', contredit('gpu', 'MSI RTX 5070 Ti', 'https://infomaxparis.com/fr/pc-portable-gamer/35961-msi-vector.html'), true);
check('RAM de PC portable gardée', contredit('ram', 'Verbatim 8 Go', 'https://www.alternate.fr/Verbatim/8-Go-DDR4-Mémoire-PC-portable/html/product/1'), false);
check('Lot carte mère + processeur', contredit('motherboard', 'ASUS PRIME B650-PLUS', 'https://www.grosbill.com/asus-bundle-asus-prime-b650-plus-r5-7600x-131789'), true);
check('RAM de serveur (M393)', contredit('ram', 'Samsung CWE', 'https://www.pccomponentes.com/samsung-m393a2k43db3-cwe-ddr4-3200mhz-16gb'), true);

// Relevé en ligne : reprendre l'ancien relevé ne doit pas ramener une offre retirée, ni son prix, ni son historique.
const dossier = await mkdtemp(path.join(os.tmpdir(), 'hp-suspects-'));
const ecrire = async (nom, offresA, prix, source, date) => {
    const d = path.join(dossier, nom);
    await mkdir(d);
    const fichiers = {
        'components.json': { components: [{ id: 'a', category: 'case', name: 'A', price: prix, priceSource: source, priceUpdatedAt: date }] },
        'offers.json': { offers: { a: offresA } },
        'price-history.json': { products: { a: [{ date, price: prix, merchant: source }] } }
    };
    for (const [f, contenu] of Object.entries(fichiers)) await writeFile(path.join(d, f), JSON.stringify(contenu));
    return d;
};
const bonne = offre('Alternate', 80);
const corrige = await ecrire('corrige', [bonne], 80, 'Alternate', '2026-12-23T10:00:00.000Z');
const ancien = await ecrire('ancien', [bonne, offre('Amazon.it', 55.99, 'vendeur inconnu')], 55.99, 'Amazon.it', '2026-12-23T12:00:00.000Z');
await reprendre(corrige, ancien);
const relu = async f => JSON.parse(await readFile(path.join(corrige, f), 'utf8'));
check('Reprise : offre retirée absente', (await relu('offers.json')).offers.a.length, 1);
check('Reprise : prix de la pièce inchangé', (await relu('components.json')).components[0].price, 80);
check('Reprise : historique sans le prix retiré', (await relu('price-history.json')).products.a.map(p => p.price), [80]);
await rm(dossier, { recursive: true, force: true });

console.log(echecs ? `test-prix-suspects : ${echecs} échec(s)` : 'test-prix-suspects : OK (0 échec)');
process.exitCode = echecs ? 1 : 0;
