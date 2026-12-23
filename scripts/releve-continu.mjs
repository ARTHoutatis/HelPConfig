#!/usr/bin/env node
/**
 * HelPConfig - Relevé complet des prix, sans page ouverte. Utilisé en ligne par .github/workflows/prices.yml.
 *
 * Il relit les offres déjà connues avec le moteur de prix-direct.mjs (robots.txt respecté, arrêt au premier refus),
 * puis met à jour public/data. Avec --nouveautes, il cherche d'abord de nouvelles offres et de nouveaux produits
 * dans les plans de site des boutiques (crawl-sitemaps.mjs).
 *
 * Usage :
 *   bun scripts/releve-continu.mjs --minutes=40
 *   bun scripts/releve-continu.mjs --minutes=1 --dossier=/tmp/essai
 * Options :
 *   --nouveautes=N minutes données d'abord à la recherche de nouveautés (0 par défaut)
 *   --minutes=N    durée maximale (40 par défaut)
 *   --age=H        relit les offres de plus de H heures (4 par défaut)
 *   --pause=MS     attente entre deux fiches d'une même boutique (2000 par défaut, 1500 au moins)
 *   --dossier=D    dossier des données (public/data par défaut)
 *   --reprendre=D  dossier du relevé précédent : ses prix plus récents sont repris avant de commencer
 */
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerRelecteur } from './prix-direct.mjs';
import { collecter } from './crawl-sitemaps.mjs';
import { creerControlePrix } from './prix-suspects.mjs';
import { ddrContredit } from './carte-ddr.mjs';
import { prixPlausible } from './bornes-prix.mjs';
import { offreContreditFiche } from './update-prices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lireJson = async (dossier, nom, sinon = null) => {
    try { return JSON.parse(await readFile(path.join(dossier, nom), 'utf8')); } catch { return sinon; }
};
const ecrireJson = (dossier, nom, donnees) => writeFile(path.join(dossier, nom), JSON.stringify(donnees) + '\n', 'utf8');
const heure = v => Date.parse(v) || 0;
export const FICHIER_ETAT = 'etat-collecte.json'; // où en est la recherche de nouveautés
const cleAdresse = url => String(url || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');

/**
 * Reprend le relevé précédent : le catalogue du dépôt fait foi (pièces et offres),
 * et chaque offre garde sa lecture la plus récente. Les offres et pièces trouvées en ligne (enLigne)
 * sont remises aussi. Tout ce qui est repris repasse par les contrôles actuels : un prix démesuré ou une offre
 * écartée par une nouvelle règle ne revient pas. Réponse : nombre d'offres reprises.
 */
export async function reprendre(dossier, precedent) {
    const [composants, offres, historique] = await Promise.all(['components.json', 'offers.json', 'price-history.json'].map(n => lireJson(dossier, n)));
    const [avantC, avantO, avantH] = await Promise.all(['components.json', 'offers.json', 'price-history.json'].map(n => lireJson(precedent, n)));
    if (!avantC || !avantO || !avantO.offers) return 0;
    const cle = o => `${o.merchant}|${o.url}`;
    const avantParId = new Map((avantC.components || []).map(c => [c.id, c]));
    let reprises = 0;
    const controler = creerControlePrix(composants.components, offres.offers);
    const saine = (c, o) => prixPlausible(c.category, o.price, c.capacityGo) && !offreContreditFiche(c, o) && !ddrContredit(c, o) && !controler(c, o);
    // Pièces ajoutées en ligne, sauf si le dépôt les connaît maintenant sous un autre nom.
    const connus = new Set(composants.components.map(c => c.id));
    const adresses = new Set(Object.values(offres.offers).flat().map(o => cleAdresse(o.url)));
    for (const p of avantC.components || []) {
        if (!p.enLigne || connus.has(p.id)) continue;
        const siennes = (avantO.offers[p.id] || []).filter(o => !adresses.has(cleAdresse(o.url)) && saine(p, o));
        if (!siennes.length) continue;
        composants.components.push(p);
        offres.offers[p.id] = siennes;
        connus.add(p.id);
    }
    for (const c of composants.components) {
        const anciennes = new Map((avantO.offers[c.id] || []).map(o => [cle(o), o]));
        offres.offers[c.id] = (offres.offers[c.id] || []).map(o => {
            const a = anciennes.get(cle(o));
            if (!a || heure(a.updatedAt) <= heure(o.updatedAt) || !saine(c, a)) return o;
            reprises++;
            return { ...o, ...a, promos: o.promos }; // les codes promo viennent du dépôt
        });
        for (const a of anciennes.values()) {
            if (!a.enLigne || adresses.has(cleAdresse(a.url)) || offres.offers[c.id].some(o => o.merchant === a.merchant) || !saine(c, a)) continue;
            offres.offers[c.id].push(a);
            reprises++;
        }
        const p = avantParId.get(c.id);
        // Une offre retirée du dépôt ne doit pas revenir par le prix de la pièce ni par l'historique.
        const vendue = marchand => offres.offers[c.id].some(o => o.merchant === marchand);
        if (p && vendue(p.priceSource) && heure(p.priceUpdatedAt) > heure(c.priceUpdatedAt)) Object.assign(c, { price: p.price, priceUpdatedAt: p.priceUpdatedAt, priceSource: p.priceSource });
        // Historique : points des deux côtés, sans doublon, 240 au plus.
        const points = new Map([...(historique.products[c.id] || []), ...((avantH && avantH.products && avantH.products[c.id]) || []).filter(x => vendue(x.merchant))].map(x => [x.date, x]));
        if (points.size) historique.products[c.id] = [...points.values()].sort((x, y) => heure(x.date) - heure(y.date)).slice(-240);
    }
    await ecrireJson(dossier, 'components.json', composants);
    await ecrireJson(dossier, 'offers.json', offres);
    await ecrireJson(dossier, 'price-history.json', historique);
    return reprises;
}

export async function relever({ dossier, minutes = 40, ageH = 4, pauseMs = 2000, precedent = '', nouveautes = 0, lireImpl, log = console.log } = {}) {
    const fichierArrets = path.join(dossier, 'arrets-boutiques.json');
    if (precedent && existsSync(path.join(precedent, 'offers.json'))) {
        log(`Relevé précédent : ${await reprendre(dossier, precedent)} offre(s) plus récente(s) reprise(s).`);
        await copyFile(path.join(precedent, 'arrets-boutiques.json'), fichierArrets).catch(() => {});
        await copyFile(path.join(precedent, FICHIER_ETAT), path.join(dossier, FICHIER_ETAT)).catch(() => {});
    }
    let trouvailles = 0;
    if (nouveautes > 0) {
        const etat = path.join(dossier, FICHIER_ETAT);
        if (!existsSync(etat)) await copyFile(path.join(ROOT, 'scripts', 'sitemap-state.json'), etat).catch(() => {});
        // Une panne ici ne doit pas empêcher la relecture des prix.
        const n = await collecter({ dossier, etat, arrets: fichierArrets, marque: true, refresh: false, minutes: nouveautes, maxPages: 1000, maxNew: 80 })
            .catch(error => { log('Nouveautés : ' + error.message); return null; });
        if (n) trouvailles = n.composants + n.offres;
    }
    const compter = async () => {
        const [c, o] = [await lireJson(dossier, 'components.json'), await lireJson(dossier, 'offers.json')];
        const liste = Object.values(o.offers).flat();
        return { c, o, n: liste.length, fraiches: liste.filter(x => Date.now() - heure(x.updatedAt) < 24 * 36e5).length, marchands: new Set(liste.map(x => x.merchant)).size };
    };
    const avant = await compter();
    const relecteur = creerRelecteur({ dossier, miroir: null, fichierArrets, ...(lireImpl ? { lireImpl } : {}) });
    const r = await relecteur.passage({ ageMs: ageH * 36e5, pauseMs, fin: Date.now() + minutes * 60000 });

    const apres = await compter();
    // Garde-fou : un relevé ne retire jamais de pièce ni d'offre.
    if (apres.n !== avant.n || apres.c.components.length !== avant.c.components.length) throw new Error('nombre d\'offres ou de pièces changé : rien ne doit être publié');
    let ok = 0;
    for (const [nom, st] of Object.entries(r.boutiques)) {
        ok += st.ok;
        log(`  ${nom.padEnd(16)} lues ${st.ok}/${st.aLire} · changées ${st.changees} · échecs ${st.echecs}${st.arret ? ' · ' + st.arret : ''}`);
    }
    log(`${ok} offre(s) relue(s). Moins de 24 h : ${avant.fraiches} avant, ${apres.fraiches} après, sur ${apres.n}.`);
    if (ok || trouvailles) {
        const stamp = new Date().toISOString();
        apres.c.updatedAt = apres.o.updatedAt = stamp;
        await ecrireJson(dossier, 'components.json', apres.c);
        await ecrireJson(dossier, 'offers.json', apres.o);
        await ecrireJson(dossier, 'stats.json', { ...(await lireJson(dossier, 'stats.json', {})), updatedAt: stamp, components: apres.c.components.length, merchants: apres.marchands });
        // La page ouverte recharge les prix quand cette date change.
        await ecrireJson(dossier, 'health.json', {
            updatedAt: stamp,
            merchants: Object.fromEntries(Object.entries(r.boutiques).map(([nom, st]) => [nom, { ok: st.ok, total: st.total, failed: st.echecs, paused: st.arret, lastPass: stamp }]))
        });
    }
    return { ok, trouvailles, ...r };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const option = (nom, sinon) => {
        const a = process.argv.find(x => x.startsWith(`--${nom}=`));
        return a ? a.slice(nom.length + 3) : sinon;
    };
    relever({
        dossier: path.resolve(option('dossier', path.join(ROOT, 'public', 'data'))),
        minutes: Number(option('minutes', 40)) || 40,
        ageH: Number(option('age', 4)) || 4,
        pauseMs: Math.max(1500, Number(option('pause', 2000)) || 2000),
        nouveautes: Number(option('nouveautes', 0)) || 0,
        precedent: option('reprendre', '')
    }).then(r => {
        // Rien n'a pu être lu : rien à publier, et GitHub prévient par mail.
        process.exit(r.ok || r.trouvailles || !r.total ? 0 : 1);
    }).catch(error => {
        console.error('Relevé arrêté : ' + error.message);
        process.exit(1);
    });
}
