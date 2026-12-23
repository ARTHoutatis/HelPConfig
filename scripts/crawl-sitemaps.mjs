#!/usr/bin/env node
/**
 * HelPConfig - Collecte par sitemaps + JSON-LD (gratuit, sans clé, sans navigateur)
 *
 * Remplace la lecture des pages de recherche (interdites par robots.txt chez LDLC,
 * Materiel.net, Cybertek, Grosbill et Rue du Commerce) par une lecture lente des
 * fiches produit autorisées :
 *   sitemap de la boutique -> URL de fiches produit -> JSON-LD Product/Offer
 *   (prix, stock, code-barres, marque, vendeur) -> offre validée -> catalogue.
 *
 * Principes :
 * - robots.txt est lu et respecté pour chaque domaine (User-agent: HelPConfigBot/1.0) ;
 * - une seule requête à la fois par boutique, 1,5 s d'écart par défaut, arrêt de la
 *   boutique au premier 403 / 429 / page de vérification (aucun contournement) ;
 * - seuls les vendeurs directs sont retenus (pas de marketplace), prix en euros,
 *   neuf, en stock, prix dans la plage de la catégorie ;
 * - un modèle déjà présent au catalogue n'est jamais dupliqué : l'offre est
 *   rattachée au produit existant (même catégorie + nom normalisé ou matchScore) ;
 * - un modèle absent n'est ajouté que si le prix est intéressant (growthValueOk),
 *   avec les mêmes contrôles que scripts/validate-data.mjs ;
 * - état (curseurs, catégories déjà vues, file de révision des noms non reconnus) dans
 *   scripts/sitemap-state.json : chaque passage reprend là où le précédent s'est arrêté ;
 *   un nom non reconnu n'est jamais rejeté pour de bon (state.review), il est retenté
 *   dès que CLASSIFIER_VERSION change ;
 * - écriture atomique des fichiers de données + miroir dist/data (comme le relevé).
 *
 * Boutiques :
 *   topachat : sitemap produits, catégorie lue dans l'URL (rubrique_est_xxx) ;
 *   cybertek, grosbill : sitemap produits, préfiltre du slug puis catégorie lue
 *              dans le fil d'Ariane (BreadcrumbList) du JSON-LD ;
 *   ldlc     : pour l'instant, rafraîchissement des fiches LDLC déjà présentes
 *              dans offers.json (prix et stock lus dans le JSON-LD).
 *
 * Usage :
 *   node scripts/crawl-sitemaps.mjs                         (passage complet : 8 min max, 80 pages/boutique)
 *   node scripts/crawl-sitemaps.mjs --dry-run --max-pages=8 --minutes=1
 *   node scripts/crawl-sitemaps.mjs --shops=cybertek,grosbill --max-pages=60 --minutes=5
 * Options : --shops=... --minutes=N --max-pages=N --gap-ms=N --max-new=N
 *           --refresh-share=0.5 --no-refresh --dry-run --force
 */

import { readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractJsonLdOffers, extractJsonLdBlocks, findProductNodes } from './extract-offer.mjs';
import { inferBulkProduct, matchScore, growthValueOk, MODELES_CONNUS, AIO_TDP } from './update-prices.mjs';
import { textIsNotNew } from '../src/pages/offer-logic.js';
import { UA, robotsDe, robotsAllows } from './politesse.mjs';
import { FAMILLES, classerFiche, lireProprietes, trouverMemeModele, categorieDepuisFil, slugFamilles } from './classifieur.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DIST_DATA_DIR = path.join(ROOT, 'dist', 'data');
const PATHS = {
    components: path.join(DATA_DIR, 'components.json'),
    offers: path.join(DATA_DIR, 'offers.json'),
    history: path.join(DATA_DIR, 'price-history.json'),
    stats: path.join(DATA_DIR, 'stats.json')
};
const STATE_PATH = path.join(__dirname, 'sitemap-state.json');
const LIVE_LOG_PATH = path.join(ROOT, 'logs', 'live.log');
// Version du classifieur de noms : à augmenter quand les règles de reconnaissance changent,
// pour que les noms de la file de révision (state.review) soient retentés automatiquement.
const CLASSIFIER_VERSION = 3;

const BLOCK_RE = /(just a moment|cf-chl-|attention required!|access denied|request blocked|acc[èe]s refus[ée]|captcha-delivery|px-captcha|datadome)/i;
const SHIPPING_ESTIMATE = 8.9;
const FETCH_TIMEOUT_MS = 25000;

// Bornes de prix par catégorie (identiques à validate-data.mjs).
const PRICE_RANGE = {
    cpu: [20, 12000], gpu: [40, 25000], motherboard: [25, 3000], ram: [8, 2000],
    storage: [8, 5000], psu: [15, 1500], case: [15, 1500], cooling: [8, 1200]
};
// Mêmes planchers que la croissance du relevé (protection contre les accessoires).
const MIN_PRICE = { cpu: 25, gpu: 40, motherboard: 25, ram: 15, storage: 12, psu: 18, case: 15, cooling: 8 };
// Champs obligatoires par catégorie (identiques à validate-data.mjs).
// Refroidissement : sans puissance (tdpRating) publiée, la fiche est acceptée avec specsPartial, jamais avec une valeur inventée.
const REQUIRED = {
    cpu: ['socket', 'ramTypes'],
    gpu: ['tdp', 'length'],
    motherboard: ['socket', 'ramType', 'formFactor'],
    ram: ['type', 'capacityGo', 'modules', 'speed', 'formFactor'],
    storage: ['interface', 'capacityGo'],
    psu: ['wattage', 'efficiency'],
    case: ['formFactors'],
    cooling: ['coolerType', 'sockets']
};

/* ============================================================
   Boutiques
   ============================================================ */

// TopAchat : code de rubrique dans l'URL -> catégorie HelPConfig.
const TOPACHAT_RUBRIQUES = {
    wpr: 'cpu',
    wgfx_pcie: 'gpu',
    w_cm_am5: 'motherboard', w_cm_am4: 'motherboard', w_cm_1700: 'motherboard', w_cm_1851: 'motherboard',
    wme_ddr5: 'ram', wme_ddr4: 'ram',
    w_ssd: 'storage', wdi_sata: 'storage',
    w_ali: 'psu',
    w_boi_sa: 'case',
    w_ven: 'cooling', w_reliq: 'cooling'
};
// Rubriques TopAchat de refroidissement : ventirad ou watercooling.
const TOPACHAT_SOUS_TYPES = { w_ven: 'air', w_reliq: 'aio' };
function topachatHint(url) {
    const m = String(url).match(/cat_est_[a-z0-9]+_puis_rubrique_est_([a-z0-9_]+?)_puis_ref_est/);
    return m ? (TOPACHAT_RUBRIQUES[m[1]] || null) : null;
}
function topachatSousType(url) {
    const m = String(url).match(/_puis_rubrique_est_([a-z0-9_]+?)_puis_ref_est/);
    return m ? (TOPACHAT_SOUS_TYPES[m[1]] || null) : null;
}

// Cybertek / Grosbill : le slug de l'URL contient le nom du produit. On ne garde
// que les slugs qui parlent d'un composant, puis on retire les accessoires évidents.
const COMPONENT_SLUG_RE = /(geforce|radeon|rtx|gtx|rx-\d|arc-a\d|ryzen|core-i\d|core-ultra|threadripper|ssd|nvme|ddr[45]|carte-mere|motherboard|ventirad|watercool|refroidiss|boitier|disque-dur|b850|b650|x870|z790|z890|b760|a620|h610|h810|b860|a520|a320)/i;
const ACCESSORY_SLUG_RE = /(cable|adaptateur|doubleur|pile|rallonge|rondelle|vis-|kit-|support|pate|tournevis|onduleur|multiprise|souris|clavier|ecran|casque|enceinte|batterie|chargeur|externe|station|dock|hub|carte-sd|cle-usb|webcam|micro|ventilateur-de|filtre|prolongateur|splitter)/i;

const SHOPS = {
    topachat: {
        key: 'topachat', merchant: 'TopAchat', origin: 'https://www.topachat.com', host: 'topachat.com',
        directSeller: /top\s*achat/i,
        sitemapIndex: 'https://www.topachat.com/sitemap/index.xml',
        sitemapPick: loc => /\/products\.xml$/i.test(loc),
        urlCategory: topachatHint,
        urlSousType: topachatSousType,
        discoverCandidate: url => topachatHint(url) != null
    },
    cybertek: {
        key: 'cybertek', merchant: 'Cybertek', origin: 'https://www.cybertek.fr', host: 'cybertek.fr',
        directSeller: /cybertek/i,
        sitemapIndex: 'https://www.cybertek.fr/sitemap.xml',
        sitemapPick: loc => /produits/i.test(loc),
        urlCategory: () => null,
        discoverCandidate: url => {
            const slug = String(url).split('/').pop() || '';
            return slugFamilles(slug) || (COMPONENT_SLUG_RE.test(slug) && !ACCESSORY_SLUG_RE.test(slug));
        }
    },
    grosbill: {
        key: 'grosbill', merchant: 'Grosbill', origin: 'https://www.grosbill.com', host: 'grosbill.com',
        directSeller: /gros\s*bill/i,
        sitemapIndex: 'https://www.grosbill.com/sitemap.xml',
        sitemapPick: loc => /produits/i.test(loc),
        urlCategory: () => null,
        discoverCandidate: url => {
            const slug = String(url).split('/').pop() || '';
            return slugFamilles(slug) || (COMPONENT_SLUG_RE.test(slug) && !ACCESSORY_SLUG_RE.test(slug));
        }
    },
    ldlc: {
        key: 'ldlc', merchant: 'LDLC', origin: 'https://www.ldlc.com', host: 'ldlc.com',
        directSeller: /ldlc/i,
        refreshOnly: true
    }
};

/* ============================================================
   Outils
   ============================================================ */

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const round2 = n => Math.round(n * 100) / 100;
const normKey = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/×/g, 'x').replace(/[^a-z0-9]+/g, ' ').trim();

function urlKey(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    try {
        const u = new URL(text);
        u.hash = '';
        u.search = '';
        u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
        return u.toString().replace(/\/$/, '').toLowerCase();
    } catch {
        return text.replace(/#.*$/, '').replace(/\/$/, '').toLowerCase();
    }
}

const offerTotal = o => Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);
function sortOffers(list) {
    return [...list].sort((a, b) =>
        Number(b.stock !== false) - Number(a.stock !== false)
        || offerTotal(a) - offerTotal(b)
        || Number(a.price) - Number(b.price));
}

function fieldMissing(value) {
    return value == null || value === '' || (Array.isArray(value) && value.length === 0);
}

function parseArgs(argv) {
    const args = new Map();
    for (const raw of argv) {
        if (!raw.startsWith('--')) continue;
        const eq = raw.indexOf('=');
        const key = (eq === -1 ? raw.slice(2) : raw.slice(2, eq)).trim();
        args.set(key, eq === -1 ? true : raw.slice(eq + 1));
    }
    const num = (key, def, min, max) => {
        const v = Number(args.get(key));
        if (!Number.isFinite(v)) return def;
        return Math.min(max, Math.max(min, v));
    };
    const shops = typeof args.get('shops') === 'string'
        ? args.get('shops').split(',').map(s => s.trim().toLowerCase()).filter(s => SHOPS[s])
        : Object.keys(SHOPS);
    return {
        shops: shops.length ? shops : Object.keys(SHOPS),
        minutes: num('minutes', 8, 0.2, 120),
        maxPages: Math.round(num('max-pages', 80, 1, 2000)),
        gapMs: Math.round(num('gap-ms', 1500, 300, 15000)),
        maxNew: Math.round(num('max-new', 25, 0, 500)),
        refreshShare: num('refresh-share', 0.5, 0, 1),
        refresh: !args.has('no-refresh'),
        dryRun: args.has('dry-run'),
        force: args.has('force'),
        help: args.has('help') || args.has('h')
    };
}

function usage() {
    console.log(`
HelPConfig - collecte par sitemaps + JSON-LD

  node scripts/crawl-sitemaps.mjs [options]

Options :
  --shops=topachat,cybertek,grosbill,ldlc   boutiques à traiter (défaut : toutes)
  --minutes=N        budget total en minutes (défaut 8)
  --max-pages=N      pages maximum par boutique (défaut 80)
  --gap-ms=N         pause entre deux fiches de la même boutique (défaut 1500)
  --max-new=N        nouveaux composants maximum par boutique (défaut 25)
  --refresh-share=0.5 part des pages réservée au rafraîchissement des offres existantes
  --no-refresh       ne pas relire les offres existantes
  --dry-run          lit et affiche, n'écrit ni données ni état
  --force            écrit même si le relevé direct (logs/live.log) semble actif
`);
}

/* ============================================================
   robots.txt
   ============================================================ */

// Lecture et règles de robots.txt : voir politesse.mjs.

class ShopStop extends Error {} // arrêt immédiat de la boutique (403, 429, page de vérification)

async function fetchBytes(url) {
    const res = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
            'user-agent': UA,
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'accept-language': 'fr-FR,fr;q=0.9,en;q=0.6'
        }
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, buf };
}

function bufferToText(buf) {
    if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
        try { return gunzipSync(buf).toString('utf8'); } catch { /* pas du gzip */ }
    }
    return buf.toString('utf8');
}

async function loadRobots(shop) {
    const robots = await robotsDe(shop.origin + '/');
    if (!robots.lisible) throw new ShopStop(robots.raison); // sans robots.txt lisible, on ne lit pas la boutique
    return robots.rules;
}

// Requête de fiche / page boutique : robots vérifié, erreurs classées.
async function shopFetch(shop, url) {
    const rules = await loadRobots(shop);
    if (!robotsAllows(rules, url)) {
        const e = new Error('robots.txt interdit');
        e.robots = true;
        throw e;
    }
    const { status, buf } = await fetchBytes(url);
    if (status === 403 || status === 429) throw new ShopStop(`HTTP ${status}`);
    if (status !== 200) throw new Error(`HTTP ${status}`);
    const text = bufferToText(buf);
    if (text.length < 1000) throw new Error('page vide');
    if (BLOCK_RE.test(text.slice(0, 30000))) throw new ShopStop('page de vérification anti-robot');
    return text;
}

// Sitemaps : pas de contrôle robots par page (ils sont déclarés dans robots.txt).
async function fetchSitemapText(url) {
    const { status, buf } = await fetchBytes(url);
    if (status === 403 || status === 429) throw new ShopStop(`sitemap HTTP ${status}`);
    if (status !== 200) throw new Error(`sitemap HTTP ${status}`);
    return bufferToText(buf);
}

function decodeXml(text) {
    return String(text).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function xmlLocs(xml) {
    const out = [];
    const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([\s\S]*?)\s*(?:\]\]>)?\s*<\/loc>/gi;
    let m;
    while ((m = re.exec(xml))) {
        const loc = decodeXml(m[1].trim());
        if (loc) out.push(loc);
    }
    return out;
}

function xmlEntries(xml) {
    const out = [];
    const re = /<(url|sitemap)>\s*([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = re.exec(xml))) {
        const block = m[2];
        const locMatch = block.match(/<loc>\s*(?:<!\[CDATA\[)?\s*([\s\S]*?)\s*(?:\]\]>)?\s*<\/loc>/i);
        if (!locMatch) continue;
        const lastmodMatch = block.match(/<lastmod>\s*([\s\S]*?)\s*<\/lastmod>/i);
        out.push({ loc: decodeXml(locMatch[1].trim()), lastmod: lastmodMatch ? lastmodMatch[1].trim() : null });
    }
    if (!out.length) return xmlLocs(xml).map(loc => ({ loc, lastmod: null }));
    return out;
}

async function collectSitemapEntries(shop, sitemapUrl, depth = 0) {
    if (depth > 3) return [];
    const xml = await fetchSitemapText(sitemapUrl);
    if (/<sitemapindex/i.test(xml)) {
        const children = xmlLocs(xml).filter(loc => !shop.sitemapPick || shop.sitemapPick(loc));
        const out = [];
        for (const child of children.slice(0, 80)) out.push(...await collectSitemapEntries(shop, child, depth + 1));
        return out;
    }
    return xmlEntries(xml);
}

/* ============================================================
   Lecture d'une fiche produit (JSON-LD)
   ============================================================ */

function typesOf(node) {
    const t = node && node['@type'];
    if (!t) return [];
    return (Array.isArray(t) ? t : [t]).map(v => String(v).toLowerCase());
}

function collectNodes(json, predicate, out = [], depth = 0) {
    if (!json || typeof json !== 'object' || depth > 12) return out;
    if (Array.isArray(json)) {
        for (const item of json) collectNodes(item, predicate, out, depth + 1);
        return out;
    }
    if (predicate(json)) out.push(json);
    for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item', 'hasVariant', 'about']) {
        if (json[key]) collectNodes(json[key], predicate, out, depth + 1);
    }
    return out;
}

function breadcrumbFromBlocks(blocks) {
    for (const block of blocks) {
        let lists = [];
        try {
            lists = collectNodes(block, n => typesOf(n).some(t => t === 'breadcrumblist' || t.endsWith('/breadcrumblist')));
        } catch { lists = []; }
        for (const list of lists) {
            const items = (Array.isArray(list.itemListElement) ? list.itemListElement : [])
                .map(e => (e && (e.name || (e.item && e.item.name))) || '')
                .filter(Boolean);
            if (items.length) return items;
        }
    }
    return [];
}

function describePage(html, pageUrl) {
    let offers = [];
    try { offers = extractJsonLdOffers(html, pageUrl) || []; } catch { offers = []; }
    let blocks = [];
    try { blocks = extractJsonLdBlocks(html) || []; } catch { blocks = []; }
    let product = null;
    for (const block of blocks) {
        try {
            const nodes = findProductNodes(block);
            if (nodes.length) { product = nodes[0]; break; }
        } catch { /* bloc ignoré */ }
    }
    const breadcrumb = breadcrumbFromBlocks(blocks);
    return { offers, product, breadcrumb };
}

/* ============================================================
   Catégories (fil d'Ariane)
   ============================================================ */

// Voir categorieDepuisFil dans classifieur.mjs.

/* ============================================================
   Validation d'une offre et d'un produit
   ============================================================ */

function checkOffer(shop, offer, pageUrl, hint, { strictStock = true } = {}) {
    if (!offer) return 'aucune offre JSON-LD';
    if (strictStock && (offer.stock === false || (offer.availability && offer.availability !== 'in_stock'))) return `disponibilité non en stock (${offer.availability})`;
    if (offer.condition === 'used' || offer.condition === 'refurbished') return `état ${offer.condition}`;
    if (textIsNotNew(offer.name) || textIsNotNew(offer.url || pageUrl)) return 'produit non neuf';
    if (offer.currency && !/^(EUR|€)$/i.test(String(offer.currency))) return 'devise non EUR';
    const price = round2(Number(offer.price));
    const [min, max] = PRICE_RANGE[hint] || [1, 99999];
    if (!Number.isFinite(price) || price < Math.max(min, MIN_PRICE[hint] || 1) || price > max) return `prix hors plage (${offer.price})`;
    if (offer.priceHigh && Number(offer.priceHigh) > price * 1.5) return 'fourchette de prix trop large (plusieurs variantes)';
    let host = '';
    try { host = new URL(offer.url || pageUrl).hostname.toLowerCase(); } catch { return 'URL invalide'; }
    if (!host.endsWith(shop.host)) return `URL hors ${shop.host}`;
    try { if (!new URL(pageUrl).hostname.toLowerCase().endsWith(shop.host)) return 'URL de fiche inattendue'; } catch { return 'URL invalide'; }
    const seller = String(offer.seller || '').trim();
    if (seller && !shop.directSeller.test(seller)) return `vendeur tiers (${seller})`;
    return null;
}

function pickOffer(shop, offers, pageUrl, hint, opts) {
    let reason = 'aucune offre JSON-LD';
    for (const o of offers || []) {
        const r = checkOffer(shop, o, pageUrl, hint, opts);
        if (r == null) return { offer: o, reason: null };
        if (reason === 'aucune offre JSON-LD') reason = r;
    }
    return { offer: null, reason };
}

// Titre passé au moteur d'inférence : on ajoute seulement les indices lus dans la
// description officielle (aucune valeur inventée), comme discover-components.mjs.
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

// Reconnaissance d'une fiche. Alimentation, boîtier et refroidissement : classifieur par famille.
// Autres catégories : moteur historique. Réponse : { item, reason, final }.
function reconnaitre(hint, offer, product, sousType, components) {
    const description = String((product && product.description) || '');
    if (FAMILLES.has(hint)) {
        const marque = product && product.brand;
        return classerFiche(hint, {
            title: offer.name,
            brand: offer.brand || (marque && (marque.name || marque)) || '',
            description, sousType,
            props: lireProprietes(product),
            catalog: components, connus: MODELES_CONNUS, aioTdp: AIO_TDP
        });
    }
    let item = null;
    try { item = inferBulkProduct({ title: buildInferTitle(hint, offer.name, description), categoryHint: hint }); } catch { item = null; }
    return { item, reason: null, final: false };
}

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
    if (offer && offer.name && /\b(occasion|reconditionn[ée]|reconditionne|reacondicionado)\b/i.test(offer.name)) return 'produit non neuf';
    return null;
}

/* ============================================================
   Fusion dans le catalogue (objets en mémoire)
   ============================================================ */

function makeOffer(shop, offer, pageUrl, stamp) {
    const out = {
        merchant: shop.merchant,
        price: round2(Number(offer.price)),
        url: offer.url || pageUrl,
        stock: offer.stock !== false,
        updatedAt: stamp,
        sellerType: 'direct'
    };
    if (offer.shipping != null && Number.isFinite(Number(offer.shipping))) {
        out.shipping = round2(Math.max(0, Number(offer.shipping)));
    } else {
        out.shipping = SHIPPING_ESTIMATE;
        out.shippingEstimated = true;
    }
    return out;
}

function buildNameIndex(components) {
    const map = new Map();
    for (const c of components) {
        if (!c || !c.category || !c.name) continue;
        const k = `${c.category}|${normKey(c.name)}`;
        if (!map.has(k)) map.set(k, c);
    }
    return map;
}

function findEquivalent(index, components, item, title) {
    const exact = index.get(`${item.category}|${normKey(item.name)}`);
    if (exact) return exact;
    // Comparaison stricte : une offre « A15 » ou « Pro » ne va jamais sur la fiche « A13 » ou simple.
    if (FAMILLES.has(item.category)) return trouverMemeModele(components, item);
    let fallback = null;
    for (const c of components) {
        if (!c || c.category !== item.category) continue;
        try {
            if (matchScore(c, title || item.name) != null) { fallback = c; break; }
        } catch { /* comparaison ignorée */ }
    }
    return fallback;
}

// La fiche dit « occasion » ou « reconditionné » : l'offre est retirée (neuf seulement).
// Un composant sans autre offre est retiré avec elle, comme le fait sanitizeCatalog.
function retirerOffreNonNeuve(data, offers, historyData, product, merchant) {
    const reste = (offers[product.id] || []).filter(o => o && o.merchant !== merchant);
    if (!reste.length) {
        delete offers[product.id];
        delete historyData.products[product.id];
        data.components = data.components.filter(c => c !== product);
        return;
    }
    offers[product.id] = sortOffers(reste);
    const best = offers[product.id][0];
    product.price = round2(offerTotal(best));
    product.priceSource = best.merchant;
    product.priceUpdatedAt = best.updatedAt || product.priceUpdatedAt;
}

function upsertOffer(offers, historyData, product, newOffer, stamp) {
    const previous = Array.isArray(offers[product.id]) ? offers[product.id] : [];
    const list = previous.slice();
    const idx = list.findIndex(o => o && o.merchant === newOffer.merchant);
    const stamped = { ...newOffer, updatedAt: stamp };
    if (idx >= 0) {
        if (list[idx].promos && !stamped.promos) stamped.promos = list[idx].promos;
        list[idx] = stamped;
    } else {
        list.push(stamped);
    }
    const sorted = sortOffers(list);
    offers[product.id] = sorted;
    const best = sorted.find(o => o.stock !== false);
    if (!best) return { priceChanged: false };
    const total = round2(offerTotal(best));
    const priceChanged = total !== Number(product.price) || product.priceSource !== best.merchant;
    product.price = total;
    product.priceUpdatedAt = stamp;
    product.priceSource = best.merchant;
    const hist = Array.isArray(historyData.products[product.id]) ? historyData.products[product.id] : [];
    const last = hist[hist.length - 1];
    if (!last || last.price !== total || last.merchant !== best.merchant) {
        hist.push({ date: stamp, price: total, merchant: best.merchant });
        if (hist.length > 240) hist.splice(0, hist.length - 240);
        historyData.products[product.id] = hist;
    }
    return { priceChanged };
}

/* ============================================================
   État et écriture
   ============================================================ */

async function readJson(filePath, fallback) {
    try { return JSON.parse(await readFile(filePath, 'utf8')); } catch { return fallback; }
}

async function writeTextSafe(filePath, text, { mirror = true } = {}) {
    const tmp = `${filePath}.crawl.tmp`;
    await writeFile(tmp, text, 'utf8');
    let done = false;
    for (let attempt = 0; attempt < 6 && !done; attempt++) {
        try { await rename(tmp, filePath); done = true; } catch { await sleep(120 + attempt * 120); }
    }
    if (!done) {
        try { await writeFile(filePath, text, 'utf8'); } finally { await rm(tmp, { force: true }).catch(() => {}); }
    }
    if (mirror && filePath.startsWith(DATA_DIR) && existsSync(DIST_DATA_DIR)) {
        try { await writeFile(path.join(DIST_DATA_DIR, path.basename(filePath)), text, 'utf8'); } catch { /* miroir facultatif */ }
    }
}

async function saveData(ctx) {
    const { data, offers, historyData, statsData } = ctx;
    const stamp = new Date().toISOString();
    data.updatedAt = stamp;
    const offersFile = { note: ctx.offersNote, updatedAt: stamp, offers };
    const historyFile = { note: historyData.note || 'Historique du meilleur prix relevé automatiquement (prix + frais de port connus, un point par actualisation).', updatedAt: stamp, products: historyData.products };
    const merchants = new Set();
    for (const list of Object.values(offers)) for (const o of Array.isArray(list) ? list : []) if (o && o.merchant) merchants.add(o.merchant);
    const stats = { updatedAt: stamp, components: data.components.length, merchants: merchants.size, ...(statsData || {}) };
    stats.updatedAt = stamp;
    stats.components = data.components.length;
    stats.merchants = merchants.size;
    const entries = [
        [PATHS.history, JSON.stringify(historyFile) + '\n'],
        [PATHS.offers, JSON.stringify(offersFile) + '\n'],
        [PATHS.components, JSON.stringify(data) + '\n'],
        [PATHS.stats, JSON.stringify(stats) + '\n']
    ];
    for (const [file, text] of entries) await writeTextSafe(file, text, { mirror: false });
    if (existsSync(DIST_DATA_DIR)) {
        for (const [file, text] of entries) {
            try { await writeFile(path.join(DIST_DATA_DIR, path.basename(file)), text, 'utf8'); } catch { /* facultatif */ }
        }
    }
}

async function saveState(state) {
    await writeTextSafe(STATE_PATH, JSON.stringify(state) + '\n');
}

/* ============================================================
   Déroulement
   ============================================================ */

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) { usage(); return; }

    const data = await readJson(PATHS.components, null);
    const offersFile = await readJson(PATHS.offers, { offers: {} });
    const historyData = await readJson(PATHS.history, { products: {} });
    const statsData = await readJson(PATHS.stats, {});
    if (!data || !Array.isArray(data.components)) {
        console.log('components.json illisible : arrêt sans écriture.');
        process.exitCode = 1;
        return;
    }
    if (!offersFile.offers || typeof offersFile.offers !== 'object') offersFile.offers = {};
    if (!historyData.products || typeof historyData.products !== 'object') historyData.products = {};
    const offers = offersFile.offers;

    // Sécurité : ne pas écrire pendant un passage du relevé direct.
    let liveActive = false;
    try {
        const st = await stat(LIVE_LOG_PATH);
        liveActive = Date.now() - st.mtimeMs < 120000;
    } catch { liveActive = false; }
    if (liveActive && !opts.force && !opts.dryRun) {
        console.log('Le relevé direct (logs/live.log) semble actif : ses passages écraseraient les ajouts.');
        console.log('Relancer quand l\'autopilote est arrêté, ou ajouter --force.');
        process.exitCode = 1;
        return;
    }

    const state = await readJson(STATE_PATH, {});
    if (!state.shops || typeof state.shops !== 'object') state.shops = {};
    if (!state.classified || typeof state.classified !== 'object') state.classified = {};
    if (!state.review || typeof state.review !== 'object') state.review = {};

    const knownUrls = new Set();
    for (const list of Object.values(offers)) for (const o of Array.isArray(list) ? list : []) if (o && o.url) knownUrls.add(urlKey(o.url));

    // Nouveau classifieur : les fiches de composants écartées sans offre sont remises à lire, en priorité.
    // Les pages hors composants (valeur '') et les accessoires reconnus (valeur 'accessoire') restent écartés.
    if (state.classifierVersion !== CLASSIFIER_VERSION) {
        let remis = 0;
        for (const [key, cat] of Object.entries(state.classified)) {
            if (!cat || cat === 'accessoire' || knownUrls.has(key)) continue;
            delete state.classified[key];
            state.review[key] = { hint: cat, reason: 'écartée par un ancien classifieur', seenAt: new Date().toISOString(), ver: 0 };
            remis++;
        }
        state.classifierVersion = CLASSIFIER_VERSION;
        if (remis) console.log(`Nouveau classifieur (version ${CLASSIFIER_VERSION}) : ${remis} fiche(s) sans offre remise(s) à lire.`);
    }

    const ctx = {
        data, offers, historyData, statsData,
        nameIndex: buildNameIndex(data.components),
        offersNote: offersFile.note,
        opts,
        deadline: Date.now() + opts.minutes * 60000,
        startedAt: Date.now(),
        changed: false,
        state,
        candidateCache: new Map(),
        log: console.log
    };

    // Liste des fiches à découvrir pour une boutique (sitemap -> URL filtrées).
    async function candidatesFor(shop) {
        if (ctx.candidateCache.has(shop.key)) return ctx.candidateCache.get(shop.key);
        let list = [];
        try {
            const entries = await collectSitemapEntries(shop, shop.sitemapIndex);
            const seen = new Set();
            for (const e of entries) {
                if (!e.loc || seen.has(e.loc)) continue;
                if (shop.discoverCandidate && !shop.discoverCandidate(e.loc)) continue;
                seen.add(e.loc);
                list.push(e);
            }
            list.sort((a, b) => a.loc.localeCompare(b.loc));
        } catch (error) {
            console.log(`   sitemap ${shop.merchant} : ${error.message}`);
            list = [];
        }
        ctx.candidateCache.set(shop.key, list);
        console.log(`Sitemap ${shop.merchant} : ${list.length} fiche(s) candidate(s).`);
        return list;
    }

    async function runShop(shop) {
        const st = state.shops[shop.key] || (state.shops[shop.key] = {});
        const stats = {
            refreshOk: 0, refreshFailed: 0, refreshed: 0,
            fetched: 0, failed: 0, noOffer: 0, rejected: 0, matched: 0,
            newComponents: 0, newOffers: 0, updatedOffers: 0, pages: 0, stopped: null
        };
        const reasons = new Map();
        const noteReason = r => { const k = String(r).replace(/\(.*?\)/g, '').trim().slice(0, 60); reasons.set(k, (reasons.get(k) || 0) + 1); };
        const newList = [];
        const gap = () => opts.gapMs ? sleep(opts.gapMs) : Promise.resolve();
        const canGo = () => stats.pages < opts.maxPages && Date.now() < ctx.deadline && !stats.stopped;
        const stampNow = () => new Date().toISOString();

        // 1) Rafraîchissement des offres existantes de cette boutique via la fiche produit.
        if (opts.refresh) {
            const ids = [];
            for (const c of data.components) {
                const list = offers[c.id];
                if (c && c.id && Array.isArray(list) && list.some(o => o && o.merchant === shop.merchant && o.url)) ids.push(c.id);
            }
            ids.sort();
            const refreshLimit = Math.floor(opts.maxPages * opts.refreshShare);
            const startCursor = Number(st.refreshCursor) || 0;
            let considered = 0;
            while (canGo() && stats.pages < refreshLimit && ids.length && considered < ids.length) {
                const idx = ((startCursor + considered) % ids.length + ids.length) % ids.length;
                considered++;
                st.refreshCursor = (idx + 1) % ids.length;
                const product = data.components.find(c => c && c.id === ids[idx]);
                if (!product) continue;
                const offer = (offers[product.id] || []).find(o => o && o.merchant === shop.merchant && o.url);
                if (!offer) continue;
                let html;
                try {
                    html = await shopFetch(shop, offer.url);
                    stats.pages++;
                } catch (error) {
                    stats.pages++;
                    if (error instanceof ShopStop) { stats.stopped = error.message; break; }
                    stats.refreshFailed++;
                    noteReason(error.robots ? 'robots.txt interdit' : 'fiche inaccessible');
                    await gap();
                    continue;
                }
                const page = describePage(html, offer.url);
                const { offer: fresh, reason } = pickOffer(shop, page.offers, offer.url, product.category, { strictStock: false });
                if (!fresh) {
                    stats.refreshFailed++;
                    noteReason(page.offers.length ? reason : 'aucune offre JSON-LD');
                    if (/^(état (used|refurbished)|produit non neuf)$/.test(reason)) {
                        retirerOffreNonNeuve(data, offers, historyData, product, shop.merchant);
                        ctx.changed = true;
                    }
                    await gap();
                    continue;
                }
                const pick = makeOffer(shop, { ...fresh, url: offer.url }, offer.url, stampNow());
                if (fresh.stock === false || (fresh.availability && fresh.availability !== 'in_stock')) pick.stock = false;
                if (fresh.shipping == null && offer.shipping != null) {
                    pick.shipping = offer.shipping;
                    if (offer.shippingEstimated) pick.shippingEstimated = true;
                    else delete pick.shippingEstimated;
                }
                const before = JSON.stringify({ p: offer.price, s: offer.stock !== false });
                const after = JSON.stringify({ p: pick.price, s: pick.stock !== false });
                upsertOffer(offers, historyData, product, pick, stampNow());
                if (before !== after) stats.refreshed++;
                stats.refreshOk++;
                ctx.changed = true;
                await gap();
                if (stats.pages % 8 === 0 && !opts.dryRun) await saveState(state);
            }
        }

        // 2) Découverte : fiches du sitemap -> JSON-LD -> offre / nouveau composant.
        if (!shop.refreshOnly && canGo()) {
            const candidates = await candidatesFor(shop);
            const total = candidates.length;
            if (total) {
                const startCursor = Number(st.discoverCursor) || 0;
                let considered = 0;
                // D'abord la file de révision (fiches à retenter), puis la suite du sitemap.
                const aRetenter = candidates.map(c => c.loc).filter(loc => {
                    const r = state.review[urlKey(loc)];
                    return r && r.ver !== CLASSIFIER_VERSION;
                });
                const dejaLues = new Set(); // une fiche n'est lue qu'une fois par passage
                while (canGo() && (aRetenter.length || considered < total)) {
                    let url;
                    if (aRetenter.length) {
                        url = aRetenter.shift();
                    } else {
                        const idx = ((startCursor + considered) % total + total) % total;
                        considered++;
                        st.discoverCursor = (idx + 1) % total;
                        url = candidates[idx].loc;
                    }
                    const key = urlKey(url);
                    if (knownUrls.has(key)) continue;
                    if (Object.prototype.hasOwnProperty.call(state.classified, key)) continue;
                    const reviewed = state.review[key];
                    if (reviewed && reviewed.ver === CLASSIFIER_VERSION) continue;
                    if (dejaLues.has(key)) continue;
                    dejaLues.add(key);

                    let html;
                    try {
                        html = await shopFetch(shop, url);
                        stats.pages++;
                        stats.fetched++;
                    } catch (error) {
                        stats.pages++;
                        if (error instanceof ShopStop) { stats.stopped = error.message; break; }
                        stats.failed++;
                        delete state.review[key]; // sera relue au tour normal du sitemap
                        noteReason(error.robots ? 'robots.txt interdit' : 'fiche inaccessible');
                        await gap();
                        continue;
                    }
                    const page = describePage(html, url);
                    let hint = shop.urlCategory(url);
                    let sousType = shop.urlSousType ? shop.urlSousType(url) : null;
                    if (!hint) {
                        const fil = categorieDepuisFil(page.breadcrumb);
                        if (!fil) {
                            state.classified[key] = '';
                            delete state.review[key];
                            stats.rejected++;
                            noteReason('hors composants (fil d\'Ariane)');
                            await gap();
                            if (stats.pages % 8 === 0 && !opts.dryRun) await saveState(state);
                            continue;
                        }
                        hint = fil.categorie;
                        sousType = fil.sousType;
                    }
                    const { offer, reason } = pickOffer(shop, page.offers, url, hint);
                    if (!offer) {
                        if (page.offers && page.offers.length) { stats.rejected++; noteReason(reason); }
                        else stats.noOffer++;
                        delete state.review[key]; // rupture ou vendeur tiers : relue au tour normal du sitemap
                        await gap();
                        continue;
                    }
                    const offerUrl = offer.url || url;
                    const cleanOffer = makeOffer(shop, { ...offer, url: offerUrl }, url, stampNow());
                    const lu = reconnaitre(hint, offer, page.product, sousType, data.components);
                    const item = lu.item;
                    const invalid = lu.reason || validateItem(item, hint, offer);
                    if (invalid) {
                        if (lu.final) {
                            // Accessoire, ventilateur de boîtier, lot ou produit d'occasion : reconnu, pas de place au catalogue.
                            state.classified[key] = 'accessoire';
                            delete state.review[key];
                        } else {
                            // File de révision : la fiche est gardée avec la raison, et retentée quand le classifieur
                            // s'améliore (jamais rejetée pour de bon).
                            state.review[key] = { name: offer.name, shop: shop.merchant, url, hint, price: cleanOffer.price, reason: invalid, seenAt: stampNow(), ver: CLASSIFIER_VERSION };
                            stats.unknown = (stats.unknown || 0) + 1;
                        }
                        stats.rejected++;
                        noteReason(invalid);
                        await gap();
                        if (stats.pages % 8 === 0 && !opts.dryRun) await saveState(state);
                        continue;
                    }

                    // Si un nom de la file de révision est reconnu, on le retire de la file.
                    if (state.review[key]) delete state.review[key];
                    const existing = findEquivalent(ctx.nameIndex, data.components, item, offer.name);
                    if (existing) {
                        const had = (offers[existing.id] || []).some(o => o && o.merchant === shop.merchant);
                        upsertOffer(offers, historyData, existing, cleanOffer, stampNow());
                        state.classified[key] = hint;
                        stats.matched++;
                        if (had) stats.updatedOffers++; else stats.newOffers++;
                        ctx.changed = true;
                        knownUrls.add(key);
                        knownUrls.add(urlKey(cleanOffer.url));
                        await gap();
                        if (stats.pages % 8 === 0 && !opts.dryRun) await saveState(state);
                        continue;
                    }

                    const totalPrice = round2(offerTotal(cleanOffer));
                    if (stats.newComponents >= opts.maxNew) {
                        noteReason('limite max-new atteinte');
                        await gap();
                        continue;
                    }
                    if (!growthValueOk(item, totalPrice, data, offers)) {
                        state.classified[key] = hint;
                        stats.rejected++;
                        noteReason('moins intéressant que l\'existant');
                        await gap();
                        continue;
                    }
                    let id = item.id;
                    let n = 2;
                    const ids = new Set(data.components.map(c => c.id));
                    while (ids.has(id)) id = `${item.id}-${n++}`;
                    const stamp = stampNow();
                    const product = { ...item, id, bulk: true, price: totalPrice, priceUpdatedAt: stamp, priceSource: shop.merchant };
                    const finalOffer = { ...cleanOffer, updatedAt: stamp };
                    data.components.push(product);
                    ctx.nameIndex.set(`${product.category}|${normKey(product.name)}`, product);
                    offers[id] = [finalOffer];
                    historyData.products[id] = [{ date: stamp, price: totalPrice, merchant: shop.merchant }];
                    state.classified[key] = hint;
                    knownUrls.add(key);
                    knownUrls.add(urlKey(finalOffer.url));
                    stats.newComponents++;
                    newList.push({ id, name: product.name, price: totalPrice, url: url });
                    ctx.changed = true;
                    await gap();
                    if (stats.pages % 8 === 0 && !opts.dryRun) await saveState(state);
                }
            }
        }

        const summary = [];
        if (opts.refresh) summary.push(`${stats.refreshOk} offre(s) relue(s) (${stats.refreshed} prix/stock changé(s), ${stats.refreshFailed} échec(s))`);
        if (!shop.refreshOnly) summary.push(`${stats.fetched} fiche(s) lue(s), ${stats.noOffer} sans offre, ${stats.rejected} rejetée(s), ${stats.matched} offre(s) rapprochée(s) (${stats.newOffers} nouvelle(s), ${stats.updatedOffers} mise(s) à jour), ${stats.newComponents} nouveau(x) composant(s)`);
        console.log(`${shop.merchant} : ${summary.join(' ; ')}${stats.stopped ? ` — ARRÊT : ${stats.stopped}` : ''}`);
        for (const [reason, count] of [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`   ignoré : ${reason} (${count})`);
        for (const add of newList.slice(0, 12)) console.log(`   + ${add.id} | ${add.name} | ${add.price.toFixed(2)} €`);
        if (newList.length > 12) console.log(`   ... et ${newList.length - 12} autre(s)`);
        if (stats.unknown) console.log(`   file de révision : ${stats.unknown} fiche(s) gardée(s) pour un prochain passage`);
        return stats;
    }

    const allStats = [];
    for (const key of opts.shops) {
        const shop = SHOPS[key];
        if (!shop) continue;
        if (Date.now() >= ctx.deadline) { console.log(`Budget de ${opts.minutes} min atteint : ${shop.merchant} reporté au prochain passage.`); break; }
        try {
            allStats.push(await runShop(shop));
        } catch (error) {
            console.log(`${shop.merchant} : erreur inattendue — ${error.message}`);
        }
        if (!opts.dryRun) await saveState(state);
    }

    if (opts.dryRun) {
        console.log(`Simulation (--dry-run) en ${Math.round((Date.now() - ctx.startedAt) / 1000)} s : aucune écriture.`);
        return;
    }
    if (ctx.changed) {
        await saveData(ctx);
        await saveState(state);
        console.log(`Écrit : ${data.components.length} composants au catalogue, statistiques et historique mis à jour.`);
    } else {
        await saveState(state);
        console.log('Aucun changement retenu : données inchangées.');
    }
    const totalNew = allStats.reduce((n, s) => n + s.newComponents, 0);
    const totalNewOffers = allStats.reduce((n, s) => n + s.newOffers + s.updatedOffers, 0);
    console.log(`Terminé en ${Math.round((Date.now() - ctx.startedAt) / 1000)} s : ${totalNew} nouveau(x) composant(s), ${totalNewOffers} offre(s) ajoutée(s) ou mise(s) à jour.`);
}

if (import.meta.main) {
    main().catch(error => {
        console.error('Erreur collecte sitemaps : ' + error.message);
        process.exitCode = 1;
    });
}
