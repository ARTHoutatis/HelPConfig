#!/usr/bin/env node
/**
 * HelPConfig - Relevé automatique des prix, des images et de l'historique
 *
 * Sans aucune clé : interroge les pages de recherche des boutiques d'informatique
 * et européennes accessibles publiquement (LDLC, Materiel.net, Rue du Commerce,
 * Cybertek, Infomax, Compumsa, Grosbill, 1FODiscount, Caseking, Alternate, Reichelt)
 * et garde uniquement les vendeurs directs
 * (pas de marketplace ni de vendeur tiers inconnu).
 * Avec des clés eBay (facultatif, fichier .env) : ajoute aussi les offres eBay.fr.
 *
 * Ce que fait le script :
 *   1. Cherche chaque composant de public/data/components.json chez les boutiques.
 *   2. Garde l'annonce dont le titre correspond exactement au modèle (mêmes mots,
 *      mêmes chiffres, pas de variante Ti / XT / X3D / Wi-Fi... en trop).
 *   3. Écrit les offres dans public/data/offers.json (prix, marchand, lien, stock).
 *   4. Ajoute un point dans public/data/price-history.json (historique du prix).
 *   5. Télécharge une photo du produit dans public/imgs/products/ si le composant
 *      n'en a pas encore.
 *   6. Met à jour le prix de référence dans public/data/components.json.
 *
 * Usage :
 *   node scripts/update-prices.mjs                  (un passage complet)
 *   node scripts/update-prices.mjs --only=id1,id2   (seulement certains ids)
 *   node scripts/update-prices.mjs --dry            (affiche sans rien écrire)
 *   node scripts/update-prices.mjs --no-images      (sans télécharger d'images)
 *   node scripts/update-prices.mjs --watch          (rafraîchit toutes les X minutes)
 *   node scripts/update-prices.mjs --discover-only  (teste la veille et la découverte automatique sans rien écrire)
 *   node scripts/update-prices.mjs --add-new        (découverte puis relevé des nouveaux composants seulement)
 *   node scripts/update-prices.mjs --no-discover    (sans découverte automatique)
 *   node scripts/update-prices.mjs --grow           (croissance du catalogue seule ; options --grow-seconds=240, --grow-max=25)
 *   node scripts/update-prices.mjs --no-grow        (sans croissance du catalogue en mode direct)
 *
 * Ajout automatique :
 *   - Veille (scripts/catalog-watch.json) : modèles récents ou remplaçants testés
 *     chez les boutiques à chaque relevé complet ; ajoutés s'ils sont trouvés en stock.
 *   - Découverte : recherches génériques dans toutes les catégories (RAM, SSD, CPU,
 *     GPU, cartes mères, alimentations, boîtiers, ventirads et watercoolings AIO) chez
 *     les boutiques ; les modèles inconnus sont déduits des titres (et de tables de
 *     caractéristiques pour les boîtiers et refroidissements) puis ajoutés.
 *   - Croissance continue (mode direct et --grow) : à chaque passage, quelques recherches
 *     tournantes sur les modèles encore absents du catalogue (cartes graphiques, RAM,
 *     SSD, CPU, cartes mères, alimentations, boîtiers, refroidissement) ; tout modèle
 *     réellement en stock chez une boutique est ajouté avec prix, photo et offres.
 *     Les modèles valeur AliExpress (dont les cartes SOYO) sont testés de la même façon,
 *     uniquement si la fiche produit confirme le stock.
 *   - Un composant ajouté automatiquement est retiré s'il reste sans offre en stock.
 */

import { readFile, writeFile, rename, mkdir, rm } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXTRA_RETAILERS, variantInfoOk, parseAmazonForeignOffer, parsePcComponentesOffer } from './retailers-extra.mjs';
import { lire, lirePage, boutiqueCoupee } from './politesse.mjs';
import { buildBulkJobs, fetchBulkJob } from './bulk-catalog.mjs';
import { discoverJsonLdStep } from './discover-components.mjs';
import { classifySeller, offerIsExcluded, textIsNotNew } from '../src/pages/offer-logic.js';
import { creerControlePrix, offresSuspectes } from './prix-suspects.mjs';
import { separerDdr } from './carte-ddr.mjs';
import { separerCouleurs } from './boitier-couleurs.mjs';
import { barrettesLues, barrettesOffre, corrigerBarrettes } from './ram-barrettes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'public', 'data', 'components.json');
const OFFERS_PATH = path.join(ROOT, 'public', 'data', 'offers.json');
const HISTORY_PATH = path.join(ROOT, 'public', 'data', 'price-history.json');
const STATS_PATH = path.join(ROOT, 'public', 'data', 'stats.json');
const HEALTH_PATH = path.join(ROOT, 'public', 'data', 'health.json');
const IMG_DIR = path.join(ROOT, 'public', 'imgs', 'products');
const ENV_PATH = path.join(ROOT, '.env');
const ALI_VALUE_PATH = path.join(__dirname, 'aliexpress-value.json');
const MARKET_PATH = path.join(__dirname, 'market-targets.json');
const PROMOS_PATH = path.join(ROOT, 'public', 'data', 'promo-codes.json');
const BULK_STATE_PATH = path.join(__dirname, 'bulk-state.json');
const BULK_TARGET = 10000;
// Alternate.de limite fortement le débit (HTTP 429) : cadence lente et pause longue après un refus.
let altBlockedUntil = 0;

/* ---------- Frais de port et codes promo ajoutés automatiquement à chaque offre ---------- */
// Port publié par la boutique quand il existe ; sinon estimation à 8,90 €, marquée shippingEstimated.
const SHIPPING_ESTIMATE = 8.9;
function todayIsoLocal() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
let promoCache = { at: 0, codes: [] };
function promoCodesActive() {
    if (Date.now() - promoCache.at < 60000) return promoCache.codes;
    try {
        const parsed = JSON.parse(readFileSync(PROMOS_PATH, 'utf8'));
        promoCache = { at: Date.now(), codes: Array.isArray(parsed.codes) ? parsed.codes : [] };
    } catch { promoCache = { at: Date.now(), codes: [] }; }
    return promoCache.codes;
}
// Complète une offre : port (réel ou estimé) et codes promo valides du marchand (promo-codes.json).
function attachOfferExtras(offer, codes) {
    if (!offer || typeof offer !== 'object') return offer;
    const ship = offer.shipping == null || offer.shipping === '' ? null : Number(offer.shipping);
    if (ship == null || !Number.isFinite(ship) || ship < 0) {
        offer.shipping = SHIPPING_ESTIMATE;
        offer.shippingEstimated = true;
    } else {
        offer.shipping = round2(ship);
        if (!offer.shippingEstimated) delete offer.shippingEstimated;
    }
    const today = todayIsoLocal();
    const list = (codes || promoCodesActive())
        .filter(p => p && p.code && p.merchant === offer.merchant && (!p.expires || String(p.expires) >= today))
        .map(p => String(p.code));
    if (list.length) offer.promos = [...new Set(list)];
    else delete offer.promos;
    return offer;
}

const argv = process.argv.slice(2);
const argValue = name => {
    const prefix = `--${name}=`;
    const found = argv.find(a => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : null;
};
const WATCH = argv.includes('--watch');
const DRY = argv.includes('--dry');
const NO_IMAGES = argv.includes('--no-images');
const EXPLAIN = argv.includes('--explain');
const ONLY = argValue('only') ? new Set(argValue('only').split(',').map(s => s.trim()).filter(Boolean)) : null;
const SHOPS = argValue('shops') ? new Set(argValue('shops').split(',').map(s => s.trim()).filter(Boolean)) : null;
const PARTIAL = !!SHOPS;
const DELAY_MS = Math.max(0, Number(argValue('delay') ?? 550));
const WATCH_PATH = path.join(__dirname, 'catalog-watch.json');
const DISCOVER_ONLY = argv.includes('--discover-only');
const ADD_NEW = argv.includes('--add-new');
const NO_WATCH = argv.includes('--no-watch');
const NO_DISCOVER = argv.includes('--no-discover');
const NO_GROW = argv.includes('--no-grow');
const NO_BULK = argv.includes('--no-bulk');
const NO_JSONLD = argv.includes('--no-jsonld');
const JSONLD_MS = Math.max(0, Number(argValue('jsonld-ms') ?? 60000));
const GROW_ONLY = argv.includes('--grow');
const GROW_SECONDS = Math.max(30, Number(argValue('grow-seconds') ?? 240));
const GROW_MAX = Math.max(1, Number(argValue('grow-max') ?? 25));
const LIVE = argv.includes('--live');
const LIVE_INTERVAL_S = Math.max(15, Number(argValue('live-interval') ?? 45));
const LIVE_GAP_MS = Math.max(200, Number(argValue('live-gap') ?? 800));

/* ============================================================
   Utilitaires
   ============================================================ */

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function loadEnvFile() {
    let content;
    try {
        content = await readFile(ENV_PATH, 'utf8');
    } catch {
        return;
    }
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq === -1) continue;
        const key = line.slice(0, eq).trim();
        let value = line.slice(eq + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        if (key && process.env[key] === undefined) process.env[key] = value;
    }
}

function decodeEntities(text) {
    return String(text)
        .replace(/&nbsp;|&#160;|\u00a0/g, ' ')
        .replace(/&euro;/g, '€')
        .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_, n) => {
            const code = Number(n);
            return Number.isFinite(code) ? String.fromCharCode(code) : '';
        })
        .replace(/&amp;/g, '&');
}

function stripTags(html) {
    return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function absUrl(base, href) {
    if (!href) return '';
    try {
        return new URL(decodeEntities(href), base).toString();
    } catch {
        return href;
    }
}

function parseNumber(text) {
    let t = stripTags(text).replace(/€/g, ' ').replace(/[^\d.,\s]/g, '').trim();
    if (!t) return null;
    t = t.replace(/\s+/g, '');
    if (/,\d{2}$/.test(t)) t = t.replace(',', '.');
    else if (/^\d+,\d$/.test(t)) t = t.replace(',', '.') + '0';
    else t = t.replace(',', '');
    const n = parseFloat(t);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// Prix LDLC / Materiel.net : "1&nbsp;749€<sup>95</sup>" ou "159€<sup>92</sup>"
function parsePriceHtml(html) {
    const centsMatch = String(html).match(/<sup>\s*(\d{1,2})\s*<\/sup>/);
    const cents = centsMatch ? centsMatch[1].padStart(2, '0') : '00';
    const whole = stripTags(String(html).replace(/<sup>[\s\S]*?<\/sup>/g, ' ')).replace(/[^\d]/g, '');
    if (!whole) return null;
    return Math.round((Number(whole) + Number(cents) / 100) * 100) / 100;
}

// Lecture polie (robots.txt, pause, arrêt au premier refus) : voir politesse.mjs.
async function fetchText(url) {
    const page = await lire(url);
    if (!page.ok) throw new Error('HTTP ' + page.status);
    return { html: page.text, url: page.url };
}

/* ============================================================
   Correspondance produit <-> annonce
   ============================================================ */

const STOPWORDS = new Set([
    'amd', 'intel', 'nvidia', 'geforce', 'radeon', 'processor', 'processeur', 'core', 'ryzen',
    'edition', '80', 'bronze', 'gold', 'silver', 'platinum', 'titanium', 'white'
]);
const FORBIDDEN_EXTRA = new Set([
    'ti', 'super', 'xt', 'xtx', 'x3d', 'wifi', 'max', 'ii', 'v2', 'co', 'pcie5', 'xl',
    'rgb', 'argb', 'rvb', 'white', 'black', 'digital', 'numerique', 'zero', 'plus', 'g2', 'g3', 'gt', 'ge', 'v1', 's', 'flow'
]);
const BANNED_RE = /\b(ventilateur de carte|ventilateur pour carte|ventilateur gpu|ventilateur de gpu|ventilateur pour gpu|gpu fan|vga fan|fan replacement|remplacement de ventilateur|remplacement ventilateur|ventilateur de remplacement|rechange ventilateur|dissipateur seul|pc gamer|pc gaming|gaming pc|convient|ordinateur|unite centrale|pc fixe|pc bureau|portable|smartphone|tablette|reconditionne|refurbished|occasion|waterblock|riser|adaptateur|cable|souris|clavier|casque|support|pack|ecran|moniteur|tray|oem|bulk|staubfilter|filter|filtre|zubehor|ersatzteil|halterung|kabel|bracket|becherhalter|sleeve|plateau|defectueux|deflecteur|outillage|autocollant|sticker|etui|housse|coque|piece detachee|pieces detachees|plaque arriere|plaque de protection|kit de fixation|kit de visserie|vis de fixation|compatible|compatibles|tpm|antenne|antennas?|nappe|pate thermique|thermal paste|thermal pad|socle|ventouse|aimant)\b|\b(fertig pc|komplett pc|komplettsystem|b ware|sans refroidisseur|sans ventirad|sans ventilateur|refroidisseur non inclus|without cooler|no cooler|sans boite|boite vide|empty box|pour pieces)\b/;

// Pour les SSD et cartes graphiques, « pour PC Gamer », « ordinateur portable »… décrivent la compatibilité, pas un autre produit
const BANNED_RE_STORAGE = new RegExp(BANNED_RE.source
    .replace('pc gamer|pc gaming|gaming pc|', '')
    .replace('ordinateur|unite centrale|pc fixe|pc bureau|portable|smartphone|tablette|', '')
    .replace('compatible|compatibles|', ''));

function normalize(text) {
    let t = stripTags(text).toLowerCase();
    t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    t = t.replace(/\([^)]*\)/g, ' ');
    t = t.replace(/western\s+digital/g, 'wd');
    t = t.replace(/g\.?\s*skill/g, 'gskill');
    t = t.replace(/\bwi[\s-]?fi\b/g, 'wifi');
    // Références collées : « RTX5060Ti », « RX7600XT », « Ryzen5 » → jetons séparés
    t = t.replace(/\b(rtx|gtx|rx)\s*(\d{3,4})\s*(ti|super|xtx|xt|gre)?\b/g, (m, p, n, s) => `${p} ${n}${s ? ' ' + s : ''}`);
    t = t.replace(/\bryzen\s*([3579])\b/g, 'ryzen $1');
    // Débits (6 GB/s, 7 300 Mo/s) : à traiter avant les capacités (Go) et sans jeton « s » isolé
    t = t.replace(/(\d+)\s*(?:go|gb|mo|mb)\s*\/\s*s\b/g, '$1 mbs');
    t = t.replace(/(\d+)\s*(?:go|gb)\b/g, '$1 go');
    t = t.replace(/(\d+)\s*(?:tb|to)\b/g, '$1 to');
    t = t.replace(/(\d+)\s*g\b/g, '$1 go');
    t = t.replace(/(\d+)\s*t\b/g, '$1 to');
    t = t.replace(/(\d+)\s*watt(?:s)?\b/g, '$1 w');
    t = t.replace(/(\d+)\s*w\b/g, '$1 w');
    t = t.replace(/(\d+)\s*mt\s*\/\s*s\b/g, '$1 mhz');
    t = t.replace(/(\d+)\s*mhz\b/g, '$1 mhz');
    t = t.replace(/\bmt\/s\b|\bmts\b/g, 'mhz');
    t = t.replace(/\bd4\b/g, 'ddr4');
    t = t.replace(/\bd5\b/g, 'ddr5');
    // Kit mémoire « 2 x 16 » et « 2x16 » donnent le même jeton 2x16
    // On ne fusionne pas un nom de modele suivi d'un nombre : « SN850X 2 To » et « Ventus 3X 24 Go » restent separes.
    t = t.replace(/(\d)x(\d)/g, '$1x$2');
    t = t.replace(/(\d)\s+[×x]\s+(\d)/g, '$1x$2');
    t = t.replace(/×(\d)/g, 'x$1');
    t = t.replace(/[^a-z0-9]+/g, ' ').trim();
    return t;
}

function searchQuery(product) {
    // Le « / » de « RS/D4 » casse les URL de recherche de certaines boutiques ;
    // les précisions entre parenthèses (ex. « (NVMe PCIe 4.0) ») réduisent trop les résultats
    return product.name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/[\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function matchScore(product, titreLu) {
    const title = product.category === 'cpu' ? titreProcesseur(titreLu) : titreLu;
    // Lots « produit + autre produit » (ex. boîtier + alimentation) : ce n'est pas le prix du produit seul
    if (/\s\+\s/.test(String(title))) return null;
    if (textIsNotNew(title)) return null; // neuf seulement
    const normTitle = normalize(title);
    if (!normTitle || (product.category === 'storage' ? BANNED_RE_STORAGE : BANNED_RE).test(normTitle)) return null;
    // SSD avec dissipateur : c'est une autre version du produit
    if (product.category === 'storage' && /\b(dissipateur|radiateur|heatsink)\b/.test(normTitle)) return null;
    // CPU / GPU : écarter les kits d'évolution (processeur + carte mère) et bundles
    if ((product.category === 'cpu' || product.category === 'gpu') && /\b(kit|bundle)\b|carte mere|motherboard/.test(normTitle)) return null;
    const candTokens = normTitle.split(' ').filter(Boolean);
    const candSet = new Set(candTokens);
    const required = normalize(product.name).split(' ').filter(t => t && !STOPWORDS.has(t));
    if (!required.length) return null;
    for (const token of required) {
        if (!candSet.has(token)) return null;
    }
    for (const token of candTokens) {
        if (FORBIDDEN_EXTRA.has(token) && !required.includes(token)) return null;
    }
    // Génération mémoire (DDR4 / DDR5) : refuser une variante contraire aux specs du produit
    const productRam = [product.ramType, ...(Array.isArray(product.ramTypes) ? product.ramTypes : [])]
        .filter(Boolean).map(t => String(t).toUpperCase());
    if (productRam.length) {
        for (const mem of ['ddr4', 'ddr5']) {
            if (candSet.has(mem) && !required.includes(mem) && !productRam.includes(mem.toUpperCase())) return null;
        }
    }
    // Variante de modèle collée au chiffre : 5600X / 5600G quand le produit est un 5600
    for (const token of candTokens) {
        const m = token.match(/^(\d{3,4})([a-z]+)$/);
        if (m && required.includes(m[1]) && !required.includes(token)) return null;
    }
    // CPU : « 5600G » est normalisé en « 5600 go » par la conversion des capacités
    if (product.category === 'cpu') {
        for (let i = 0; i < candTokens.length - 1; i++) {
            if (candTokens[i + 1] === 'go' && required.includes(candTokens[i]) && /^\d{3,4}$/.test(candTokens[i])) return null;
        }
    }

    // Capacités (Go / To) : refuser une autre capacité que celle du produit (8 Go / 32 Go pour un 16 Go)
    const requiredCaps = [];
    for (let i = 0; i < required.length - 1; i++) {
        if ((required[i + 1] === 'go' || required[i + 1] === 'to') && /^\d+$/.test(required[i])) {
            requiredCaps.push({ n: Number(required[i]), unit: required[i + 1] });
        }
    }
    const capOk = (n, unit) => requiredCaps.some(c => c.unit === unit && c.n === n)
        || (unit === 'go' && requiredCaps.some(c => c.unit === 'to' && c.n * 1000 === n))
        || (unit === 'to' && requiredCaps.some(c => c.unit === 'go' && n * 1000 === c.n));
    if (requiredCaps.length) {
        // Un kit « 2 x 8 Go » contient aussi « 8 Go » : on accepte la capacité par barrette s'il correspond au kit.
        const allowedCaps = [...requiredCaps];
        if (product.category === 'ram' && Number(product.modules) >= 2 && Number(product.capacityGo) > 0) {
            const per = Math.round(Number(product.capacityGo) / Number(product.modules));
            const cfgRe = /(?:^|\s)(\d)\s*x\s*(\d{1,2})(?:\s|$)/;
            const cfgMatch = normTitle.match(cfgRe);
            const cfgToken = candTokens.find(t => {
                const m = t.match(/^(\d)x(\d{1,2})$/);
                return m && Number(m[1]) === Number(product.modules) && Number(m[2]) === per;
            });
            const cfgSeq = required.length && cfgMatch && Number(cfgMatch[1]) === Number(product.modules) && Number(cfgMatch[2]) === per;
            if (cfgToken || cfgSeq) allowedCaps.push({ n: per, unit: 'go' });
        }
        for (let i = 0; i < candTokens.length - 1; i++) {
            if (/^\d+$/.test(candTokens[i]) && (candTokens[i + 1] === 'go' || candTokens[i + 1] === 'to')) {
                const n = Number(candTokens[i]);
                if (!allowedCaps.some(c => c.unit === candTokens[i + 1] && c.n === n) && !capOk(n, candTokens[i + 1])) return null;
            }
        }
    }

    // RAM : refuser une barrette seule quand le produit est un kit (2×8, 2×16…)
    if (product.category === 'ram' && Number(product.modules) >= 2) {
        const per = Math.round(Number(product.capacityGo) / Number(product.modules));
        if (/\b(module simple|single module|sans kit)\b/.test(normTitle)) return null;
        const cfgChecks = [];
        for (const token of candTokens) {
            const m = token.match(/^(\d)x(\d{1,2})$/);
            if (m) cfgChecks.push([Number(m[1]), Number(m[2])]);
        }
        const seq = normTitle.match(/(?:^|\s)(\d)\s*x\s*(\d{1,2})(?=\s|$)/g) || [];
        for (const s of seq) {
            const m = s.trim().match(/^(\d)\s*x\s*(\d{1,2})$/);
            if (m) cfgChecks.push([Number(m[1]), Number(m[2])]);
        }
        for (const [n, m] of cfgChecks) {
            if (n !== Number(product.modules) || m !== per) return null;
        }
    }

    // Et l'inverse : refuser un kit quand le produit est une barrette seule confirmée.
    if (product.category === 'ram' && Number(product.modules) === 1 && barrettesLues(title, product.capacityGo) >= 2) return null;

    // Score = nombre de mots en trop (0 = titre quasi identique)
    return candTokens.filter(t => !required.includes(t) && !STOPWORDS.has(t)).length;
}

/* ============================================================
   Veille catalogue et découverte de nouveaux composants
   ============================================================ */

async function loadWatchlist() {
    try {
        const raw = JSON.parse(await readFile(WATCH_PATH, 'utf8'));
        const items = Array.isArray(raw) ? raw : (Array.isArray(raw.items) ? raw.items : []);
        return items.filter(it => it && it.id && it.category && it.name);
    } catch {
        return [];
    }
}

function slugify(text) {
    return String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function isAliexpress(retailer) {
    return /aliexpress/i.test(retailer.name);
}

/* ============================================================
   AliExpress : RAM DDR4, SSD, CPU et cartes graphiques (dont SOYO)
   ------------------------------------------------------------
   Les fiches AliExpress regroupent souvent plusieurs variantes
   (8 Go / 16 Go, 1 To / 2 To…) et le prix de la carte est celui de
   la variante la moins chère. Une annonce n'est retenue que si :
   - son titre ne décrit qu'une seule variante (prix de la carte sûr),
   - ou la fiche produit (API pdp) donne le prix de la variante exacte.
   Les CPU sont acceptés en version tray / sans ventirad (processeur seul).
   Pour les cartes graphiques, le modèle exact, la mémoire vidéo (VRAM) et
   l'absence de suffixe en trop (Ti, Super, XT) sont contrôlés.
   Stock : la carte de recherche ne le donne pas ; il n'est confirmé que par
   la fiche produit (annonce ou variante). Un modèle « marque valeur » (dont
   les cartes SOYO) n'est ajouté que si son stock est confirmé par la fiche.
   ============================================================ */

const ALI_RAM_SPEEDS = new Set([2133, 2400, 2666, 2800, 3000, 3200, 3600, 3733, 3800, 4000, 4266, 4400, 4600, 4800, 5000, 5200, 5600, 5800, 6000, 6200, 6400, 6600, 6800, 7000, 7200, 7600, 7800, 8000]);
const ALI_CAP_VALUES = new Set([2, 3, 4, 6, 8, 10, 11, 12, 16, 20, 24, 32, 48, 64, 96, 120, 128, 240, 250, 256, 480, 500, 512, 1000, 2000, 4000, 8000]);
// Accessoires et pièces qui citent un modèle de carte graphique sans être la carte elle-même
const ALI_GPU_ACCESSORY_RE = /\b(ventilateur|ventilateurs|dissipateur|heatsink|waterblock|bracket|riser|adaptateur|cables?|carte mere|motherboard)\b/;
// Mentions qui disqualifient une annonce AliExpress (état, contrefaçon, échantillon…)
const ALI_BANNED_RE = /\b(es|qs|engineering sample|sample|prototype|fonctionnel|fonctionnelle|fake|faux|fausse|replique|clone|reball|reballed|delid|delidded|tordu|tordus|tordue|tordues|casse|casses|cassee|cassees|hs|seconde main|seconde-main|used|occasion|reconditionne|refurbished|pour pieces|en panne|non teste|non testee|mining|miner|mineur|minage|crypto|cryptomonnaie|hashrate|carte de calcul)\b/;

// Nettoie les formulations propres à AliExpress (compatibilité bureau/jeu, version tray/sans ventirad, kit « 8Gx2 »,
// références collées « RX6500XT » ou « RTX3060 »).
function cleanAliTitle(title) {
    let t = String(title || '');
    // Références collées fréquentes sur AliExpress : « RX6500XT », « RTX3060 », « 6500XT » → « RX 6500 XT », « RTX 3060 », « 6500 XT »
    t = t.replace(/\b(rx|rtx)\s*(\d{3,4})\s*(xtx|xt|gre|ti|super)?\b/gi, (m, p, n, s) => ` ${p.toUpperCase()} ${n}${s ? ' ' + s.toUpperCase() : ''} `);
    t = t.replace(/\b(\d{4})\s*(xtx|xt|gre)\b/gi, (m, n, s) => ` ${n} ${s.toUpperCase()} `);
    // Config kit façon AliExpress : « 8Gx2 », « 8GBX2 », « 8 Go x 2 » → « 2x8 » (format des noms HelPConfig)
    t = t.replace(/(\d{1,2})\s*(?:gb|go|g)\s*[x×*]\s*(\d)\b/gi, ' $2x$1 ');
    t = t.replace(/(\d)\s*[x×*]\s*(\d{1,2})\s*(?:gb|go|g)\b/gi, ' $1x$2 ');
    // Compatibilité bureau ou jeu (« pour ordinateur de bureau », « pour PC de jeu », « d'ordinateur de bureau ») : mention marketing
    t = t.replace(/\bpour\s+(?:ordinateurs?|pc|unit[eé]s?\s+centrales?)\s+(?:de\s+bureau|de\s+jeu(?:x)?|gaming|gamer|fixes?)\b/gi, ' ');
    t = t.replace(/\bd['’]ordinateurs?\s+(?:de\s+bureau|de\s+jeu(?:x)?|fixes?)\b/gi, ' ');
    // CPU vendu sans ventirad ou en tray/OEM : le processeur seul est le même produit (précisé dans la doc)
    t = t.replace(/\b(?:sans|sans\s+aucun)\s+(?:refroidisseur|ventirad|ventilateur|ventilo|fan)\b/gi, ' ');
    t = t.replace(/\b(?:refroidisseur|ventirad|ventilateur)\s+non\s+inclus\b/gi, ' ');
    t = t.replace(/\b(?:without|no)\s+(?:cooler|fan|cooling)\b/gi, ' ');
    t = t.replace(/\bcooler\s+not\s+included\b/gi, ' ');
    t = t.replace(/\b(?:tray|plateau|oem|bulk|sans\s+boite|sans\s+emballage|sans\s+packaging)\b/gi, ' ');
    t = t.replace(/\bcompatibles?\b(?:\s+avec)?/gi, ' ');
    return t.replace(/\s+/g, ' ').trim();
}

// Relève les capacités, configs kit et fréquences citées dans un titre (normalisé)
function aliTitleInfo(title) {
    let t = ' ' + String(title || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/×/g, 'x').replace(/[\/,;]+/g, ' ') + ' ';
    t = t.replace(/(\d{1,2})\s*(?:gb|go|g)\s*[x*]\s*(\d)\b/g, ' $2x$1 ');
    t = t.replace(/(\d)\s*[x*]\s*(\d{1,2})\s*(?:gb|go|g)\b/g, ' $1x$2 ');
    t = t.replace(/(\d{1,3})\s*(?:tb|to|t)\b/g, (m, n) => ` ${Number(n) * 1000} go `);
    t = t.replace(/(\d{1,4})\s*(?:gb|go|g)\b/g, (m, n) => ` ${Number(n)} go `);
    const caps = new Set();
    const kits = new Set();
    const speeds = new Set();
    for (const m of t.matchAll(/(?:^|\s)(\d)x(\d{1,2})(?=$|\s|[),;])/g)) {
        const n = Number(m[1]);
        const p = Number(m[2]);
        if (n >= 1 && n <= 4 && ALI_CAP_VALUES.has(p)) { kits.add(`${n}x${p}`); caps.add(n * p); }
    }
    for (const m of t.matchAll(/(?:^|\s)(\d{1,4})\s*go(?=$|\s|[),;])/g)) {
        const n = Number(m[1]);
        if (ALI_CAP_VALUES.has(n)) caps.add(n);
    }
    for (const m of t.matchAll(/(?:^|\s)(\d{4})\s*(?:mhz|mt\/s)?(?=$|\s|[),;])/g)) {
        const n = Number(m[1]);
        if (ALI_RAM_SPEEDS.has(n)) speeds.add(n);
    }
    return { caps, kits, speeds, text: t };
}

// Mémoire vidéo (Go) d'une carte graphique : champ vramGo sinon « 12 Go » dans le nom
function aliGpuVram(product) {
    if (!product) return 0;
    const explicit = Number(product.vramGo);
    if (explicit > 0) return explicit;
    const m = String(product.name || '').match(/(\d{1,2})\s*(?:Go|GB)\b/i);
    return m ? Number(m[1]) : 0;
}

// Le texte (titre ou libellé de variante) désigne-t-il une seule configuration, celle du produit ?
// contextText (titre de l'annonce) peut fournir la fréquence quand il n'en cite qu'une et que le libellé ne la donne pas.
function aliVariantLabelOk(product, rawText, contextText = '') {
    const raw = String(rawText || '');
    const norm = ' ' + raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') + ' ';
    const info = aliTitleInfo(raw);
    const ctx = contextText ? aliTitleInfo(contextText) : null;
    if (product.category === 'ram') {
        if (/\b(sodimm|so dimm|notebook|portable|laptop|ecc|serveur|server)\b/.test(norm)) return false;
        const cap = Number(product.capacityGo);
        const modules = Math.max(1, Number(product.modules) || 1);
        const per = Math.round(cap / modules);
        const speed = Number(product.speedMhz || product.speed || 0);
        if (!cap || !speed || per * modules !== cap) return false;
        const allowed = new Set([cap, per]);
        if (!info.caps.size || [...info.caps].some(c => !allowed.has(c))) return false;
        // Génération mémoire (D4/D5) citée dans le libellé : elle doit correspondre au type du produit
        const labelGen = new Set();
        for (const m of info.text.matchAll(/(?:^|\s)(?:ddr|d)([45])(?=$|\s)/g)) labelGen.add(Number(m[1]));
        const productGen = /ddr5/i.test(String(product.type || product.ramType || '')) ? 5 : 4;
        if (labelGen.size && !labelGen.has(productGen)) return false;
        const kit = `${modules}x${per}`;
        if (modules >= 2) {
            if ([...info.kits].some(k => k !== kit)) return false;
            const ctxKitOk = !!ctx && ctx.kits.size === 1 && ctx.kits.has(kit);
            const explicitKit = info.kits.has(kit);
            const kitWord = /\b(dual channel|double canal|kit)\b/.test(info.text);
            const totalStated = info.caps.has(cap);
            const perOnly = info.caps.size > 0 && !totalStated;
            // Un libellé qui ne cite que la capacité d'une barrette (« 8GB ») désigne une barrette seule,
            // même si le titre de l'annonce parle d'un kit 2×8. Le kit doit être écrit dans le libellé,
            // ou le libellé doit citer la capacité totale (16 Go) / ne citer aucune capacité.
            const kitStated = explicitKit
                || (kitWord && totalStated)
                || (ctxKitOk && !perOnly && !info.kits.size);
            if (!kitStated || (perOnly && !explicitKit)) return false;
        } else if ([...info.kits].some(k => !k.startsWith('1x'))) {
            return false;
        }
        if (info.speeds.size === 0 && ctx && ctx.speeds.size === 1) info.speeds.add([...ctx.speeds][0]);
        if (info.speeds.size !== 1 || !info.speeds.has(speed)) return false;
        return true;
    }
    if (product.category === 'storage') {
        const cap = Number(product.capacityGo);
        if (!cap) return false;
        return info.caps.size === 1 && info.caps.has(cap);
    }
    if (product.category === 'gpu') {
        const vram = aliGpuVram(product);
        if (!vram) return false;
        if (/\b(carte mere|motherboard|kit|bundle)\b/.test(norm)) return false;
        // Une seule capacité citée, et c'est la mémoire vidéo du modèle
        if (!info.caps.size || [...info.caps].some(c => c !== vram) || info.kits.size) return false;
        // Pas de suffixe de modèle en trop (Ti, Super, XT, GRE…) par rapport au nom du produit
        const labelTokens = new Set(info.text.split(' ').filter(Boolean));
        const productName = String(product.name || '').toLowerCase();
        for (const suffix of ['ti', 'super', 'xt', 'xtx', 'gre']) {
            if (labelTokens.has(suffix) && !new RegExp(`\\b${suffix}\\b`).test(productName)) return false;
        }
        return true;
    }
    return true;
}

// Correspondance stricte : titre AliExpress sans ambiguïté de variante → prix de la carte utilisable
export function aliStrictScore(product, title) {
    if (!product || !title) return null;
    if (!['ram', 'storage', 'cpu', 'gpu'].includes(product.category)) return null;
    if (product.category === 'ram' && product.type !== 'DDR4') return null;
    if (ALI_BANNED_RE.test(normalize(title))) return null;
    const cleaned = cleanAliTitle(title);
    const norm = normalize(cleaned);
    if (ALI_BANNED_RE.test(norm)) return null;
    if (product.category === 'ram' && /\b(sodimm|so dimm|notebook|portable|laptop|ecc|serveur|server)\b/.test(norm)) return null;
    if (product.category === 'cpu' && !variantInfoOk(product, cleaned)) return null;
    if (product.category === 'gpu' && ALI_GPU_ACCESSORY_RE.test(norm)) return null;
    const score = matchScore(product, cleaned);
    if (score == null) return null;
    if (product.category === 'ram' || product.category === 'storage' || product.category === 'gpu') {
        if (!aliVariantLabelOk(product, cleaned)) return null;
    }
    return score;
}

// Correspondance souple (RAM DDR4 / SSD / carte graphique) : l'annonce parle bien du produit, même si son titre
// cite plusieurs variantes ; le prix ne sera retenu qu'avec la variante exacte lue sur la fiche.
function aliLooseScore(product, title) {
    if (!product || !title) return null;
    if (!['ram', 'storage', 'gpu'].includes(product.category)) return null;
    if (product.category === 'ram' && product.type !== 'DDR4') return null;
    if (ALI_BANNED_RE.test(normalize(title))) return null;
    const cleaned = cleanAliTitle(title);
    const norm = normalize(cleaned);
    if (ALI_BANNED_RE.test(norm)) return null;
    const banned = product.category === 'ram' ? BANNED_RE : BANNED_RE_STORAGE;
    if (banned.test(norm)) return null;
    if (product.category === 'ram' && /\b(sodimm|so dimm|notebook|portable|laptop|ecc|serveur|server)\b/.test(norm)) return null;
    if (product.category === 'storage' && /\b(dissipateur|radiateur|heatsink)\b/.test(norm)) return null;
    if (product.category === 'gpu' && (ALI_GPU_ACCESSORY_RE.test(norm) || /\b(kit|bundle)\b/.test(norm))) return null;
    const candTokens = norm.split(' ').filter(Boolean);
    const candSet = new Set(candTokens);
    // Jetons obligatoires du nom : marque, gamme, modèle, type (sans capacité, kit ni fréquence)
    const nameTokens = normalize(product.name).split(' ').filter(Boolean);
    const req = [];
    for (let i = 0; i < nameTokens.length; i++) {
        const t = nameTokens[i];
        if (!t || STOPWORDS.has(t)) continue;
        if (/^\d+x\d+$/.test(t) || ALI_RAM_SPEEDS.has(Number(t))) continue;
        if (/^\d+$/.test(t) && (nameTokens[i + 1] === 'go' || nameTokens[i + 1] === 'to')) { i++; continue; }
        if (t === 'go' || t === 'to' || t === 'mhz') continue;
        req.push(t);
    }
    if (!req.length) return null;
    for (const token of req) if (!candSet.has(token)) return null;
    const info = aliTitleInfo(cleaned);
    // La capacité et la fréquence ne sont pas exigées dans le titre : une annonce multi-variantes
    // ne cite pas toujours toutes ses capacités (ex. 16GBx2 = 32 Go). C'est la variante exacte lue
    // sur la fiche (aliVariantLabelOk) qui confirme capacité, kit, fréquence et génération DDR.
    if (product.category === 'gpu') {
        const vram = aliGpuVram(product);
        if (!vram) return null;
        return candTokens.filter(t => !req.includes(t) && !STOPWORDS.has(t)).length;
    }
    const cap = Number(product.capacityGo);
    if (!cap) return null;
    if (product.category === 'ram') {
        const speed = Number(product.speedMhz || product.speed || 0);
        if (!speed) return null;
        // Génération citée dans le titre (DDR4, D5…) : si elle est présente, elle doit inclure celle du produit
        const titleGen = new Set();
        for (const m of info.text.matchAll(/(?:^|\s)(?:ddr|d)([45])(?=$|\s)/g)) titleGen.add(Number(m[1]));
        const productGen = /ddr5/i.test(String(product.type || product.ramType || '')) ? 5 : 4;
        if (titleGen.size && !titleGen.has(productGen)) return null;
    }
    return candTokens.filter(t => !req.includes(t) && !STOPWORDS.has(t)).length;
}

// Score d'un candidat AliExpress : strict (titre sûr) puis souple (fiche produit nécessaire)
function aliCandidateScore(product, title) {
    const strict = aliStrictScore(product, title);
    if (strict != null) return strict;
    const loose = aliLooseScore(product, title);
    return loose == null ? null : loose + 5;
}

// Sélectionne la variante exacte du produit parmi les SKU de la fiche AliExpress
function aliPickSku(product, variants, title = '') {
    const options = [];
    const context = cleanAliTitle(title);
    for (const v of variants || []) {
        if (!v || !v.label || !(Number(v.price) > 0)) continue;
        if (v.stock === false) continue;
        if (ALI_BANNED_RE.test(normalize(v.label))) continue;
        const rawLabel = String(v.label).replace(/\s+/g, ' ').trim().slice(0, 120);
        const label = cleanAliTitle(rawLabel);
        if (!aliVariantLabelOk(product, label, context)) continue;
        options.push({ ...v, rawLabel });
    }
    options.sort((a, b) => a.price - b.price);
    return options[0] || null;
}

// Décide si une annonce AliExpress (résultat de recherche + fiche éventuelle) donne une offre fiable
export function resolveAliOffer(product, cand, info) {
    const enriched = info && typeof info === 'object' ? info : {};
    const merged = { ...cand, ...enriched };
    const cardTitle = String(cand.title || '');
    const title = String(enriched.title || cardTitle);
    const strictFinal = aliStrictScore(product, title);
    // Stock : true / false uniquement si la fiche produit (ou son cache) l'a confirmé ; sinon inconnu (undefined).
    // La carte de recherche ne donne pas le stock : elle ne peut pas le confirmer.
    const knownStock = typeof enriched.stock === 'boolean' ? enriched.stock : undefined;
    if (product.category === 'cpu') {
        if (strictFinal == null) return null;
        merged.stock = knownStock;
        delete merged.variants;
        return merged;
    }
    const looseOk = aliLooseScore(product, title) != null;
    if (strictFinal == null && !looseOk) return null;
    const isRamKit = product.category === 'ram' && Number(product.modules) >= 2;
    const variants = Array.isArray(merged.variants) ? merged.variants : null;
    if (variants && variants.length) {
        const sku = aliPickSku(product, variants, title);
        if (sku) {
            // Contrôle de cohérence : le prix de la variante reste proche du prix d'appel de l'annonce
            const ref = Number(cand.price) || 0;
            if (ref > 0 && (sku.price < ref * 0.3 || sku.price > ref * 12)) return null;
            merged.price = sku.price;
            merged.stock = typeof sku.stock === 'boolean' ? sku.stock : knownStock;
            merged._sku = sku.skuId;
            // Variante exacte retenue (capacité, fréquence, kit…) : conservée pour l'affichage et le lien
            merged.variant = sku.rawLabel || String(sku.label || '').trim();
            if (sku.skuId) {
                merged.skuId = String(sku.skuId);
                // Lien direct : présélectionne la variante exacte (capacité, fréquence, kit) sur AliExpress
                if (merged.url && !/[?&]skuId=/.test(merged.url)) {
                    merged.url = `${merged.url}${merged.url.includes('?') ? '&' : '?'}skuId=${encodeURIComponent(sku.skuId)}`;
                }
            }
            delete merged.variants;
            return merged;
        }
        // Variantes présentes mais aucune ne correspond : le prix de la carte peut être celui
        // d'une autre capacité (8 Go au lieu de 2×8 Go), donc on refuse l'annonce.
        return null;
    }
    // Un kit RAM doit être confirmé par une variante exacte : sans liste de variantes,
    // le prix d'appel de la recherche ne prouve pas le prix du kit (souvent celui d'une barrette).
    if (isRamKit || strictFinal == null) return null;
    merged.stock = knownStock;
    delete merged.variants;
    return merged;
}

// Catégories suivies sur AliExpress : RAM DDR4, SSD, CPU (AMD surtout, Intel aussi) et cartes graphiques (dont SOYO)
function isAliTarget(product) {
    if (!product) return false;
    if (product.category === 'cpu' || product.category === 'storage' || product.category === 'gpu') return true;
    return product.category === 'ram' && product.type === 'DDR4';
}

// Les kits 16 Go DDR4 (2 barrettes ou plus, PC fixe) passent en premier sur AliExpress.
const aliIsDdr4Kit16 = p => !!p && p.category === 'ram' && p.type === 'DDR4'
    && Number(p.capacityGo) === 16 && (Number(p.modules) || 1) >= 2
    && String(p.formFactor || '').toUpperCase() !== 'SODIMM';
const aliTargetPriority = p => aliIsDdr4Kit16(p) ? 0
    : p.category === 'cpu' ? (String(p.socket || '').startsWith('AM') ? 1 : 2)
    : p.category === 'ram' ? 3 : p.category === 'storage' ? 4 : 5;

// Meilleure offre AliExpress vérifiée pour un composant (recherche + fiche pour le prix de la variante)
export async function bestAliOffer(retailer, product) {
    const candidates = await retailer.search(product);
    const scored = [];
    for (const cand of candidates) {
        const score = aliCandidateScore(product, cand.title);
        if (score == null) continue;
        scored.push({ cand, score });
    }
    scored.sort((a, b) => a.cand.price - b.cand.price || a.score - b.score);
    for (const entry of scored.slice(0, 4)) {
        let info = null;
        if (typeof retailer.enrich === 'function') {
            try { info = await retailer.enrich(product, entry.cand); } catch { info = null; }
            if (info === null) continue;
        }
        const resolved = resolveAliOffer(product, entry.cand, info);
        // Stock confirmé par la fiche obligatoire : une annonce en rupture ou non vérifiée n'est pas retenue.
        if (resolved && resolved.stock === true) return resolved;
    }
    return null;
}

async function loadAliValueItems() {
    try {
        const raw = JSON.parse(await readFile(ALI_VALUE_PATH, 'utf8'));
        const items = Array.isArray(raw) ? raw : (Array.isArray(raw.items) ? raw.items : []);
        return items.filter(it => it && it.id && it.category && it.name);
    } catch {
        return [];
    }
}

// Modèles « marques valeur » (Netac, CUSU, Fanxiang, Jazer, JUHOR… et cartes SOYO) testés sur AliExpress :
// ajoutés au catalogue seulement si une offre au prix vérifié ET au stock confirmé par la fiche existe.
async function promoteAliExpressValues(data, activeRetailers) {
    const ali = activeRetailers.find(isAliexpress);
    if (!ali) return [];
    const items = await loadAliValueItems();
    if (!items.length) return [];
    const added = [];
    console.log(`AliExpress : ${items.length} modèle(s) économiques (Netac, CUSU, Fanxiang, Jazer, JUHOR…) à tester.`);
    for (const item of items) {
        if (catalogHasEquivalent(data.components, item)) continue;
        let offer = null;
        try {
            offer = await bestAliOffer(ali, item);
        } catch { /* anti-robot ou panne : nouvel essai au prochain relevé */ }
        if (!offer) continue;
        const stored = { ...item };
        data.components.push(stored);
        added.push(stored);
        console.log(`AliExpress : + ${item.id} | ${item.name} (${offer.price.toFixed(2)} €${offer.seller ? ', ' + offer.seller : ''})`);
    }
    return added;
}

// Cibles marchandes vérifiées (ex. RAM Gigastone sur Amazon.fr/.de) : ajout unique au catalogue,
// puis le relevé direct prend le relais pour actualiser le prix et le stock sur la fiche.
export async function promoteMarketTargets(data, offers, historyData) {
    let raw;
    try {
        raw = JSON.parse(await readFile(MARKET_PATH, 'utf8'));
    } catch {
        return [];
    }
    const items = Array.isArray(raw) ? raw : (Array.isArray(raw.items) ? raw.items : []);
    if (!items.length) return [];
    const added = [];
    const stamp = new Date().toISOString();
    for (const item of items) {
        if (!item || !item.id || !item.category || !item.name) continue;
        if (data.components.some(c => c.id === item.id)) continue;
        if (catalogHasEquivalent(data.components, item)) continue;
        const rawOffers = [];
        for (const entry of Array.isArray(item.offers) ? item.offers : []) {
            if (!entry || !entry.merchant || !(Number(entry.price) > 0) || !/^https?:\/\//i.test(String(entry.url || ''))) continue;
            const offer = {
                merchant: entry.merchant,
                price: round2(Number(entry.price)),
                url: entry.url,
                stock: entry.stock !== false,
                updatedAt: stamp
            };
            if (entry.seller) offer.seller = String(entry.seller);
            if (entry.shipping != null && Number.isFinite(Number(entry.shipping))) offer.shipping = round2(Math.max(0, Number(entry.shipping)));
            attachOfferExtras(offer);
            rawOffers.push(offer);
        }
        if (!rawOffers.length) continue;
        const list = normalizeOffers(rawOffers, stamp);
        if (!list.length) continue;
        const best = list.find(o => o.stock) || list[0];
        const product = { ...item };
        delete product.offers;
        delete product.imageUrl;
        product.price = round2(offerTotalPrice(best));
        product.priceUpdatedAt = stamp;
        product.priceSource = best.merchant;
        if (item.imageUrl) {
            const local = await downloadImage(product, item.imageUrl).catch(() => null);
            if (local) product.image = local;
        }
        data.components.push(product);
        if (offers) offers[product.id] = list;
        if (historyData && historyData.products) historyData.products[product.id] = [{ date: stamp, price: product.price, merchant: best.merchant }];
        added.push(product);
        console.log(`Cibles marchandes : + ${product.id} | ${product.name} (${product.price.toFixed(2)} €, ${best.merchant})`);
    }
    return added;
}

// Modèle déjà couvert par le catalogue (même id ou même nom dans un sens ou dans l'autre)
function catalogHasEquivalent(list, item) {
    return list.some(c => c.id === item.id || (c.category === item.category
        && (matchScore(c, item.name) != null || matchScore(item, c.name) != null)));
}

// Teste chaque modèle de la veille absent du catalogue ; l'ajoute s'il est trouvé en stock
async function promoteWatchlist(data, activeRetailers) {
    const items = await loadWatchlist();
    if (!items.length) return [];
    const retailers = activeRetailers.filter(r => !isAliexpress(r));
    const added = [];
    console.log(`Veille : ${items.length} modèle(s) récent(s) ou remplaçant(s) à tester.`);
    for (const item of items) {
        if (catalogHasEquivalent(data.components, item)) continue;
        let hits = 0;
        await Promise.all(retailers.map(async retailer => {
            try {
                const candidates = await retailer.search(item);
                if (candidates.some(cand => cand.stock !== false && matchScore(item, cand.title) != null)) hits++;
            } catch { /* boutique indisponible : nouvel essai au prochain relevé */ }
            if (DELAY_MS) await sleep(DELAY_MS);
        }));
        if (!hits) continue;
        data.components.push({ ...item });
        added.push(item);
        console.log(`Veille : + ${item.id} | ${item.name} (en stock chez ${hits} boutique${hits > 1 ? 's' : ''})`);
    }
    return added;
}

const RAM_FAMILIES = [
    { brand: 'Corsair', family: 'Dominator Titanium', re: /\bdominator\b.*\btitanium\b/ },
    { brand: 'Corsair', family: 'Vengeance LPX', re: /\bvengeance lpx\b/ },
    { brand: 'Corsair', family: 'Vengeance', re: /\bvengeance\b/ },
    { brand: 'Corsair', family: 'Dominator Platinum', re: /\bdominator\b/ },
    { brand: 'Kingston', family: 'FURY Beast', re: /\bfury\b.*\bbeast\b/ },
    { brand: 'Kingston', family: 'FURY Renegade', re: /\bfury\b.*\brenegade\b/ },
    { brand: 'Kingston', family: 'FURY', re: /\bfury\b/ },
    { brand: 'Kingston', family: 'ValueRAM', re: /\bvalueram\b/ },
    { brand: 'G.Skill', family: 'Trident Z5 Royal', re: /\btrident z5 royal\b/ },
    { brand: 'G.Skill', family: 'Trident Z5 Neo', re: /\btrident z5 neo\b/ },
    { brand: 'G.Skill', family: 'Trident Z5', re: /\btrident z5\b/ },
    { brand: 'G.Skill', family: 'Trident Z', re: /\btrident z\b/ },
    { brand: 'G.Skill', family: 'Flare X5', re: /\bflare x5\b/ },
    { brand: 'G.Skill', family: 'Ripjaws S5', re: /\bripjaws s5\b/ },
    { brand: 'G.Skill', family: 'Ripjaws M5', re: /\bripjaws m5\b/ },
    { brand: 'G.Skill', family: 'Ripjaws V', re: /\bripjaws v\b/ },
    { brand: 'G.Skill', family: 'Aegis', re: /\baegis\b/ },
    { brand: 'Crucial', family: 'Pro', re: /\bcrucial\b.*\bpro\b/ },
    { brand: 'Crucial', family: '', re: /\bcrucial\b/ },
    { brand: 'Patriot', family: 'Viper XTREME 5', re: /\bviper\b.*\bxtreme\b/ },
    { brand: 'Patriot', family: 'Viper Venom', re: /\bviper\b.*\bvenom\b/ },
    { brand: 'Patriot', family: 'Viper Steel', re: /\bviper\b.*\bsteel\b/ },
    { brand: 'Patriot', family: 'Viper Elite', re: /\bviper\b.*\belite\b/ },
    { brand: 'Patriot', family: 'Viper', re: /\bviper\b/ },
    { brand: 'TeamGroup', family: 'T-Force Vulcan', re: /\bvulcan\b/ },
    { brand: 'TeamGroup', family: 'T-Force Delta', re: /\bdelta\b/ },
    { brand: 'TeamGroup', family: 'T-Create Expert', re: /\bt create\b.*\bexpert\b/ },
    { brand: 'TeamGroup', family: 'T-Create', re: /\bt create\b/ },
    { brand: 'TeamGroup', family: 'Elite', re: /\bteamgroup\b.*\belite\b/ },
    { brand: 'Lexar', family: 'Ares', re: /\bares\b/ },
    { brand: 'Lexar', family: 'Thor', re: /\bthor\b/ },
    { brand: 'ADATA', family: 'XPG Lancer', re: /\blancer\b/ },
    { brand: 'ADATA', family: 'XPG Spectrix', re: /\bspectrix\b/ },
    { brand: 'Silicon Power', family: 'XPOWER', re: /\bxpower\b/ },
    { brand: 'Silicon Power', family: 'Zenith', re: /\bzenith\b/ },
    { brand: 'Patriot', family: 'Signature', re: /\bsignature\b/ },
    { brand: 'Klevv', family: 'Bolt V', re: /\bbolt\s*v\b/ },
    { brand: 'Klevv', family: 'Cras V', re: /\bcras\s*v\b/ },
    { brand: 'Klevv', family: '', re: /\bklevv\b/ },
    // Marques valeur fréquentes sur AliExpress (RAM DDR4 petit prix)
    { brand: 'Netac', family: 'Shadow III', re: /\bshadow\s*(?:iii|3|ill)\b/ },
    { brand: 'Netac', family: 'Shadow S', re: /\bshadow\s*s\b/ },
    { brand: 'Netac', family: '', re: /\bnetac\b/ },
    { brand: 'CUSU', family: '', re: /\bcusu\b/ },
    { brand: 'Fanxiang', family: '', re: /\bfanxiang\b/ },
    { brand: 'Jazer', family: '', re: /\bjazer\b/ },
    { brand: 'JUHOR', family: '', re: /\bjuhor\b/ },
    { brand: 'KingBank', family: 'KJXB', re: /\bkjxb\b/ },
    { brand: 'KingBank', family: 'KJXS', re: /\bkjxs\b/ },
    { brand: 'KingBank', family: '', re: /\bkingbank\b/ },
    { brand: 'Forgeon', family: 'Cyclone', re: /\bcyclone\b/ },
    { brand: 'Kllisre', family: '', re: /\bkllisre\b/ },
    { brand: 'GUDGA', family: '', re: /\bgudga\b/ },
    { brand: 'Gigastone', family: 'Game Turbo', re: /\bgame\s*turbo\b/ },
    { brand: 'Gigastone', family: 'Game Pro', re: /\bgame\s*pro\b/ },
    { brand: 'Gigastone', family: '', re: /\bgigastone\b/ },
    { brand: 'HyperX', family: 'Fury', re: /\bfury\b/ },
    { brand: 'Kimtigo', family: '', re: /\bkimtigo\b/ },
    { brand: 'Atermiter', family: '', re: /\batermiter\b/ },
    { brand: 'Gloway', family: '', re: /\bgloway\b/ }
];

const SSD_FAMILIES = [
    { brand: 'Samsung', family: '9100 PRO', re: /\b9100 ?pro\b/ },
    { brand: 'Samsung', family: '990 PRO', re: /\b990 ?pro\b/ },
    { brand: 'Samsung', family: '990 EVO Plus', re: /\b990 ?evo ?plus\b/ },
    { brand: 'Samsung', family: '990 EVO', re: /\b990 ?evo\b/ },
    { brand: 'Samsung', family: '980 PRO', re: /\b980 ?pro\b/ },
    { brand: 'Samsung', family: '980', re: /\b980\b/ },
    { brand: 'Samsung', family: '970 EVO Plus', re: /\b970 ?evo ?plus\b/ },
    { brand: 'Samsung', family: '970 EVO', re: /\b970 ?evo\b/ },
    { brand: 'Samsung', family: '870 EVO', re: /\b870 ?evo\b/ },
    { brand: 'Samsung', family: '870 QVO', re: /\b870 ?qvo\b/ },
    { brand: 'Samsung', family: '860 EVO', re: /\b860 ?evo\b/ },
    { brand: 'WD', family: 'Black SN8100', re: /\bsn ?8100\b/ },
    { brand: 'WD', family: 'Black SN850X', re: /\bsn ?850x\b/ },
    { brand: 'WD', family: 'Black SN7100', re: /\bsn ?7100\b/ },
    { brand: 'WD', family: 'Black SN770', re: /\bsn ?770\b/ },
    { brand: 'WD', family: 'Blue SN5000', re: /\bsn ?5000\b/ },
    { brand: 'WD', family: 'Blue SN580', re: /\bsn ?580\b/ },
    { brand: 'WD', family: 'Green SN350', re: /\bsn ?350\b/ },
    { brand: 'WD', family: 'Green SN3000', re: /\bsn ?3000\b/ },
    { brand: 'WD', family: 'Blue SA510', re: /\bsa ?510\b/ },
    { brand: 'Crucial', family: 'T710', re: /\bt ?710\b/ },
    { brand: 'Crucial', family: 'T705', re: /\bt ?705\b/ },
    { brand: 'Crucial', family: 'T700', re: /\bt ?700\b/ },
    { brand: 'Crucial', family: 'T500', re: /\bt ?500\b/ },
    { brand: 'Crucial', family: 'P510', re: /\bp ?510\b/ },
    { brand: 'Crucial', family: 'P310', re: /\bp ?310\b/ },
    { brand: 'Crucial', family: 'P3 Plus', re: /\bp3 ?plus\b/ },
    { brand: 'Crucial', family: 'P3', re: /\bp3\b/ },
    { brand: 'Crucial', family: 'BX500', re: /\bbx ?500\b/ },
    { brand: 'Crucial', family: 'MX500', re: /\bmx ?500\b/ },
    { brand: 'Kingston', family: 'NV3', re: /\bnv ?3\b/ },
    { brand: 'Kingston', family: 'NV2', re: /\bnv ?2\b/ },
    { brand: 'Kingston', family: 'NV1', re: /\bnv ?1\b/ },
    { brand: 'Kingston', family: 'KC3000', re: /\bkc ?3000\b/ },
    { brand: 'Kingston', family: 'KC600', re: /\bkc ?600\b/ },
    { brand: 'Kingston', family: 'FURY Renegade', re: /\bfury\b.*\brenegade\b/ },
    { brand: 'Kingston', family: 'A400', re: /\ba ?400\b/ },
    { brand: 'Corsair', family: 'MP600 Pro', re: /\bmp ?600 ?pro\b/ },
    { brand: 'Corsair', family: 'MP600 Core', re: /\bmp ?600 ?core\b/ },
    { brand: 'Corsair', family: 'MP600', re: /\bmp ?600\b/ },
    { brand: 'SanDisk', family: 'Extreme PRO', re: /\bextreme ?pro\b/ },
    { brand: 'SanDisk', family: 'Ultra 3D', re: /\bultra ?3d\b/ },
    { brand: 'SanDisk', family: 'SSD Plus', re: /\bssd ?plus\b/ },
    { brand: 'Lexar', family: 'NM790', re: /\bnm ?790\b/ },
    { brand: 'Lexar', family: 'NM710', re: /\bnm ?710\b/ },
    { brand: 'Lexar', family: 'NM620', re: /\bnm ?620\b/ },
    { brand: 'Lexar', family: 'NQ790', re: /\bnq ?790\b/ },
    { brand: 'TeamGroup', family: 'MP44', re: /\bmp ?44\b/ },
    { brand: 'TeamGroup', family: 'MP33', re: /\bmp ?33\b/ },
    { brand: 'Seagate', family: 'FireCuda 530', re: /\bfirecuda ?530\b/ },
    { brand: 'Seagate', family: 'FireCuda 520', re: /\bfirecuda ?520\b/ },
    { brand: 'ADATA', family: 'Legend 960', re: /\blegend ?960\b/ },
    { brand: 'ADATA', family: 'Legend 800', re: /\blegend ?800\b/ },
    { brand: 'ADATA', family: 'XPG Gammix S70 Blade', re: /\bgammix ?s70\b/ },
    { brand: 'Patriot', family: 'Viper VP4300', re: /\bvp ?4300\b/ },
    { brand: 'Patriot', family: 'P400', re: /\bp ?400\b/ },
    { brand: 'Fanxiang', family: 'S500 Pro', re: /\bfanxiang\b.*\bs500\s*pro\b/ },
    { brand: 'Fanxiang', family: 'S501Q', re: /\bfanxiang\b.*\bs501q\b/ },
    { brand: 'Fanxiang', family: 'S790', re: /\bfanxiang\b.*\bs790\b/ },
    { brand: 'Fanxiang', family: 'S770', re: /\bfanxiang\b.*\bs770\b/ },
    { brand: 'Fanxiang', family: 'S101', re: /\bfanxiang\b.*\bs101\b/ },
    { brand: 'Fanxiang', family: 'S880E', re: /\bfanxiang\b.*\bs880e\b/ },
    { brand: 'Fanxiang', family: 'S880', re: /\bfanxiang\b.*\bs880\b/ },
    { brand: 'Kioxia', family: 'Exceria Basic', re: /\bexceria basic\b/ },
    { brand: 'Kioxia', family: 'Exceria Plus G3', re: /\bexceria plus g3\b/ },
    { brand: 'Kioxia', family: 'Exceria G3', re: /\bexceria g3\b/ },
    { brand: 'Kioxia', family: 'Exceria Plus G4', re: /\bexceria plus g4\b/ },
    { brand: 'Kioxia', family: 'Exceria Pro', re: /\bexceria pro\b/ },
    { brand: 'Silicon Power', family: 'UD90', re: /\bsilicon power\b.*\bud ?90\b/ },
    { brand: 'Silicon Power', family: 'A60', re: /\bsilicon power\b.*\ba ?60\b/ },
    { brand: 'Silicon Power', family: 'Ace A55', re: /\bsilicon power\b.*\ba55\b/ },
    { brand: 'MSI', family: 'Spatium M450', re: /\bspatium m450\b/ },
    { brand: 'MSI', family: 'Spatium M461', re: /\bspatium m461\b/ },
    { brand: 'MSI', family: 'Spatium M470 Pro', re: /\bspatium m470 ?pro\b/ },
    { brand: 'MSI', family: 'Spatium M560', re: /\bspatium m560\b/ },
    { brand: 'Acer', family: 'FA100', re: /\bfa ?100\b/ },
    { brand: 'Acer', family: 'Predator GM6', re: /\bpredator gm6\b/ },
    // Marques valeur fréquentes sur AliExpress (SSD petit prix)
    { brand: 'Netac', family: 'NV7000-T', re: /\bnv ?7000 ?t\b/ },
    { brand: 'Netac', family: 'NV7000-Q', re: /\bnv ?7000 ?q\b/ },
    { brand: 'Netac', family: 'NV7000', re: /\bnv ?7000\b/ },
    { brand: 'Netac', family: 'NV5000', re: /\bnv ?5000\b/ },
    { brand: 'Netac', family: 'NV3000', re: /\bnv ?3000\b/ },
    { brand: 'Netac', family: 'N930E', re: /\bn930e\b/ },
    { brand: 'CUSU', family: 'CV3500Q', re: /\bcv ?3500 ?q\b/ },
    { brand: 'CUSU', family: '', re: /\bcusu\b/ },
    { brand: 'Jazer', family: '', re: /\bjazer\b/ },
    { brand: 'JUHOR', family: '', re: /\bjuhor\b/ },
    // Familles courantes des boutiques européennes (Intenso, GoodRAM, PNY, Transcend, Solidigm, Sabrent, Verbatim)
    { brand: 'Intenso', family: 'Premium', re: /\bintenso\b.*\bpremium\b/ },
    { brand: 'Intenso', family: 'Top', re: /\bintenso\b.*\btop\b/ },
    { brand: 'Intenso', family: '', re: /\bintenso\b/ },
    { brand: 'GoodRAM', family: 'CX400', re: /\bcx ?400\b/ },
    { brand: 'GoodRAM', family: 'PX500', re: /\bpx ?500\b/ },
    { brand: 'GoodRAM', family: 'IRDM', re: /\birdm\b/ },
    { brand: 'GoodRAM', family: '', re: /\bgoodram\b/ },
    { brand: 'PNY', family: 'CS3140', re: /\bcs ?3140\b/ },
    { brand: 'PNY', family: 'CS2250', re: /\bcs ?2250\b/ },
    { brand: 'PNY', family: 'CS2240', re: /\bcs ?2240\b/ },
    { brand: 'PNY', family: 'CS2230', re: /\bcs ?2230\b/ },
    { brand: 'PNY', family: 'CS1030', re: /\bcs ?1030\b/ },
    { brand: 'Transcend', family: '250S', re: /\b250 ?s\b/ },
    { brand: 'Transcend', family: '245S', re: /\b245 ?s\b/ },
    { brand: 'Transcend', family: '230S', re: /\b230 ?s\b/ },
    { brand: 'Transcend', family: '220S', re: /\b220 ?s\b/ },
    { brand: 'Solidigm', family: 'P44 Pro', re: /\bp44 ?pro\b/ },
    { brand: 'Solidigm', family: 'P41 Plus', re: /\bp41 ?plus\b/ },
    { brand: 'Sabrent', family: 'Rocket 4 Plus', re: /\brocket 4 ?plus\b/ },
    { brand: 'Sabrent', family: 'Rocket', re: /\brocket\b/ },
    { brand: 'Verbatim', family: 'Vi5000', re: /\bvi ?5000\b/ },
    { brand: 'Verbatim', family: 'Vi3000', re: /\bvi ?3000\b/ },
    { brand: 'ADATA', family: 'Legend 710', re: /\blegend ?710\b/ },
    { brand: 'Corsair', family: 'MP600 Elite', re: /\bmp ?600 ?elite\b/ },
    { brand: 'MSI', family: 'Spatium M480 Pro', re: /\bspatium m480 ?pro\b/ },
    { brand: 'MSI', family: 'Spatium M570', re: /\bspatium m570\b/ },
    { brand: 'Patriot', family: 'P300', re: /\bp ?300\b/ },
    { brand: 'Patriot', family: 'P210', re: /\bp ?210\b/ }
];

// Recherches génériques : les titres des boutiques suffisent pour déduire les modèles
const DISCOVERY_QUERIES = [
    { category: 'ram', name: 'DDR4 SODIMM 8 Go 3200' },
    { category: 'ram', name: 'DDR4 SODIMM 16 Go 3200' },
    { category: 'ram', name: 'DDR5 SODIMM 16 Go 5600' },
    { category: 'ram', name: 'DDR5 SODIMM 32 Go 5600' },
    { category: 'ram', name: 'DDR5 16 Go 5600' },
    { category: 'ram', name: 'DDR5 16 Go 6000' },
    { category: 'ram', name: 'DDR5 16 Go 6400' },
    { category: 'ram', name: 'DDR5 24 Go 6000' },
    { category: 'ram', name: 'DDR5 24 Go 6400' },
    { category: 'ram', name: 'DDR5 32 Go 5200' },
    { category: 'ram', name: 'DDR5 32 Go 5600' },
    { category: 'ram', name: 'DDR5 32 Go 6000' },
    { category: 'ram', name: 'DDR5 32 Go 6400' },
    { category: 'ram', name: 'DDR5 32 Go 7200' },
    { category: 'ram', name: 'DDR5 48 Go 5600' },
    { category: 'ram', name: 'DDR5 48 Go 6000' },
    { category: 'ram', name: 'DDR5 48 Go 6400' },
    { category: 'ram', name: 'DDR5 64 Go 5600' },
    { category: 'ram', name: 'DDR5 64 Go 6000' },
    { category: 'ram', name: 'DDR5 64 Go 6400' },
    { category: 'ram', name: 'DDR5 96 Go 6000' },
    { category: 'ram', name: 'DDR4 8 Go 3200' },
    { category: 'ram', name: 'DDR4 16 Go 2666' },
    { category: 'ram', name: 'DDR4 16 Go 3000' },
    { category: 'ram', name: 'DDR4 16 Go 3200' },
    { category: 'ram', name: 'DDR4 16 Go 3600' },
    { category: 'ram', name: 'DDR4 32 Go 2666' },
    { category: 'ram', name: 'DDR4 32 Go 3000' },
    { category: 'ram', name: 'DDR4 32 Go 3200' },
    { category: 'ram', name: 'DDR4 32 Go 3600' },
    { category: 'ram', name: 'DDR4 64 Go 3200' },
    { category: 'ram', name: 'Corsair Vengeance DDR5' },
    { category: 'ram', name: 'Corsair Vengeance DDR4' },
    { category: 'ram', name: 'Kingston FURY DDR5' },
    { category: 'ram', name: 'Kingston FURY DDR4' },
    { category: 'ram', name: 'G.Skill Trident DDR5' },
    { category: 'ram', name: 'G.Skill Ripjaws DDR5' },
    { category: 'ram', name: 'Crucial Pro DDR5' },
    { category: 'ram', name: 'Crucial DDR5' },
    { category: 'ram', name: 'Patriot Viper DDR5' },
    { category: 'ram', name: 'TeamGroup DDR5' },
    { category: 'ram', name: 'Lexar DDR5' },
    { category: 'storage', name: 'SSD NVMe 500 Go' },
    { category: 'storage', name: 'SSD NVMe 1 To' },
    { category: 'storage', name: 'SSD NVMe 2 To' },
    { category: 'storage', name: 'SSD NVMe 4 To' },
    { category: 'storage', name: 'SSD SATA 500 Go' },
    { category: 'storage', name: 'SSD SATA 1 To' },
    { category: 'storage', name: 'SSD SATA 2 To' },
    { category: 'storage', name: 'SSD Samsung' },
    { category: 'storage', name: 'SSD Crucial' },
    { category: 'storage', name: 'SSD WD Black' },
    { category: 'storage', name: 'SSD Kingston' },
    { category: 'storage', name: 'SSD Lexar' },
    { category: 'storage', name: 'SSD Corsair' },
    { category: 'storage', name: 'SSD SanDisk' },
    { category: 'storage', name: 'SSD Seagate' },
    { category: 'storage', name: 'SSD TeamGroup' },
    { category: 'storage', name: 'SSD Patriot' },
    { category: 'storage', name: 'SSD Kioxia' },
    { category: 'storage', name: 'SSD Silicon Power' },
    { category: 'storage', name: 'SSD MSI Spatium' },
    { category: 'storage', name: 'SSD Acer' },
    { category: 'storage', name: 'SSD Fanxiang' },
    { category: 'storage', name: 'SSD Netac' },
    { category: 'storage', name: 'SSD CUSU' },
    { category: 'cpu', name: 'processeur Ryzen 5' },
    { category: 'cpu', name: 'processeur Ryzen 7' },
    { category: 'cpu', name: 'processeur Ryzen 9' },
    { category: 'cpu', name: 'processeur Intel Core i3' },
    { category: 'cpu', name: 'processeur Intel Core i5' },
    { category: 'cpu', name: 'processeur Intel Core i7' },
    { category: 'cpu', name: 'processeur Intel Core i9' },
    { category: 'cpu', name: 'processeur Intel Core Ultra 5' },
    { category: 'cpu', name: 'processeur Intel Core Ultra 7' },
    { category: 'cpu', name: 'processeur Intel Core Ultra 9' },
    { category: 'gpu', name: 'carte graphique RTX 5060' },
    { category: 'gpu', name: 'carte graphique RTX 5070' },
    { category: 'gpu', name: 'carte graphique RTX 5080' },
    { category: 'gpu', name: 'carte graphique RTX 4060' },
    { category: 'gpu', name: 'carte graphique RTX 4070' },
    { category: 'gpu', name: 'carte graphique RTX 3060' },
    { category: 'gpu', name: 'carte graphique RTX 3070' },
    { category: 'gpu', name: 'carte graphique Radeon RX 9060 XT' },
    { category: 'gpu', name: 'carte graphique Radeon RX 9070' },
    { category: 'gpu', name: 'carte graphique Radeon RX 7800 XT' },
    { category: 'gpu', name: 'carte graphique Radeon RX 7600' },
    { category: 'gpu', name: 'carte graphique Radeon RX 6700 XT' },
    { category: 'gpu', name: 'carte graphique Radeon RX 6600' },
    { category: 'gpu', name: 'carte graphique Intel Arc' },
    { category: 'motherboard', name: 'carte mere B650' },
    { category: 'motherboard', name: 'carte mere B850' },
    { category: 'motherboard', name: 'carte mere B760' },
    { category: 'motherboard', name: 'carte mere B550' },
    { category: 'motherboard', name: 'carte mere X870' },
    { category: 'motherboard', name: 'carte mere B860' },
    { category: 'motherboard', name: 'carte mere A620' },
    { category: 'motherboard', name: 'carte mere X670' },
    { category: 'motherboard', name: 'carte mere Z790' },
    { category: 'motherboard', name: 'carte mere B660' },
    { category: 'motherboard', name: 'carte mere B450' },
    { category: 'psu', name: 'alimentation 550W' },
    { category: 'psu', name: 'alimentation 650W' },
    { category: 'psu', name: 'alimentation 750W' },
    { category: 'psu', name: 'alimentation 850W' },
    { category: 'psu', name: 'alimentation 1000W' },
    { category: 'psu', name: 'alimentation 1200W' },
    { category: 'psu', name: 'alimentation Corsair' },
    { category: 'psu', name: 'alimentation MSI' },
    { category: 'psu', name: 'alimentation be quiet' },
    { category: 'psu', name: 'alimentation Seasonic' },
    { category: 'psu', name: 'alimentation Cooler Master' },
    { category: 'psu', name: 'alimentation Thermaltake' },
    { category: 'psu', name: 'alimentation SAMA' },
    { category: 'case', name: 'boitier ATX' },
    { category: 'case', name: 'boitier NZXT' },
    { category: 'case', name: 'boitier Corsair' },
    { category: 'case', name: 'boitier Fractal' },
    { category: 'case', name: 'boitier Lian Li' },
    { category: 'case', name: 'boitier Cooler Master' },
    { category: 'case', name: 'boitier Montech' },
    { category: 'case', name: 'boitier MSI' },
    { category: 'case', name: 'boitier DeepCool' },
    { category: 'case', name: 'boitier Zalman' },
    { category: 'case', name: 'boitier Antec' },
    { category: 'case', name: 'boitier be quiet' },
    { category: 'case', name: 'boitier Phanteks' },
    { category: 'cooling', name: 'ventirad processeur' },
    { category: 'cooling', name: 'ventirad Thermalright' },
    { category: 'cooling', name: 'ventirad Arctic' },
    { category: 'cooling', name: 'ventirad Noctua' },
    { category: 'cooling', name: 'ventirad be quiet' },
    { category: 'cooling', name: 'ventirad DeepCool' },
    { category: 'cooling', name: 'watercooling 120' },
    { category: 'cooling', name: 'watercooling 240' },
    { category: 'cooling', name: 'watercooling 360' },
    { category: 'cooling', name: 'watercooling 280' },
    { category: 'cooling', name: 'watercooling Corsair' },
    { category: 'cooling', name: 'watercooling NZXT' },
    { category: 'cooling', name: 'watercooling Lian Li' },
    { category: 'cooling', name: 'watercooling DeepCool' }
];

function inferRam(title) {
    const norm = normalize(title);
    if (BANNED_RE.test(norm)) return null;
    const hasD4 = /\bddr4\b/.test(norm);
    const hasD5 = /\bddr5\b/.test(norm);
    if (hasD4 === hasD5) return null;
    const isSodimm = /\b(so dimm|sodimm|sodim|notebook|portable|laptop|portatil|ordenador portatil)\b/.test(norm);
    if (/\b(serveur|server|servidor|ecc|externe|external|externo|externa|usb|carte memoire|tarjeta de memoria|micro sd|heatsink|dissipateur|disipador|speicherkarte)\b/.test(norm)) return null;
    const type = hasD5 ? 'DDR5' : 'DDR4';

    let modules = 0;
    let per = 0;
    let detectedKit = false;
    let kit = norm.match(/(?:^|\s)(\d)x(\d{1,2})\s*go\b/);
    if (kit) {
        modules = Number(kit[1]);
        per = Number(kit[2]);
        detectedKit = true;
    } else {
        kit = norm.match(/(?:^|\s)(\d{1,2})\s*go\s*x\s*(\d)(?=\s|$)/);
        if (kit) {
            per = Number(kit[1]);
            modules = Number(kit[2]);
            detectedKit = true;
        }
    }

    const caps = [...norm.matchAll(/(?:^|\s)(\d{1,3})\s*go\b/g)].map(m => Number(m[1]));
    let capacityGo;
    if (detectedKit) {
        if (modules < 1 || modules > 4 || per < 4 || per > 128) return null;
        const total = modules * per;
        if (![...caps, per].every(c => c === total || c === per)) return null;
        capacityGo = total;
    } else {
        const uniq = [...new Set(caps)];
        if (uniq.length !== 1) return null;
        capacityGo = uniq[0];
        if (![8, 16, 24, 32, 48, 64, 96, 128].includes(capacityGo)) return null;
        // « Dual kit » écrit : 2 barrettes. Rien d'écrit : nombre inconnu, jamais supposé.
        modules = barrettesLues(title, capacityGo);
        detectedKit = modules !== null;
        per = modules ? capacityGo / modules : capacityGo;
    }
    if (capacityGo < 8 || capacityGo > 256) return null;

    const minSpeed = type === 'DDR4' ? 2133 : 4000;
    const maxSpeed = type === 'DDR4' ? 4400 : 9000;
    const speeds = [...new Set([...norm.matchAll(/(?:^|\s)(\d{4})(?=\s|$)/g)]
        .map(m => Number(m[1])).filter(n => n >= minSpeed && n <= maxSpeed))];
    if (speeds.length !== 1) return null;
    const speed = speeds[0];

    let fam = null;
    for (const f of RAM_FAMILIES) {
        if (f.re.test(norm)) { fam = f; break; }
    }
    if (!fam) return null;

    const kitSuffix = detectedKit ? ` (${modules}×${per})` : '';
    const famLabel = fam.family ? `${fam.brand} ${fam.family}` : fam.brand;
    // SODIMM : mémoire des ordinateurs portables et mini-PC, à ne pas confondre avec la DIMM des PC fixes.
    const name = `${famLabel} ${capacityGo} Go${kitSuffix} ${type} ${speed}${isSodimm ? ' SODIMM' : ''}`;
    const item = {
        id: `ram-${slugify(`${famLabel} ${type} ${capacityGo} ${speed}`)}${isSodimm ? '-sodimm' : ''}`,
        category: 'ram', name, type, capacityGo, modules, speed, formFactor: isSodimm ? 'SODIMM' : 'DIMM'
    };
    if (matchScore(item, title) == null) return null;
    return item;
}

function inferSsd(title) {
    const norm = normalize(title);
    if (BANNED_RE.test(norm)) return null;
    if (/\b(ddr4|ddr5|ram|memoire|externe|external|externo|externa|portable|portatil|usb|hdd|disque dur|disco rigido|festplatte|hard drive|graveur|lecteur|boitier|dock|adaptateur|adaptador|carte memoire|tarjeta de memoria|micro sd|memoria usb|pendrive)\b/.test(norm)) return null;
    if (/\b(so dimm|sodimm|sodim|heatsink|dissipateur|disipador|rgb|argb|rvb)\b/.test(norm)) return null;
    let iface = null;
    if (/\bsata\b/.test(norm)) iface = 'SATA';
    else if (/\bnvme\b/.test(norm) || /\bpcie\b/.test(norm) || /\bm 2\b/.test(norm)) iface = 'NVMe';
    else return null;

    const toVals = [...norm.matchAll(/(?:^|\s)(\d{1,2})\s*to\b/g)].map(m => Number(m[1]) * 1000);
    const goVals = [...norm.matchAll(/(?:^|\s)(\d{1,4})\s*go\b/g)].map(m => Number(m[1]));
    const vals = [...new Set([...toVals, ...goVals])];
    if (vals.length !== 1) return null;
    const capacityGo = vals[0];
    if (![250, 500, 1000, 2000, 4000, 8000].includes(capacityGo)) return null;

    let fam = null;
    for (const f of SSD_FAMILIES) {
        if (f.re.test(norm)) { fam = f; break; }
    }
    if (!fam) return null;

    const capLabel = capacityGo >= 1000 ? `${capacityGo / 1000} To` : `${capacityGo} Go`;
    const name = `${fam.brand} ${fam.family} ${capLabel} ${iface}`;
    const item = {
        id: `ssd-${slugify(`${fam.brand} ${fam.family} ${capLabel}`)}`,
        category: 'storage', name, interface: iface, capacityGo
    };
    if (matchScore(item, title) == null) return null;
    return item;
}

/* ---------- Découverte : CPU, GPU, cartes mères, alims, boîtiers, refroidissement ---------- */

// Texte simple qui garde le contenu des parenthèses (souvent socket, DDR, format…)
function plainText(text) {
    return decodeEntities(String(text)).toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/\bwi[\s-]?fi\b/g, 'wifi')
        .replace(/\b(rtx|gtx|rx)\s*(\d{3,4})(?:\s*(ti|super|xtx|xt|gre))?\b/g, (m, p, n, s) => `${p} ${n}${s ? ' ' + s : ''}`)
        .replace(/\bryzen\s*([3579])\b/g, 'ryzen $1')
        .replace(/[^a-z0-9]+/g, ' ').trim();
}

function capToken(token) {
    const special = { wifi: 'WiFi', wifi6: 'WiFi6', wifi7: 'WiFi7', icue: 'iCUE', rgb: 'RGB', argb: 'ARGB' };
    if (special[token]) return special[token];
    if (/\d/.test(token) || token.length <= 3) return token.toUpperCase();
    return token.charAt(0).toUpperCase() + token.slice(1);
}

// Ajoute les variantes présentes dans le titre (RGB, ARGB, noir…) pour que le titre corresponde bien au nom
const VARIANT_DISPLAY = { rgb: 'RGB', argb: 'ARGB', rvb: 'RVB', black: 'Black' };
function appendVariants(name, plain) {
    const have = new Set(normalize(name).split(' '));
    const extra = [];
    for (const tok of plain.split(' ')) {
        if (!VARIANT_DISPLAY[tok] || have.has(tok) || extra.includes(tok)) continue;
        extra.push(tok);
    }
    return extra.length ? `${name} ${extra.map(t => VARIANT_DISPLAY[t]).join(' ')}` : name;
}

// CPU connus : [TDP, perfScore]. Le socket et le type de RAM se déduisent de la référence.
const CPU_SKUS = {
    // AMD AM4 (non-APU)
    '3|4100': [65, 48],
    '5|4500': [65, 55],
    '5|5500f': [65, 60], // même cache que le 5500 (Guru3D : 65 W, 4,4 GHz, 16 Mo)
    '5|5500': [65, 60], '5|5500gt': [65, 61], '5|5600': [65, 68], '5|5600gt': [65, 68], '5|5600x': [65, 71], '5|5600x3d': [105, 76],
    '7|5700x': [65, 70], '7|5700': [65, 70], '7|5700x3d': [105, 78], '7|5800x': [105, 74], '7|5800x3d': [105, 80],
    '9|5900x': [105, 72], '9|5900xt': [105, 74], '9|5950x': [105, 78],
    // AMD AM5
    '5|7500f': [65, 78], '5|7600': [65, 84], '5|7600x': [105, 87], '5|7600x3d': [65, 89],
    '5|7500x3d': [65, 88], // entre 7600X et 7600X3D : TechSpot (review 3075) mesure +13 % sur le 7600X et -7 % sur le 7800X3D
    // Consommation : pages AMD, Intel et tests cités. La note est une estimation placée entre des modèles voisins.
    '5|7500': [65, 78], // comme le 7500F, avec une puce graphique (page AMD : 65 W, 5,0 GHz, 32 Mo)
    '7|7700x3d': [120, 90], // TechSpot (review 3150) : +3 % sur le 7600X3D, -7 % sur le 7800X3D
    '9|7900': [65, 86],
    '5|8400f': [65, 73], '5|9600': [65, 85], '5|9600x': [65, 87],
    '7|7700': [65, 85], '7|7700x': [105, 88], '7|7800x3d': [120, 93], '7|7900': [65, 86], '7|7900x': [170, 88], '7|7900x3d': [120, 91],
    '7|8700f': [65, 84], '7|9700x': [65, 88], '7|9800x3d': [120, 100], '7|9850x3d': [120, 103],
    '9|7900x': [170, 88], '9|7900x3d': [120, 91], '9|7950x': [170, 90], '9|7950x3d': [120, 96],
    '9|9900x': [120, 86], '9|9900x3d': [120, 92], '9|9950x': [170, 89], '9|9950x3d': [170, 100], '9|9950x3d2': [200, 100],
    // Intel LGA1700
    'i3|12100f': [58, 55], 'i3|12100': [60, 56], 'i3|13100f': [58, 58],
    'i5|12400f': [65, 66], 'i5|12400': [65, 66], 'i5|12500': [65, 68], 'i5|12600k': [125, 74], 'i5|12600kf': [125, 74],
    'i5|13400f': [65, 70], 'i5|13400': [65, 70], 'i5|13500': [65, 72], 'i5|13600k': [125, 82], 'i5|13600kf': [125, 82],
    'i5|14400f': [65, 72], 'i5|14400': [65, 72], 'i5|14500': [65, 74], 'i5|14600k': [125, 84], 'i5|14600kf': [125, 84],
    'i7|12700f': [65, 76], 'i7|14700f': [65, 86], // 65 W, un peu moins rapides que les versions K
    'i7|12700k': [125, 78], 'i7|12700kf': [125, 78], 'i7|13700k': [125, 85], 'i7|13700kf': [125, 85], 'i7|14700k': [125, 88], 'i7|14700kf': [125, 88],
    'i9|12900k': [125, 82], 'i9|12900kf': [125, 82], 'i9|13900k': [125, 88], 'i9|13900kf': [125, 88], 'i9|14900k': [125, 88], 'i9|14900kf': [125, 88],
    // Intel LGA1851
    'ultra5|225f': [65, 72], 'ultra5|225': [65, 72], 'ultra5|235': [65, 74], 'ultra5|245k': [125, 80], 'ultra5|245kf': [125, 80],
    'ultra7|265': [65, 82], 'ultra7|265k': [125, 84], 'ultra7|265kf': [125, 84],
    'ultra5|250k plus': [125, 84], 'ultra7|270k plus': [125, 88],
    'ultra9|285': [65, 85], 'ultra9|285k': [125, 86]
};

// « Tray » : le même processeur neuf, vendu sans boîte. « avec / sans ventirad » : le processeur reste le même.
function titreProcesseur(title) {
    return String(title || '').replace(/\b(?:version\s+)?tray\b/gi, ' ')
        .replace(/\b(?:avec|sans|mit|ohne)\s+(?:ventirad|k(?:ü|ue|u)hler)(?![a-z])/gi, ' ');
}

function inferCpu(titreLu) {
    const title = titreProcesseur(titreLu);
    const plain = plainText(title);
    if (/\b(pc gamer|gaming pc|ordinateur|unite centrale|portable|laptop|notebook|smartphone|tablette|carte mere|motherboard|kit|bundle|barebone|mini pc|portatil|ordenador|sobremesa|placa base|tarjeta grafica|ventilador|ventirad|refroidisseur|kuhler|kuehler|disipador)\b/.test(plain)) return null;
    let model = null;
    let key = null;
    let name = null;
    let m = plain.match(/\bryzen\s+([3579])\s+(\d{4}(?:x3d|xt|ge|gt|g|x|f)?)\b/);
    if (m) {
        model = m[2];
        key = `${m[1]}|${model}`;
        if (!CPU_SKUS[key]) return null;
        name = `AMD Ryzen ${m[1]} ${model.toUpperCase()}`;
    } else {
        m = plain.match(/\bcore\s+(i[3579]|ultra\s*[3579])\s*-?\s*(\d{3,5}[a-z]{0,2}(?: plus\b)?)\b/);
        // Titre court sans le mot « Core » : « Intel i5-12400F », « i7 14700K »
        if (!m) m = plain.match(/\b(i[3579])\s*-?\s*(\d{3,5}[a-z]{0,2})\b/);
        if (!m) return null;
        model = m[2];
        const fam = m[1].replace(/\s+/g, '');
        if (fam.startsWith('ultra')) {
            const utier = fam.replace('ultra', '');
            key = `ultra${utier}|${model}`;
            if (!CPU_SKUS[key]) return null;
            name = `Intel Core Ultra ${utier} ${model.toUpperCase().replace('PLUS', 'Plus')}`;
        } else {
            key = `${fam}|${model}`;
            if (!CPU_SKUS[key]) return null;
            name = `Intel Core ${fam}-${model.toUpperCase()}`;
        }
    }
    const [tdp, perfScore] = CPU_SKUS[key];
    let socket;
    if (key.startsWith('ultra')) socket = 'LGA1851';
    else if (/^i[3579]/.test(key)) socket = 'LGA1700';
    else socket = /^[3579]\|[1-5]/.test(key) ? 'AM4' : 'AM5';
    const ramTypes = socket === 'AM4' ? ['DDR4'] : socket === 'LGA1700' ? ['DDR4', 'DDR5'] : ['DDR5'];
    const shortModel = name.replace(/^AMD Ryzen /, 'r').replace(/^Intel Core Ultra /, 'ultra-').replace(/^Intel Core /, '');
    const item = { id: `cpu-${slugify(shortModel)}`, category: 'cpu', name, socket, ramTypes, tdp, perfScore };
    if (matchScore(item, title) == null) return null;
    return item;
}

const GPU_AIB = [
    [/\basus\b/, 'ASUS'], [/\bmsi\b/, 'MSI'], [/\bgigabyte\b/, 'Gigabyte'], [/\bsapphire\b/, 'Sapphire'],
    [/\bxfx\b/, 'XFX'], [/\bpowercolor\b/, 'PowerColor'], [/\basrock\b/, 'ASRock'], [/\bzotac\b/, 'Zotac'],
    [/\bpalit\b/, 'Palit'], [/\bgainward\b/, 'Gainward'], [/\binno3d\b/, 'Inno3D'], [/\bpny\b/, 'PNY'],
    [/\bacer\b/, 'Acer'], [/\bintel\b/, 'Intel'], [/\bmanli\b/, 'Manli'], [/\bcolorful\b/, 'Colorful'],
    [/\bsoyo\b/, 'Soyo'], [/\bleadtek\b/, 'Leadtek'], [/\bsparkle\b/, 'Sparkle'], [/\bbiostar\b/, 'Biostar'],
    [/\bafox\b/, 'AFOX'], [/\bpeladn\b/, 'Peladn'], [/\bjieshuo\b/, 'Jieshuo']
];

const GPU_CHIPS = [
    { re: /\brtx\s*5090\b/, label: 'RTX 5090', vendor: 'nvidia', tdp: 575, perf: 100, vram: [32] },
    { re: /\brtx\s*5080\b/, label: 'RTX 5080', vendor: 'nvidia', tdp: 360, perf: 76, vram: [16] },
    { re: /\brtx\s*5070\s*ti\b/, label: 'RTX 5070 Ti', vendor: 'nvidia', tdp: 300, perf: 61, vram: [16] },
    { re: /\brtx\s*5070\b/, label: 'RTX 5070', vendor: 'nvidia', tdp: 250, perf: 50, vram: [12] },
    { re: /\brtx\s*5060\s*ti\b/, label: 'RTX 5060 Ti', vendor: 'nvidia', tdp: 180, perf: 41, vram: [8, 16] },
    { re: /\brtx\s*5060\b/, label: 'RTX 5060', vendor: 'nvidia', tdp: 145, perf: 33, vram: [8] },
    { re: /\brtx\s*5050\b/, label: 'RTX 5050', vendor: 'nvidia', tdp: 130, perf: 26, vram: [8] },
    { re: /\brtx\s*4090\b/, label: 'RTX 4090', vendor: 'nvidia', tdp: 450, perf: 74, vram: [24] },
    { re: /\brtx\s*4080\s*super\b/, label: 'RTX 4080 Super', vendor: 'nvidia', tdp: 320, perf: 65, vram: [16] },
    { re: /\brtx\s*4080\b/, label: 'RTX 4080', vendor: 'nvidia', tdp: 320, perf: 63, vram: [16] },
    { re: /\brtx\s*4070\s*ti\s*super\b/, label: 'RTX 4070 Ti Super', vendor: 'nvidia', tdp: 285, perf: 57, vram: [16] },
    { re: /\brtx\s*4070\s*ti\b/, label: 'RTX 4070 Ti', vendor: 'nvidia', tdp: 285, perf: 53, vram: [12] },
    { re: /\brtx\s*4070\s*super\b/, label: 'RTX 4070 Super', vendor: 'nvidia', tdp: 220, perf: 49, vram: [12] },
    { re: /\brtx\s*4070\b/, label: 'RTX 4070', vendor: 'nvidia', tdp: 200, perf: 45, vram: [12] },
    { re: /\brtx\s*4060\s*ti\b/, label: 'RTX 4060 Ti', vendor: 'nvidia', tdp: 160, perf: 37, vram: [8, 16] },
    { re: /\brtx\s*4060\b/, label: 'RTX 4060', vendor: 'nvidia', tdp: 115, perf: 30, vram: [8] },
    // NVIDIA GeForce RTX 30 / 20 et GTX 16
    { re: /\brtx\s*3090\b/, label: 'RTX 3090', vendor: 'nvidia', tdp: 350, perf: 56, vram: [24] },
    { re: /\brtx\s*3080\s*ti\b/, label: 'RTX 3080 Ti', vendor: 'nvidia', tdp: 350, perf: 55, vram: [12] },
    { re: /\brtx\s*3080\b/, label: 'RTX 3080', vendor: 'nvidia', tdp: 320, perf: 49, vram: [10, 12], perfByVram: { 12: 52 } },
    { re: /\brtx\s*3070\s*ti\b/, label: 'RTX 3070 Ti', vendor: 'nvidia', tdp: 290, perf: 41, vram: [8] },
    { re: /\brtx\s*3070\b/, label: 'RTX 3070', vendor: 'nvidia', tdp: 220, perf: 38, vram: [8] },
    { re: /\brtx\s*3060\s*ti\b/, label: 'RTX 3060 Ti', vendor: 'nvidia', tdp: 200, perf: 33, vram: [8] },
    { re: /\brtx\s*3060\b/, label: 'RTX 3060', vendor: 'nvidia', tdp: 170, perf: 26, vram: [8, 12], perfByVram: { 8: 24 } },
    { re: /\brtx\s*3050\b/, label: 'RTX 3050', vendor: 'nvidia', tdp: 130, perf: 19, vram: [6, 8], perfByVram: { 6: 15 } },
    { re: /\brtx\s*2080\s*ti\b/, label: 'RTX 2080 Ti', vendor: 'nvidia', tdp: 250, perf: 36, vram: [11] },
    { re: /\brtx\s*2080\s*super\b/, label: 'RTX 2080 Super', vendor: 'nvidia', tdp: 250, perf: 30, vram: [8] },
    { re: /\brtx\s*2080\b/, label: 'RTX 2080', vendor: 'nvidia', tdp: 215, perf: 28, vram: [8] },
    { re: /\brtx\s*2070\s*super\b/, label: 'RTX 2070 Super', vendor: 'nvidia', tdp: 215, perf: 26, vram: [8] },
    { re: /\brtx\s*2070\b/, label: 'RTX 2070', vendor: 'nvidia', tdp: 175, perf: 24, vram: [8] },
    { re: /\brtx\s*2060\s*super\b/, label: 'RTX 2060 Super', vendor: 'nvidia', tdp: 175, perf: 23, vram: [8] },
    { re: /\brtx\s*2060\b/, label: 'RTX 2060', vendor: 'nvidia', tdp: 160, perf: 20, vram: [6, 12], perfByVram: { 12: 22 } },
    { re: /\bgtx\s*1660\s*ti\b/, label: 'GTX 1660 Ti', vendor: 'nvidia', tdp: 120, perf: 19, vram: [6] },
    { re: /\bgtx\s*1660\s*super\b/, label: 'GTX 1660 Super', vendor: 'nvidia', tdp: 125, perf: 18, vram: [6] },
    { re: /\bgtx\s*1660\b/, label: 'GTX 1660', vendor: 'nvidia', tdp: 120, perf: 17, vram: [6] },
    { re: /\bgtx\s*1650\s*super\b/, label: 'GTX 1650 Super', vendor: 'nvidia', tdp: 100, perf: 14, vram: [4] },
    { re: /\bgtx\s*1650\b/, label: 'GTX 1650', vendor: 'nvidia', tdp: 75, perf: 11, vram: [4] },
    // AMD Radeon RX 9000 / 7000 / 6000 / 5000
    { re: /\brx\s*9070\s*xt\b/, label: 'RX 9070 XT', vendor: 'amd', tdp: 304, perf: 60, vram: [16] },
    { re: /\brx\s*9070\s*gre\b/, label: 'RX 9070 GRE', vendor: 'amd', tdp: 220, perf: 47, vram: [12] },
    { re: /\brx\s*9070\b/, label: 'RX 9070', vendor: 'amd', tdp: 220, perf: 52, vram: [16] },
    { re: /\brx\s*9060\s*xt\b/, label: 'RX 9060 XT', vendor: 'amd', tdp: 160, perf: 39, vram: [8, 16] },
    { re: /\brx\s*7900\s*xtx\b/, label: 'RX 7900 XTX', vendor: 'amd', tdp: 355, perf: 60, vram: [24] },
    { re: /\brx\s*7900\s*xt\b/, label: 'RX 7900 XT', vendor: 'amd', tdp: 315, perf: 54, vram: [20] },
    { re: /\brx\s*7900\s*gre\b/, label: 'RX 7900 GRE', vendor: 'amd', tdp: 260, perf: 49, vram: [16] },
    { re: /\brx\s*7800\s*xt\b/, label: 'RX 7800 XT', vendor: 'amd', tdp: 263, perf: 44, vram: [16] },
    { re: /\brx\s*7700\s*xt\b/, label: 'RX 7700 XT', vendor: 'amd', tdp: 245, perf: 40, vram: [12] },
    { re: /\brx\s*7700\b/, label: 'RX 7700', vendor: 'amd', tdp: 170, perf: 37, vram: [12] },
    { re: /\brx\s*7600\s*xt\b/, label: 'RX 7600 XT', vendor: 'amd', tdp: 190, perf: 32, vram: [16] },
    { re: /\brx\s*7600\b/, label: 'RX 7600', vendor: 'amd', tdp: 165, perf: 28, vram: [8] },
    { re: /\brx\s*6950\s*xt\b/, label: 'RX 6950 XT', vendor: 'amd', tdp: 335, perf: 50, vram: [16] },
    { re: /\brx\s*6900\s*xt\b/, label: 'RX 6900 XT', vendor: 'amd', tdp: 300, perf: 48, vram: [16] },
    { re: /\brx\s*6800\s*xt\b/, label: 'RX 6800 XT', vendor: 'amd', tdp: 300, perf: 44, vram: [16] },
    { re: /\brx\s*6800\b/, label: 'RX 6800', vendor: 'amd', tdp: 250, perf: 39, vram: [16] },
    { re: /\brx\s*6750\s*xt\b/, label: 'RX 6750 XT', vendor: 'amd', tdp: 250, perf: 32, vram: [12] },
    { re: /\brx\s*6700\s*xt\b/, label: 'RX 6700 XT', vendor: 'amd', tdp: 230, perf: 31, vram: [12] },
    { re: /\brx\s*6700\b/, label: 'RX 6700', vendor: 'amd', tdp: 175, perf: 28, vram: [10] },
    { re: /\brx\s*6650\s*xt\b/, label: 'RX 6650 XT', vendor: 'amd', tdp: 180, perf: 26, vram: [8] },
    { re: /\brx\s*6600\s*xt\b/, label: 'RX 6600 XT', vendor: 'amd', tdp: 160, perf: 25, vram: [8] },
    { re: /\brx\s*6600\b/, label: 'RX 6600', vendor: 'amd', tdp: 132, perf: 23, vram: [8] },
    { re: /\brx\s*5700\s*xt\b/, label: 'RX 5700 XT', vendor: 'amd', tdp: 225, perf: 27, vram: [8] },
    { re: /\brx\s*5700\b/, label: 'RX 5700', vendor: 'amd', tdp: 180, perf: 25, vram: [8] },
    { re: /\brx\s*5600\s*xt\b/, label: 'RX 5600 XT', vendor: 'amd', tdp: 150, perf: 22, vram: [6] },
    { re: /\brx\s*5500\s*xt\b/, label: 'RX 5500 XT', vendor: 'amd', tdp: 130, perf: 16, vram: [4, 8], perfByVram: { 8: 17 } },
    // Intel Arc
    { re: /\barc\s*b580\b/, label: 'Arc B580', vendor: 'intel', tdp: 190, perf: 34, vram: [12] },
    { re: /\barc\s*b570\b/, label: 'Arc B570', vendor: 'intel', tdp: 150, perf: 31, vram: [10] },
    { re: /\barc\s*a770\b/, label: 'Arc A770', vendor: 'intel', tdp: 225, perf: 32, vram: [8, 16], perfByVram: { 16: 33 } },
    { re: /\barc\s*a750\b/, label: 'Arc A750', vendor: 'intel', tdp: 225, perf: 30, vram: [8] },
    { re: /\barc\s*a580\b/, label: 'Arc A580', vendor: 'intel', tdp: 185, perf: 27, vram: [8] },
    { re: /\barc\s*a380\b/, label: 'Arc A380', vendor: 'intel', tdp: 75, perf: 12, vram: [6] }
];

function inferGpu(title) {
    const plain = plainText(title);
    if (/\b(pc gamer|gaming pc|ordinateur|unite centrale|portable|laptop|notebook|tablette|smartphone|carte mere|motherboard|barebone|mini pc|waterblock|ventilateur|ventilador|ventiladores|disipador|support|soporte|adaptador|cable|ordenador|portatil|sobremesa)\b/.test(plain)) return null;
    let chip = null;
    for (const entry of GPU_CHIPS) {
        if (entry.re.test(plain)) { chip = entry; break; }
    }
    if (!chip) return null;
    let aib = null;
    for (const [re, name] of GPU_AIB) if (re.test(plain)) { aib = name; break; }
    if (!aib) return null;
    if (chip.vendor === 'intel' && /\bintel\b/.test(plain)) aib = 'Intel';
    const vramFound = new Set();
    for (const m of plain.matchAll(/\b(\d{1,2})\s*(?:go|gb|g)\b/g)) {
        const v = Number(m[1]);
        if (chip.vram.includes(v)) vramFound.add(v);
    }
    if (vramFound.size !== 1) return null;
    const vram = [...vramFound][0];
    let perfScore = chip.perf;
    if (chip.perfByVram && chip.perfByVram[vram] != null) perfScore = chip.perfByVram[vram];
    if (chip.label === 'RTX 5060 Ti' && vram === 8) perfScore = 39;
    if (chip.label === 'RX 9060 XT' && vram === 8) perfScore = 37;
    let length;
    if (/\b(3x|3 fan|3 fans|triple|trio|windforce 3x|gaming oc|suprim|aorus|nitro|red devil|hellhound|master)\b/.test(plain)) length = 315;
    else if (/\b(2x|2 fan|2 fans|dual|windforce oc|windforce 2x|pulse|swift|challenger|compact)\b/.test(plain)) length = 245;
    else length = chip.tdp >= 300 ? 320 : (chip.tdp >= 200 ? 280 : 230);
    const name = chip.vendor === 'nvidia'
        ? `${aib} GeForce ${chip.label} ${vram} Go`
        : chip.vendor === 'amd'
            ? `${aib} Radeon ${chip.label} ${vram} Go`
            : `${aib} ${chip.label} ${vram} Go`;
    const item = { id: `gpu-${slugify(name)}`, category: 'gpu', name, tdp: chip.tdp, length, perfScore };
    if (matchScore(item, title) == null) return null;
    return item;
}

const MB_CHIPSETS = [
    ['x870e', 'AM5', 'DDR5'], ['x870', 'AM5', 'DDR5'], ['b850', 'AM5', 'DDR5'], ['b840', 'AM5', 'DDR5'], ['b650e', 'AM5', 'DDR5'], ['b650', 'AM5', 'DDR5'], ['a620', 'AM5', 'DDR5'], ['x670e', 'AM5', 'DDR5'], ['x670', 'AM5', 'DDR5'],
    ['x570', 'AM4', 'DDR4'], ['b550', 'AM4', 'DDR4'], ['a520', 'AM4', 'DDR4'], ['b450', 'AM4', 'DDR4'], ['x470', 'AM4', 'DDR4'], ['x370', 'AM4', 'DDR4'], ['b350', 'AM4', 'DDR4'], ['a320', 'AM4', 'DDR4'],
    ['z890', 'LGA1851', 'DDR5'], ['b860', 'LGA1851', 'DDR5'], ['h810', 'LGA1851', 'DDR5'],
    ['z790', 'LGA1700', null], ['h770', 'LGA1700', null], ['b760', 'LGA1700', null], ['z690', 'LGA1700', null], ['h670', 'LGA1700', null], ['b660', 'LGA1700', null], ['h610', 'LGA1700', null],
    ['z590', 'LGA1200', 'DDR4'], ['h570', 'LGA1200', 'DDR4'], ['b560', 'LGA1200', 'DDR4'], ['h510', 'LGA1200', 'DDR4'], ['z490', 'LGA1200', 'DDR4'], ['h470', 'LGA1200', 'DDR4'], ['b460', 'LGA1200', 'DDR4'], ['h410', 'LGA1200', 'DDR4'],
    ['z390', 'LGA1151', 'DDR4'], ['z370', 'LGA1151', 'DDR4'], ['b365', 'LGA1151', 'DDR4'], ['b360', 'LGA1151', 'DDR4'], ['h370', 'LGA1151', 'DDR4'], ['h310', 'LGA1151', 'DDR4']
];
const MB_BRANDS = [
    [/\basus\b/, 'ASUS'], [/\bmsi\b/, 'MSI'], [/\bgigabyte\b/, 'Gigabyte'], [/\basrock\b/, 'ASRock'], [/\bbiostar\b/, 'Biostar'], [/\bnzxt\b/, 'NZXT'],
    [/\bcolorful\b/, 'Colorful'], [/\bmaxsun\b/, 'Maxsun'], [/\bjginyue\b/, 'JGINYUE'], [/\bmachinist\b/, 'Machinist'], [/\bonda\b/, 'Onda'], [/\bsoyo\b/, 'Soyo']
];
const MB_NAME_STOP = new Set(['carte', 'mere', 'motherboard', 'mainboard', 'socket', 'sock', 'sockel', 'am4', 'am5', 'lga', 'lga1700', 'lga1851', 'ddr4', 'ddr5', 'd4', 'd5', 'atx', 'matx', 'micro', 'mini', 'itx', 'pcie', 'pci', 'm2', 'usb', 'hdmi', 'displayport', 'dvi', 'vga', 'sata', 'rj45', 'lan', 'audio', 'bluetooth', 'bt', 'avec', 'sans', 'pour', 'et', 'de', 'du', 'la', 'le', 'les', 'en', 'neuf', 'new', 'boite', 'boitier', 'noir', 'blanc', 'black', 'white', 'gris', 'argent', 'promo', 'pack', 'amd', 'intel', 'argb', 'rgb', 'placa', 'base', 'madre', 'tarjeta', 'con', 'sin', 'para', 'del', 'mit', 'ohne', 'und', 'fur', 'fuer', 'with', 'without', 'for', 'and', 'schwarz', 'weiss', 'negro', 'negra', 'blanco', 'blanca', 'procesador', 'prozessor']);

export function inferMotherboard(title) {
    const plain = plainText(title);
    if (!plain) return null;
    if (/\b(pc gamer|gaming pc|ordinateur|unite centrale|portable|laptop|mini pc|barebone|serveur|server|servidor|xeon|epyc|threadripper|wr x|str5|s tr5|lga 4677|carte graphique|tarjeta grafica|barrette|memoire|memoria|alimentation|alimentacion|fuente|boitier|caja|torre|ventirad|watercooling|refrigeracion|ventilador|disipador|processeur|procesador|prozessor|cpu|bundle|kit|ordenador|portatil|sobremesa|grafikkarte|arbeitsspeicher|netzteil|gehause|gehaeuse|kuhler|kuehler)\b/.test(plain)) return null;
    let chip = null;
    for (const [key, socket, fixedRam] of MB_CHIPSETS) {
        const m = plain.match(new RegExp(`\\b${key}([a-z]{0,2})?\\b`));
        if (m) { chip = { key, socket, fixedRam, suffix: m[1] || '' }; break; }
    }
    if (!chip) return null;
    let brand = null;
    let brandIdx = -1;
    const tokens = plain.split(' ').filter(Boolean);
    for (const [re, name] of MB_BRANDS) {
        const idx = tokens.findIndex(t => re.test(t));
        if (idx >= 0) { brand = name; brandIdx = idx; break; }
    }
    if (!brand || brandIdx < 0) return null;
    let ramType = chip.fixedRam;
    if (!ramType) {
        const isD4 = /\b(ddr4|d4)\b/.test(plain);
        const isD5 = /\b(ddr5|d5)\b/.test(plain);
        if (isD4 && !isD5) ramType = 'DDR4';
        else if (isD5 && !isD4) ramType = 'DDR5';
        else return null;
    }
    let formFactor;
    if (/m/.test(chip.suffix) || /\b(micro atx|microatx|matx|m atx)\b/.test(plain)) formFactor = 'mATX';
    else if (/i/.test(chip.suffix) || /\b(mini itx|miniitx|itx)\b/.test(plain)) formFactor = 'ITX';
    else formFactor = 'ATX';
    const modelTokens = [];
    for (const tok of tokens.slice(brandIdx + 1)) {
        if (modelTokens.length >= 7) break;
        if (MB_NAME_STOP.has(tok)) { if (modelTokens.length) break; continue; }
        if (/^\d+$/.test(tok)) { if (modelTokens.length) break; continue; }
        if (/^\d+(gb|go|tb|to|mhz|w)$/.test(tok)) continue;
        modelTokens.push(tok);
    }
    const hasChip = modelTokens.some(t => t.startsWith(chip.key) && t.length <= chip.key.length + 2);
    if (!hasChip) return null;
    const name = `${brand} ${modelTokens.map(capToken).join(' ')}`;
    const item = { id: `mb-${slugify(name)}`, category: 'motherboard', name, socket: chip.socket, ramType, formFactor };
    if (matchScore(item, title) == null) return null;
    return item;
}

const PSU_BRANDS = [
    [/\bbe quiet\b/, 'be quiet!'], [/\bcooler master\b/, 'Cooler Master'], [/\blian li\b/, 'Lian Li'], [/\bsuper flower\b/, 'Super Flower'],
    [/\blc power\b/, 'LC-Power'], [/\bmars gaming\b/, 'Mars Gaming'], [/\bfractal design\b/, 'Fractal Design'],
    [/\bcorsair\b/, 'Corsair'], [/\bmsi\b/, 'MSI'], [/\bseasonic\b/, 'Seasonic'], [/\bevga\b/, 'EVGA'], [/\bthermaltake\b/, 'Thermaltake'],
    [/\bgigabyte\b/, 'Gigabyte'], [/\basus\b/, 'ASUS'], [/\bnzxt\b/, 'NZXT'], [/\bchieftec\b/, 'Chieftec'], [/\baerocool\b/, 'Aerocool'],
    [/\bantec\b/, 'Antec'], [/\bphanteks\b/, 'Phanteks'], [/\bdeepcool\b/, 'DeepCool'], [/\bsilverstone\b/, 'SilverStone'],
    [/\b(fsp|fortron)\b/, 'FSP'], [/\bkolink\b/, 'Kolink'], [/\bsharkoon\b/, 'Sharkoon'], [/\bxpg\b/, 'XPG'], [/\badata\b/, 'ADATA'], [/\bgamdias\b/, 'Gamdias'],
    [/\bsama\b/, 'SAMA'], [/\bmontech\b/, 'Montech'], [/\bxilence\b/, 'Xilence'], [/\bendorfy\b/, 'Endorfy'], [/\brosewill\b/, 'Rosewill'],
    [/\bcougar\b/, 'Cougar'], [/\braidmax\b/, 'Raidmax'], [/\btempest\b/, 'Tempest'], [/\bforgeon\b/, 'Forgeon'],
    [/\bnox\b/, 'NOX'], [/\bnfortec\b/, 'Nfortec'], [/\btacens\b/, 'Tacens'], [/\btooq\b/, 'TooQ'], [/\bslink\b/, 'SLink'],
    [/\bhiditec\b/, 'Hiditec'], [/\bkrom\b/, 'Krom'], [/\bozone\b/, 'Ozone'], [/\btalius\b/, 'Talius'], [/\bvinga\b/, 'Vinga'],
    [/\bgenesis\b/, 'Genesis'], [/\bapprox\b/, 'Approx'], [/\bregnum\b/, 'Regnum'], [/\bl link\b/, 'L-Link'], [/\bkeep out\b/, 'Keep Out'], [/\bunykach\b/, 'UNYKAch']
];
const PSU_EFF = [
    [/\b(?:titanium|titanio|titan)\b/, 'Titanium'],
    [/\b(?:platinum|platino|platin)\b/, 'Platinum'],
    [/\b(?:gold|oro)\b/, 'Gold'],
    [/\b(?:silver|plata|silber)\b/, 'Silver'],
    [/\b(?:bronze|bronce)\b/, 'Bronze']
];
const PSU_STOP = new Set(['alimentation', 'bloc', 'supply', 'modulaire', 'modular', 'fully', 'full', 'semi', 'non', 'certified', 'certifie', 'certification', '80', '80plus', 'plus', 'atx', 'atx3', 'atx30', 'atx31', 'pcie', 'pcie5', 'pcie50', 'gen5', 'gen', 'noir', 'blanc', 'black', 'white', 'new', 'neuf', 'compatible', 'pc', 'gaming', 'gamer', 'watt', 'watts', 'w', 'de', 'du', 'la', 'le', 'les', 'avec', 'et', 'pour', 'netzteil', 'ventilateur', 'rgb', 'argb', 'alimentacion', 'fuente', 'psu', 'negra', 'negro', 'blanca', 'blanco', 'ventilador', 'ventiladores', 'completamente', 'totalmente', 'modular', 'cib', 'cybenetics', 'del', 'con', 'sin', 'para', 'mit', 'ohne', 'und', 'fur', 'fuer', 'schwarz', 'weiss', 'silber', 'oro', 'plata', 'bronce', 'platino', 'titanio', 'pwm', 'atx31']);

function inferPsu(title, loose = false) {
    const plain = plainText(title);
    if (!plain) return null;
    if (/\b(onduleur|ups|usv|sai|batterie|bateria|akku|chargeur|cargador|ladegerat|cable|cabo|kabel|nappe|adaptateur|adaptador|adapter|boitier|caja|torre|gehause|gehaeuse|ventirad|watercooling|refrigeracion|ventilador|disipador|carte mere|placa base|mainboard|motherboard|carte graphique|tarjeta grafica|grafikkarte|processeur|procesador|prozessor|memoire|memoria|barrette|ssd|disque|festplatte|portatil|ordenador|sobremesa)\b/.test(plain)) return null;
    let brand = null;
    let brandMatch = null;
    for (const [re, name] of PSU_BRANDS) {
        const m = re.exec(plain);
        if (m) { brand = name; brandMatch = m; break; }
    }
    if (!brand) return null;
    const tokens = plain.split(' ').filter(Boolean);
    const watts = new Set();
    for (const tok of tokens) {
        let m = tok.match(/^(\d{3,4})(?:w|watt|watts)$/);
        if (m) { const n = Number(m[1]); if (n >= 300 && n <= 2000) watts.add(n); }
        m = tok.match(/^[a-z]{1,4}(\d{3,4})[a-z0-9]{0,4}$/);
        if (m) { const n = Number(m[1]); if (n >= 300 && n <= 2000) watts.add(n); }
        if (/^\d{3,4}$/.test(tok)) { const n = Number(tok); if (n >= 300 && n <= 2000) watts.add(n); }
    }
    if (watts.size !== 1) return null;
    const wattage = [...watts][0];
    let efficiency = null;
    for (const [re, label] of PSU_EFF) if (re.test(plain)) { efficiency = label; break; }
    if (!efficiency) return null;
    const beforeCount = plain.slice(0, brandMatch.index).split(' ').filter(Boolean).length;
    const brandTokens = brandMatch[0].split(' ').filter(Boolean).length;
    const after = tokens.slice(beforeCount + brandTokens);
    const modelTokens = [];
    for (const tok of after) {
        if (modelTokens.length >= 4) break;
        if (PSU_STOP.has(tok) || tok === 'cybenetics') { if (modelTokens.length && PSU_STOP.has(tok)) break; continue; }
        if (PSU_EFF.some(([re]) => re.test(tok))) continue;
        if (/^80/.test(tok)) continue;
        if (/^\d{3,4}w$/.test(tok) || /^\d{3,4}$/.test(tok)) continue;
        if (/^(atx|pcie|gen|v\d)/.test(tok) && tok.length <= 6) break;
        if (tok === 'or' || tok === 'et') break;
        if (modelTokens.includes(tok)) continue;
        modelTokens.push(tok);
    }
    if (!modelTokens.length) return null;
    const name = `${brand} ${modelTokens.map(capToken).join(' ')} ${wattage} W 80+ ${efficiency}`;
    const item = { id: `psu-${slugify(name)}`, category: 'psu', name, wattage, efficiency };
    if (!loose && matchScore(item, title) == null) return null;
    return item;
}

const CASE_TABLE = [
    { re: /\bq300l\b/, name: 'Cooler Master MasterBox Q300L', formFactors: ['mATX', 'ITX'], maxGpuLength: 360, maxCoolerHeight: 159, maxRadiator: 240 },
    { re: /\b3000d airflow\b/, name: 'Corsair 3000D Airflow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 360, maxCoolerHeight: 170, maxRadiator: 360 },
    { re: /\bpop air\b(?! xl\b)/, name: 'Fractal Design Pop Air', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 405, maxCoolerHeight: 170, maxRadiator: 360 },
    { re: /\bpure base 500dx\b/, name: 'be quiet! Pure Base 500DX', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 369, maxCoolerHeight: 190, maxRadiator: 360 },
    { re: /\blancool 216\b/, name: 'Lian Li Lancool 216', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 392, maxCoolerHeight: 180, maxRadiator: 360 },
    { re: /\bfractal design north\b/, name: 'Fractal Design North', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 355, maxCoolerHeight: 170, maxRadiator: 360 },
    { re: /\bnr200p\b/, name: 'Cooler Master MasterBox NR200P', formFactors: ['ITX'], maxGpuLength: 330, maxCoolerHeight: 155, maxRadiator: 280 },
    { re: /\bnr200\b/, name: 'Cooler Master MasterBox NR200', formFactors: ['ITX'], maxGpuLength: 330, maxCoolerHeight: 155, maxRadiator: 280 },
    { re: /\b4000d airflow\b/, name: 'Corsair 4000D Airflow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 360, maxCoolerHeight: 170, maxRadiator: 360 },
    { re: /\bh5 flow\b/, name: 'NZXT H5 Flow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 410, maxCoolerHeight: 170, maxRadiator: 360 },
    { re: /\bh9 flow\b/, name: 'NZXT H9 Flow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 435, maxCoolerHeight: 165, maxRadiator: 360 },
    { re: /\bo11 dynamic evo\b/, name: 'Lian Li O11 Dynamic EVO', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 426, maxCoolerHeight: 167, maxRadiator: 360 },
    { re: /\bxt pro ultra\b/, name: 'Phanteks XT Pro Ultra', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 415, maxCoolerHeight: 184, maxRadiator: 360 },
    { re: /\bair 903 max\b/, name: 'Montech AIR 903 Max', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 400, maxCoolerHeight: 180, maxRadiator: 360 },
    { re: /\btd500 mesh v2\b/, name: 'Cooler Master MasterBox TD500 Mesh V2', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 410, maxCoolerHeight: 165, maxRadiator: 360 },
    // Modèles ajoutés à la découverte automatique
    { re: /\b5000d airflow\b/, name: 'Corsair 5000D Airflow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 400, maxCoolerHeight: 170, maxRadiator: 360 },
    { re: /\bh7 flow\b/, name: 'NZXT H7 Flow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 400, maxCoolerHeight: 175, maxRadiator: 360 },
    { re: /\bh6 flow\b/, name: 'NZXT H6 Flow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 365, maxCoolerHeight: 163, maxRadiator: 360 },
    { re: /\bdefine 7\b(?! compact)/, name: 'Fractal Design Define 7', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 451, maxCoolerHeight: 185, maxRadiator: 360 },
    // Boitiers petit prix (Montech, MSI, DeepCool, Zalman, Antec...)
    { re: /\bmontech x3 mesh\b/, name: 'Montech X3 Mesh', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 305, maxCoolerHeight: 160, maxRadiator: 240 },
    { re: /\bmontech air 100 argb\b/, name: 'Montech AIR 100 ARGB', formFactors: ['mATX', 'ITX'], maxGpuLength: 330, maxCoolerHeight: 161, maxRadiator: 280 },
    { re: /\bmontech sky two gx\b/, name: 'Montech Sky Two GX', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 400, maxCoolerHeight: 168, maxRadiator: 360 },
    { re: /\bmontech king 45 pro\b/, name: 'Montech King 45 Pro', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 435, maxCoolerHeight: 187, maxRadiator: 360 },
    { re: /\bmag pano m100r pz\b/, name: 'MSI MAG PANO M100R PZ', formFactors: ['mATX', 'ITX'], maxGpuLength: 390, maxCoolerHeight: 175, maxRadiator: 360 },
    { re: /\bmag pano m110r\b/, name: 'MSI MAG PANO M110R', formFactors: ['mATX', 'ITX'], maxGpuLength: 410, maxCoolerHeight: 165, maxRadiator: 360 },
    { re: /\bmag forge m100a\b/, name: 'MSI MAG Forge M100A', formFactors: ['mATX', 'ITX'], maxGpuLength: 300, maxCoolerHeight: 160, maxRadiator: 240 },
    { re: /\bmag forge 112r\b/, name: 'MSI MAG Forge 112R', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 330, maxCoolerHeight: 160, maxRadiator: 240 },
    { re: /\bmag forge 320r airflow\b/, name: 'MSI MAG Forge 320R Airflow', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 390, maxCoolerHeight: 160, maxRadiator: 360 },
    { re: /\bcc560 v3\b/, name: 'DeepCool CC560 V3 RGB', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 370, maxCoolerHeight: 165, maxRadiator: 360 },
    { re: /\bcg330 3f\b/, name: 'DeepCool CG330 3F', formFactors: ['mATX', 'ITX'], maxGpuLength: 410, maxCoolerHeight: 164, maxRadiator: 360 },
    { re: /\bcg530 4f\b/, name: 'DeepCool CG530 4F', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 410, maxCoolerHeight: 160, maxRadiator: 360 },
    { re: /\bcg580 4f\b/, name: 'DeepCool CG580 4F', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 410, maxCoolerHeight: 176, maxRadiator: 360 },
    { re: /\bch560 digital\b/, name: 'DeepCool CH560 Digital', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 380, maxCoolerHeight: 175, maxRadiator: 360 },
    { re: /\blancool 207\b/, name: 'Lian Li LANCOOL 207', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 375, maxCoolerHeight: 180, maxRadiator: 360 },
    { re: /\bo11 dynamic mini v2\b(?! flow)/, name: 'Lian Li O11 Dynamic Mini V2', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 400, maxCoolerHeight: 160, maxRadiator: 360 },
    { re: /\bi3 neo v2\b/, name: 'Zalman i3 Neo V2', formFactors: ['ATX', 'mATX', 'ITX'], maxGpuLength: 400, maxCoolerHeight: 160, maxRadiator: 360 },
    { re: /\bp30 v2\b|\bp30 (?:black|white) v2\b/, name: 'Zalman P30 V2', formFactors: ['mATX', 'ITX'], maxGpuLength: 420, maxCoolerHeight: 173, maxRadiator: 360 },
    { re: /\bcx m2 argb\b/, name: 'Antec CX M2 ARGB', formFactors: ['mATX', 'ITX'], maxGpuLength: 345, maxCoolerHeight: 155, maxRadiator: 240 },
    { re: /\bh3 flow\b/, name: 'NZXT H3 Flow', formFactors: ['mATX', 'ITX'], maxGpuLength: 377, maxCoolerHeight: 170, maxRadiator: 280 }
];

function inferCase(title) {
    const plain = plainText(title);
    if (!plain) return null;
    if (/\b(pc gamer|gaming pc|ordinateur|unite centrale|portable|laptop|boitier externe|dock|support|soporte|souris|raton|clavier|teclado|tastatur|maus|ventilateur|ventilador|ventiladores|ordenador|portatil|sobremesa|placa base|tarjeta grafica|fuente|alimentacion|disipador|refrigeracion|mainboard|motherboard|grafikkarte|netzteil|prozessor|festplatte|ssd)\b/.test(plain)) return null;
    for (const entry of CASE_TABLE) {
        if (!entry.re.test(plain)) continue;
        const name = appendVariants(entry.name, plain);
        const item = {
            id: `case-${slugify(name)}`, category: 'case', name,
            formFactors: [...entry.formFactors], maxGpuLength: entry.maxGpuLength,
            maxCoolerHeight: entry.maxCoolerHeight, maxRadiator: entry.maxRadiator
        };
        if (matchScore(item, title) == null) return null;
        return item;
    }
    return null;
}

const COOLING_SOCKETS = ['AM4', 'AM5', 'LGA1700', 'LGA1851'];
// Hauteurs et TDP indicatifs issus des fiches fabricant (valeurs constructeur, ordre de grandeur).
// Seuls les modèles listés ici sont ajoutés/commentés automatiquement en ventirad : aucune valeur inventée.
const AIR_COOLERS = [
    { re: /\bthermalright assassin x 120 refined se\b/, name: 'Thermalright Assassin X 120 Refined SE', heightMm: 148, tdpRating: 180 },
    { re: /\bthermalright assassin king 120 se\b/, name: 'Thermalright Assassin King 120 SE', heightMm: 148, tdpRating: 180 },
    { re: /\bthermalright burst assassin 120\b/, name: 'Thermalright Burst Assassin 120', heightMm: 154, tdpRating: 245 },
    { re: /\bthermalright peerless assassin 120 se\b/, name: 'Thermalright Peerless Assassin 120 SE', heightMm: 155, tdpRating: 245 },
    { re: /\bthermalright peerless assassin 120\b/, name: 'Thermalright Peerless Assassin 120', heightMm: 155, tdpRating: 245 },
    { re: /\bthermalright phantom spirit 120 se\b/, name: 'Thermalright Phantom Spirit 120 SE', heightMm: 157, tdpRating: 280 },
    { re: /\bthermalright phantom spirit 120\b/, name: 'Thermalright Phantom Spirit 120', heightMm: 157, tdpRating: 280 },
    { re: /\bdeepcool ag400\b/, name: 'DeepCool AG400', heightMm: 150, tdpRating: 220 },
    { re: /\bdeepcool ak400 zero dark\b/, name: 'DeepCool AK400 ZERO DARK', heightMm: 155, tdpRating: 200 },
    { re: /\bdeepcool ak400\b/, name: 'DeepCool AK400', heightMm: 155, tdpRating: 200 },
    { re: /\bdeepcool ak500 zero dark\b/, name: 'DeepCool AK500 ZERO DARK', heightMm: 158, tdpRating: 240 },
    { re: /\bdeepcool ak500\b/, name: 'DeepCool AK500', heightMm: 158, tdpRating: 240 },
    { re: /\bdeepcool ak620 zero dark\b/, name: 'DeepCool AK620 ZERO DARK', heightMm: 160, tdpRating: 260 },
    { re: /\bdeepcool ak620\b/, name: 'DeepCool AK620', heightMm: 160, tdpRating: 260 },
    { re: /\barctic freezer 36 a rgb\b/, name: 'Arctic Freezer 36 A-RGB', heightMm: 159, tdpRating: 220 },
    { re: /\barctic freezer 36\b/, name: 'Arctic Freezer 36', heightMm: 159, tdpRating: 220 },
    { re: /\bbe quiet pure rock 2 fx\b/, name: 'be quiet! Pure Rock 2 FX', heightMm: 155, tdpRating: 150 },
    { re: /\bbe quiet pure rock 2\b/, name: 'be quiet! Pure Rock 2', heightMm: 155, tdpRating: 150 },
    { re: /\bbe quiet dark rock 5\b/, name: 'be quiet! Dark Rock 5', heightMm: 161, tdpRating: 210 },
    { re: /\bnoctua nh u12s redux\b/, name: 'Noctua NH-U12S redux', heightMm: 158, tdpRating: 180 },
    { re: /\bnoctua nh u12s\b/, name: 'Noctua NH-U12S', heightMm: 158, tdpRating: 180 },
    { re: /\bnoctua nh d15\b/, name: 'Noctua NH-D15', heightMm: 165, tdpRating: 220 },
    { re: /\bnoctua nh l12s\b/, name: 'Noctua NH-L12S', heightMm: 70, tdpRating: 95 },
    { re: /\bscythe fuma 3\b/, name: 'Scythe Fuma 3', heightMm: 154, tdpRating: 240 },
    { re: /\bscythe mugen 6\b/, name: 'Scythe Mugen 6', heightMm: 154, tdpRating: 240 },
    { re: /\bcooler master hyper 212 black\b/, name: 'Cooler Master Hyper 212 Black', heightMm: 152, tdpRating: 150 },
    { re: /\bcooler master hyper 212 halo\b/, name: 'Cooler Master Hyper 212 Halo', heightMm: 154, tdpRating: 150 },
    { re: /\bid cooling se 214 xt\b/, name: 'ID-Cooling SE-214-XT', heightMm: 150, tdpRating: 180 }
];
const AIO_MODELS = [
    // Familles dont la taille du radiateur est écrite dans le titre (240, 280, 360, 420)
    { re: /\bthermalright frozen notte\b/, base: 'Thermalright Frozen Notte' },
    { re: /\bthermalright frozen prism\b/, base: 'Thermalright Frozen Prism' },
    { re: /\bthermalright aqua elite\b/, base: 'Thermalright Aqua Elite' },
    { re: /\barctic liquid freezer iii\b/, base: 'Arctic Liquid Freezer III', pro: true },
    { re: /\bnzxt kraken\b/, base: 'NZXT Kraken', elite: true },
    { re: /\blian li galahad ii\b/, base: 'Lian Li Galahad II' },
    { re: /\bcooler master masterliquid\b/, base: 'Cooler Master MasterLiquid' },
    // Modèles dont la taille est dans le nom
    { re: /\bdeepcool ls520\b/, base: 'DeepCool LS520', radiatorMm: 240 },
    { re: /\bdeepcool ls720\b/, base: 'DeepCool LS720', radiatorMm: 360 },
    { re: /\bdeepcool lt520\b/, base: 'DeepCool LT520', radiatorMm: 240 },
    { re: /\bdeepcool lt720\b/, base: 'DeepCool LT720', radiatorMm: 360 },
    { re: /\bcorsair (?:icue )?(?:link )?h100i\b/, base: 'Corsair iCUE H100i', radiatorMm: 240 },
    { re: /\bcorsair (?:icue )?(?:link )?h115i\b/, base: 'Corsair iCUE H115i', radiatorMm: 280 },
    { re: /\bcorsair (?:icue )?(?:link )?h150i\b/, base: 'Corsair iCUE H150i', radiatorMm: 360 },
    // Familles récentes dont la taille du radiateur est écrite dans le titre
    { re: /\bcorsair (?:icue )?(?:link )?nautilus ii\b/, base: 'Corsair Nautilus II' },
    { re: /\bcorsair (?:icue )?(?:link )?nautilus\b/, base: 'Corsair Nautilus' },
    { re: /\bcorsair (?:icue )?(?:link )?titan\b/, base: 'Corsair iCUE LINK TITAN' },
    { re: /\bmsi mag coreliquid\b/, base: 'MSI MAG CoreLiquid' },
    { re: /\bgigabyte aorus waterforce ii\b/, base: 'Gigabyte Aorus Waterforce II' },
    { re: /\bgigabyte aorus waterforce\b/, base: 'Gigabyte Aorus Waterforce' },
    { re: /\blian li galahad ii lite\b/, base: 'Lian Li Galahad II Lite' },
    { re: /\blian li galahad\b/, base: 'Lian Li Galahad' },
    { re: /\bthermalright frozen warframe\b/, base: 'Thermalright Frozen Warframe' },
    { re: /\barctic liquid freezer ii\b/, base: 'Arctic Liquid Freezer II' }
];
export const AIO_TDP = { 120: 150, 240: 220, 280: 260, 360: 300, 420: 340 };

// Modèles dont les dimensions viennent déjà des fiches fabricant (utilisés par scripts/classifieur.mjs).
export const MODELES_CONNUS = [
    ...AIR_COOLERS.map(({ name, heightMm, tdpRating }) => ({ category: 'cooling', coolerType: 'air', name, heightMm, tdpRating })),
    ...CASE_TABLE.map(({ name, maxGpuLength, maxCoolerHeight, maxRadiator }) => ({ category: 'case', name, maxGpuLength, maxCoolerHeight, maxRadiator }))
];

function inferCooling(title) {
    const plain = plainText(title);
    if (!plain) return null;
    if (/\b(pc gamer|gaming pc|ordinateur|unite centrale|portable|laptop|notebook|boitier|pate thermique|waterblock|carte mere|carte graphique|processeur|support|sans ventilateur|ordenador|portatil|sobremesa|placa base|tarjeta grafica|fuente|alimentacion|soporte|grafikkarte|mainboard|motherboard|netzteil|festplatte|ssd|ventilador de caja|ventilador para caja|case fan|gehause lufter|gehaeuse lufter)\b/.test(plain)) return null;
    for (const entry of AIR_COOLERS) {
        if (!entry.re.test(plain)) continue;
        const name = appendVariants(entry.name, plain);
        const item = { id: `cool-${slugify(name)}`, category: 'cooling', name, coolerType: 'air', heightMm: entry.heightMm, tdpRating: entry.tdpRating, sockets: [...COOLING_SOCKETS] };
        if (matchScore(item, title) == null) return null;
        return item;
    }
    for (const entry of AIO_MODELS) {
        if (!entry.re.test(plain)) continue;
        let base = entry.base;
        if (entry.pro && /\barctic liquid freezer iii pro\b/.test(plain)) base = 'Arctic Liquid Freezer III Pro';
        if (entry.elite && /\bnzxt kraken elite\b/.test(plain)) base = 'NZXT Kraken Elite';
        let radiatorMm = entry.radiatorMm || null;
        let radLabel = radiatorMm ? String(radiatorMm) : null;
        if (!radiatorMm) {
            for (const tok of plain.split(' ')) {
                const m = tok.match(/^(120|240|280|360|420)(?:mm)?([lr])?$/);
                if (!m) continue;
                const rad = Number(m[1]);
                if (radiatorMm && radiatorMm !== rad) { radiatorMm = -1; break; }
                radiatorMm = rad;
                radLabel = tok.toUpperCase();
            }
            if (!radiatorMm || radiatorMm < 0) return null;
        }
        const name = appendVariants(entry.radiatorMm ? base : `${base} ${radLabel}`, plain);
        const item = { id: `cool-${slugify(name)}`, category: 'cooling', name, coolerType: 'aio', radiatorMm, tdpRating: AIO_TDP[radiatorMm] || 220, sockets: [...COOLING_SOCKETS] };
        if (matchScore(item, title) == null) return null;
        return item;
    }
    return null;
}

const DISCOVERY_INFER = {
    ram: inferRam,
    storage: inferSsd,
    cpu: inferCpu,
    gpu: inferGpu,
    motherboard: inferMotherboard,
    psu: inferPsu,
    case: inferCase,
    cooling: inferCooling
};

/* ============================================================
   Croissance de masse : lecture des titres des pages catalogue
   ============================================================ */

// Normalisation sans retirer les parenthèses (les kits « (2x16) » doivent rester lisibles).
function bulkNorm(text) {
    let t = stripTags(text).toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    t = t.replace(/×/g, 'x').replace(/g\.?\s*skill/g, 'gskill').replace(/western\s+digital/g, 'wd');
    t = t.replace(/(\d{1,2})\s*[x*]\s*(\d{1,3})\s*(?:go|gb|g)\b/g, '$1x$2 go');
    t = t.replace(/(\d{1,3})\s*(?:go|gb|g)\s*[x*]\s*(\d{1,2})\b/g, '$2x$1 go');
    t = t.replace(/(\d{1,3})\s*(?:tb|to)\b/g, (_, n) => `${Number(n) * 1000} go`);
    t = t.replace(/(\d{1,4})\s*(?:go|gb|g)\b/g, '$1 go');
    t = t.replace(/(\d{4,5})\s*(?:mhz|mt\/s|mt s)\b/g, '$1 ');
    t = t.replace(/ddr\s*([45])/g, 'ddr$1');
    return t.replace(/[^a-z0-9]+/g, ' ').trim();
}

// Clé de dédoublonnage qui garde la configuration mémoire « 2x16 ».
function bulkKey(name) {
    return String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/×/g, 'x').replace(/[^a-z0-9]+/g, ' ').trim();
}

const BULK_COLORS = [
    [/\b(?:schwarz|black|noir|noire|negro|negra)\b/, 'Noir'],
    [/\b(?:weiss|weiß|white|blanc|blanche|blanco|blanca)\b/, 'Blanc'],
    [/\b(?:silber|silver|argent|plateado|plateada)\b/, 'Argent'],
    [/\b(?:grau|grey|gray|gris|grise)\b/, 'Gris'],
    [/\b(?:bordeauxrot|bordeaux|rouge|red|rot|rojo|roja)\b/, 'Rouge']
];
function bulkColorLabel(plain) {
    for (const [re, label] of BULK_COLORS) if (re.test(plain)) return label;
    return '';
}
const BULK_COLOR_WORDS = new Set(['schwarz', 'black', 'noir', 'noire', 'weiss', 'weiß', 'white', 'blanc', 'blanche', 'silber', 'silver', 'argent', 'grau', 'grey', 'gray', 'gris', 'grise', 'bordeauxrot', 'bordeaux', 'rouge', 'red', 'rot', 'color']);

const BULK_RAM_BRANDS = [
    [/\bv color\b/, 'V-Color'], [/\bklevv\b/, 'KLEVV'], [/\bg ?skill\b/, 'G.Skill'], [/\bcorsair\b/, 'Corsair'],
    [/\bkingston\b/, 'Kingston'], [/\bcrucial\b/, 'Crucial'], [/\bpatriot\b/, 'Patriot'], [/\bteam ?group\b/, 'TeamGroup'],
    [/\blexar\b/, 'Lexar'], [/\bxpg\b/, 'XPG'], [/\badata\b/, 'ADATA'], [/\bsilicon power\b/, 'Silicon Power'],
    [/\bpny\b/, 'PNY'], [/\bgeil\b/, 'GeIL'], [/\boloy\b/, 'OLOy'], [/\bneo forza\b/, 'Neo Forza'], [/\btranscend\b/, 'Transcend'],
    [/\bsamsung\b/, 'Samsung'], [/\bmicron\b/, 'Micron'], [/\bapacer\b/, 'Apacer'], [/\bgoodram\b/, 'GoodRAM'], [/\bmushkin\b/, 'Mushkin'],
    [/\bpredator\b/, 'Predator'], [/\bacer\b/, 'Acer'], [/\bhp\b/, 'HP'], [/\btimetec\b/, 'Timetec'], [/\bnetac\b/, 'Netac'], [/\bjuhor\b/, 'JUHOR'],
    [/\bkingbank\b/, 'KingBank'], [/\bkllisre\b/, 'Kllisre'], [/\bgudga\b/, 'GUDGA'], [/\bgigastone\b/, 'Gigastone'], [/\bhyperx\b/, 'HyperX'],
    [/\bkimtigo\b/, 'Kimtigo'], [/\batermiter\b/, 'Atermiter'], [/\bgloway\b/, 'Gloway'], [/\bforgeon\b/, 'Forgeon'], [/\btempest\b/, 'Tempest']
];
const BULK_RAM_STOP = new Set(['ddr3', 'ddr4', 'ddr5', 'ram', 'dimm', 'udimm', 'cudimm', 'rdimm', 'lrdimm', 'sodimm', 'so', 'cl', 'mhz', 'mt', 'xmp', 'expo', 'jedec', 'intel', 'amd', 'kit', 'single', 'dual', 'quad', 'octa', 'channel', 'uhs', 'rgb', 'argb', 'rvt', 'go', 'gb', 'to', 'tb', 'ecc', 'reg', 'registered', 'buffered', 'non', 'for', 'pour', 'mit', 'und', 'and', 'with', 'avec', 'de', 'du', 'la', 'le', 'les', 'series', 'new', 'neu', 'neuf', 'bulk', 'oem', 'tray', 'low', 'profile', 'heatsink', 'dissipateur', 'arbeitsspeicher', 'speicher', 'memory', 'memoire', 'barrette', 'barrettes', 'schwarz', 'weiss', 'weiss', 'white', 'black', 'noir', 'blanc', 'bleu', 'blue', 'rouge', 'red', 'memoria', 'modulo', 'modulos', 'con', 'sin', 'para', 'del', 'ohne', 'fur', 'fuer', 'negro', 'negra', 'blanco', 'blanca', 'ordenador', 'portatil', 'laptop', 'notebook', 'servidor', 'server']);

function inferBulkRam(title, cand = {}) {
    const t = bulkNorm(title);
    const plainRam = plainText(title);
    if (/\b(pc gamer|pc gaming|gaming pc|ordinateur|unite centrale|pc portable|portable|tour gamer|config gamer|pack gamer|vist pc)\b/.test(plainRam)) return null;
    const has4 = /\bddr4\b/.test(t);
    const has5 = /\bddr5\b/.test(t);
    if (has4 === has5 || /\bddr3\b/.test(t)) return null;
    // ECC, RDIMM, NECC (HP Necc…), kits serveur : hors grand public.
    if (/\b(ecc|necc|rdimm|lrdimm|registered|buffered|server|serveur|externe|external|micro sd|carte memoire|heatsink|dissipateur)\b/.test(t.replace(/\bnon[ -]?ecc\b/g, ''))) return null;
    const type = has5 ? 'DDR5' : 'DDR4';
    let modules = 0, per = 0, total = 0;
    const kitM = t.match(/(?:^|\s)(\d)\s*x\s*(\d{1,3})\s*go\b/);
    if (kitM) {
        modules = Number(kitM[1]); per = Number(kitM[2]); total = modules * per;
    } else {
        const caps = [...new Set([...t.matchAll(/(?:^|\s)(\d{1,4})\s*go\b/g)].map(m => Number(m[1])))];
        if (caps.length !== 1) return null;
        total = caps[0];
        const kitWord = t.match(/\b(single|dual|quad|octa)\b/);
        if (kitWord) {
            modules = { single: 1, dual: 2, quad: 4, octa: 8 }[kitWord[1]];
            if (total % modules) return null;
            per = total / modules;
        } else {
            // Rien dans le titre : l'adresse de la boutique le dit parfois. Sinon, nombre inconnu, jamais supposé.
            modules = barrettesOffre(cand, total);
            per = modules ? total / modules : total;
        }
    }
    if ((modules !== null && (modules < 1 || modules > 4)) || per < 4 || per > 128 || total < 8 || total > 256) return null;
    const minSpeed = type === 'DDR4' ? 2133 : 4000;
    const maxSpeed = type === 'DDR4' ? 4400 : 9000;
    const speeds = [...new Set([...t.matchAll(/(?:^|\s)(\d{4})(?=\s|$)/g)].map(m => Number(m[1])).filter(n => n >= minSpeed && n <= maxSpeed))];
    if (speeds.length !== 1) return null;
    const speed = speeds[0];
    const sodimm = /\b(so dimm|sodimm|notebook|portable|laptop|portatil|ordenador portatil)\b/.test(t);
    let brand = null, brandRe = null;
    for (const [re, label] of BULK_RAM_BRANDS) {
        if (re.test(t)) { brand = label; brandRe = re; break; }
    }
    if (!brand) return null;
    const bm = brandRe.exec(t);
    const rest = t.slice(bm.index + bm[0].length).split(' ').filter(Boolean);
    const model = [];
    const seriesToks = new Set(['z5', 's5', 'm5', 'd5', 'pc5', 't5']);
    for (const tok of rest) {
        if (model.length >= 5) break;
        if (tok.length < 2) continue;
        if (BULK_RAM_STOP.has(tok) || BULK_COLOR_WORDS.has(tok) || /^\d+$/.test(tok) || /^\d+x\d+$/.test(tok) || /^(?:c|cl)\d{1,2}$/.test(tok) || /^\d+go$/.test(tok)) { if (model.length) break; else continue; }
        if (/[a-z]/.test(tok) && /\d/.test(tok) && !seriesToks.has(tok)) { if (model.length) break; else continue; }
        if (tok.length >= 5 && /^[a-z]+$/.test(tok) && (tok.match(/[aeiou]/g) || []).length <= 1) { if (model.length) break; else continue; }
        model.push(tok);
    }
    const modelLabel = model.map(capToken).join(' ');
    const name = `${brand}${modelLabel ? ' ' + modelLabel : ''} ${total} Go${modules ? ` (${modules}×${per})` : ''} ${type} ${speed}${sodimm ? ' SODIMM' : ''}`;
    return {
        id: `ram-${slugify(`${brand} ${modelLabel} ${type} ${total} ${speed}${sodimm ? ' sodimm' : ''}`)}`,
        category: 'ram', name, type, capacityGo: total, modules, speed, formFactor: sodimm ? 'SODIMM' : 'DIMM'
    };
}

const BULK_SSD_BRANDS = [
    [/\bsamsung\b/, 'Samsung'], [/\bwd\b/, 'WD'], [/\bcrucial\b/, 'Crucial'], [/\bkingston\b/, 'Kingston'], [/\bcorsair\b/, 'Corsair'],
    [/\bsandisk\b/, 'SanDisk'], [/\blexar\b/, 'Lexar'], [/\bseagate\b/, 'Seagate'], [/\bteam ?group\b/, 'TeamGroup'], [/\bpatriot\b/, 'Patriot'],
    [/\bkioxia\b/, 'Kioxia'], [/\bxpg\b/, 'ADATA'], [/\badata\b/, 'ADATA'], [/\bmsi\b/, 'MSI'], [/\bpredator\b/, 'Acer'], [/\bacer\b/, 'Acer'],
    [/\bsilicon power\b/, 'Silicon Power'], [/\bfanxiang\b/, 'Fanxiang'], [/\bnetac\b/, 'Netac'], [/\bcusu\b/, 'CUSU'], [/\bjazer\b/, 'Jazer'],
    [/\bjuhor\b/, 'JUHOR'], [/\bverbatim\b/, 'Verbatim'], [/\bpny\b/, 'PNY'], [/\btranscend\b/, 'Transcend'], [/\bsolidigm\b/, 'Solidigm'],
    [/\bsabrent\b/, 'Sabrent'], [/\bnextorage\b/, 'Nextorage'], [/\bangelbird\b/, 'Angelbird'], [/\baorus\b/, 'Gigabyte'], [/\bgigabyte\b/, 'Gigabyte'],
    [/\bhp\b/, 'HP'], [/\bintenso\b/, 'Intenso'], [/\bemtec\b/, 'Emtec'], [/\bgoodram\b/, 'GoodRAM'], [/\bsk hynix\b/, 'SK hynix']
];
const BULK_SSD_STOP = new Set(['ssd', 'nvme', 'sata', 'pcie', 'pci', 'express', 'interne', 'internal', 'solid', 'state', 'drive', 'disque', 'dur', 'zoll', 'typ', 'm2', 'm', 'gen', 'gen3', 'gen4', 'gen5', 'mhz', 'mb', 's', 'go', 'gb', 'series', 'serie', 'gamme', 'famille', 'edition', 'nouveau', 'new', 'with', 'avec', 'sans', 'pour', 'de', 'du', 'la', 'le', 'les', 'disco', 'duro', 'rigido', 'solido', 'unidad', 'almacenamiento', 'memoria', 'interno', 'interna', 'externo', 'externa', 'portatil', 'con', 'sin', 'para', 'del', 'mit', 'ohne', 'und', 'fur', 'fuer', 'negro', 'negra', 'blanco', 'blanca', 'festplatte', 'interne', 'and', 'for']);
const BULK_SSD_CAPS = new Set([120, 128, 240, 250, 256, 480, 500, 512, 1000, 2000, 4000, 8000]);

function inferBulkSsd(title) {
    const plainSsd = plainText(title);
    if (/\b(pc gamer|pc gaming|gaming pc|ordinateur|unite centrale|pc portable|portable|tour gamer|config gamer|pack gamer|vist pc)\b/.test(plainSsd)) return null;
    const t = bulkNorm(title);
    if (!/\b(ssd|nvme)\b/.test(t) && !/\bm 2\b/.test(t) && !/\b2 5\b/.test(t)) return null;
    if (/\b(ddr4|ddr5|ram|memoire|memory|hdd|disque dur|disco rigido|festplatte|hard drive|graveur|lecteur|boitier|dock|adaptateur|adaptador|carte memoire|tarjeta de memoria|micro sd|memoria usb|pendrive|externe|external|externo|externa|portable|portatil|usb|3 5|intellipower|barracuda|ironwolf|skyhawk|wd red)\b/.test(t)) return null;
    if (/\b(so dimm|sodimm|heatsink|dissipateur|radiateur|rgb|argb|rvb)\b/.test(t)) return null;
    let iface = null;
    if (/\bsata\b/.test(t)) iface = 'SATA';
    else if (/\b(nvme|pcie)\b/.test(t) || /\bm 2\b/.test(t)) iface = 'NVMe';
    else if (/\b2 5\b/.test(t) && !/\bm 2\b/.test(t)) iface = 'SATA';
    else return null;
    const caps = [...new Set([...t.matchAll(/(?:^|\s)(\d{3,4})\s*go\b/g)].map(m => Number(m[1])))];
    if (caps.length !== 1 || !BULK_SSD_CAPS.has(caps[0])) return null;
    const capacityGo = caps[0];
    let brand = null, brandRe = null;
    for (const [re, label] of BULK_SSD_BRANDS) {
        if (re.test(t)) { brand = label; brandRe = re; break; }
    }
    if (!brand) return null;
    const bm = brandRe.exec(t);
    const rest = t.slice(bm.index + bm[0].length).split(' ').filter(Boolean);
    const model = [];
    for (let i = 0; i < rest.length; i++) {
        const tok = rest[i];
        if (model.length >= 4) break;
        if (BULK_SSD_STOP.has(tok)) {
            if (tok === 'm' && rest[i + 1] === '2') break;
            if (model.length) break;
            continue;
        }
        if (tok === '2' && rest[i + 1] === '5') break;
        if (/^\d+go$/.test(tok)) break;
        if (/^\d+$/.test(tok)) {
            const n = Number(tok);
            if (BULK_SSD_CAPS.has(n) || Number.isInteger(n / 1000) || /^(go|to|tb|gb)$/.test(rest[i + 1] || '') || tok.length <= 2) break;
            if ((tok.length === 3 || tok.length === 4) && n >= 100 && !model.length) { model.push(tok); continue; }
            if (tok.length === 3 && model.length && n >= 100) break;
            continue;
        }
        model.push(tok);
    }
    if (!model.length) return null;
    const modelLabel = model.map(capToken).join(' ');
    const capLabel = capacityGo >= 1000 ? `${capacityGo / 1000} To` : `${capacityGo} Go`;
    const name = `${brand} ${modelLabel} ${capLabel} ${iface}`;
    return { id: `ssd-${slugify(name)}`, category: 'storage', name, interface: iface, capacityGo };
}

const BULK_GPU_REJECT = /\b(halterung|support|soporte|halter|guard|wasserblock|waterblock|backplate|ventilateur|ventilador|ventiladores|lufter|ventirad|disipador|kabel|cable|adapter|adaptador|riser|dock|egpu|boitier|mini pc|pc gamer|pc gaming|gaming pc|vist pc|notebook|laptop|portable|portatil|ordenador|sobremesa|unite centrale|pc portable|pc fixe|pc de bureau|config gamer|pack gamer|tour gamer|komplett pc|fertig pc|pc system|workstation pc|server|serveur)\b/;
// Variantes de modèle reconnues pour les noms de cartes graphiques (évite les mots marketing des longs titres).
const BULK_GPU_VARIANT_WORDS = new Set(['dual', 'trio', 'ventus', 'tuf', 'rog', 'strix', 'prime', 'proart', 'astral', 'expedition', 'phoenix', 'turbo', 'low', 'profile', 'oc', 'se', 'eagle', 'windforce', 'aero', 'aorus', 'master', 'elite', 'gaming', 'gamer', 'trinity', 'amp', 'extreme', 'xtreme', 'solid', 'core', 'edge', 'twin', 'twint', 'x2', 'x3', '2x', '3x', 'x', 'ichill', 'compact', 'ghost', 'stormx', 'verto', 'jetstream', 'python', 'phantom', 'pulse', 'nitro', 'pure', 'swift', 'challenger', 'steel', 'legend', 'reaper', 'hellhound', 'fighter', 'red', 'devil', 'spectral', 'merc', 'magnetic', 'air', 'qick', 'speedster', 'taichi', 'creator', 'mercury', 'liquid', 'hybrid', 'ice', 'stealth', 'suprim', 'lightning', 'shadow', 'inspire', 'slim', 'gamingpro', 'evo', 'eco', 'plus', 'max', 'ultra', 'pro', 'classic', 'infinity', 'mystic', 'v2', 'v3', 'ii', 'iii', 'mini', 'itx']);
// Mots génériques retirés du nom ; les noms de variante (Dual, Ventus, TUF, Gaming, OC, Low Profile…) restent.
const BULK_GPU_GENERIC = new Set(['geforce', 'radeon', 'nvidia', 'amd', 'intel', 'graphics', 'grafikkarte', 'carte', 'graphique', 'gpu', 'rtx', 'gtx', 'rx', 'arc', 'ti', 'super', 'xt', 'xtx', 'xtr', 'gre', 'gddr', 'gddr3', 'gddr4', 'gddr5', 'gddr6', 'gddr7', 'memory', 'memoire', 'vram', 'mb', 'go', 'gb', 'g', 'pcie', 'pci', 'express', 'displayport', 'dp', 'hdmi', 'dvi', 'vga', 'boost', 'clock', 'mhz', 'ghz', 'series', 'edition', 'founders', 'lhr', 'rev', 'neu', 'new', 'neuf', 'bulk', 'box', 'retail', 'oem']);

function inferBulkGpu(title) {
    const plain = plainText(title);
    if (!plain || BULK_GPU_REJECT.test(plain)) return null;
    let chip = null;
    for (const entry of GPU_CHIPS) {
        if (entry.re.test(plain)) { chip = entry; break; }
    }
    if (!chip) return null;
    let aib = null;
    for (const [re, name] of GPU_AIB) if (re.test(plain)) { aib = name; break; }
    if (chip.vendor === 'intel' && /\bintel\b/.test(plain)) aib = 'Intel';
    if (!aib) return null;
    const vramFound = new Set();
    for (const m of plain.matchAll(/(?:^|\s)(\d{3,5})\s*mb(?=\s|$)/g)) {
        const v = Number(m[1]);
        if (v >= 1024 && v % 1024 === 0 && chip.vram.includes(v / 1024)) vramFound.add(v / 1024);
    }
    for (const m of plain.matchAll(/(?:^|\s)(\d{1,2})\s*(?:go|gb|g)(?=\s|$)/g)) {
        const v = Number(m[1]);
        if (chip.vram.includes(v)) vramFound.add(v);
    }
    if (vramFound.size !== 1) return null;
    const vram = [...vramFound][0];
    let perfScore = chip.perf;
    if (chip.perfByVram && chip.perfByVram[vram] != null) perfScore = chip.perfByVram[vram];
    if (chip.label === 'RTX 5060 Ti' && vram === 8) perfScore = 39;
    if (chip.label === 'RX 9060 XT' && vram === 8) perfScore = 37;
    const color = bulkColorLabel(plain);
    const chipWords = new Set(chip.label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean));
    const aibWords = new Set(aib.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean));
    const variant = [];
    const plainToks = plain.split(' ').filter(Boolean);
    for (let i = 0; i < plainToks.length; i++) {
        const tok = plainToks[i];
        if (!tok || tok.length < 2) continue;
        if (!BULK_GPU_VARIANT_WORDS.has(tok)) continue;
        if (['2x', '3x', 'x2', 'x3'].includes(tok) && /^(displayport|dp|hdmi|dvi|usb|fan|fans|slot|slots|pcie)$/.test(plainToks[i + 1] || '')) continue;
        if ((aibWords.has(tok) || chipWords.has(tok)) && !['gaming', 'master', 'core', 'prime', 'pure', 'ice', 'air'].includes(tok)) continue;
        if (!variant.includes(tok)) variant.push(tok);
    }
    const variantLabel = [...variant.slice(0, 6).map(capToken), ...(color ? [color] : [])].join(' ');
    const base = chip.vendor === 'nvidia' ? `${aib} GeForce ${chip.label}` : chip.vendor === 'amd' ? `${aib} Radeon ${chip.label}` : `${aib} ${chip.label}`;
    const name = `${base}${variantLabel ? ' ' + variantLabel : ''} ${vram} Go`;
    let length;
    if (/\b(low profile)\b/.test(plain)) length = null;
    else if (/\b(3x|3 fan|3 fans|triple|trio|windforce 3x|gaming oc|suprim|aorus|nitro|red devil|hellhound|master)\b/.test(plain)) length = 315;
    else if (/\b(2x|2 fan|2 fans|dual|windforce oc|windforce 2x|pulse|swift|challenger|compact)\b/.test(plain)) length = 245;
    else length = chip.tdp >= 300 ? 320 : (chip.tdp >= 200 ? 280 : 230);
    return { id: `gpu-${slugify(name)}`, category: 'gpu', name, tdp: chip.tdp, length, perfScore, vramGo: vram };
}

const BULK_MB_CHIPSETS = [
    ...MB_CHIPSETS,
    ['x370', 'AM4', 'DDR4'], ['b350', 'AM4', 'DDR4'], ['a320', 'AM4', 'DDR4'],
    ['z590', 'LGA1200', 'DDR4'], ['h570', 'LGA1200', 'DDR4'], ['b560', 'LGA1200', 'DDR4'], ['h510', 'LGA1200', 'DDR4'],
    ['z490', 'LGA1200', 'DDR4'], ['h470', 'LGA1200', 'DDR4'], ['b460', 'LGA1200', 'DDR4'], ['h410', 'LGA1200', 'DDR4'],
    ['z390', 'LGA1151', 'DDR4'], ['z370', 'LGA1151', 'DDR4'], ['b365', 'LGA1151', 'DDR4'], ['b360', 'LGA1151', 'DDR4'], ['h370', 'LGA1151', 'DDR4'], ['h310', 'LGA1151', 'DDR4']
];
const BULK_MB_BRANDS = [
    ...MB_BRANDS,
    [/\bcolorful\b/, 'Colorful'], [/\bmaxsun\b/, 'Maxsun'], [/\bjginyue\b/, 'JGINYUE'], [/\bmachinist\b/, 'Machinist'], [/\bond\b/, 'Onda'], [/\bsoyo\b/, 'Soyo']
];

function inferBulkMotherboard(title) {
    const strict = inferMotherboard(title);
    if (strict) return strict;
    if (/\s\+\s/.test(String(title))) return null;
    const plain = plainText(title);
    if (!plain) return null;
    if (/\b(pc gamer|gaming pc|ordinateur|unite centrale|portable|laptop|mini pc|barebone|serveur|server|servidor|xeon|epyc|threadripper|wr x|str5|s tr5|carte graphique|tarjeta grafica|barrette|memoire|memoria|alimentation|alimentacion|fuente|boitier|caja|torre|ventirad|watercooling|refrigeracion|ventilador|disipador|processeur|procesador|prozessor|cpu|bundle|kit|update|bios|uefi|kuhler|kuehler|cooler|halterung|support|soporte|netzteil|gehause|gehaeuse|ssd|disque|riser|adaptateur|dock|hub|switch|capteur|ecran|display|frame|oc frame|kabel|cable|thermal|paste|pate|bracket|adapter|ventilateur|lufter|lüfter|wasserkuhl|ordenador|portatil|sobremesa|grafikkarte|arbeitsspeicher)\b/.test(plain)) return null;
    if (!/\b(mainboard|motherboard|carte mere|carte mère|mb|placa base|placa madre|tarjeta madre|hauptplatine)\b/.test(plain) && !/\b(atx|micro atx|microatx|matx|mini itx|miniitx|itx|sockel|socket|am4|am5|lga)\b/.test(plain)) return null;
    let chip = null;
    for (const [key, socket, fixedRam] of BULK_MB_CHIPSETS) {
        const m = plain.match(new RegExp(`\\b${key}([a-z]{0,2})?\\b`));
        if (m) { chip = { key, socket, fixedRam, suffix: m[1] || '' }; break; }
    }
    if (!chip) return null;
    let brand = null, brandIdx = -1;
    const tokens = plain.split(' ').filter(Boolean);
    for (const [re, name] of BULK_MB_BRANDS) {
        const idx = tokens.findIndex(t => re.test(t));
        if (idx >= 0) { brand = name; brandIdx = idx; break; }
    }
    if (!brand) return null;
    let ramType = chip.fixedRam;
    if (!ramType) {
        const isD4 = /\b(ddr4|d4)\b/.test(plain);
        const isD5 = /\b(ddr5|d5)\b/.test(plain);
        if (isD4 && !isD5) ramType = 'DDR4';
        else if (isD5 && !isD4) ramType = 'DDR5';
        else return null;
    }
    let formFactor = 'ATX';
    if (/m/.test(chip.suffix) || /\b(micro atx|microatx|matx|m atx)\b/.test(plain)) formFactor = 'mATX';
    else if (/i/.test(chip.suffix) || /\b(mini itx|miniitx|itx)\b/.test(plain)) formFactor = 'ITX';
    const modelTokens = [];
    for (const tok of tokens.slice(brandIdx + 1)) {
        if (modelTokens.length >= 7) break;
        if (MB_NAME_STOP.has(tok)) { if (modelTokens.length) break; continue; }
        if (/^\d+$/.test(tok)) { if (modelTokens.length) break; continue; }
        if (/^\d+(gb|go|tb|to|mhz|w)$/.test(tok)) continue;
        if (/^(mainboard|motherboard|edition|neu|new)$/.test(tok)) { if (modelTokens.length) break; continue; }
        modelTokens.push(tok);
    }
    const hasChip = modelTokens.some(t => t.startsWith(chip.key) && t.length <= chip.key.length + 2);
    if (!hasChip) return null;
    const name = `${brand} ${modelTokens.map(capToken).join(' ')}`;
    return { id: `mb-${slugify(name)}`, category: 'motherboard', name, socket: chip.socket, ramType, formFactor };
}

function inferBulkPsu(title) {
    const plain = plainText(title);
    if (!plain) return null;
    if (!/\b(netzteil|alimentation|alim|alimentacion|fuente|power supply|psu|stromversorgung)\b/.test(plain)) return null;
    if (/\b(extern|externe|externo|externa|nuc|dc|wandlerplatine|htpc|thin|mini|1u|2u|flex|server|serveur|servidor|redondant|redundant|pico|adapter|adaptateur|adaptador|chargeur|cargador|ladegerat|onduleur|ups|usv|sai|batterie|bateria|akku|ventilateur|ventilador|ventiladores|lufter|lüfter|boitier|case|caja|torre|gehause|gehaeuse|kuhler|cooler|disipador|refrigeracion|mainboard|carte mere|placa base|motherboard|ordinateur|ordenador|portable|portatil|sobremesa|grafikkarte|tarjeta grafica|prozessor|procesador|festplatte|ssd)\b/.test(plain)) return null;
    let cleanTitle = String(title).replace(/(?<!\d)(\d)[.](?=\d{3}(?:\s*(?:w\b|watt)))/gi, '$1');
    cleanTitle = cleanTitle.replace(/\b80\s*plus\b/gi, '80+');
    const item = inferPsu(cleanTitle, true);
    if (!item || !(Number(item.wattage) >= 300 && Number(item.wattage) <= 2000)) return null;
    return item;
}

const BULK_CASE_BRANDS = [
    [/\btempest\b/, 'Tempest'], [/\bforgeon\b/, 'Forgeon'], [/\bnox\b/, 'NOX'],
    [/\bcooler master\b/, 'Cooler Master'], [/\bbe quiet\b/, 'be quiet!'], [/\bfractal design\b/, 'Fractal Design'], [/\blian li\b/, 'Lian Li'],
    [/\bsilverstone\b/, 'SilverStone'], [/\bgeometric future\b/, 'Geometric Future'], [/\bcorsair\b/, 'Corsair'], [/\bnzxt\b/, 'NZXT'],
    [/\bphanteks\b/, 'Phanteks'], [/\bmontech\b/, 'Montech'], [/\bmsi\b/, 'MSI'], [/\basus\b/, 'ASUS'], [/\bgigabyte\b/, 'Gigabyte'],
    [/\bdeepcool\b/, 'DeepCool'], [/\bzalman\b/, 'Zalman'], [/\bantec\b/, 'Antec'], [/\bthermaltake\b/, 'Thermaltake'], [/\bjonsbo\b/, 'Jonsbo'],
    [/\bhyte\b/, 'HYTE'], [/\btryx\b/, 'TRYX'], [/\bsharkoon\b/, 'Sharkoon'], [/\bkolink\b/, 'Kolink'], [/\baerocool\b/, 'Aerocool'],
    [/\bchieftec\b/, 'Chieftec'], [/\bxpg\b/, 'XPG'], [/\bsama\b/, 'SAMA'], [/\bmars gaming\b/, 'Mars Gaming'], [/\bfsp\b/, 'FSP'],
    [/\bin win\b/, 'In Win'], [/\bakasa\b/, 'Akasa'], [/\bcougar\b/, 'Cougar'],
    [/\blc power\b/, 'LC-Power'], [/\bdarkflash\b/, 'DarkFlash'], [/\bgembird\b/, 'Gembird'], [/\binter tech\b/, 'Inter-Tech'],
    [/\bcooltek\b/, 'Cooltek'], [/\bnanoxia\b/, 'Nanoxia'], [/\braijintek\b/, 'Raijintek'], [/\briotoro\b/, 'Riotoro'],
    [/\bms tech\b/, 'MS-Tech'], [/\btechsolo\b/, 'Techsolo'], [/\benermax\b/, 'Enermax'], [/\bsilverstone\b/, 'SilverStone'],
    [/\bnfortec\b/, 'Nfortec'], [/\btalius\b/, 'Talius'], [/\bvandili\b/, 'Vandili'], [/\bbalam\b/, 'Balam'], [/\bthunderx3\b/, 'ThunderX3'],
    [/\bhiditec\b/, 'Hiditec'], [/\bvinga\b/, 'Vinga'], [/\bgenesis\b/, 'Genesis'], [/\bapprox\b/, 'Approx'], [/\bregnum\b/, 'Regnum'],
    [/\bl link\b/, 'L-Link'], [/\bkeep out\b/, 'Keep Out'], [/\bunykach\b/, 'UNYKAch'], [/\bkrom\b/, 'Krom'], [/\bozone\b/, 'Ozone'], [/\balurin\b/, 'Alurin']
];
const BULK_CASE_STOP = new Set(['pc', 'gehause', 'gehaeuse', 'case', 'tower', 'midi', 'big', 'full', 'mid', 'micro', 'mini', 'atx', 'eatx', 'itx', 'matx', 'tempered', 'glass', 'mesh', 'argb', 'rgb', 'schwarz', 'weiss', 'white', 'black', 'silber', 'silver', 'grau', 'grey', 'gray', 'noir', 'blanc', 'argent', 'gris', 'mit', 'ohne', 'inklusive', 'inkl', 'fenster', 'window', 'usb', 'oem', 'ucff', 'und', 'and', 'with', 'avec', 'de', 'du', 'la', 'le', 'les', 'fur', 'fuer', 'pour', 'caja', 'torre', 'chasis', 'semitorre', 'miditorre', 'minitorre', 'cristal', 'templado', 'templada', 'lateral', 'vidrio', 'acrilico', 'ordenador', 'incluida', 'incluido', 'con', 'sin', 'para', 'negro', 'negra', 'blanco', 'blanca', 'semi', 'kit', 'soporte', 'ventilador']);

export function inferBulkCase(title, cand) {
    if (/\s\+\s/.test(String(title))) return null;
    const plain = plainText(title);
    if (!plain) return null;
    const hasCaseWord = /\b(gehause|gehaeuse|case|tower|boitier|caja|torre|chasis|semitorre|miditorre|minitorre)\b/.test(plain);
    // Titres espagnols sans le mot « caja » : acceptés seulement sur une page catégorie boîtier avec un format explicite.
    if (!hasCaseWord && !(cand && cand.categoryHint === 'case' && /\b(e atx|eatx|atx|micro atx|microatx|matx|mini itx|miniitx|itx)\b/.test(plain))) return null;
    if (/\b(kabel|cable|cabo|adapter|adaptador|halterung|support|soporte|riser|netzteil|fuente|alimentacion|mainboard|motherboard|placa base|tarjeta grafica|grafikkarte|cpu|kuhler|kuehler|cooler|wasserkuhl|watercool|upgrade|kit|zubehor|ersatz|dammung|staubfilter|paneel|panel|sleeve|bracket|dock|notebook|laptop|portatil|ordenador|sobremesa|portable|unite centrale|komplett|fertig|bundle|ucff|oem|barebone|mini pc|nas system|turing|tray|tinker board|raspberry pi|orange pi|banana pi|single board|nano pi|rock pi|development board|carte de developpement|raton|teclado|tastatur|maus|disipador|refrigeracion|prozessor|festplatte|ssd)\b/.test(plain)) return null;
    if (/\b(lot|pack|set|trio)\s+(de\s+)?\d*\s*(ventilateurs?|fans?|lufter)\b/.test(plain) || /^(ventilateur|ventilateurs|fan|fans|lufter|lüfter)\b/.test(plain)) return null;
    const color = bulkColorLabel(plain);
    const tableItem = inferCase(title);
    if (tableItem) {
        const name = color ? `${tableItem.name} ${color}` : tableItem.name;
        return { ...tableItem, id: `case-${slugify(name)}`, name };
    }
    let formFactors;
    if (/\b(e atx|eatx|atx|midi tower|mid tower|big tower|full tower|semitorre|miditorre|torre media|midtower|bigtower|fulltower)\b/.test(plain)) formFactors = ['ATX', 'mATX', 'ITX'];
    else if (/\b(micro atx|microatx|matx|m atx|micro tower|mini tower)\b/.test(plain)) formFactors = ['mATX', 'ITX'];
    else if (/\b(mini itx|miniitx|itx|mini gehause|mini gehäuse|mini case)\b/.test(plain)) formFactors = ['ITX'];
    else if (cand && Array.isArray(cand.formHint) && cand.formHint.length) formFactors = [...cand.formHint];
    else return null;
    let brand = null, brandRe = null;
    for (const [re, label] of BULK_CASE_BRANDS) {
        if (re.test(plain)) { brand = label; brandRe = re; break; }
    }
    if (!brand) return null;
    const bm = brandRe.exec(plain);
    const rest = plain.slice(bm.index + bm[0].length).split(' ').filter(Boolean);
    const model = [];
    for (const tok of rest) {
        if (model.length >= 5) break;
        if (BULK_CASE_STOP.has(tok) || BULK_COLOR_WORDS.has(tok) || tok.length < 2) { if (model.length) break; continue; }
        if (/^\d+$/.test(tok) && tok.length > 5) break;
        model.push(tok);
    }
    if (!model.length) return null;
    const modelLabel = model.map(capToken).join(' ');
    const name = `${brand} ${modelLabel}${color ? ' ' + color : ''}`;
    return { id: `case-${slugify(name)}`, category: 'case', name, formFactors, specsPartial: true };
}

const BULK_COOL_BRANDS = [
    [/\bek water blocks\b/, 'EK Water Blocks'], [/\bek\b/, 'EK'], [/\bcooler master\b/, 'Cooler Master'], [/\bbe quiet\b/, 'be quiet!'], [/\blian li\b/, 'Lian Li'],
    [/\bthermalright\b/, 'Thermalright'], [/\bdeepcool\b/, 'DeepCool'], [/\bcorsair\b/, 'Corsair'], [/\bnzxt\b/, 'NZXT'], [/\barctic\b/, 'Arctic'],
    [/\basus\b/, 'ASUS'], [/\bmsi\b/, 'MSI'], [/\bgigabyte\b/, 'Gigabyte'], [/\balphacool\b/, 'Alphacool'], [/\bbitspower\b/, 'Bitspower'],
    [/\bjonsbo\b/, 'Jonsbo'], [/\bmontech\b/, 'Montech'], [/\btryx\b/, 'TRYX'], [/\bphanteks\b/, 'Phanteks'], [/\bsilverstone\b/, 'SilverStone'],
    [/\bthermaltake\b/, 'Thermaltake'], [/\bantec\b/, 'Antec'], [/\benermax\b/, 'Enermax'], [/\bfractal design\b/, 'Fractal Design'],
    [/\bnoctua\b/, 'Noctua'], [/\bscythe\b/, 'Scythe'], [/\bequip\b/, 'Equip'], [/\bsentey\b/, 'Sentey'],
    [/\btempest\b/, 'Tempest'], [/\bforgeon\b/, 'Forgeon'], [/\bnox\b/, 'NOX'], [/\bunykach\b/, 'UNYKAch'], [/\bkrom\b/, 'Krom'], [/\bozone\b/, 'Ozone'],
    [/\bnfortec\b/, 'Nfortec'], [/\btalius\b/, 'Talius'], [/\bvandili\b/, 'Vandili'], [/\bbalam\b/, 'Balam'], [/\bthunderx3\b/, 'ThunderX3'],
    [/\bhiditec\b/, 'Hiditec'], [/\bvinga\b/, 'Vinga'], [/\bgenesis\b/, 'Genesis'], [/\bapprox\b/, 'Approx'], [/\bregnum\b/, 'Regnum'], [/\bl link\b/, 'L-Link'], [/\bkeep out\b/, 'Keep Out'], [/\balurin\b/, 'Alurin']
];
const BULK_COOL_STOP = new Set(['aio', 'wasserkuhlung', 'wasserkuehlung', 'watercooling', 'wasser', 'komplett', 'cpu', 'kuhler', 'kuehler', 'cooler', '120', '240', '280', '360', '420', 'mm', 'argb', 'rgb', 'schwarz', 'weiss', 'white', 'black', 'silber', 'grau', 'noir', 'blanc', 'argent', 'gris', 'mit', 'ohne', 'und', 'and', 'with', 'avec', 'de', 'du', 'la', 'le', 'les', 'fur', 'fuer', 'pour', 'inkl', 'inklusive', 'unifan', 'uni', 'fan', 'fans', 'tl', 'flex', 'reverse', 'kit', 'refrigeracion', 'liquida', 'liquid', 'enfriamiento', 'negro', 'negra', 'blanco', 'blanca']);

function inferBulkCooling(title) {
    if (/\s\+\s/.test(String(title))) return null;
    const plain = plainText(title);
    if (!plain) return null;
    if (/\b(upgrade|erweiterung|ersatz|abdeckung|halterung|montage|ausgleich|flussigkeit|kuhlblock|kuehlblock|distro|pumpe|schlauch|gpu|grafikkarte|rtx|radeon|gehause|gehaeuse|notebook|laptop|portable|portatil|ordenador|sobremesa|unite centrale|pc gamer|pc gaming|tray|oem|thermal paste|pate thermique|wlp|warmer|contact frame|oc frame|soporte|disco|bomba|deposito|bloque|placa base|tarjeta grafica|fuente|alimentacion|mainboard|motherboard|netzteil|festplatte|ssd|ventilador de caja|ventilador para caja|case fan|gehause lufter|gehaeuse lufter)\b/.test(plain)) return null;
    const color = bulkColorLabel(plain);
    const tableItem = inferCooling(title);
    if (tableItem) {
        if (!color) return tableItem;
        const name = `${tableItem.name} ${color}`;
        return { ...tableItem, id: `cool-${slugify(name)}`, name };
    }
    if (!/\b(aio|wasserkuhlung|wasserkuehlung|watercooling|liquid cooler|liquid cpu|refrigeracion liquida|refrigeracion)\b/.test(plain)) return null;
    if (/(lot|pack|set)\s+(de\s+)?\d*\s*(ventilateurs?|fans?)\b/.test(plain)) return null;
    const plainTokens = plain.split(' ').filter(Boolean);
    const explicitMm = [...new Set([...plain.matchAll(/\b(120|240|280|360|420)mm\b|(?:^|\s)(120|240|280|360|420)\s+mm\b/g)].map(m => Number(m[1] || m[2])))];
    const standaloneRad = [...new Set(plainTokens.filter(tok => /^(240|280|360|420)$/.test(tok)).map(Number))];
    const explicitReal = [...new Set([...explicitMm, ...standaloneRad])].filter(v => v >= 240);
    const fanTriple = /\b3\s*x?\s*120(?:mm)?\b/.test(plain) ? 360 : (/\b2\s*x?\s*140(?:mm)?\b/.test(plain) ? 280 : (/\b3\s*x?\s*140(?:mm)?\b/.test(plain) ? 420 : (/\b2\s*x?\s*120(?:mm)?\b/.test(plain) ? 240 : 0)));
    let modelRad = 0;
    for (const tok of plainTokens) {
        const mm = tok.match(/^[a-z]{2,}(120|240|280|360|420)$/);
        if (mm) { modelRad = Number(mm[1]); break; }
    }
    let radiatorMm = 0;
    if (explicitReal.length === 1) radiatorMm = explicitReal[0];
    else if (!explicitReal.length && fanTriple) radiatorMm = fanTriple;
    else if (!explicitReal.length && explicitMm.length === 1) radiatorMm = explicitMm[0];
    else if (!explicitReal.length && modelRad) radiatorMm = modelRad;
    if (!radiatorMm) return null;
    let brand = null, brandRe = null;
    for (const [re, label] of BULK_COOL_BRANDS) {
        if (re.test(plain)) { brand = label; brandRe = re; break; }
    }
    if (!brand) return null;
    const bm = brandRe.exec(plain);
    const rest = plain.slice(bm.index + bm[0].length).split(' ').filter(Boolean);
    const model = [];
    for (const tok of rest) {
        if (model.length >= 5) break;
        if (!tok || tok.length < 2 || /^\d+$/.test(tok)) continue;
        if (/^(120|240|280|360|420)(mm)?$/.test(tok)) continue;
        if (['liquid', 'cooler', 'liquida', 'refrigeracion', 'kit', 'aio', 'watercooling', 'cpu', 'kuhler', 'kuehler', 'enfriamiento', 'ventilador', 'ventiladores'].includes(tok)) continue;
        if (BULK_COOL_STOP.has(tok) || BULK_COLOR_WORDS.has(tok)) { if (model.length) break; continue; }
        if (['ventilateur', 'ventilateurs', 'ventilator', 'radiateur', 'radiator', 'edition', 'series', 'serie', 'intel', 'amd', 'socket', 'lga', 'am4', 'am5', 'lga1700', 'lga1851', 'lga1200', '3x', '2x', 'x', 'fois', 'mm', 'nachfullbar', 'nachfullbare', 'refillable', 'erweiterbar', 'gunmetal'].includes(tok)) continue;
        if (!/^[a-z0-9]+$/.test(tok)) continue;
        if (model.includes(tok)) continue;
        model.push(tok);
    }
    if (!model.length) return null;
    const modelLabel = model.map(capToken).join(' ');
    const name = `${brand} ${modelLabel}${color ? ' ' + color : ''} ${radiatorMm} mm`;
    return { id: `cool-${slugify(name)}`, category: 'cooling', name, coolerType: 'aio', radiatorMm, tdpRating: AIO_TDP[radiatorMm] || 220, sockets: [...COOLING_SOCKETS] };
}

function inferBulkCpu(title) {
    const plain = plainText(title);
    if (/\b(pc gamer|pc gaming|gaming pc|ordinateur|unite centrale|pc portable|portable|tour gamer|config gamer|pack gamer|vist pc)\b/.test(plain)) return null;
    return inferCpu(title);
}

const BULK_INFER = {
    ram: inferBulkRam,
    storage: inferBulkSsd,
    cpu: inferBulkCpu,
    gpu: inferBulkGpu,
    motherboard: inferBulkMotherboard,
    psu: inferBulkPsu,
    case: inferBulkCase,
    cooling: inferBulkCooling
};
const BULK_CATEGORY_ORDER = ['gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling', 'cpu'];

// Normalise un nom de produit : tokens parasites retirés, mots dupliqués fusionnés, casse corrigée.
export function cleanProductName(name) {
    let s = String(name || '').replace(/\s+/g, ' ').trim();
    if (!s) return s;
    s = s.replace(/\bProart\b/g, 'ProArt');
    s = s.replace(/(?:^|\s)Emplacement(?=\s|$)/gi, ' ');
    s = s.replace(/\bKingston Technology\b/gi, 'Kingston');
    s = s.replace(/\bBraun\b/g, 'Marron');
    let prev;
    do { prev = s; s = s.replace(/\b([A-Za-zÀ-ÿ]{2,})\s+\1\b/gi, '$1'); } while (s !== prev);
    return s.replace(/\s+/g, ' ').trim();
}

// Plafond de cohérence grand public pour le catalogue de masse (les GPU hauts de gamme ne sont pas concernés).
const BULK_MAX_PRICE = { ram: 2000 };

function isRejectedComponent(c) {
    const name = String(c && c.name || '');
    if (c && c.category === 'ram') {
        const stripped = name.replace(/\bnon[-\s]?ecc\b/gi, '');
        if (/\b(necc|ecc|rdimm|lrdimm|registered|buffered)\b/i.test(stripped)) return true;
        if (Number(c.capacityGo) > 256) return true;
    }
    if (c && c.category === 'case' && /\b(tinker board|raspberry pi|orange pi|banana pi|nano pi|rock pi|single board|development board)\b/i.test(name)) return true;
    // Faux boîtiers : PC complets / configurations de boutique classés « case » par erreur.
    if (c && c.category === 'case' && /\b(prozessor|processor|konfigurator|komplett ?pc|complete pc|pc gamer|gaming ?pc|ordinateur complet|unite centrale)\b/i.test(name)) return true;
    return false;
}

// Assainit le catalogue en place (migration douce, ids conservés) :
// retire RAM ECC/serveur et faux boîtiers, composants sans offre, nettoie noms et priceSource, backfill vramGo,
// et ajoute sellerType à toutes les offres existantes.
// Offre dont l'adresse contredit la fiche : PC à configurer, kit de plusieurs pièces,
// ou carte mère d'un autre chipset (B860M sur une fiche B860 : ce n'est ni le même modèle ni le même format).
const CHIPSET_RE = /\b(a320|a520|a620|b450|b550|b650|b840|b850|x570|x670|x870|h510|h610|h770|h810|b660|b760|b860|z690|z790|z890)([emi]?)\b/g;
const chipsetsLus = text => {
    let t = String(text || '');
    try { t = decodeURIComponent(t); } catch { /* adresse mal encodée : lue telle quelle */ }
    return new Set([...t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').matchAll(CHIPSET_RE)].map(m => m[0]));
};
export function offreContreditFiche(component, offer) {
    const url = String((offer && offer.url) || '').replace(/^https?:\/\/[^/]+/i, '');
    if (/pc-konfigurator|-pc-aufr(?:ü|%c3%bc|ue)stkit/i.test(url)) return true;
    // Autre produit que la fiche : PC portable, PC tout-en-un (sauf watercooling « all-in-one »), lot de plusieurs pièces, RAM de serveur.
    const categorie = component && component.category;
    if (categorie !== 'ram' && /\/pc-portable/i.test(url)) return true;
    if (categorie !== 'cooling' && /all-in-one/i.test(url)) return true;
    if (/[-/]bundle(?:[-/]|$)/i.test(url) && !/bundle/i.test(String((component && component.name) || ''))) return true;
    if (categorie === 'case' && /distro-?plate/i.test(url)) return true; // pièce de watercooling, pas un boîtier
    if (categorie === 'ram' && /\/trusta\/|\bm(?:393|386|321)[a-z]\d/i.test(url)) return true;
    if (!component || component.category !== 'motherboard') return false;
    const fiche = chipsetsLus(component.name);
    const lus = chipsetsLus(url);
    return fiche.size > 0 && lus.size > 0 && ![...lus].some(c => fiche.has(c));
}

export function sanitizeCatalog(data, offers, historyData) {
    const stats = { removedComponents: 0, removedOffers: 0, priceRecomputed: 0, renamed: 0, priceSourceFixed: 0, vramBackfilled: 0, sellerTypes: 0, mergedDuplicates: 0 };
    if (!data || !Array.isArray(data.components)) return stats;
    // Cartes mères : une offre DDR4 ne reste pas sur une fiche DDR5, et l'inverse.
    if (offers) stats.ddr = separerDdr(data, offers, historyData);
    // Offres sans lien direct vers la page d'achat (vendeur tiers E.Leclerc, URL invalide) : retirées.
    // Un composant qui n'a plus aucune offre est retiré ensuite (comme un composant sans offre).
    const prunedOfferIds = new Set();
    const byId = new Map(data.components.filter(c => c && c.id).map(c => [c.id, c]));
    if (offers) {
        for (const [id, list] of Object.entries(offers)) {
            if (!Array.isArray(list)) { delete offers[id]; continue; }
            // Une même adresse chez un même marchand n'est gardée qu'une fois ; une offre qui contredit la fiche est retirée.
            const vues = new Set();
            const filtered = list.filter(o => {
                if (offerIsExcluded(o) || offreContreditFiche(byId.get(id), o)) return false;
                const key = `${o.merchant}|${String(o.url || '').trim()}`;
                if (vues.has(key)) return false;
                vues.add(key);
                return true;
            });
            if (filtered.length !== list.length) {
                stats.removedOffers += list.length - filtered.length;
                offers[id] = filtered;
                prunedOfferIds.add(id);
            }
        }
        // Prix démesurés des vendeurs tiers (voir prix-suspects.mjs) : offres retirées, avec leurs points d'historique.
        const suspectes = offresSuspectes(data.components.filter(c => c && c.id && Array.isArray(offers[c.id])), offers);
        for (const { id, offre } of suspectes) {
            offers[id] = offers[id].filter(o => o !== offre);
            stats.removedOffers++;
            stats.prixDemesures = (stats.prixDemesures || 0) + 1;
            const total = offerTotalPrice(offre);
            const pareil = (merchant, prix) => merchant === offre.merchant && Math.abs(Number(prix) - total) <= total * 0.05;
            const c = byId.get(id);
            if (pareil(c.priceSource, c.price)) prunedOfferIds.add(id);
            const points = historyData && historyData.products && historyData.products[id];
            if (Array.isArray(points)) historyData.products[id] = points.filter(p => !pareil(p.merchant, p.price));
        }
    }
    // RAM : nombre de barrettes d'après les adresses des boutiques ; barrette seule et kit sur deux fiches séparées.
    if (offers) stats.barrettes = corrigerBarrettes(data, offers, historyData);
    // Boîtiers : une fiche par couleur, quand les boutiques la disent.
    if (offers) stats.couleurs = separerCouleurs(data, offers, historyData);
    // Doublons qui partagent la même URL d'offre dans une même catégorie (ex. deux fiches du même GPU) :
    // on regroupe les fiches liées, on garde celle qui a le plus d'offres (puis une image, puis la première)
    // et on fusionne offres et historique des autres.
    const mergedAway = new Set();
    if (offers) {
        const parent = new Map();
        const find = id => {
            let cur = id;
            while (parent.has(cur) && parent.get(cur) !== cur) cur = parent.get(cur);
            return cur;
        };
        const union = (a, b) => {
            if (!parent.has(a)) parent.set(a, a);
            if (!parent.has(b)) parent.set(b, b);
            const ra = find(a), rb = find(b);
            if (ra !== rb) parent.set(rb, ra);
        };
        const linked = new Map();
        for (const c of data.components) {
            if (!c || !c.id) continue;
            const list = Array.isArray(offers[c.id]) ? offers[c.id] : [];
            for (const o of list) {
                if (!o || typeof o.url !== 'string' || !o.url.trim()) continue;
                const key = `${c.category || ''}|${o.url.trim()}`;
                if (linked.has(key)) union(linked.get(key), c.id);
                else linked.set(key, c.id);
            }
        }
        const groups = new Map();
        data.components.forEach((c, index) => {
            if (!c || !c.id) return;
            if (!parent.has(c.id)) parent.set(c.id, c.id);
            const root = find(c.id);
            if (!groups.has(root)) groups.set(root, []);
            groups.get(root).push({ c, index });
        });
        for (const members of groups.values()) {
            if (members.length < 2) continue;
            const count = member => (Array.isArray(offers[member.c.id]) ? offers[member.c.id].length : 0);
            const withImage = member => member.c.image ? 1 : 0;
            const ordered = members.slice().sort((a, b) => count(b) - count(a) || withImage(b) - withImage(a) || a.index - b.index);
            const winner = ordered[0].c;
            for (const loser of ordered.slice(1).map(member => member.c)) {
                const kept = Array.isArray(offers[winner.id]) ? offers[winner.id].slice() : [];
                for (const o of (Array.isArray(offers[loser.id]) ? offers[loser.id] : [])) {
                    if (!o) continue;
                    if (!kept.some(k => k && k.merchant === o.merchant && k.url === o.url)) kept.push(o);
                }
                offers[winner.id] = kept;
                delete offers[loser.id];
                if (historyData && historyData.products) {
                    const keptHistory = historyData.products[winner.id];
                    const loserHistory = historyData.products[loser.id];
                    if ((!Array.isArray(keptHistory) || !keptHistory.length) && Array.isArray(loserHistory) && loserHistory.length) {
                        historyData.products[winner.id] = loserHistory;
                    }
                    delete historyData.products[loser.id];
                }
                mergedAway.add(loser.id);
                stats.mergedDuplicates++;
            }
        }
    }
    const keep = [];
    const byName = new Map();
    for (const c of data.components) {
        if (!c || !c.id) continue;
        if (mergedAway.has(c.id)) {
            stats.removedComponents++;
            continue;
        }
        const list = offers && Array.isArray(offers[c.id]) ? offers[c.id] : [];
        if (isRejectedComponent(c) || list.length === 0) {
            stats.removedComponents++;
            if (offers) delete offers[c.id];
            if (historyData && historyData.products) delete historyData.products[c.id];
            continue;
        }
        const clean = cleanProductName(c.name);
        if (clean && clean !== c.name) { c.name = clean; stats.renamed++; }
        // Doublons après nettoyage (ex. « … WiFi » et « … WiFi WiFi ») : on garde le premier id (liens partagés)
        // et on fusionne les offres et l'historique du doublon.
        const nameKey = `${c.category}|${String(c.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()}`;
        const twin = byName.get(nameKey);
        if (twin) {
            if (offers) {
                const twinOffers = Array.isArray(offers[c.id]) ? offers[c.id] : [];
                const kept = Array.isArray(offers[twin.id]) ? offers[twin.id].slice() : [];
                for (const o of twinOffers) {
                    if (!o) continue;
                    if (!kept.some(k => k && k.merchant === o.merchant && k.url === o.url)) kept.push(o);
                }
                offers[twin.id] = kept;
                delete offers[c.id];
            }
            if (historyData && historyData.products) {
                if (Array.isArray(historyData.products[c.id]) && !Array.isArray(historyData.products[twin.id])) historyData.products[twin.id] = historyData.products[c.id];
                delete historyData.products[c.id];
            }
            stats.mergedDuplicates = (stats.mergedDuplicates || 0) + 1;
            stats.removedComponents++;
            continue;
        }
        byName.set(nameKey, c);
        // Prix du composant recalculé sur les offres restantes après retrait d'offres sans lien d'achat direct
        // (ou si son marchand de référence n'a plus d'offre sur la fiche).
        const sourceMissing = typeof c.priceSource === 'string' && c.priceSource.trim()
            && !/undefined|prix indicatif/i.test(c.priceSource)
            && !list.some(o => o && o.merchant === c.priceSource.trim());
        if (prunedOfferIds.has(c.id) || sourceMissing) {
            const inStock = list.filter(o => o && o.stock !== false);
            const basePool = inStock.length ? inStock : list;
            const direct = basePool.filter(o => classifySeller(o.merchant, o.seller) === 'direct');
            const pool = (direct.length ? direct : basePool).slice().sort((a, b) => offerTotalPrice(a) - offerTotalPrice(b));
            const bestOffer = pool[0] || null;
            if (bestOffer) {
                c.price = round2(offerTotalPrice(bestOffer));
                c.priceSource = bestOffer.merchant;
                c.priceUpdatedAt = bestOffer.updatedAt || c.priceUpdatedAt || null;
                stats.priceRecomputed++;
            }
        }
        if (typeof c.priceSource === 'string') {
            const ps = c.priceSource.trim();
            if (!ps || /undefined|prix indicatif/i.test(ps) || ps.includes('(')) {
                const base = ps.replace(/\s*\([^)]*\)\s*/g, '').trim();
                c.priceSource = base && !/undefined|prix indicatif/i.test(base) ? base : '';
                stats.priceSourceFixed++;
            }
        }
        if (c.category === 'gpu' && (c.vramGo == null || !Number.isFinite(Number(c.vramGo)))) {
            const m = String(c.name || '').match(/\b(\d{1,2})\s*Go\b/i);
            const v = m ? Number(m[1]) : NaN;
            if (v >= 2 && v <= 48) { c.vramGo = v; stats.vramBackfilled++; }
        }
        keep.push(c);
    }
    if (stats.removedComponents || stats.renamed) data.components = keep;
    if (offers) {
        for (const list of Object.values(offers)) {
            if (!Array.isArray(list)) continue;
            for (const o of list) {
                if (!o || !o.merchant) continue;
                const t = classifySeller(o.merchant, o.seller);
                if (o.sellerType !== t) { o.sellerType = t; stats.sellerTypes++; }
            }
        }
    }
    return stats;
}

export function inferBulkProduct(cand) {
    if (!cand || !cand.title) return null;
    const hint = cand.categoryHint && BULK_INFER[cand.categoryHint] ? cand.categoryHint : null;
    const order = hint ? [hint, ...BULK_CATEGORY_ORDER.filter(k => k !== hint)] : BULK_CATEGORY_ORDER;
    for (const category of order) {
        let item = null;
        try { item = BULK_INFER[category](cand.title, cand); } catch { item = null; }
        if (item && item.name && item.id) {
            const cleaned = cleanProductName(item.name);
            if (cleaned && cleaned !== item.name) {
                const prefix = String(item.id).split('-')[0];
                item = { ...item, name: cleaned, id: `${prefix}-${slugify(cleaned)}` };
            }
            return item;
        }
    }
    return null;
}

/* ============================================================
   Croissance de masse : fusion dans le catalogue et rotation
   ============================================================ */

const BULK_MERCHANTS = new Set(['Caseking', '1FODiscount', 'Infomax', 'Alternate.de', 'PcComponentes']);
const BULK_STATE_DEFAULT = { cursor: 0, cycles: 0 };

async function loadBulkState() {
    try {
        const raw = JSON.parse(await readFile(BULK_STATE_PATH, 'utf8'));
        return { ...BULK_STATE_DEFAULT, ...(raw && typeof raw === 'object' ? raw : {}) };
    } catch {
        return { ...BULK_STATE_DEFAULT };
    }
}

async function saveBulkState(state) {
    const text = JSON.stringify(state, null, 2) + '\n';
    const tmp = `${BULK_STATE_PATH}.tmp`;
    try {
        await writeFile(tmp, text);
        await rename(tmp, BULK_STATE_PATH);
    } catch {
        try { await rm(tmp, { force: true }); } catch { /* rien */ }
        await writeFile(BULK_STATE_PATH, text);
    }
}

function bulkOfferTotal(o) {
    return Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);
}

function createBulkIndex(data) {
    const byKey = new Map();
    for (const c of data.components) {
        if (!c || !c.name) continue;
        const key = bulkKey(c.name);
        if (key && !byKey.has(key)) byKey.set(key, c);
    }
    return byKey;
}

async function mergeBulkCandidates(data, offers, historyData, candidates, byKey, usedIds) {
    const stamp = new Date().toISOString();
    const groups = new Map();
    for (const cand of candidates) {
        if (!cand || !cand.stock || !(Number(cand.price) > 0)) continue;
        if (!/^https?:\/\//i.test(String(cand.url || ''))) continue;
        if (!BULK_MERCHANTS.has(cand.source)) continue;
        if (textIsNotNew(cand.title) || textIsNotNew(cand.url)) continue; // neuf seulement
        const item = inferBulkProduct(cand);
        if (!item || !item.name || !item.id) continue;
        const floor = GROW_MIN_PRICE[item.category] || 10;
        if (Number(cand.price) < floor) continue;
        const cap = BULK_MAX_PRICE[item.category];
        if (cap && Number(cand.price) > cap) continue;
        const key = bulkKey(item.name);
        let g = groups.get(key);
        if (!g) { g = { item, byMerchant: new Map() }; groups.set(key, g); }
        else if (g.item.category !== item.category) continue;
        const price = round2(Number(cand.price));
        const prev = g.byMerchant.get(cand.source);
        if (!prev || price < prev.price) g.byMerchant.set(cand.source, { merchant: cand.source, price, url: cand.url, seller: cand.seller ? String(cand.seller).slice(0, 80) : '', image: cand.image ? String(cand.image) : '' });
    }
    let newProducts = 0, updatedOffers = 0, ignored = 0;
    const prixSuspect = creerControlePrix(data.components, offers);
    const samples = [];
    const pendingImages = [];
    for (const [key, g] of groups) {
        let product = byKey.get(key) || null;
        if (product && product.category !== g.item.category) { ignored++; continue; }
        // Prix démesuré d'un vendeur tiers : jamais ajouté.
        for (const [merchant, candOffer] of g.byMerchant) {
            if (prixSuspect(product || g.item, candOffer)) { g.byMerchant.delete(merchant); ignored++; }
        }
        if (!g.byMerchant.size) continue;
        if (!product) {
            let id = g.item.id;
            let n = 2;
            while (usedIds.has(id)) id = `${g.item.id}-${n++}`;
            usedIds.add(id);
            product = { ...g.item, id, bulk: true, price: 0, priceUpdatedAt: stamp, priceSource: '' };
            const imgUrl = [...g.byMerchant.values()].map(v => v.image).find(u => u && /^https?:\/\//i.test(u));
            if (imgUrl) pendingImages.push({ product, url: imgUrl });
            data.components.push(product);
            byKey.set(key, product);
            newProducts++;
            if (samples.length < 5) samples.push(`${product.name}`);
        }
        const list = Array.isArray(offers[product.id]) ? offers[product.id].slice() : [];
        let touched = false;
        for (const [merchant, candOffer] of g.byMerchant) {
            const idx = list.findIndex(o => o.merchant === merchant);
            if (idx >= 0) {
                const old = list[idx];
                // Une offre produit déjà vérifiée (hors lot) n'est pas remplacée par une offre de page catalogue.
                if (!old.bulk) { ignored++; continue; }
                const upd = { ...old, price: candOffer.price, url: candOffer.url, stock: true, updatedAt: stamp, bulk: true };
                if (candOffer.seller) upd.seller = candOffer.seller; else delete upd.seller;
                list[idx] = upd;
            } else {
                const rawOffer = { merchant, price: candOffer.price, url: candOffer.url, stock: true, updatedAt: stamp, bulk: true };
                if (candOffer.seller) rawOffer.seller = candOffer.seller;
                const offer = attachOfferExtras(rawOffer);
                list.push(offer);
            }
            updatedOffers++;
            touched = true;
        }
        if (!list.length || (!touched && product.price > 0)) continue;
        const nextList = normalizeOffers(list, stamp);
        offers[product.id] = nextList;
        const best = nextList.find(o => o.stock);
        if (!best) continue;
        const bestTotal = round2(offerTotalPrice(best));
        product.price = bestTotal;
        product.priceUpdatedAt = stamp;
        product.priceSource = best.merchant;
        const hist = Array.isArray(historyData.products[product.id]) ? historyData.products[product.id] : [];
        const point = { date: stamp, price: bestTotal, merchant: best.merchant };
        const last = hist[hist.length - 1];
        const lastMs = last ? Date.now() - new Date(last.date).getTime() : Infinity;
        if (last && lastMs < 5 * 60 * 1000) hist[hist.length - 1] = point;
        else if (last && last.price === point.price && last.merchant === point.merchant && lastMs < 30 * 60 * 1000) hist[hist.length - 1] = point;
        else if (hist.length < 240) hist.push(point);
        historyData.products[product.id] = hist;
    }
    // Images des nouveaux composants : téléchargées depuis la page catalogue (domaine du marchand uniquement),
    // lot limité par passage pour ne pas ralentir le relevé. Un échec laisse simplement le composant sans image.
    let imagesSaved = 0;
    for (const { product, url } of pendingImages.slice(0, 25)) {
        const local = await downloadImage(product, url).catch(() => null);
        if (local) { product.image = local; imagesSaved++; }
    }
    return { newProducts, updatedOffers, ignored, groups: groups.size, samples, imagesSaved };
}

export async function bulkCatalogStep(data, offers, historyData, { maxMs = 60000, maxJobs = 0, dryRun = false, onSaved = null } = {}) {
    const jobs = buildBulkJobs();
    if (!jobs.length) return { newProducts: 0, updatedOffers: 0, pages: 0, attempts: 0, cursor: 0, totalJobs: 0 };
    const state = await loadBulkState();
    const deadline = Date.now() + Math.max(1000, maxMs);
    const maxToRun = maxJobs > 0 ? Math.min(maxJobs, jobs.length) : jobs.length;
    const ALT_MIN_INTERVAL_MS = 4000;
    const rawResults = [];
    // Un curseur par boutique : Alternate.de est limité en débit (1 page / 1,4 s),
    // les autres boutiques avancent en parallèle avec deux workers.
    const groups = new Map();
    for (const job of jobs) {
        if (!groups.has(job.source)) groups.set(job.source, []);
        groups.get(job.source).push(job);
    }
    const prevCursors = state.cursors && typeof state.cursors === 'object' ? state.cursors : {};
    const runs = [];
    for (const [source, list] of groups) {
        const start = (((Number(prevCursors[source]) || 0) % list.length) + list.length) % list.length;
        runs.push({ source, list, start, next: 0, attempts: 0 });
    }
    let totalAttempts = 0;
    const altRun = runs.find(r => r.source === 'Alternate.de') || null;
    const otherRuns = runs.filter(r => r.source !== 'Alternate.de');
    const otherQueues = otherRuns.map(r => ({
        run: r,
        jobs: r.list.slice(r.start).concat(r.list.slice(0, r.start)),
        i: 0
    }));
    const otherQueue = [];
    while (otherQueues.some(q => q.i < q.jobs.length)) {
        for (const q of otherQueues) {
            if (q.i < q.jobs.length) otherQueue.push({ run: q.run, job: q.jobs[q.i++] });
        }
    }
    let otherIdx = 0;
    const otherWorker = async () => {
        while (Date.now() < deadline && totalAttempts < maxToRun) {
            const entry = otherQueue[otherIdx++];
            if (!entry) return;
            totalAttempts++;
            entry.run.attempts++;
            try {
                const res = await fetchBulkJob(entry.job);
                if (res && Array.isArray(res.candidates) && res.candidates.length) rawResults.push(res.candidates);
            } catch { /* page indisponible : nouvel essai au prochain tour */ }
        }
    };
    const altWorker = async () => {
        if (!altRun || Date.now() < altBlockedUntil) return;
        let nextAt = 0;
        while (altRun.next < altRun.list.length && totalAttempts < maxToRun) {
            const wait = nextAt - Date.now();
            if (wait > 0) await sleep(wait);
            if (Date.now() >= deadline || totalAttempts >= maxToRun || Date.now() < altBlockedUntil) return;
            const job = altRun.list[(altRun.start + altRun.next) % altRun.list.length];
            altRun.next++;
            altRun.attempts++;
            totalAttempts++;
            let ok = false;
            try {
                const res = await fetchBulkJob(job);
                if (res && Array.isArray(res.candidates) && res.candidates.length) {
                    rawResults.push(res.candidates);
                    ok = true;
                }
            } catch { /* page indisponible : nouvel essai au prochain tour */ }
            if (!ok) {
                // 429 probable : on coupe Alternate.de pour 3 minutes (les autres boutiques continuent).
                altBlockedUntil = Date.now() + 180000;
                return;
            }
            nextAt = Math.max(nextAt + ALT_MIN_INTERVAL_MS, Date.now());
        }
    };
    await Promise.all([altWorker(), otherWorker(), otherWorker(), otherWorker()]);
    const attempts = totalAttempts;
    const cursors = {};
    let cursor = 0;
    let cycles = Number(state.cycles) || 0;
    for (const run of runs) {
        const len = run.list.length;
        cursors[run.source] = (run.start + run.attempts) % len;
        cycles += Math.floor((run.start + run.attempts) / len);
        if (run.source === 'Alternate.de') cursor = cursors[run.source];
    }
    const candidates = rawResults.flat();
    const byKey = createBulkIndex(data);
    const usedIds = new Set(data.components.map(c => c.id));
    const merged = await mergeBulkCandidates(data, offers, historyData, candidates, byKey, usedIds);
    if (!dryRun && attempts > 0) {
        await saveBulkState({ cursor, cursors, cycles, updatedAt: new Date().toISOString() });
    }
    if (!dryRun && (merged.newProducts || merged.updatedOffers) && typeof onSaved === 'function') {
        await onSaved();
    }
    if (merged.newProducts || merged.updatedOffers) {
        console.log(`Catalogue (pages) : ${attempts} page(s), ${candidates.length} annonce(s), +${merged.newProducts} référence(s), ${merged.updatedOffers} offre(s) de lot actualisée(s) — ${data.components.length} composants.`);
        if (merged.samples.length) console.log('   Exemples : ' + merged.samples.join(' | '));
    }
    return { ...merged, pages: rawResults.length, attempts, candidates: candidates.length, cursor, cursors, cycles, totalJobs: jobs.length };
}

// Recherche générique par catégorie, déduit les modèles inconnus et les ajoute
async function discoverCatalog(data, activeRetailers) {
    const MAX_NEW = 140;
    const MAX_PER_CATEGORY = 25;
    const DISCOVERY_TIMEOUT_MS = 15000;
    const retailers = activeRetailers.filter(r => !isAliexpress(r) && !ROBOTS_SEARCH_BLOCKED.has(r.name));
    const seeds = new Map();
    console.log(`Découverte : ${DISCOVERY_QUERIES.length} recherche(s) générique(s) toutes catégories chez ${retailers.length} boutique(s).`);
    const tasks = [];
    for (const query of DISCOVERY_QUERIES) {
        if (!DISCOVERY_INFER[query.category]) continue;
        for (const retailer of retailers) tasks.push({ query, retailer });
    }
    let done = 0;
    const runTask = async ({ query, retailer }) => {
        const infer = DISCOVERY_INFER[query.category];
        let timer;
        try {
            const candidates = await Promise.race([
                retailer.search(query),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), DISCOVERY_TIMEOUT_MS); })
            ]);
            for (const cand of candidates) {
                const item = infer(cand.title);
                if (!item) continue;
                const key = normalize(item.name);
                let entry = seeds.get(key);
                if (!entry) {
                    entry = { item, merchants: new Set(), stock: false };
                    seeds.set(key, entry);
                }
                if (cand.stock !== false) {
                    entry.merchants.add(retailer.name);
                    entry.stock = true;
                }
            }
        } catch { /* boutique indisponible ou trop lente */ }
        if (timer) clearTimeout(timer);
        done++;
        if (done % 100 === 0) console.log(`Découverte : ${done}/${tasks.length} recherches effectuées…`);
        if (DELAY_MS) await sleep(DELAY_MS);
    };
    let nextTask = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
        while (nextTask < tasks.length) await runTask(tasks[nextTask++]);
    }));

    const ranked = [...seeds.values()].sort((a, b) =>
        Number(b.stock) - Number(a.stock)
        || b.merchants.size - a.merchants.size
        || a.item.name.localeCompare(b.item.name));
    const added = [];
    const perCategory = {};
    for (const entry of ranked) {
        if (added.length >= MAX_NEW) break;
        if (!entry.stock) continue;
        const item = { ...entry.item };
        if ((perCategory[item.category] || 0) >= MAX_PER_CATEGORY) continue;
        if (catalogHasEquivalent(data.components, item)) continue;
        if (added.some(a => a.category === item.category
            && (matchScore(a, item.name) != null || matchScore(item, a.name) != null))) continue;
        let id = item.id;
        let n = 2;
        while (data.components.some(c => c.id === id) || added.some(a => a.id === id)) id = `${item.id}-${n++}`;
        item.id = id;
        data.components.push(item);
        added.push(item);
        perCategory[item.category] = (perCategory[item.category] || 0) + 1;
        console.log(`Découverte : + ${item.id} | ${item.name} (${entry.merchants.size} boutique${entry.merchants.size > 1 ? 's' : ''})`);
    }
    console.log(`Découverte : ${seeds.size} modèle(s) distinct(s) repéré(s), ${added.length} ajouté(s) au catalogue.`);
    return added;
}

// Recherches ciblées AliExpress : CPU récents, RAM DDR4 et SSD des marques valeur
const ALI_DISCOVERY_QUERIES = [
    { category: 'cpu', name: 'processeur Ryzen 5' },
    { category: 'cpu', name: 'processeur Ryzen 7' },
    { category: 'cpu', name: 'processeur Ryzen 9' },
    { category: 'cpu', name: 'processeur Intel Core i5' },
    { category: 'cpu', name: 'processeur Intel Core i7' },
    { category: 'cpu', name: 'processeur Intel Core i9' },
    { category: 'ram', name: 'Netac DDR4 16 GB 3200' },
    { category: 'ram', name: 'Netac DDR4 32 GB 3200' },
    { category: 'ram', name: 'Netac DDR4 32 GB 3600' },
    { category: 'ram', name: 'CUSU DDR4 16 GB 3200' },
    { category: 'ram', name: 'CUSU DDR4 32 GB 3200' },
    { category: 'ram', name: 'JUHOR DDR4 32 GB 3200' },
    { category: 'ram', name: 'Kllisre DDR4 32 GB 3200' },
    { category: 'ram', name: 'KingBank DDR4 32 GB 3200' },
    { category: 'ram', name: 'GUDGA DDR4 16 GB 3200' },
    { category: 'ram', name: 'DDR4 32 GB 3200 2x16' },
    { category: 'ram', name: 'DDR4 16 GB 3200 2x8' },
    { category: 'storage', name: 'Fanxiang SSD 1 TB NVMe' },
    { category: 'storage', name: 'Fanxiang SSD 2 TB NVMe' },
    { category: 'storage', name: 'Netac SSD 1 TB NVMe' },
    { category: 'storage', name: 'Netac SSD 2 TB NVMe' },
    { category: 'storage', name: 'CUSU SSD 1 TB NVMe' },
    { category: 'storage', name: 'CUSU SSD 2 TB NVMe' },
    { category: 'gpu', name: 'SOYO Radeon RX 7600 8 Go' },
    { category: 'gpu', name: 'SOYO GeForce RTX 3060 12 Go' }
];

// Découverte dédiée AliExpress : seuls les titres sans ambiguïté de variante sont retenus
async function discoverAliExpress(data, activeRetailers) {
    const ali = activeRetailers.find(isAliexpress);
    if (!ali) return [];
    const seeds = [];
    const added = [];
    console.log(`Découverte AliExpress : ${ALI_DISCOVERY_QUERIES.length} recherche(s) ciblées (CPU, RAM DDR4, SSD).`);
    for (const query of ALI_DISCOVERY_QUERIES) {
        const infer = DISCOVERY_INFER[query.category];
        if (!infer) continue;
        let candidates = [];
        try {
            candidates = await ali.search({ name: query.name, category: query.category });
        } catch { continue; }
        for (const cand of candidates) {
            if (ALI_BANNED_RE.test(normalize(cand.title))) continue;
            const cleaned = cleanAliTitle(cand.title);
            const item = infer(cleaned);
            if (!item) continue;
            if (item.category === 'ram' && (item.type !== 'DDR4' || !aliVariantLabelOk(item, cleaned))) continue;
            if (item.category === 'storage' && !aliVariantLabelOk(item, cleaned)) continue;
            if (item.category === 'cpu' && !variantInfoOk(item, cleaned)) continue;
            if (catalogHasEquivalent(data.components, item) || catalogHasEquivalent(seeds, item)) continue;
            seeds.push(item);
        }
    }
    for (const item of seeds) {
        if (added.length >= 12) break;
        if (catalogHasEquivalent(data.components, item)) continue;
        data.components.push({ ...item });
        added.push(item);
        console.log(`Découverte AliExpress : + ${item.id} | ${item.name}`);
    }
    console.log(`Découverte AliExpress : ${seeds.length} modèle(s) repéré(s), ${added.length} ajouté(s) au catalogue.`);
    return added;
}

// File de croissance du catalogue : recherches génériques + modèles encore absents
// (puces graphiques, processeurs, configurations mémoire, familles de SSD).
function buildGrowthQueries(data) {
    const seen = new Set();
    const add = (list, category, name) => {
        const key = `${category}|${normalize(name)}`;
        if (!name || seen.has(key)) return;
        seen.add(key);
        list.push({ category, name });
    };
    // 1. Cartes graphiques : une recherche par puce encore absente du catalogue
    const gpuQueries = [];
    for (const chip of GPU_CHIPS) {
        const label = chip.label.toLowerCase();
        const re = new RegExp(`(^|[^a-z0-9])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
        const covered = data.components.some(c => c.category === 'gpu' && re.test(String(c.name || '').toLowerCase()));
        if (!covered) add(gpuQueries, 'gpu', `carte graphique ${chip.label}`);
    }
    // 2. Processeurs : une recherche par référence connue encore absente du catalogue
    const cpuQueries = [];
    for (const key of Object.keys(CPU_SKUS)) {
        const [fam, model] = key.split('|');
        let label;
        if (fam.startsWith('ultra')) label = `Intel Core Ultra ${fam.replace('ultra', '')} ${model.toUpperCase()}`;
        else if (fam.startsWith('i')) label = `Intel Core ${fam}-${model.toUpperCase()}`;
        else label = `AMD Ryzen ${fam} ${model.toUpperCase()}`;
        const covered = data.components.some(c => c.category === 'cpu' && normalize(c.name) === normalize(label));
        if (!covered) add(cpuQueries, 'cpu', `processeur ${label}`);
    }
    // 3. Mémoire : configurations type + capacité + fréquence encore absentes
    const ramQueries = [];
    for (const [type, speeds] of [['DDR4', [2666, 3000, 3200, 3600]], ['DDR5', [5200, 5600, 6000, 6400, 7200]]]) {
        for (const cap of [8, 16, 24, 32, 48, 64, 96]) {
            if (type === 'DDR4' && (cap === 24 || cap > 64)) continue;
            for (const speed of speeds) {
                const covered = data.components.some(c => c.category === 'ram' && c.type === type && Number(c.capacityGo) === cap && Number(c.speed) === speed);
                if (!covered) add(ramQueries, 'ram', `${type} ${cap} Go ${speed}`);
            }
        }
    }
    // 4. Recherches génériques (RAM, SSD, CPU, GPU, cartes mères, alimentations, boîtiers, refroidissement)
    const genericQueries = [];
    for (const q of DISCOVERY_QUERIES) add(genericQueries, q.category, q.name);
    // 5. SSD : familles encore absentes du catalogue (500 Go, 1 To, 2 To)
    const ssdQueries = [];
    for (const fam of SSD_FAMILIES) {
        const label = fam.family ? `${fam.brand} ${fam.family}` : fam.brand;
        const re = new RegExp(`(^|[^a-z0-9])${normalize(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
        const known = data.components.some(c => c.category === 'storage' && re.test(normalize(c.name)));
        if (known) continue;
        for (const cap of [500, 1000, 2000]) add(ssdQueries, 'storage', `SSD ${label} ${cap >= 1000 ? cap / 1000 + ' To' : cap + ' Go'}`);
    }
    // 6. Recherches ciblées sur les modèles peu couverts (GPU, CPU, cartes mères) et ventirads de la table.
    // [catégorie, recherche, motif du nom, nombre minimal de références souhaité]
    const TARGETED_GROWTH = [
        ['gpu', 'carte graphique RTX 5050', /rtx\s*5050/i, 8],
        ['gpu', 'carte graphique RTX 4090', /rtx\s*4090/i, 6],
        ['gpu', 'carte graphique RTX 4080', /rtx\s*4080\b/i, 6],
        ['gpu', 'carte graphique RTX 4070 SUPER', /rtx\s*4070\s*super/i, 6],
        ['gpu', 'carte graphique RTX 4070', /rtx\s*4070\b/i, 6],
        ['gpu', 'carte graphique RTX 4070 Ti', /rtx\s*4070\s*ti/i, 6],
        ['gpu', 'carte graphique RX 7900 XTX', /rx\s*7900\s*xtx/i, 5],
        ['gpu', 'carte graphique RX 7900 XT', /rx\s*7900\s*xt\b/i, 5],
        ['gpu', 'carte graphique RX 7800 XT', /rx\s*7800\s*xt/i, 6],
        ['gpu', 'carte graphique Arc B580', /arc\s*b580/i, 5],
        ['gpu', 'carte graphique Arc B570', /arc\s*b570/i, 5],
        ['motherboard', 'carte mere X570', /x570/i, 8],
        ['motherboard', 'carte mere Z790', /z790/i, 12]
    ];
    const targetedQueries = [];
    for (const [category, name, re, min] of TARGETED_GROWTH) {
        const count = data.components.filter(c => c && c.category === category && re.test(String(c.name || ''))).length;
        if (count < min) add(targetedQueries, category, name);
    }
    for (const entry of AIR_COOLERS) {
        const known = data.components.some(c => c.category === 'cooling' && normalize(c.name).includes(normalize(entry.name)));
        if (!known) add(targetedQueries, 'cooling', `ventirad ${entry.name.replace(/!/g, '')}`);
    }
    return [...targetedQueries, ...gpuQueries, ...cpuQueries, ...ramQueries, ...genericQueries, ...ssdQueries];
}

// Prix planchers par catégorie : en dessous, l'annonce vient d'une erreur de lecture (prix au Go, accessoire…).
const GROW_MIN_PRICE = { cpu: 25, gpu: 40, motherboard: 25, ram: 15, storage: 12, psu: 18, case: 15, cooling: 8 };

// Prix total le plus bas actuellement connu pour un composant du catalogue.
function catalogBestTotal(component, offers) {
    let best = Infinity;
    const list = offers && Array.isArray(offers[component.id]) ? offers[component.id] : [];
    for (const o of list) {
        if (!o || o.stock === false) continue;
        const t = Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);
        if (t > 0 && t < best) best = t;
    }
    if (!Number.isFinite(best) && Number(component.price) > 0) best = Number(component.price);
    return Number.isFinite(best) ? best : 0;
}

// Un nouveau modèle n'est ajouté que s'il est intéressant face au catalogue actuel :
// pas de modèle dominé (un modèle existant aussi performant ou plus, au moins 20 % moins cher)
// ni de modèle dont le rapport performance/prix est très inférieur aux modèles de la même classe
// (moins de 45 % du meilleur rapport des modèles à performance comparable, ±20/50 %).
export function growthValueOk(item, bestTotal, data, offers) {
    if (!item || !(Number(bestTotal) > 0)) return false;
    const perf = Number(item.perfScore);
    if (!(perf > 0) || !data || !Array.isArray(data.components)) return true;
    let bestRatio = 0;
    for (const c of data.components) {
        if (!c || c.category !== item.category || c.id === item.id) continue;
        const cp = Number(c.perfScore);
        if (!(cp > 0)) continue;
        const price = catalogBestTotal(c, offers);
        if (!(price > 0)) continue;
        if (cp >= perf && price <= bestTotal * 0.8) return false;
        if (cp >= perf * 0.8 && cp <= perf * 1.5) bestRatio = Math.max(bestRatio, cp / price);
    }
    if (bestRatio > 0 && (perf / bestTotal) < bestRatio * 0.45) return false;
    return true;
}

// Ajoute un nouveau composant avec ses offres réelles (prix, lien, stock), sa photo et son historique.
async function registerGrownProduct(data, offers, historyData, item, picks) {
    if (!item || !Array.isArray(picks) || !picks.length) return null;
    if (catalogHasEquivalent(data.components, item)) return null;
    const stamp = new Date().toISOString();
    const offerTotal = o => Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);
    const floor = GROW_MIN_PRICE[item.category] || 10;
    const rawOffers = [];
    for (const pick of picks) {
        if (!pick || !pick.merchant || !(Number(pick.price) > 0) || !/^https?:\/\//i.test(String(pick.url || ''))) continue;
        const price = round2(Number(pick.price));
        if (price < floor) continue;
        const offer = { merchant: pick.merchant, price, url: pick.url, stock: pick.stock !== false, updatedAt: stamp };
        if (pick.seller) offer.seller = String(pick.seller);
        if (pick.variant) offer.variant = String(pick.variant).slice(0, 120);
        if (pick.skuId) offer.skuId = String(pick.skuId);
        if (pick.shipping != null && Number.isFinite(Number(pick.shipping))) offer.shipping = round2(Math.max(0, Number(pick.shipping)));
        attachOfferExtras(offer);         // port estimé si la boutique ne le publie pas + codes promo du marchand
        rawOffers.push(offer);
    }
    if (!rawOffers.length) return null;
    // Une seule offre par boutique (la moins chère), puis contrôle des prix aberrants.
    const byMerchant = new Map();
    for (const offer of rawOffers) {
        const prev = byMerchant.get(offer.merchant);
        if (!prev || offerTotal(offer) < offerTotal(prev)) byMerchant.set(offer.merchant, offer);
    }
    let kept = dedupeOffers([...byMerchant.values()]);
    if (kept.length >= 2) {
        const asc = [...kept].sort((a, b) => offerTotal(a) - offerTotal(b));
        if (offerTotal(asc[0]) < offerTotal(asc[1]) * 0.35) kept = kept.filter(o => o !== asc[0]);
    }
    if (!kept.length) return null;
    kept.sort((a, b) => offerTotal(a) - offerTotal(b) || a.price - b.price);
    const best = kept[0];
    const bestTotal = round2(offerTotal(best));
    if (!growthValueOk(item, bestTotal, data, offers)) {
        console.log(`Croissance : ${item.name} écarté (moins intéressant que l'existant à ${bestTotal.toFixed(2)} €)`);
        return null;
    }
    const product = { ...item };
    let id = item.id;
    let n = 2;
    while (data.components.some(c => c.id === id)) id = `${item.id}-${n++}`;
    product.id = id;
    product.price = bestTotal;
    product.priceUpdatedAt = stamp;
    product.priceSource = best.merchant;
    const img = picks.find(p => p && p.image);
    if (img) {
        const local = await downloadImage(product, img.image);
        if (local) product.image = local;
    }
    data.components.push(product);
    if (offers) offers[product.id] = kept;
    if (historyData && historyData.products) historyData.products[product.id] = [{ date: stamp, price: bestTotal, merchant: best.merchant }];
    console.log(`Croissance : + ${product.id} | ${product.name} (${bestTotal.toFixed(2)} €, ${best.merchant})`);
    return product;
}

// Croissance du catalogue : teste des recherches chez les boutiques et ajoute les modèles
// réellement en stock (jamais de prix inventé : prix et lien viennent de l'annonce trouvée).
async function growCatalog(data, offers, historyData, { queries, maxNew = 6, timeoutMs = 12000, concurrency = 4, retailers = null } = {}) {
    const list = Array.isArray(queries) ? queries.filter(q => q && DISCOVERY_INFER[q.category]) : [];
    if (!list.length || !(maxNew > 0)) return [];
    const source = Array.isArray(retailers) ? retailers : RETAILERS;
    // robots.txt : la page /recherche de ces boutiques est interdite au robot (leurs offres sont relues sur la fiche produit).
    const allShops = source.filter(r => r && r.name !== 'AliExpress' && !ROBOTS_SEARCH_BLOCKED.has(r.name) && typeof r.search === 'function');
    const seeds = new Map();
    const failures = new Map();
    let next = 0;
    const task = async () => {
        while (next < list.length) {
            const query = list[next++];
            const infer = DISCOVERY_INFER[query.category];
            for (const retailer of allShops) {
                if ((liveGrowShopDown.get(retailer.name) || 0) > Date.now()) continue;
                let timer;
                try {
                    const candidates = await Promise.race([
                        retailer.search({ name: query.name, category: query.category }),
                        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), timeoutMs); })
                    ]);
                    if (timer) clearTimeout(timer);
                    failures.delete(retailer.name);
                    for (const cand of Array.isArray(candidates) ? candidates : []) {
                        if (!cand || !cand.title || !(Number(cand.price) > 0) || cand.stock === false) continue;
                        if (!/^https?:\/\//i.test(String(cand.url || ''))) continue;
                        const item = infer(cand.title);
                        if (!item) continue;
                        const key = normalize(item.name);
                        let entry = seeds.get(key);
                        if (!entry) {
                            entry = { item, options: [] };
                            seeds.set(key, entry);
                        }
                        entry.options.push({ merchant: retailer.name, cand });
                    }
                } catch (error) {
                    if (timer) clearTimeout(timer);
                    const count = (failures.get(retailer.name) || 0) + 1;
                    failures.set(retailer.name, count);
                    // Deux échecs de suite : boutique mise en pause pour la croissance (anti-bot, timeout…)
                    if (count >= 2) {
                        failures.delete(retailer.name);
                        liveGrowShopDown.set(retailer.name, Date.now() + LIVE_GROW_SHOP_COOLDOWN_MS);
                        console.log(`   Croissance : ${retailer.name} en pause (${String(error.message).slice(0, 60)})`);
                    }
                }
            }
            if (DELAY_MS) await sleep(Math.min(DELAY_MS, 400));
        }
    };
    const workers = Math.max(1, Math.min(concurrency, list.length));
    await Promise.all(Array.from({ length: workers }, () => task()));

    const ranked = [...seeds.values()].sort((a, b) => a.item.name.localeCompare(b.item.name));
    const added = [];
    for (const entry of ranked) {
        if (added.length >= maxNew) break;
        if (catalogHasEquivalent(data.components, entry.item)) continue;
        if (added.some(a => a.category === entry.item.category && (matchScore(a, entry.item.name) != null || matchScore(entry.item, a.name) != null))) continue;
        const picks = entry.options.map(({ merchant, cand }) => ({
            merchant, price: cand.price, url: cand.url, stock: true,
            seller: cand.seller, shipping: cand.shipping, image: cand.image
        }));
        const product = await registerGrownProduct(data, offers, historyData, { ...entry.item }, picks);
        if (product) added.push(product);
    }
    return added;
}

/* ============================================================
   Boutiques : parseurs
   ============================================================ */

// Code de stock commun aux pages LDLC, Materiel.net et Rue du Commerce : data-stock-web="N"
// 1 et 2 = en stock ; 9 = rupture ; 4 et 6 = délai (sous 7 jours / plus de 15 jours)
function stockFromCode(html) {
    const m = String(html).match(/data-stock-web="(\d+)"/);
    if (!m) return null;
    return m[1] === '1' || m[1] === '2';
}

// Lecture de secours quand aucun code n'est publié : il faut une mention positive « en stock »
function stockFromText(text) {
    const t = String(text);
    if (/(rupture|épuisé|epuise|indisponible|non disponible|plus disponible|victime de son succ|sur commande|précommande|precommande|bientôt|bientot|dans\s*\+?\s*(?:plus\s*)?de\s*\d+\s*(?:jours|semaines)|sous\s+\d+\s*(?:jours|semaines))/i.test(t)) return false;
    return /(en stock|1 seul\(e\) en stock|derniers? articles?|il ne reste plus que|plus que \d+ pi[eè]ces?)/i.test(t);
}

export const RETAILERS = [
    {
        name: 'LDLC',
        async search(product) {
            const base = 'https://www.ldlc.com';
            const { html, url } = await fetchText(`${base}/recherche/${encodeURIComponent(searchQuery(product))}/`);
            if (/\/fiche\/PB\d+\.html/.test(url)) {
                const h1 = html.match(/<h1 class="title-1"([^>]*)>([\s\S]*?)<\/h1>/);
                if (!h1) return [];
                const seller = (h1[1].match(/data-seller="([^"]*)"/) || [])[1] || '';
                if (seller && !/ldlc/i.test(seller)) return [];
                const priceMatch = html.match(/"offers"\s*:\s*\[[\s\S]{0,900}?"price"\s*:\s*"?(\d+(?:[.,]\d+)?)/)
                    || html.match(/"price"\s*:\s*"?(\d+(?:[.,]\d+)?)/)
                    || html.match(/<div class="price">\s*(?:<div class="price">)?\s*([\d\s.,]+)\s*€/);
                const price = priceMatch ? parseNumber(priceMatch[1]) : null;
                if (!price) return [];
                const img = html.match(/<meta property="og:image" content="([^"]+)"/);
                const st = stockFromCode(html);
                const zi = html.indexOf('stock-info stock-web');
                const zone = zi >= 0 ? html.slice(zi, zi + 1200) : html;
                return [{
                    title: stripTags(h1[2]),
                    price,
                    url,
                    stock: st !== null ? st : stockFromText(stripTags(zone)),
                    image: img ? absUrl(base, img[1]) : null
                }];
            }
            const out = [];
            const chunks = html.split('<li id="pdt-').slice(1);
            for (const raw of chunks) {
                const end = raw.indexOf('</li>');
                const block = end > 0 && end < 14000 ? raw.slice(0, end) : raw.slice(0, 14000);
                const t = block.match(/<h3 class="title-3">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
                const p = block.match(/<div class="price"><div class="price">([\s\S]*?)<\/div><\/div>/);
                if (!t || !p) continue;
                if (/data-is-marketplace="1"/.test(block)) continue;
                const price = parsePriceHtml(p[1]);
                if (!price) continue;
                const img = block.match(/<div class="pic">\s*<a[^>]*>\s*<img[^>]+src="([^"]+)"/);
                const st = stockFromCode(block);
                out.push({
                    title: stripTags(t[2]),
                    price,
                    url: absUrl(base, t[1]),
                    stock: st !== null ? st : stockFromText(stripTags(block)),
                    image: img ? absUrl(base, img[1]) : null
                });
            }
            return out;
        }
    },
    {
        name: 'Materiel.net',
        async search(product) {
            const base = 'https://www.materiel.net';
            const { html, url } = await fetchText(`${base}/recherche/${encodeURIComponent(searchQuery(product))}/`);
            if (/\/produit\/\d+\.html/.test(url)) {
                const h1 = html.match(/<h1([^>]*)>([\s\S]*?)<\/h1>/);
                if (!h1) return [];
                const seller = (h1[1].match(/data-seller="([^"]*)"/) || [])[1] || '';
                if (seller && !/materiel/i.test(seller)) return [];
                const jsonPrice = html.match(/"price"\s*:\s*"?(\d+(?:[.,]\d+)?)/);
                const htmlPrice = html.match(/<span class="o-product__price">([\s\S]*?)<\/span>/);
                const price = jsonPrice ? parseNumber(jsonPrice[1]) : (htmlPrice ? parsePriceHtml(htmlPrice[1]) : null);
                if (!price) return [];
                const img = html.match(/property="og:image" content="([^"]+)"/);
                const st = stockFromCode(html);
                const zi = html.indexOf('product-availability__web');
                const zone = zi >= 0 ? html.slice(zi, zi + 1500) : html;
                return [{
                    title: stripTags(h1[2]),
                    price,
                    url,
                    stock: st !== null ? st : stockFromText(stripTags(zone)),
                    image: img ? absUrl(base, img[1]) : null
                }];
            }
            const out = [];
            const re = /<a href="(https:\/\/www\.materiel\.net\/produit\/\d+\.html)"[^>]*class="c-product__link[^"]*"[^>]*title="([^"]+)"[\s\S]{0,3500}?<span class="o-product__price">([\s\S]*?)<\/span>/g;
            const matches = [...html.matchAll(re)];
            for (let i = 0; i < matches.length; i++) {
                const m = matches[i];
                // Bloc complet de la fiche (prix + disponibilité) jusqu'au produit suivant
                const block = html.slice(m.index, Math.min(matches[i + 1] ? matches[i + 1].index : html.length, m.index + 6000));
                if (/data-is-marketplace="1"|vendeur partenaire/i.test(block)) continue;
                const price = parsePriceHtml(m[3]);
                if (!price) continue;
                const img = block.match(/<img[^>]+src="([^"]+)"/);
                out.push({
                    title: decodeEntities(m[2]),
                    price,
                    url: m[1],
                    // data-stock-web : 1/2 = en stock, 9 = rupture, 4/6 = délai ; absent = pas de stock en ligne
                    stock: stockFromCode(block) === true,
                    image: img ? absUrl(base, img[1]) : null
                });
            }
            return out;
        }
    },
    {
        name: 'Rue du Commerce',
        async search(product) {
            const base = 'https://www.rueducommerce.fr';
            const { html, url } = await fetchText(`${base}/recherche/${encodeURIComponent(searchQuery(product))}/`);
            if (/\/p\/r\d+\.html/.test(url)) {
                const h1 = html.match(/<h1 class="product__title[^"]*"([^>]*)>([\s\S]*?)<\/h1>/);
                if (!h1) return [];
                const seller = ((h1[1].match(/data-seller="([^"]*)"/) || [])[1] || '').trim();
                // Seulement le vendeur officiel Rue du Commerce, pas les marchands tiers
                if (seller && !/^(rdc|rue du commerce|rueducommerce)$/i.test(seller)) return [];
                const priceMatch = html.match(/data-paypal-target="price"[^>]*data-price="([\d.]+)"/)
                    || html.match(/class="price"[^>]*data-price="([\d.]+)"/);
                const price = priceMatch ? parseNumber(priceMatch[1]) : null;
                if (!price) return [];
                const img = html.match(/<meta property="og:image" content="([^"]+)"/);
                const st = stockFromCode(html);
                const zi = html.indexOf('product__stock');
                const zone = zi >= 0 ? html.slice(Math.max(0, zi - 200), zi + 800) : html;
                return [{
                    title: stripTags(h1[2]),
                    price,
                    url,
                    stock: st !== null ? st : stockFromText(stripTags(zone)),
                    image: img ? absUrl(base, img[1]) : null
                }];
            }
            const out = [];
            const chunks = html.split('class="pdt-item"').slice(1);
            for (const raw of chunks) {
                const block = raw.slice(0, 9000);
                const t = block.match(/<a href="(\/p\/r\d+\.html)"[^>]*>\s*<h3[^>]*class\s*=\s*"title-3"[^>]*>([\s\S]*?)<\/h3>/);
                if (!t) continue;
                // Prix : bloc promo (old-price + new-price) ou prix simple <div class="price"><div class="price">…</div></div>
                const pNew = block.match(/<div class="new-price">([\s\S]*?)<\/div>/)
                    || block.match(/<div class="price">\s*<div class="price">([\s\S]*?)<\/div>/);
                const price = pNew ? parseNumber(pNew[1]) : parseNumber((block.match(/data-price="([\d.]+)"/) || [])[1] || '');
                if (!price) continue;
                if (/data-is-marketplace="1"/.test(block)) continue;
                const seller = block.match(/vendu et exp[ée]di[ée] par\s*([^<]{0,60})/i);
                if (seller && !/(rue du commerce|rdc)/i.test(seller[1])) continue;
                const img = block.match(/<img src="([^"]+)"[^>]*class="listing-product__img"/);
                const st = stockFromCode(block);
                out.push({
                    title: stripTags(t[2]),
                    price,
                    url: absUrl(base, t[1]),
                    // data-stock-web : 1/2 = en stock, 9 = rupture, 6 = « en stock dans + de 15 jours »
                    stock: st !== null ? st : stockFromText(stripTags(block)),
                    image: img ? absUrl(base, img[1]) : null
                });
            }
            return out;
        }
    },
    {
        name: 'Infomax',
        async search(product) {
            const base = 'https://infomaxparis.com';
            const { html } = await fetchText(`${base}/fr/recherche?controller=search&s=${encodeURIComponent(searchQuery(product))}`);
            const out = [];
            const re = /<div class="tvproduct-name product-title">\s*<a href="([^"]+)"[^>]*>\s*<h6[^>]*>([\s\S]*?)<\/h6>[\s\S]{0,2500}?<div class="product-price-and-shipping">[\s\S]{0,200}?<span class="price[^"]*">([\s\S]*?)<\/span>/g;
            let m;
            while ((m = re.exec(html))) {
                const price = parseNumber(m[3]);
                if (!price) continue;
                const before = html.slice(Math.max(0, m.index - 3000), m.index);
                const imgMatches = [...before.matchAll(/<img[^>]+src="([^"]+)"/g)];
                let img = imgMatches.length ? imgMatches[imgMatches.length - 1][1] : null;
                if (img && img.includes('-home_default')) img = img.replace('-home_default', '-large_default');
                const after = html.slice(m.index, m.index + 3200);
                const avail = after.match(/class="min-product--availability">([\s\S]*?)<\/span>/);
                const availTxt = avail ? stripTags(avail[1]) : '';
                out.push({
                    title: stripTags(m[2]),
                    price,
                    url: absUrl(base, m[1]),
                    // Sans mention de disponibilité, le produit est considéré comme non disponible
                    stock: !!avail && /(stock|disponible|dispo)/i.test(availTxt) && !/(rupture|épuisé|epuise|indisponible|non disponible|sur commande|précommande|precommande)/i.test(availTxt),
                    image: img ? absUrl(base, img) : null
                });
            }
            return out;
        }
    },
    {
        name: 'Compumsa',
        async search(product) {
            const base = 'https://www.compumsa.eu';
            const { html } = await fetchText(`${base}/search/${encodeURIComponent(searchQuery(product))}`);
            const out = [];
            // Le HTML Compumsa ne ferme pas toujours ses <tr> : on découpe sur les ouvertures
            const rows = html.split(/<tr\b[^>]*>/i).slice(1);
            for (const rawRow of rows) {
                const block = rawRow.slice(0, 4000);
                const priceMatch = block.match(/<td class="text-right"[^>]*>\s*([\d\s.,]+)\s*€\s*<\/td>/);
                if (!priceMatch) continue;
                const price = parseNumber(priceMatch[1]);
                if (!price) continue;
                const linkMatch = block.match(/<a\b[^>]*href="(\/item\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
                if (!linkMatch) continue;
                const img = block.match(/<img[^>]+src="([^"]+)"/);
                out.push({
                    title: stripTags(linkMatch[2]),
                    price,
                    url: absUrl(base, linkMatch[1]),
                    stock: !/(rupture|épuisé|epuise|indisponible|non disponible|disponible sous|sur commande|réapprovisionnement|reapprovisionnement|précommande|precommande)/i.test(block),
                    image: img ? absUrl(base, img[1]) : null
                });
            }
            return out;
        }
    }
];

// Boutiques supplémentaires (Grosbill, 1FODiscount, Caseking, Alternate, Cybertek, Reichelt)
// Amazon et AliExpress : lecture automatique coupée (voir politesse.mjs).
RETAILERS.push(...EXTRA_RETAILERS.filter(r => !boutiqueCoupee(r.name)));

/* ============================================================
   eBay (facultatif : nécessite EBAY_CLIENT_ID / EBAY_CLIENT_SECRET)
   ============================================================ */

function ebayConfig() {
    return {
        apiBase: (process.env.EBAY_API_BASE || 'https://api.ebay.com').replace(/\/+$/, ''),
        clientId: process.env.EBAY_CLIENT_ID || '',
        clientSecret: process.env.EBAY_CLIENT_SECRET || '',
        marketplaceId: process.env.EBAY_MARKETPLACE_ID || 'EBAY_FR'
    };
}

async function getEbayToken(cfg) {
    const res = await fetch(`${cfg.apiBase}/identity/v1/oauth2/token`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Authorization': 'Basic ' + Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64')
        },
        body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope')
    });
    if (!res.ok) throw new Error(`Jeton eBay refusé (HTTP ${res.status})`);
    const json = await res.json();
    return json.access_token || null;
}

async function ebayOffersFor(cfg, token, product) {
    const params = new URLSearchParams({
        q: product.name,
        limit: '8',
        sort: 'price',
        filter: 'buyingOptions:{FIXED_PRICE},conditions:{NEW}'
    });
    const res = await fetch(`${cfg.apiBase}/buy/browse/v1/item_summary/search?${params.toString()}`, {
        headers: {
            'Authorization': 'Bearer ' + token,
            'X-EBAY-C-MARKETPLACE-ID': cfg.marketplaceId,
            'Accept': 'application/json'
        }
    });
    if (!res.ok) return [];
    const json = await res.json();
    const items = Array.isArray(json.itemSummaries) ? json.itemSummaries : [];
    const picks = [];
    for (const item of items) {
        const price = Number(item && item.price && item.price.value);
        if (!Number.isFinite(price) || item.price.currency !== 'EUR') continue;
        const title = String(item.title || '');
        const titleNorm = normalize(title);
        if (BANNED_RE.test(titleNorm)) continue;
        const required = normalize(product.name).split(' ').filter(t => t && !STOPWORDS.has(t));
        const candSet = new Set(titleNorm.split(' '));
        if (!required.every(t => candSet.has(t))) continue;
        const sellerScore = Number(item.seller && item.seller.feedbackPercentage) || 0;
        const feedback = Number(item.seller && item.seller.feedbackScore) || 0;
        if (feedback < 100 || sellerScore < 98) continue; // vendeurs avec au moins 100 avis
        picks.push({ price: Math.round(price * 100) / 100, url: item.itemWebUrl || '', title });
        if (picks.length >= 2) break;
    }
    if (!picks.length) return [];
    picks.sort((a, b) => a.price - b.price);
    const p = picks[0];
    return [{ title: p.title, price: p.price, url: p.url, stock: true, image: null }];
}

/* ============================================================
   Images
   ============================================================ */

async function downloadImage(product, imageUrl) {
    if (!imageUrl) return null;
    try {
        const res = await lire(imageUrl, { accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8', timeoutMs: 20000, pauseMs: 300 });
        if (!res.ok) return null;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const ext = ct.includes('jpeg') || ct.includes('jpg') ? 'jpg' : ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : ct.includes('avif') ? 'avif' : null;
        if (!ext) return null;
        const bytes = res.bytes;
        if (bytes.length < 1500 || bytes.length > 8_000_000) return null;
        await mkdir(IMG_DIR, { recursive: true });
        try {
            // Vignette légère : 320 px au plus, WebP qualité 80 (les cartes affichent l'image vers 104 px)
            const opt = await new Bun.Image(bytes).resize(320, 320, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
            if (opt && opt.length > 0) {
                const fileWebp = `${product.id}.webp`;
                await writeFile(path.join(IMG_DIR, fileWebp), opt);
                await mirrorToDist(path.join(IMG_DIR, fileWebp), opt);
                return `/imgs/products/${fileWebp}`;
            }
        } catch { /* repli : image d'origine */ }
        const file = `${product.id}.${ext}`;
        await writeFile(path.join(IMG_DIR, file), bytes);
        await mirrorToDist(path.join(IMG_DIR, file), bytes);
        return `/imgs/products/${file}`;
    } catch {
        return null;
    }
}

// Rattrapage des photos manquantes : la photo principale est lue sur la fiche publique d'une offre
// existante (E.Leclerc, Alternate.de/.fr, Caseking, Infomax, 1FODiscount), puis téléchargée en WebP.
const IMAGE_BACKFILL_MERCHANT_ORDER = ['E.Leclerc', 'Alternate.de', 'Caseking', 'Infomax', '1FODiscount', 'Alternate'];
const imageBackfillFailed = new Map(); // id produit -> dernier échec (TTL 6 h)
const IMAGE_BACKFILL_FAIL_TTL_MS = 2 * 60 * 60 * 1000;
const IMAGE_PAGE_BAD_RE = /(logo|banner|banniere|placeholder|no[-_]?image|nopic|sprite|icon|favicon|avatar|flag|picto|loading|spinner|blank|pixel)/i;

function decodeImageUrl(raw) {
    return String(raw || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').trim();
}

export function parseProductImageUrl(html, pageUrl) {
    const source = String(html || '');
    const raws = [];
    for (const re of [
        /<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)/gi,
        /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image(?::secure_url)?["']/gi,
        /<meta[^>]+(?:property|name)=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)/gi,
        /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']twitter:image(?::src)?["']/gi,
        /"image"\s*:\s*"(https?[^"]+)"/gi,
        /"image"\s*:\s*\[\s*"(https?[^"]+)"/gi
    ]) {
        for (const m of source.matchAll(re)) raws.push(m[1]);
    }
    if (/e\.leclerc\//i.test(pageUrl)) {
        for (const m of source.matchAll(/https?:\\?\/\\?\/media\.e\.leclerc\\?\/[0-9]+_[0-9]+/g)) raws.push(m[0]);
    }
    let pageHost = '';
    try { pageHost = new URL(pageUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
    for (const raw of raws) {
        const clean = decodeImageUrl(raw);
        if (!clean || /^data:/i.test(clean) || /\.svg(?:$|[?#])/i.test(clean) || /\.gif(?:$|[?#])/i.test(clean)) continue;
        if (IMAGE_PAGE_BAD_RE.test(clean)) continue;
        let url;
        try { url = new URL(clean, pageUrl).toString(); } catch { continue; }
        const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
        const sameSite = host === pageHost || host.endsWith('.' + pageHost) || pageHost.endsWith('.' + host);
        const mediaOk = /(^|\.)media\.e\.leclerc$/i.test(host) || /(^|\.)m\.media-amazon\.com$/i.test(host);
        if (!sameSite && !mediaOk) continue;
        if (!/\.(?:jpe?g|png|webp|avif)(?:\?|$)/i.test(url) && !mediaOk) continue;
        return url;
    }
    return null;
}

// Alternate.de bloque les fiches produit mais alternate.fr sert la même fiche (même identifiant).
export function imageSourceUrl(merchant, url) {
    if (!url || !/^https?:\/\//i.test(url)) return '';
    if (merchant === 'Alternate.de' || /^https?:\/\/(?:www\.)?alternate\.de\//i.test(url)) {
        return url.replace(/^https?:\/\/(?:www\.)?alternate\.de\//i, 'https://www.alternate.fr/');
    }
    return url;
}

async function fetchImagePage(url) {
    const page = await lirePage(url);
    return page && page.html.length > 3000 ? page.html : '';
}

export async function backfillProductImages(data, offers, { limit = 120, maxMs = 90000, concurrency = 8 } = {}) {
    const startedAt = Date.now();
    const failBefore = Date.now() - IMAGE_BACKFILL_FAIL_TTL_MS;
    const tasks = [];
    for (const product of data.components) {
        if (!product || !product.id || product.image) continue;
        if ((imageBackfillFailed.get(product.id) || 0) > failBefore) continue;
        const list = offers && Array.isArray(offers[product.id]) ? offers[product.id] : [];
        const usable = list.filter(o => o && o.url && IMAGE_BACKFILL_MERCHANT_ORDER.includes(o.merchant))
            .sort((a, b) => IMAGE_BACKFILL_MERCHANT_ORDER.indexOf(a.merchant) - IMAGE_BACKFILL_MERCHANT_ORDER.indexOf(b.merchant));
        if (!usable.length) continue;
        tasks.push({ product, offers: usable });
        if (tasks.length >= limit) break;
    }
    if (!tasks.length) return { added: 0, tried: 0 };
    let next = 0;
    let added = 0;
    let tried = 0;
    const worker = async () => {
        while (Date.now() - startedAt < maxMs) {
            const index = next++;
            if (index >= tasks.length) break;
            const { product, offers: candidates } = tasks[index];
            tried++;
            let saved = null;
            for (const offer of candidates.slice(0, 4)) {
                if (Date.now() - startedAt >= maxMs) break;
                const pageUrl = imageSourceUrl(offer.merchant, offer.url);
                if (!pageUrl) continue;
                const html = await fetchImagePage(pageUrl);
                if (!html) continue;
                const imgUrl = parseProductImageUrl(html, pageUrl);
                if (!imgUrl) continue;
                saved = await downloadImage(product, imgUrl).catch(() => null);
                if (saved) break;
            }
            if (saved) {
                product.image = saved;
                imageBackfillFailed.delete(product.id);
                added++;
            } else {
                imageBackfillFailed.set(product.id, Date.now());
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
    return { added, tried };
}

/* ============================================================
   Relevé
   ============================================================ */

function round2(n) {
    return Math.round(n * 100) / 100;
}

function dedupeOffers(offers) {
    if (offers.length < 2) return offers;
    const ali = offers.filter(o => o.merchant === 'AliExpress');
    const rest = offers.filter(o => o.merchant !== 'AliExpress');
    // Boutiques classiques : filtre les prix aberrants (erreur de correspondance), on garde [0.5×médiane, 2×médiane]
    let keptRest = rest;
    if (rest.length >= 3) {
        const prices = rest.map(o => o.price).sort((a, b) => a - b);
        const median = prices[Math.floor(prices.length / 2)];
        keptRest = rest.filter(o => o.price >= median * 0.5 && o.price <= median * 2);
    } else if (rest.length === 2) {
        const [a, b] = [...rest].sort((x, y) => x.price - y.price);
        if (b.price > a.price * 2.2) keptRest = [a];
    }
    // AliExpress : annonce déjà contrôlée (titre exact, variante lue sur la fiche). Ses prix sont souvent
    // bien plus bas que les boutiques (import) : borne basse à 30 % de la médiane des boutiques,
    // ce qui n'écarte que les prix manifestement faux (accessoire, variante d'appel).
    let keptAli = ali;
    if (ali.length && rest.length) {
        const prices = rest.map(o => o.price).sort((a, b) => a - b);
        const median = prices[Math.floor(prices.length / 2)];
        keptAli = ali.filter(o => o.price >= median * 0.3 && o.price <= median * 2);
    }
    return offers.filter(o => keptRest.includes(o) || keptAli.includes(o));
}

async function mirrorToDist(filePath, content) {
    try {
        const rel = path.relative(path.join(ROOT, 'public'), filePath);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return;
        const distRoot = path.join(ROOT, 'dist');
        if (!existsSync(distRoot)) return;
        const target = path.join(distRoot, rel);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, content);
    } catch { /* miroir facultatif */ }
}

async function saveJson(filePath, data) {
    const tmpPath = filePath + '.tmp';
    const text = JSON.stringify(data) + '\n';
    try {
        await writeFile(tmpPath, text, 'utf8');
        await rename(tmpPath, filePath);
    } catch {
        await writeFile(filePath, text, 'utf8');
        await rm(tmpPath, { force: true }).catch(() => {});
    }
    // Le site construit (dist/) reçoit aussitôt les données mises à jour : les prix restent en direct sans reconstruction.
    await mirrorToDist(filePath, text);
}

async function refreshOnce() {
    const data = JSON.parse(await readFile(DATA_PATH, 'utf8'));
    if (!Array.isArray(data.components)) throw new Error('public/data/components.json ne contient pas de liste "components"');

    let existingOffers = { offers: {} };
    try {
        existingOffers = JSON.parse(await readFile(OFFERS_PATH, 'utf8'));
    } catch { /* fichier absent : on le créera */ }

    let historyData = { note: '', products: {} };
    try {
        historyData = JSON.parse(await readFile(HISTORY_PATH, 'utf8'));
    } catch { /* fichier absent : on le créera */ }
    if (!historyData.products || typeof historyData.products !== 'object') historyData.products = {};

    const activeRetailers = SHOPS ? RETAILERS.filter(r => SHOPS.has(r.name)) : RETAILERS;
    if (PARTIAL && !activeRetailers.length) {
        throw new Error('--shops : aucune boutique ne correspond (' + [...SHOPS].join(', ') + '). Boutiques : ' + RETAILERS.map(r => r.name).join(', '));
    }

    const cfg = ebayConfig();
    let ebayToken = null;
    if (!PARTIAL && cfg.clientId && cfg.clientSecret) {
        try {
            ebayToken = await getEbayToken(cfg);
        } catch (error) {
            console.log('eBay ignoré : ' + error.message);
        }
    }

    const nowIso = new Date().toISOString();

    // Ajout automatique : veille des modèles récents + découverte toutes catégories (relevé complet uniquement)
    const promoted = [];
    const discovered = [];
    const aliDiscovered = [];
    const autoAdded = [];
    let onlyIds = ONLY;
    if (!ONLY && (!PARTIAL || DISCOVER_ONLY)) {
        if (DISCOVER_ONLY || !NO_WATCH) promoted.push(...await promoteWatchlist(data, activeRetailers));
        if (DISCOVER_ONLY || !NO_DISCOVER) discovered.push(...await discoverCatalog(data, activeRetailers));
        if (!PARTIAL && (DISCOVER_ONLY || !NO_DISCOVER)) aliDiscovered.push(...await discoverAliExpress(data, activeRetailers));
        autoAdded.push(...promoted, ...discovered, ...aliDiscovered);
        if (DISCOVER_ONLY) {
            console.log(`Mode découverte : ${promoted.length} modèle(s) de la veille, ${discovered.length + aliDiscovered.length} découverte(s) automatique(s). Aucune sauvegarde.`);
            return true;
        }
        if (ADD_NEW) {
            onlyIds = new Set(autoAdded.map(c => c.id));
            console.log(`Mode ajout : ${onlyIds.size} nouveau(x) composant(s) à compléter.`);
            if (!onlyIds.size) return false;
        }
    }
    // Marques valeur AliExpress (RAM DDR4, SSD, CPU) : testées dès qu'AliExpress est dans le relevé
    if (!ONLY && activeRetailers.some(isAliexpress) && !NO_WATCH) {
        const aliAdded = await promoteAliExpressValues(data, activeRetailers);
        autoAdded.push(...aliAdded);
    }

    const products = data.components.filter(p => !onlyIds || onlyIds.has(p.id));
    if (!products.length) {
        console.log('Aucun composant à actualiser' + (ONLY ? ' (--only ne correspond à aucun id)' : '') + '.');
        return false;
    }

    const picksByProduct = new Map(products.map(p => [p.id, []]));
    const imageCandidates = new Map(products.map(p => [p.id, []]));
    const explainByProduct = new Map(products.map(p => [p.id, []]));
    const errors = [];
    const stats = {};
    let requests = 0;

    await Promise.all(activeRetailers.map(async retailer => {
        const st = { ok: 0, candidates: 0, matched: 0 };
        stats[retailer.name] = st;
        const aliShop = isAliexpress(retailer);
        // AliExpress n'est interrogé que pour les catégories ciblées : RAM DDR4, SSD et CPU
        const shopProducts = aliShop ? products.filter(isAliTarget) : products;
        if (aliShop) console.log(`AliExpress : ${shopProducts.length} produit(s) ciblé(s) (CPU, RAM DDR4, SSD, cartes graphiques).`);
        for (const product of shopProducts) {
            if (aliShop) {
                try {
                    const candidates = await retailer.search(product);
                    requests++;
                    st.ok++;
                    st.candidates += candidates.length;
                    if (EXPLAIN) {
                        for (const cand of candidates.slice(0, 8)) explainByProduct.get(product.id).push(`${retailer.name}: ${cand.title} (${cand.price} €)`);
                    }
                    for (const cand of candidates) {
                        if (cand.image && imageCandidates.get(product.id).length < 3) imageCandidates.get(product.id).push(cand.image);
                    }
                    const scored = [];
                    for (const cand of candidates) {
                        const score = aliCandidateScore(product, cand.title);
                        if (score == null) continue;
                        scored.push({ cand, score });
                    }
                    // Meilleur prix d'abord : les contrôles de variante ci-dessus garantissent le bon modèle
                    scored.sort((a, b) => (Number(!a.cand.stock) - Number(!b.cand.stock)) || (a.cand.price - b.cand.price) || (a.score - b.score));
                    let best = null;
                    let unconfirmed = null;
                    let fallback = null;
                    for (const entry of scored.slice(0, 4)) {
                        let info = null;
                        if (typeof retailer.enrich === 'function') {
                            try {
                                info = await retailer.enrich(product, entry.cand);
                            } catch (error) {
                                errors.push(`${product.id} @ ${retailer.name}: ${error.message}`);
                            }
                            if (info === null) continue;
                        }
                        const resolved = resolveAliOffer(product, entry.cand, info);
                        if (!resolved) continue;
                        if (resolved.stock === true) {
                            best = { ...entry, cand: resolved };
                            break;
                        }
                        if (resolved.stock === false) {
                            if (!fallback) fallback = { ...entry, cand: resolved };
                            continue;
                        }
                        // Fiche indisponible : stock non confirmé, gardé en secours si aucune offre confirmée
                        if (!unconfirmed) unconfirmed = { ...entry, cand: resolved };
                    }
                    if (!best) best = unconfirmed || fallback;
                    if (best) {
                        st.matched++;
                        const pick = {
                            merchant: retailer.name,
                            price: round2(best.cand.price),
                            url: best.cand.url,
                            stock: best.cand.stock !== false,
                            updatedAt: nowIso,
                            _title: best.cand.title,
                            _image: best.cand.image || null
                        };
                        if (best.cand.seller) pick.seller = String(best.cand.seller);
                        if (best.cand.shipping != null && Number.isFinite(Number(best.cand.shipping))) {
                            pick.shipping = round2(Math.max(0, Number(best.cand.shipping)));
                        }
                        picksByProduct.get(product.id).push(pick);
                    }
                } catch (error) {
                    errors.push(`${product.id} @ ${retailer.name}: ${error.message}`);
                }
                if (DELAY_MS) await sleep(DELAY_MS);
                continue;
            }
            try {
                const candidates = await retailer.search(product);
                requests++;
                st.ok++;
                st.candidates += candidates.length;
                if (EXPLAIN) {
                    for (const cand of candidates.slice(0, 8)) explainByProduct.get(product.id).push(`${retailer.name}: ${cand.title} (${cand.price} €)`);
                }
                const scored = [];
                for (const cand of candidates) {
                    if (cand.image && imageCandidates.get(product.id).length < 3) imageCandidates.get(product.id).push(cand.image);
                    const score = matchScore(product, cand.title);
                    if (score == null) continue;
                    scored.push({ cand, score });
                }
                scored.sort((a, b) => (Number(!a.cand.stock) - Number(!b.cand.stock))
                    || (a.score - b.score)
                    || (a.cand.price - b.cand.price));

                let best = null;
                let fallback = null;
                if (scored.length && typeof retailer.enrich === 'function') {
                    for (const entry of scored.slice(0, 4)) {
                        try {
                            const info = await retailer.enrich(product, entry.cand);
                            if (info === null) continue;
                            const merged = info && typeof info === 'object' ? { ...entry.cand, ...info } : { ...entry.cand };
                            if (info && info.title) {
                                if (matchScore(product, info.title) == null) continue;
                                merged.title = info.title;
                            }
                            const candidate = { ...entry, cand: merged };
                            if (merged.stock === false) {
                                if (!fallback) fallback = candidate;
                                continue;
                            }
                            best = candidate;
                            break;
                        } catch (error) {
                            errors.push(`${product.id} @ ${retailer.name}: ${error.message}`);
                        }
                    }
                    if (!best && fallback) best = fallback;
                } else if (scored.length) {
                    best = scored[0];
                }
                if (best && best.cand.image == null) {
                    const withImg = candidates.find(c => c.image && (c.asin ? c.asin === best.cand.asin : c.productId ? c.productId === best.cand.productId : false));
                    if (withImg) best.cand.image = withImg.image;
                }
                if (best) {
                    st.matched++;
                    const pick = {
                        merchant: retailer.name,
                        price: round2(best.cand.price),
                        url: best.cand.url,
                        stock: best.cand.stock !== false,
                        updatedAt: nowIso,
                        _title: best.cand.title,
                        _image: best.cand.image || null
                    };
                    if (best.cand.seller) pick.seller = String(best.cand.seller);
                    if (best.cand.variant) pick.variant = String(best.cand.variant).slice(0, 120);
                    if (best.cand.skuId) pick.skuId = String(best.cand.skuId);
                    if (best.cand.shipping != null && Number.isFinite(Number(best.cand.shipping))) {
                        pick.shipping = round2(Math.max(0, Number(best.cand.shipping)));
                    }
                    picksByProduct.get(product.id).push(pick);
                }
            } catch (error) {
                errors.push(`${product.id} @ ${retailer.name}: ${error.message}`);
            }
            if (DELAY_MS) await sleep(DELAY_MS);
        }
    }));

    const newOffers = { ...((onlyIds || PARTIAL) ? (existingOffers.offers || {}) : {}) };
    const partialMerchants = PARTIAL ? new Set(activeRetailers.map(r => r.name)) : null;
    let withOffers = 0;
    let imagesAdded = 0;

    for (const product of products) {
        const picks = picksByProduct.get(product.id) || [];
        const freshOffers = dedupeOffers(picks);

        if (ebayToken && !PARTIAL) {
            try {
                const extra = await ebayOffersFor(cfg, ebayToken, product);
                for (const e of extra) freshOffers.push({ merchant: 'eBay.fr', price: e.price, url: e.url, stock: true, updatedAt: nowIso });
            } catch { /* eBay facultatif */ }
        }

        let offers = freshOffers;
        let staleSkipped = false;
        if (PARTIAL) {
            // Relevé partiel : on remplace seulement les offres des boutiques ciblées, les autres sont conservées.
            const existingForProduct = (existingOffers.offers && Array.isArray(existingOffers.offers[product.id])) ? existingOffers.offers[product.id] : [];
            const kept = existingForProduct.filter(o => !partialMerchants.has(o.merchant));
            const removedStale = kept.length !== existingForProduct.length;
            offers = dedupeOffers([...kept, ...freshOffers]);
            if (!freshOffers.length && !removedStale) {
                if (DRY) {
                    console.log(`${product.id} | ${product.name}`);
                    console.log('   (aucune nouvelle offre retenue)');
                    if (EXPLAIN) for (const line of explainByProduct.get(product.id).slice(0, 10)) console.log('      ? ' + line);
                }
                continue;
            }
            staleSkipped = !freshOffers.length && removedStale;
        }

        if (!product.image && !DRY && !NO_IMAGES && !staleSkipped) {
            const tried = new Set();
            const fromPicks = offers.map(o => o._image).filter(Boolean);
            for (const imgUrl of [...fromPicks, ...(imageCandidates.get(product.id) || [])]) {
                if (tried.has(imgUrl)) continue;
                tried.add(imgUrl);
                const local = await downloadImage(product, imgUrl);
                if (local) {
                    product.image = local;
                    imagesAdded++;
                    break;
                }
            }
        }

        const offerTotal = o => Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);
        offers = offers.map(o => {
            const clean = {
                merchant: o.merchant,
                price: o.price,
                url: o.url,
                stock: o.stock !== false,
                updatedAt: o.updatedAt || nowIso
            };
            if (o.seller) clean.seller = o.seller;
            if (o.variant) clean.variant = String(o.variant).slice(0, 120);
            if (o.skuId) clean.skuId = String(o.skuId);
            if (o.shippingEstimated) clean.shippingEstimated = true;
            if (o.shipping != null && Number.isFinite(Number(o.shipping))) clean.shipping = round2(Math.max(0, Number(o.shipping)));
            return attachOfferExtras(clean);
        }).sort((a, b) => (Number(!a.stock) - Number(!b.stock)) || (offerTotal(a) - offerTotal(b)) || (a.price - b.price));

        newOffers[product.id] = offers;

        if (DRY) {
            console.log(`${product.id} | ${product.name}`);
            for (const pick of picks) console.log(`   ${pick.merchant}: ${pick.price.toFixed(2)} € (${pick.stock ? 'stock' : 'rupture'}) <- ${pick._title}`);
            if (!picks.length) {
                console.log('   (aucune offre retenue)');
                if (EXPLAIN) for (const line of explainByProduct.get(product.id).slice(0, 10)) console.log('      ? ' + line);
            }
            continue;
        }

        if (offers.length) {
            withOffers++;
            // Prix de référence : seulement s'il existe une offre en stock (une rupture ne devient jamais le prix)
            const best = offers.find(o => o.stock);
            if (best) {
                const bestTotal = round2(Number(best.price) + (best.shipping == null ? 0 : Number(best.shipping) || 0));
                product.price = bestTotal;
                product.priceUpdatedAt = nowIso;
                product.priceSource = best.merchant;

                // Historique : un point par passage (remplacé si dernier point < 5 min)
                const hist = Array.isArray(historyData.products[product.id]) ? historyData.products[product.id] : [];
                const point = { date: nowIso, price: bestTotal, merchant: best.merchant };
                const last = hist[hist.length - 1];
                if (last && Date.now() - new Date(last.date).getTime() < 5 * 60 * 1000) hist[hist.length - 1] = point;
                else hist.push(point);
                if (hist.length > 240) hist.splice(0, hist.length - 240);
                historyData.products[product.id] = hist;
            }
        }
    }

    // Retire les composants ajoutés automatiquement qui n'ont finalement aucune offre en stock
    const rolledBack = [];
    if (!DRY) {
        for (const item of autoAdded) {
            const offers = newOffers[item.id] || [];
            if (offers.some(o => o.stock !== false)) continue;
            rolledBack.push(item.id);
            delete newOffers[item.id];
            delete historyData.products[item.id];
            const idx = data.components.findIndex(c => c.id === item.id);
            if (idx !== -1) data.components.splice(idx, 1);
            for (const ext of ['jpg', 'jpeg', 'png', 'webp', 'avif']) {
                await rm(path.join(IMG_DIR, `${item.id}.${ext}`), { force: true }).catch(() => {});
            }
        }
    }

    console.log(`Requêtes : ${requests}. Composants traités : ${products.length}. Avec offres : ${withOffers}${imagesAdded ? `, photos ajoutées : ${imagesAdded}` : ''}. Erreurs : ${errors.length}.`);
    if (autoAdded.length) {
        console.log(`Ajouts automatiques : ${autoAdded.length} (veille ${promoted.length}, découverte ${discovered.length}), gardés ${autoAdded.length - rolledBack.length}${rolledBack.length ? `, retirés sans offre en stock : ${rolledBack.join(', ')}` : ''}.`);
    }
    if (DRY) console.log('Boutiques : ' + Object.entries(stats).map(([name, st]) => `${name} ${st.ok} ok / ${st.candidates} annonces / ${st.matched} retenues`).join(' ; '));
    if (errors.length) console.log('Erreurs ignorées : ' + errors.slice(0, 8).join(' | ') + (errors.length > 8 ? ' ...' : ''));

    if (DRY) return true;

    const offersOut = {
        note: "Offres relevées automatiquement sur les pages publiques des boutiques et marketplaces (Amazon.fr, Amazon.de, Amazon.es, Amazon.it, PcComponentes et AliExpress : vendeur et frais de port vers la France indiqués quand la boutique les publie ; sur AliExpress, processeurs souvent en version tray sans ventirad, et prix RAM/SSD/cartes graphiques limités à la variante exacte annoncée). Prix en euros, à vérifier chez le marchand avant achat.",
        updatedAt: nowIso,
        offers: newOffers
    };
    await saveJson(OFFERS_PATH, offersOut);

    historyData.note = "Historique du meilleur prix relevé automatiquement (prix + frais de port connus, un point par actualisation).";
    historyData.products = historyData.products;
    await saveJson(HISTORY_PATH, historyData);

    data.updatedAt = nowIso;
    data.priceSource = 'Boutiques en ligne (relevé automatique)';
    data.note = "Base locale HelPConfig. Prix relevés automatiquement sur 17 boutiques en ligne (LDLC, Materiel.net, Rue du Commerce, Infomax, Compumsa, Grosbill, 1FODiscount, Caseking, Alternate, Cybertek, Reichelt, Amazon.fr, Amazon.de, Amazon.es, Amazon.it, PcComponentes, AliExpress). Vendeur et frais de port vers la France indiqués quand la boutique les publie.";
    await saveJson(DATA_PATH, data);

    // Petites statistiques pour l'accueil (evite de telecharger toutes les offres sur la page d'accueil)
    const merchantSet = new Set();
    Object.values(newOffers).forEach(items => {
        if (!Array.isArray(items)) return;
        items.forEach(o => { if (o && o.merchant) merchantSet.add(o.merchant); });
    });
    await saveJson(STATS_PATH, {
        updatedAt: nowIso,
        components: data.components.length,
        merchants: merchantSet.size
    });

    return true;
}

/* ============================================================
   Mode direct : actualisation continue des offres existantes
   ------------------------------------------------------------
   - Fiches produit (prix + stock lus dans le JSON-LD / balises) :
     LDLC, Materiel.net, Rue du Commerce, Cybertek, Grosbill, Alternate, Infomax, Reichelt, Compumsa
     Caseking (recherche interdite par robots.txt pour Caseking, Cybertek et Grosbill : on relit la fiche)
   - Recherche :
     1FODiscount

   Chaque boutique a sa propre file, à débit limité (une requête à la
   fois ou deux pour les recherches). Après 4 échecs consécutifs, la
   boutique est mise en pause jusqu'au passage suivant. Les offres sont
   enregistrées au fil de l'eau : le site les affiche sans rechargement.
   ============================================================ */

const offerTotalPrice = o => Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);

// Fiches produit : Amazon.de / .es / .it via la fiche mobile (relevé coupé pour l'instant, voir politesse.mjs).
const PAGE_MERCHANTS = new Set(['LDLC', 'Materiel.net', 'Rue du Commerce', 'Cybertek', 'Grosbill', 'Alternate', 'Infomax', 'Reichelt', 'Compumsa', 'Amazon.de', 'Amazon.es', 'Amazon.it', 'PcComponentes', 'Caseking']);
const SEARCH_MERCHANTS = new Set(['1FODiscount', 'Amazon.fr']);
// Boutiques dont la page /recherche est interdite par robots.txt : jamais de recherche automatique chez elles.
const ROBOTS_SEARCH_BLOCKED = new Set(['LDLC', 'Materiel.net', 'Rue du Commerce', 'Cybertek', 'Grosbill', 'Caseking', 'Infomax']);

// AliExpress : offres relues au plus une fois toutes les 6 h, par petits lots réguliers
const ALI_LIVE_TTL_MS = 6 * 60 * 60 * 1000;
const ALI_LIVE_BATCH = 22;          // requêtes AliExpress au maximum par passage
const ALI_LIVE_NEW_PER_PASS = 24;   // nouveaux produits cibles explorés par passage
let aliSearchDownUntil = 0;         // pause après un blocage anti-robot de la recherche
const aliExploreSeen = new Map();    // id produit -> dernier essai d'exploration AliExpress
const ALI_EXPLORE_TTL_MS = 2 * 60 * 60 * 1000; // un produit cible sans offre est retenté après 2 h

// Croissance du catalogue en mode direct : quelques recherches par passage sur les modèles
// encore absents, ajoutés seulement s'ils sont réellement en stock chez une boutique.
const LIVE_GROW_QUERIES_PER_PASS = 3;
const LIVE_GROW_MAX_NEW = 6;
const LIVE_IMAGE_BACKFILL_PER_PASS = Math.max(0, Number(argValue('image-batch') ?? 240));
const LIVE_IMAGE_BACKFILL_BUDGET_MS = Math.max(0, Number(argValue('image-ms') ?? 240000));
const LIVE_GROW_SHOP_COOLDOWN_MS = 20 * 60 * 1000;
const LIVE_GROW_SEEN_TTL_MS = 6 * 60 * 60 * 1000;
let liveGrowCursor = 0;
const liveGrowShopDown = new Map();  // boutique -> fin de pause croissance (anti-bot, timeout…)
const liveGrowSeen = new Map();      // recherche -> dernier essai (TTL 6 h)

// Modèles valeur AliExpress (dont cartes SOYO) testés en mode direct : ajoutés uniquement
// si la fiche produit confirme le stock.
async function liveValueStep(data, offers, historyData, aliRetailer) {
    if (!aliRetailer || Date.now() < aliSearchDownUntil) return [];
    const items = await loadAliValueItems();
    // File équilibrée par catégorie : chaque passage teste de la RAM, des SSD et des cartes graphiques.
    const byCategory = new Map();
    for (const item of items) {
        if (catalogHasEquivalent(data.components, item)) continue;
        const category = item.category || 'autre';
        if (!byCategory.has(category)) byCategory.set(category, []);
        byCategory.get(category).push(item);
    }
    const ordered = [];
    for (let i = 0; ; i++) {
        let any = false;
        for (const list of byCategory.values()) {
            if (i < list.length) { ordered.push(list[i]); any = true; }
        }
        if (!any) break;
    }
    const added = [];
    let tried = 0;
    for (const item of ordered) {
        if (tried >= 6 || added.length >= 4) break;
        const key = `value:${item.id}`;
        if ((aliExploreSeen.get(key) || 0) > Date.now() - ALI_EXPLORE_TTL_MS) continue;
        aliExploreSeen.set(key, Date.now());
        tried++;
        let offer = null;
        try {
            offer = await bestAliOffer(aliRetailer, item);
        } catch (error) {
            if (/anti-robot/i.test(error.message)) {
                aliSearchDownUntil = Date.now() + 30 * 60 * 1000;
                console.log(`   ⏸ AliExpress : ${error.message} — pause 30 min`);
                break;
            }
            continue;
        }
        if (!offer || offer.stock !== true) continue;
        const product = await registerGrownProduct(data, offers, historyData, item, [{
            merchant: 'AliExpress', price: offer.price, url: offer.url, stock: true,
            seller: offer.seller, shipping: offer.shipping, image: offer.image,
            variant: offer.variant, skuId: offer.skuId
        }]);
        if (product) added.push(product);
    }
    return added;
}

function availabilityToStock(text) {
    if (!text) return null;
    if (/OutOfStock|SoldOut|Discontinued|PreOrder|BackOrder/i.test(text)) return false;
    if (/InStock|LimitedAvailability|OnlineOnly|InStore/i.test(text)) return true;
    return null;
}

// Lit le prix, le stock (et le vendeur / port quand la fiche les publie) sur une fiche produit. Renvoie { price, stock, seller?, shipping? } ou null.
export function extractPageOffer(merchant, html, pageUrl = '') {
    if (/^Amazon\.(?:de|es|it)$/.test(merchant)) {
        const parsed = parseAmazonForeignOffer(html);
        if (!parsed) return null;
        const out = { price: parsed.price };
        if (parsed.stock !== undefined) out.stock = parsed.stock;
        if (parsed.seller) out.seller = parsed.seller;
        if (parsed.shipping != null) out.shipping = parsed.shipping;
        return out;
    }
    if (merchant === 'PcComponentes') {
        const parsed = parsePcComponentesOffer(html, pageUrl);
        if (!parsed) return null;
        const out = { price: parsed.price };
        if (parsed.stock !== undefined) out.stock = parsed.stock;
        if (parsed.seller) out.seller = parsed.seller;
        if (parsed.shipping != null) out.shipping = parsed.shipping;
        return out;
    }
    if (merchant === 'Compumsa') {
        const pm = html.match(/id="ContentPlaceHolderMain_LabelPrice"[^>]*>\s*([\d\s\u00a0.,]+)\s*€/);
        if (!pm) return null;
        const price = parseNumber(pm[1]);
        if (!price) return null;
        // Bloc de disponibilité : "1 à 5 jours" (text-warning), "En stock", "Rupture de stock"…
        const si = html.indexOf('ContentPlaceHolderMain_LabelStock');
        const stockHtml = si === -1 ? '' : html.slice(si, si + 2500);
        let stock = null;
        if (/rupture|indisponible|épuisé|epuise|non disponible|bientôt|bientot|précommande|precommande/i.test(stockHtml)) stock = false;
        else if (/text-(?:warning|success|info|primary)|jours|disponible|en stock/i.test(stockHtml)) stock = true;
        return { price, stock };
    }
    if (merchant === 'Reichelt') {
        const pm = html.match(/itemprop="price"\s+content="([\d.,]+)"/) || html.match(/content="([\d.,]+)"\s+itemprop="price"/);
        if (!pm) return null;
        const price = parseNumber(pm[1]);
        if (!price) return null;
        const am = html.match(/itemprop="availability"[\s\S]{0,300}?schema\.org\/([A-Za-z]+)/);
        return { price, stock: availabilityToStock(am ? am[1] : '') };
    }
    // JSON-LD : bloc "offers" (LDLC, Materiel.net, Rue du Commerce, Alternate, Infomax)
    const start = html.search(/"offers"\s*:\s*\[?\s*\{/);
    if (start === -1) return null;
    const block = html.slice(start, start + 2500);
    const pm = block.match(/"price"\s*:\s*"?(\d+(?:[.,]\d+)?)"?/);
    if (!pm) return null;
    const price = parseNumber(pm[1]);
    if (!price) return null;
    const am = block.match(/"availability"\s*:\s*"([^"]+)"/);
    return { price, stock: availabilityToStock(am ? am[1] : '') };
}

async function fetchOfferPage(url) {
    const page = await lire(url, { timeoutMs: 15000 });
    if (!page.ok) throw new Error('HTTP ' + page.status);
    if (page.text.length <= 500) throw new Error('page vide');
    return page.text;
}

const offerSignature = list => list.map(o => `${o.merchant}|${o.price}|${o.stock ? 1 : 0}`).join(';');

function normalizeOffers(list, fallbackDate) {
    return dedupeOffers(list).map(o => {
        const clean = {
            merchant: o.merchant,
            price: round2(o.price),
            url: o.url,
            stock: o.stock !== false,
            updatedAt: o.updatedAt || fallbackDate
        };
        if (o.seller) clean.seller = o.seller;
        if (o.variant) clean.variant = String(o.variant).slice(0, 120);
        if (o.skuId) clean.skuId = String(o.skuId);
        clean.sellerType = classifySeller(o.merchant, o.seller);
        if (o.bulk) clean.bulk = true;
        if (o.shippingEstimated) clean.shippingEstimated = true;
        if (o.shipping != null && Number.isFinite(Number(o.shipping))) clean.shipping = round2(Math.max(0, Number(o.shipping)));
        return attachOfferExtras(clean);
    }).filter(o => !offerIsExcluded(o)).sort((a, b) => (Number(!a.stock) - Number(!b.stock)) || (offerTotalPrice(a) - offerTotalPrice(b)) || (a.price - b.price));
}

async function livePricePass() {
    const data = JSON.parse(await readFile(DATA_PATH, 'utf8'));
    let offersData = { offers: {} };
    try { offersData = JSON.parse(await readFile(OFFERS_PATH, 'utf8')); } catch { /* premier passage */ }
    let historyData = { products: {} };
    try { historyData = JSON.parse(await readFile(HISTORY_PATH, 'utf8')); } catch { /* premier passage */ }
    if (!offersData.offers || typeof offersData.offers !== 'object') offersData = { offers: {} };
    if (!historyData.products || typeof historyData.products !== 'object') historyData.products = {};

    const offers = offersData.offers;
    sanitizeCatalog(data, offers, historyData);
    const retailerByName = new Map(RETAILERS.map(r => [r.name, r]));
    const products = data.components.filter(c => c && typeof c.id === 'string' && typeof c.name === 'string');
    const nowIso = new Date().toISOString();
    const startedAt = Date.now();
    const counters = { tasks: 0, updated: 0, changed: 0, errors: 0, skipped: 0 };

    const lanes = new Map();
    let order = 0;
    for (const product of products) {
        const prevOffers = Array.isArray(offers[product.id]) ? offers[product.id] : [];
        for (const offer of prevOffers) {
            // Les offres issues des pages catalogue (lot) sont actualisées par lots, pas fiche par fiche.
            if (offer.bulk) continue;
            let kind = null;
            if (boutiqueCoupee(offer.merchant)) continue;
            if (PAGE_MERCHANTS.has(offer.merchant) && offer.url) kind = 'page';
            else if (SEARCH_MERCHANTS.has(offer.merchant) && retailerByName.has(offer.merchant)) kind = 'search';
            if (!kind) continue;
            const lane = lanes.get(offer.merchant) || [];
            lane.push({ product, offer, kind, order: order++ });
            lanes.set(offer.merchant, lane);
        }
    }

    // File AliExpress : offres existantes relues au plus une fois toutes les 6 h,
    // puis petits lots de produits cibles (CPU, RAM DDR4, SSD) encore sans offre.
    const aliRetailer = retailerByName.get('AliExpress');
    if (aliRetailer && Date.now() >= aliSearchDownUntil) {
        const aliTasks = [];
        const staleBefore = Date.now() - ALI_LIVE_TTL_MS;
        for (const product of products) {
            if (!isAliTarget(product)) continue;
            const prev = Array.isArray(offers[product.id]) ? offers[product.id] : [];
            const offer = prev.find(o => o && o.merchant === 'AliExpress');
            if (!offer) continue;
            if (Date.parse(offer.updatedAt || 0) > staleBefore) continue;
            aliTasks.push({ product, offer, kind: 'ali', order: order++, stale: true });
        }
        // Les kits 16 Go DDR4 sont cherchés même s'ils viennent d'une page catalogue (lot).
        const newTargets = products
            .filter(p => (!p.bulk || aliIsDdr4Kit16(p)) && isAliTarget(p) && !(Array.isArray(offers[p.id]) && offers[p.id].some(o => o && o.merchant === 'AliExpress')))
            .sort((a, b) => aliTargetPriority(a) - aliTargetPriority(b));
        let explored = 0;
        const retryBefore = Date.now() - ALI_EXPLORE_TTL_MS;
        for (const product of newTargets) {
            if (explored >= ALI_LIVE_NEW_PER_PASS) break;
            if ((aliExploreSeen.get(product.id) || 0) > retryBefore) continue;
            aliTasks.push({ product, offer: null, kind: 'ali', order: order++, stale: false });
            explored++;
        }
        // Offres existantes périmées d'abord, lot plafonné pour ne pas allonger le passage
        aliTasks.sort((a, b) => Number(b.stale) - Number(a.stale) || a.order - b.order);
        for (const task of aliTasks.slice(0, ALI_LIVE_BATCH)) {
            const lane = lanes.get('AliExpress') || [];
            lane.push(task);
            lanes.set('AliExpress', lane);
        }
    }
    counters.tasks = [...lanes.values()].reduce((total, lane) => total + lane.length, 0);

    // Écritures disque espacées (au plus une toutes les 8 s) et jamais simultanées
    let saveQueue = Promise.resolve();
    let lastPersistAt = 0;
    const persist = (force = false) => {
        saveQueue = saveQueue.then(async () => {
            const now = Date.now();
            if (!force && now - lastPersistAt < 8000) return;
            lastPersistAt = now;
            const stamp = new Date().toISOString();
            data.updatedAt = stamp;
            data.priceSource = 'Boutiques en ligne (relevé automatique)';
            await saveJson(OFFERS_PATH, {
                note: "Offres relevées automatiquement sur les pages publiques des boutiques et marketplaces (Amazon.fr, Amazon.de, Amazon.es, Amazon.it, PcComponentes et AliExpress : vendeur et frais de port vers la France indiqués quand la boutique les publie ; sur AliExpress, processeurs souvent en version tray sans ventirad, et prix RAM/SSD/cartes graphiques limités à la variante exacte annoncée). Prix en euros, à vérifier chez le marchand avant achat.",
                updatedAt: stamp,
                offers
            });
            historyData.note = "Historique du meilleur prix relevé automatiquement (prix + frais de port connus, un point par actualisation).";
            await saveJson(HISTORY_PATH, historyData);
            await saveJson(DATA_PATH, data);
        }).catch(error => console.log('Écriture des données impossible : ' + error.message));
        return saveQueue;
    };

    // Applique le résultat d'une offre : offre, meilleur prix du composant et historique
    const prixSuspect = creerControlePrix(data.components, offers);
    const applyOffer = async (product, offer, pick) => {
        if (prixSuspect(product, pick)) { counters.skipped++; return; } // prix démesuré : l'ancienne offre reste
        const current = Array.isArray(offers[product.id]) ? offers[product.id] : [];
        const index = current.findIndex(o => o.merchant === offer.merchant);
        const before = offerSignature(current);
        const nextRaw = current.slice();
        if (index === -1) nextRaw.push(pick);
        else nextRaw[index] = pick;
        const next = normalizeOffers(nextRaw, nowIso);
        if (offerSignature(next) !== before) counters.changed++;
        offers[product.id] = next;
        counters.updated++;

        const best = next.find(o => o.stock);
        if (best) {
            const bestTotal = round2(offerTotalPrice(best));
            const stamp = new Date().toISOString();
            product.price = bestTotal;
            product.priceUpdatedAt = stamp;
            product.priceSource = best.merchant;

            const hist = Array.isArray(historyData.products[product.id]) ? historyData.products[product.id] : [];
            const point = { date: stamp, price: bestTotal, merchant: best.merchant };
            const last = hist[hist.length - 1];
            const lastMs = last ? Date.now() - new Date(last.date).getTime() : Infinity;
            if (last && lastMs < 5 * 60 * 1000) hist[hist.length - 1] = point;
            else if (last && last.price === point.price && last.merchant === point.merchant && lastMs < 30 * 60 * 1000) hist[hist.length - 1] = point;
            else hist.push(point);
            if (hist.length > 240) hist.splice(0, hist.length - 240);
            historyData.products[product.id] = hist;
        }
        await persist();
    };

    const laneStats = {};
    const runLane = async (merchant, items) => {
        const st = laneStats[merchant] = { total: items.length, ok: 0, failed: 0, skipped: 0, ms: 0, paused: null };
        const isPage = PAGE_MERCHANTS.has(merchant);
        // PcComponentes (Cloudflare) et les Amazon étrangers sont relus plus doucement pour éviter les blocages anti-robot.
        const workers = isPage ? (merchant === 'PcComponentes' ? 1 : 2) : merchant === 'AliExpress' ? 1 : 3;
        const gap = merchant === 'LDLC' ? Math.max(LIVE_GAP_MS, 1500)
            : merchant === 'PcComponentes' ? Math.max(LIVE_GAP_MS, 4000)
            : /^Amazon\.(?:de|es|it)$/.test(merchant) ? Math.max(LIVE_GAP_MS, 1200)
            : LIVE_GAP_MS;
        let cursor = 0;
        let nextStart = 0;
        let consecutiveFailures = 0;
        const worker = async () => {
            while (cursor < items.length) {
                if (st.paused) break;
                const { product, offer, kind } = items[cursor++];
                const wait = nextStart - Date.now();
                if (wait > 0) await sleep(wait);
                if (st.paused) break;
                nextStart = Date.now() + gap;
                const s = Date.now();
                try {
                    let pick = null;
                    if (kind === 'ali') {
                        aliExploreSeen.set(product.id, Date.now());
                        const retailer = retailerByName.get(merchant);
                        const candidates = await retailer.search(product);
                        const scored = [];
                        for (const cand of candidates) {
                            const score = aliCandidateScore(product, cand.title);
                            if (score == null) continue;
                            scored.push({ cand, score });
                        }
                        scored.sort((a, b) => a.cand.price - b.cand.price || a.score - b.score);
                        let resolved = null;
                        let unconfirmed = null;
                        let soldOut = null;
                        for (const entry of scored.slice(0, 4)) {
                            let info = null;
                            if (typeof retailer.enrich === 'function') {
                                try { info = await retailer.enrich(product, entry.cand); } catch { info = null; }
                                if (info === null) continue;
                            }
                            const r = resolveAliOffer(product, entry.cand, info);
                            if (!r) continue;
                            if (r.stock === true) { resolved = r; break; }
                            if (r.stock === false) { if (!soldOut) soldOut = r; continue; }
                            if (!unconfirmed) unconfirmed = r;
                        }
                        // Fiche en rupture : l'offre est marquée en rupture (jamais en stock).
                        if (!resolved) resolved = unconfirmed || soldOut;
                        if (!resolved) throw new Error('aucune correspondance (anti-bot ?)');
                        pick = {
                            merchant,
                            price: round2(resolved.price),
                            url: resolved.url,
                            stock: resolved.stock !== false,
                            updatedAt: new Date().toISOString()
                        };
                        if (resolved.seller) pick.seller = String(resolved.seller);
                        if (resolved.variant) pick.variant = String(resolved.variant).slice(0, 120);
                        if (resolved.skuId) pick.skuId = String(resolved.skuId);
                        if (resolved.shipping != null && Number.isFinite(Number(resolved.shipping))) {
                            pick.shipping = round2(Math.max(0, Number(resolved.shipping)));
                        }
                        // Même fiche qu'avant : on conserve le vendeur, le port et la variante déjà connus
                        if (offer && String(offer.url || '').split('?')[0] === String(pick.url || '').split('?')[0]) {
                            if (offer.seller && !pick.seller) pick.seller = offer.seller;
                            if (offer.variant && !pick.variant) pick.variant = offer.variant;
                            if (offer.skuId && !pick.skuId) pick.skuId = offer.skuId;
                            if (offer.shipping != null && pick.shipping == null) {
                                pick.shipping = offer.shipping;
                                if (offer.shippingEstimated) pick.shippingEstimated = true;
                            }
                        }
                    } else if (kind === 'page') {
                        let fetchUrl = offer.url;
                        if (/^Amazon\.(?:de|es|it)$/.test(merchant)) {
                            // Fiche mobile : la fiche bureau d'amazon.de / .es / .it répond par un défi anti-robot.
                            const asin = (offer.url.match(/\/dp\/([A-Z0-9]{10})/) || offer.url.match(/\/gp\/aw\/d\/([A-Z0-9]{10})/) || [])[1];
                            if (asin) fetchUrl = `https://www.amazon.${merchant.split('.')[1]}/gp/aw/d/${asin}`;
                        }
                        // La fiche mobile des Amazon étrangers varie selon les appels (parfois sans bloc achat) : 2 essais.
                        const foreignAmazon = /^Amazon\.(?:de|es|it)$/.test(merchant);
                        const attempts = foreignAmazon ? 2 : 1;
                        let parsed = null;
                        for (let attempt = 0; attempt < attempts && !parsed; attempt++) {
                            if (attempt) await sleep(350 + Math.floor(Math.random() * 350));
                            try {
                                const html = await fetchOfferPage(fetchUrl);
                                parsed = extractPageOffer(merchant, html, offer.url);
                            } catch (error) {
                                if (attempt === attempts - 1) throw error;
                            }
                        }
                        pick = null;
                        if (parsed) {
                            pick = {
                                merchant,
                                price: round2(parsed.price),
                                url: offer.url,
                                stock: parsed.stock == null ? offer.stock !== false : parsed.stock,
                                updatedAt: new Date().toISOString()
                            };
                            if (parsed.seller) pick.seller = parsed.seller;
                            else if (offer.seller) pick.seller = offer.seller;
                            if (parsed.shipping != null) {
                                pick.shipping = round2(Math.max(0, Number(parsed.shipping)));
                            } else if (offer.shipping != null) {
                                pick.shipping = offer.shipping;
                                if (offer.shippingEstimated) pick.shippingEstimated = true;
                            }
                        } else if (foreignAmazon) {
                            // Repli : relire la même fiche (même ASIN) dans les résultats de recherche, qui donnent
                            // le prix et les frais de livraison vers la France. Le vendeur déjà connu est conservé.
                            const offerAsin = (offer.url.match(/\/dp\/([A-Z0-9]{10})/) || [])[1] || '';
                            try {
                                const cands = await retailerByName.get(merchant).search(product) || [];
                                const same = cands.find(c => {
                                    const a = (String(c.url || '').match(/\/dp\/([A-Z0-9]{10})/) || [])[1] || '';
                                    return offerAsin && a === offerAsin && c.price > 0 && matchScore(product, c.title) != null;
                                });
                                if (same) {
                                    pick = {
                                        merchant,
                                        price: round2(same.price),
                                        url: offer.url,
                                        stock: same.stock !== false,
                                        updatedAt: new Date().toISOString()
                                    };
                                    if (offer.seller) pick.seller = offer.seller;
                                    if (same.shipping != null && Number.isFinite(Number(same.shipping))) {
                                        pick.shipping = round2(Math.max(0, Number(same.shipping)));
                                    } else if (offer.shipping != null) {
                                        pick.shipping = offer.shipping;
                                        if (offer.shippingEstimated) pick.shippingEstimated = true;
                                    }
                                }
                            } catch { /* échec comptabilisé ci-dessous */ }
                        }
                        if (!pick) throw new Error('prix introuvable sur la fiche');
                    } else {
                        const candidates = await retailerByName.get(merchant).search(product);
                        const scored = [];
                        for (const cand of candidates) {
                            const score = matchScore(product, cand.title);
                            if (score == null) continue;
                            scored.push({ cand, score });
                        }
                        scored.sort((a, b) => (Number(!a.cand.stock) - Number(!b.cand.stock))
                            || (a.score - b.score)
                            || (a.cand.price - b.cand.price));
                        const best = scored[0] || null;
                        if (!best) throw new Error('aucune correspondance (anti-bot ?)');
                        pick = {
                            merchant,
                            price: round2(best.cand.price),
                            url: best.cand.url,
                            stock: best.cand.stock !== false,
                            updatedAt: new Date().toISOString()
                        };
                        if (best.cand.seller) pick.seller = String(best.cand.seller);
                        if (best.cand.shipping != null && Number.isFinite(Number(best.cand.shipping))) {
                            pick.shipping = round2(Math.max(0, Number(best.cand.shipping)));
                        }
                        // Même fiche qu'avant : on conserve le vendeur et les frais de port déjà connus
                        if (offer.url === pick.url) {
                            if (offer.seller && !pick.seller) pick.seller = offer.seller;
                            if (offer.shipping != null && pick.shipping == null) {
                                pick.shipping = offer.shipping;
                                if (offer.shippingEstimated) pick.shippingEstimated = true;
                            }
                        }
                    }
                    consecutiveFailures = 0;
                    st.ok++;
                    st.ms += Date.now() - s;
                    await applyOffer(product, offer || { merchant, url: pick.url }, pick);
                } catch (error) {
                    st.failed++;
                    counters.errors++;
                    consecutiveFailures++;
                    // Boutique arrêtée (refus ou robots.txt illisible) : on passe à autre chose tout de suite.
                    if (error.arret && !st.paused) st.paused = error.message;
                    if (kind === 'ali' && /anti-robot/i.test(error.message)) {
                        aliSearchDownUntil = Date.now() + 30 * 60 * 1000;
                        st.paused = 'anti-robot (pause 30 min)';
                        console.log(`   ⏸ AliExpress : ${error.message} — pause 30 min`);
                        break;
                    }
                    // Amazon étrangers : une fiche sans bloc achat ne met pas toute la boutique en pause ;
                    // les offres suivantes sont relues et les fiches ratées seront retentées au passage suivant.
                    const softPageMiss = /^Amazon\.(?:de|es|it)$/.test(merchant) && /prix introuvable/.test(error.message);
                    if (consecutiveFailures >= 4 && !st.paused && !softPageMiss) {
                        st.paused = error.message;
                        console.log(`   ⏸ ${merchant} : ${error.message} — boutique mise en pause jusqu'au prochain passage`);
                    }
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(workers, items.length) }, () => worker()));
        st.skipped = Math.max(0, items.length - st.ok - st.failed);
        counters.skipped += st.skipped;
    };

    await Promise.all([...lanes.entries()].map(([merchant, items]) => runLane(merchant, items)));

    // Croissance du catalogue au fil du temps : quelques recherches tournantes par passage.
    if (!NO_GROW && !NO_DISCOVER) {
        try {
            const queue = buildGrowthQueries(data);
            const batch = [];
            const nowMs = Date.now();
            let scanned = 0;
            while (batch.length < LIVE_GROW_QUERIES_PER_PASS && queue.length && scanned < queue.length) {
                const query = queue[liveGrowCursor % queue.length];
                liveGrowCursor++;
                scanned++;
                const key = `grow:${query.category}|${normalize(query.name)}`;
                if ((liveGrowSeen.get(key) || 0) > nowMs - LIVE_GROW_SEEN_TTL_MS) continue;
                liveGrowSeen.set(key, nowMs);
                batch.push(query);
            }
            if (batch.length) {
                const grown = await growCatalog(data, offers, historyData, { queries: batch, maxNew: LIVE_GROW_MAX_NEW });
                if (grown.length) counters.grown = (counters.grown || 0) + grown.length;
            }
        } catch (error) {
            console.log('Croissance du catalogue : ' + error.message);
        }
    }
    // Modèles valeur AliExpress (dont les cartes SOYO) : ajoutés seulement si la fiche confirme le stock.
    if (!NO_GROW && !NO_WATCH) {
        try {
            const grown = await liveValueStep(data, offers, historyData, aliRetailer);
            if (grown.length) counters.grown = (counters.grown || 0) + grown.length;
        } catch (error) {
            console.log('Modèles valeur AliExpress : ' + error.message);
        }
    }
    // Cibles marchandes vérifiées (RAM Gigastone sur Amazon, etc.) : ajout unique, puis relevé normal.
    if (!NO_GROW && !NO_WATCH) {
        try {
            const marketAdded = await promoteMarketTargets(data, offers, historyData);
            if (marketAdded.length) counters.grown = (counters.grown || 0) + marketAdded.length;
        } catch (error) {
            console.log('Cibles marchandes : ' + error.message);
        }
    }
    // Croissance de masse + actualisation par pages catalogue (Caseking, 1FODiscount, Infomax).
    if (!NO_GROW && !NO_BULK) {
        try {
            const belowTarget = data.components.length < BULK_TARGET;
            const defaultMs = belowTarget ? 120000 : 20000;
            const budgetMs = Math.max(0, Number(argValue('bulk-ms') ?? defaultMs));
            if (budgetMs > 0) {
                const bulkRes = await bulkCatalogStep(data, offers, historyData, {
                    maxMs: budgetMs,
                    onSaved: () => persist(true)
                });
                if (bulkRes.newProducts) counters.grown = (counters.grown || 0) + bulkRes.newProducts;
                counters.bulkUpdated = (counters.bulkUpdated || 0) + (bulkRes.updatedOffers || 0);
            }
        } catch (error) {
            console.log('Catalogue (pages) : ' + error.message);
        }
    }

    // Découverte JSON-LD (TopAchat) : nouveaux composants et nouvelles offres sur les produits existants.
    // Travaille sur les objets du passage en cours puis sauvegarde avec le reste : aucune écriture perdue.
    if (!NO_GROW && !NO_WATCH && !NO_JSONLD && JSONLD_MS > 0) {
        try {
            const jsonLdRes = await discoverJsonLdStep(data, offers, historyData, {
                maxMinutes: JSONLD_MS / 60000,
                maxProducts: 40,
                maxNew: 20,
                pages: 2,
                gapMs: 900
            });
            if (jsonLdRes.newComponents || jsonLdRes.newOffers || jsonLdRes.updatedOffers) {
                if (jsonLdRes.newComponents) counters.grown = (counters.grown || 0) + jsonLdRes.newComponents;
                counters.jsonLdOffers = (counters.jsonLdOffers || 0) + jsonLdRes.newOffers + jsonLdRes.updatedOffers;
                persist(true);
            }
        } catch (error) {
            console.log('Découverte JSON-LD : ' + error.message);
        }
    }

    // Rattrapage des photos manquantes sur les fiches des offres existantes (lot limité par passage).
    if (!NO_IMAGES) {
        try {
            const imageRes = await backfillProductImages(data, offers, {
                limit: LIVE_IMAGE_BACKFILL_PER_PASS,
                maxMs: LIVE_IMAGE_BACKFILL_BUDGET_MS
            });
            if (imageRes.added) {
                counters.images = imageRes.added;
                console.log(`Images : ${imageRes.added} photo(s) ajoutée(s) (${imageRes.tried} fiche(s) essayée(s)).`);
            }
        } catch (error) {
            console.log('Images manquantes : ' + error.message);
        }
    }

    await persist(true);

    const merchantSet = new Set();
    Object.values(offers).forEach(items => { if (Array.isArray(items)) items.forEach(o => { if (o && o.merchant) merchantSet.add(o.merchant); }); });
    await saveJson(STATS_PATH, { updatedAt: data.updatedAt, components: data.components.length, merchants: merchantSet.size });
    // État des marchands pour le bandeau et le panneau de fraîcheur du site.
    try {
        const healthMerchants = {};
        for (const [name, st] of Object.entries(laneStats)) {
            healthMerchants[name] = { ok: st.ok, total: st.total, failed: st.failed, paused: st.paused || null, lastPass: new Date().toISOString() };
        }
        await saveJson(HEALTH_PATH, { updatedAt: new Date().toISOString(), merchants: healthMerchants });
    } catch { /* santé facultative */ }
    return { ...counters, laneStats, seconds: Math.round((Date.now() - startedAt) / 1000) };
}

// Croissance seule du catalogue (--grow) : garder le mode direct arrêté pendant l'écriture des fichiers.
async function growOnce() {
    const data = JSON.parse(await readFile(DATA_PATH, 'utf8'));
    let offersData = { offers: {} };
    try { offersData = JSON.parse(await readFile(OFFERS_PATH, 'utf8')); } catch { /* premier passage */ }
    let historyData = { products: {} };
    try { historyData = JSON.parse(await readFile(HISTORY_PATH, 'utf8')); } catch { /* premier passage */ }
    if (!offersData.offers || typeof offersData.offers !== 'object') offersData = { offers: {} };
    if (!historyData.products || typeof historyData.products !== 'object') historyData = { products: {} };
    const startedAt = Date.now();
    const deadline = startedAt + GROW_SECONDS * 1000;
    const before = data.components.length;
    const totalAdded = [];
    console.log(`Croissance du catalogue : ${GROW_SECONDS} s au plus, ${GROW_MAX} ajout(s) au plus.`);
    while (Date.now() < deadline && totalAdded.length < GROW_MAX) {
        const queue = buildGrowthQueries(data);
        if (!queue.length) break;
        const chunk = [];
        const nowMs = Date.now();
        let scanned = 0;
        while (chunk.length < 12 && scanned < queue.length) {
            const query = queue[liveGrowCursor % queue.length];
            liveGrowCursor++;
            scanned++;
            const key = `grow:${query.category}|${normalize(query.name)}`;
            if ((liveGrowSeen.get(key) || 0) > nowMs - LIVE_GROW_SEEN_TTL_MS) continue;
            liveGrowSeen.set(key, nowMs);
            chunk.push(query);
        }
        if (!chunk.length) break;
        const added = await growCatalog(data, offersData.offers, historyData, { queries: chunk, maxNew: GROW_MAX - totalAdded.length });
        totalAdded.push(...added);
        const stamp = new Date().toISOString();
        data.updatedAt = stamp;
        data.priceSource = 'Boutiques en ligne (relevé automatique)';
        await saveJson(OFFERS_PATH, {
            note: "Offres relevées automatiquement sur les pages publiques des boutiques et marketplaces (Amazon.fr, Amazon.de, Amazon.es, Amazon.it, PcComponentes et AliExpress : vendeur et frais de port vers la France indiqués quand la boutique les publie ; sur AliExpress, processeurs souvent en version tray sans ventirad, et prix RAM/SSD/cartes graphiques limités à la variante exacte annoncée). Prix en euros, à vérifier chez le marchand avant achat.",
            updatedAt: stamp,
            offers: offersData.offers
        });
        historyData.note = "Historique du meilleur prix relevé automatiquement (prix + frais de port connus, un point par actualisation).";
        await saveJson(HISTORY_PATH, historyData);
        await saveJson(DATA_PATH, data);
        console.log(`Croissance : lot terminé, ${totalAdded.length}/${GROW_MAX} ajout(s), ${data.components.length} composants (${Math.round((Date.now() - startedAt) / 1000)} s).`);
    }
    const merchantSet = new Set();
    Object.values(offersData.offers).forEach(items => { if (Array.isArray(items)) items.forEach(o => { if (o && o.merchant) merchantSet.add(o.merchant); }); });
    try { await saveJson(STATS_PATH, { updatedAt: data.updatedAt, components: data.components.length, merchants: merchantSet.size }); } catch { /* stats facultatives */ }
    const counts = {};
    for (const c of data.components) counts[c.category] = (counts[c.category] || 0) + 1;
    console.log(`Croissance terminée : ${data.components.length - before} nouveau(x) composant(s), ${data.components.length} au total. Répartition : ${JSON.stringify(counts)}.`);
}

async function main() {
    await loadEnvFile();

    if (GROW_ONLY) {
        await growOnce();
        return;
    }

    if (LIVE) {
        const shopCount = PAGE_MERCHANTS.size + SEARCH_MERCHANTS.size;
        console.log(`Mode direct : ${shopCount} boutiques suivies en continu, pause ${LIVE_GAP_MS} ms entre deux requêtes par boutique (Ctrl+C pour arrêter).`);
        while (true) {
            const t0 = Date.now();
            try {
                const res = await livePricePass();
                console.log(`[${new Date().toLocaleTimeString('fr-FR')}] Passage terminé en ${res.seconds} s : ${res.updated}/${res.tasks} offres relues, ${res.changed} modifiées, ${res.errors} erreurs, ${res.skipped} non relues${res.grown ? `, ${res.grown} nouveau(x) composant(s)` : ''}.`);
                for (const [name, st] of Object.entries(res.laneStats)) {
                    const avg = st.ok ? Math.round(st.ms / st.ok) : 0;
                    console.log(`   ${name.padEnd(16)} ${String(st.ok).padStart(3)}/${String(st.total).padEnd(3)} (${avg} ms/req)${st.failed ? `, ${st.failed} échecs` : ''}${st.paused ? ` — pause : ${st.paused}` : ''}`);
                }
            } catch (error) {
                console.log('Erreur pendant le relevé direct : ' + error.message);
            }
            await sleep(Math.max(1000, LIVE_INTERVAL_S * 1000 - (Date.now() - t0)));
        }
    }

    if (!WATCH) {
        await refreshOnce();
        return;
    }

    const minutes = Math.max(10, Number(process.env.PRICE_REFRESH_MINUTES) || 60);
    console.log(`Mode veille : actualisation toutes les ${minutes} minutes (Ctrl+C pour arrêter).`);
    while (true) {
        try {
            console.log(`\n[${new Date().toLocaleString('fr-FR')}] Relevé des prix...`);
            await refreshOnce();
        } catch (error) {
            console.log('Erreur pendant le relevé : ' + error.message);
        }
        await sleep(minutes * 60 * 1000);
    }
}

if (import.meta.main) {
    main().catch(error => {
        console.error('Erreur : ' + error.message);
        process.exitCode = 1;
    });
}

