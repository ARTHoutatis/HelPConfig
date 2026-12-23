#!/usr/bin/env node
// Découverte autonome de composants : pages catégorie d'une boutique -> liens produit
// -> lecture du JSON-LD (schema.org Product/Offer) de chaque fiche -> ajout au catalogue.
//
// Première source branchée : TopAchat (boutique française, JSON-LD complet avec prix EUR,
// stock, vendeur, référence). Aucune clé, aucun service payant, aucun navigateur.
//
// Deux façons de l'utiliser :
// 1. Intégrée au relevé direct (scripts/update-prices.mjs --live) : discoverJsonLdStep()
//    travaille directement sur les objets du passage en cours, puis le relevé sauvegarde
//    (l'autopilote garde ainsi la main sur les fichiers : aucune écriture concurrente perdue).
// 2. En script autonome : `node scripts/discover-components.mjs`. Il attend la fin d'un
//    passage du relevé direct (ligne « Passage terminé » dans logs/live.log) avant d'écrire,
//    puis vérifie que ses ajouts sont toujours là 20 s plus tard (sinon il réessaie).
//
// Principes :
// - un modèle déjà présent au catalogue n'est jamais dupliqué : l'offre TopAchat est
//   rattachée au produit existant (nouveau marchand) ;
// - un modèle absent est ajouté avec SON prix réel relevé sur la fiche (jamais inventé),
//   ses specs déduites du nom et de la description officielle (même moteur que le reste du
//   catalogue : inferBulkProduct), et son offre TopAchat datée ;
// - toute offre est validée avant écriture : devise EUR, prix dans la plage de la catégorie,
//   disponibilité en stock, état neuf, URL de la fiche sur le domaine attendu, vendeur direct,
//   champs obligatoires de la catégorie présents (mêmes règles que scripts/validate-data.mjs) ;
// - scripts/discover-state.json retient la page atteinte par catégorie (rotation).
//
// Usage autonome :
//   node scripts/discover-components.mjs --dry-run --pages=1 --max-products=20
//   node scripts/discover-components.mjs --category=cooling,case --pages=1 --max-new=30
// Options : --source=topachat | --category=a,b | --pages=N | --max-products=N | --max-new=N |
// --max-minutes=N | --gap-ms=N | --dry-run | --no-state | --no-wait
import { readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractJsonLdOffers, extractJsonLdBlocks, findProductNodes } from './extract-offer.mjs';
import { inferBulkProduct, matchScore, growthValueOk } from './update-prices.mjs';
import { lire } from './politesse.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DIST_DATA_DIR = path.join(ROOT, 'dist', 'data');
const PATHS = {
    components: path.join(DATA_DIR, 'components.json'),
    offers: path.join(DATA_DIR, 'offers.json'),
    history: path.join(DATA_DIR, 'price-history.json'),
    stats: path.join(DATA_DIR, 'stats.json')
};
const STATE_PATH = path.join(ROOT, 'scripts', 'discover-state.json');
const LIVE_LOG_PATH = path.join(ROOT, 'logs', 'live.log');

const FETCH_TIMEOUT_MS = 15000;
const SHIPPING_ESTIMATE = 8.9;
const MERCHANT = 'TopAchat';
const MERCHANT_DOMAIN = 'topachat.com';


// Bornes de prix par catégorie (identiques à validate-data.mjs).
const PRICE_RANGE = {
    cpu: [20, 12000], gpu: [40, 25000], motherboard: [25, 3000], ram: [8, 2000],
    storage: [8, 5000], psu: [15, 1500], case: [15, 1500], cooling: [8, 1200]
};
// Mêmes planchers que la croissance du relevé (protection contre les accessoires).
const MIN_PRICE = { cpu: 25, gpu: 40, motherboard: 25, ram: 15, storage: 12, psu: 18, case: 15, cooling: 8 };
// Champs obligatoires par catégorie (identiques à validate-data.mjs).
const REQUIRED = {
    cpu: ['socket', 'ramTypes'],
    gpu: ['tdp', 'length'],
    motherboard: ['socket', 'ramType', 'formFactor'],
    ram: ['type', 'capacityGo', 'speed', 'formFactor'], // modules : null si la boutique ne le dit pas
    storage: ['interface', 'capacityGo'],
    psu: ['wattage', 'efficiency'],
    case: ['formFactors'],
    cooling: ['coolerType', 'tdpRating', 'sockets']
};

// Pages catégorie TopAchat : code de rubrique -> catégorie HelPConfig.
const TOPACHAT_CATEGORIES = [
    { hint: 'cpu', path: 'wpr' },
    { hint: 'gpu', path: 'wgfx_pcie' },
    { hint: 'motherboard', path: 'w_cm_1700' },
    { hint: 'motherboard', path: 'w_cm_1851' },
    { hint: 'motherboard', path: 'w_cm_am5' },
    { hint: 'motherboard', path: 'w_cm_am4' },
    { hint: 'ram', path: 'wme_ddr5' },
    { hint: 'ram', path: 'wme_ddr4' },
    { hint: 'storage', path: 'w_ssd' },
    { hint: 'psu', path: 'w_ali' },
    { hint: 'case', path: 'w_boi_sa' },
    { hint: 'cooling', path: 'w_ven' }
];
const TOPACHAT_BASE = 'https://www.topachat.com';
const categoryUrl = (code, page) => `${TOPACHAT_BASE}/pages/produits_cat_est_micro_puis_rubrique_est_${code}${page > 1 ? `_puis_page_est_${page}` : ''}.html`;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const round2 = n => Math.round(n * 100) / 100;
const normKey = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/×/g, 'x').replace(/[^a-z0-9]+/g, ' ').trim();

function parseArgs(argv) {
    const args = new Map();
    for (const raw of argv) {
        if (!raw.startsWith('--')) continue;
        const eq = raw.indexOf('=');
        const key = (eq === -1 ? raw.slice(2) : raw.slice(2, eq)).trim();
        args.set(key, eq === -1 ? true : raw.slice(eq + 1));
    }
    const list = key => (typeof args.get(key) === 'string' ? args.get(key).split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : []);
    return {
        source: typeof args.get('source') === 'string' ? args.get('source').toLowerCase() : 'topachat',
        categories: list('category'),
        pages: Math.min(10, Math.max(1, Number(args.get('pages')) || 1)),
        maxProducts: Math.max(1, Number(args.get('max-products')) || 60),
        maxNew: Math.max(0, Number(args.get('max-new')) || 40),
        maxMinutes: Math.min(30, Math.max(1, Number(args.get('max-minutes')) || 5)),
        gapMs: Math.max(300, Number(args.get('gap-ms')) || 1200),
        dryRun: args.has('dry-run'),
        useState: !args.has('no-state'),
        wait: !args.has('no-wait')
    };
}

async function fetchHtml(url) {
    const page = await lire(url, { timeoutMs: FETCH_TIMEOUT_MS });
    if (!page.ok) throw new Error(`HTTP ${page.status}`);
    if (page.text.length < 2000) throw new Error('page vide');
    return page.text;
}

async function readJson(filePath, fallback) {
    try { return JSON.parse(await readFile(filePath, 'utf8')); } catch { return fallback; }
}

// Écriture atomique avec réessais : sous Windows, l'autopilote qui lit le fichier au même
// instant peut bloquer brièvement le rename (EPERM/EBUSY). On réessaie, puis on bascule
// sur une écriture directe (même stratégie que saveJson dans update-prices.mjs).
async function writeTextSafe(filePath, text, { mirror = true } = {}) {
    const tmp = `${filePath}.discover.tmp`;
    await writeFile(tmp, text, 'utf8');
    let done = false;
    for (let attempt = 0; attempt < 6 && !done; attempt++) {
        try {
            await rename(tmp, filePath);
            done = true;
        } catch {
            await sleep(120 + attempt * 120);
        }
    }
    if (!done) {
        try { await writeFile(filePath, text, 'utf8'); } finally { await rm(tmp, { force: true }).catch(() => {}); }
    }
    if (mirror && filePath.startsWith(DATA_DIR) && existsSync(DIST_DATA_DIR)) {
        try { await writeFile(path.join(DIST_DATA_DIR, path.basename(filePath)), text, 'utf8'); } catch { /* miroir facultatif */ }
    }
}

// Clé d'URL stable pour comparer les fiches (hôte sans www, sans ancre ni slash final).
function urlKey(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    try {
        const u = new URL(text);
        u.hash = '';
        u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
        return u.toString().replace(/\/$/, '');
    } catch {
        return text.replace(/#.*$/, '').replace(/\/$/, '');
    }
}

// Liens produit d'une page catégorie TopAchat (relatifs ou absolus, sans paramètres ni ancre).
function productLinksFromHtml(html) {
    const out = new Set();
    const re = /href="((?:https?:\/\/(?:www\.)?topachat\.com)?\/pages\/detail2_cat_est_[^"#?]+\.html)"/g;
    let m;
    while ((m = re.exec(html))) {
        const href = m[1];
        const url = /^https?:\/\//i.test(href) ? href : `${TOPACHAT_BASE}${href}`;
        out.add(url);
    }
    return [...out];
}

function fieldMissing(value) {
    return value == null || value === '' || (Array.isArray(value) && value.length === 0);
}

// Contrôles d'une offre lue dans le JSON-LD de la fiche produit.
function validateOffer(offer, pageUrl, hint) {
    if (!offer) return 'aucune offre JSON-LD';
    if (offer.availability !== 'in_stock') return `disponibilité non en stock (${offer.availability})`;
    if (offer.condition === 'used' || offer.condition === 'refurbished') return `état ${offer.condition}`;
    if (offer.currency && !/^(EUR|€)$/.test(String(offer.currency).toUpperCase())) return 'devise non EUR';
    const price = round2(Number(offer.price));
    const [min, max] = PRICE_RANGE[hint] || [1, 99999];
    if (!Number.isFinite(price) || price < Math.max(min, MIN_PRICE[hint] || 1) || price > max) return `prix hors plage (${offer.price})`;
    if (offer.priceHigh && Number(offer.priceHigh) > price * 1.5) return 'fourchette de prix trop large (plusieurs variantes)';
    let host = '';
    try { host = new URL(offer.url || pageUrl).hostname.toLowerCase(); } catch { return 'URL invalide'; }
    if (!host.endsWith(MERCHANT_DOMAIN)) return `URL hors ${MERCHANT_DOMAIN}`;
    if (!pageUrl.startsWith(TOPACHAT_BASE)) return 'URL de fiche inattendue';
    const seller = String(offer.seller || '').trim();
    if (seller && !/top\s*achat/i.test(seller)) return `vendeur tiers (${seller})`;
    return null;
}

// Contrôles du produit déduit du nom (mêmes règles que le catalogue).
function validateItem(item, hint, offer) {
    if (!item || !item.name || !item.id) return 'nom non reconnu';
    if (item.category !== hint) return `catégorie déduite ${item.category} ≠ ${hint}`;
    for (const field of REQUIRED[item.category] || []) {
        if (fieldMissing(item[field])) return `champ ${field} manquant`;
    }
    const name = String(item.name);
    if (/\b(necc|ecc|rdimm|lrdimm|registered|buffered)\b/i.test(name.replace(/\bnon[-\s]?ecc\b/gi, ''))) return 'RAM ECC/serveur';
    if (item.category === 'ram' && Number(item.capacityGo) > 256) return 'RAM > 256 Go';
    if (item.category === 'case' && /\b(tinker board|raspberry pi|single board)\b/i.test(name)) return 'faux boîtier';
    if (/\b(p[âa]te thermique|thermal paste|ventilateur de bo[iî]tier|kit eau|tapis|souris|clavier|[ée]cran|casque)\b/i.test(name)) return 'accessoire';
    if (offer.name && /\b(occasion|reconditionn[ée]|reconditionne|reacondicionado)\b/i.test(offer.name)) return 'produit non neuf';
    return null;
}

// Titre passé au moteur d'inférence du catalogue : le nom JSON-LD de TopAchat est court
// (sans taille mémoire, interface, rendement…). On ajoute uniquement les indices lus dans
// la description officielle de la fiche (aucune valeur inventée), dans un format que les
// inférences existantes reconnaissent (inferBulkProduct).
function buildInferTitle(hint, name, description) {
    const d = String(description || '');
    const n = String(name || '');
    const extra = [];
    if (hint === 'gpu') {
        if (!/\b\d{1,2}\s*(?:Go|GB)\b/i.test(n)) {
            const m = d.match(/\b(\d{1,2})\s*Go\s*(?:GDDR\d?|G7|G6)/i) || d.match(/\b(\d{1,2})\s*Go\b/i);
            if (m) extra.push(`${m[1]} Go`);
        }
    }
    if (hint === 'storage') {
        if (!/\b(?:nvme|sata)\b/i.test(n)) {
            if (/\bnvme\b|\bpcie\b|\bm\.2\b/i.test(d)) extra.push('NVMe');
            else if (/\bsata\b/i.test(d)) extra.push('SATA');
        }
        if (!/\b\d{1,4}\s*(?:Go|GB|To|TB)\b/i.test(n)) {
            const c = d.match(/\b(\d{1,4})\s*(?:Go|GB)\b/i) || d.match(/\b(\d{1,2})\s*(?:To|TB)\b/i);
            if (c) extra.push(/to|tb/i.test(c[0]) ? `${c[1]} To` : `${c[1]} Go`);
        }
    }
    if (hint === 'psu') {
        if (!/\b\d{3,4}\s*W\b/i.test(n)) {
            const w = d.match(/\b(\d{3,4})\s*W\b/i);
            if (w && Number(w[1]) >= 300 && Number(w[1]) <= 2000) extra.push(`${w[1]} W`);
        }
        const m = d.match(/\b80\s*\+\s*(?:gold|platinum|bronze|silver|titanium)|cybenetics\s+(?:gold|platinum|bronze|silver|titanium)\b/i);
        if (m) extra.push(m[0]);
    }
    if (hint === 'ram') {
        if (!/\bddr[45]\b/i.test(n)) {
            const t = d.match(/\bDDR([45])\b/i);
            if (t) extra.push(`DDR${t[1]}`);
        }
        if (!/\b\d{4,5}\s*(?:MHz|MT\/s)?\b/i.test(n)) {
            const s = d.match(/\b(2133|2400|2666|3000|3200|3600|4000|4400|4800|5200|5600|6000|6400|6600|6800|7000|7200|7600|8000|8400|9000)\s*(?:MHz|MT\/s)?\b/i);
            if (s) extra.push(s[1]);
        }
        if (!/\b\d{1,3}\s*(?:Go|GB)\b/i.test(n)) {
            const kit = d.match(/\b(\d)\s*[x×*]\s*(\d{1,3})\s*(?:Go|GB)\b/i);
            if (kit) extra.push(`${kit[1]}x${kit[2]} Go`);
            else {
                const cap = d.match(/\b(\d{1,3})\s*(?:Go|GB)\b/i);
                if (cap) extra.push(`${cap[1]} Go`);
            }
        }
    }
    if (hint === 'motherboard') {
        if (!/\bddr[45]\b/i.test(n)) {
            const t = d.match(/\bDDR([45])\b/i);
            if (t) extra.push(`DDR${t[1]}`);
        }
    }
    if (hint === 'case') {
        if (/\bE-?ATX\b|\bATX\b/i.test(d)) extra.push('ATX');
        if (/\bMicro-?ATX\b|\bm\.?ATX\b/i.test(d)) extra.push('mATX');
        if (/\bMini-?ITX\b|\bITX\b/i.test(d)) extra.push('ITX');
    }
    if (hint === 'cooling') {
        if (/\bwatercooling\b|\baio\b/i.test(d)) extra.push('Watercooling');
        if (!/\b(120|240|280|360|420)\s*mm\b/i.test(n)) {
            const r = d.match(/\b(120|240|280|360|420)\s*mm\b/i);
            if (r) extra.push(`${r[1]} mm`);
        }
    }
    const prefix = hint === 'case' ? 'Boitier ' : (hint === 'psu' ? 'Alimentation ' : '');
    return `${prefix}${name}${extra.length ? ' ' + extra.join(' ') : ''}`.trim();
}

// Produit du catalogue équivalent (même catégorie) : clé de nom identique ou matchScore.
function findEquivalent(components, item, title) {
    const key = normKey(item.name);
    let fallback = null;
    for (const c of components) {
        if (!c || c.category !== item.category) continue;
        if (normKey(c.name) === key) return c;
        try {
            if (matchScore(c, title || item.name) != null && !fallback) fallback = c;
        } catch { /* ignore */ }
    }
    return fallback;
}

function makeOffer(offer, stamp) {
    const out = {
        merchant: MERCHANT,
        price: round2(Number(offer.price)),
        url: offer.url,
        stock: true,
        updatedAt: stamp,
        sellerType: 'direct',
        shipping: SHIPPING_ESTIMATE,
        shippingEstimated: true
    };
    const seller = String(offer.seller || '').trim();
    if (seller && !/top\s*achat/i.test(seller)) out.seller = seller;
    return out;
}

const offerTotal = o => Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);

function sortOffers(list) {
    return [...list].sort((a, b) =>
        Number(b.stock !== false) - Number(a.stock !== false)
        || offerTotal(a) - offerTotal(b)
        || Number(a.price) - Number(b.price));
}

/* ============================================================
   Phase réseau : pages catégorie + fiches -> ajouts proposés
   ============================================================ */

export async function collectTopachat({ components, offers, categories = [], pages = 1, maxProducts = 60, maxNew = 40, gapMs = 1200, maxMinutes = 5, state = null, log = console.log }) {
    const stamp = new Date().toISOString();
    const startedAt = Date.now();
    const deadline = startedAt + maxMinutes * 60 * 1000;
    if (!state) state = {};
    if (!state.topachat || typeof state.topachat !== 'object') state.topachat = {};
    const offerMap = offers && typeof offers === 'object' ? offers : {};
    const knownUrls = new Set();
    for (const list of Object.values(offerMap)) {
        for (const o of Array.isArray(list) ? list : []) if (o && o.url) knownUrls.add(urlKey(o.url));
    }
    const cats = TOPACHAT_CATEGORIES.filter(c => !categories.length || categories.includes(c.hint));
    log(`Découverte ${MERCHANT} : ${cats.length} catégorie(s), ${pages} page(s) chacune, ${maxProducts} fiche(s) max, ${maxNew} ajout(s) max, budget ${maxMinutes} min.`);

    // Pages catégorie -> liens produit, regroupés par catégorie puis entrelacés :
    // chaque catégorie garde sa chance dans la limite maxProducts.
    const linksByCat = new Map();
    const seenLinks = new Set();
    let pagesFetched = 0, pagesFailed = 0;
    for (const cat of cats) {
        if (Date.now() >= deadline) break;
        const knownPages = Math.max(1, Number(state.topachat[`${cat.path}_pages`]) || 1);
        const start = ((Number(state.topachat[cat.path]) || 1) - 1 + knownPages) % knownPages + 1;
        let visited = 0;
        for (let i = 0; i < pages; i++) {
            if (Date.now() >= deadline) break;
            let page = start + i;
            if (page > knownPages && state.topachat[`${cat.path}_pages`]) page = ((page - 1) % knownPages) + 1;
            const url = categoryUrl(cat.path, page);
            try {
                const html = await fetchHtml(url);
                pagesFetched++;
                visited = i + 1;
                const found = productLinksFromHtml(html);
                const pageNums = [...html.matchAll(/page_est_(\d+)(?:\.html)?/g)].map(m => Number(m[1])).filter(n => Number.isFinite(n));
                const known = Math.max(Number(state.topachat[`${cat.path}_pages`]) || 1, page, ...pageNums);
                if (known !== Number(state.topachat[`${cat.path}_pages`])) state.topachat[`${cat.path}_pages`] = known;
                for (const link of found) {
                    const key = urlKey(link);
                    if (!key || seenLinks.has(key)) continue;
                    seenLinks.add(key);
                    if (!linksByCat.has(cat.path)) linksByCat.set(cat.path, []);
                    linksByCat.get(cat.path).push({ url: link, hint: cat.hint, code: cat.path });
                }
                if (!found.length) break;
            } catch (error) {
                if (error.arret) log(`   ${error.message}`);
                pagesFailed++;
                break;
            }
            if (gapMs) await sleep(gapMs);
        }
        state.topachat[cat.path] = (((start - 1) + Math.max(1, visited)) % Math.max(1, Number(state.topachat[`${cat.path}_pages`]) || 1)) + 1;
    }
    const links = [];
    const queues = [...linksByCat.values()];
    while (queues.some(q => q.length)) {
        for (const q of queues) if (q.length) links.push(q.shift());
    }
    log(`Pages catégorie : ${pagesFetched} lue(s), ${pagesFailed} en échec, ${links.length} lien(s) produit distinct(s).`);

    // Fiches produit -> JSON-LD -> offres validées.
    const stats = { fetched: 0, failed: 0, rejected: 0, noOffer: 0 };
    const reasons = new Map();
    const noteReason = reason => { const base = String(reason).replace(/\(.*?\)/g, '').trim().slice(0, 60); reasons.set(base, (reasons.get(base) || 0) + 1); };
    const additions = [];       // { item, offer, name, url }
    const matchedOffers = [];   // { productId, offer, name, url }
    const takenIds = new Set(components.map(c => c.id));
    let processed = 0;
    let addedCount = 0;

    for (const link of links) {
        if (Date.now() >= deadline) break;
        // Les fiches déjà connues ne comptent pas dans la limite : seules les nouvelles fiches sont lues.
        if (knownUrls.has(link.url)) continue;
        if (processed >= maxProducts) break;
        processed++;
        let html;
        try {
            html = await fetchHtml(link.url);
            stats.fetched++;
        } catch (error) {
            stats.failed++;
            noteReason(error.robots ? 'robots.txt interdit' : 'fiche inaccessible');
            if (error.arret) { log(`   ${error.message}`); break; }
            if (gapMs) await sleep(gapMs);
            continue;
        }
        let offersFound = [];
        try { offersFound = extractJsonLdOffers(html, link.url); } catch { offersFound = []; }
        let description = '';
        try {
            for (const block of extractJsonLdBlocks(html)) {
                const nodes = findProductNodes(block);
                if (nodes.length) { description = String(nodes[0].description || ''); break; }
            }
        } catch { description = ''; }
        const offer = offersFound.find(o => validateOffer(o, link.url, link.hint) == null);
        if (!offer) {
            if (!offersFound.length) stats.noOffer++; else stats.rejected++;
            noteReason(offersFound.length ? validateOffer(offersFound[0], link.url, link.hint) || 'offre invalide' : 'aucune offre JSON-LD');
            if (gapMs) await sleep(gapMs);
            continue;
        }
        const offerUrl = offer.url || link.url;
        if (knownUrls.has(urlKey(offerUrl))) { if (gapMs) await sleep(gapMs); continue; }

        let item = null;
        try { item = inferBulkProduct({ title: buildInferTitle(link.hint, offer.name, description), categoryHint: link.hint }); } catch { item = null; }
        const invalid = validateItem(item, link.hint, offer);
        if (invalid) {
            stats.rejected++;
            noteReason(invalid);
            if (gapMs) await sleep(gapMs);
            continue;
        }

        const cleanOffer = makeOffer({ ...offer, url: offerUrl }, stamp);
        const existing = findEquivalent(components, item, offer.name);
        if (existing) {
            const prevMatch = matchedOffers.find(m => m.productId === existing.id);
            if (prevMatch) {
                if (offerTotal(cleanOffer) < offerTotal(prevMatch.offer)) prevMatch.offer = cleanOffer;
            } else {
                matchedOffers.push({ productId: existing.id, offer: cleanOffer, name: existing.name, url: offerUrl });
            }
            if (gapMs) await sleep(gapMs);
            continue;
        }
        // Doublon parmi les nouveaux de ce passage ? On garde l'offre la moins chère.
        const dupNew = additions.find(a => a.item.category === item.category && (normKey(a.item.name) === normKey(item.name)
            || (() => { try { return matchScore(a.item, item.name) != null || matchScore(item, a.item.name) != null; } catch { return false; } })()));
        if (dupNew) {
            if (offerTotal(cleanOffer) < offerTotal(dupNew.offer)) dupNew.offer = cleanOffer;
            if (gapMs) await sleep(gapMs);
            continue;
        }
        if (addedCount >= maxNew) { noteReason('limite max-new atteinte'); if (gapMs) await sleep(gapMs); continue; }
        const total = round2(offerTotal(cleanOffer));
        if (!growthValueOk(item, total, { components }, offerMap)) {
            stats.rejected++;
            noteReason('moins intéressant que l\'existant');
            if (gapMs) await sleep(gapMs);
            continue;
        }
        let id = item.id;
        let n = 2;
        while (takenIds.has(id)) id = `${item.id}-${n++}`;
        takenIds.add(id);
        additions.push({ item: { ...item, id }, offer: cleanOffer, name: item.name, url: offerUrl });
        addedCount++;
        if (gapMs) await sleep(gapMs);
    }

    log(`Fiches : ${stats.fetched} lue(s), ${stats.failed} en échec, ${stats.noOffer} sans offre, ${stats.rejected} rejetée(s).`);
    for (const [reason, count] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) log(`   ignoré : ${reason} (${count})`);
    log(`Résultat : ${additions.length} nouveau(x) composant(s), ${matchedOffers.length} offre(s) ${MERCHANT} pour des produits existants.`);
    for (const add of additions.slice(0, 12)) log(`   + ${add.item.id} | ${add.item.name} | ${add.offer.price.toFixed(2)} €`);
    if (additions.length > 12) log(`   … et ${additions.length - 12} autre(s).`);
    for (const m of matchedOffers.slice(0, 8)) log(`   ~ ${m.productId} | ${m.offer.price.toFixed(2)} €`);
    if (matchedOffers.length > 8) log(`   … et ${matchedOffers.length - 8} autre(s).`);
    return { additions, matchedOffers, stats, state };
}

/* ============================================================
   Fusion dans les données (objets en mémoire, sans écriture disque)
   ============================================================ */

export function applyDiscovery({ components, offers, historyProducts, additions, matchedOffers, stamp = new Date().toISOString() }) {
    const offerMap = offers && typeof offers === 'object' ? offers : {};
    const histMap = historyProducts && typeof historyProducts === 'object' ? historyProducts : {};
    const usedUrls = new Set();
    for (const list of Object.values(offerMap)) for (const o of Array.isArray(list) ? list : []) if (o && o.url) usedUrls.add(urlKey(o.url));
    let newComponents = 0, newOffers = 0, updatedOffers = 0;

    const upsertOffer = (product, offer) => {
        const list = Array.isArray(offerMap[product.id]) ? offerMap[product.id].slice() : [];
        const stamped = { ...offer, updatedAt: stamp };
        const idx = list.findIndex(o => o && o.merchant === MERCHANT);
        if (idx >= 0) { list[idx] = stamped; updatedOffers++; } else { list.push(stamped); newOffers++; }
        const sorted = sortOffers(list);
        offerMap[product.id] = sorted;
        const best = sorted.find(o => o.stock !== false);
        if (!best) return;
        const total = round2(offerTotal(best));
        const prevPrice = Number(product.price);
        if (!(prevPrice > 0) || total < prevPrice) {
            product.price = total;
            product.priceUpdatedAt = stamp;
            product.priceSource = best.merchant;
        }
        const hist = Array.isArray(histMap[product.id]) ? histMap[product.id] : [];
        const last = hist[hist.length - 1];
        if (!last || last.price !== total || last.merchant !== best.merchant) {
            hist.push({ date: stamp, price: total, merchant: best.merchant });
            histMap[product.id] = hist;
        }
    };

    for (const m of matchedOffers || []) {
        const product = components.find(c => c && c.id === m.productId);
        const key = urlKey(m.offer.url);
        if (!product || usedUrls.has(key)) continue;
        usedUrls.add(key);
        upsertOffer(product, m.offer);
    }
    for (const add of additions || []) {
        const key = urlKey(add.offer.url);
        if (usedUrls.has(key)) continue;
        const eq = findEquivalent(components, add.item, add.name);
        if (eq) {
            usedUrls.add(key);
            upsertOffer(eq, add.offer);
            continue;
        }
        let id = add.item.id;
        let n = 2;
        const ids = new Set(components.map(c => c.id));
        while (ids.has(id)) id = `${add.item.id}-${n++}`;
        const offer = { ...add.offer, updatedAt: stamp };
        const total = round2(offerTotal(offer));
        const product = { ...add.item, id, bulk: true, price: total, priceUpdatedAt: stamp, priceSource: MERCHANT };
        components.push(product);
        offerMap[id] = [offer];
        histMap[id] = [{ date: stamp, price: total, merchant: MERCHANT }];
        usedUrls.add(key);
        newComponents++;
    }
    return { newComponents, newOffers, updatedOffers };
}

/* ============================================================
   Étape appelée par le relevé direct (objets du passage en cours)
   ============================================================ */

export async function discoverJsonLdStep(data, offers, historyData, opts = {}) {
    const { maxMinutes = 0.4, maxProducts = 12, maxNew = 6, gapMs = 900, categories = [], pages = 1, log = console.log } = opts;
    const state = opts.state || await readJson(STATE_PATH, {});
    if (!state.topachat || typeof state.topachat !== 'object') state.topachat = {};
    if (!Array.isArray(data?.components)) return { newComponents: 0, newOffers: 0, updatedOffers: 0, additions: 0 };
    const result = await collectTopachat({
        components: data.components,
        offers,
        categories, pages, maxProducts, maxNew, gapMs, maxMinutes, state, log
    });
    const stamp = new Date().toISOString();
    const applied = applyDiscovery({
        components: data.components,
        offers,
        historyProducts: historyData?.products || {},
        additions: result.additions,
        matchedOffers: result.matchedOffers,
        stamp
    });
    try { await writeTextSafe(STATE_PATH, JSON.stringify(result.state) + '\n'); } catch { /* état facultatif */ }
    return { ...applied, additions: result.additions.length, state: result.state };
}

/* ============================================================
   Script autonome : attend une fenêtre sûre avant d'écrire
   ============================================================ */

// Lecture rapide de la fin du journal (on ne relit que ce qui a été ajouté depuis le
// dernier passage) : la détection de « Passage terminé » doit être quasi immédiate.
async function waitForWindow(timeoutMs = 13 * 60 * 1000, log = console.log) {
    const { open } = await import('node:fs/promises');
    const sizeOf = () => stat(LIVE_LOG_PATH).then(s => s.size).catch(() => 0);
    let offset = await sizeOf();
    const start = Date.now();
    let lastChange = Date.now();
    log('Attente d\'une fenêtre sûre (fin du passage en cours du relevé direct)…');
    while (Date.now() - start < timeoutMs) {
        const size = await sizeOf();
        if (size < offset) { offset = 0; lastChange = Date.now(); }
        if (size > offset) {
            lastChange = Date.now();
            const length = Math.min(size - offset, 262144);
            const buf = Buffer.alloc(length);
            try {
                const fh = await open(LIVE_LOG_PATH, 'r');
                try { await fh.read(buf, 0, length, size - length); } finally { await fh.close(); }
            } catch { /* journal en cours d'écriture : nouvel essai */ }
            const chunk = buf.toString('utf8');
            offset = size;
            if (chunk.includes('Passage terminé')) return true;
        }
        if (Date.now() - lastChange > 10 * 60 * 1000) return true; // journal inactif : relevé arrêté
        await sleep(10);
    }
    return false;
}

async function commitStandalone(additions, matchedOffers, state, log) {
    for (let attempt = 1; attempt <= 3; attempt++) {
        const compData = await readJson(PATHS.components, null);
        const offersData = await readJson(PATHS.offers, { offers: {} });
        const histData = await readJson(PATHS.history, { products: {} });
        const statsData = await readJson(PATHS.stats, null);
        if (!compData || !Array.isArray(compData.components)) throw new Error('components.json illisible au moment de la fusion');
        if (!offersData.offers || typeof offersData.offers !== 'object') offersData.offers = {};
        if (!histData.products || typeof histData.products !== 'object') histData.products = {};
        const stamp = new Date().toISOString();
        const applied = applyDiscovery({
            components: compData.components,
            offers: offersData.offers,
            historyProducts: histData.products,
            additions, matchedOffers, stamp
        });
        if (!applied.newComponents && !applied.newOffers && !applied.updatedOffers) {
            log('Aucun changement retenu à la fusion (doublons ou données déjà présentes).');
            try { await writeTextSafe(STATE_PATH, JSON.stringify(state) + '\n'); } catch { /* facultatif */ }
            return applied;
        }
        compData.updatedAt = stamp;
        offersData.updatedAt = stamp;
        histData.updatedAt = stamp;
        const t0 = Date.now();
        const texts = [
            [PATHS.history, JSON.stringify(histData) + '\n'],
            [PATHS.offers, JSON.stringify(offersData) + '\n'],
            [PATHS.components, JSON.stringify(compData) + '\n']
        ];
        let statsText = '';
        if (statsData && typeof statsData === 'object') {
            const merchants = new Set();
            for (const list of Object.values(offersData.offers)) for (const o of Array.isArray(list) ? list : []) if (o && o.merchant) merchants.add(o.merchant);
            statsData.components = compData.components.length;
            if (merchants.size) statsData.merchants = merchants.size;
            statsData.updatedAt = stamp;
            statsText = JSON.stringify(statsData) + '\n';
        }
        // Écriture des seuls fichiers de données d'abord (chemin critique) ; le miroir dist/ suit.
        for (const [file, text] of texts) await writeTextSafe(file, text, { mirror: false });
        if (statsText) await writeTextSafe(PATHS.stats, statsText, { mirror: false });
        const writeMs = Date.now() - t0;
        for (const [file, text] of texts) {
            if (existsSync(DIST_DATA_DIR)) { try { await writeFile(path.join(DIST_DATA_DIR, path.basename(file)), text, 'utf8'); } catch { /* facultatif */ } }
        }
        if (statsText && existsSync(DIST_DATA_DIR)) { try { await writeFile(path.join(DIST_DATA_DIR, 'stats.json'), statsText, 'utf8'); } catch { /* facultatif */ } }
        log(`Écrit (essai ${attempt}, ${writeMs} ms) : +${applied.newComponents} composant(s), +${applied.newOffers} nouvelle(s) offre(s), ${applied.updatedOffers} offre(s) mise(s) à jour. Catalogue : ${compData.components.length} composants.`);
        // Vérification : le passage suivant du relevé a relu puis réécrit les fichiers.
        let lost = false;
        for (const waitMs of [12000, 25000, 45000]) {
            await sleep(waitMs);
            const check = await readJson(PATHS.components, { components: [] });
            const checkOffers = await readJson(PATHS.offers, { offers: {} });
            lost = (additions || []).some(add => {
                const eq = check.components.find(c => c && c.id === add.item.id) || findEquivalent(check.components, add.item, add.name);
                if (!eq) return true;
                return !Array.isArray(checkOffers.offers[eq.id]) || !checkOffers.offers[eq.id].some(o => o && o.merchant === MERCHANT && o.url === add.offer.url);
            });
            if (lost) break;
        }
        if (!lost) return applied;
        log('Les ajouts ont été écrasés par un passage du relevé : nouvel essai après la fin du passage suivant.');
        const ok = await waitForWindow(13 * 60 * 1000, log).catch(() => false);
        if (!ok) break;
    }
    throw new Error('impossible de conserver les ajouts face au relevé direct (réessayer quand l\'autopilote est arrêté)');
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.source !== 'topachat') {
        console.log(`Source inconnue : ${opts.source} (seule source branchée : topachat).`);
        process.exitCode = 1;
        return;
    }
    const compData = await readJson(PATHS.components, null);
    const offersData = await readJson(PATHS.offers, { offers: {} });
    if (!compData || !Array.isArray(compData.components)) {
        console.log('components.json illisible ou sans liste "components" : arrêt sans écriture.');
        process.exitCode = 1;
        return;
    }
    if (!offersData.offers || typeof offersData.offers !== 'object') offersData.offers = {};
    const state = opts.useState ? await readJson(STATE_PATH, {}) : {};
    if (!state.topachat || typeof state.topachat !== 'object') state.topachat = {};

    const startedAt = Date.now();
    const result = await collectTopachat({
        components: compData.components,
        offers: offersData.offers,
        categories: opts.categories,
        pages: opts.pages,
        maxProducts: opts.maxProducts,
        maxNew: opts.maxNew,
        gapMs: opts.gapMs,
        maxMinutes: opts.maxMinutes,
        state
    });
    if (opts.dryRun) {
        console.log('Simulation (--dry-run) : aucune écriture.');
        return;
    }
    if (!result.additions.length && !result.matchedOffers.length) {
        console.log('Rien à écrire : les fichiers de données restent inchangés.');
        if (opts.useState) await writeTextSafe(STATE_PATH, JSON.stringify(state) + '\n');
        return;
    }
    if (opts.wait && existsSync(LIVE_LOG_PATH)) {
        const ok = await waitForWindow(13 * 60 * 1000);
        if (!ok) console.log('Fenêtre non détectée dans le délai : écriture immédiate (l\'autopilote semble arrêté ou lent).');
    }
    const applied = await commitStandalone(result.additions, result.matchedOffers, state, console.log);
    console.log(`Terminé en ${Math.round((Date.now() - startedAt) / 1000)} s.`);
    return applied;
}

if (import.meta.main) {
    main().catch(error => {
        console.error('Erreur découverte : ' + error.message);
        process.exitCode = 1;
    });
}
