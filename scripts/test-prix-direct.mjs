/** Test des prix en direct, sans réseau : bun scripts/test-prix-direct.mjs */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { creerRelecteur, lireOffre, offreMiseAJour } from './prix-direct.mjs';
import { LectureRefusee } from './politesse.mjs';
import { relever } from './releve-continu.mjs';

const VIEUX = '2026-12-20T10:00:00.000Z';
const cpu = { id: 'cpu-1', category: 'cpu', name: 'AMD Ryzen 5 5600', price: 150 };
const fiche = ({ nom = 'AMD Ryzen 5 5600', prix = 140, stock = 'InStock', plus = '', etat = 'New', devise = 'EUR', vendeur = '' } = {}) =>
    `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: nom, offers: { '@type': 'Offer', price: prix, priceCurrency: devise, availability: 'https://schema.org/' + stock, itemCondition: `https://schema.org/${etat}Condition`, ...(vendeur ? { seller: { name: vendeur } } : {}) } })}</script>${plus}`;
const offre = (merchant, url, price = 150, updatedAt = VIEUX) => ({ merchant, price, url, stock: true, updatedAt, sellerType: 'direct', shipping: 8.9, shippingEstimated: true, promos: ['X'] });

// 1. Lecture d'une fiche
const u = 'https://boutique-a.fr/p/1';
const o = offre('A', u);
assert.equal(lireOffre(cpu, o, fiche(), u).lu.price, 140);
assert.equal(lireOffre(cpu, o, fiche({ stock: 'OutOfStock' }), u).lu.stock, false);
assert.equal(lireOffre(cpu, o, fiche({ stock: 'PreOrder' }), u).lu.stock, false, 'une précommande n\'est pas en stock');
assert.ok(lireOffre(cpu, o, fiche({ prix: 900 }), u).raison, 'écart trop fort refusé');
assert.ok(lireOffre(cpu, o, fiche({ devise: 'USD' }), u).raison, 'devise refusée');
assert.ok(lireOffre(cpu, o, fiche(), 'https://autre.fr/p/1').raison, 'autre site refusé');
assert.ok(lireOffre(cpu, o, fiche({ nom: 'AMD Ryzen 7 9800X3D' }), 'https://boutique-a.fr/p/2').raison, 'redirection vers un autre produit refusée');
assert.ok(lireOffre(cpu, o, '<p>vide</p>', u).raison);
const usee = lireOffre(cpu, o, fiche({ etat: 'Used', prix: 80 }), u);
assert.deepEqual([usee.lu.price, usee.lu.stock], [150, false], 'une occasion n\'est jamais proposée');
const voisin = fiche({ nom: 'AMD Ryzen 7 9800X3D', prix: 100 });
assert.equal(lireOffre(cpu, o, fiche({ plus: voisin }), u).lu.price, 140, 'le produit voisin est ignoré');

// 2. Mise à jour de l'offre
const maj = offreMiseAJour(o, { price: 140, stock: true }, 'S');
assert.deepEqual([maj.price, maj.shipping, maj.shippingEstimated, maj.promos[0]], [140, 8.9, true, 'X']);
assert.equal(offreMiseAJour(o, { price: 1, stock: true, shipping: 0 }, 'S').shippingEstimated, undefined);
assert.equal(offreMiseAJour(o, { price: 1, stock: true, seller: 'Vendeur Z' }, 'S').sellerType, 'marketplace');
assert.equal(offreMiseAJour({ ...o, merchant: 'LDLC' }, { price: 1, stock: true, seller: 'LDLC.com' }, 'S').sellerType, 'direct');

// 3. Passage complet sur des fichiers temporaires
const dossier = await mkdtemp(path.join(os.tmpdir(), 'prix-direct-'));
try {
    const lireJson = async n => JSON.parse(await readFile(path.join(dossier, n), 'utf8'));
    const recente = new Date().toISOString();
    await writeFile(path.join(dossier, 'components.json'), JSON.stringify({ components: [cpu, { ...cpu, id: 'cpu-2' }] }));
    await writeFile(path.join(dossier, 'price-history.json'), JSON.stringify({ products: {} }));
    await writeFile(path.join(dossier, 'offers.json'), JSON.stringify({ offers: {
        'cpu-1': [offre('A', u), offre('B', 'https://boutique-b.fr/p/1'), offre('Amazon.fr', 'https://www.amazon.fr/dp/1'), offre('C', 'https://boutique-c.fr/p/1', 150, recente)],
        'cpu-2': [offre('B', 'https://boutique-b.fr/p/2')]
    } }));
    const lues = [];
    const lireImpl = async url => {
        lues.push(url);
        if (url.includes('boutique-b')) throw new LectureRefusee('refus HTTP 403', { arret: true });
        return { status: 200, ok: true, url, text: fiche() };
    };
    const options = { dossier, miroir: null, fichierArrets: path.join(dossier, 'arrets.json'), lireImpl };
    const lignes = [];
    const bilan = await creerRelecteur(options).relire(['cpu-1', 'cpu-2', 'inconnu'], { envoyer: l => lignes.push(l) });
    assert.deepEqual(lues.sort(), [u, 'https://boutique-b.fr/p/1'], 'arrêt au premier refus, Amazon jamais lu, offre récente non relue');
    assert.deepEqual([bilan.relues, bilan.changees, bilan.recentes, bilan.nonLues, bilan.enregistre], [1, 1, 1, 3, true]);
    assert.equal(lignes.at(-1).type, 'fin');
    const apres = (await lireJson('offers.json')).offers;
    assert.equal(apres['cpu-1'][0].price, 140);
    assert.deepEqual(apres['cpu-1'][1], offre('B', 'https://boutique-b.fr/p/1'), 'offre non lue : rien ne change, même pas la date');
    assert.equal((await lireJson('components.json')).components[0].priceSource, 'A');
    assert.equal((await lireJson('price-history.json')).products['cpu-1'].length, 1);

    // Après un redémarrage, la boutique qui a refusé n'est pas relue.
    lues.length = 0;
    await creerRelecteur(options).relire(['cpu-1', 'cpu-2']);
    assert.deepEqual(lues, []);

    // 4. Relecture continue : les plus anciennes d'abord, une seule fois, offres coupées ou refusées jamais lues.
    const vues = [];
    const lecteur = creerRelecteur({ ...options, lireImpl: async url => { vues.push(url); return { status: 200, ok: true, url, text: fiche({ prix: 130 }) }; } });
    const tout = await lireJson('offers.json');
    tout.offers['cpu-2'].push(offre('C', 'https://boutique-c.fr/p/3', 150, '2026-12-18T10:00:00.000Z'), offre('C', 'https://boutique-c.fr/p/2', 150, '2026-12-17T10:00:00.000Z'));
    await writeFile(path.join(dossier, 'offers.json'), JSON.stringify(tout));
    const p = await lecteur.passage({ pauseMs: 0 });
    assert.deepEqual(vues, ['https://boutique-c.fr/p/2', 'https://boutique-c.fr/p/3']);
    assert.equal(p.boutiques.C.ok, 2);
    assert.equal(p.boutiques['Amazon.fr'].ok, 0);
    assert.equal((await lireJson('offers.json')).offers['cpu-2'][2].price, 130);
    assert.equal(lecteur.luesDepuis(Date.now() - 60000).length, 2);
    await lecteur.passage({ pauseMs: 0 });
    assert.equal(vues.length, 2, 'rien à relire juste après');
    // Une collecte remet d'anciens prix : au prochain enregistrement, les prix lus reviennent.
    tout.offers['cpu-2'].push(offre('D', 'https://boutique-d.fr/p/1'));
    await writeFile(path.join(dossier, 'offers.json'), JSON.stringify(tout));
    await lecteur.passage({ pauseMs: 0 });
    assert.equal((await lireJson('offers.json')).offers['cpu-2'][2].price, 130);
    // Heure de fin dépassée : aucune lecture.
    const avantFin = vues.length;
    await creerRelecteur({ ...options, lireImpl: async () => { throw new Error('ne doit pas lire'); } }).passage({ ageMs: 0, fin: Date.now() - 1 });
    assert.equal(vues.length, avantFin);

    // 5. Relevé en ligne : le relevé précédent est repris, et rien ne disparaît.
    const precedent = await mkdtemp(path.join(os.tmpdir(), 'prix-avant-'));
    for (const n of ['components.json', 'offers.json', 'price-history.json']) await writeFile(path.join(precedent, n), JSON.stringify(await lireJson(n)));
    const depot = await lireJson('offers.json');
    depot.offers['cpu-2'] = [offre('C', 'https://boutique-c.fr/p/2', 150, VIEUX), offre('E', 'https://boutique-e.fr/p/9')];
    await writeFile(path.join(dossier, 'offers.json'), JSON.stringify(depot));
    const releve = await relever({ dossier, precedent, minutes: 1, pauseMs: 0, log: () => {}, lireImpl: async url => ({ status: 200, ok: true, url, text: fiche({ prix: 120 }) }) });
    const fin = await lireJson('offers.json');
    assert.deepEqual(fin.offers['cpu-2'].map(x => [x.merchant, x.price]), [['C', 130], ['E', 120]], 'prix récent repris, catalogue du dépôt gardé');
    assert.ok(releve.ok > 0);
    assert.equal((await lireJson('health.json')).updatedAt, fin.updatedAt);
    await rm(precedent, { recursive: true, force: true });
} finally {
    await rm(dossier, { recursive: true, force: true });
}
console.log('Prix en direct : tests OK');
