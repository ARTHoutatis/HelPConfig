/**
 * HelPConfig - Prix en direct : relit les offres déjà connues, à la demande et en continu.
 *
 * Le site appelle /api/prix-direct (branché dans vite.config.js) quand une pièce est choisie
 * ou quand on clique sur « Actualiser les prix ». On relit les fiches déjà connues de ces pièces,
 * boutique par boutique, et chaque prix est envoyé au site dès qu'il est lu.
 * Entre deux demandes, le serveur relit doucement tout le catalogue, les prix les plus anciens d'abord.
 * La collecte en ligne (releve-continu.mjs, GitHub Actions) utilise le même moteur.
 *
 * Règles :
 * - toutes les lectures passent par politesse.mjs (robots.txt, robot identifié, arrêt au premier refus) ;
 * - l'appelant donne seulement des identifiants de pièces, jamais une adresse ;
 * - une offre lue il y a moins de 10 minutes n'est pas relue ;
 * - au moindre doute (autre produit, prix étrange, devise inconnue), l'ancienne offre reste telle quelle ;
 * - aucune offre n'est supprimée ici.
 *
 * Amazon, AliExpress et PcComponentes refusent la lecture automatique : la page permet d'y noter le prix vu soi-même (noterPrixVu).
 * Toutes les 6 h, le serveur cherche aussi de nouvelles offres et de nouveaux produits (crawl-sitemaps.mjs).
 *
 * Test : bun scripts/test-prix-direct.mjs
 */
import { readFile, writeFile, rename, rm, stat, mkdir } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lire, boutiqueCoupee } from './politesse.mjs';
import { prixPlausible } from './bornes-prix.mjs';
import { extractJsonLdOffers } from './extract-offer.mjs';
import { extractPageOffer, matchScore } from './update-prices.mjs';
import { creerControlePrix } from './prix-suspects.mjs';
import { chacunSonTour } from './ecriture.mjs';
import { codeBarres, vendeurGalaxus, portGalaxus } from './codes-produits.mjs';
import { recomputeBest } from './cloud-sync.mjs';
import { classifySeller, textIsNotNew } from '../src/pages/offer-logic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DIST_DATA_DIR = path.join(ROOT, 'dist', 'data');
const ARRETS_PATH = path.join(ROOT, 'logs', 'arrets-boutiques.json');

export const MAX_PIECES = 20;
export const AGE_MIN_MS = 10 * 60 * 1000;     // une offre plus récente n'est pas relue
const ARRET_MS = 6 * 60 * 60 * 1000;          // même durée que politesse.mjs
const ECART_MAX = 2;                          // prix doublé ou divisé par 2 : lecture douteuse
const PAUSE_MS = 1500;
const FOND_AGE_MS = 6 * 60 * 60 * 1000;       // en continu : une offre est relue quand elle a plus de 6 h
const FOND_PAUSE_MS = 4000;                   // en continu : une fiche toutes les 4 s au plus par boutique
const FOND_ECRITURE_MS = 2 * 60 * 1000;       // en continu : fichiers enregistrés toutes les 2 min
const NOUVEAUTES_MS = 6 * 60 * 60 * 1000;     // recherche de nouveaux produits toutes les 6 h
const PAUSES = { PcComponentes: 4000 };       // boutique relue plus doucement, comme dans update-prices.mjs

const round2 = n => Math.round(n * 100) / 100;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cleOffre = (id, offre) => [id, offre.merchant, offre.url].join('|');

function memeAdresse(a, b) {
    try {
        const x = new URL(a), y = new URL(b);
        const net = u => u.hostname.replace(/^www\./, '').toLowerCase() + decodeURIComponent(u.pathname).replace(/\/+$/, '').toLowerCase();
        return net(x) === net(y);
    } catch { return false; }
}
function memeSite(a, b) {
    try { return new URL(a).hostname.replace(/^www\./, '') === new URL(b).hostname.replace(/^www\./, ''); } catch { return false; }
}

/**
 * Lit l'offre sur le HTML d'une fiche. Réponse : { lu: { price, stock, shipping?, seller? } } ou { raison }.
 * Fonction sans réseau, testée à part.
 */
export function lireOffre(product, offre, html, urlFinale) {
    if (!memeSite(offre.url, urlFinale)) return { raison: 'la fiche renvoie vers un autre site' };
    const memeFiche = memeAdresse(offre.url, urlFinale);
    const nomOk = nom => !!nom && matchScore(product, nom) != null;
    let lu = null;

    if (offre.merchant === 'PcComponentes') {
        // Fiche à variantes : son lecteur choisit la variante dont l'adresse est la bonne.
        if (!memeFiche) return { raison: 'la fiche a changé d\'adresse' };
        lu = extractPageOffer(offre.merchant, html, offre.url);
    } else {
        const toutes = extractJsonLdOffers(html, urlFinale);
        // Une page peut aussi citer des produits voisins : on garde l'offre de cette fiche, ou celle qui a le bon nom.
        let choix = toutes.filter(o => nomOk(o.name));
        if (!choix.length && memeFiche) {
            const noms = new Set(toutes.map(o => o.name));
            if (noms.size === 1) choix = toutes;
        }
        if (toutes.length && !choix.length) return { raison: 'le produit de la fiche n\'est pas reconnu' };
        if (choix.length) {
            const neuves = choix.filter(o => o.condition !== 'used' && o.condition !== 'refurbished' && !textIsNotNew(o.name));
            if (!neuves.length) return { lu: { price: Number(offre.price), stock: false }, note: 'produit plus vendu neuf' };
            const enStock = neuves.filter(o => o.stock);
            const pool = enStock.length ? enStock : neuves;
            if (new Set(pool.map(o => o.price)).size > 1) return { raison: 'plusieurs prix sur la fiche' };
            const o = pool[0];
            if (o.priceHigh) return { raison: 'plusieurs prix sur la fiche' };
            lu = { price: o.price, stock: o.availability === 'unknown' ? null : o.availability === 'in_stock' };
            if (o.shipping != null) lu.shipping = o.shipping;
            if (o.seller) lu.seller = o.seller;
            const ean = codeBarres(o.gtin);
            if (ean) lu.ean = ean;
            if (offre.merchant === 'Galaxus') {
                if (vendeurGalaxus(html) !== 'direct') return { raison: 'vendu par un vendeur tiers ou inconnu' };
                lu.shipping = portGalaxus(o.price);
            }
        } else if (memeFiche && (offre.merchant === 'Reichelt' || offre.merchant === 'Compumsa')) {
            lu = extractPageOffer(offre.merchant, html, offre.url); // fiches sans JSON-LD
        }
    }

    if (!lu) return { raison: 'prix introuvable sur la fiche' };
    if (typeof lu.stock !== 'boolean') return { raison: 'stock non publié sur la fiche' };
    const price = round2(Number(lu.price));
    if (!prixPlausible(product.category, price, product.capacityGo)) return { raison: `prix étrange (${lu.price} €)` };
    const ancien = Number(offre.price);
    if (ancien > 0 && (price > ancien * ECART_MAX || price < ancien / ECART_MAX)) return { raison: `écart trop fort (${ancien} € puis ${price} €)` };
    return { lu: { ...lu, price } };
}

/** Copie de l'offre avec les valeurs lues. Le port connu est gardé si la fiche ne le publie pas. */
export function offreMiseAJour(offre, lu, stamp) {
    const neuve = { ...offre, price: lu.price, stock: lu.stock, updatedAt: stamp };
    delete neuve.vuParMoi; // relue par le robot
    if (lu.shipping != null && Number.isFinite(Number(lu.shipping)) && Number(lu.shipping) >= 0) {
        neuve.shipping = round2(Number(lu.shipping));
        delete neuve.shippingEstimated;
    }
    if (lu.ean) neuve.ean = lu.ean;
    if (lu.seller) {
        const type = classifySeller(offre.merchant, lu.seller);
        // Même boutique écrite autrement (« LDLC.com ») : l'offre directe connue reste directe.
        const net = t => String(t).toLowerCase().replace(/\.(com|fr|net|de|eu)\b/g, '').replace(/[^a-z0-9]/g, '');
        const boutique = net(lu.seller).startsWith(net(offre.merchant)) || net(offre.merchant).startsWith(net(lu.seller));
        if (type === 'marketplace' && !boutique) {
            neuve.seller = lu.seller;
            neuve.sellerType = 'marketplace';
        } else {
            if (offre.sellerType === 'marketplace') delete neuve.seller;
            neuve.sellerType = 'direct';
        }
    }
    return neuve;
}

/* ---------- Boutiques arrêtées : gardées sur disque, pour ne pas réessayer à chaque redémarrage ---------- */

async function lireArrets(fichier) {
    try {
        const tous = JSON.parse(await readFile(fichier, 'utf8'));
        return Object.fromEntries(Object.entries(tous).filter(([, a]) => a && Date.parse(a.fin) > Date.now()));
    } catch { return {}; }
}

/* ---------- Écriture ---------- */

async function ecrire(fichier, texte) {
    const tmp = `${fichier}.direct.tmp`;
    await writeFile(tmp, texte, 'utf8');
    for (let essai = 0; essai < 6; essai++) {
        try { await rename(tmp, fichier); return; } catch { await sleep(100 + essai * 100); }
    }
    // Windows refuse de remplacer un fichier ouvert ailleurs : on écrit alors dedans, comme les autres scripts.
    try { await writeFile(fichier, texte, 'utf8'); } finally { await rm(tmp, { force: true }).catch(() => {}); }
}

// Relit les fichiers juste avant d'écrire et ne change que les offres lues : le travail d'une collecte n'est pas perdu.
async function enregistrer(changements, dossier, miroir) {
    const chemin = nom => path.join(dossier, nom);
    const noms = ['components.json', 'offers.json', 'price-history.json'];
    for (let essai = 0; essai < 4; essai++) {
        const avant = await Promise.all(noms.map(async n => (await stat(chemin(n))).mtimeMs));
        const [composants, offres, historique] = await Promise.all(noms.map(async n => JSON.parse(await readFile(chemin(n), 'utf8'))));
        const parId = new Map(composants.components.map(c => [c.id, c]));
        let faits = 0;
        for (const { id, cle, offre } of changements) {
            const liste = offres.offers[id];
            const i = Array.isArray(liste) ? liste.findIndex(o => o && cleOffre(id, o) === cle) : -1;
            if (i < 0 || Date.parse(liste[i].updatedAt) >= Date.parse(offre.updatedAt)) continue;
            liste[i] = offre;
            faits++;
            if (parId.has(id)) recomputeBest(parId.get(id), { offers: offres.offers, history: historique, stamp: offre.updatedAt });
        }
        if (!faits) return 0;
        const textes = [composants, offres, historique].map(d => JSON.stringify(d) + '\n');
        const apres = await Promise.all(noms.map(async n => (await stat(chemin(n))).mtimeMs));
        if (apres.some((t, i) => t !== avant[i])) { await sleep(500); continue; } // une collecte vient d'écrire : on recommence
        for (let i = 0; i < noms.length; i++) {
            await ecrire(chemin(noms[i]), textes[i]);
            if (miroir && existsSync(miroir)) await writeFile(path.join(miroir, noms[i]), textes[i], 'utf8').catch(() => {});
        }
        return faits;
    }
    throw new Error('une collecte écrit en ce moment : prix non enregistrés');
}

/* ---------- Relecture ---------- */

/**
 * Crée un relecteur. `lireImpl` et les dossiers sont remplaçables pour les tests.
 * relire(ids, { envoyer, annule }) appelle envoyer() pour chaque offre, puis renvoie le bilan.
 */
export function creerRelecteur({ dossier = DATA_DIR, miroir = DIST_DATA_DIR, fichierArrets = ARRETS_PATH, lireImpl = lire } = {}) {
    const enCours = new Map();   // offre -> lecture en cours, partagée entre deux demandes
    const essais = new Map();    // offre -> { t, raison } : dernière lecture ratée
    const lues = new Map();      // offre -> { id, cle, offre } : tout ce qui a été lu depuis le démarrage
    let arrets = null;

    // On redonne toutes les offres lues : si une collecte a remis d'anciens prix, les plus récents reviennent.
    function sauver() {
        return chacunSonTour(() => enregistrer([...lues.values()], dossier, miroir));
    }

    // Une même fiche n'est jamais lue deux fois en même temps.
    function lirePartagee(id, product, offre, controler) {
        const cle = cleOffre(id, offre);
        let lecture = enCours.get(cle);
        if (!lecture) {
            lecture = lireUne(product, offre, controler).then(r => {
                if (r.offre) { lues.set(cle, { id, cle, offre: r.offre }); essais.delete(cle); }
                if (r.etat === 'echec') essais.set(cle, { t: Date.now(), raison: r.raison });
                return r;
            }).finally(() => enCours.delete(cle));
            enCours.set(cle, lecture);
        }
        return lecture;
    }
    const estArrete = host => !!arrets[host] && Date.parse(arrets[host].fin) > Date.now();

    async function noterArret(host, raison) {
        arrets[host] = { fin: new Date(Date.now() + ARRET_MS).toISOString(), raison };
        try {
            await mkdir(path.dirname(fichierArrets), { recursive: true });
            await writeFile(fichierArrets, JSON.stringify(arrets, null, 2) + '\n', 'utf8');
        } catch { /* la mémoire suffit jusqu'au redémarrage */ }
    }

    async function lireUne(product, offre, controler = () => null) {
        const host = new URL(offre.url).host;
        try {
            const page = await lireImpl(offre.url, { timeoutMs: 15000, pauseMs: PAUSES[offre.merchant] || PAUSE_MS });
            if (page.status === 404 || page.status === 410) return { etat: 'echec', raison: 'fiche introuvable' };
            if (!page.ok) return { etat: 'echec', raison: `erreur HTTP ${page.status}` };
            const r = lireOffre(product, offre, page.text, page.url);
            if (!r.lu) return { etat: 'echec', raison: r.raison };
            const neuve = offreMiseAJour(offre, r.lu, new Date().toISOString());
            const suspect = controler(product, neuve);
            if (suspect) return { etat: 'echec', raison: suspect };
            const change = neuve.price !== Number(offre.price) || neuve.stock !== (offre.stock !== false);
            return { etat: change ? 'change' : 'pareil', offre: neuve, ...(r.note ? { raison: r.note } : {}) };
        } catch (error) {
            if (error.arret) {
                if (!/robots\.txt/.test(error.message)) await noterArret(host, 'la boutique a refusé la lecture');
                return { etat: 'arret', raison: /robots\.txt illisible/.test(error.message) ? 'la boutique ne répond pas' : 'la boutique refuse la lecture automatique' };
            }
            if (error.robots) return { etat: 'arret', raison: 'lecture interdite par la boutique (robots.txt)' };
            return { etat: 'echec', raison: error.name === 'TimeoutError' ? 'la boutique ne répond pas' : 'lecture impossible' };
        }
    }

    async function relire(ids, { envoyer = () => {}, annule = () => false } = {}) {
        if (!arrets) arrets = await lireArrets(fichierArrets);
        const [composants, offres] = await Promise.all(['components.json', 'offers.json']
            .map(async n => JSON.parse(await readFile(path.join(dossier, n), 'utf8'))));
        const parId = new Map(composants.components.map(c => [c.id, c]));
        const controler = creerControlePrix(composants.components, offres.offers); // prix démesurés des vendeurs tiers
        const files = new Map();
        let aEcrire = false;
        const bilan = { relues: 0, changees: 0, recentes: 0, nonLues: 0 };
        const dire = (id, offre, r) => {
            if (r.etat === 'recent') bilan.recentes++;
            else if (r.offre) { bilan.relues++; if (r.etat === 'change') bilan.changees++; }
            else bilan.nonLues++;
            envoyer({ type: 'offre', id, marchand: offre.merchant, url: offre.url, ancienPrix: Number(offre.price), ...r });
        };

        for (const id of [...new Set(ids)].slice(0, MAX_PIECES)) {
            const product = parId.get(id);
            if (!product) continue;
            for (const offre of Array.isArray(offres.offers[id]) ? offres.offers[id] : []) {
                if (!offre || !/^https?:\/\//i.test(String(offre.url || ''))) continue;
                if (boutiqueCoupee(offre.merchant)) { dire(id, offre, { etat: 'arret', raison: 'pas de lecture automatique pour cette boutique' }); continue; }
                if (Date.now() - Date.parse(offre.updatedAt) < AGE_MIN_MS) { dire(id, offre, { etat: 'recent' }); continue; }
                const host = new URL(offre.url).host;
                if (estArrete(host)) { dire(id, offre, { etat: 'arret', raison: 'la boutique refuse la lecture automatique' }); continue; }
                const rate = essais.get(cleOffre(id, offre));
                if (rate && Date.now() - rate.t < AGE_MIN_MS) { dire(id, offre, { etat: 'echec', raison: rate.raison }); continue; }
                if (!files.has(host)) files.set(host, []);
                files.get(host).push({ id, product, offre });
            }
        }
        envoyer({ type: 'debut', total: [...files.values()].reduce((n, f) => n + f.length, 0) });

        // Une file par boutique : les boutiques avancent en même temps, mais jamais deux lectures chez la même.
        await Promise.all([...files.values()].map(async taches => {
            let bloque = null;
            for (const { id, product, offre } of taches) {
                if (annule()) return;
                if (bloque) { dire(id, offre, bloque); continue; }
                const r = await lirePartagee(id, product, offre, controler);
                if (r.offre) aEcrire = true;
                if (r.etat === 'arret') bloque = r;
                dire(id, offre, r);
            }
        }));

        if (aEcrire) {
            try { await sauver(); bilan.enregistre = true; } catch (error) {
                bilan.enregistre = false;
                bilan.erreurEcriture = error.message;
                console.log('Prix en direct : ' + error.message);
            }
        }
        envoyer({ type: 'fin', ...bilan });
        return bilan;
    }

    /**
     * Un passage sur tout le catalogue : les offres de plus de `ageMs`, les plus anciennes d'abord.
     * S'arrête à `fin` (heure en ms) ou quand annule() répond true. Réponse : { total, boutiques: { nom: {...} } }.
     */
    async function passage({ ageMs = FOND_AGE_MS, pauseMs = FOND_PAUSE_MS, ecritureMs = FOND_ECRITURE_MS, fin = Infinity, annule = () => false, surAvance = () => {} } = {}) {
        if (!arrets) arrets = await lireArrets(fichierArrets);
        const [composants, offres] = await Promise.all(['components.json', 'offers.json']
            .map(async n => JSON.parse(await readFile(path.join(dossier, n), 'utf8'))));
        const controler = creerControlePrix(composants.components, offres.offers);
        const files = new Map();
        const boutiques = {};
        for (const product of composants.components) {
            for (const offre of Array.isArray(offres.offers[product.id]) ? offres.offers[product.id] : []) {
                if (!offre || !/^https?:\/\//i.test(String(offre.url || ''))) continue;
                const st = boutiques[offre.merchant] = boutiques[offre.merchant] || { total: 0, aLire: 0, ok: 0, changees: 0, echecs: 0, arret: null };
                st.total++;
                if (boutiqueCoupee(offre.merchant)) { st.arret = 'lecture automatique coupée'; continue; }
                const host = new URL(offre.url).host;
                if (estArrete(host)) { st.arret = arrets[host].raison; continue; }
                const cle = cleOffre(product.id, offre);
                const rate = essais.get(cle);
                if (Date.now() - Date.parse(offre.updatedAt) < ageMs || (rate && Date.now() - rate.t < ageMs)) continue;
                st.aLire++;
                if (!files.has(host)) files.set(host, []);
                files.get(host).push({ id: product.id, product, offre, cle, st });
            }
        }
        const total = [...files.values()].reduce((n, f) => n + f.length, 0);
        let fait = 0;
        let derniere = Date.now();
        let aEcrire = false;
        const fini = () => annule() || Date.now() >= fin;
        const ecrireSiBesoin = async force => {
            if (!aEcrire || (!force && Date.now() - derniere < ecritureMs)) return;
            derniere = Date.now();
            aEcrire = false;
            try { await sauver(); } catch (error) { aEcrire = true; console.log('Prix en continu : ' + error.message); }
        };
        surAvance(0, total);
        await Promise.all([...files.values()].map(async taches => {
            taches.sort((a, b) => Date.parse(a.offre.updatedAt) - Date.parse(b.offre.updatedAt));
            for (const { id, product, offre, cle, st } of taches) {
                if (fini() || estArrete(new URL(offre.url).host)) return;
                const deja = lues.get(cle);
                if (deja && Date.now() - Date.parse(deja.offre.updatedAt) < ageMs) { surAvance(++fait, total); continue; }
                const debut = Date.now();
                const r = await lirePartagee(id, product, deja ? deja.offre : offre, controler);
                surAvance(++fait, total);
                if (r.offre) { st.ok++; aEcrire = true; if (r.etat === 'change') st.changees++; }
                else if (r.etat === 'arret') {
                    st.arret = r.raison;
                    // robots.txt interdit parfois une seule page : on passe à la suivante sans attendre.
                    if (!/robots\.txt\)/.test(r.raison)) return;
                } else st.echecs++;
                await ecrireSiBesoin(false);
                // Attente coupée en petits morceaux : l'arrêt demandé est pris en compte tout de suite.
                while (!fini() && Date.now() - debut < pauseMs) await sleep(Math.min(500, Math.max(1, pauseMs - (Date.now() - debut))));
            }
        }));
        await ecrireSiBesoin(true);
        return { total, fait, boutiques };
    }

    /**
     * Prix lu par la personne sur la page de la boutique. Demande : { id, url, prix, stock, confirme }.
     * Réponse : { offre }, { erreur } ou { aConfirmer } si le prix est très différent de l'ancien.
     */
    async function noterPrixVu({ id, url, prix, stock = true, confirme = false }) {
        const [composants, offres] = await Promise.all(['components.json', 'offers.json']
            .map(async n => JSON.parse(await readFile(path.join(dossier, n), 'utf8'))));
        const product = composants.components.find(c => c.id === id);
        const offre = product && (offres.offers[id] || []).find(o => o && o.url === url);
        if (!offre) return { erreur: 'Cette offre n\'est plus au catalogue.' };
        const price = round2(Number(prix));
        if (!prixPlausible(product.category, price, product.capacityGo)) return { erreur: 'Ce prix n\'est pas possible pour cette pièce.' };
        const ancien = Number(offre.price);
        if (!confirme && ancien > 0 && (price > ancien * 1.5 || price < ancien / 1.5)) return { aConfirmer: `L'ancien prix était ${ancien.toFixed(2)} €.` };
        const neuve = { ...offre, price, stock: stock !== false, updatedAt: new Date().toISOString(), vuParMoi: true };
        lues.set(cleOffre(id, offre), { id, cle: cleOffre(id, offre), offre: neuve });
        await sauver();
        return { offre: neuve };
    }

    /** Offres lues depuis une date (heure en ms). */
    const luesDepuis = t => [...lues.values()].filter(x => Date.parse(x.offre.updatedAt) > t).map(({ id, offre }) => ({ id, offre }));

    return { relire, passage, noterPrixVu, luesDepuis, arrets: () => arrets || {} };
}

/* ---------- Route /api/prix-direct du serveur privé ---------- */

// Une seule relecture continue à la fois, même si ce fichier est rechargé pendant que le site tourne.
if (globalThis.__helpconfigFond) globalThis.__helpconfigFond.arreter();
globalThis.__helpconfigFond = null;

const DEMARRAGE = new Date().toISOString();
let relecteur = null;
let fond = null;

// Le serveur garde en mémoire les fichiers déjà chargés. Si l'un d'eux a changé depuis son démarrage,
// la recherche de nouveautés attend un redémarrage : elle n'ajoute jamais de pièces avec d'anciennes règles.
const REGLES = ['crawl-sitemaps', 'update-prices', 'classifieur', 'politesse', 'extract-offer', 'prix-suspects', 'bornes-prix', 'ram-barrettes', 'boitier-couleurs', 'codes-produits'];
function reglesChangees() {
    const debut = Date.now() - process.uptime() * 1000;
    return REGLES.some(nom => {
        try { return statSync(path.join(ROOT, 'scripts', nom + '.mjs')).mtimeMs > debut; } catch { return false; }
    });
}

/** Lance la relecture continue du catalogue. Sans effet si elle tourne déjà. */
export function demarrerFond() {
    if (fond) return;
    relecteur = relecteur || creerRelecteur();
    const moi = fond = { arrete: false, fait: 0, total: 0, arreter: () => { moi.arrete = true; } };
    globalThis.__helpconfigFond = moi;
    (async () => {
        while (!moi.arrete) {
            let r = null;
            try {
                r = await relecteur.passage({ annule: () => moi.arrete, surAvance: (fait, total) => { moi.fait = fait; moi.total = total; } });
            } catch (error) { console.log('Prix en continu : ' + error.message); }
            const reprise = Date.now() + (r && r.total ? 60000 : 5 * 60000);
            while (!moi.arrete && Date.now() < reprise) await sleep(1000);
        }
    })();
    // Nouveautés : en même temps que la relecture. politesse.mjs garde une seule requête à la fois par boutique.
    (async () => {
        const marque = path.join(ROOT, 'logs', 'nouveautes.json');
        const attendre = async ms => { const t = Date.now() + ms; while (!moi.arrete && Date.now() < t) await sleep(1000); };
        await attendre(60000);
        while (!moi.arrete) {
            const dernier = await readFile(marque, 'utf8').then(t => Date.parse(JSON.parse(t).fin)).catch(() => 0);
            if (Date.now() - dernier < NOUVEAUTES_MS || reglesChangees()) { await attendre(5 * 60000); continue; }
            let bilan = null;
            try {
                const { collecter } = await import('./crawl-sitemaps.mjs');
                const r = await collecter({ arrets: ARRETS_PATH, refresh: false, minutes: 30, maxPages: 400, gapMs: FOND_PAUSE_MS, maxNew: 40, annule: () => moi.arrete });
                bilan = r && { composants: r.composants, offres: r.offres, boutiques: r.boutiques };
            } catch (error) {
                bilan = { erreur: error.message };
                console.log('Nouveautés : ' + error.message);
            }
            if (moi.arrete) return;
            await mkdir(path.dirname(marque), { recursive: true }).catch(() => {});
            await writeFile(marque, JSON.stringify({ fin: new Date().toISOString(), ...bilan }, null, 2) + '\n', 'utf8').catch(() => {});
            await attendre(5 * 60000);
        }
    })();
}

function corps(req) {
    return new Promise((resolve, reject) => {
        let texte = '';
        req.on('data', morceau => {
            texte += morceau;
            if (texte.length > 20000) reject(new Error('demande trop longue'));
        });
        req.on('end', () => resolve(texte));
        req.on('error', reject);
    });
}

// POST { prixVu } : enregistre un prix noté à la main.
// GET : dit que le service existe, et donne les offres relues depuis ?depuis=(heure en ms). POST { ids } : une ligne JSON par offre, envoyée dès qu'elle est lue.
export async function routePrixDirect(req, res) {
    const repondre = (code, objet) => {
        res.statusCode = code;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(JSON.stringify(objet));
    };
    demarrerFond();
    if (req.method === 'GET') {
        const depuis = Number(new URL(req.url || '/', 'http://localhost').searchParams.get('depuis'));
        return repondre(200, {
            disponible: true, demarrage: DEMARRAGE, redemarrer: reglesChangees(), heure: Date.now(), fait: fond.fait, total: fond.total,
            ...(depuis > 0 ? { offres: relecteur.luesDepuis(depuis) } : {})
        });
    }
    if (req.method !== 'POST') return repondre(405, { erreur: 'méthode refusée' });
    // Seules les pages de ce site peuvent demander une lecture.
    let origine = '';
    try { origine = new URL(req.headers.origin || '').host; } catch { /* origine absente */ }
    if (!origine || origine !== req.headers.host) return repondre(403, { erreur: 'origine refusée' });
    let ids;
    let prixVu = null;
    try { ({ ids, prixVu } = JSON.parse(await corps(req))); } catch { ids = null; }
    if (prixVu && typeof prixVu === 'object') {
        try {
            const r = await relecteur.noterPrixVu(prixVu);
            return repondre(r.offre ? 200 : 422, r);
        } catch (error) {
            console.log('Prix noté : ' + error.message);
            return repondre(500, { erreur: 'Prix non enregistré. Réessaie dans une minute.' });
        }
    }
    if (!Array.isArray(ids) || !ids.length || !ids.every(id => typeof id === 'string')) return repondre(400, { erreur: 'liste de pièces attendue' });

    let parti = false;
    res.on('close', () => { parti = true; });
    res.statusCode = 200;
    res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    try {
        await relecteur.relire(ids, {
            envoyer: ligne => { if (!parti) res.write(JSON.stringify(ligne) + '\n'); },
            annule: () => parti
        });
    } catch (error) {
        console.log('Prix en direct : ' + error.message);
        if (!parti) res.write(JSON.stringify({ type: 'erreur' }) + '\n');
    }
    res.end();
}
