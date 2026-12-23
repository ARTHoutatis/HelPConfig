/**
 * Test du stock en direct de l'assistant (sans réseau : les boutiques sont simulées).
 * Lancement : bun scripts/test-stock-direct.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerVerificateur, piecesNonConfirmees } from '../src/pages/stock-direct.js';
import { buildAssistantConfigs, alternativesFor, swapPart } from '../src/pages/assistant-logic.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
function check(label, ok, detail = '') {
    if (!ok) failures++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
}
const lire = nom => JSON.parse(fs.readFileSync(path.join(root, 'public/data', nom), 'utf8'));
const products = lire('components.json').components;
const base = lire('offers.json').offers;
// Dates décalées : le relevé le plus récent a une heure. Le test reste stable dans le temps.
const dernier = Math.max(...Object.values(base).flat().map(o => Date.parse(o.updatedAt)).filter(Number.isFinite));
const decalage = Date.now() - 36e5 - dernier;
for (const liste of Object.values(base)) for (const o of liste) o.updatedAt = new Date(Date.parse(o.updatedAt) + decalage).toISOString();

const prefs = { budget: 1400, usage: 'gaming', resolution: '1440p', periphMode: 'part', shopMode: 'multi', priceAge: 'week', allowMarketplace: false, network: 'ethernet' };

// Boutiques simulées : reponse(id, offre) donne l'état de chaque offre.
function monde(reponse, reglages = {}) {
    const offres = structuredClone(base);
    let demandes = 0;
    const lues = new Set();
    const v = creerVerificateur({
        offresDe: id => offres[id] || [],
        appliquer: (id, offre) => { const l = offres[id]; const i = l.findIndex(o => o.merchant === offre.merchant && o.url === offre.url); if (i >= 0) l[i] = offre; },
        fichier: async () => offres,
        demander: async (ids, surLigne) => {
            demandes++;
            surLigne({ type: 'debut', total: ids.reduce((n, id) => n + (offres[id] || []).length, 0) });
            for (const id of ids) { lues.add(id); for (const o of offres[id] || []) surLigne({ type: 'offre', id, marchand: o.merchant, url: o.url, ...reponse(id, o) }); }
        }
    });
    const construire = offersFor => buildAssistantConfigs({ products, offersFor }, { ...prefs, ...reglages });
    return { v, construire, offres, lues, demandes: () => demandes };
}
const enStock = o => ({ etat: 'pareil', offre: { ...o, stock: true, updatedAt: new Date().toISOString() } });
const rupture = o => ({ etat: 'change', offre: { ...o, stock: false, updatedAt: new Date().toISOString() } });
const toutes = { viser: res => res.builds };
const premiere = { viser: res => [res.builds[0]] };

// 1. Tout est en stock
let m = monde((id, o) => enStock(o));
const depart = m.construire(id => m.offres[id] || []).builds[0];
let r = await m.v.converger({ construire: m.construire, ...premiere });
check('tout en stock : config vérifiée, une seule demande', r.sur && m.demandes() === 1 && !piecesNonConfirmees(m.v, r.res.builds[0]).length);
check('tout en stock : mêmes pièces qu\'avant', r.res.builds[0].parts.map(p => p.product.id).join() === depart.parts.map(p => p.product.id).join());

// 2. Toutes les pièces de départ sont en rupture
const perdues = new Set(depart.parts.map(p => p.product.id));
m = monde((id, o) => (perdues.has(id) ? rupture(o) : enStock(o)));
r = await m.v.converger({ construire: m.construire, ...toutes, tours: 12 });
check('pièces en rupture remplacées dans toutes les configs', r.sur && r.res.builds.every(b => b.parts.every(p => !perdues.has(p.product.id) && p.offer.stock === true)), `${m.demandes()} demandes, ${r.res.builds.length} configs`);
const alternatives = r.res.builds[0].parts.flatMap(p => alternativesFor(r.res.builds[0], p.category));
check('« Changer » ne montre pas les pièces en rupture', alternatives.length > 5 && alternatives.every(a => !perdues.has(a.id)));

// 3. Boutiques illisibles : leurs offres sont mises de côté
const fermees = /^(LDLC|PcComponentes|Cybertek|Amazon)/;
m = monde((id, o) => (fermees.test(o.merchant) ? { etat: 'arret', raison: 'refus' } : enStock(o)));
r = await m.v.converger({ construire: m.construire, ...toutes, tours: 12 });
check('boutiques illisibles évitées quand une autre config est possible', r.sur && !r.souple && r.res.builds.every(b => b.parts.every(p => !fermees.test(p.shop))), [...new Set(r.res.builds.flatMap(b => b.merchants))].join(', '));

// 4. Aucune boutique lisible : config gardée, mais signalée
m = monde(() => ({ etat: 'arret', raison: 'refus' }));
r = await m.v.converger({ construire: m.construire, ...premiere });
check('aucune boutique lisible : config montrée et pièces signalées', r.souple && r.res.builds.length > 0 && piecesNonConfirmees(m.v, r.res.builds[0]).length === r.res.builds[0].parts.length);

// 5. Fiche disparue : jamais proposée, même sans autre choix
m = monde((id, o) => (perdues.has(id) ? { etat: 'echec', raison: 'fiche introuvable' } : { etat: 'arret', raison: 'refus' }));
r = await m.v.converger({ construire: m.construire, ...premiere });
check('fiche introuvable jamais gardée', r.res.builds[0].parts.every(p => !perdues.has(p.product.id)));

// 6. Offre relue par le serveur, mais pas encore connue de la page
const vieille = Object.keys(base).find(id => base[id][0] && base[id][0].stock);
const v6 = creerVerificateur({
    offresDe: id => base[id] || [],
    fichier: async () => ({ [vieille]: [{ ...base[vieille][0], stock: false, updatedAt: new Date().toISOString() }] }),
    demander: async (ids, surLigne) => surLigne({ type: 'offre', id: vieille, marchand: base[vieille][0].merchant, url: base[vieille][0].url, etat: 'recent' })
});
await v6.relire([vieille]);
check('« déjà lue » : la valeur du serveur remplace celle de la page', v6.offres(vieille)[0].stock === false);

// 7. Serveur en panne au milieu
const v7 = creerVerificateur({ offresDe: id => base[id] || [], demander: async () => { throw new Error('panne'); } });
r = await v7.converger({ construire: m.construire, ...premiere });
check('serveur en panne : pas de blocage, stock marqué non confirmé', !r.sur && piecesNonConfirmees(v7, r.res.builds[0]).length === 8);

// 8. Changer une pièce tombée en rupture
m = monde((id, o) => enStock(o));
r = await m.v.converger({ construire: m.construire, ...premiere });
const config = r.res.builds[0];
const option = alternativesFor(config, 'gpu')[0];
m.offres[option.id].forEach(o => { o.stock = false; });
config.engine.ctx.forget(option.id);
check('pièce tombée en rupture : le changement est refusé', swapPart(config, 'gpu', option.id) === config);

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} échec(s)`);
process.exit(failures ? 1 : 0);
