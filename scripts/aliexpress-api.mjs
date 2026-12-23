/**
 * HelPConfig - Variantes RAM et SSD par l'API partenaire officielle d'AliExpress.
 *
 * Lancement : bun scripts/aliexpress-api.mjs            (cherche, lit les variantes, écrit)
 *             bun scripts/aliexpress-api.mjs --essai    (une recherche et une annonce, affiche la réponse, n'écrit rien)
 *             bun scripts/aliexpress-api.mjs --max=30   (nombre d'annonces lues, 60 par défaut)
 *
 * Il faut une clé gratuite dans .env (voir .env.example). Sans clé : aucun appel.
 * Aucune page du site AliExpress n'est lue. Un libellé douteux est écarté, jamais deviné.
 * Résultat : public/data/variantes-aliexpress-api.json. Test : bun scripts/test-aliexpress-api.mjs
 */
import { createHmac } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FICHIER_VARIANTES_API, MAX_VARIANTES, cleLibelle, lireLibelle, nettoyerAnnonce, nomCourt } from '../src/pages/variantes-logic.js';
import { prixPlausible } from './bornes-prix.mjs';
import { ecrire } from './variantes-aliexpress.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADRESSE = 'https://api-sg.aliexpress.com/sync';
const PAUSE_MS = 1200;
const ABSENCES_MAX = 3; // une annonce n'est retirée qu'après trois passages sans réponse
const NOTE = 'Variantes lues par l\'API partenaire officielle d\'AliExpress. Fichier réécrit par scripts/aliexpress-api.mjs.';

// Marques cherchées. Les grandes marques souvent copiées (Samsung, Kingston…) ne sont pas dans la liste.
export const MARQUES = {
    ram: ['Netac', 'CUSU', 'Jazer', 'JUHOR', 'KingBank', 'Asgard', 'Gloway', 'Kllisre', 'PUSKILL', 'Fanxiang'],
    storage: ['Netac', 'CUSU', 'Fanxiang', 'KingSpec', 'Fikwot', 'KingBank', 'Asgard', 'JUHOR', 'Gloway', 'PUSKILL']
};
const TOUTES_MARQUES = [...new Set([...MARQUES.ram, ...MARQUES.storage])];
export const RECHERCHES = [
    ...MARQUES.ram.map(m => `${m} DDR4 RAM`), ...MARQUES.storage.map(m => `${m} SSD`), ...MARQUES.ram.map(m => `${m} DDR5 RAM`)
];

const simple = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const nombre = v => { const n = Number(String(v == null || v === '' ? NaN : v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

/* ---------- Appel ---------- */

/** Signature demandée par AliExpress : paramètres triés, collés, puis HMAC-SHA256 en majuscules. */
export function signer(params, secret) {
    const texte = Object.keys(params).filter(k => params[k] !== '' && params[k] != null).sort().map(k => k + params[k]).join('');
    return createHmac('sha256', secret).update(texte, 'utf8').digest('hex').toUpperCase();
}

class ErreurApi extends Error {}

const MESSAGES = [
    [/permission|not.?authori|isv\.permission/i, 'ta clé n\'a pas encore ce droit. Demande l\'API « affiliate » (détail des variantes) dans ta console AliExpress.'],
    [/limit|quota|frequency/i, 'limite d\'appels atteinte. Relance plus tard.'],
    [/signature/i, 'signature refusée. Vérifie ALIEXPRESS_APP_SECRET dans .env.'],
    [/app.?key/i, 'clé refusée. Vérifie ALIEXPRESS_APP_KEY dans .env.']
];

/** Erreur générale de l'API (clé, droit, quota) : message simple, ou '' si tout va bien. */
export function erreurApi(reponse) {
    const e = reponse && (reponse.error_response || (reponse.code && String(reponse.code) !== '0' && !reponse.result && !reponse.resp_result ? reponse : null));
    if (!e) return '';
    const code = [e.code, e.sub_code, e.msg, e.sub_msg, e.message].filter(Boolean).join(' ');
    const connu = MESSAGES.find(([re]) => re.test(code));
    return connu ? connu[1] : `réponse d'erreur « ${code.slice(0, 160)} ».`;
}

export function creerClient({ cle, secret, pause = PAUSE_MS, chercher = fetch }) {
    let dernier = 0;
    return async function appeler(methode, params) {
        const attente = dernier + pause - Date.now();
        if (attente > 0) await new Promise(r => setTimeout(r, attente));
        dernier = Date.now();
        const communs = { app_key: cle, timestamp: String(Date.now()), sign_method: 'sha256', v: '2.0', format: 'json', simplify: 'true', method: methode };
        const propres = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)]));
        communs.sign = signer({ ...communs, ...propres }, secret);
        const r = await chercher(`${ADRESSE}?${new URLSearchParams(communs)}`, {
            method: 'POST', body: new URLSearchParams(propres), signal: AbortSignal.timeout(20000),
            headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }
        });
        if (!r.ok) throw new ErreurApi(`le serveur AliExpress répond ${r.status}.`);
        const json = await r.json();
        const erreur = erreurApi(json);
        if (erreur) throw new ErreurApi(erreur);
        return json;
    };
}

/* ---------- Lecture des réponses ---------- */

// L'API range parfois une liste dans un objet : { liste: { nom_technique: [...] } }.
const liste = x => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x).find(Array.isArray) || [] : []);

// Cherche un champ dans les enveloppes de la réponse, sans dépendre de leur nombre.
function trouver(objet, champ, niveau = 0) {
    if (!objet || typeof objet !== 'object' || Array.isArray(objet) || niveau > 5) return undefined;
    if (objet[champ] !== undefined) return objet[champ];
    for (const v of Object.values(objet)) { const r = trouver(v, champ, niveau + 1); if (r !== undefined) return r; }
    return undefined;
}

export const marqueDuTitre = titre => TOUTES_MARQUES.find(m => new RegExp(`(?<![a-z0-9])${m}(?![a-z0-9])`, 'i').test(titre)) || '';

/** RAM ou SSD interne neuf pour PC, d'une marque connue ? Réponse : catégorie et réglages communs, ou null. */
export function lireTitre(titre) {
    const t = simple(titre);
    const marque = marqueDuTitre(titre);
    if (!marque || /\b(?:used|refurbished|occasion|reconditionnee?s?|second hand)\b/.test(t)) return null;
    const ssd = /\bssd\b|\bnvme\b|solid state/.test(t);
    const ram = /\bddr[345]\b|\bu?dimm\b|\bsodimm\b/.test(t);
    if (ssd === ram) return null; // ni l'un ni l'autre, ou un lot des deux
    if (ssd) {
        if (/\b(?:externe?s?|external|portable|usb|boitier|enclosure|case|adaptateur|adapter|msata)\b/.test(t)) return null;
        const nvme = /\bnvme\b|\bpcie\b/.test(t);
        const sata = /\bsata\b|sata ?(?:3|iii)\b/.test(t);
        return nvme === sata ? null : { marque, categorie: 'storage', interface: nvme ? 'NVMe' : 'SATA' };
    }
    if (/\b(?:ecc|reg|rdimm|lrdimm|serveur|server)\b/.test(t)) return null;
    const portable = /so-?dimm|laptop|notebook|ordinateurs? portables?/.test(t);
    const bureau = /\budimm\b|desktop|bureau/.test(t);
    if (portable && bureau) return null;
    const types = [...new Set(t.match(/\bddr[345]\b/g) || [])];
    return { marque, categorie: 'ram', format: portable ? 'SODIMM' : 'DIMM', type: types.length === 1 ? types[0].toUpperCase() : '' };
}

/** Choix d'une variante, sans le pays d'envoi : « 3200MHz 8GBx2 », « Noir 1TB »… */
export function libelleSku(sku) {
    let brut = sku.sku_properties;
    if (typeof brut === 'string' && /^\s*[[{]/.test(brut)) { try { brut = JSON.parse(brut); } catch { /* texte simple */ } }
    let choix = [];
    if (typeof brut === 'string') {
        choix = brut.split(/[;|]|,(?=[^,:]+:)/).map(m => { const i = m.indexOf(':'); return i < 0 ? ['', m] : [m.slice(0, i), m.slice(i + 1)]; });
    } else if (liste(brut).length) {
        choix = liste(brut).map(p => (typeof p === 'string' ? ['', p] : [
            p.sku_property_name || p.property_name || p.name || '',
            p.property_value_definition_name || p.sku_property_value || p.property_value || p.value || '']));
    } else if (brut && typeof brut === 'object') choix = Object.entries(brut).filter(([, v]) => typeof v !== 'object');
    if (!choix.some(([, v]) => String(v).trim())) choix = [['', sku.color], ['', sku.size]];
    const valeurs = choix.filter(([nom, v]) => v && !/ship|exp[ée]di|envoi/i.test(nom)).map(([, v]) => String(v).replace(/\s+/g, ' ').trim());
    return [...new Set(valeurs)].filter(Boolean).join(' ').slice(0, 80);
}

/**
 * Transforme la réponse « détail des variantes » en annonces du site (une par type DDR4 ou DDR5).
 * Réponse : { annonces, ecartees: [{ libelle, raison }] }.
 */
export function lireDetail(reponse, produit, maintenant = Date.now()) {
    const info = trouver(reponse, 'ae_item_info') || {};
    const skus = liste(trouver(reponse, 'ae_item_sku_info'));
    const titre = String(info.title || info.en_title || produit.titre || '');
    const base = lireTitre(titre);
    if (!base) return { annonces: [], ecartees: [{ libelle: titre.slice(0, 80), raison: 'annonce non reconnue' }] };
    if (info.condition && !/new|neuf/i.test(info.condition)) return { annonces: [], ecartees: [{ libelle: titre.slice(0, 80), raison: 'pas neuf' }] };

    const ecartees = [];
    const groupes = new Map();
    for (const sku of skus) {
        // Une annonce sans choix n'a pas de libellé : le titre suffit seulement s'il est sans ambiguïté.
        const libelle = libelleSku(sku) || (skus.length === 1 ? titre.slice(0, 80) : '');
        const rejeter = raison => ecartees.push({ libelle: libelle || '(sans nom)', raison });
        const prix = nombre(sku.sale_price_with_tax);
        if (sku.currency !== 'EUR' || !(prix > 0)) { rejeter('pas de prix TTC en euros'); continue; }
        const lu = lireLibelle(base.categorie, libelle, titre);
        if (!lu.capaciteGo || (base.categorie === 'ram' && (!lu.barrettes || !lu.frequence))) { rejeter('libellé pas assez clair'); continue; }
        const types = [...new Set(simple(libelle).match(/\bddr[345]\b/g) || [])];
        const type = types.length === 1 ? types[0].toUpperCase() : types.length ? '' : base.type;
        if (base.categorie === 'ram' && !['DDR4', 'DDR5'].includes(type)) { rejeter('type DDR non précisé'); continue; }
        if (!prixPlausible(base.categorie, prix, lu.capaciteGo)) { rejeter('prix suspect'); continue; }
        const port = nombre(sku.shipping_fees);
        const variante = { libelle, ...lu, prix, prixLe: new Date(maintenant).toISOString(), ...(port != null && port >= 0 ? { port } : {}) };
        const cle = base.categorie === 'ram' ? type : 'ssd';
        if (!groupes.has(cle)) groupes.set(cle, new Map());
        // Même variante envoyée de deux pays : on garde la moins chère, port compris.
        const deja = groupes.get(cle).get(cleLibelle(libelle));
        if (!deja || prix + (port || 0) < deja.prix + (deja.port || 0)) groupes.get(cle).set(cleLibelle(libelle), variante);
    }

    const court = nomCourt(titre);
    const nom = !court ? base.marque : new RegExp(base.marque, 'i').test(court) ? court : `${base.marque} ${court}`;
    const annonces = [];
    for (const [cle, variantes] of groupes) {
        const { annonce, erreur } = nettoyerAnnonce({
            id: `api-${produit.id}-${cle}`, nom, titre, url: `https://fr.aliexpress.com/item/${produit.id}.html`, categorie: base.categorie,
            ...(base.categorie === 'ram' ? { type: cle, format: base.format } : { interface: base.interface }),
            variantes: [...variantes.values()].slice(0, MAX_VARIANTES)
        }, maintenant);
        if (annonce) annonces.push(annonce);
        else ecartees.push({ libelle: titre.slice(0, 80), raison: erreur });
    }
    return { annonces, ecartees };
}

/* ---------- Collecte ---------- */

const RECHERCHE = 'aliexpress.affiliate.product.query';
const DETAIL = 'aliexpress.affiliate.product.sku.detail.get';
const REGION = { ship_to_country: 'FR', target_currency: 'EUR', target_language: 'FR' };
const produitDe = annonce => (String(annonce.url).match(/\/item\/(\d+)/) || [])[1] || '';

const rechercher = async (appeler, mots, suivi) => liste(trouver(await appeler(RECHERCHE, { ...REGION, keywords: mots, page_no: 1, page_size: 50, tracking_id: suivi }), 'products'))
    .map(p => ({ id: String(p.product_id || ''), titre: String(p.product_title || '') }))
    .filter(p => /^\d{8,20}$/.test(p.id));
const detailler = (appeler, id) => appeler(DETAIL, { ...REGION, product_id: id, need_deliver_info: 'Yes' });

/** Lit les annonces et met à jour les anciennes. Réponse : { annonces, bilan }. Une panne garde ce qui était déjà connu. */
export async function collecter({ appeler, suivi = '', anciennes = [], recherches = RECHERCHES, max = 60, maintenant = Date.now, dire = () => {} }) {
    const bilan = { recherches: 0, lues: 0, variantes: 0, ecartees: {}, arret: '' };
    const connues = new Map();
    for (const a of anciennes) { const id = produitDe(a); if (id) connues.set(id, [...(connues.get(id) || []), a]); }
    const nouvelles = new Map();
    let echecs = 0;
    // Une erreur de clé, de droit ou de quota arrête tout : insister ne sert à rien. Une panne réseau isolée est passée.
    const essayer = async action => {
        try { const r = await action(); echecs = 0; return r; } catch (error) {
            if (error instanceof ErreurApi || ++echecs >= 3) bilan.arret = error.message;
            return null;
        }
    };

    for (const mots of recherches) {
        if (bilan.arret) break;
        const trouves = await essayer(() => rechercher(appeler, mots, suivi));
        if (!trouves) continue;
        bilan.recherches++;
        for (const p of trouves) if (!connues.has(p.id) && lireTitre(p.titre)) nouvelles.set(p.id, p);
        dire(`${mots} : ${trouves.length} annonces`);
    }

    // Les nouvelles d'abord, puis les plus anciennes lectures.
    const age = id => Math.min(...connues.get(id).map(a => Date.parse(a.luLe) || 0));
    const file = [...nouvelles.values(), ...[...connues.keys()].sort((a, b) => age(a) - age(b)).map(id => ({ id, titre: connues.get(id)[0].titre }))];
    for (const produit of file.slice(0, max)) {
        if (bilan.arret) break;
        const reponse = await essayer(() => detailler(appeler, produit.id));
        if (!reponse) continue;
        bilan.lues++;
        const t = maintenant();
        const { annonces, ecartees } = lireDetail(reponse, produit, t);
        for (const e of ecartees) bilan.ecartees[e.raison] = (bilan.ecartees[e.raison] || 0) + 1;
        if (annonces.length) connues.set(produit.id, annonces.map(a => ({ ...a, luLe: new Date(t).toISOString() })));
        else if (connues.has(produit.id)) {
            const restantes = connues.get(produit.id).map(a => ({ ...a, absences: (a.absences || 0) + 1, luLe: new Date(t).toISOString() })).filter(a => a.absences < ABSENCES_MAX);
            if (restantes.length) connues.set(produit.id, restantes); else connues.delete(produit.id);
        }
    }
    const annonces = [...connues.values()].flat();
    bilan.variantes = annonces.reduce((n, a) => n + a.variantes.length, 0);
    return { annonces, bilan };
}

async function lireEnv() {
    const fichier = path.join(ROOT, '.env');
    const env = {};
    if (existsSync(fichier)) for (const ligne of (await readFile(fichier, 'utf8')).split(/\r?\n/)) {
        const m = ligne.match(/^\s*(ALIEXPRESS_\w+)\s*=\s*(.*?)\s*$/);
        if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
    return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([k, v]) => /^ALIEXPRESS_/.test(k) && v)) };
}

async function principal() {
    const env = await lireEnv();
    if (!env.ALIEXPRESS_APP_KEY || !env.ALIEXPRESS_APP_SECRET) {
        console.log('Pas de clé AliExpress dans .env : aucun appel fait, rien n\'est changé.\nLa clé est gratuite. Étapes : section « 6 octies » de PASSATION-CLAUDE.md.');
        return;
    }
    const appeler = creerClient({ cle: env.ALIEXPRESS_APP_KEY, secret: env.ALIEXPRESS_APP_SECRET });
    const suivi = env.ALIEXPRESS_TRACKING_ID || '';

    if (process.argv.includes('--essai')) {
        const produits = await rechercher(appeler, RECHERCHES[0], suivi);
        console.log(`Recherche « ${RECHERCHES[0]} » : ${produits.length} annonces.`);
        const produit = produits.find(p => lireTitre(p.titre));
        if (!produit) return console.log('Aucune annonce reconnue. Titres reçus :\n' + produits.slice(0, 10).map(p => p.titre).join('\n'));
        const reponse = await detailler(appeler, produit.id);
        console.log(JSON.stringify(reponse, null, 2).slice(0, 6000));
        console.log('\nCe que le site en ferait :\n' + JSON.stringify(lireDetail(reponse, produit), null, 2));
        return;
    }

    const fichier = path.join(ROOT, 'public', 'data', FICHIER_VARIANTES_API);
    const avant = existsSync(fichier) ? JSON.parse(await readFile(fichier, 'utf8')) : { annonces: [] };
    if (!Array.isArray(avant.annonces)) throw new Error('fichier des variantes illisible, rien n\'est changé.');
    const max = Number((process.argv.find(a => a.startsWith('--max=')) || '').slice(6)) || 60;
    const { annonces, bilan } = await collecter({ appeler, suivi, anciennes: avant.annonces, max, dire: t => console.log(t) });
    if (bilan.lues) {
        const texte = JSON.stringify({ note: NOTE, updatedAt: new Date().toISOString(), annonces }, null, 2) + '\n';
        await ecrire(fichier, texte);
        const miroir = path.join(ROOT, 'dist', 'data');
        if (existsSync(miroir)) await writeFile(path.join(miroir, FICHIER_VARIANTES_API), texte, 'utf8').catch(() => {});
    }
    console.log(`${bilan.lues} annonces lues, ${bilan.variantes} variantes au catalogue.`);
    for (const [raison, n] of Object.entries(bilan.ecartees)) console.log(`  écarté, ${raison} : ${n}`);
    if (bilan.arret) { console.log('Arrêt : ' + bilan.arret); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    principal().catch(error => { console.log('Arrêt : ' + error.message); process.exitCode = 1; });
}
